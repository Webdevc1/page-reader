// Takes pages from the "Send to Page Reader" button in Chrome. Only this computer can reach it, and only that button is let in.
const http = require('http');
const PORT = 47831, FROM = 'chrome-extension://lfhjdhcheamdmpopglmjlhfbaklcahlh', MOST = 80 * 1024 * 1024;

function listen(onPage, port = PORT) {
  const server = http.createServer((q, r) => {
    const end = (code, more = {}) => { r.writeHead(code, { 'access-control-allow-origin': FROM, ...more }); r.end(); };
    // A website could try to call this address too: its Origin gives it away, and a renamed host does as well.
    if (q.headers.origin !== FROM || q.headers.host !== `127.0.0.1:${port}` || q.url !== '/send') { r.writeHead(403); return r.end(); }
    if (q.method === 'OPTIONS') return end(204, { 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST' });
    if (q.method !== 'POST') return end(405);
    const parts = []; let size = 0, over = false;
    q.on('data', d => { size += d.length; if (size > MOST) { over = true; parts.length = 0; } else if (!over) parts.push(d); });
    q.on('end', () => {
      if (over) return end(413);
      let p; try { p = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return end(400); }
      const s = k => (typeof p?.[k] === 'string' ? p[k] : '');
      if (!/^https?:\/\//i.test(s('url')) || !(s('html') || s('text') || s('pdf') || p.link === true)) return end(400);
      end(204); onPage({ url: s('url'), title: s('title').slice(0, 300), html: s('html'), text: s('text'), pdf: s('pdf'), link: p.link === true });
    });
  });
  server.on('error', () => { });      // the port is taken: everything else in the reader still works
  server.listen(port, '127.0.0.1');
  return server;
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// The copy as a page of its own: pictures and styles still come from the website, and nothing in it can run.
function toHtml(p) {
  if (p.text) return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(p.title)}</title><style>body{font:19px/1.65 Georgia,serif;max-width:38em;margin:48px auto;padding:0 24px;color:#0c2a33;background:#eef5f5}</style></head><body><main>${p.text.split(/\n\s*\n/).map(t => `<p>${esc(t.trim()).replace(/\n/g, ' ')}</p>`).join('\n')}</main></body></html>`;
  const head = `<base href="${esc(p.url)}">`, html = p.html.replace(/^\s*<!doctype[^>]*>/i, '');
  return '<!doctype html>' + (/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + head) : head + html);
}
const RULES = "default-src 'none'; img-src https: http: data:; media-src https: http:; style-src https: http: 'unsafe-inline'; font-src https: http: data:; form-action 'none'";

module.exports = { listen, toHtml, RULES, PORT, FROM };
