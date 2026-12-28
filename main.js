// Page Reader: a small browser window that reads the page aloud.
const { app, BrowserWindow, WebContentsView, Menu, ipcMain, globalShortcut, clipboard, utilityProcess, powerSaveBlocker, session, shell, protocol, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const points = require('./digest.js');
const ocr = require('./screen/ocr.js');
const sight = require('./see.js');
const talk = require('./ask.js');
const backup = require('./simple.js');
const receive = require('./receive.js');

app.setName('Page Reader');
if (process.env.READER_DATA) app.setPath('userData', process.env.READER_DATA);
else app.setPath('userData', path.join(app.getPath('appData'), 'page-reader'));
app.setAppUserModelId('The5Seas.PageReader');
if (!app.requestSingleInstanceLock()) app.exit();

const WORLD = 999;   // our code runs in its own world inside each page
const HOTKEY = 'Control+Alt+R', SCREEN_KEY = 'Control+Alt+S';
const SAVE = path.join(app.getPath('userData'), 'reader.json');
const PAGE_CODE = ['Readability.js', 'speech.js', 'video.js', 'scan.js'].map(f => fs.readFileSync(path.join(__dirname, 'page', f), 'utf8'));
PAGE_CODE[0] += '\n;globalThis.Readability = Readability;';

const PAGE_CSS = `::highlight(reader-now){background-color:#2aeefb;color:#04232b}
::highlight(reader-top){background-color:#ffbe5c;color:#2b1a00}
::highlight(reader-key){background-color:#ffe7bd;color:#2b1a00}
::highlight(reader-fade){color:rgb(128 128 128 / .5)}
html[data-reader-fade] :is(img,video,picture,svg,canvas,iframe){opacity:.35!important}`;

// PDFs, scans and pictures of the screen are shown by our own viewer in paper/, at an address websites can't use.
const PAPER = 'readerpdf', COPY = 'readercopy';      // COPY: a page sent from Chrome, where you are signed in
protocol.registerSchemesAsPrivileged([{ scheme: PAPER, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }, { scheme: COPY, privileges: { standard: true, secure: true } }]);
const copies = new Map();      // id -> page
const papers = new Map();      // id -> { bytes, type, url, name, text }
const paperOf = url => { if (!String(url).startsWith(PAPER + '://')) return null; try { return papers.get(new URL(url).searchParams.get('id')) || { url: '', name: '' }; } catch { return null; } };

let win = null, view = null, hotkeyOk = false, screenOk = false, blocker = null;
let store = { settings: {}, voices: [], recent: [] };
try { store = { ...store, ...JSON.parse(fs.readFileSync(SAVE, 'utf8')) }; } catch { }
const send = (name, data) => { if (win && !win.isDestroyed()) win.webContents.send('event', name, data); };

let saveTimer = null;
function writeStore() {
  clearTimeout(saveTimer); saveTimer = null;
  fs.mkdirSync(path.dirname(SAVE), { recursive: true });
  fs.writeFileSync(SAVE + '.tmp', JSON.stringify(store, null, 1)); fs.renameSync(SAVE + '.tmp', SAVE);
}

// ---------- voice ----------
let voiceProc = null, seq = 0;
const waiting = new Map();
function voiceCall(msg) {
  return new Promise(resolve => {
    if (!voiceProc) {
      voiceProc = utilityProcess.fork(path.join(__dirname, 'voice-worker.js'), [], { serviceName: 'Page Reader voice' });
      voiceProc.on('message', m => {
        if (m.progress !== undefined) return send('voice-download', m.progress);
        const done = waiting.get(m.id); waiting.delete(m.id);
        if (m.audio64) { const b = Buffer.from(m.audio64, 'base64'); m = { audio: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), sampleRate: m.sampleRate }; }
        done?.(m);
      });
      voiceProc.on('exit', () => { voiceProc = null; for (const w of waiting.values()) w({ error: 'The voice stopped working. Press play to restart it.' }); waiting.clear(); });
    }
    const id = ++seq;
    waiting.set(id, resolve);
    voiceProc.postMessage({ ...msg, id });
  });
}

