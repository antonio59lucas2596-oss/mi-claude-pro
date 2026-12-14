// Documentos largos: lee PDF, Word y texto, y los prepara para la IA local. Todo ocurre en tu PC; nada sale de él.
// - Preguntas: se buscan los fragmentos más relevantes (por palabras) y solo esos van a la IA.
// - Resúmenes: se resume por partes y luego se unen los resúmenes (rápido = muestra repartida; completo = todo).
// Devuelve códigos de error (no frases): la interfaz los traduce al idioma elegido.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_FILE = 100 * 1024 * 1024;          // 100 MB (documentos)
const MAX_CARD = 2 * 1024 * 1024 * 1024;     // 2 GB (otros archivos: solo se calcula su ficha)
const MAX_CHARS = 8000000;                   // texto máximo por documento
const ZIP_ENTRY = 50 * 1024 * 1024;          // máximo por archivo dentro de un ZIP
const ZIP_TOTAL = 300 * 1024 * 1024;         // máximo total que se lee de un ZIP
const TEXT_EXT = ['.txt', '.md', '.csv', '.tsv', '.json', '.js', '.ts', '.tsx', '.jsx', '.py', '.html', '.htm', '.css', '.scss', '.log', '.xml', '.yml', '.yaml', '.svg', '.tex',
  '.bat', '.cmd', '.ps1', '.sh', '.vbs', '.ini', '.cfg', '.conf', '.toml', '.properties', '.gradle', '.sql',
  '.java', '.kt', '.c', '.cpp', '.h', '.hpp', '.cs', '.go', '.rs', '.php', '.rb', '.swift', '.dart', '.lua', '.vue', '.srt', '.vtt'];
const PACK_EXT = ['.zip', '.epub', '.xlsx', '.pptx', '.odt'];
const BINARY_EXT = ['.exe', '.dll', '.sys', '.scr', '.msi', '.iso', '.bin', '.dat', '.img', '.jar', '.class', '.apk', '.so', '.o', '.obj', '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.mp3', '.mp4', '.wav', '.avi', '.mkv', '.7z', '.rar', '.gz', '.tar'];
const EXT = ['.pdf', '.docx', ...PACK_EXT, ...TEXT_EXT];
const KNOWN = new Set(['doc-unsupported', 'doc-too-big', 'doc-no-text', 'doc-protected', 'doc-read-failed',
  'doc-engine-missing', 'doc-not-found', 'invalid-request']);
const CHUNK = 1200;                          // tamaño de cada fragmento para responder preguntas
const SUMMARY_PART = 8000;                   // tamaño de cada parte para resumir
const QUICK_PARTS = 8;                       // partes que lee el resumen rápido
const SEC_PER_PART = 60;                     // estimación inicial por parte (se afina midiendo)

const docs = new Map();                      // id -> { name, text, pages, chunks, df, avg }

const STOP = new Set(('el la los las un una unos unas de del al a en y o u e que se por con para como es son fue ser lo le les su sus mi mis tu tus ' +
  'este esta estos estas ese esa eso aquel muy mas pero si no ya hay the of and to in is are was were be a an for on with as by at from that this it its or not ' +
  'what who how when where which do does did can could about into than then there their they them you your').split(' '));
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const tokens = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));

function decodeText(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf.subarray(2));
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

// ¿Parece texto aunque su extensión no sea conocida? (sin bytes nulos y casi todo imprimible)
function looksLikeText(file) {
  const b = Buffer.alloc(8192);
  let n = 0;
  try { const fd = fs.openSync(file, 'r'); try { n = fs.readSync(fd, b, 0, 8192, 0); } finally { fs.closeSync(fd); } } catch { return false; }
  if (n < 20) return false;                      // un archivo casi vacío no sirve como documento
  if (n >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) return true;   // UTF-16 con BOM
  let bad = 0;
  for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0) return false; if (c < 7 || (c > 13 && c < 32 && c !== 27)) bad++; }
  return bad / n < 0.02;
}

async function readPdf(buf, onProgress = () => {}) {
  let pdfjs;
  const w = console.warn, l = console.log; console.warn = console.log = () => {};   // pdf.js avisa de funciones de dibujo que aquí no se usan
  try { pdfjs = require('pdfjs-dist/legacy/build/pdf.js'); } catch { throw new Error('doc-engine-missing'); }
  finally { console.warn = w; console.log = l; }
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  } catch (e) {
    throw new Error(e && e.name === 'PasswordException' ? 'doc-protected' : 'doc-read-failed');
  }
  const pages = [];
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      let s = '', endX = null;
      for (const it of tc.items) {
        if (!it.str && !it.hasEOL) continue;
        const x = it.transform ? it.transform[4] : 0;
        if (endX !== null && it.str && x - endX > 1.2 && !s.endsWith(' ') && !s.endsWith('\n') && !it.str.startsWith(' ')) s += ' ';
        s += it.str;
        endX = it.transform ? x + (it.width || 0) : null;
        if (it.hasEOL) { s += '\n'; endX = null; }
      }
      pages.push(s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
      page.cleanup();
      if (i % 5 === 0 || i === pdf.numPages) onProgress({ page: i, pages: pdf.numPages });
    }
  } finally { try { await pdf.destroy(); } catch { /* nada */ } }
  return pages;
}

async function readDocx(buf) {
  let mammoth;
  try { mammoth = require('mammoth'); } catch { throw new Error('doc-engine-missing'); }
  try { return (await mammoth.extractRawText({ buffer: buf })).value || ''; }
  catch { throw new Error('doc-read-failed'); }
}

