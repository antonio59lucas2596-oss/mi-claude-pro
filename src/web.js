// Búsqueda web SIN claves ni cuentas (DuckDuckGo). Solo se envía la consulta que la persona aprobó.
// Devuelve códigos de error (no frases): la interfaz los traduce al idioma elegido.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MiClaudePRO';
const MAX_HTML = 2 * 1024 * 1024;

const safeChar = (n) => (n > 31 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff)) ? String.fromCodePoint(n) : ' ';
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_m, h) => safeChar(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_m, d) => safeChar(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&'); // siempre el último, para no decodificar dos veces
const strip = (s) => decode(s.replace(/<[^>]+>/g, '')).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

async function search(query, lang = 'es') {
  const q = String(query || '').trim().slice(0, 200);
  if (!q) throw new Error('empty-query');
  const kl = lang === 'en' ? 'us-en' : 'es-es';

  let res;
  try {
    res = await fetch('https://html.duckduckgo.com/html/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
      body: 'q=' + encodeURIComponent(q) + '&kl=' + kl,
      signal: AbortSignal.timeout(20000)
    });
  } catch { throw new Error('search-failed'); }
  if (res.status === 202 || res.status === 403 || res.status === 429) throw new Error('search-blocked');
  if (!res.ok) throw new Error('search-failed');

  const html = (await res.text()).slice(0, MAX_HTML);
  const anchors = [...html.matchAll(/<a[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*>([\s\S]*?)<\/a>/g)];
  if (!anchors.length) throw new Error('search-blocked'); // página de comprobación o formato cambiado

  const out = [];
  for (let k = 0; k < anchors.length && out.length < 5; k++) {
    const a = anchors[k];
    const start = a.index + a[0].length;
    const end = k + 1 < anchors.length ? anchors[k + 1].index : html.length;
    const sn = html.slice(start, end).match(/<a[^>]*class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/a>/);

    const href = (a[0].match(/href="([^"]+)"/) || [])[1];
    if (!href) continue;
    let url = '';
    try {
      const raw = decode(href);
      const u = new URL(raw.startsWith('//') ? 'https:' + raw : raw, 'https://duckduckgo.com');
      url = u.searchParams.get('uddg') || '';       // los anuncios no traen este dato: se descartan
      const t = new URL(url);
      if (!/^https?:$/.test(t.protocol) || /(^|\.)duckduckgo\.com$/.test(t.hostname)) continue;
      url = t.href;
    } catch { continue; }

    out.push({
      title: strip(a[1]).slice(0, 150),
      url: url.slice(0, 300),
      snippet: sn ? strip(sn[1]).slice(0, 300) : ''
    });
  }
  if (!out.length) throw new Error('no-results');
  return out;
}

module.exports = { search };