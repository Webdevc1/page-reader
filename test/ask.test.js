const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { ask, simplify, find, pageText } = require('../ask.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-')), items = [{ kind: 'heading', text: 'Caches', page: 1 }, { kind: 'text', text: 'A cache keeps old work.', page: 1 }, { kind: 'text', text: 'It costs memory.', page: 2 }];
const page = { title: 'T', url: 'https://x.y', kind: 'PDF', items, points: [{ point: 'Caches are free.', context: 'No cost.', sources: [{ i: 2 }] }] };
// a stand-in program that writes down how it was called
const stand = (name, out) => { const f = path.join(dir, name); fs.writeFileSync(f, `#!${process.execPath}\nlet i='';process.stdin.on('data',d=>i+=d).on('end',()=>{require('fs').writeFileSync(${JSON.stringify(f + '.call')},JSON.stringify({args:process.argv.slice(2),input:i,key:process.env.ANTHROPIC_API_KEY||''}));for(const l of ${JSON.stringify(out)})console.log(JSON.stringify(l))})`, { mode: 0o755 }); return f; };
const call = f => JSON.parse(fs.readFileSync(f + '.call', 'utf8')), S = '7ea94553-5eb2-47e2-bbbf-2afee0113533';
const words = [{ type: 'stream_event', session_id: S, event: { type: 'message_start' } }, ...['It ', 'costs memory [2].'].map(text => ({ type: 'stream_event', session_id: S, event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })), { type: 'result', is_error: false, result: 'It costs memory [2].', session_id: S }];
const skip = process.platform === 'win32' && 'the stand-in is a Unix script';

