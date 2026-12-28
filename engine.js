// The voices: Kokoro-82M (Apache-2.0) running on the CPU, the same engine Alcom uses.
// If the Alcom desktop mate sits next to this folder, its model and libraries are shared,
// so nothing has to be downloaded twice. Text clean-up follows kokoro-js (Apache-2.0).
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createRequire } = require('module');
const { pathToFileURL } = require('url');

const HERE = __dirname;
const MATE = path.join(HERE, '..', 'alcom-mate');
const MODEL_FILE = 'kokoro-v1.0.int8.onnx';
const MODEL_URL = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/' + MODEL_FILE;
const SAMPLE_RATE = 24000;

function lib(name) {
  for (const base of [HERE, MATE]) {
    try { return createRequire(path.join(base, 'package.json'))(name); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
  }
  throw new Error(`${name} is missing. Close the reader, run "npm install" in its folder and open it again.`);
}
function findModel() {
  return [path.join(MATE, 'models', 'voice', MODEL_FILE), path.join(HERE, 'models', MODEL_FILE)].find(p => fs.existsSync(p));
}

let ort = null, phonemize = null, session = null, vocab = null, loading = null;
const styles = new Map();

async function download(onProgress) {
  const dir = path.join(HERE, 'models'), dest = path.join(dir, MODEL_FILE), tmp = dest + '.part';
  fs.mkdirSync(dir, { recursive: true });
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`Could not download the voice model (HTTP ${res.status}).`);
  const total = +res.headers.get('content-length') || 92361271;
  const out = fs.createWriteStream(tmp);
  let got = 0;
  for await (const chunk of res.body) { out.write(chunk); got += chunk.length; onProgress?.(got / total); }
  await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
  fs.renameSync(tmp, dest);
  return dest;
}

async function init(onProgress) {
  if (session) return;
  loading ||= (async () => {
    ort = lib('onnxruntime-node');
    ({ phonemize } = lib('phonemizer'));
    vocab = JSON.parse(fs.readFileSync(path.join(HERE, 'voices', 'vocab.json'), 'utf8'));
    const model = findModel() || await download(onProgress);
    // leave some cores free for whatever else is running
    const threads = Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2)));
    session = await ort.InferenceSession.create(model, { executionProviders: ['cpu'], graphOptimizationLevel: 'all', intraOpNumThreads: threads });
  })();
  try { await loading; } finally { loading = null; }
}

function voiceStyle(name) {
  if (!/^[abefhip][fm]_[a-z]+$/.test(name)) throw new Error(`Unknown voice: ${name}`);
  if (!styles.has(name)) {
    const b = fs.readFileSync(path.join(HERE, 'voices', name + '.bin'));
    styles.set(name, new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
  }
  return styles.get(name);
}

// A voice is 256 numbers, so two voices can be mixed like paint.
function mixStyle(a, b, mix, off) {
  const A = voiceStyle(a).subarray(off, off + 256);
  if (!b || b === a || !mix) return Float32Array.from(A);
  const B = voiceStyle(b).subarray(off, off + 256);
  return Float32Array.from(A, (x, i) => x * (1 - mix) + B[i] * mix);
}

// ---------- text -> phonemes ----------
function splitNum(e) {
  if (e.includes('.')) return e;
  if (e.includes(':')) { const [a, t] = e.split(':').map(Number); return t === 0 ? `${a} o'clock` : t < 10 ? `${a} oh ${t}` : `${a} ${t}`; }
  const a = parseInt(e.slice(0, 4), 10);
  if (a < 1100 || a % 1000 < 10) return e;
  const t = e.slice(0, 2), r = parseInt(e.slice(2, 4), 10), n = e.endsWith('s') ? 's' : '';
  if (a % 1000 >= 100 && a % 1000 <= 999) { if (r === 0) return `${t} hundred${n}`; if (r < 10) return `${t} oh ${r}${n}`; }
  return `${t} ${r}${n}`;
}
function money(e) {
  const a = e[0] === '$' ? 'dollar' : 'pound';
  if (isNaN(Number(e.slice(1)))) return `${e.slice(1)} ${a}s`;
  if (!e.includes('.')) return `${e.slice(1)} ${a}${e.slice(1) === '1' ? '' : 's'}`;
  const [t, r] = e.slice(1).split('.'), n = parseInt(r.padEnd(2, '0'), 10);
  return `${t} ${a}${t === '1' ? '' : 's'} and ${n} ${e[0] === '$' ? (n === 1 ? 'cent' : 'cents') : (n === 1 ? 'penny' : 'pence')}`;
}
const point = e => { const [a, t] = e.split('.'); return `${a} point ${t.split('').join(' ')}`; };
const PUNCT = ';:,.!?¡¿—…"«»“”(){}[]';
const PUNCT_RE = new RegExp(`(\\s*[${PUNCT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}]+\\s*)+`, 'g');

function normalize(e) {
  return e.replace(/[‘’]/g, "'").replace(/«/g, '“').replace(/»/g, '”').replace(/[“”]/g, '"')
    .replace(/\(/g, '«').replace(/\)/g, '»').replace(/[^\S \n]/g, ' ').replace(/  +/g, ' ')
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister').replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs').replace(/\betc\.(?! [A-Z])/gi, 'etc')
    .replace(/(?<=\d),(?=\d{3})/g, '')
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, splitNum)
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, money)
    .replace(/\d*\.\d+/g, point).replace(/(?<=\d)[-–](?=\d)/g, ' to ').replace(/(?<=\d)S/g, ' S')
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S").replace(/(?<=X')S\b/g, 's')
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, m => m.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-').trim();
}

