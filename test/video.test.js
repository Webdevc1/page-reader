const { test } = require('node:test');
const assert = require('node:assert');
const { sentences, secs, isVideo } = require('../page/video.js');
const { split } = require('../page/speech.js');
const L = (t, text) => ({ t, el: { textContent: text } }), C = title => ({ chapter: title, el: { textContent: title } });

test('times', () => { assert.equal(secs('0:07'), 7); assert.equal(secs(' 12:34 '), 754); assert.equal(secs('1:56:13'), 6973); assert.equal(secs('Chapter'), null); });
test('only watch pages count as videos', () => {
  assert.ok(isVideo('https://www.youtube.com/watch?v=kCc8FmEb1nY&t=5')); assert.ok(!isVideo('https://www.youtube.com/results?search_query=x')); assert.ok(!isVideo('https://example.com/watch?v=kCc8FmEb1nY'));
});
test('captions with full stops become whole sentences, with the time each one starts', () => {
  const { items, spans, dotted } = sentences([C('The problem'), L(0, 'Every new token looks at all the old ones. That'), L(10, 'gets slow. So the model stores the keys'), L(20, 'and values. This is the KV cache.'), C('The price'), L(30, 'It costs memory.')], split);
  assert.ok(dotted);
  assert.deepEqual(items.map(x => [x.kind, x.text]), [['heading', 'The problem'], ['text', 'Every new token looks at all the old ones.'], ['text', 'That gets slow.'], ['text', 'So the model stores the keys and values.'], ['text', 'This is the KV cache.'], ['heading', 'The price'], ['text', 'It costs memory.']]);
  assert.equal(items[1].t, 0); assert.ok(items[2].t >= 7 && items[2].t < 10); assert.ok(items[3].t >= 11 && items[3].t < 14); assert.equal(items[5].t, 30); assert.equal(items[6].t, 30);
  assert.equal(spans.length, items.length); assert.equal(spans[3].from.textContent.slice(spans[3].a, spans[3].a + 6), 'So the');
});
test('captions without full stops are cut about every 12 seconds, and nothing is lost', () => {
  const lines = Array.from({ length: 60 }, (_, i) => L(i * 4, `so here is line ${i} of what he says about attention and then`));
  const { items, dotted } = sentences([C('Start'), ...lines.slice(0, 30), C('Middle'), ...lines.slice(30)], split);
  assert.ok(!dotted); const text = items.filter(x => x.kind === 'text');
  assert.equal(text.map(x => x.text).join(' '), lines.map(x => x.el.textContent).join(' '));
  assert.ok(text.length >= 18 && text.length <= 24, String(text.length)); assert.deepEqual(text.map(x => x.t), [...text.map(x => x.t)].sort((a, b) => a - b));
});
test('music tags are left out', () => {
  assert.deepEqual(sentences([L(0, '[Music]'), L(5, 'The cache [music] grows with every token. It never shrinks. That is all.')], split).items.map(x => x.text), ['The cache grows with every token.', 'It never shrinks.', 'That is all.']);
});
