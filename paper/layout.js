// A PDF only knows where letters go. This works out what belongs together: lines, paragraphs, headings,
// and what nobody wants read aloud (page numbers, running headers, footnotes, references, formulas, labels in figures).
// in:  pages [{ w, h, ocr, items: [{ s, x, y, w, h, font, mono, turned }] }], y from the top
// out: per page, per item: null (skip) or { b: block number, k: 'heading' | 'text' | 'code', sp: space before, hy: drop the hyphen at its end }
const CAPTION = /^(?:figure|fig\.?|table|algorithm|listing|chart)\s*\d+/i;
const REFS = /^(?:\d+\.?\s*)?(?:references|bibliography|literature cited|works cited)\s*$/i;
const KNOWN = /^(?:abstract|introduction|background|related work|methods?|methodology|results?|discussion|conclusions?|summary|acknowledge?ments?|references|bibliography|appendix(?: [A-Z])?|preface|contents)\s*:?$/i;
const NUMBERED = /^(?:\d{1,2}(?:\.\d{1,2}){0,3}\.?|[IVX]{1,5}\.|[A-Z]\.(?:\d+\.?)*|chapter \d+[.:]?)\s+\p{Lu}[^.!?]{2,90}$/iu;
const LEGAL = /^(?:permission to make|copyright\b|©|\(c\) \d{4}|this work is licensed|all rights reserved|\d{4} IEEE\b|preprint\b|arxiv:)/i;
const ENDS = /[.?!:;।]["'”’)\]]*\s*$/;

const most = (list, key, weight) => { const m = new Map(); for (const x of list) m.set(key(x), (m.get(key(x)) || 0) + weight(x)); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0]; };

function linesOf(page) {
  const lines = []; let cur = null;
  page.items.forEach((it, i) => {
    if (it.turned || !it.s) return;
    const blank = !it.s.trim();
    if (blank) { if (cur) cur.gap = true; return; }
    const base = it.y + it.h, same = cur && !page.ocr && Math.abs(base - cur.base) < 0.6 * Math.max(it.h, cur.h) && it.x > cur.x1 - it.h && it.x - cur.x1 < 2.2 * cur.h;
    if (!same) { cur = { items: [], x0: it.x, x1: it.x, y0: it.y, y1: base, base, h: it.h, text: '' }; lines.push(cur); }
    const sp = cur.items.length > 0 && (cur.gap || it.x - cur.x1 > 0.16 * cur.h);
    cur.gap = false;
    // small raised numbers are footnote and citation marks
    if (cur.items.length && it.h < cur.h * 0.82 && base < cur.base - cur.h * 0.12 && /^[\d,*†‡§\s]+$/.test(it.s)) { cur.x1 = Math.max(cur.x1, it.x + it.w); return; }
    cur.items.push({ i, sp, it }); cur.text += (sp ? ' ' : '') + it.s.trim();
    cur.x1 = Math.max(cur.x1, it.x + it.w); cur.x0 = Math.min(cur.x0, it.x);
    if (it.h > cur.h) { cur.h = it.h; cur.base = base; } cur.y0 = Math.min(cur.y0, it.y); cur.y1 = Math.max(cur.y1, base);
  });
  for (const l of lines) { l.font = most(l.items, x => x.it.font, x => x.it.s.length); l.mono = l.items.every(x => x.it.mono); }
  return lines;
}

