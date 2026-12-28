// Runs inside the open web page, in its own isolated world (the page's scripts can't see it).
// Finds what is worth reading, cuts it into sentences, and lights up the one being spoken.
(function () {
  if (globalThis.__reader) return;
  const { split, clean, math, detect } = globalThis.__speech;
  const MATH = '.mwe-math-element, .katex, mjx-container, .MathJax, math';
  const NEVER = 'script,style,noscript,template,textarea,select,option,svg,canvas,iframe,object,button,input,[hidden],[aria-hidden="true"]';
  const CHROME = 'nav,footer,[role=navigation],[role=contentinfo],[role=dialog],[role=search],form';
  const EXTRA = '.infobox,.navbox,.sidebar,.hatnote,.mw-editsection,.metadata,.ambox,.toc,#toc,.reflist,.references,.mw-references-wrap,.ltx_bibliography,.ltx_role_footnote,.noprint,.anchor,.headerlink,.IPA,#coordinates';
  let items = [], ranges = [], imgOutline = null, userScrolledAt = -1e9;
  const FOCUS = ['reader-top', 'reader-key', 'reader-fade'];

  const outermost = (doc, sel) => [...doc.querySelectorAll(sel)].filter(e => !e.parentElement?.closest(sel));
  const textNodes = doc => { const out = [], w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) out.push(w.currentNode); return out; };

  // Readability (what Firefox's reader view uses) picks the article. It works on a copy of the
  // page, so every piece of text is numbered first to find it again on the real page.
  // Sometimes it settles for a scrap (a print footer, a cookie text). So its choice is compared with where
  // the paragraphs of the page really are, and if it misses most of them, that place is used instead.
  const paras = () => [...document.querySelectorAll('p')].filter(p => p.textContent.trim().length > 80 && !p.closest(`${CHROME},${NEVER},${EXTRA},aside,[class*="comment"],[id*="comment"]`));
  function article() {
    const ps = paras(), size = p => p.textContent.trim().length, total = ps.reduce((n, p) => n + size(p), 0);
    const nodes = textNodes(document), covers = a => ps.reduce((n, p) => { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let k = 0; while (w.nextNode()) if (a.t.has(at.get(w.currentNode))) k += w.currentNode.data.trim().length; return n + k; }, 0);
    const at = new Map(nodes.map((n, i) => [n, i]));
    let best = null;
    for (const least of [500, 250]) { best = pick(least); if (best && (total < 1500 || best.chars > 1200 || covers(best) > total * 0.15)) return best; }
    if (total < 1500) return best;
    // the smallest box that holds most of the paragraph text
    const sum = new Map(); for (const p of ps) for (let e = p.parentElement; e; e = e.parentElement) sum.set(e, (sum.get(e) || 0) + size(p));
    const box = [...sum].filter(([, n]) => n > total * 0.6).sort((a, b) => a[1] - b[1] || (a[0].contains(b[0]) ? 1 : -1))[0]?.[0];
    if (!box) return best;
    const keep = e => box.contains(e) && !e.closest(`${CHROME},${NEVER},${EXTRA},aside,[class*="related"],[class*="share"],[class*="newsletter"]`);
    const ids = list => new Set(list.flatMap((n, i) => (keep(n.nodeType === 3 ? n.parentElement : n) ? [i] : [])));
    return { t: ids(nodes), m: ids(outermost(document, MATH)), i: ids([...document.querySelectorAll('img')]), chars: total, title: best?.title || document.title, by: best?.by || '' };
  }
  function pick(charThreshold) {
    const copy = document.cloneNode(true);
    const wrap = (list, attr, make) => list.forEach((n, i) => { const s = copy.createElement('span'); s.setAttribute(attr, i); make(s, n); });
    const maths = outermost(copy, MATH), texts = textNodes(copy), imgs = [...copy.querySelectorAll('img')];
    imgs.forEach((e, i) => e.setAttribute('data-r-i', i));
    wrap(texts, 'data-r-t', (s, n) => {
      if (!n.data.trim() || n.parentNode.namespaceURI !== 'http://www.w3.org/1999/xhtml' || n.parentNode.closest(`${MATH},${NEVER}`)) return;
      n.replaceWith(s); s.append(n);
    });
    wrap(maths, 'data-r-m', (s, n) => { s.textContent = 'x'; n.replaceWith(s); });
    copy.querySelectorAll(EXTRA).forEach(e => e.remove());
    let res = null;
    try { res = new Readability(copy, { charThreshold, serializer: el => el }).parse(); } catch { }
    if (!res?.content) return null;
    const ids = a => new Set([...res.content.querySelectorAll(`[data-r-${a}]`)].map(e => +e.getAttribute(`data-r-${a}`)));
    return { t: ids('t'), m: ids('m'), i: ids('i'), chars: res.content.textContent.trim().length, title: res.title, by: res.siteName || '' };
  }

  const styles = new Map();
  const css = el => { let s = styles.get(el); if (!s) { const c = getComputedStyle(el); s = { display: c.display, float: c.float }; styles.set(el, s); } return s; };
  const seen = new Map();
  let anyway = false;      // read text the page hasn't shown yet
  function visible(el) {
    if (anyway) return true;
    let v = seen.get(el);
    if (v === undefined) {
      v = el.checkVisibility({ visibilityProperty: true });
      if (v && css(el).display !== 'contents') { const r = el.getBoundingClientRect(); v = r.width > 1 && r.height > 1; }
      seen.set(el, v);
    }
    return v;
  }
  function blockOf(el) {
    for (; el && el !== document.body; el = el.parentElement) {
      const { display, float } = css(el);
      if (display.startsWith('inline') || display === 'contents' || display === 'ruby') continue;
      if (float !== 'none' && el.textContent.trim().length <= 2) continue;   // a big decorated first letter
      return el;
    }
    return document.body;
  }
  function dataTable(t) {
    if (t.getAttribute('role') === 'presentation' || t.querySelector('table') || t.rows.length < 2) return false;
    const cells = [...t.querySelectorAll('td,th')];
    if (cells.length < 4 || Math.max(...[...t.rows].map(r => r.cells.length)) < 2) return false;
    if (cells.some(c => c.textContent.length > 400)) return false;
    return !!t.querySelector('th,thead,caption') || t.rows.length >= 3 && t.getBoundingClientRect().width < innerWidth * 0.98 && cells.reduce((n, c) => n + c.textContent.trim().length, 0) / cells.length < 60;
  }
  const cellText = c => { const k = c.cloneNode(true); k.querySelectorAll('sup.reference,style,script,annotation').forEach(e => e.remove()); return clean(k.textContent); };

  function add(kind, spoken, range, text, block, img) {
    if (!spoken) return;
    items.push({ kind, spoken, text: text.replace(/\s+/g, ' ').trim(), block });
    ranges.push({ range, img });
  }
  const around = el => { const r = document.createRange(); r.selectNodeContents(el); return r; };

  function readTable(t, block, lang) {
    const rows = [...t.rows].filter(r => visible(r));
    const cap = t.caption && cellText(t.caption);
    const first = rows[0], heads = first && [...first.cells].every(c => c.tagName === 'TH' || c.closest('thead')) ? [...first.cells].map(cellText) : null;
    const plain = heads && [...first.cells].every(c => c.colSpan === 1);
    add('table', lang !== 'en' ? [cap, ...(heads || [])].filter(Boolean).join('. ') || '—' : `Table. ${cap ? cap + (/[.!?]$/.test(cap) ? '' : '.') : ''} ${heads ? 'Columns: ' + heads.filter(Boolean).join(', ') + '.' : ''}`.trim(), around(t.caption || first), cap || 'Table', block);
    for (const r of rows.slice(heads ? 1 : 0)) {
      const vals = [...r.cells].map(cellText);
      if (!vals.some(Boolean)) continue;
      const named = plain && vals.length === heads.length && vals.length <= 8;
      const say = vals.map((v, i) => (!v ? '' : (i || /^\W*\d/.test(v)) && named && heads[i] ? `${heads[i]}, ${v}` : v)).filter(Boolean).join('. ') + '.';
      add('table', say, around(r), vals.filter(Boolean).join(' | '), block);
    }
  }

  // Formulas written as MathML only: turn the tree into the LaTeX that math() can speak.
  function mathTex(n) {
    if (n.nodeType === 3) return n.data.replace(/[\u2061-\u2064\u200b]/g, '').replace(/\s+/g, ' ');
    const k = [...n.children].map(mathTex), all = () => [...n.childNodes].map(mathTex).join(' ');
    switch (n.localName) {
      case 'mfrac': return `\\frac{${k[0]}}{${k[1]}}`;
      case 'msqrt': return `\\sqrt{${k.join(' ')}}`;
      case 'mroot': return `root ${k[1]} of ${k[0]}`;
      case 'msup': return `${k[0]}^{${k[1]}}`;
      case 'msub': return `${k[0]}_{${k[1]}}`;
      case 'msubsup': return `${k[0]}_{${k[1]}}^{${k[2]}}`;
      case 'munder': return `${k[0]} over ${k[1]} of `;
      case 'munderover': return `${k[0]} from ${k[1]} to ${k[2]} of `;
      case 'mover': return k[0];
      case 'mtable': return n.querySelectorAll('mtd').length > 12 ? 'a matrix' : [...n.children].map(row => [...row.children].map(mathTex).join(' ')).join(', ');
      case 'annotation': case 'annotation-xml': case 'mphantom': return '';
      case 'mtext': return n.textContent;
      default: return all();
    }
  }
  // Old documents (RFCs, man pages) put ordinary prose in <pre>. Code has short, symbol-heavy lines.
  const proseCache = new WeakMap();
  function isProse(pre) {
    if (!proseCache.has(pre)) {
      const t = pre.textContent, words = (t.match(/\b[a-z]{2,}\b/gi) || []).join('').length, solid = t.replace(/\s/g, '').length || 1;
      proseCache.set(pre, !pre.querySelector('code') && !pre.closest('[class*="highlight"],[class*="language-"]') && t.length > 600 && words / solid > 0.78 && !/[;{]\s*$/m.test(t.slice(0, 4000).replace(/\w;\s*$/gm, '')));
    }
    return proseCache.get(pre);
  }

  // PDFs, scans and screenshots: paper/view.js already worked out what belongs together and marked it.
  const isPaper = () => location.protocol === 'readerpdf:';
  const nap = ms => new Promise(r => setTimeout(r, ms));
  async function scanPaper(opts) {
    clear(); unfocus(); items = []; ranges = [];
    const set = document.documentElement.dataset;
    for (let i = 0; i < 900 && !/ready|error|scan/.test(set.pdf || ''); i++) await nap(200);
    if (set.pdf === 'scan') return { items, scan: true, pages: +set.pages, title: document.title };
    if (set.pdf !== 'ready') return { items, error: document.getElementById('msg')?.textContent || 'This PDF took too long to open.', title: document.title };
    const spans = [...document.querySelectorAll('.text span[data-b]')], blocks = new Map();
    for (const s of spans) (blocks.get(s.dataset.b) || blocks.set(s.dataset.b, []).get(s.dataset.b)).push(s);
    const lang = detect(spans.slice(0, 1500).map(s => s.textContent).join(' ')); let codeBefore = false;
    for (const [b, list] of blocks) {
      const kind = list[0].dataset.k, page = +list[0].closest('.page').dataset.page;
      if (kind === 'code' && !opts.code) { if (!codeBefore) { add('code', lang === 'en' ? 'There is a code sample here.' : '—', around(list[0]), 'Code sample', b); items.at(-1).page = page; } codeBefore = true; continue; }
      codeBefore = false; let raw = ''; const segs = [];
      for (const s of list) {
        const node = s.firstChild; if (!node) continue;
        let t = node.data; if ('hy' in s.dataset) t = t.replace(/-\s*$/, '');
        if ('sp' in s.dataset && raw && !/\s$/.test(raw) && !segs.at(-1).hy) raw += ' ';
        segs.push({ node, at: raw.length, len: t.length, page: +s.closest('.page').dataset.page, hy: 'hy' in s.dataset }); raw += t;
      }
      const at = p => segs.findLast(s => s.at <= p) || segs[0];
      for (const [x, y] of split(raw.replace(/\s/g, ' '))) {
        const s = at(x), e = at(y - 1), r = document.createRange();
        try { r.setStart(s.node, Math.min(x - s.at, s.node.length)); r.setEnd(e.node, Math.min(y - e.at, e.node.length)); } catch { continue; }
        const text = raw.slice(x, y), n = items.length; add(kind === 'heading' ? 'heading' : 'text', clean(text, { ...opts, lang }), r, text, +b);
        if (items.length > n) items.at(-1).page = s.page;
      }
    }
    return { items, lang, title: document.title, site: 'PDF', paper: true };
  }
  async function drawn(page) {      // far pages aren't drawn, so go there and wait
    page.dataset.keep = ''; if (!page.querySelector('canvas, img')) page.scrollIntoView();
    for (let i = 0; i < 100 && !('drawn' in page.dataset); i++) await nap(100);
    return page.querySelector('canvas, img');
  }
  async function pageImage(n) {
    const page = document.querySelectorAll('.page')[n], pic = await drawn(page), c = document.createElement('canvas');
    c.width = pic.naturalWidth || pic.width; c.height = pic.naturalHeight || pic.height; c.getContext('2d').drawImage(pic, 0, 0);
    delete page.dataset.keep; return c.toDataURL('image/jpeg', 0.92);
  }

  // ---------- pictures worth explaining ----------
  let pics = [];
  function pictures() {
    pics = [];
    if (globalThis.__video.isVideo()) return [];
    let found;
    if (isPaper()) found = document.documentElement.dataset.kind === 'screen' ? [...document.querySelectorAll('.page img')] : [...document.querySelectorAll('.fig')];
    else {
      const main = document.querySelector('article, main, [role=main]') || document.body, srcs = new Set();
      found = [...main.querySelectorAll('img, svg, canvas')].filter(e => {
        if (e.parentElement.closest('svg, button, nav, header nav, footer, aside') || !e.checkVisibility()) return false;
        const r = e.getBoundingClientRect(); if (r.width < 180 || r.height < 110 || r.width / r.height > 12) return false;
        const src = e.currentSrc || e.src; if (src && srcs.has(src)) return false; srcs.add(src); return true;
      });
    }
    pics = found.slice(0, 40);
    return pics.map((e, n) => {
      const cap = e.dataset.cap || (e.closest('figure')?.querySelector('figcaption')?.textContent || '').replace(/\s+/g, ' ').trim(), page = +e.closest('.page')?.dataset.page || 0;
      // the two sentences before it and after it
      let i = ranges.findIndex(r => r.range && (e.compareDocumentPosition(r.range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING)); if (i < 0) i = ranges.length;
      const near = isPaper() ? items.filter(x => cap && x.text.includes((cap.match(/^\S+\s*\d+/) || ['~'])[0]) && !cap.startsWith(x.text.slice(0, 12))).slice(0, 3) : items.slice(Math.max(0, i - 2), i + 2);
      return { n, cap: cap.slice(0, 500), alt: (e.getAttribute('alt') || e.getAttribute('aria-label') || '').slice(0, 300), near: near.map(x => x.text).join(' ').slice(0, 700), page, item: ranges.findIndex(r => r.img === e) };
    });
  }
  function pictureAt(x, y) {
    pictures();
    return pics.findIndex(e => { const r = e.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
  }
  function pictureShow(n, still) {
    const e = pics[n]; if (!e) return null;
    clear(); e.scrollIntoView({ block: 'center', behavior: still ? 'instant' : 'smooth' });
    if (!still) { imgOutline = { el: e, was: e.style.outline }; e.style.outline = '4px solid #2aeefb'; }
    const r = e.getBoundingClientRect(), x = Math.max(0, r.left), y = Math.max(0, r.top);
    return { x: Math.round(x), y: Math.round(y), width: Math.round(Math.min(innerWidth, r.right) - x), height: Math.round(Math.min(innerHeight, r.bottom) - y) };
  }
  async function pictureData(n) {
    const e = pics[n]; if (!e) return null;
    if (e.matches('.fig')) {
      const page = e.closest('.page'), pic = await drawn(page); if (!pic) return null;
      const k = pic.width / page.clientWidth, c = document.createElement('canvas'); c.width = e.offsetWidth * k; c.height = e.offsetHeight * k;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, -e.offsetLeft * k, -e.offsetTop * k);
      delete page.dataset.keep; return { data: c.toDataURL('image/jpeg', 0.92) };
    }
    if (e.tagName === 'CANVAS') try { return { data: e.toDataURL('image/png') }; } catch { return {}; }
    if (e.tagName === 'IMG' && isPaper()) { const c = document.createElement('canvas'); c.width = e.naturalWidth; c.height = e.naturalHeight; c.getContext('2d').drawImage(e, 0, 0); return { data: c.toDataURL('image/jpeg', 0.9) }; }
    if (e.tagName === 'IMG') { const src = e.currentSrc || e.src; return /^data:/.test(src) ? { data: src } : /^https?:/.test(src) ? { src } : {}; }
    return {};      // drawn with the page's own styles: main.js takes a picture of it
  }

  async function scanVideo(opts) {
    clear(); unfocus(); items = []; ranges = [];
    const r = await globalThis.__video.read(split);
    const lang = detect(r.items.map(x => x.text).join(' '));
    items = r.items.map((x, i) => ({ ...x, spoken: clean(x.text, { ...opts, lang }) || x.text, block: i })); ranges = r.ranges;
    return { items, lang, title: r.title, site: 'youtube.com', video: true, error: r.error };
  }

  // opts: whole (read everything, not only the article), citations, code, images
  function scan(opts = {}) {
    anyway = false;
    const first = scanOnce(opts);
    if (first.then || !first.found || first.found < 1500 || items.reduce((n, x) => n + x.text.length, 0) > first.found * 0.25) return first;
    // the article is there but the page keeps it hidden, usually until its own scripts have run
    anyway = true; try { return scanOnce(opts); } finally { anyway = false; }
  }
  function scanOnce(opts = {}) {
    if (globalThis.__video.isVideo()) return scanVideo(opts);
    if (isPaper()) return scanPaper(opts);
    clear(); unfocus(); items = []; ranges = []; styles.clear(); seen.clear();
    if (!document.body) return { items, title: document.title };
    const lang = opts.lang = detect((document.querySelector('article, main') || document.body).innerText || '', document.documentElement.lang);
    let art = null, whole = !!opts.whole;
    if (!whole) {
      art = article();
      if (!art || art.chars < 250) { whole = true; art = null; }
    }
    const tId = new Map(textNodes(document).map((n, i) => [n, i]));
    const mId = new Map(outermost(document, MATH).map((n, i) => [n, i]));
    const iId = new Map([...document.querySelectorAll('img')].map((n, i) => [n, i]));

    let blockNo = 0, cur = null, raw = '', segs = [], brs = 0;
    const lines = new Set();   // running headers on every page of a plain-text document
    const repeat = t => { t = t.replace(/\s+/g, ' ').trim(); if (t.length > 90) return false; const had = lines.has(t); lines.add(t); return had; };
    function flush() {
      // in plain-text documents, leave out rulers, diagrams and page footers
      const junk = cur?.closest?.('pre') && proseCache.get(cur.closest('pre')) && (/[-_=+|.]{8}|\[Page \d+\]|\f/.test(raw) || (raw.match(/[a-z]/gi) || []).length < raw.replace(/\s/g, '').length * 0.6 || repeat(raw));
      if (raw.trim() && !junk) {
        blockNo++;
        const h = cur.closest('h1,h2,h3,h4,h5,h6,[role=heading]');
        const flat = raw.replace(/\s/g, ' ');
        const at = pos => { let s = segs[segs.length - 1]; for (const x of segs) if (pos < x.at + x.len) { s = x; break; } return s; };
        for (const [a, b] of split(flat)) {
          const s = at(a), e = at(b - 1), r = document.createRange();
          try {
            if (s.el) r.setStartBefore(s.el); else r.setStart(s.node, s.from + a - s.at);
            if (e.el) r.setEndAfter(e.el); else r.setEnd(e.node, e.from + b - e.at);
          } catch { continue; }
          const inside = segs.filter(x => x.at < b && x.at + x.len > a);
          const bare = inside.some(x => x.el) ? inside.map(x => x.say ?? flat.slice(Math.max(a, x.at), Math.min(b, x.at + x.len))).join('') : flat.slice(a, b);
          add(h ? 'heading' : 'text', clean(bare, opts), r, flat.slice(a, b), blockNo);
        }
      }
      raw = ''; segs = [];
    }
    const push = (block, seg, text) => { if (block !== cur) { flush(); cur = block; } brs = 0; segs.push({ from: 0, ...seg, at: raw.length, len: text.length }); raw += text; };

    const doneTables = new Set(), doneCode = new Set();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(n) {
        if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        if (mId.has(n) || n.tagName === 'IMG' || n.tagName === 'BR') return NodeFilter.FILTER_ACCEPT;
        if (n.matches(NEVER) || (n.matches(EXTRA) && !opts.everything) || (whole && !opts.everything && n.matches(CHROME))) return NodeFilter.FILTER_REJECT;
        if (n.tagName === 'SUP' && !opts.citations && (n.classList.contains('reference') || (n.querySelector('a[href*="#"]') && /^[\s\[(]*[\d*†‡a-z,\s–-]{1,8}[\])\s]*$/.test(n.textContent)))) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      },
    });
    let skipIn = null;
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (skipIn) { if (skipIn.contains(n)) continue; skipIn = null; }
      const el = n.nodeType === 3 ? n.parentElement : n;
      if (n.tagName === 'BR') { if (cur && cur.contains(n) && raw) { raw += ' '; if (segs.length) segs[segs.length - 1].len++; if (++brs > 1) flush(); } continue; }
      const kept = whole || (n.nodeType === 3 ? art.t.has(tId.get(n)) : mId.has(n) ? art.m.has(mId.get(n)) : art.i.has(iId.get(n)));

      if (n.tagName === 'IMG') {
        const alt = (n.alt || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        if (!kept || opts.images === false || alt.length < 15 || /^\S+\.(?:png|jpe?g|gif|webp|svg)$/i.test(alt) || !visible(n)) continue;
        if (n.getBoundingClientRect().width < 80) continue;
        const cap = n.closest('figure')?.querySelector('figcaption')?.textContent || '';
        if (cap && (cap.includes(alt) || alt.includes(cap.trim()))) continue;
        flush(); cur = null; blockNo++;
        for (const [a, b] of split(alt)) add('image', (a === 0 && lang === 'en' ? 'Picture: ' : '') + clean(alt.slice(a, b), opts), null, alt.slice(a, b), blockNo, n);
        continue;
      }
      if (mId.has(n)) {
        skipIn = n;
        if (!kept) continue;
        const src = n.querySelector('annotation[encoding*="tex"]')?.textContent || n.getAttribute('alttext') || n.querySelector('[alttext]')?.getAttribute('alttext') || n.querySelector('img[alt]')?.alt;
        const mml = src ? null : n.matches('math') ? n : n.querySelector('math');
        const say = (src ? math(src) : mml ? math(mathTex(mml)) : clean(n.textContent)) || 'a formula';
        push(blockOf(el.parentElement), { el: n, say: ` ${say} ` }, ' formula ');
        continue;
      }
      if (n.nodeType !== 3) continue;
      if (!n.data) continue;
      if (!n.data.trim()) { if (raw && cur?.contains(n) && segs.length) { raw += ' '; segs[segs.length - 1].len++; } continue; }
      if (!kept || !visible(el)) continue;

      const pre = el.closest('pre');
      if (pre && isProse(pre)) {
        // blank lines separate paragraphs; links inside a paragraph must not break it
        let from = 0;
        for (const m of [...n.data.matchAll(/\n[ \t]*(?=\n)/g), null]) {
          const end = m ? m.index : n.data.length;
          if (end > from) push(pre, { node: n, from }, n.data.slice(from, end));
          if (m) { flush(); from = end; }
        }
        continue;
      }
      if (pre && !opts.code) {
        if (!doneCode.has(pre)) { doneCode.add(pre); flush(); cur = null; blockNo++; add('code', lang === 'en' ? 'There is a code sample here.' : '—', around(pre), 'Code sample', blockNo); }
        continue;
      }
      const table = el.closest('table');
      if (table && (doneTables.has(table) || dataTable(table))) {
        if (!doneTables.has(table)) { doneTables.add(table); flush(); cur = null; blockNo++; readTable(table, blockNo, lang); }
        continue;
      }
      push(blockOf(el), { node: n }, n.data);
    }
    flush();
    // a picture whose description is repeated right under it only needs saying once
    for (let i = items.length - 1; i >= 0; i--) {
      const near = items[i].kind === 'image' && items.slice(Math.max(0, i - 1), i + 4).some(x => x.kind === 'text' && x.text.length > 10 && (items[i].text.includes(x.text) || x.text.includes(items[i].text)));
      if (near) { items.splice(i, 1); ranges.splice(i, 1); }
    }

    // Readability drops the headline from the article, so put it back in front.
    if (art) {
      const said = (items[0]?.text || '').toLowerCase();
      const h1 = [...document.querySelectorAll('h1')].find(h => visible(h) && h.textContent.trim().length > 2 && (document.title + ' ' + art.title).toLowerCase().includes(h.textContent.replace(/\s+/g, ' ').trim().toLowerCase()));
      const text = h1 ? h1.textContent.replace(/\s+/g, ' ').trim() : art.title;
      if (text && said !== text.toLowerCase()) {
        items.unshift({ kind: 'heading', spoken: clean(text), text, block: 0 });
        ranges.unshift({ range: h1 ? around(h1) : null });
      }
    }
    return { items, lang, found: art?.chars || 0, title: art?.title || document.title, site: art?.by || location.hostname, whole };
  }

  // ---------- on-page highlight ----------
  function clear() {
    CSS.highlights.delete('reader-now');
    if (imgOutline) { imgOutline.el.style.outline = imgOutline.was; imgOutline = null; }
  }
  function show(i, follow = true) {
    clear();
    const r = ranges[i]; if (!r) return;
    if (r.range) { const h = new Highlight(r.range); h.priority = 3; CSS.highlights.set('reader-now', h); }
    if (r.img) { imgOutline = { el: r.img, was: r.img.style.outline }; r.img.style.outline = '4px solid #2aeefb'; }
    const box = (r.range || r.img)?.getBoundingClientRect();
    if (!follow || !box || (!box.width && !box.height) || performance.now() - userScrolledAt < 5000) return;
    {
      let s = (r.img || (r.range.startContainer.nodeType === 1 ? r.range.startContainer : r.range.startContainer.parentElement));
      for (s = s.parentElement; s && s !== document.body && s !== document.documentElement; s = s.parentElement) {
        if (s.scrollHeight > s.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(s).overflowY)) break;
      }
      const target = s && s !== document.body && s !== document.documentElement ? s : window;
      const a = target === window ? { top: 0, height: innerHeight } : target.getBoundingClientRect(), top = Math.max(0, a.top), high = Math.min(innerHeight, a.top + a.height) - top;
      if (box.top >= top + high * 0.12 && box.bottom <= top + high * 0.75) return;
      const by = box.top - top - high * 0.3;
      target.scrollBy({ top: by, behavior: Math.abs(by) > innerHeight * 2 || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
  }
  // Key points: light up their sentences and fade everything else. Only highlights are used, so the page itself isn't changed.
  function unfocus() { for (const n of FOCUS) CSS.highlights.delete(n); document.documentElement?.removeAttribute('data-reader-fade'); }
  function focus({ top = [], keys = [], fade = true }) {
    unfocus();
    const of = list => list.map(i => ranges[i]?.range).filter(Boolean);
    const paint = (name, list, priority) => { if (!list.length) return; const h = new Highlight(...list); h.priority = priority; CSS.highlights.set(name, h); };
    const tops = of(top), others = of(keys);
    paint('reader-top', tops, 2); paint('reader-key', others, 1);
    const lit = [...tops, ...others].sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
    if (!fade || !lit.length) return lit.length;
    const box = globalThis.__video.isVideo() ? globalThis.__video.box() : document.body; if (!box) return lit.length;     // in a video, only the transcript fades
    const gaps = []; let r = document.createRange(); r.setStart(box, 0);
    for (const k of lit) {
      if (r.comparePoint(k.startContainer, k.startOffset) >= 0) { r.setEnd(k.startContainer, k.startOffset); gaps.push(r); }
      r = document.createRange(); r.setStart(k.endContainer, k.endOffset);
    }
    r.setEnd(box, box.childNodes.length); gaps.push(r);
    paint('reader-fade', gaps, 0);
    if (box === document.body) document.documentElement.setAttribute('data-reader-fade', '');
    return lit.length;
  }

  // Which sentence is under this point? -1 if that text isn't in the reading list.
  function indexAt(x, y) {
    const p = document.caretPositionFromPoint(x, y), el = document.elementFromPoint(x, y);
    const im = ranges.findIndex(r => r.img && r.img === el); if (im >= 0) return im;
    if (!p) return -1;
    for (let i = 0; i < ranges.length; i++) { try { if (ranges[i].range?.isPointInRange(p.offsetNode, p.offset)) return i; } catch { } }
    // between two sentences of the same paragraph
    const block = p.offsetNode.nodeType === 3 && blockOf(p.offsetNode.parentElement);
    if (block && block !== document.body) for (let i = 0; i < ranges.length; i++) if (ranges[i].range && block.contains(ranges[i].range.startContainer) && ranges[i].range.comparePoint(p.offsetNode, p.offset) < 0) return i;
    return -1;
  }
  for (const ev of ['wheel', 'touchmove']) addEventListener(ev, () => { userScrolledAt = performance.now(); }, { passive: true, capture: true });
  addEventListener('keydown', e => { if (/^(Page|Arrow|Home|End)/.test(e.key)) userScrolledAt = performance.now(); }, true);

  globalThis.__reader = {
    scan, show, clear, indexAt, focus, unfocus, pageImage, pictures, pictureAt, pictureShow, pictureData,
    follow() { userScrolledAt = -1e9; },
    selection() { return String(getSelection()); },
  };
})();