async function toPhonemes(text, british) {
  text = normalize(text);
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(PUNCT_RE)) {
    if (last < m.index) parts.push({ p: false, t: text.slice(last, m.index) });
    if (m[0].length) parts.push({ p: true, t: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ p: false, t: text.slice(last) });
  const lang = british ? 'en' : 'en-us';
  const out = (await Promise.all(parts.map(async ({ p, t }) => (p ? t : (await phonemize(t, lang)).join(' '))))).join('');
  let ph = out.replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ').replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z');
  ph = ph.replace(/«/g, '(').replace(/»/g, ')');   // the model knows round brackets, and pauses at them
  if (!british) ph = ph.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di');
  return ph.trim();
}

// Hindi, Spanish, French, Italian and Portuguese: the English library doesn't know them, so the full eSpeak NG
// (24 MB, loaded the first time it's needed) says how the words sound. It marks every sound with "_", so
// pairs that the model knows as one sound can be joined exactly.
const ESPEAK = { hi: 'hi', es: 'es', fr: 'fr', it: 'it', pt: 'pt-br' };
const PAIRS = { 'tʃ': 'ʧ', 'dʒ': 'ʤ', ts: 'ʦ', dz: 'ʣ', 'aɪ': 'I', 'aʊ': 'W', 'eɪ': 'A', 'oʊ': 'O', 'ɔɪ': 'Y', 'əʊ': 'Q' };
let espeak = null;
async function loadEspeak() {
  const { default: make } = await import(pathToFileURL(path.join(HERE, 'espeak', 'espeak-ng.mjs')).href);
  const mod = await make({ locateFile: f => path.join(HERE, 'espeak', f) }), worker = new mod.eSpeakNGWorker();
  return (text, lang) => {
    worker.set_voice(ESPEAK[lang]);
    let a = mod.getPointer(worker.text_to_phonemes(text, 1)), b = a; while (mod.HEAPU8[b]) b++;
    return Buffer.from(mod.HEAPU8.slice(a, b)).toString('utf8');
  };
}
async function foreignPhonemes(text, lang) {
  espeak ||= loadEspeak();
  const say = await espeak, out = [];
  text = text.replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/।|॥/g, '.').replace(/\s+/g, ' ');
  for (const piece of text.split(/(\s*[;:,.!?¡¿—…"()]+(?=\s|$)\s*|\s*[¡¿"(]+)/)) {
    if (!piece) continue;
    if (!/[\p{L}\p{N}]/u.test(piece)) { out.push(piece); continue; }
    const s = say(piece, lang).replace(/\([a-z-]+\)/g, '').replace(/\|/g, ' ').replace(/-/g, '');
    out.push(s.split(' ').map(w => w.split('_').map(p => { const m = p.match(/^([ˈˌ]?)(.+?)(ː?)$/); return m && PAIRS[m[2]] ? m[1] + PAIRS[m[2]] + m[3] : p; }).join('')).filter(Boolean).join(' '));
  }
  return out.join('').replace(/\s+/g, ' ').trim();
}

// Cut the silence Kokoro leaves at both ends; the player adds its own pauses.
function trim(audio) {
  const near = 0.008, pad = Math.round(SAMPLE_RATE * 0.05);
  let a = 0, b = audio.length - 1;
  while (a < b && Math.abs(audio[a]) < near) a++;
  while (b > a && Math.abs(audio[b]) < near) b--;
  return audio.slice(Math.max(0, a - pad), Math.min(audio.length, b + pad * 2));
}

async function run(ids, { a, b, mix, speed }) {
  const { audio } = await session.run({
    tokens: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0].map(BigInt)), [1, ids.length + 2]),
    style: new ort.Tensor('float32', mixStyle(a, b, mix, 256 * Math.min(ids.length, 509)), [1, 256]),
    speed: new ort.Tensor('float32', Float32Array.from([speed]), [1]),
  });
  return trim(audio.data);
}

// voice: { a, b, mix 0..1, speed }. Returns 24 kHz mono audio.
async function speak(text, voice) {
  await init();
  const lead = voice.b && voice.mix > 0.5 ? voice.b : voice.a;   // the stronger half sets the accent
  let ids = [...await (ESPEAK[voice.lang] ? foreignPhonemes(text, voice.lang) : toPhonemes(text, lead.startsWith('b')))].map(c => vocab[c]).filter(v => v !== undefined);
  if (!ids.length) return new Float32Array(0);
  const space = vocab[' '], pieces = [];
  while (ids.length > 500) {                // the model takes 510 sounds at most
    let cut = ids.lastIndexOf(space, 500);
    if (cut < 100) cut = 500;
    pieces.push(ids.slice(0, cut)); ids = ids.slice(cut);
  }
  pieces.push(ids);
  const out = [];
  for (const p of pieces) out.push(await run(p, voice));
  if (out.length === 1) return out[0];
  const all = new Float32Array(out.reduce((n, x) => n + x.length, 0));
  let at = 0; for (const x of out) { all.set(x, at); at += x.length; }
  return all;
}

module.exports = { init, speak, normalize, toPhonemes, foreignPhonemes, findModel, SAMPLE_RATE };