// ---------- ZIP y formatos que son un ZIP por dentro (EPUB, Excel, PowerPoint, OpenDocument) ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unent = (t) => t.replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16) || 32))
  .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d) || 32)).replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_m, n) => ENT[n]);
const markup = (x) => unent(x.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|div|h[1-6]|li|tr|text:p|text:h)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

async function loadZip(buf) {
  let JSZip;
  try { JSZip = require('jszip'); } catch { throw new Error('doc-engine-missing'); }
  try { return await JSZip.loadAsync(buf); } catch { throw new Error('doc-read-failed'); }
}
const declared = (e) => (e && e._data && Number(e._data.uncompressedSize)) || 0;
async function entryText(zip, name) {
  const e = zip.file(name);
  if (!e) return '';
  if (declared(e) > ZIP_ENTRY) return '';
  try { return await e.async('string'); } catch { throw new Error('doc-protected'); }
}

async function readEpub(zip) {
  const cont = await entryText(zip, 'META-INF/container.xml');
  const opfPath = (cont.match(/full-path="([^"]+)"/) || [])[1];
  if (!opfPath) throw new Error('doc-read-failed');
  const opf = await entryText(zip, opfPath), dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const manifest = new Map();
  for (const m of opf.matchAll(/<item\b[^>]*>/g)) {
    const id = (m[0].match(/\bid="([^"]*)"/) || [])[1], href = (m[0].match(/\bhref="([^"]*)"/) || [])[1];
    if (id && href) manifest.set(id, decodeURIComponent(href));
  }
  const out = [];
  const title = (opf.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/) || [])[1];
  if (title) out.push(markup(title));
  for (const m of opf.matchAll(/<itemref\b[^>]*\bidref="([^"]*)"/g)) {
    const href = manifest.get(m[1]);
    if (href && /\.(x?html?)$/i.test(href.split('#')[0])) out.push(markup(await entryText(zip, dir + href.split('#')[0])));
  }
  return out.filter(Boolean).join('\n\n');
}

async function readXlsx(zip) {
  const shared = [];
  for (const m of (await entryText(zip, 'xl/sharedStrings.xml')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    shared.push(unent([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
  }
  const wb = await entryText(zip, 'xl/workbook.xml'), rels = await entryText(zip, 'xl/_rels/workbook.xml.rels');
  const target = new Map();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = (m[0].match(/\bId="([^"]*)"/) || [])[1], t = (m[0].match(/\bTarget="([^"]*)"/) || [])[1];
    if (id && t) target.set(id, t.replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/'));
  }
  const out = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = unent((m[0].match(/\bname="([^"]*)"/) || [])[1] || 'Sheet');
    const file = target.get((m[0].match(/\br:id="([^"]*)"/) || [])[1]);
    if (!file) continue;
    const xml = await entryText(zip, file), rows = [`### ${name}`];
    for (const r of xml.matchAll(/<row\b[^>]*?\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const t = (c[1].match(/\bt="([^"]*)"/) || [])[1], v = (c[2] || '').match(/<v>([\s\S]*?)<\/v>/);
        let val = '';
        if (t === 'inlineStr') val = unent([...(c[2] || '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''));
        else if (v) val = t === 's' ? (shared[Number(v[1])] || '') : unent(v[1]);
        if (val !== '') cells.push(val);
      }
      if (cells.length) rows.push(`${r[1]}: ${cells.join(' | ')}`);
    }
    out.push(rows.join('\n'));
  }
  return out.join('\n\n');
}

async function readPptx(zip) {
  const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/(\d+)\.xml/)[1], 10) - parseInt(b.match(/(\d+)\.xml/)[1], 10));
  const slides = [];
  for (const n of names) {
    const xml = await entryText(zip, n), paras = [];
    for (const p of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
      const line = unent([...p[1].matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map((x) => x[1]).join(''));
      if (line.trim()) paras.push(line);
    }
    slides.push(paras.join('\n'));
  }
  return slides;           // cada diapositiva cuenta como una «página»
}

// Contenido de un ZIP: lista de archivos y, de los que se pueden leer, su texto.
// Se lee desde el disco entrada por entrada (yauzl): un ZIP de 2 GB no se carga entero en memoria.
const LIST_MAX = 300;                        // nombres que se muestran en la lista
const ZIP_SCAN = 50000;                      // entradas que se recorren como máximo
const READABLE = ['.pdf', '.docx', '.xlsx', '.pptx', '.odt', '.epub', ...TEXT_EXT];

function readZipFile(file, zipName) {
  let yauzl;
  try { yauzl = require('yauzl'); } catch { return Promise.reject(new Error('doc-engine-missing')); }
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: true, validateEntrySizes: true }, (err, zip) => {
      if (err) return reject(new Error('doc-read-failed'));
      const list = [], body = [];
      let total = 0, files = 0, extra = 0, scanned = 0;
      const finish = () => resolve(`Contenido del ZIP «${zipName}» (${files} archivos${scanned >= ZIP_SCAN ? ', se revisaron los primeros ' + ZIP_SCAN : ''}):\n${list.join('\n')}${extra ? `\n… y ${extra} archivos más` : ''}\n\n${body.join('\n\n')}`);
      const note = (n) => { if (list.length < LIST_MAX) list[list.length - 1] += n; };
      const add = (line) => { if (list.length < LIST_MAX) list.push(line); else extra++; };
      zip.on('error', () => reject(new Error('doc-read-failed')));
      zip.on('end', finish);
      zip.on('entry', (e) => {
        if (/\/$/.test(e.fileName)) return zip.readEntry();            // carpeta
        files++; scanned++;
        if (scanned > ZIP_SCAN) return zip.close() || finish();
        const ext = path.extname(e.fileName).toLowerCase(), size = e.uncompressedSize;
        const listed = list.length < LIST_MAX;
        add(`- ${e.fileName} (${size} bytes)`);
        let why = '';
        if (!READABLE.includes(ext)) why = ' (no se lee: tipo no admitido)';
        else if (size > ZIP_ENTRY || total + size > ZIP_TOTAL) why = ' (no se lee: demasiado grande)';
        else if (e.isEncrypted && e.isEncrypted()) why = ' (no se lee: protegido con contraseña)';
        if (why) { if (listed) note(why); return zip.readEntry(); }
        let moved = false;
        const next = () => { if (!moved) { moved = true; zip.readEntry(); } };     // solo una vez por entrada
        zip.openReadStream(e, (er, stream) => {
          if (er) { if (listed) note(' (no se pudo leer)'); return next(); }
          const chunks = []; let got = 0;
          stream.on('data', (c) => {
            got += c.length;
            if (got > ZIP_ENTRY) { stream.destroy(); if (listed) note(' (no se lee: demasiado grande)'); next(); } else chunks.push(c);
          });
          stream.on('error', () => { if (listed) note(' (no se pudo leer)'); next(); });
          stream.on('end', async () => {
            try {
              const buf = Buffer.concat(chunks); total += buf.length;
              const t = await extractBuffer(buf, ext);
              if (t.trim()) body.push(`=== ${e.fileName} ===\n${t.trim()}`);
            } catch { if (listed) note(' (no se pudo leer)'); }
            next();
          });
        });
      });
      zip.readEntry();
    });
  });
}

// Devuelve el texto de cualquier archivo admitido a partir de sus datos
async function extractBuffer(buf, ext) {
  if (ext === '.pdf') return (await readPdf(buf)).join('\n\n');
  if (ext === '.docx') return readDocx(buf);
  if (ext === '.xlsx') return readXlsx(await loadZip(buf));
  if (ext === '.pptx') return (await readPptx(await loadZip(buf))).join('\n\n');
  if (ext === '.epub') return readEpub(await loadZip(buf));
  if (ext === '.odt') return markup(await entryText(await loadZip(buf), 'content.xml'));
  let text = decodeText(buf);
  if (ext === '.html' || ext === '.htm') text = markup(text);
  return text;
}

// Parte el texto en trozos de unos `size` caracteres, cortando donde acaba un párrafo o una frase
function split(text, size) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + size);
    if (end < text.length) {
      const win = text.slice(i, end), min = Math.floor(size * 0.6);
      const cut = Math.max(win.lastIndexOf('\n\n'), win.lastIndexOf('\f'), win.lastIndexOf('\n'), win.lastIndexOf('. '));
      if (cut >= min) end = i + cut + 1;
    }
    const piece = text.slice(i, end);
    if (piece.trim()) out.push({ start: i, text: piece });
    i = end;
  }
  return out;
}

