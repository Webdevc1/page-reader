// Shows a PDF, or a picture with text in it, as real pages with an invisible text layer on top.
// Every piece of text gets marks (data-b, data-k ...) that page/scan.js reads to know what to say and light up.
import { layout } from './layout.js';
const $ = id => document.getElementById(id), root = document.documentElement;
const args = new URLSearchParams(location.search), STEP = 100;
const from = Math.max(1, +args.get('from') || 1);
const done = (state, msg) => { root.dataset.pdf = state; $('msg').textContent = msg || ''; $('msg').hidden = !msg; };
// the reader's side panels make the window narrower: shrink the pages with it
const fit = () => { const w = Math.max(0, ...holders.map(h => parseFloat(h.el.style.width))); $('pages').style.zoom = w ? Math.min(1, (innerWidth - 24) / w) : 1; };
addEventListener('resize', fit);
const holders = [];      // one per page: { el, w, h, draw }

function addPage(w, h, n, scale) {
  const el = document.createElement('section'); el.className = 'page'; el.dataset.page = n;
  el.style.cssText = `width:${w * scale}px;height:${h * scale}px;contain-intrinsic-size:${w * scale}px ${h * scale}px`;
  $('pages').append(el); return el;
}
// Our own text spans, for text that was recognised in a picture.
function overlay(el, lines, scale) {
  const box = document.createElement('div'); box.className = 'text ocr'; el.append(box);
  const pen = document.createElement('canvas').getContext('2d');
  return lines.map(l => {
    const s = document.createElement('span'), size = Math.max(6, l.h * scale * 0.82); s.textContent = l.t; pen.font = `${size}px sans-serif`;
    s.style.cssText = `left:${l.x * scale}px;top:${l.y * scale}px;font:${size}px/${l.h * scale}px sans-serif;transform:scaleX(${(l.w * scale) / (pen.measureText(l.t).width || 1)})`;
    box.append(s); return s;
  });
}
function mark(pages, spans, scale) {
  const { marks, figures } = layout(pages); let words = 0;
  marks.forEach((m, p) => m.forEach((x, i) => {
    const s = spans[p][i]; if (!x || !s) return;
    s.dataset.b = x.b; s.dataset.k = x.k; if (x.sp) s.dataset.sp = ''; if (x.hy) s.dataset.hy = ''; words++;
  }));
  // recognised text comes in any order: put the layer itself in reading order, so highlights and selection follow it
  marks.forEach((m, p) => { if (pages[p].ocr) m.map((x, i) => [x ? x.o : 1e9 + i, spans[p][i]]).sort((a, b) => a[0] - b[0]).forEach(([, s]) => s.parentElement.append(s)); });
  for (const f of figures) {
    const d = document.createElement('div'); d.className = 'fig'; d.dataset.cap = f.text;
    d.style.cssText = `left:${f.x * scale}px;top:${f.y * scale}px;width:${f.w * scale}px;height:${f.h * scale}px`; holders[f.p].el.append(d);
  }
  return words;
}