// Text recognised in a picture comes in no useful order: group lines that sit under each other, then read
// column by column where there is an empty strip between them, and top to bottom otherwise.
function ocrOrder(lines) {
  const groups = [];
  for (const l of [...lines].sort((a, b) => a.y0 - b.y0)) {
    const g = groups.filter(g => { const p = g.at(-1), over = Math.min(p.x1, l.x1) - Math.max(p.x0, l.x0); return l.y0 - p.y1 < 1.1 * Math.min(l.h, p.h) && l.y0 - p.y1 > -0.5 * l.h && over > 0.4 * Math.min(p.x1 - p.x0, l.x1 - l.x0) && l.h / p.h < 1.5 && l.h / p.h > 0.66; })
      .sort((a, b) => Math.abs(a.at(-1).x0 - l.x0) - Math.abs(b.at(-1).x0 - l.x0))[0];
    if (g) g.push(l); else groups.push([l]);
  }
  const box = g => ({ g, x0: Math.min(...g.map(l => l.x0)), x1: Math.max(...g.map(l => l.x1)), y0: g[0].y0, y1: g.at(-1).y1 });
  const cut = (bs, lo, hi) => {      // split where nothing crosses
    const s = [...bs].sort((a, b) => a[lo] - b[lo]), out = [[]]; let end = -Infinity;
    for (const b of s) { if (out.at(-1).length && b[lo] > end + 4) out.push([]); out.at(-1).push(b); end = Math.max(end, b[hi]); }
    return out;
  };
  const walk = bs => {
    if (bs.length < 2) return bs;
    const cols = cut(bs, 'x0', 'x1'); if (cols.length > 1) return cols.flatMap(walk);
    // something wide (a title, a menu bar) lies across the columns: read what is above it, then it, then what is below
    for (const wide of [...bs].sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0)).slice(0, 4)) {
      const rest = bs.filter(b => b !== wide), above = rest.filter(b => b.y0 < wide.y0), below = rest.filter(b => b.y0 >= wide.y0);
      if ([above, below].some(x => x.length > 1 && cut(x, 'x0', 'x1').length > 1)) return [...walk(above), wide, ...walk(below)];
    }
    const rows = cut(bs, 'y0', 'y1'); if (rows.length > 1) return rows.flatMap(walk);
    return [...bs].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  };
  return walk(groups.map(box)).map(b => b.g);
}