function index(doc) {
  // Con páginas (PDF, diapositivas) ningún fragmento cruza de una página a otra, para poder citarla bien
  const pieces = [];
  if (doc.pages) {
    let off = 0;
    doc.text.split('\f').forEach((pg, i) => {
      for (const c of split(pg, CHUNK)) pieces.push({ start: off + c.start, text: c.text, page: i + 1 });
      off += pg.length + 1;
    });
  } else for (const c of split(doc.text, CHUNK)) pieces.push({ start: c.start, text: c.text, page: null });
  doc.chunks = pieces.map((c, n) => {
    const tk = tokens(c.text), tf = new Map();
    for (const w of tk) tf.set(w, (tf.get(w) || 0) + 1);
    return { n, start: c.start, text: c.text.replace(/\f/g, '\n').trim(), len: tk.length || 1, tf, page: c.page,
      pct: Math.round((c.start / Math.max(1, doc.text.length)) * 100) };
  });
  doc.df = new Map();
  for (const c of doc.chunks) for (const w of c.tf.keys()) doc.df.set(w, (doc.df.get(w) || 0) + 1);
  doc.avg = doc.chunks.reduce((a, c) => a + c.len, 0) / Math.max(1, doc.chunks.length);
}

// ---------- Ficha técnica: para archivos que no se pueden leer (programas, imágenes, comprimidos raros…) ----------
// Nunca se ejecuta ni se abre nada: solo se calcula la huella SHA-256 y se leen unos bytes de la cabecera.
const CARD = {
  es: {
    title: 'Ficha técnica del archivo (no se ha abierto ni ejecutado; solo se leyeron sus datos de cabecera)',
    name: 'Nombre', size: 'Tamaño', sha: 'Huella SHA-256', type: 'Tipo detectado por su cabecera', unknown: 'no reconocido',
    arch: 'Arquitectura', sub: 'Tipo de programa', date: 'Fecha de compilación que declara', none: 'no indicada', sig: 'Contiene firma digital (sin verificar)', yes: 'sí', no: 'no',
    gui: 'aplicación con ventana', console: 'aplicación de consola', other: 'otro', dll: 'Es una biblioteca (DLL)',
    types: { pe: 'programa o biblioteca de Windows (ejecutable PE)', zip: 'archivo ZIP', pdf: 'documento PDF', png: 'imagen PNG', jpg: 'imagen JPEG', gif: 'imagen GIF', '7z': 'archivo comprimido 7-Zip',
      rar: 'archivo comprimido RAR', gz: 'archivo comprimido GZIP', elf: 'programa de Linux (ELF)', ole: 'documento o instalador antiguo de Microsoft (.doc, .xls, .ppt, .msi…)', mp3: 'audio MP3', ogg: 'audio/vídeo Ogg', riff: 'audio o vídeo (WAV/AVI)' },
    note: 'Aviso: con esta ficha no es posible saber si el archivo es seguro. Se puede comprobar con Microsoft Defender o buscando la huella SHA-256 en virustotal.com.',
    strings: 'Textos legibles encontrados dentro del archivo (muestra sin interpretar; no es el código del programa)',
    ver: 'Datos de versión que declara el programa', vk: { CompanyName: 'Empresa', FileDescription: 'Descripción', ProductName: 'Producto', FileVersion: 'Versión del archivo', ProductVersion: 'Versión del producto', OriginalFilename: 'Nombre original', LegalCopyright: 'Copyright' },
    secs: 'Secciones del programa (nombre, tamaño, entropía de 0 a 8)', packed: 'Entropía alta (más de 7,2): suele indicar datos comprimidos o cifrados; por sí sola no demuestra nada malo',
    imps: 'Bibliotecas de Windows que importa', notable: 'Funciones llamativas que importa (muchos programas legítimos las usan; no prueban nada por sí solas)',
    cats: { red: 'red', procesos: 'procesos y memoria', registro: 'registro de Windows', 'servicios y arranque': 'servicios y arranque', 'teclado y pantalla': 'teclado, pantalla y portapapeles', cifrado: 'cifrado', archivos: 'archivos' },
    cert: 'Nombres hallados dentro de la firma digital (sin verificar)', vt: 'Consultar la huella en VirusTotal (solo busca la huella; no sube el archivo)'
  },
  en: {
    title: 'File card (it was not opened or run; only its header data was read)',
    name: 'Name', size: 'Size', sha: 'SHA-256 fingerprint', type: 'Type detected from its header', unknown: 'not recognized',
    arch: 'Architecture', sub: 'Program type', date: 'Build date it declares', none: 'not given', sig: 'Contains a digital signature (not verified)', yes: 'yes', no: 'no',
    gui: 'windowed application', console: 'console application', other: 'other', dll: 'Is a library (DLL)',
    types: { pe: 'Windows program or library (PE executable)', zip: 'ZIP archive', pdf: 'PDF document', png: 'PNG image', jpg: 'JPEG image', gif: 'GIF image', '7z': '7-Zip archive',
      rar: 'RAR archive', gz: 'GZIP archive', elf: 'Linux program (ELF)', ole: 'old Microsoft document or installer (.doc, .xls, .ppt, .msi…)', mp3: 'MP3 audio', ogg: 'Ogg audio/video', riff: 'audio or video (WAV/AVI)' },
    note: 'Notice: this card is not enough to know whether the file is safe. You can check it with Microsoft Defender or by looking up the SHA-256 fingerprint on virustotal.com.',
    strings: 'Readable text found inside the file (uninterpreted sample; this is not the program code)',
    ver: 'Version data the program declares', vk: { CompanyName: 'Company', FileDescription: 'Description', ProductName: 'Product', FileVersion: 'File version', ProductVersion: 'Product version', OriginalFilename: 'Original name', LegalCopyright: 'Copyright' },
    secs: 'Program sections (name, size, entropy from 0 to 8)', packed: 'High entropy (above 7.2): usually means compressed or encrypted data; by itself it proves nothing bad',
    imps: 'Windows libraries it imports', notable: 'Notable functions it imports (many legitimate programs use them; they prove nothing by themselves)',
    cats: { red: 'network', procesos: 'processes and memory', registro: 'Windows registry', 'servicios y arranque': 'services and startup', 'teclado y pantalla': 'keyboard, screen and clipboard', cifrado: 'encryption', archivos: 'files' },
    cert: 'Names found inside the digital signature (not verified)', vt: 'Look up the fingerprint on VirusTotal (only looks up the fingerprint; the file is not uploaded)'
  }
};

