import { BASE, FX, CAST, LANGS, nameOf, nativeVoice } from './voices.js';
import { Player } from './player.js';

const $ = id => document.getElementById(id);
const bridge = window.bridge;
const DEFAULTS = { voice: 'alcom', speed: 1, auto: true, whole: false, images: true, code: false, citations: false, points_auto: true, ask_model: 'sonnet', explain_by: 'off' };
let settings = { ...DEFAULTS }, mine = [], recent = [], draft = null;
let page = { url: '', title: '' }, scanNo = 0, ownText = false, pageItems = [], homeShown = true, resumeText = null;

const player = new Player({
  tts: bridge.tts, drop: bridge.drop,
  onItem: i => { showItem(i); if (!ownText) bridge.show('show', i, true); else if (player.items[i].src >= 0) { bridge.show('show', player.items[i].src, true); drawRows(); } remember(); },
  onState: s => {
    $('play').setAttribute('aria-label', s.playing ? 'Pause' : 'Play');
    $('playShape').setAttribute('d', s.playing ? 'M5 3.5h3.6v13H5zM11.4 3.5H15v13h-3.6z' : 'M6 3.5v13l11-6.5z');
    bridge.playing(s.playing);
    clearTimeout(slow);
    if (s.waiting) slow = setTimeout(() => { $('now').textContent = 'Getting the voice ready…'; $('now').className = 'idle'; }, 1200);
    else if (s.playing) showItem(player.i);
  },
  onError: t => note(t),
});
player.onDone = () => { if (ownText === 'points') return backToPage(); remember(true); idle('That is the end of the page.'); bridge.show('clear'); };
let slow = 0;

// ---------- messages ----------
function note(text, out = '') { $('note').hidden = !text; $('note').firstElementChild.textContent = text || ''; $('noteOut').hidden = !out; $('noteOut').onclick = () => { bridge.openOut(out); note(''); }; layout(); }
$('noteX').onclick = () => note('');
function idle(text) { $('now').textContent = text; $('now').className = 'idle'; $('left').textContent = ''; }

// ---------- where the page sits ----------
function layout() {
  requestAnimationFrame(() => {
    const r = $('slot').getBoundingClientRect();
    if (homeShown || r.height < 4) return bridge.bounds(null);
    bridge.bounds({ x: r.x, y: r.y, width: r.width, height: r.height });
  });
}
new ResizeObserver(layout).observe($('slot'));
function showHome(on) {
  homeShown = on; $('start').hidden = !on;
  if (on) document.body.classList.remove('full'); showPoints();
  if (on) { drawRecent(); $('startInput').value = ''; $('startInput').focus(); }
  layout();
}

// ---------- opening pages ----------
async function open(text, resume = null) {
  note(''); resumeText = resume;
  const r = await bridge.open(text);
  if (r?.error) note(r.error);
}
$('go').onsubmit = e => { e.preventDefault(); open($('address').value); $('address').blur(); };
$('startForm').onsubmit = e => { e.preventDefault(); open($('startInput').value); };
$('address').onfocus = () => $('address').select();
$('home').onclick = () => { if (homeShown && page.url) return showHome(false); player.pause(); showHome(true); };
$('back').onclick = () => bridge.nav('back');
$('fwd').onclick = () => bridge.nav('forward');
$('reload').onclick = () => bridge.nav('reload');