export function layout(pages) {
  const all = pages.map(linesOf), flat = all.flat();
  const bodyH = most(flat, l => Math.round(l.h * 2) / 2, l => l.text.length) || 10;
  const bodyFont = most(flat.filter(l => Math.abs(l.h - bodyH) < 1), l => l.font, l => l.text.length);
  // lines that come back at the top or bottom of several pages
  const edge = (p, l) => l.y1 < pages[p].h * 0.085 || l.y0 > pages[p].h * 0.92, shape = l => l.text.replace(/\d+/g, '#').toLowerCase();
  const seen = new Map(); all.forEach((ls, p) => { for (const s of new Set(ls.filter(l => edge(p, l)).map(shape))) seen.set(s, (seen.get(s) || 0) + 1); });
  const running = (p, l) => !pages[p].ocr && edge(p, l) && (seen.get(shape(l)) >= Math.min(3, Math.max(2, pages.length * 0.3)) || /^\W*(?:page\s*)?\d+(?:\s*(?:\/|of)\s*\d+)?\W*$/i.test(l.text));

  const blocks = [];
  all.forEach((ls, p) => {
    const ocr = pages[p].ocr, chains = ocr ? ocrOrder(ls) : [ls.filter(l => !running(p, l))];
    for (const chain of chains) {
      let b = null;
      const width = Math.max(...chain.map(l => l.x1 - l.x0), 1);
      chain.forEach((l, n) => {
        const last = b?.lines.at(-1), size = l.h / (last?.h || l.h);
        const alone = !ocr && l.x1 - l.x0 < width * 0.85 && l.text.length < 90 && !/[.,;]$/.test(l.text);
        const named = KNOWN.test(l.text) || (NUMBERED.test(l.text) && alone) || (alone && l.font !== bodyFont && !l.mono && /^\p{Lu}/u.test(l.text) && l.text.length > 3 && l.h >= bodyH * 0.95 && (!last || l.y0 - last.y1 > 0.35 * l.h));
        const head = named || (ocr && chain.length === 1 && l.h >= bodyH * 1.3 && !ENDS.test(l.text) && l.text.split(' ').length > 1 && l.text.split(' ').length < 13) || (!ocr && l.h >= bodyH * 1.12 && l.text.length < 200);
        const under = last && l.y0 >= last.y0 && l.y0 - last.y1 < (ocr ? 1.3 : 0.95) * Math.max(l.h, last.h) && Math.min(l.x1, last.x1) > Math.max(l.x0, last.x0);
        const inset = b && !ocr && l.x0 > b.x0 + 0.7 * l.h && l.x0 < b.x0 + 4 * l.h && ENDS.test(last.text);
        const goesOn = under && (ocr ? size > 0.55 && size < 1.8 : size > 0.86 && size < 1.16) && !inset && head === b.head && !(named && !b.head) && !(head && named) && !CAPTION.test(l.text) && l.mono === b.mono;
        if (!goesOn) { b = { p, lines: [], x0: l.x0, head, mono: l.mono, ocr }; blocks.push(b); }
        b.lines.push(l); b.x0 = Math.min(b.x0, l.x0);
      });
    }
  });

  const out = pages.map(p => p.items.map(() => null)), figures = [];
  let no = 0, refs = false, prev = null, order = 0;
  for (const b of blocks) {
    const text = b.lines.map(l => l.text).join(' '), l0 = b.lines[0], h = pages[b.p].h;
    if (b.head) refs = REFS.test(text) || (refs && !(/^(?:appendix|supplement|chapter|part|[A-Z]\.?\s+\p{Lu})/iu.test(text) || KNOWN.test(text) || l0.h >= bodyH * 1.3));      // a book has references after every chapter
    const letters = (text.match(/[\p{L}\p{M}]/gu) || []).length / (text.replace(/\s/g, '').length || 1), count = text.split(/\s+/).length;
    const cap = CAPTION.test(text); if (cap && !b.ocr) figures.push({ block: b, text });
    const note = !b.ocr && l0.h < bodyH * 0.9 && l0.y0 > h * 0.65 && /^[\d*†‡§∗]/.test(text);
    if (refs || note || (!b.ocr && LEGAL.test(text)) || letters < 0.55 || (!b.head && !cap && count < (b.ocr && b.lines.length === 1 ? 10 : b.ocr ? 5 : 4) && !(count > 1 && ENDS.test(text))) || (b.head && letters < 0.5)) { b.skipped = true; continue; }
    // a paragraph that carries on in the next column or on the next page
    const carry = prev && !b.head && !prev.head && !cap && !prev.cap && !b.mono && !b.ocr && !ENDS.test(prev.end) && /^[\p{Ll}(\d]/u.test(text) && Math.abs(l0.h - prev.h) < 1;
    if (!carry) no++;
    b.lines.forEach((l, n) => l.items.forEach((x, k) => {
      const next = b.lines[n + 1], end = k === l.items.length - 1;
      out[b.p][x.i] = { o: order++, b: no, k: b.head ? 'heading' : b.mono ? 'code' : 'text', sp: k ? x.sp : !(n && /\p{L}-\s*$/u.test(b.lines[n - 1].text) && /^\p{Lu}/u.test(l.text)), hy: end && /\p{Ll}-\s*$/u.test(x.it.s) && (!next || /^\p{Ll}/u.test(next.text)) };
    }));
    prev = { head: b.head, cap, end: text, h: l0.h };
    const lastItem = b.lines.at(-1).items.at(-1); if (out[b.p][lastItem.i].hy) prev.end = text.replace(/-\s*$/, '');
  }
  // the picture a caption belongs to is the empty space over it (under it, for a table)
  const pics = figures.map(({ block: b, text }) => {
    const x0 = Math.min(...b.lines.map(l => l.x0)), x1 = Math.max(...b.lines.map(l => l.x1)), y0 = b.lines[0].y0, y1 = b.lines.at(-1).y1, table = /^table/i.test(text);
    const near = blocks.filter(o => o.p === b.p && o !== b && !o.skipped && o.lines.reduce((n, l) => n + l.text.length, 0) > 60 && Math.min(x1, ...[Math.max(...o.lines.map(l => l.x1))]) > Math.max(x0, Math.min(...o.lines.map(l => l.x0))));
    const top = Math.max(pages[b.p].h * 0.05, ...near.map(o => o.lines.at(-1).y1).filter(y => y <= y0 + 2)), low = Math.min(pages[b.p].h * 0.95, ...near.map(o => o.lines[0].y0).filter(y => y >= y1 - 2));
    const over = y0 - top, below = low - y1, up = table ? over > below : over > 40 || over > below;
    return { p: b.p, text: text.replace(/(\p{Ll})- (?=\p{Ll})/gu, '$1'), x: x0 - 6, w: x1 - x0 + 12, y: up ? top : y1, h: up ? over : below };
  }).filter(f => f.h > 40 && f.w > 80);
  return { marks: out, figures: pics };
}