function magicOf(h) {
  const a = (x) => h.length >= x.length && x.every((b, i) => h[i] === b);
  if (a([0x4d, 0x5a])) return 'pe';
  if (a([0x50, 0x4b, 0x03, 0x04]) || a([0x50, 0x4b, 0x05, 0x06])) return 'zip';
  if (a([0x25, 0x50, 0x44, 0x46])) return 'pdf';
  if (a([0x89, 0x50, 0x4e, 0x47])) return 'png';
  if (a([0xff, 0xd8, 0xff])) return 'jpg';
  if (a([0x47, 0x49, 0x46, 0x38])) return 'gif';
  if (a([0x37, 0x7a, 0xbc, 0xaf])) return '7z';
  if (a([0x52, 0x61, 0x72, 0x21])) return 'rar';
  if (a([0x1f, 0x8b])) return 'gz';
  if (a([0x7f, 0x45, 0x4c, 0x46])) return 'elf';
  if (a([0xd0, 0xcf, 0x11, 0xe0])) return 'ole';
  if (a([0x49, 0x44, 0x33])) return 'mp3';
  if (a([0x4f, 0x67, 0x67, 0x53])) return 'ogg';
  if (a([0x52, 0x49, 0x46, 0x46])) return 'riff';
  return null;
}

// Datos de la cabecera de un programa de Windows (PE); null si no lo es
function peInfo(fd, size) {
  try {
    const dos = Buffer.alloc(64);
    if (fs.readSync(fd, dos, 0, 64, 0) < 64 || dos.readUInt16LE(0) !== 0x5a4d) return null;
    const off = dos.readUInt32LE(0x3c);
    if (off < 64 || off + 24 > size) return null;
    const h = Buffer.alloc(4 + 20 + 240);
    const got = fs.readSync(fd, h, 0, h.length, off);
    if (got < 24 + 96 || h.readUInt32LE(0) !== 0x00004550) return null;
    const machine = h.readUInt16LE(4), ts = h.readUInt32LE(8), chars = h.readUInt16LE(22), magic = h.readUInt16LE(24);
    const plus = magic === 0x20b, dirs = 24 + (plus ? 112 : 96);
    const sub = h.readUInt16LE(24 + 68);
    const secSize = got >= dirs + 8 * 5 ? h.readUInt32LE(dirs + 8 * 4 + 4) : 0;
    const arch = machine === 0x14c ? 'x86 (32 bits)' : machine === 0x8664 ? 'x64 (64 bits)' : machine === 0xaa64 ? 'ARM64' : '0x' + machine.toString(16);
    return { arch, sub, dll: (chars & 0x2000) !== 0, ts, signed: secSize > 0, off };
  } catch { return null; }
}

