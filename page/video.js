// YouTube videos. Uses the transcript anyone can open under the video: press "Show transcript", read the lines
// and their times. YouTube has two versions of that list, and both are handled.
(function (root) {
  const LINE = 'transcript-segment-view-model, ytd-transcript-segment-renderer';
  const CHAPTER = 'timeline-chapter-view-model, ytd-transcript-section-header-renderer';
  const nap = ms => new Promise(r => setTimeout(r, ms));
  const secs = t => { const m = String(t).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] : null; };
  const isVideo = (u = location.href) => /^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?/.test(u);
  const player = () => document.querySelector('#movie_player video, video');
  const ad = () => !!document.querySelector('#movie_player.ad-showing, .ad-showing');

  function lineOf(el) {
    const time = el.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp');
    const text = el.querySelector('span[role=text], .segment-text');
    const t = time && secs(time.textContent);
    return t === null || !text || !text.textContent.trim() ? null : { t, el: text };
  }
  // Lines and chapter titles, in the order they stand in the list.
  function rows(doc) {
    const out = [];
    for (const el of doc.querySelectorAll(`${LINE}, ${CHAPTER}`)) {
      if (el.matches(CHAPTER)) { const h = el.querySelector('h3, .shelf-header-layout-wiz__title, yt-formatted-string') || el; out.push({ chapter: h.textContent.replace(/\s+/g, ' ').trim(), el: h }); }
      else { const l = lineOf(el); if (l) out.push(l); }
    }
    return out;
  }
  function buttonIn(doc) {
    return doc.querySelector('ytd-video-description-transcript-section-renderer button')
      || [...doc.querySelectorAll('ytd-watch-metadata button, ytd-structured-description-content-renderer button')].find(b => /show transcript/i.test(`${b.textContent} ${b.ariaLabel}`));
  }
  // Opens the list and waits until it has stopped growing.
  async function open(wait = 15000) {
    const end = Date.now() + wait; let pressed = 0, had = 0;
    while (Date.now() < end) {
      const n = document.querySelectorAll(LINE).length;
      if (n && n === had) return true;
      had = n;
      if (!n) {
        const b = buttonIn(document);
        if (b && Date.now() - pressed > 5000) { b.click(); pressed = Date.now(); }
        else if (!b) document.querySelector('ytd-watch-metadata #expand, #description #expand')?.click();
      }
      await nap(600);
    }
    return had > 0;
  }

  // Captions come in short lines that break anywhere. Join them, cut at real sentences, and remember when each one starts.
  // Automatic captions often have no full stops at all: then a "sentence" is about 12 seconds of talking.
  function sentences(list, split) {
    const items = [], spans = []; let run = [];
    const all = list.filter(x => !x.chapter).map(x => x.el.textContent).join(' ');
    const dotted = (all.match(/[.?!](?:\s|$)/g) || []).length > all.split(/\s+/).length / 60;
    const flush = () => {
      if (!run.length) return;
      let text = ''; const segs = run.map(x => { const raw = x.el.textContent, s = { ...x, at: text.length, len: raw.length }; text += raw.replace(/\s/g, ' ') + ' '; return s; });
      const at = p => segs.findLast(s => s.at <= p) || segs[0];
      let cuts;
      if (dotted) cuts = split(text);
      else { cuts = []; let a = 0; segs.forEach((s, i) => { const next = segs[i + 1]; if (!next || next.t - at(a).t >= 12 || next.at - a > 260) { cuts.push([a, s.at + s.len]); a = next?.at; } }); }
      for (const [a, b] of cuts) {
        const s = at(a), e = at(b - 1), next = segs[segs.indexOf(s) + 1], said = text.slice(a, b).replace(/\[(?:music|applause|laughter|__)\]/gi, ' ').replace(/\s+/g, ' ').trim();
        if (!/[\p{L}\p{N}]/u.test(said) || /^\W*(?:music|applause|laughter)\W*$/i.test(said)) continue;
        // part-way through a line: guess the time from how far in it is, a second early so the first word isn't missed
        const t = s.t + (next ? Math.max(0, Math.floor((next.t - s.t) * (a - s.at) / (s.len + 1)) - 1) : 0);
        items.push({ kind: 'text', text: said, t }); spans.push({ from: s.el, a: a - s.at, to: e.el, b: Math.min(b - e.at, e.len) });
      }
      run = [];
    };
    for (const x of list) {
      if (!x.chapter) { run.push(x); continue; }
      flush();
      items.push({ kind: 'heading', text: x.chapter, t: list[list.indexOf(x) + 1]?.t ?? 0 }); spans.push({ from: x.el, a: 0, to: x.el, b: x.el.textContent.length });
    }
    flush();
    return { items, spans, dotted };
  }
  // A place in an element's text, wherever its text nodes are.
  function spot(el, pos) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, last = null;
    while ((n = w.nextNode())) { if (pos <= n.data.length) return [n, pos]; pos -= n.data.length; last = n; }
    return last ? [last, last.data.length] : [el, 0];
  }
  async function read(split) {
    player()?.pause();
    const url = location.href;
    if (!await open()) return { items: [], ranges: [], video: true, error: 'This video has no transcript, so there is nothing to pick key points from.' };
    if (location.href !== url) return { items: [], ranges: [], video: true };
    const { items, spans, dotted } = sentences(rows(document), split);
    const ranges = spans.map(s => { const r = document.createRange(); r.setStart(...spot(s.from, s.a)); r.setEnd(...spot(s.to, s.b)); return { range: r }; });
    if (!ad()) player()?.pause();
    return { items, ranges, video: true, dotted, title: (document.querySelector('ytd-watch-metadata h1')?.textContent || document.title.replace(/ - YouTube$/, '')).replace(/\s+/g, ' ').trim() };
  }

  // Jump and play. During an ad YouTube doesn't jump, so let the ad finish first.
  let jump = 0;
  async function seek(t) {
    const my = ++jump, v = player(); if (!v) return 'none';
    const go = () => { const p = player(); p.currentTime = t; p.play().catch(() => { }); };
    if (!ad()) { go(); return 'ok'; }
    v.play().catch(() => { });
    (async () => { for (let i = 0; i < 400 && my === jump; i++) { await nap(500); if (!ad()) { await nap(400); if (my === jump) go(); return; } } })();
    return 'ad';
  }
  const pause = () => { jump++; player()?.pause(); };

  const api = { isVideo, secs, rows, sentences, read, seek, pause, box: () => document.querySelector(LINE)?.closest('ytd-engagement-panel-section-list-renderer') };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.__video = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