const isPasted = url => /^(?:data|screen):/.test(url);
function where(d) {
  page = { url: d.url, title: d.title || page.title, paper: !!d.paper };
  if (document.activeElement !== $('address')) $('address').value = isPasted(d.url) ? '' : d.url.startsWith('file:') ? decodeURIComponent(d.url.replace(/^file:\/\/\/(?=[a-z]:)/i, '').replace(/^file:\/\//, '')) : d.url;
  $('back').disabled = !d.back; $('fwd').disabled = !d.forward;
}
function setItems(items) {
  player.load(items);
  for (const b of ['prev', 'play', 'next']) $(b).disabled = !items.length;
  measure(); draw();
}

// Some pages fill in their text after loading, so look again a few times if there is little to read.
const videoId = u => (String(u).match(/^https:\/\/www\.youtube\.com\/watch\?(?:[^#]*&)?v=([\w-]{11})/) || [])[1];
const clock = t => `${t >= 3600 ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(t >= 3600 ? 2 : 1, '0')}:${String(Math.floor(t) % 60).padStart(2, '0')}`;
let askNext = false, moved = false;
async function readPage(auto, everything = false) {
  const video = !!videoId(page.url), ask = askNext; askNext = false;
  document.body.classList.toggle('video', video);
  if (video && !auto && !ask) {      // just browsing YouTube: leave the video alone until he asks
    if (!pageItems.length) { idle('Press Key points to see what this video says.'); $('pointsBtn').disabled = false; }
    return;
  }
  const my = ++scanNo;
  ownText = false;
  idle(video ? 'Getting the transcript…' : page.paper ? 'Opening the pages…' : 'Looking for the text…');
  let best = null;
  for (const wait of [350, 900, 1600, 2600]) {
    await new Promise(r => setTimeout(r, best ? wait : 350));
    if (my !== scanNo) return;
    const { whole, images, code, citations } = settings;
    const res = await bridge.scan({ whole: whole || everything, everything, images, code, citations });
    if (my !== scanNo) return;
    const size = r => (r?.items || []).reduce((n, x) => n + x.spoken.length, 0);
    const was = size(best), is = size(res);
    if (!best || is > was) best = res;
    if (video || page.paper || is > 1500 || (is > 300 && was && is <= was * 1.05)) break;
  }
  pageItems = best?.items || []; setItems(pageItems); $('pointsBtn').disabled = !pageItems.length;
  if (dig) refocus();
  if ((video || page.paper) && best?.title) page.title = best.title;
  findPictures();
  if (best?.cut) note(`This scan is long, so only its first ${best.cut} pages were read.`);
  if (!player.items.length) return idle(best?.error || (video ? 'The transcript did not load. Press reload and try again.' : page.url.startsWith('screen:') ? 'I found no sentences in that window, only short labels.' : 'No readable text found on this page.'));
  setLang(best.lang);
  let from = 0;
  if (resumeText) { from = Math.max(0, player.items.findIndex(x => x.text === resumeText)); resumeText = null; }
  player.i = from; showItem(from); draw();
  if (auto && settings.auto && !video && canSpeak()) player.play(from);
  if (!dig && !everything) {
    const long = pageItems.reduce((n, x) => n + x.text.length, 0) > 1500;
    if (video) return void getPoints(ask || settings.points_auto ? 'ask' : 'saved');
    getPoints(auto && settings.points_auto && !best.whole && long ? 'auto' : 'saved');
  }
  return true;
}

bridge.on(async (name, d) => {
  if (name === 'loading') { $('busy').hidden = true; void $('busy').offsetWidth; $('busy').hidden = false; }
  else if (name === 'navigated') { scanNo++; moved = false; chatFor(d.url); dropPictures(); dropPoints(); setItems([]); where(d); note(''); idle('Opening the page…'); if (homeShown) showHome(false); }
  else if (name === 'moved') { const base = u => videoId(u) || u.split('#')[0]; const same = base(d.url) === base(page.url); where(d); if (!same) { moved = true; chatFor(d.url); dropPictures(); dropPoints(); setItems([]); readPage(false); } }
  else if (name === 'title') where(d);
  else if (name === 'ready') { where(d); readPage(d.auto); }
  else if (name === 'loaded') { $('busy').hidden = true; where(d); }
  else if (name === 'points') { if (dig && d.id === dig.id && d.points) { Object.assign(dig, { points: d.points, done: d.done, total: d.total }); if (dig.mode !== 'auto' || d.points.length) dig.open ??= true; showPoints(); refocus(); } }
  else if (name === 'problem') { $('busy').hidden = true; note(d.text); if (d.failed) { scanNo++; dropPoints(); setItems([]); $('address').value = d.url; page = { url: '', title: '' }; showHome(true); } if (!player.items.length) idle(''); }
  else if (name === 'google') note("Google doesn't allow signing in inside this app. Open the page in Chrome, where you're signed in, and press the Page Reader button there.", d.url);
  else if (name === 'status') idle(d);
  else if (name === 'simple') { if (dig?.explaining === d.id) { if (d.note) dig.exNote = d.note; else dig.points[d.n].simple = d.simple; showPoints(); } }
  else if (name === 'ask') { if (chat.busy?.id === d.id) { if (d.note) chat.busy.note = d.note; else Object.assign(chat.busy, { text: d.text, note: '' }); drawBusy(); } }
  else if (name === 'ask-about') { about(d); openAsk(true); }
  else if (name === 'explain') { openPics(true); explainPicture(d); }
  else if (name === 'voice-download') { clearTimeout(slow); idle(`Downloading the voice, once only: ${Math.round(d * 100)}%`); }
  else if (name === 'command') ({ toggle: () => $('play').disabled || player.toggle(), next: () => skip(1), prev: () => skip(-1), address: () => { $('address').focus(); $('address').select(); }, points: () => $('pointsBtn').click(), ask: () => openAsk($('ask').hidden || document.activeElement !== $('askText')) })[d]?.();
  else if (name === 'read-text') { ownText = true; bridge.show('clear'); setItems(d.split(/\n+/).filter(t => t.trim()).flatMap((t, b) => splitPlain(t).map(s => ({ kind: 'text', text: s, spoken: s, block: b })))); player.play(0); }
  else if (name === 'read-from') {
    if (ownText || !player.items.length) await readPage(false);
    let i = await bridge.show('at', d.x, d.y);
    if (!(i >= 0) && !d.dbl) { await readPage(false, true); i = await bridge.show('at', d.x, d.y); if (!(i >= 0)) return note('There is no text to read at that spot.'); }
    if (i >= 0) { bridge.show('follow'); player.play(i); }
  }
});
function splitPlain(t) {
  const out = [];
  for (const { segment } of new Intl.Segmenter('en', { granularity: 'sentence' }).segment(t)) {
    if (out.length && (out.at(-1).length < 40)) out[out.length - 1] += segment; else out.push(segment);
  }
  return out.map(s => s.trim()).filter(s => /[\p{L}\p{N}]/u.test(s));
}

// ---------- controls ----------
const skip = n => { if (player.items.length) { bridge.show('follow'); player.go(player.i + n); } };
$('play').onclick = () => player.toggle();
$('prev').onclick = () => skip(-1);
$('next').onclick = () => skip(1);
$('speed').oninput = () => { settings.speed = $('speed').value / 100; $('speedOut').textContent = settings.speed.toFixed(2).replace(/0$/, '') + '×'; showLeft(); };
$('speed').onchange = () => { player.speed = settings.speed; player.refresh(); save(); showLeft(); };

function showItem(i) {
  const it = player.items[i]; if (!it) return;
  $('now').textContent = it.text; $('now').className = '';
  showLeft(); draw();
}
function showLeft() {
  if (!player.items.length) return void ($('left').textContent = '');
  const keep = player.speed; player.speed = settings.speed;
  const m = player.secondsLeft() / 60; player.speed = keep;
  $('left').textContent = m < 1 ? 'under a minute left' : m < 90 ? `${Math.round(m)} min left` : `${(m / 60).toFixed(1)} h left`;
}

// ---------- the strip: one bar per sentence, as wide as it is long ----------
const strip = $('strip'); let xs = [], hover = -1;
function measure() {
  const total = player.items.reduce((n, x) => n + x.spoken.length + 6, 0) || 1; let at = 0;
  xs = player.items.map(x => { const a = at / total; at += x.spoken.length + 6; return [a, at / total]; });
}
function draw() {
  const w = strip.clientWidth, dpr = devicePixelRatio, h = 26;
  if (strip.width !== Math.round(w * dpr) || strip.height !== h * dpr) { strip.width = Math.round(w * dpr); strip.height = h * dpr; }
  const g = strip.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  if (!xs.length) { g.fillStyle = '#154653'; g.fillRect(0, h - 4, w, 4); return; }
  const keys = new Set(ownText || !dig?.open ? [] : shown().flatMap(p => p.sources.map(s => s.i)));
  const gap = w / xs.length > 5 ? 1.5 : w / xs.length > 2.5 ? 0.6 : 0;
  xs.forEach(([a, b], i) => {
    const kind = player.items[i].kind, key = keys.has(i), tall = kind === 'heading' ? 22 : kind === 'text' ? 11 : 16;
    g.fillStyle = i === player.i ? '#2aeefb' : i === hover ? '#e8f4f3' : key ? '#ffbe5c' : i < player.i ? '#4a97a4' : '#28606e';
    const t = i === player.i ? h : key ? Math.max(tall, 18) : tall;
    g.fillRect(a * w, h - t, Math.max(i === player.i ? 3 : 0.8, (b - a) * w - gap), t);
  });
  strip.setAttribute('aria-valuemin', 1); strip.setAttribute('aria-valuemax', xs.length); strip.setAttribute('aria-valuenow', player.i + 1);
}
const under = e => { const x = e.offsetX / strip.clientWidth; return xs.findIndex(([a, b]) => x >= a && x < b); };
strip.onmousemove = e => { const i = under(e); if (i === hover) return; hover = i; draw(); if (i >= 0) { $('now').textContent = player.items[i].text; $('now').className = 'peek'; } };
strip.onmouseleave = () => { hover = -1; if (player.items.length) showItem(player.i); };
strip.onclick = e => { const i = under(e); if (i >= 0) { hover = -1; bridge.show('follow'); if (!ownText && !player.playing && player.items[i].t >= 0) playFrom(player.items[i].t); player.go(i); } };
strip.onkeydown = e => { if (e.key === 'ArrowRight') skip(1); else if (e.key === 'ArrowLeft') skip(-1); };
new ResizeObserver(draw).observe(strip);

// ---------- key points ----------
// dig: { id, mode, points, done, total, busy, open, error, model, dropped, tooLong }
let dig = null, digNo = 0, topOnly = false, fade = true;
const shown = () => (dig?.points || []).slice(0, topOnly ? 2 : undefined);

async function getPoints(mode) {
  const old = dig, my = dig = { id: ++digNo, mode, points: [], busy: mode !== 'saved', open: mode === 'ask' || mode === 'again' ? true : undefined };
  showPoints();
  const r = await bridge.points({ id: my.id, url: page.url, title: page.title, items: pageItems.map(x => ({ kind: x.kind, text: x.text })), mode, video: !!videoId(page.url), lang });
  if (dig !== my) return;
  if (r?.none || r?.stopped || (r?.error && mode === 'auto')) { dig = null; showPoints(); return; }     // unasked: no nagging, the button is still there
  if (r.error && old?.points.length) { dig = old; note(r.error); }     // a failed redo keeps the table you had
  else if (r.error) Object.assign(my, { busy: false, error: r.error });
  else Object.assign(my, r, { busy: false });
  if (my.points.length) my.open ??= true;
  else if (mode === 'auto') dig = null;
  showPoints(); refocus();
  if (dig === my && my.points.length && !page.url.startsWith('screen:') && settings.explain_by !== 'off' && my.points.some(p => !p.simple)) explainRows(settings.explain_by);
}
function dropPoints() { dig = null; bridge.simpleStop(); topOnly = false; pageItems = []; ownText = false; bridge.pointsStop(); document.body.classList.remove('full'); $('pointsBtn').disabled = true; showPoints(); }

// The last two columns: each row told like to a five-year-old, and the web pages that were looked at for it.
async function explainRows(by) {
  const my = dig; if (!my?.points.length || my.busy || my.explaining) return;
  my.explaining = ++digNo; my.exNote = ''; my.exError = ''; showPoints();
  const todo = my.points.map((p, n) => [p, n]).filter(([p]) => !p.simple), rows = my.points.map(p => {
    const at = p.sources.map(s => s.i).filter(i => i >= 0), near = at.length ? pageItems.slice(Math.max(0, Math.min(...at) - 3), Math.max(...at) + 4).filter(x => x.kind !== 'code').map(x => x.text).join(' ').slice(0, 900) : '';
    return { point: p.point, why: p.context, quotes: p.sources.map(s => s.text), near };
  });
  const r = await bridge.simple({ id: my.explaining, key: my.key, by, title: page.title, url: page.url, kind: videoId(page.url) ? 'video' : page.paper ? 'PDF' : 'article', rows, language: lang === 'en' || lang === 'other' ? '' : langName(lang), code: lang, model: settings.ask_model }).catch(e => ({ error: e.message }));
  my.explaining = 0; my.exNote = '';
  if (r.limit?.five >= 0) limitNote = `${Math.round(r.limit.five * 100)}% of your 5-hour Claude limit is used.`;
  if (dig !== my) return;
  if (r.error && todo.some(([p]) => !p.simple)) my.exError = r.error;
  if (r.instead) my.instead = r.instead;
  showPoints();
}

// The page was scanned again and sentences may have moved, so find each source by its words.
function refocus() {
  if (dig?.points.length && pageItems.length) for (const p of dig.points) for (const s of p.sources) {
    if (pageItems[s.i]?.text !== s.text) s.i = pageItems.findIndex(x => x.text === s.text);
  }
  const at = list => list.flatMap(p => p.sources.map(s => s.i)).filter(i => i >= 0);
  if (dig?.open && dig.points.length) bridge.focus({ top: dig.busy ? [] : at(dig.points.slice(0, 2)), keys: at(dig.busy ? dig.points : shown().slice(2)), fade: fade && !dig.busy });
  else bridge.focus(null);
  draw();
}
function showPoints() {
  const on = !!dig?.open && !homeShown;
  if ($('points').hidden === on) { $('points').hidden = !on; layout(); }
  $('pointsBtn').setAttribute('aria-expanded', on);
  $('pointsBtn').classList.toggle('busy', !!dig?.busy);
  $('pointsBtn').textContent = dig?.busy ? 'Finding key points…' : 'Key points';
  if (!on) return;
  const n = dig.points.length;
  $('pointsState').textContent = dig.error ? dig.error : dig.busy ? (!dig.total ? 'Waking the AI up…' : dig.done >= dig.total ? 'Checking the explanations…' : dig.total === 1 ? 'Reading the page…' : `Reading part ${dig.done + 1} of ${dig.total}…`)
    : n ? (n > 2 ? `${n} key points. The top two matter most.` : `${n} key point${n > 1 ? 's' : ''}.`) : 'The AI found no point that the page clearly backs up. Try “Do it again”.';
  for (const id of ['ptRead', 'ptTop', 'ptFade', 'ptCopy', 'ptCheck']) $(id).hidden = dig.busy || !n;
  $('ptTop').hidden ||= n < 3;
  $('ptSimple').hidden = dig.busy || !n || dig.points.every(p => p.simple); $('ptSimple').disabled = !!dig.explaining; $('ptSimple').textContent = dig.explaining ? 'Explaining…' : 'Explain simply';
  if (!dig.busy && n && (dig.explaining || dig.exError)) $('pointsState').textContent = dig.exError || dig.exNote || 'Writing the simple explanations…';
  $('ptAgain').hidden = !!dig.busy;
  $('ptTop').setAttribute('aria-pressed', topOnly); $('ptFade').setAttribute('aria-pressed', fade);
  $('ptFull').setAttribute('aria-pressed', document.body.classList.contains('full'));
  $('ptRead').textContent = ownText === 'points' ? 'Stop reading these' : 'Read these aloud';
  $('pointsFoot').hidden = dig.busy || !n;
  const video = !!videoId(page.url); $('whereHead').textContent = `Where the ${video ? 'video' : 'page'} says it`;
  $('pointsFoot').textContent = [`Picked by ${dig.model} on this laptop. It can still get things wrong, so click a quote to check it. The app orders them by the title, the opening, the conclusion and how much of the page they touch.`,
    (who => who && `Explained simply by ${who === 'Claude' ? 'Claude, which searched the web' : `${who} on this laptop, with Wikipedia`}${dig.instead ? `, because ${dig.instead}` : ''}. The links are pages it really found.`)(dig.points.find(p => p.simple)?.simple.by),
    dig.dropped ? `${dig.dropped} point${dig.dropped > 1 ? 's were' : ' was'} thrown out because the page didn't back ${dig.dropped > 1 ? 'them' : 'it'} up.` : '',
    video ? 'YouTube\'s captions are often automatic, so names and terms can be misheard.' : '',
    dig.tooLong ? `The ${video ? 'video' : 'page'} is very long, so only the first part was read.` : ''].filter(Boolean).join(' ');
  drawRows();
}
function drawRows() {
  if (!dig) return;
  const now = ownText === 'points' ? player.items[player.i]?.point : -1;
  $('ptRows').replaceChildren(...shown().map((p, n) => {
    const tr = document.createElement('tr'), cell = (...kids) => { const td = document.createElement('td'); td.append(...kids); tr.append(td); return td; };
    const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    tr.classList.toggle('speaking', n === now);
    cell(el('span', 'rank' + (n < 2 && !dig.busy ? ' top' : ''), n + 1));
    cell(p.point); const why = cell(p.context);
    const s5 = p.simple; if (s5?.wrong) why.append(el('span', 'odd', `Careful, this row is wrong. ${s5.wrong}`));
    if (p.odd?.length && !s5?.wrong) why.append(el('span', 'odd', `Check ${p.odd.join(', ')}: the page doesn't have ${p.odd.length > 1 ? 'those numbers' : 'that number'}.`));
    if (p.unless) why.append(el('span', 'odd', `The page adds a condition: “${p.unless}…”`));
    const baby = cell(...(s5 ? [s5.simple] : [el('span', 'wait', dig.explaining ? 'Looking it up…' : dig.busy ? '' : 'Press Explain simply')])); baby.className = 'baby';
    if (s5?.odd?.length) baby.append(el('span', 'odd', `Check ${s5.odd.join(', ')}: that number isn't in its sources.`));
    cell(...p.sources.map(s => {
      const b = el('button', 'quote', `“${s.text}”`), t = pageItems[s.i]?.t; b.title = t >= 0 ? 'Play the video from here' : 'Show this on the page';
      if (t >= 0) b.prepend(el('time', '', clock(t))); else if (page.paper && pageItems[s.i]?.page && !page.url.startsWith('screen:')) b.prepend(el('time', '', `p. ${pageItems[s.i].page}`));
      b.onclick = async () => { if (String(getSelection())) return; setFull(false); if (s.i < 0) return note('That sentence is no longer on the page.'); setTimeout(() => { bridge.show('follow'); bridge.show('show', s.i, true); if (t >= 0) playFrom(t); }, 60); };
      return b;
    }));
    cell(p.took);
    const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
    cell(...(!s5 ? [el('span', 'wait', dig.explaining ? 'Looking it up…' : dig.busy ? '' : 'Press Explain simply')] : !s5.sources.length ? [el('span', 'wait', 'No website. It used the page and what the AI already knew.')] : s5.sources.flatMap(w => {
      const b = el('button', 'web', w.title && !w.title.includes(host(w.url)) ? `${w.title}, ${host(w.url)}` : w.url.replace(/^https?:\/\/(?:www\.)?/, '').slice(0, 44)); b.title = w.url; b.onclick = () => { if (!String(getSelection())) bridge.openOut(w.url); }; return [b, el('small', '', w.gave || '')];
    })));
    return tr;
  }));
  if (now >= 0) $('ptRows').children[now]?.scrollIntoView({ block: 'nearest' });
}
async function playFrom(t) {
  if (ownText === 'points') { player.pause(); backToPage(); } else player.pause();
  const r = await bridge.seek(t);
  note(r === 'ad' ? `An ad is playing. The video jumps to ${clock(t)} when it ends.` : '');
}
function setFull(on) { if (document.body.classList.contains('full') === on) return; document.body.classList.toggle('full', on); showPoints(); layout(); }
function backToPage() {
  const at = Math.max(0, pageItems.indexOf(wasAt));
  ownText = false; setItems(pageItems); player.i = at; showItem(at); bridge.show('clear'); showPoints();
}
let wasAt = null;
const togglePoints = () => {
  if (!dig) return;
  dig.open = !dig.open; if (dig.busy) dig.mode = 'ask';
  if (!dig.open) { setFull(false); if (ownText === 'points') { player.pause(); backToPage(); } }
  showPoints(); refocus();
};
$('pointsBtn').onclick = () => {
  if (homeShown) return;
  if (!pageItems.length && videoId(page.url)) {      // moved here inside YouTube: load it fresh, or the last video's transcript could still be there
    askNext = true; if (moved) open(page.url); else readPage(false); return;
  }
  if (!pageItems.length) return; if (!dig || dig.error) getPoints('ask'); else togglePoints();
};
$('ptClose').onclick = togglePoints;
$('ptAgain').onclick = () => { if (ownText === 'points') { player.pause(); backToPage(); } getPoints('again'); };
$('ptTop').onclick = () => { topOnly = !topOnly; showPoints(); refocus(); };
$('ptFade').onclick = () => { fade = !fade; showPoints(); refocus(); };
$('ptFull').onclick = () => setFull(!document.body.classList.contains('full'));
$('ptRead').onclick = () => {
  if (ownText === 'points') { player.pause(); return backToPage(); }
  if (!ownText) wasAt = pageItems[player.i];
  const say = t => globalThis.__speech.clean(t, { lang }), list = shown();
  ownText = 'points';
  setItems(list.flatMap((p, n) => [[`${lang === 'en' ? 'Point ' : ''}${n + 1}. ${p.point}`, 'heading'], ...splitPlain(p.simple?.wrong ? '' : p.context).map(t => [t, 'text']), ...splitPlain(p.simple ? `${lang === 'en' ? 'In simple words. ' : ''}${p.simple.simple}` : '').map(t => [t, 'text'])].map(([text, kind]) => ({ kind, text, spoken: say(text), block: n, point: n, src: p.sources[0].i }))).filter(x => x.spoken));
  showPoints(); bridge.show('follow'); player.play(0);
};
$('ptCopy').onclick = async () => {
  const c = t => String(t).replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  await bridge.copy(`Key points of ${page.title}\n${isPasted(page.url) ? '' : page.url + '\n'}\n| | Key point | How and why | Where the page says it | What the AI took from it | Explained like I'm five | Where it looked online |\n|---|---|---|---|---|---|---|\n` +
    shown().map((p, n) => `| ${n + 1} | ${c(p.point)} | ${c(p.context)}${p.odd?.length ? ` (check ${p.odd.join(', ')}: not on the page)` : ''}${p.unless ? ` (condition on the page: "${c(p.unless)}")` : ''} | ${p.sources.map(s => { const t = pageItems[s.i]?.t; return `${t >= 0 ? `[${clock(t)}](https://youtu.be/${videoId(page.url)}?t=${t}) ` : page.paper && pageItems[s.i]?.page ? `p. ${pageItems[s.i].page} ` : ''}"${c(s.text)}"`; }).join('<br>')} | ${c(p.took)} | ${p.simple ? `${p.simple.wrong ? `(This row is wrong: ${c(p.simple.wrong)}) ` : ''}${c(p.simple.simple)}` : ''} | ${(p.simple?.sources || []).map(w => `[${c(w.title || w.url).replace(/[[\]]/g, '')}](${w.url}): ${c(w.gave)}`).join('<br>')} |`).join('\n') + '\n');
  $('ptCopy').textContent = 'Copied'; setTimeout(() => { $('ptCopy').textContent = 'Copy table'; }, 1500);
};

// ---------- pictures ----------
let pics = [], picNo = 0;
function dropPictures() { pics = []; picNo++; $('picsBtn').hidden = true; openPics(false); }
async function findPictures() {
  const my = ++picNo, found = videoId(page.url) ? [] : await bridge.pictures(); if (my !== picNo) return;
  pics = found; $('picsBtn').hidden = !pics.length; $('picsBtn').textContent = `Pictures (${pics.length})`;
  if (!$('pics').hidden) drawPics();
}
function openPics(on) {
  if (on) { $('panel').hidden = true; $('voiceBtn').setAttribute('aria-expanded', false); openAsk(false); }
  $('pics').hidden = !on; $('picsBtn').setAttribute('aria-expanded', on); if (on) drawPics();
}
$('picsBtn').onclick = () => openPics($('pics').hidden);
$('picsAll').onclick = async () => { const my = picNo; for (const p of [...pics]) { if (my !== picNo || $('pics').hidden) return; if (!p.text) await explainPicture(p.n); } };
// A smaller JPEG is quicker for the model and always a format it can open.
async function shrink(src) {
  const i = new Image(); i.src = src; await i.decode();
  const w = i.naturalWidth || 800, h = i.naturalHeight || 600, k = Math.min(1, 1120 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(32, w * k); c.height = Math.max(32, h * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}
async function explainPicture(n) {
  const my = picNo, p = pics[n]; if (!p || p.busy) return;
  p.busy = true; p.error = ''; drawPics(); $('picList').children[n]?.scrollIntoView({ block: 'nearest' });
  try {
    p.thumb ||= await shrink(await bridge.pictureGet(n)); if (my !== picNo) return; drawPics();
    const r = await bridge.pictureExplain({ image: p.thumb.split(',')[1], title: page.title, cap: p.cap || p.alt, near: p.near, lang, url: page.url });
    if (r.error) p.error = r.error; else {
      p.text = r.text;
      const it = p.item >= 0 && pageItems[p.item]; if (it) it.spoken = globalThis.__speech.clean((lang === 'en' ? 'Picture: ' : '') + r.text, { lang });      // from now on this is what Alcom says here
    }
  } catch { p.error = 'I could not get this picture off the page.'; }
  p.busy = false; if (my === picNo) drawPics();
}
const readPicture = p => readOut(p.text);
function readOut(text) {
  player.pause(); if (!ownText) wasAt = pageItems[player.i];
  ownText = 'points'; const say = t => globalThis.__speech.clean(t, { lang });
  setItems(splitPlain(text).map((t, i) => ({ kind: 'text', text: t, spoken: say(t), block: 0, src: -1 })).filter(x => x.spoken)); player.play(0);
}
function drawPics() {
  $('picList').replaceChildren(...pics.map((p, n) => {
    const li = document.createElement('li'), el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
    if (p.thumb) { const b = el('button', 'thumb', ''), i = new Image(); i.src = p.thumb; i.alt = p.cap || p.alt || `Picture ${n + 1}`; b.title = 'Show this on the page'; b.onclick = () => bridge.pictureShow(n); b.append(i); li.append(b); }
    const label = p.cap || p.alt || `Picture ${n + 1}`; li.append(el('b', '', `${p.page && !page.url.startsWith('screen:') ? `Page ${p.page}. ` : ''}${label.length > 130 ? label.slice(0, 128) + '…' : label}`));
    if (p.text) li.append(el('p', '', p.text)); if (p.error) li.append(el('p', 'odd', p.error));
    const row = el('div', 'row', ''), show = el('button', '', 'Show'), go = el('button', '', p.busy ? 'Looking at it…' : p.text ? 'Read it aloud' : p.error ? 'Try again' : 'Explain');
    show.onclick = () => bridge.pictureShow(n); go.disabled = !!p.busy; go.onclick = () => (p.text ? readPicture(p) : explainPicture(n)); row.append(go, show); li.append(row); return li;
  }));
  $('picsAll').hidden = pics.length < 2 || pics.every(p => p.text);
}

// ---------- talking to Claude ----------
// One chat per page: { log: [{ me, text, about } | { text, error, state }], session, sent, busy }
const chats = new Map(), fresh = () => ({ log: [], session: null, sent: '', busy: null });
let chat = fresh(), aboutText = '', askNo = 0, limitNote = '';
function chatFor(url) {
  const key = videoId(url) || url.split('#')[0]; if (chat.key === key) return;
  if (chat.busy) bridge.askStop();
  chat = chats.get(key) || fresh(); chat.key = key; chats.set(key, chat); about(''); if (!$('ask').hidden) drawChat();
}
function openAsk(on) {
  if (on) { openPics(false); $('panel').hidden = true; $('voiceBtn').setAttribute('aria-expanded', false); }
  $('ask').hidden = !on; $('askBtn').setAttribute('aria-expanded', on);
  if (on) { drawChat(); $('askText').focus(); if (chat.state) checkClaude(); }
}
$('askBtn').onclick = () => openAsk($('ask').hidden);
$('askNew').onclick = () => { if (chat.busy) bridge.askStop(); const key = chat.key; chat = { ...fresh(), key }; chats.set(key, chat); drawChat(); $('askText').focus(); };
$('askModel').onchange = () => { settings.ask_model = $('askModel').value; save(); };
function about(t) { aboutText = String(t || '').replace(/\s+/g, ' ').trim(); $('askAbout').hidden = !aboutText; $('askAbout').firstElementChild.textContent = aboutText; }
$('askAbout').lastElementChild.onclick = () => about('');
$('askText').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('askForm').requestSubmit(); } else if (e.key === 'Escape') openAsk(false); };
$('askForm').onsubmit = e => { e.preventDefault(); if (chat.busy) return bridge.askStop(); const t = $('askText').value.trim(); if (t) { $('askText').value = ''; askClaude(t); } };
$('ptSimple').onclick = () => explainRows(settings.explain_by === 'llama' ? 'llama' : 'claude');
$('ptCheck').onclick = () => { openAsk(true); askClaude('Check my key points table against the page. For each row: right, half right or wrong, and why, in one or two short sentences. Then say what important thing is missing. End with a score out of 10.'); };

async function askClaude(question) {
  if (chat.busy) return;
  const my = chat, kind = videoId(page.url) ? 'video' : page.url.startsWith('screen:') ? 'screen' : page.paper ? 'PDF' : 'article';
  if (!pageItems.length && videoId(page.url)) { my.log.push({ text: '', error: 'Press Key points first, so I can read what this video says.' }); return drawChat(); }
  const picked = aboutText || (homeShown ? '' : String(await bridge.show('selection') || '').trim()), points = dig?.busy ? [] : dig?.points || [], table = JSON.stringify(points.map(p => p.point));
  const history = my.log.filter(m => m.text).slice(-12).map(m => ({ me: !!m.me, text: m.text.slice(0, 3000) }));
  my.log.push({ me: true, text: question, about: picked.slice(0, 200) }); my.busy = { id: ++askNo, text: '', note: '' }; about(''); drawChat();
  const items = pageItems.map(x => ({ kind: x.kind, text: x.text, page: x.page, t: x.t })), at = ownText ? pageItems.indexOf(wasAt) : player.i;
  const r = await bridge.ask({ id: my.busy.id, question, session: my.session, newTable: !!my.session && points.length > 0 && table !== my.sent, history, selection: picked, at: items.length ? at : -1, model: settings.ask_model,
    page: { title: homeShown ? 'No page is open' : page.title, url: page.url, kind, items: homeShown ? [] : items, points } }).catch(e => ({ error: e.message }));
  my.busy = null; my.state = r.state || '';
  if (r.session) { my.session = r.session; my.sent = table; }
  if (r.limit?.five >= 0) limitNote = `${Math.round(r.limit.five * 100)}% of your 5-hour Claude limit is used.`;
  if (r.state) { my.log.pop(); my.again = question; } else if (r.text || r.error) my.log.push({ text: r.text || '', error: r.error || '' });
  if (my === chat) drawChat();
}
async function checkClaude() {
  const my = chat, s = await bridge.askStatus(); my.state = s.state === 'ready' ? '' : s.state;
  if (my === chat) { drawChat(); if (!my.state && my.again) { const q = my.again; my.again = ''; askClaude(q); } }
}
addEventListener('focus', () => { if (!$('ask').hidden && chat.state && !chat.busy) checkClaude(); });

// Plain, safe formatting: everything is put in as text, never as HTML. [12] becomes a button that shows that sentence.
function rich(text) {
  const out = document.createElement('div'); out.className = 'claude';
  const el = (tag, t) => { const e = document.createElement(tag); if (t !== undefined) e.textContent = t; return e; };
  const cite = n => {
    const it = pageItems[n]; if (!it) return document.createTextNode('');
    const b = el('button', it.t >= 0 ? clock(it.t) : it.page && page.paper && !page.url.startsWith('screen:') ? `p. ${it.page}` : '\u2197'); b.className = 'cite'; b.title = it.text;
    b.onclick = () => { setFull(false); bridge.show('follow'); bridge.show('show', n, true); if (it.t >= 0) playFrom(it.t); }; return b;
  };
  const inline = (box, t) => {
    for (const m of t.split(/(`[^`]+`|\*\*[^*]+\*\*|\s?\[\d+(?:\s*[,–-]\s*\d+)*\])/)) {
      if (!m) continue; const c = m.match(/^\s?\[([\d,\s–-]+)\]$/);
      if (c && pageItems.length) for (const part of c[1].split(',')) box.append(' ', cite(+part.trim().split(/\s*[–-]\s*/)[0]));
      else if (/^`/.test(m)) box.append(el('code', m.slice(1, -1))); else if (/^\*\*/.test(m)) { const b = el('b'); inline(b, m.slice(2, -2)); box.append(b); } else box.append(m);
    }
  };
  for (const [i, part] of text.split(/```/).entries()) {
    if (i % 2) { const pre = el('pre'); pre.append(el('code', part.replace(/^\w*\n/, '').trimEnd())); out.append(pre); continue; }
    let list = null, para = null;
    for (const line of part.split('\n')) {
      const b = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)/);
      if (b) { const tag = b[1] ? 'OL' : 'UL'; if (list?.tagName !== tag) { list = el(tag); if (b[1]) list.start = +b[1]; out.append(list); } const li = el('li'); inline(li, b[2]); list.append(li); para = null; }
      else if (!line.trim()) { para = null; }
      else { if (!para) { para = el('p'); out.append(para); list = null; } else para.append(el('br')); inline(para, line.replace(/^#+\s*/, '')); }
    }
  }
  return out;
}
const IDEAS = ['Explain this to me simply', 'What are the 3 things I should remember?', 'Quiz me on this, one question at a time', 'What would an interviewer ask about this?'];
function drawChat() {
  const log = $('askLog'), el = (tag, cls, t) => { const e = document.createElement(tag); e.className = cls; e.textContent = t; return e; };
  log.replaceChildren(...chat.log.map(m => {
    if (m.me) { const d = el('div', 'me', ''); if (m.about) d.append(el('q', '', m.about)); d.append(m.text); return d; }
    const d = m.text ? rich(m.text) : el('div', 'claude', ''); if (m.error) d.append(el('p', 'odd', m.error));
    if (m.text) {
      const row = el('div', 'tools', ''), say = el('button', '', 'Read it aloud'), copy = el('button', '', 'Copy'), plain = m.text.replace(/\s?\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '');
      say.onclick = () => readOut(plain.replace(/```[\s\S]*?```/g, ' ')); copy.onclick = async () => { await bridge.copy(plain); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); };
      row.append(say, copy); d.append(row);
    }
    return d;
  }));
  if (chat.state) {
    const d = el('div', '', ''), gone = chat.state === 'missing', b = el('button', 'main', gone ? 'Get Claude Code' : 'Sign in'), again = el('button', 'plain', 'I did, check again');
    d.append(el('p', '', gone ? 'To talk to me here, this laptop needs Claude Code, a free program from Anthropic. It uses the Claude plan you already pay for.' : 'Claude Code is here, but you are not signed in to it yet.'), el('p', 'wait', `A window opens and ${gone ? 'installs it, then ' : ''}takes you to Claude's own sign-in page. Come back here when it says Done.`));
    const row = el('div', 'row', ''); b.onclick = () => bridge.askSetup(gone ? 'install' : 'sign-in'); again.onclick = checkClaude; row.append(b, again); d.append(row); log.append(d);
  } else if (!chat.log.length) {
    const d = el('div', 'ideas', ''); d.append(el('p', 'wait', homeShown || !pageItems.length ? 'Open a page and I can read along with you.' : 'I can see this page and your key points table. Ask me anything, or start here:'));
    if (!homeShown && pageItems.length) for (const t of IDEAS) { const b = el('button', '', t); b.onclick = () => askClaude(t); d.append(b); }
    log.append(d);
  }
  $('askGo').textContent = chat.busy ? 'Stop' : 'Ask'; $('askFoot').textContent = `The page's text is sent to Claude when you ask. ${limitNote}`;
  drawBusy(); log.scrollTop = log.scrollHeight;
}
function drawBusy() {
  const log = $('askLog'), low = log.scrollHeight - log.scrollTop - log.clientHeight < 60; log.querySelector('.now')?.remove(); if (!chat.busy) return;
  const d = chat.busy.text ? rich(chat.busy.text) : document.createElement('div'); d.classList.add('now', 'claude');
  if (!chat.busy.text || chat.busy.note) { const p = document.createElement('p'); p.className = 'wait'; p.textContent = chat.busy.note || 'Reading along…'; d.append(p); }
  log.append(d); if (low) log.scrollTop = log.scrollHeight;
}

// ---------- files ----------
$('pick').onclick = () => bridge.pick();
$('chromeSetup').onclick = () => { $('chromeSteps').hidden = false; bridge.chromeSetup(); };
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); const f = e.dataTransfer.files[0], t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'); if (f) { note(''); bridge.openFile(f); } else if (t) open(t); });

// ---------- reading list ----------
function remember(done = false) {
  if (!page.url || isPasted(page.url) || ownText || !player.items.length || (player.i < 2 && !done)) return;
  recent = [{ url: page.url, title: page.title, at: player.items[player.i].text, part: done ? 1 : xs[player.i][0] }, ...recent.filter(r => r.url !== page.url)].slice(0, 30);
  bridge.save({ recent });
}
function drawRecent() {
  $('recentWrap').hidden = !recent.length;
  $('recent').replaceChildren(...recent.map(r => {
    const li = document.createElement('li'), b = document.createElement('button'), x = document.createElement('button');
    b.className = 'open';
    const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; b.append(e); };
    el('b', '', r.title || r.url);
    let host = r.url; try { host = new URL(r.url).hostname.replace(/^www\./, '') || 'On this computer'; } catch { }
    el('small', 'site', host); el('small', 'part', r.part >= 1 ? 'Finished' : `${Math.round(r.part * 100)}% read`);
    b.onclick = () => open(r.url, r.part >= 1 ? null : r.at);
    x.className = 'plain'; x.textContent = 'Remove'; x.setAttribute('aria-label', `Remove ${r.title}`);
    x.onclick = () => { recent = recent.filter(o => o !== r); bridge.save({ recent }); drawRecent(); };
    li.append(b, x); return li;
  }));
}

// ---------- voices ----------
const all = () => [...mine, ...CAST];
const chosen = () => all().find(v => v.id === settings.voice) || CAST[0];
const blend = v => { const m = Math.round(v.mix * 100); return m === 0 || v.a === v.b ? `All ${nameOf(v.a)}` : m === 100 ? `All ${nameOf(v.b)}` : `${100 - m}% ${nameOf(v.a)}, ${m}% ${nameOf(v.b)}`; };
function save() { bridge.save({ settings, voices: mine }); }
// The page decides the language; a native voice reads it with your voice's pitch and sound.
let lang = 'en';
const canSpeak = () => lang === 'en' || !!LANGS[lang];
const langName = l => { try { return l === 'other' ? 'this language' : new Intl.DisplayNames('en', { type: 'language' }).of(l); } catch { return 'this language'; } };
function setLang(l = 'en') {
  if (l !== lang) { lang = l; player.voice = nativeVoice(draft, lang); drawVoices(); }
  if (!canSpeak()) note(`There is no voice for ${langName(lang)}. Key points still work, and the voices speak English, Hindi, Spanish, French, Italian and Portuguese.`);
}
function useVoice(id) { settings.voice = id; draft = { ...chosen() }; applyVoice(); save(); }
function applyVoice() { player.voice = nativeVoice(draft, lang); drawVoices(); player.refresh(); }
function drawVoices() {
  const cur = chosen(), changed = ['a', 'b', 'mix', 'pitch', 'fx'].some(k => draft[k] !== cur[k]);
  $('cast').replaceChildren(...all().map(v => {
    const row = document.createElement('div'), b = document.createElement('button'), s = document.createElement('small');
    row.className = 'who'; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', v.id === cur.id);
    b.className = 'pick'; b.textContent = v.name; s.textContent = v.about || `${blend(v)}, ${FX[v.fx].label.toLowerCase()}`; b.append(s);
    b.onclick = () => useVoice(v.id); row.append(b);
    if (mine.includes(v)) { const x = document.createElement('button'); x.className = 'plain'; x.textContent = 'Delete'; x.setAttribute('aria-label', `Delete ${v.name}`); x.onclick = () => { mine = mine.filter(o => o !== v); if (v.id === cur.id) useVoice('alcom'); else { drawVoices(); save(); } }; row.append(x); }
    return row;
  }));
  $('voiceBtn').textContent = `Voice: ${changed ? 'your mix' : cur.name}${LANGS[lang] ? ` (${LANGS[lang]})` : ''}`;
  $('va').value = draft.a; $('vb').value = draft.b; $('mix').value = draft.mix * 100; $('mixOut').textContent = blend(draft);
  $('pitch').value = draft.pitch * 100; $('pitchOut').textContent = Math.round(draft.pitch * 100) + '%'; $('fx').value = draft.fx; $('reset').hidden = !changed;
}
for (const id of ['va', 'vb']) for (const [group, voices] of Object.entries(BASE)) {
  const g = document.createElement('optgroup'); g.label = group;
  for (const [v, n] of Object.entries(voices)) g.append(new Option(n, v));
  $(id).append(g);
}
for (const [k, f] of Object.entries(FX)) $('fx').append(new Option(f.label, k));
const fromPanel = () => { draft = { ...draft, a: $('va').value, b: $('vb').value, mix: $('mix').value / 100, pitch: $('pitch').value / 100, fx: $('fx').value }; };
$('mix').oninput = $('pitch').oninput = () => { fromPanel(); $('mixOut').textContent = blend(draft); $('pitchOut').textContent = $('pitch').value + '%'; };
for (const id of ['va', 'vb', 'mix', 'pitch', 'fx']) $(id).onchange = () => { if (id === 'vb' && $('mix').value === '0') $('mix').value = 50; fromPanel(); applyVoice(); };
$('reset').onclick = () => { draft = { ...chosen() }; applyVoice(); };

const tester = new Player({ tts: bridge.tts, drop: () => { }, onError: t => note(t) });
$('hear').onclick = () => {
  player.pause(); tester.voice = draft; tester.speed = settings.speed;
  tester.load([{ kind: 'text', block: 0, spoken: 'This is how I sound. Give me a long page, and I will read every word of it to you.' }]); tester.play(0);
};
$('saveVoice').onsubmit = e => {
  e.preventDefault();
  const name = $('voiceName').value.trim(); if (!name) return $('voiceName').focus();
  const old = mine.find(v => v.name.toLowerCase() === name.toLowerCase());
  const v = { ...draft, id: old?.id || 'my-' + Date.now(), name, about: '' };
  mine = [v, ...mine.filter(o => o !== old)]; $('voiceName').value = ''; useVoice(v.id);
};
$('voiceBtn').onclick = () => { const open = $('panel').hidden; if (open) { openPics(false); openAsk(false); } $('panel').hidden = !open; $('voiceBtn').setAttribute('aria-expanded', open); };
$('explain_by').onchange = () => { settings.explain_by = $('explain_by').value; save(); if (dig?.open && settings.explain_by !== 'off' && !page.url.startsWith('screen:')) explainRows(settings.explain_by); };
$('points_auto').onchange = () => { settings.points_auto = $('points_auto').checked; save(); };
for (const k of ['auto', 'whole', 'images', 'code', 'citations']) $(k).onchange = async () => {
  settings[k] = $(k).checked; save();
  if (k === 'auto' || homeShown || !page.url || videoId(page.url)) return;
  const was = player.playing; resumeText = player.items[player.i]?.text || null;
  if (await readPage(false) && was) player.play();
};

// ---------- start ----------
const s = await bridge.start();
settings = { ...DEFAULTS, ...s.settings }; mine = s.voices || []; recent = s.recent || [];
for (const k of ['auto', 'points_auto', 'whole', 'images', 'code', 'citations']) $(k).checked = settings[k];
$('speed').value = settings.speed * 100; player.speed = settings.speed; $('speed').oninput();
$('askModel').value = settings.ask_model; $('explain_by').value = settings.explain_by;
$('screenLine').hidden = !s.screenKey;
if (!s.hotkey) $('hotkeyLine').textContent = 'Another app already uses Ctrl+Alt+R, so paste links here instead.';
draft = { ...chosen() }; player.voice = nativeVoice(draft, lang); drawVoices();
idle(''); showHome(true); draw();
window.__player = player;   // handy in the console