// Análisis estático de un programa de Windows (PE): versión, secciones, bibliotecas y funciones que importa, firma.
// Solo se leen bytes de la cabecera y tablas; nunca se ejecuta nada. Cualquier fallo devuelve lo que se haya podido leer.
const NOTABLE = [
  ['red', /^(WinHttp\w+|Internet(Open|Connect|ReadFile)\w*|URLDownloadToFile\w*|socket|connect|send|recv|WSAStartup|getaddrinfo|HttpSendRequest\w*)$/],
  ['procesos', /^(CreateProcess\w*|ShellExecute\w*|WinExec|OpenProcess|WriteProcessMemory|ReadProcessMemory|CreateRemoteThread|VirtualAlloc\w*|VirtualProtect\w*|NtUnmapViewOfSection|SetThreadContext)$/],
  ['registro', /^(RegSetValue\w*|RegCreateKey\w*|RegOpenKey\w*|RegDeleteKey\w*)$/],
  ['servicios y arranque', /^(CreateService\w*|OpenSCManager\w*|StartService\w*)$/],
  ['teclado y pantalla', /^(SetWindowsHookEx\w*|GetAsyncKeyState|GetKeyboardState|GetForegroundWindow|BitBlt|GetClipboardData)$/],
  ['cifrado', /^(Crypt\w+|BCrypt\w+)$/],
  ['archivos', /^(DeleteFile\w*|MoveFile\w*|CopyFile\w*|FindFirstFile\w*)$/]
];

function peDeep(fd, size, off) {
  const out = { sections: [], imports: [], version: {}, certNames: [], notable: {} };
  const rd = (pos, len) => {
    if (!(pos >= 0) || pos >= size || len <= 0) return Buffer.alloc(0);
    const b = Buffer.alloc(Math.min(len, size - pos)); const n = fs.readSync(fd, b, 0, b.length, pos); return b.subarray(0, n);
  };
  try {
    const h = rd(off, 24 + 240 + 40 * 96);
    const nsec = Math.min(h.readUInt16LE(6), 96), optSize = h.readUInt16LE(20), plus = h.readUInt16LE(24) === 0x20b;
    const dirs = 24 + (plus ? 112 : 96), dir = (i) => (h.length >= dirs + 8 * i + 8 ? [h.readUInt32LE(dirs + 8 * i), h.readUInt32LE(dirs + 8 * i + 4)] : [0, 0]);
    const sec = [];
    for (let i = 0; i < nsec; i++) {
      const p = 24 + optSize + i * 40;
      if (p + 40 > h.length) break;
      sec.push({ name: h.toString('latin1', p, p + 8).replace(/\0.*$/, ''), vsize: h.readUInt32LE(p + 8), va: h.readUInt32LE(p + 12), rsize: h.readUInt32LE(p + 16), raw: h.readUInt32LE(p + 20) });
    }
    const toOff = (rva) => { for (const x of sec) if (rva >= x.va && rva < x.va + Math.max(x.vsize, x.rsize)) return x.raw + (rva - x.va); return -1; };
    const cstr = (pos, max = 120) => { const b = rd(pos, max); const z = b.indexOf(0); return b.toString('latin1', 0, z < 0 ? b.length : z); };
    // secciones con su entropía (0 a 8): un valor muy alto suele indicar datos comprimidos o cifrados
    for (const x of sec) {
      const b = rd(x.raw, Math.min(x.rsize, 262144)); let e = 0;
      if (b.length > 1024) { const c = new Array(256).fill(0); for (const v of b) c[v]++; for (const n of c) if (n) { const p = n / b.length; e -= p * Math.log2(p); } }
      out.sections.push({ name: x.name || '(sin nombre)', size: x.rsize, entropy: b.length > 1024 ? e : null });
    }
    // bibliotecas y funciones importadas
    const [impRva] = dir(1), io = impRva ? toOff(impRva) : -1;
    if (io >= 0) {
      for (let i = 0; i < 300; i++) {
        const d = rd(io + i * 20, 20);
        if (d.length < 20 || d.readUInt32LE(12) === 0) break;
        const dll = cstr(toOff(d.readUInt32LE(12)), 80), thunk = toOff(d.readUInt32LE(0) || d.readUInt32LE(16)), fns = [];
        for (let k = 0; thunk >= 0 && k < 400; k++) {
          const t = rd(thunk + k * (plus ? 8 : 4), plus ? 8 : 4);
          if (t.length < (plus ? 8 : 4)) break;
          const v = plus ? Number(t.readBigUInt64LE(0)) : t.readUInt32LE(0);
          if (v === 0) break;
          if (plus ? t.readUInt32LE(4) & 0x80000000 : v & 0x80000000) { fns.push('#ord'); continue; }
          const nm = cstr(toOff(v & 0x7fffffff) + 2, 80);
          if (nm) fns.push(nm);
        }
        if (dll) out.imports.push({ dll, fns });
        for (const f of fns) for (const [cat, re] of NOTABLE) if (re.test(f)) { (out.notable[cat] = out.notable[cat] || new Set()).add(f); }
      }
    }
    // datos de versión (Empresa, Descripción, Producto…) dentro de los recursos
    const [resRva] = dir(2), ro = resRva ? toOff(resRva) : -1, rs = sec.find((x) => ro >= 0 && x.raw <= ro && ro < x.raw + x.rsize);
    if (rs) {
      const b = rd(rs.raw, Math.min(rs.rsize, 6 * 1024 * 1024));
      for (const key of ['CompanyName', 'FileDescription', 'ProductName', 'FileVersion', 'ProductVersion', 'OriginalFilename', 'LegalCopyright']) {
        const k = b.indexOf(Buffer.from(key + '\0', 'utf16le'));
        if (k < 6) continue;
        const start = k - 6, vlen = b.readUInt16LE(start + 2), type = b.readUInt16LE(start + 4);
        if (type > 1 || vlen < 1 || vlen > 200) continue;
        const vs = start + (((6 + (key.length + 1) * 2) + 3) & ~3);
        const v = b.toString('utf16le', vs, vs + vlen * 2).replace(/\0.*$/s, '').trim();
        if (v) out.version[key] = v.slice(0, 120);
      }
    }
    // nombres que aparecen en el certificado de firma (sin verificar nada)
    const [secOff, secLen] = dir(4);
    if (secOff && secLen > 0 && secLen < 2 * 1024 * 1024) {
      const names = new Set();
      for (const m of rd(secOff, Math.min(secLen, 65536)).toString('latin1').matchAll(/[\x20-\x7e]{6,80}/g)) {
        if (/Corporation|Corp\b|LLC|Ltd|Inc\b|GmbH|S\.A\.|DigiCert|Sectigo|GlobalSign|Microsoft|Google|Authority|Timestamp|VeriSign/i.test(m[0])) names.add(m[0].trim());
        if (names.size >= 6) break;
      }
      out.certNames = [...names];
    }
  } catch { /* se devuelve lo que se haya podido leer */ }
  return out;
}

