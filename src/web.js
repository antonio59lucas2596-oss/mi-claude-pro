// Búsqueda web SIN claves ni cuentas (DuckDuckGo). Solo se envía la consulta que la persona aprobó.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MiClaudePRO';
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

async function search(query) {
  const q = String(query || '').trim().slice(0, 200);
  if (!q) throw new Error('Consulta vacía');
  const res = await fetch('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body: 'q=' + encodeURIComponent(q) + '&kl=es-es',
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw new Error('El buscador respondió con error (' + res.status + ')');
  const html = await res.text();
  const out = [];
  const re = /<a[^>]*class="result__a"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  const tag = /<a[^>]*class="result__a"[^>]*>/g;
  const hrefs = (html.match(tag) || []).map((t) => (t.match(/href="([^"]+)"/) || [])[1]);
  let m, i = 0;
  while ((m = re.exec(html)) && out.length < 5) {
    let url = hrefs[i++] || '';
    try {
      const u = new URL(url.startsWith('//') ? 'https:' + url : url, 'https://duckduckgo.com');
      url = u.searchParams.get('uddg') || u.href;
    } catch { continue; }
    if (!/^https?:\/\//.test(url)) continue;
    out.push({ title: strip(m[1]).slice(0, 150), url: url.slice(0, 300), snippet: strip(m[2]).slice(0, 300) });
  }
  if (!out.length) throw new Error('No hubo resultados (el buscador puede estar bloqueando la consulta).');
  return out;
}
module.exports = { search };