test('the page goes along with numbers, pages and the table', () => { const t = pageText(page); assert.match(t, /\(page 1\)\n\[0\] # Caches\n\[1\] A cache/); assert.match(t, /\(page 2\)\n\[2\] It costs/); assert.match(t, /1\. Caches are free\.[\s\S]*Sentences: \[2\]/); });
test('answers stream in, and only web search is allowed', { skip }, async () => {
  const f = process.env.READER_CLAUDE = stand('ok', words); process.env.ANTHROPIC_API_KEY = 'x'; const seen = [];
  const r = await ask({ question: 'What does it cost?', page, at: 1, model: 'opus; rm -rf', folder: dir }, { say: t => seen.push(t) }), c = call(f);
  assert.deepEqual(seen, ['It ', 'It costs memory [2].']); assert.equal(r.text, 'It costs memory [2].'); assert.equal(r.session, S);
  assert.equal(c.args[c.args.indexOf('--tools') + 1], 'WebSearch'); assert.equal(c.args[c.args.indexOf('--model') + 1], 'sonnet'); assert.equal(c.key, ''); assert.match(c.input, /He is at sentence \[1\][\s\S]*What does it cost\?$/);
  await ask({ question: 'Why?', page, at: 1, session: S, folder: dir }); const d = call(f); assert.equal(d.args[d.args.indexOf('--resume') + 1], S); assert.ok(!d.input.includes('A cache keeps')); delete process.env.ANTHROPIC_API_KEY;
});
test('text from your screen gets no tools and leaves no chat on the disk', { skip }, async () => {
  const f = process.env.READER_CLAUDE = stand('screen', words); await ask({ question: 'And now?', page: { ...page, kind: 'screen', url: 'screen:1' }, at: -1, session: S, history: [{ me: true, text: 'First one' }], secret: true, folder: dir }); const c = call(f);
  assert.equal(c.args[c.args.indexOf('--tools') + 1], ''); assert.ok(c.args.includes('--no-session-persistence') && !c.args.includes('--resume')); assert.match(c.input, /He: First one/); assert.ok(!c.input.includes('screen:1'));
});
test('signed out, out of limit and not installed are told apart', { skip }, async () => {
  const go = (n, result) => { process.env.READER_CLAUDE = stand(n, [{ type: 'result', is_error: true, result, session_id: S }]); return ask({ question: 'x', page, at: 0, folder: dir }); };
  assert.equal((await go('a', 'Not logged in · Please run /login')).state, 'signed-out'); assert.match((await go('b', "You've hit your session limit · resets 5pm")).error, /used up your Claude limit/);
  process.env.READER_CLAUDE = '/nowhere'; assert.equal(find(), null); assert.equal((await ask({ question: 'x', page, folder: dir })).state, 'missing'); delete process.env.READER_CLAUDE;
});

const line = (row, urls, more = {}) => JSON.stringify({ row, simple: `Row ${row} is like sharing toys. So it works.`, sources: urls.map(url => ({ url, gave: 'How it works.' })), wrong: '', ...more }) + '\n';
const talkOf = (...texts) => [{ type: 'user', tool_use_result: { results: [{ content: [{ title: 'Real page', url: 'https://real.org/a/' }] }, 'a summary'] } }, ...texts.map(text => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })), { type: 'result', is_error: false, result: 'x' }];
const table = { title: 'T', kind: 'PDF', rows: [1, 2].map(n => ({ point: `P${n}`, why: 'W', quotes: ['Q'], near: '' })), folder: dir };
test('simple explanations arrive row by row, and an invented link is dropped', { skip }, async () => {
  const both = line(1, ['https://real.org/a#part', 'https://invented.com/x']) + line(2, [], { wrong: 'It is the other way round.' }), f = process.env.READER_CLAUDE = stand('s1', talkOf(both.slice(0, 40), both.slice(40).trimEnd())), got = [];
  const r = await simplify(table, { row: (n, x) => got.push([n, x]) }); assert.equal(r.rows, 2); assert.deepEqual(got.map(g => g[0]), [0, 1]);
  assert.deepEqual(got[0][1].sources, [{ title: 'Real page', url: 'https://real.org/a/', gave: 'How it works.' }]); assert.deepEqual(got[1][1].sources, []); assert.match(got[1][1].wrong, /other way/);
  assert.equal(call(f).args[call(f).args.indexOf('--tools') + 1], 'WebSearch');
  const g = process.env.READER_CLAUDE = stand('s2', talkOf(line(1, []))); await simplify({ ...table, secret: true }); assert.equal(call(g).args[call(g).args.indexOf('--tools') + 1], ''); delete process.env.READER_CLAUDE;
});
test('the free way uses Wikipedia, and leaves out an article about something else', async () => {
  const http = require('http'), asked = []; const srv = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d).on('end', () => {
    if (q.url.startsWith('/w/')) { const s = /Merkle/.test(q.url) ? ['Merkle tree', 'A Merkle tree is a tree of hashes that lets blocks drop old transactions.'] : ['Potato', 'The potato is a vegetable.']; return r.end(JSON.stringify({ query: { pages: { 1: { index: 1, title: s[0], fullurl: 'https://en.wikipedia.org/wiki/' + s[0], extract: s[1] } } } })); }
    const j = JSON.parse(b); asked.push(j); r.end(JSON.stringify({ message: { content: JSON.stringify(j.format.properties.topics ? { topics: ['Merkle tree', 'Potato'] } : { simple: 'Notes get a short code. Old notes can go. So the book gets 95 times smaller.' }) } })); }); });
  await new Promise(r => srv.listen(0, r)); const at = process.env.READER_WIKI = `http://127.0.0.1:${srv.address().port}`, got = [];
  try {
    await require('../simple.js').simplify({ title: 'B', kind: 'PDF', rows: [{ point: 'Old transactions are dropped using a tree of hashes.', why: 'W', quotes: ['Hashed in a Merkle tree.'], near: '' }, { point: 'Nodes vote with computing power.', why: 'W', quotes: ['One vote per processor.'], near: '' }] }, { url: at, model: 'llama3.1:8b' }, { row: (n, x) => got.push(x) });
    assert.equal(got[0].sources[0].title, 'Merkle tree (Wikipedia)'); assert.deepEqual(got[0].odd, ['95']); assert.deepEqual(got[1].sources, []); assert.equal(asked.length, 3);
  } finally { srv.close(); delete process.env.READER_WIKI; }
});