// Textos legibles que hay dentro de un archivo binario (como el programa «strings»): nombres, direcciones, bibliotecas…
function stringsSample(file, size) {
  const take = (fd, pos, len) => { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, pos); return b.subarray(0, n).toString('latin1'); };
  let chunk = '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      chunk = take(fd, 0, Math.min(size, 6 * 1024 * 1024));
      if (size > 8 * 1024 * 1024) chunk += '\n' + take(fd, size - 2 * 1024 * 1024, 2 * 1024 * 1024);
    } finally { fs.closeSync(fd); }
  } catch { return []; }
  const found = new Map();
  const add = (t) => {
    t = t.trim();
    if (t.length < 6 || t.length > 140 || (t.match(/[A-Za-z]/g) || []).length < 4 || found.has(t)) return;
    let score = 0;
    if (/https?:\/\//i.test(t)) score += 5;
    if (/\.(dll|exe|sys)\b/i.test(t)) score += 3;
    if (/copyright|company|product|description|original|version|publisher|signed|verisign|digicert/i.test(t)) score += 4;
    if (/HKEY|\\Software\\|powershell|cmd\.exe|%appdata%|\.onion|password|token/i.test(t)) score += 3;
    if (score === 0) {                       // sin pistas claras: solo frases hechas de palabras reales (no restos de código máquina)
      const isWord = (w) => {
        if (w.length < 4 || !/^[A-Z]?[a-z]+$/.test(w)) return false;
        const v = (w.match(/[aeiou]/gi) || []).length / w.length;
        return v >= 0.28 && v <= 0.7 && !/[^aeiou]{4,}/i.test(w);
      };
      const nat = t.split(/[^A-Za-z]+/).filter(isWord).join('').length;
      if (nat / t.length < 0.6) return;
      if (!/\s/.test(t) && t.replace(/[^A-Za-z]/g, '').length < 8) return;     // una palabra suelta corta casi nunca es útil
    }
    found.set(t, score);
  };
  for (const m of chunk.matchAll(/[\x20-\x7e]{6,}/g)) add(m[0]);
  for (const m of chunk.matchAll(/(?:[\x20-\x7e]\x00){6,}/g)) add(m[0].replace(/\x00/g, ''));
  const all = [...found.entries()];
  const top = all.filter(([, sc]) => sc > 0).sort((a, b) => b[1] - a[1]).slice(0, 80).map(([t]) => t);
  const rest = all.filter(([, sc]) => sc === 0).slice(0, 25).map(([t]) => t);
  let out = [], used = 0;
  for (const t of [...top, ...rest]) { if (used + t.length > 5000) break; out.push(t); used += t.length + 3; }
  return out;
}

function sha256File(file) {
  return new Promise((ok, fail) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (c) => h.update(c)).on('end', () => ok(h.digest('hex'))).on('error', fail);
  });
}

