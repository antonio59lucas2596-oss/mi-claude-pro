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
const ZIP_FILES = 2000;
const TEXT_EXT = ['.txt', '.md', '.csv', '.json', '.js', '.py', '.html', '.htm', '.css', '.log', '.xml', '.yml', '.yaml'];
const PACK_EXT = ['.zip', '.epub', '.xlsx', '.pptx', '.odt'];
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
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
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

// Contenido de un ZIP: lista de archivos y, de los que se pueden leer, su texto
async function readZip(zip, zipName) {
  const files = Object.values(zip.files).filter((e) => !e.dir).slice(0, ZIP_FILES);
  const list = [], body = [];
  let total = 0;
  for (const e of files) {
    const ext = path.extname(e.name).toLowerCase(), size = declared(e);
    const readable = ['.pdf', '.docx', '.xlsx', '.pptx', '.odt', '.epub', ...TEXT_EXT].includes(ext);
    let note = '';
    if (!readable) note = ' (no se lee: tipo no admitido)';
    else if (size > ZIP_ENTRY || total + size > ZIP_TOTAL) note = ' (no se lee: demasiado grande)';
    list.push(`- ${e.name} (${size} bytes)${note}`);
    if (note) continue;
    try {
      const buf = Buffer.from(await e.async('uint8array'));
      total += buf.length;
      const t = await extractBuffer(buf, ext);
      if (t.trim()) body.push(`=== ${e.name} ===\n${t.trim()}`);
    } catch { list[list.length - 1] += ' (no se pudo leer)'; }
  }
  return `Contenido del ZIP «${zipName}» (${files.length} archivos):\n${list.join('\n')}\n\n${body.join('\n\n')}`;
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
    note: 'Aviso: con esta ficha no es posible saber si el archivo es seguro. Se puede comprobar con Microsoft Defender o buscando la huella SHA-256 en virustotal.com.'
  },
  en: {
    title: 'File card (it was not opened or run; only its header data was read)',
    name: 'Name', size: 'Size', sha: 'SHA-256 fingerprint', type: 'Type detected from its header', unknown: 'not recognized',
    arch: 'Architecture', sub: 'Program type', date: 'Build date it declares', none: 'not given', sig: 'Contains a digital signature (not verified)', yes: 'yes', no: 'no',
    gui: 'windowed application', console: 'console application', other: 'other', dll: 'Is a library (DLL)',
    types: { pe: 'Windows program or library (PE executable)', zip: 'ZIP archive', pdf: 'PDF document', png: 'PNG image', jpg: 'JPEG image', gif: 'GIF image', '7z': '7-Zip archive',
      rar: 'RAR archive', gz: 'GZIP archive', elf: 'Linux program (ELF)', ole: 'old Microsoft document or installer (.doc, .xls, .ppt, .msi…)', mp3: 'MP3 audio', ogg: 'Ogg audio/video', riff: 'audio or video (WAV/AVI)' },
    note: 'Notice: this card is not enough to know whether the file is safe. You can check it with Microsoft Defender or by looking up the SHA-256 fingerprint on virustotal.com.'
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
    return { arch, sub, dll: (chars & 0x2000) !== 0, ts, signed: secSize > 0 };
  } catch { return null; }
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
  let kind = null, pe = null;
  try { const n = fs.readSync(fd, head, 0, 16, 0); kind = magicOf(head.subarray(0, n)); pe = kind === 'pe' ? peInfo(fd, st.size) : null; }
  finally { fs.closeSync(fd); }
  const sha = await sha256File(file);
  const lines = [C.title, '', `${C.name}: ${path.basename(file)}`, `${C.size}: ${st.size.toLocaleString(num)} bytes (${fmtBytes(st.size)})`, `${C.sha}: ${sha}`,
    `${C.type}: ${kind ? C.types[kind] : C.unknown}`];
  if (pe) {
    const d = pe.ts > 631152000 && pe.ts < Date.now() / 1000 + 86400 ? new Date(pe.ts * 1000).toISOString().slice(0, 10) : C.none;
    lines.push(`${C.arch}: ${pe.arch}`, `${C.sub}: ${pe.sub === 2 ? C.gui : pe.sub === 3 ? C.console : C.other}`, `${C.dll}: ${pe.dll ? C.yes : C.no}`,
      `${C.date}: ${d}`, `${C.sig}: ${pe.signed ? C.yes : C.no}`);
  }
  lines.push('', C.note);
  return lines.join('\n');
}

async function open(file, onProgress = () => {}, lang = 'es') {
  if (typeof file !== 'string' || !file) throw new Error('invalid-request');
  const ext = path.extname(file).toLowerCase();
  let st;
  try { st = fs.statSync(file); } catch { throw new Error('doc-read-failed'); }
  if (!st.isFile()) throw new Error('doc-read-failed');
  const card = !EXT.includes(ext);
  if (st.size > (card ? MAX_CARD : MAX_FILE)) throw new Error('doc-too-big');
  try {
    let text, pages = null;
    if (card) text = await fileCard(file, st, lang);
    else {
      const buf = fs.readFileSync(file);
      if (ext === '.pdf') { const p = await readPdf(buf, onProgress); pages = p.length; text = p.join('\f'); }
      else if (ext === '.pptx') { const sl = await readPptx(await loadZip(buf)); pages = sl.length; text = sl.join('\f'); }
      else if (ext === '.zip') text = await readZip(await loadZip(buf), path.basename(file));
      else text = await extractBuffer(buf, ext);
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
  } catch (e) { throw new Error(KNOWN.has(e.message) ? e.message : 'doc-read-failed'); }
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
