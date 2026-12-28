const { test } = require('node:test');
const assert = require('node:assert');
const { split, clean, math } = require('../page/speech.js');
const sents = t => split(t).map(([a, b]) => t.slice(a, b));

test('abbreviations do not end a sentence', () => {
  assert.deepEqual(sents('As Dr. Smith et al. (2020) show in Fig. 3, it works. The U.S. team agreed.'), ['As Dr. Smith et al. (2020) show in Fig. 3, it works.', 'The U.S. team agreed.']);
});
test('very long sentences are cut at natural places', () => {
  const t = 'This is a clause of moderate length, '.repeat(20) + 'and it ends.';
  const s = sents(t); assert.ok(s.every(x => x.length <= 280)); assert.equal(s.join(' '), t);
});
test('citations and links', () => {
  assert.equal(clean('It is known.[12][3, 4] See https://www.example.com/a/b?c=1 now.'), 'It is known. See link to example.com now.');
  assert.equal(clean('It is known.[12]', { citations: true }), 'It is known. 12.'.replace('. 12.', '.[12]'));
});
test('symbols are spoken', () => {
  assert.equal(clean('Latency fell ~20 ms → 5 ms, e.g. on Fig. 2 vs. the old one'), 'Latency fell about 20 ms to 5 ms, for example, on Figure 2 versus the old one');
  assert.equal(clean('It costs ₹1,200 & is 3x faster ✅'), 'It costs 1,200 rupees and is 3 times faster');
  assert.equal(clean('•  — '), '');
});
test('formulas', () => {
  assert.equal(math('{\\displaystyle E=mc^{2}}'), 'E equals mc squared');
  assert.equal(math('\\frac{a}{b} \\leq \\alpha_i'), 'a over b at most alpha i');
  assert.equal(math('\\begin{pmatrix}1\\\\2\\end{pmatrix}'), 'an equation');
});
test('formulas from papers', () => {
  assert.equal(math('x = \\frac{−b ± \\sqrt{b^{2} − 4 a c}}{2 a}'), 'x equals minus b plus or minus square root of b squared minus 4 a c over 2 a');
  assert.equal(math('\\mathrm{Attention}(Q,K,V)=\\mathrm{softmax}(\\frac{QK^T}{\\sqrt{d_k}})V'), 'Attention (Q,K,V) equals softmax (QK transpose over square root of d k)V');
  assert.equal(math('\\mathcal{L} = -\\sum_{i=1}^{n} y_i'), 'L equals minus the sum from i equals 1 to n of y i');
});