const fmtBytes = (n) => (n >= 2 ** 30 ? (n / 2 ** 30).toFixed(1) + ' GB' : n >= 2 ** 20 ? (n / 2 ** 20).toFixed(1) + ' MB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' bytes');

async function fileCard(file, st, lang) {
  const C = CARD[lang === 'en' ? 'en' : 'es'], num = lang === 'en' ? 'en-US' : 'es-ES';
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, 'r');
  let kind = null, pe = null, deep = null;
  try { const n = fs.readSync(fd, head, 0, 16, 0); kind = magicOf(head.subarray(0, n)); pe = kind === 'pe' ? peInfo(fd, st.size) : null; deep = pe ? peDeep(fd, st.size, pe.off) : null; }
  finally { fs.closeSync(fd); }
  const sha = await sha256File(file);
  const lines = [C.title, '', `${C.name}: ${path.basename(file)}`, `${C.size}: ${st.size.toLocaleString(num)} bytes (${fmtBytes(st.size)})`, `${C.sha}: ${sha}`,
    `${C.type}: ${kind ? C.types[kind] : C.unknown}`];
  if (pe) {
    const d = pe.ts > 631152000 && pe.ts < Date.now() / 1000 + 86400 ? new Date(pe.ts * 1000).toISOString().slice(0, 10) : C.none;
    lines.push(`${C.arch}: ${pe.arch}`, `${C.sub}: ${pe.sub === 2 ? C.gui : pe.sub === 3 ? C.console : C.other}`, `${C.dll}: ${pe.dll ? C.yes : C.no}`,
      `${C.date}: ${d}`, `${C.sig}: ${pe.signed ? C.yes : C.no}`);
    const vi = Object.entries(deep.version).map(([k, v]) => `- ${C.vk[k]}: ${v}`);
    if (vi.length) lines.push('', `${C.ver}:`, ...vi);
    if (deep.certNames.length) lines.push('', `${C.cert}:`, ...deep.certNames.map((x) => '- ' + x));
    if (deep.sections.length) {
      lines.push('', `${C.secs}:`, ...deep.sections.slice(0, 14).map((x) => `- ${x.name}: ${fmtBytes(x.size)}${x.entropy === null ? '' : ', ' + x.entropy.toFixed(1)}`));
      if (deep.sections.some((x) => x.entropy !== null && x.entropy > 7.2)) lines.push(C.packed);
    }
    if (deep.imports.length) {
      lines.push('', `${C.imps}: ${deep.imports.slice(0, 40).map((x) => x.dll).join(', ')}${deep.imports.length > 40 ? ', …' : ''}`);
      const cats = Object.entries(deep.notable).map(([c, set]) => `- ${C.cats[c]}: ${[...set].slice(0, 8).join(', ')}`);
      if (cats.length) lines.push('', `${C.notable}:`, ...cats);
    }
  }
  if (pe || kind) lines.push('', `${C.vt}:`, `https://www.virustotal.com/gui/file/${sha}`);
  const st2 = stringsSample(file, st.size);
  if (st2.length) lines.push('', `${C.strings}:`, ...st2.map((x) => '- ' + x));
  lines.push('', C.note);
  return lines.join('\n');
}

async function open(file, onProgress = () => {}, lang = 'es') {
  if (typeof file !== 'string' || !file) throw new Error('invalid-request');
  const ext = path.extname(file).toLowerCase();
  let st;
  try { st = fs.statSync(file); } catch { throw new Error('doc-read-failed'); }
  if (!st.isFile()) throw new Error('doc-read-failed');
  const known = EXT.includes(ext);
  const asText = !known && !BINARY_EXT.includes(ext) && st.size <= MAX_FILE && looksLikeText(file);
  const card = !known && !asText;
  if (st.size > (card || ext === '.zip' ? MAX_CARD : MAX_FILE)) throw new Error('doc-too-big');
  try {
    let text, pages = null;
    if (card) text = await fileCard(file, st, lang);
    else if (ext === '.zip') text = await readZipFile(file, path.basename(file));
    else {
      const buf = fs.readFileSync(file);
      if (ext === '.pdf') { const p = await readPdf(buf, onProgress); pages = p.length; text = p.join('\f'); }
      else if (ext === '.pptx') { const sl = await readPptx(await loadZip(buf)); pages = sl.length; text = sl.join('\f'); }
      else text = await extractBuffer(buf, asText ? '.txt' : ext);
      text = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
      if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS);
      if (text.replace(/[\s\f]/g, '').length < 20) throw new Error('doc-no-text');
    }
    const doc = { name: path.basename(file), text, pages, kind: card ? 'card' : 'text' };
    index(doc);
    const id = crypto.randomBytes(8).toString('hex');
    docs.set(id, doc);
    if (docs.size > 3) docs.delete(docs.keys().next().value);   // solo se guardan los 3 últimos
    return { id, name: doc.name, chars: text.length, pages, parts: Math.ceil(text.length / SUMMARY_PART), kind: doc.kind };
  } catch (e) {
    const out = new Error(KNOWN.has(e.message) ? e.message : 'doc-read-failed');
    if (!KNOWN.has(e.message)) out.detail = String(e.message || e).slice(0, 120);
    throw out;
  }
}

const get = (id) => { const d = docs.get(String(id)); if (!d) throw new Error('doc-not-found'); return d; };
const label = (c) => (c.page ? `[p. ${c.page}]` : `[≈${c.pct} %]`);