// ---------- the web page ----------
const GOOGLE = process.env.READER_GOOGLE || 'accounts.google.com';
const isWeb = u => /^https?:\/\//i.test(u);
const LIB = PAGE_CODE.join('\n;\n') + '\n;0';
async function inPage(expr) {
  const run = code => view.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
  const guarded = `globalThis.__reader ? (${expr}) : '__none'`;
  const r = await run(guarded);
  if (r !== '__none') return r;
  await run(LIB);          // first call on this page: bring our code in
  return run(guarded);
}

// Every kind of YouTube link becomes the ordinary video page, because that one has the transcript.
const videoId = u => (String(u).match(/^https?:\/\/(?:(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com\/(?:shorts\/|live\/|embed\/|watch\?(?:[^#]*&)?v=)|youtu\.be\/)([\w-]{11})(?![\w-])/i) || [])[1];
function tidy(url) {
  const id = videoId(url); if (!id) return url;
  const t = (url.match(/[?&#](?:t|start)=(\d+[\dhms]*)/) || [])[1];
  return `https://www.youtube.com/watch?v=${id}${t ? `&t=${t}` : ''}`;
}
function openUrl(url, auto = true) {
  url = tidy(url);
  view.webContents.stop();
  view.autoRead = auto;
  view.webContents.loadURL(url).catch(() => { });   // failures arrive in did-fail-load
}
const FILE = /^(?:file:\/\/\/?|[a-z]:[\\/]|\\\\|\/)[^\n]+\.(pdf|png|jpe?g|webp|txt|md)$/i;
async function openFile(where, auto = true) {
  const file = /^file:/i.test(where) ? require('url').fileURLToPath(where) : where, name = path.basename(file);
  let bytes; try { bytes = await fs.promises.readFile(file); } catch { return send('problem', { text: `I can't open ${name}. Check that it is still there.` }); }
  if (/\.(txt|md)$/i.test(name)) return openText(bytes.toString('utf8'));
  showPaper({ bytes, url: require('url').pathToFileURL(file).href, name, picture: !/\.pdf$/i.test(name) }, auto);
}
function showPaper(p, auto = true) {
  const id = crypto.randomUUID(); p.type = p.picture ? (p.bytes[0] === 0x89 ? 'image/png' : p.bytes[0] === 0xff ? 'image/jpeg' : 'image/webp') : 'application/pdf';
  papers.set(id, p); for (const old of [...papers.keys()].slice(0, -6)) papers.delete(old);
  view.autoRead = auto;
  view.webContents.loadURL(`${PAPER}://doc/view.html?${new URLSearchParams({ id, name: p.name.replace(/\.pdf$/i, ''), ...(p.picture ? { kind: 'picture' } : {}) })}`).catch(() => { });
}
async function fetchPdf(url, auto = view.autoRead) {
  send('status', 'Getting the PDF…');
  try {
    const r = await session.fromPartition('persist:pages').fetch(url, { credentials: 'include' }), bytes = Buffer.from(await r.arrayBuffer());
    if (!r.ok) throw new Error(`the site answered ${r.status}`);
    if (!bytes.subarray(0, 1024).includes('%PDF')) throw new Error('the site sent something else');
    showPaper({ bytes, url, name: decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'PDF') }, auto);
  } catch (e) { send('problem', { text: `Could not get that PDF: ${e.message}. Download it in your browser and drop the file here.`, url }); }
}
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm' };
async function servePaper(req) {
  const u = new URL(req.url);
  if (u.pathname === '/file') { const p = papers.get(u.search.slice(1)); return p ? new Response(p.bytes, { headers: { 'content-type': p.type } }) : new Response('', { status: 404 }); }
  const base = path.join(__dirname, 'paper'), file = path.normalize(path.join(base, decodeURIComponent(u.pathname)));
  if (!file.startsWith(base + path.sep)) return new Response('', { status: 403 });
  try { return new Response(await fs.promises.readFile(file), { headers: { 'content-type': MIME[path.extname(file).slice(1)] || 'application/octet-stream', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data: blob:; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:" } }); } catch { return new Response('', { status: 404 }); }
}

// ---------- the window in front, read from a picture of it ----------
let looking = false;
async function readScreen() {
  if (looking) return; looking = true;
  try {
    const r = await ocr.readWindow();
    if (r.pid === process.pid) { surface(); return send('problem', { text: 'That was the reader itself. Click on the window you want first, then press Ctrl+Alt+S.' }); }
    surface(); showPaper({ bytes: r.png, url: 'screen:' + Date.now(), name: r.title || 'Your screen', picture: true, text: [{ ...r.page, page: 0 }] });
  } catch (e) { surface(); send('problem', { text: `I couldn't read the screen: ${e.message}` }); }
  finally { looking = false; }
}
// A scanned PDF or a picture has no text yet: have Windows read it, page by page, and hand it to the viewer.
async function recognise(pages) {
  const p = paperOf(view.webContents.getURL()), LIMIT = 40, here = view.webContents.getURL();
  if (!p.text) {
    const got = [], total = Math.min(pages, LIMIT);
    for (let a = 0; a < total; a += 5) {
      send('status', total > 1 ? `Reading the text in the scan, page ${a + 1} of ${total}…` : 'Reading the text in the picture…');
      const pics = []; for (let n = a; n < Math.min(total, a + 5); n++) pics.push(Buffer.from((await inPage(`__reader.pageImage(${n})`)).split(',')[1], 'base64'));
      if (view.webContents.getURL() !== here) return false;
      (await ocr.readImages(pics)).forEach((x, i) => got.push({ ...x, page: a + i }));
    }
    p.text = got; p.cut = pages > LIMIT ? LIMIT : 0;
  }
  await inPage(`dispatchEvent(new CustomEvent('reader-ocr', { detail: ${JSON.stringify(JSON.stringify(p.text))} }))`);
  return true;
}

// ---------- pages sent from Chrome ----------
// They can be private (mail, a course, a document), so they count as "from your screen": never saved, and never sent anywhere unless you press a button.
const addressOf = url => (String(url).startsWith(COPY + '://') ? 'screen:chrome:' + new URL(url).pathname.slice(1) : null);
function showCopy(p) {
  surface();
  if (p.link) return openUrl(p.url);
  if (p.pdf) return showPaper({ bytes: Buffer.from(p.pdf, 'base64'), url: 'screen:chrome:' + Date.now(), name: p.title || 'PDF' });
  const id = crypto.randomUUID(); copies.set(id, receive.toHtml(p)); for (const old of [...copies.keys()].slice(0, -6)) copies.delete(old);
  view.webContents.stop(); view.autoRead = true;
  view.webContents.loadURL(`${COPY}://page/${id}`).catch(() => { });
}
const serveCopy = req => { const html = copies.get(new URL(req.url).pathname.slice(1)); return html ? new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': receive.RULES } }) : new Response('', { status: 404 }); };

function toUrl(text) {
  const t = text.trim();
  if (isWeb(t)) return t;
  if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/\S*)?$/i.test(t)) return 'http://' + t;
  if (/^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(t)) return 'https://' + t;
  return null;
}
function openAnything(text) {
  const t = String(text || '').trim();
  if (!t) return { error: 'There is nothing to read yet. Copy a link or some text first.' };
  const file = t.replace(/^"(.*)"$/, '$1'); if (FILE.test(file)) { openFile(file); return {}; }
  const url = toUrl(t);
  if (url) openUrl(url);
  else if (t.length > 160 || t.includes('\n')) openText(t);
  else openUrl('https://www.google.com/search?q=' + encodeURIComponent(t), false);
  return {};
}
// The clipboard answers with a promise in this Electron. tell: show a problem in the window, for when nobody waits for the answer.
async function openCopied(tell) {
  const r = openAnything(await Promise.resolve(clipboard.readText()).catch(() => ''));
  if (tell === true && r.error) send('problem', { text: r.error });
  return r;
}
function openText(text) {
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const paras = text.split(/\n\s*\n/).map(p => `<p>${esc(p.trim()).replace(/\n/g, ' ')}</p>`).join('\n');
  const html = `<!doctype html><meta charset="utf-8"><title>Pasted text</title><style>body{font:19px/1.65 Georgia,serif;max-width:38em;margin:48px auto;padding:0 24px;color:#0c2a33;background:#eef5f5}</style><main>${paras}</main>`;
  view.autoRead = true;
  view.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => { });
}

function createView() {
  const ses = session.fromPartition('persist:pages');
  // look like the ordinary Chromium this is; some sites turn away anything with an unknown name
  ses.setUserAgent(ses.getUserAgent().replace(/\s(?:Electron|page-reader|Page Reader|PageReader)\/\S+/gi, ''));
  ses.protocol.handle(PAPER, servePaper); ses.protocol.handle(COPY, serveCopy);
  // a link that turns out to be a PDF: stop it before Chromium's own viewer opens, and show it in ours
  ses.webRequest.onHeadersReceived((d, cb) => {
    const type = Object.entries(d.responseHeaders || {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1]?.[0] || '';
    if (d.resourceType !== 'mainFrame' || d.method !== 'GET' || d.statusCode !== 200 || !/^application\/(?:x-)?pdf/i.test(type)) return cb({});
    const auto = view.autoRead; view.stopped = d.url;      // the stopped page still "loads" as an empty one: ignore it
    cb({ cancel: true }); setTimeout(() => fetchPdf(d.url, auto));
  });
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen'));
  ses.setPermissionCheckHandler((_wc, perm) => perm === 'fullscreen');
  ses.on('will-download', (e, item) => {
    e.preventDefault();
    const pdf = /pdf/i.test(item.getMimeType()) || /\.pdf($|[?#])/i.test(item.getURL());
    if (pdf && isWeb(item.getURL())) return void fetchPdf(item.getURL());
    send('problem', { text: 'That link is a file to download, not a page or a PDF.', url: item.getURL() });
  });
  view = new WebContentsView({ webPreferences: { session: ses, preload: path.join(__dirname, 'preload-page.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, disableDialogs: true, backgroundThrottling: false } });
  view.setVisible(false);
  win.contentView.addChildView(view);
  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url }) => { if (isWeb(url)) openUrl(url, false); return { action: 'deny' }; });
  wc.on('will-navigate', e => {
    if (isWeb(e.url) || (e.url.startsWith(PAPER + '://doc/view.html') && paperOf(wc.getURL()))) return;
    e.preventDefault();
    if (/^file:\/\/\/(?!\/)/i.test(e.url) && FILE.test(e.url)) openFile(e.url);      // a file dropped on the page; never one on another computer
  });
  const where = () => ({ url: addressOf(wc.getURL()) ?? paperOf(wc.getURL())?.url ?? wc.getURL(), paper: !!paperOf(wc.getURL()), title: wc.getTitle(), back: wc.navigationHistory.canGoBack(), forward: wc.navigationHistory.canGoForward() });
  wc.on('did-start-navigation', d => { if (!d.isMainFrame || d.isSameDocument) return; if (isWeb(d.url) || d.url.startsWith('data:') || d.url.startsWith(PAPER) || d.url.startsWith(COPY)) view.failed = false; send('loading', { url: addressOf(d.url) ?? paperOf(d.url)?.url ?? d.url }); });
  wc.on('did-navigate', (_e, url) => {
    send('navigated', where());
    // Google blocks its sign-in inside every app with a built-in browser. Say so before he types anything.
    let u; try { u = new URL(url); } catch { return; }
    if (u.hostname !== GOOGLE) { if (isWeb(url)) view.lastPage = url; return; }
    view.autoRead = false;
    const next = u.searchParams.get('continue') || '';
    send('google', { url: isWeb(next) ? next : view.lastPage || 'https://www.google.com' });
  });
  wc.on('did-navigate-in-page', (_e, _u, main) => { if (main) send('moved', where()); });
  wc.on('page-title-updated', () => send('title', where()));
  wc.on('dom-ready', () => {
    if (view.failed || (view.stopped && wc.getURL() === view.stopped)) return;
    view.stopped = null;
    wc.insertCSS(PAGE_CSS).catch(() => { });
    send('ready', { ...where(), auto: view.autoRead });
    view.autoRead = false;
  });
  wc.on('did-stop-loading', () => send('loaded', where()));
  wc.on('did-fail-load', (_e, code, desc, url, main) => {
    if (!main || code === -3 || code === -20) return;      // -20: we stopped it ourselves, to open a PDF
    view.failed = true;
    const why = code === -106 ? 'You are offline.' : code === -105 ? 'No website has that address. Check the spelling.' : code <= -200 && code > -300 ? 'Its security certificate is not valid, so it was not opened.' : `The site did not answer (${desc}).`;
    send('problem', { text: `Could not open that page. ${why}`, url, failed: true });
  });
  wc.on('render-process-gone', () => send('problem', { text: 'The page crashed. Press reload to try again.', url: wc.getURL(), failed: true }));
  wc.on('context-menu', async (_e, p) => {
    const sees = (await inPage(`__reader.pictureAt(${p.x}, ${p.y})`).catch(() => -1)) + 1;
    Menu.buildFromTemplate([
      { label: 'Read from here', click: () => send('read-from', { x: p.x, y: p.y }) },
      ...(p.selectionText.trim() ? [{ label: 'Read the selected text', click: () => send('read-text', p.selectionText) }, { label: 'Ask Claude about this', click: () => { win.webContents.focus(); send('ask-about', p.selectionText); } }, { role: 'copy' }] : []),
      ...(sees ? [{ label: 'Explain this picture', click: () => send('explain', sees - 1) }] : []),
      ...(p.isEditable ? [{ role: 'paste' }] : []),
      ...(isWeb(p.linkURL) ? [{ type: 'separator' }, { label: 'Open this link and read it', click: () => openUrl(p.linkURL) }, { label: 'Copy link', click: () => clipboard.writeText(p.linkURL) }] : []),
      { type: 'separator' },
      { label: 'Open this page in your browser', enabled: isWeb(paperOf(p.pageURL)?.url ?? p.pageURL), click: () => shell.openExternal(paperOf(p.pageURL)?.url ?? p.pageURL) },
    ]).popup({ window: win });
  });
  wc.on('before-input-event', keys);
}

// Shortcuts work whether the page or the reader's own buttons have the focus.
function keys(e, k) {
  if (k.type !== 'keyDown') return;
  const mod = k.control || k.meta;
  const cmd = mod && !k.alt ? { ' ': 'toggle', arrowright: 'next', arrowleft: 'prev', l: 'address', k: 'points', j: 'ask' }[k.key.toLowerCase()] : null;
  if (cmd) { e.preventDefault(); if (cmd === 'address' || cmd === 'ask') win.webContents.focus(); send('command', cmd); }
  else if (k.key === 'F5' || (mod && k.key.toLowerCase() === 'r' && !k.alt)) { e.preventDefault(); view.webContents.reload(); }
  else if (k.alt && !mod && k.key === 'ArrowLeft') { e.preventDefault(); view.webContents.navigationHistory.goBack(); }
  else if (k.alt && !mod && k.key === 'ArrowRight') { e.preventDefault(); view.webContents.navigationHistory.goForward(); }
}

function createWindow() {
  const b = store.window || { width: 1240, height: 860 };
  win = new BrowserWindow({
    ...b, minWidth: 760, minHeight: 520, backgroundColor: '#08262f', title: 'Page Reader', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, process.platform === 'win32' ? 'app.ico' : 'app.png'),
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.setMenu(null);
  win.webContents.on('before-input-event', keys);
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  createView();
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('close', () => { store.window = win.getNormalBounds(); writeStore(); });
  win.on('closed', () => { win = null; app.quit(); });
}

// ---------- requests from the window (and only from the window) ----------
const fromUi = e => win && e.sender === win.webContents;
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!fromUi(e)) throw new Error('not allowed'); return fn(...a); });
handle('start', () => { voiceCall({ type: 'init' }); return { ...store, hotkey: hotkeyOk ? 'Ctrl+Alt+R' : null, screenKey: screenOk ? 'Ctrl+Alt+S' : null }; });
handle('open', openAnything);
handle('open-text', openText);
handle('open-file', f => openFile(String(f)));
handle('clipboard', openCopied);
handle('nav', what => {
  const wc = view.webContents, h = wc.navigationHistory;
  if (what === 'back') h.goBack(); else if (what === 'forward') h.goForward(); else if (what === 'reload') wc.reload();
  else if (what === 'home') { view.setVisible(false); wc.stop(); }
});
handle('scan', async opts => { try {
  let r = await inPage(`__reader.scan(${JSON.stringify(opts)})`);
  if (r?.scan) { if (!await recognise(r.pages)) return { items: [] }; r = await inPage(`__reader.scan(${JSON.stringify(opts)})`); r.cut = paperOf(view.webContents.getURL())?.cut; }
  return r;
} catch (e) { return { items: [], error: String(e.message || e) }; } });
handle('show', async (what, a, b) => {
  const code = { show: `__reader.show(${+a}, ${!!b})`, clear: '__reader.clear()', at: `__reader.indexAt(${+a}, ${+b})`, follow: '__reader.follow()', selection: '__reader.selection()' }[what];
  try { return code && await inPage(code); } catch { return null; }
});
// ---------- key points ----------
const DIGESTS = path.join(app.getPath('userData'), 'key-points.json'), LOG = path.join(__dirname, 'logs', 'key-points.log');
let digests = null, job = null;
handle('points', async ({ id, url, title, items, mode, video, lang }) => {
  job?.abort();
  const mine = job = new AbortController();
  if (!digests) { try { digests = JSON.parse(fs.readFileSync(DIGESTS, 'utf8')); } catch { digests = {}; } }
  const key = crypto.createHash('sha1').update(points.VERSION + (videoId(url) || url) + '\n' + items.map(x => x.text).join('\n')).digest('hex');
  if (digests[key] && mode !== 'again') return { ...digests[key].result, key };
  if (mode === 'saved') return { none: true };
  if (points.resting()) return { error: 'A game or a recording has the graphics card right now, so the AI is resting. Try again when it is done.' };
  const secret = url.startsWith('screen:');      // what was on your screen is never saved
  const lines = [`${new Date().toLocaleString()}  ${title}  ${url}`];
  try {
    const result = await points.digest({ title, items, video, lang }, points.setup(app.getPath('appData')), {
      signal: mine.signal, log: x => lines.push(JSON.stringify(x)),
      onPart: (list, done, total) => send('points', { id, points: list, done, total }),
    });
    lines.push(`kept ${result.points.length}, thrown out ${result.dropped}`);
    if (result.points.length && !secret) {
      digests[key] = { at: Date.now(), result };
      for (const old of Object.keys(digests).sort((a, b) => digests[b].at - digests[a].at).slice(60)) delete digests[old];
      fs.mkdirSync(path.dirname(DIGESTS), { recursive: true });
      fs.writeFileSync(DIGESTS + '.tmp', JSON.stringify(digests)); fs.renameSync(DIGESTS + '.tmp', DIGESTS);
    }
    return { ...result, key };
  } catch (e) {
    if (e.code === 'stopped') return { stopped: true };
    lines.push('failed: ' + e.message);
    return { error: e.code ? e.message : 'The key points did not work: ' + e.message };
  } finally {
    if (job === mine) job = null;
    if (!secret) try { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.writeFileSync(LOG, lines.join('\n') + '\n'); } catch { }
  }
});
handle('pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open a PDF', properties: ['openFile'], filters: [{ name: 'PDFs, pictures and text', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'txt', 'md'] }] });
  if (r.filePaths[0]) openFile(r.filePaths[0]);
});
// ---------- pictures ----------
handle('pictures', async () => { try { return await inPage('__reader.pictures()'); } catch { return []; } });
handle('picture-show', async n => { try { await inPage(`__reader.pictureShow(${+n})`); } catch { } });
handle('picture-get', async n => {
  const p = await inPage(`__reader.pictureData(${+n})`); if (!p) return null;
  if (p.data) return p.data;
  if (p.src) try {
    const r = await session.fromPartition('persist:pages').fetch(p.src, { credentials: 'include' });
    if (r.ok) return `data:${r.headers.get('content-type') || 'image/png'};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
  } catch { }
  const rect = await inPage(`__reader.pictureShow(${+n}, true)`); await new Promise(r => setTimeout(r, 350));
  return (await view.webContents.capturePage(rect)).toDataURL();
});
const SEEN = path.join(app.getPath('userData'), 'pictures.json'); let seenPics = null;
handle('picture-explain', async ({ image, title, cap, near, lang, url }) => {
  if (!seenPics) { try { seenPics = JSON.parse(fs.readFileSync(SEEN, 'utf8')); } catch { seenPics = {}; } }
  const key = crypto.createHash('sha1').update(lang + image).digest('hex');
  if (seenPics[key]) return seenPics[key];
  if (points.resting()) return { error: 'A game or a recording has the graphics card right now, so the AI is resting.' };
  try {
    const r = await sight.explain(points.setup(app.getPath('appData')), { image, title, cap, near, lang });
    if (!String(url).startsWith('screen:')) {      // what was on your screen is never saved
      seenPics[key] = r; for (const k of Object.keys(seenPics).slice(0, -300)) delete seenPics[k];
      fs.mkdirSync(path.dirname(SEEN), { recursive: true }); fs.writeFileSync(SEEN, JSON.stringify(seenPics));
    }
    return r;
  } catch (e) { return { error: e.message }; }
});
// ---------- talking to Claude ----------
let asking = null;
handle('ask-status', () => talk.status());
handle('ask-setup', what => talk.setUp(what === 'install' ? 'install' : 'sign-in'));
handle('ask-stop', () => { asking?.abort(); });
handle('ask', async q => {
  asking?.abort(); const mine = asking = new AbortController(); let last = 0, late = null;
  const say = text => { clearTimeout(late); const go = () => { last = Date.now(); send('ask', { id: q.id, text }); }; if (Date.now() - last > 70) go(); else late = setTimeout(go, 70); };
  try { return await talk.ask({ ...q, folder: path.join(app.getPath('userData'), 'ask'), secret: String(q.page.url).startsWith('screen:') }, { say, note: note => send('ask', { id: q.id, note }), signal: mine.signal }); }
  catch (e) { return { error: 'That did not work: ' + e.message }; }
  finally { clearTimeout(late); if (asking === mine) asking = null; }
});
// ---------- the table's last two columns: a simple explanation, and where it was looked up ----------
let simpler = null;
handle('simple-stop', () => { simpler?.abort(); });
handle('simple', async ({ id, key, by, ...q }) => {
  simpler?.abort(); const mine = simpler = new AbortController(), saved = digests?.[key]?.result.points; let got = 0;
  q.secret = String(q.url).startsWith('screen:');
  const on = { signal: mine.signal, note: note => send('simple', { id, note }), row: (n, simple) => { got++; if (saved?.[n]?.point === q.rows[n].point) saved[n].simple = simple; send('simple', { id, n, simple }); } };
  try {
    let r = { state: 'missing' }, why = '';
    if (by === 'claude') { r = await talk.simplify({ ...q, folder: path.join(app.getPath('userData'), 'ask') }, on); why = r.state === 'signed-out' ? 'Claude is not signed in' : r.state === 'missing' ? 'Claude Code is not set up' : r.error ? 'Claude could not do it' : ''; if (/limit/i.test(r.error || '')) why = 'your Claude limit is used up'; }
    if (!r.stopped && !r.rows && !mine.signal.aborted) {
      if (points.resting()) return { error: 'A game or a recording has the graphics card right now, so the AI is resting. Try again when it is done.' };
      const conf = points.setup(app.getPath('appData')); r = { ...await backup.simplify(q, { url: conf.url, model: await points.pickModel(conf) }, on), instead: why, limit: r.limit };
    }
    return r;
  } catch (e) { return mine.signal.aborted ? { stopped: true } : { error: e.message }; }
  finally {
    if (simpler === mine) simpler = null;
    if (got && saved && !q.secret) try { fs.writeFileSync(DIGESTS + '.tmp', JSON.stringify(digests)); fs.renameSync(DIGESTS + '.tmp', DIGESTS); } catch { }
  }
});
handle('chrome-setup', () => { clipboard.writeText('chrome://extensions'); shell.showItemInFolder(path.join(__dirname, 'chrome')); });
handle('open-out', url => { if (isWeb(String(url))) shell.openExternal(String(url)); });
handle('points-stop', () => { job?.abort(); });
handle('focus', async what => { try { return await inPage(what ? `__reader.focus(${JSON.stringify(what)})` : '__reader.unfocus()'); } catch { return null; } });
handle('copy', text => clipboard.writeText(String(text)));
handle('seek', async t => { try { return await inPage(`__video.seek(${Math.max(0, +t || 0)})`); } catch { return 'none'; } });
handle('tts', (text, v) => voiceCall({ type: 'speak', text: String(text), voice: { a: v.a, b: v.b || null, mix: +v.mix || 0, lang: String(v.lang || ''), speed: Math.min(2.6, Math.max(0.5, +v.speed || 1)) } }));
ipcMain.on('tts-drop', e => { if (fromUi(e) && voiceProc) voiceProc.postMessage({ type: 'drop', id: seq + 1 }); });
handle('save', part => {
  for (const k of ['settings', 'voices', 'recent']) if (part[k]) store[k] = part[k];
  saveTimer ||= setTimeout(writeStore, 1500);
});
ipcMain.on('bounds', (e, b) => {
  if (!fromUi(e)) return;
  view.setVisible(!!b);
  if (b) view.setBounds({ x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) });
});
ipcMain.on('playing', (e, on) => {
  if (!fromUi(e)) return;
  if (on && videoId(view.webContents.getURL())) inPage('__video.pause()').catch(() => { });     // one voice at a time
  if (on && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
  else if (!on && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
});
ipcMain.on('page-dblclick', (e, p) => { if (view && e.sender === view.webContents) send('read-from', { x: +p.x, y: +p.y, dbl: true }); });

function surface() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
// Alcom starts the reader with --read=<address>, or --read-clipboard for what was just copied.
function fromOutside(argv) {
  const url = (argv.find(a => a.startsWith('--read=')) || '').slice(7);
  if (url) { if (isWeb(url)) openUrl(url); return; }
  if (argv.includes('--read-clipboard')) openCopied(true);
}
app.on('second-instance', (_e, argv) => { surface(); fromOutside(argv); });
app.whenReady().then(() => {
  createWindow();
  win.webContents.once('did-finish-load', () => fromOutside(process.argv));
  receive.listen(showCopy, +process.env.READER_PORT || receive.PORT);
  screenOk = globalShortcut.register(SCREEN_KEY, readScreen);
  hotkeyOk = globalShortcut.register(HOTKEY, () => { surface(); openCopied(true); });
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (saveTimer) writeStore(); });
app.on('window-all-closed', () => app.quit());
