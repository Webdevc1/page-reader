const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { digest, parts, check, numbers, resting, central, echoes, twin, condition, spread } = require('../digest.js');

const S = ['Why models are too large', 'Large language models store billions of weights as numbers.', 'In FP32 every weight takes 4 bytes of memory.', 'A model with 70 billion weights therefore needs about 280 GB just to load.',
  'Quantization stores each weight with fewer bits.', 'Going from FP32 to INT8 makes the model four times smaller.', 'The price is a small loss of precision, because many values are rounded to the same number.', 'Subscribe to the newsletter for more posts like this one.'];
const items = S.map((text, i) => ({ kind: i ? 'text' : 'heading', text }));
let server, url, answers = [], asked = [];
before(async () => {
  server = http.createServer((q, r) => {
    let b = ''; q.on('data', d => b += d).on('end', () => {
      if (q.url === '/api/tags') return r.end(JSON.stringify({ models: [{ name: 'qwen2.5-coder:7b' }, { name: 'llama3.1:8b' }] }));
      asked.push(JSON.parse(b)); const a = answers.shift();
      r.end(JSON.stringify({ message: { content: typeof a === 'string' ? a : JSON.stringify(a) } }));
    });
  });
  await new Promise(r => server.listen(0, r)); url = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const run = (a, its = items) => { answers = a; asked = []; return digest({ title: 'T', items: its }, { url, model: '' }); };
const good = { sources: [2, 3], took: 'The bytes per weight and the total size.', point: 'A 70 billion weight model needs about 280 GB in FP32.', context: 'Every weight takes 4 bytes, so memory grows with the number of weights.' };

test('quotes come from the page, word for word', async () => {
  const r = await run([{ points: [good] }]);
  assert.equal(r.model, 'llama3.1:8b');
  assert.deepEqual(r.points[0].sources, [{ i: 2, text: S[2] }, { i: 3, text: S[3] }]); assert.deepEqual(r.points[0].odd, []);
});
test('an invented point is thrown out', async () => {
  const r = await run([{ points: [good, { sources: [4], took: 'The history of the company.', point: 'Nvidia founded a research lab in Bengaluru during winter.', context: 'It wanted cheaper engineers.' }] }]);
  assert.equal(r.points.length, 1); assert.equal(r.dropped, 1);
});
test('a wrong sentence number is moved to the sentence that says it', async () => {
  const r = await run([{ points: [{ ...good, sources: [7] }] }]);
  assert.equal(r.points[0].sources[0].i, 3);
  assert.deepEqual((await run([{ points: [{ sources: [6], took: 'How much smaller INT8 is.', point: 'INT8 makes a model four times smaller than FP32.', context: 'It uses fewer bits.' }] }])).points[0].sources.map(s => s.i), [5]);
  assert.equal((await run([{ points: [{ ...good, sources: [999] }] }])).points[0].sources[0].i, 3);
});
test('numbers the page never mentions are flagged', async () => {
  const r = await run([{ points: [{ ...good, context: 'A card with 24 GB can never hold that, and 4 bytes per weight is a lot.' }] }]);
  assert.deepEqual(r.points[0].odd, ['24']);
  assert.deepEqual(numbers('1,200 and 1,20,000 and 3.50'), ['1200', '120000', '3.5']);
});
test('the same point twice counts once', async () => {
  assert.equal((await run([{ points: [good, { ...good, point: 'In FP32 a 70 billion weight model needs about 280 GB.' }] }])).points.length, 1);
});
test('an answer cut off halfway keeps its finished points', async () => {
  assert.equal((await run([JSON.stringify({ points: [good, good] }).slice(0, -60)])).points.length, 1);
  assert.equal((await run(['I cannot do that'])).points.length, 0);
});
test('long pages are read in parts, with every sentence in exactly one', async () => {
  const long = Array.from({ length: 300 }, (_, i) => ({ kind: i % 25 ? 'text' : 'heading', text: `Sentence number ${i} talks about topic${i} and explains why topic${i} matters for readers.` }));
  const p = parts(long); assert.ok(p.parts.length > 2 && !p.cut); assert.deepEqual(p.parts.flat().map(x => x.i), long.map((_, i) => i));
  const n = p.parts.length, about = i => ({ sources: [i], took: `What topic${i} is.`, point: `The page explains why topic${i} matters.`, context: 'Because readers need it.' });
  const r = await run([...p.parts.map(x => ({ points: [about(x[3].i)] })), ...Array(n).fill({ why: '' })], long);
  assert.equal(r.points.length, Math.min(n > 9 ? 12 : 8, n)); assert.equal(asked.length, n + Math.min(n > 9 ? 12 : 8, n)); assert.match(r.points[0].context, /no clear reason/);
});
test('no Ollama gives a clear message', async () => {
  await assert.rejects(digest({ title: 'T', items }, { url: 'http://127.0.0.1:9', model: '' }), /need Ollama/);
});
test('without the Keeper the AI never rests', () => assert.equal(resting('/nowhere/state.json'), false));

// What llama3.1:8b really answered about "A Visual Guide to Quantization" on 26 Dec.
const REAL = [
  ['LLMs are too large to run on consumer hardware.', 'LLMs have billions of parameters and need large amounts of VRAM to run efficiently.', 2],
  ["Quantization reduces the precision of a model's parameters.", 'Quantization aims to reduce the number of bits needed to represent the original parameters while preserving precision.', 31],
  ['Outliers in a vector can cause quantization errors.', 'When mapping a vector to a lower-bit representation, outliers can cause all small values to lose their differentiating factor, leading to quantization errors.', 84],
  ["Post-training quantization is a method for quantizing a model's parameters after training.", "Post-training quantization is a method for quantizing a model's parameters after training, which involves quantizing the weights using either symmetric or asymmetric quantization and requires inference to get the potential distribution of activations.", 116],
  ['Weights are related to each other.', 'This relationship allows for the redistribution of quantization error across related weights, improving the overall quantization process.', 153],
  ['Quantization Aware Training (QAT) is more accurate than post-training quantization (PTQ).', "QAT considers the quantization process during training, which allows the model to explore the loss landscape for 'wide' minima and minimize quantization errors.", 179],
  ['BitNet 1.58b uses ternary weights and absmean quantization to speed up computation and allow feature filtering.', 'This is done by setting weights to 0 to ignore them, instead of adding or subtracting them as in 1-bit representations. This allows for feature filtering and significantly speeds up computation.', 228],
  ['1.58-bit quantization requires ternary representations and absmean quantization for weights.', 'This is achieved by adding 0 to create ternary representations and using absmean quantization for weights.', 236],
].map(([point, context, i]) => ({ point, context, sources: [{ i }] }));
test('real answers: repeats are caught, real explanations are kept', () => {
  const caught = REAL.map((p, i) => echoes(p) && i).filter(i => i !== false);
  assert.deepEqual(caught, [3, 7]); for (const fine of [2, 5, 6]) assert.ok(!caught.includes(fine), `${fine} in ${caught}`);
});
test('real answers: the BitNet point said twice is one point', () => {
  assert.ok(twin(REAL[6], REAL[7])); for (let i = 0; i < 6; i++) for (let k = i + 1; k < 8; k++) assert.ok(!twin(REAL[i], REAL[k]), `${i} ${k}`);
});
test('an explanation that repeats the point is asked for again', async () => {
  const echo = { ...good, context: 'A 70 billion weight model in FP32 needs about 280 GB.' };
  const r = await run([{ points: [echo] }, { why: 'Every weight takes 4 bytes of memory, so billions of weights add up. Fewer bits would shrink it, with a small loss of precision.' }]);
  assert.match(r.points[0].context, /^Every weight takes 4 bytes/); assert.equal(asked.length, 2);
  assert.match((await run([{ points: [echo] }, { why: 'Nvidia raised prices because gamers in Pune kept buying more expensive chairs.' }])).points[0].context, /no clear reason/);
});

test('real mistake: a point that dropped the condition gets the right sentence and a warning', async () => {
  const page = ['BitNet', 'BitNet represents the weights of a model with a single 1-bit, using either -1 or 1 for a given weight.', 'It does so by injecting the quantization process directly into the Transformer architecture.', 'Linear layers are replaced with something called BitLinear.', 'Activations are represented using INT8.',
    'The authors noticed something else about size.', 'The larger the model becomes, the smaller the performance gap between a 1-bit and FP16-trained model becomes.', 'However, this is only for larger models with more than 30B parameters.'].map((text, i) => ({ kind: i ? 'text' : 'heading', text }));
  const r = await run([{ points: [{ sources: [1, 2, 3], point: 'BitNet reduces the performance gap between a 1-bit and FP16-trained model.', context: 'It injects the quantization process directly into the Transformer architecture, replacing linear layers with BitLinear layers.', took: 'BitNet represents the weights of a model with 1-bit.' }] }], page);
  assert.equal(r.points[0].sources[0].i, 6); assert.match(r.points[0].unless, /larger models/);
});
test('a condition that was kept gives no warning', () => {
  assert.equal(condition('QAT tends to be more accurate than PTQ.', 'QAT tends to be more accurate than PTQ since quantization was considered.'), '');
  assert.equal(condition('It works only for big models.', 'This is only for larger models.'), '');
});
test('three points from one section do not crowd out the others', () => {
  const its = [['heading', 'BitNet'], ['text', 'a'], ['text', 'b'], ['text', 'c'], ['heading', 'GPTQ'], ['text', 'd']].map(([kind, text]) => ({ kind, text }));
  const p = [['BitNet weights take the values -1, 0 and 1.', 1], ['BitNet weights of 0 are skipped, which saves time.', 2], ['BitNet weights are rounded with the absolute mean.', 3], ['GPTQ spreads the error over the rest of the row.', 5]].map(([point, i]) => ({ point, sources: [{ i }] }));
  assert.deepEqual(spread(p, [9, 8, 7, 5], its).map(x => x.sources[0].i).slice(0, 2), [1, 5]);
});

test('the point the article is about comes first, wherever the AI put it', () => {
  const its = [['heading', 'Why big models need quantization'], ['text', 'Language models are too large for consumer hardware.'], ['text', 'This guide shows how to shrink them.'], ['text', 'We start with the problem.'], ['text', 'Then come the methods.'], ['text', 'Each has a price.'], ['text', 'Let us begin.'],
    ['heading', 'Rounding'], ['text', 'Rounding with the absolute mean compresses weights.'], ['text', 'It needs one division.'], ['heading', 'Hardware'], ['text', 'Consumer hardware has little memory for large models.'], ['heading', 'Conclusion'], ['text', 'Large models fit consumer hardware after all.']].map(([kind, text]) => ({ kind, text }));
  const [round, big] = central([{ point: 'Rounding with the absolute mean compresses weights.', sources: [{ i: 8 }] }, { point: 'Language models are too large for consumer hardware.', sources: [{ i: 1 }] }], its, 'Why big models need quantization');
  assert.ok(big > round);
});
test('a comparison the point already makes is no missing condition', () => {
  assert.equal(condition('Going to lower bit-widths costs precision.', 'The lower the number of bits, the more quantization error we have.'), '');
});