// Fragmentos del documento que más se parecen a la pregunta (BM25). Si el documento es corto, se entrega entero.
function context(id, query, budget = 10000) {
  const doc = get(id);
  if (doc.text.length <= budget) {
    return { text: doc.chunks.map((c) => `${label(c)} ${c.text}`).join('\n\n'), whole: true, parts: doc.chunks.length };
  }
  const q = [...new Set(tokens(String(query || '')))];
  const N = doc.chunks.length, k1 = 1.5, b = 0.75;
  const scored = doc.chunks.map((c) => {
    let s = 0;
    for (const w of q) {
      const f = c.tf.get(w); if (!f) continue;
      const n = doc.df.get(w) || 0, idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * c.len / doc.avg));
    }
    return { c, s };
  });
  let pick = scored.filter((x) => x.s > 0).sort((x, y) => y.s - x.s);
  const noMatch = pick.length === 0;
  if (noMatch) pick = scored.slice(0, Math.ceil(budget / CHUNK)).map((x) => ({ c: x.c, s: 0 }));
  const chosen = [];
  let used = 0;
  for (const x of pick) {
    const cost = x.c.text.length + 12;
    if (used + cost > budget) { if (chosen.length) break; else continue; }
    chosen.push(x.c); used += cost;
  }
  chosen.sort((x, y) => x.n - y.n);
  return { text: chosen.map((c) => `${label(c)} ${c.text}`).join('\n\n'), whole: false, noMatch, parts: chosen.length };
}

function plan(id) {
  const doc = get(id);
  const parts = Math.max(1, Math.ceil(doc.text.length / SUMMARY_PART));
  return { chars: doc.text.length, pages: doc.pages, parts, quickParts: Math.min(QUICK_PARTS, parts), secPerPart: SEC_PER_PART };
}

const SYS = {
  es: {
    map: 'Resume el siguiente fragmento de un documento en 4 a 6 frases, conservando nombres, cifras e ideas principales. Responde solo con el resumen, en español.',
    join: 'Une estos resúmenes parciales, en orden, en un único resumen coherente de 8 a 10 frases, sin repetir. Responde solo con el resumen, en español.',
    final: 'Con estos resúmenes parciales del documento «{name}», escribe un resumen final claro: primero una frase sobre de qué trata, después los puntos principales en una lista breve (máximo 8) y por último una conclusión. Responde en español.'
  },
  en: {
    map: 'Summarize the following part of a document in 4 to 6 sentences, keeping names, figures and main ideas. Reply only with the summary, in English.',
    join: 'Merge these partial summaries, in order, into one coherent summary of 8 to 10 sentences, without repeating. Reply only with the summary, in English.',
    final: 'Using these partial summaries of the document “{name}”, write a clear final summary: first one sentence about what it is about, then the main points as a short list (8 at most) and finally a conclusion. Reply in English.'
  }
};

function sample(items, n) {
  if (items.length <= n) return items;
  const out = [];
  for (let i = 0; i < n; i++) out.push(items[Math.round((i * (items.length - 1)) / (n - 1))]);
  return out;
}
const aborted = () => { const e = new Error('aborted'); e.name = 'AbortError'; return e; };

// complete(messages, maxTokens, { timeoutMs, signal }) es llama.complete. mode: 'quick' | 'full'
async function summarize(id, { mode = 'quick', lang = 'es', onProgress = () => {}, signal, complete } = {}) {
  const doc = get(id);
  const L = lang === 'en' ? 'en' : 'es';
  const all = split(doc.text.replace(/\f/g, '\n'), SUMMARY_PART).map((c) => c.text);
  const parts = mode === 'full' ? all : sample(all, QUICK_PARTS);
  const call = async (system, user, max) => {
    if (signal && signal.aborted) throw aborted();
    const t0 = Date.now();
    const out = await complete([{ role: 'system', content: system }, { role: 'user', content: user }], max, { timeoutMs: 300000, signal });
    if (signal && signal.aborted) throw aborted();
    return { out, ms: Date.now() - t0 };
  };
  let spent = 0, done = 0;
  const partial = [];
  for (let i = 0; i < parts.length; i++) {
    const r = await call(SYS[L].map, parts[i], 220);
    spent += r.ms; done++;
    partial.push(r.out);
    onProgress({ phase: 'map', i: i + 1, n: parts.length, etaSec: Math.round(((spent / done) * (parts.length - done)) / 1000) });
  }
  let level = partial;
  while (level.length > 1 && level.join('\n\n').length > 9000) {
    const groups = [];
    let cur = [], len = 0;
    for (const s of level) { if (len + s.length > 8000 && cur.length) { groups.push(cur); cur = []; len = 0; } cur.push(s); len += s.length; }
    if (cur.length) groups.push(cur);
    if (groups.length === level.length) break;           // no se puede reducir más
    const next = [];
    for (let g = 0; g < groups.length; g++) {
      onProgress({ phase: 'reduce', i: g + 1, n: groups.length, etaSec: 0 });
      next.push((await call(SYS[L].join, groups[g].join('\n\n'), 260)).out);
    }
    level = next;
  }
  onProgress({ phase: 'final', i: 1, n: 1, etaSec: 0 });
  const text = (await call(SYS[L].final.replace('{name}', doc.name), level.join('\n\n').slice(0, 12000), 420)).out;
  return { text, usedParts: parts.length, totalParts: all.length, mode: mode === 'full' ? 'full' : 'quick' };
}

const remove = (id) => { docs.delete(String(id)); };

module.exports = { open, context, plan, summarize, remove, EXT, SUMMARY_PART };