async function pdf() {
  const lib = await import('./lib/pdf.min.mjs'), at = f => new URL('lib/' + f, location.href).href;
  lib.GlobalWorkerOptions.workerSrc = at('pdf.worker.min.mjs');
  let doc;
  try {
    doc = await lib.getDocument({ url: 'file?' + args.get('id'), standardFontDataUrl: at('standard_fonts/'), wasmUrl: at('wasm/'), iccUrl: at('iccs/'), isEvalSupported: false, enableXfa: false }).promise;
  } catch (e) { return done('error', e.name === 'PasswordException' ? 'This PDF is locked with a password, so it can’t be read here.' : 'This PDF could not be opened. It may be damaged.'); }
  const meta = await doc.getMetadata().catch(() => null), given = (meta?.info?.Title || '').trim();
  const to = Math.min(doc.numPages, from + STEP - 1), pages = [], spans = [];
  if (doc.numPages > STEP) {
    const link = (n, t) => { const a = document.createElement('a'), q = new URLSearchParams(args); q.set('from', n); a.href = '?' + q; a.textContent = t; return a; };
    $('bar').hidden = false; $('bar').append(...(from > 1 ? [link(Math.max(1, from - STEP), 'Earlier pages')] : []), `Pages ${from} to ${to} of ${doc.numPages}`, ...(to < doc.numPages ? [link(to + 1, 'Next pages')] : []));
  }
  let letters = 0;
  for (let n = from; n <= to; n++) {
    const page = await doc.getPage(n), v1 = page.getViewport({ scale: 1 }), scale = Math.min(2, Math.max(0.6, Math.min(980, innerWidth - 60) / v1.width)), viewport = page.getViewport({ scale });
    const el = addPage(v1.width, v1.height, n, scale); el.style.setProperty('--total-scale-factor', scale); el.style.setProperty('--scale-factor', scale); el.style.setProperty('--user-unit', 1);
    const content = await page.getTextContent(), box = document.createElement('div'); box.className = 'text'; el.append(box);
    const layer = new lib.TextLayer({ textContentSource: content, container: box, viewport }); await layer.render();
    const its = content.items.filter(i => i.str !== undefined);
    spans.push(layer.textDivs);
    pages.push({ w: v1.width, h: v1.height, items: its.map(i => { const t = lib.Util.transform(v1.transform, i.transform), h = Math.hypot(t[2], t[3]); letters += i.str.trim().length; return { s: i.str, x: t[4], y: t[5] - h, w: i.width, h, font: i.fontName, mono: /mono/i.test(content.styles[i.fontName]?.fontFamily || ''), turned: Math.abs(t[1]) > 0.3 * Math.abs(t[0]) }; }) });
    holders.push({ el, scale, draw: () => draw(page, el, scale) });
    if (n === from) $('msg').hidden = true;
    if ((n - from) % 10 === 9) await new Promise(r => setTimeout(r));      // keep the window alive on long ones
  }
  watch(); fit();
  const big = pages[0].items.filter(i => !i.turned && i.s.trim()).reduce((a, i) => Math.max(a, i.h), 0);
  const first = pages[0].items.filter(i => !i.turned && i.y < pages[0].h * 0.5 && i.h > big * 0.95).map(i => i.s).join(' ').replace(/\s+/g, ' ').trim();
  document.title = given && !/^(untitled|microsoft word|.*\.(?:docx?|tex|dvi|pdf|indd))/i.test(given) ? given : from === 1 && first.length > 8 && first.length < 200 ? first : args.get('name') || 'PDF';
  if (letters < 40 * pages.length) { root.dataset.pages = pages.length; return done('scan'); }      // pictures of pages: main.js asks Windows to read them
  mark(pages, spans, 1 && holders[0].scale);
  done('ready');
}
async function draw(page, el, scale) {
  const dpr = Math.min(2, Math.max(devicePixelRatio, 1.5)), viewport = page.getViewport({ scale: scale * dpr }), c = document.createElement('canvas');
  c.width = viewport.width; c.height = viewport.height;
  await page.render({ canvas: c, viewport }).promise; el.prepend(c); el.dataset.drawn = '';
}
// Draw pages when they come near, and let go of far ones, so a long PDF doesn't fill the memory.
function watch() {
  const near = new IntersectionObserver(es => { for (const e of es) {
    const h = holders.find(h => h.el === e.target);
    if (e.isIntersecting && !h.busy && !('drawn' in h.el.dataset)) { h.busy = true; h.draw().catch(() => { }).finally(() => { h.busy = false; }); }
    else if (!e.isIntersecting && 'drawn' in h.el.dataset && !('keep' in h.el.dataset)) { h.el.querySelector('canvas')?.remove(); delete h.el.dataset.drawn; }
  } }, { rootMargin: '150% 0px' });
  for (const h of holders) near.observe(h.el);
}

async function picture() {
  root.dataset.kind = 'screen'; document.title = args.get('name') || 'Your screen';
  const img = new Image(); img.src = 'file?' + args.get('id'); await img.decode();
  const scale = Math.min(1, (innerWidth - 30) / img.naturalWidth), el = addPage(img.naturalWidth, img.naturalHeight, 1, scale); el.append(img); el.dataset.drawn = '';
  holders.push({ el, scale, w: img.naturalWidth, h: img.naturalHeight }); root.dataset.pages = 1; done('scan');
}
// Text recognised by Windows comes back here: [{ page, w, h, lines: [{ t, x, y, w, h }] }], measured on a picture w wide.
addEventListener('reader-ocr', e => {
  const got = JSON.parse(e.detail), pages = [], spans = [];
  holders.forEach((h, n) => {
    const p = got.find(g => g.page === n) || { w: 1, h: 1, lines: [] }, scale = h.el.clientWidth / p.w;
    spans.push(overlay(h.el, p.lines, scale)); h.scale = scale;
    pages.push({ w: p.w, h: p.h, ocr: true, items: p.lines.map(l => ({ s: l.t, x: l.x, y: l.y, w: l.w, h: l.h })) });
  });
  mark(pages, spans, 1); done('ready');
});
(args.get('kind') === 'picture' ? picture() : pdf()).catch(e => done('error', 'This could not be opened: ' + e.message));
