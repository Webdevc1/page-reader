const { test, before } = require('node:test');
const assert = require('node:assert');
let layout; before(async () => { ({ layout } = await import('../paper/layout.js')); });
const line = (s, x, y, h = 10, font = 'body', w = s.length * h * 0.45) => ({ s, x, y, w, h, font });
const read = pages => { const { marks } = layout(pages), b = new Map(); marks.forEach((m, p) => m.map((x, i) => x && [x.o, x, pages[p].items[i].s]).filter(Boolean).sort((a, c) => a[0] - c[0]).forEach(([, x, s]) => { const g = b.get(x.b) || b.set(x.b, { k: x.k, t: '' }).get(x.b); g.t += (x.sp && g.t && !g.hy ? ' ' : '') + (x.hy ? s.replace(/-$/, '') : s); g.hy = x.hy; })); return [...b.values()].map(x => [x.k, x.t]); };
const P = items => ({ w: 600, h: 800, items });

test('two columns, a broken word and a paragraph that goes on in the next column', () => {
  const page = P([line('A Study of Caches', 200, 60, 18, 'bold'), line('1. Introduction', 50, 110, 10, 'bold'), line('The cache keeps the keys and values of every word in memo-', 50, 128), line('ry, so the model does not compute them again when it', 50, 140), line('writes the next word of its answer. This saves time and', 50, 152),
    line('it makes long answers possible on small computers.', 320, 110), line('The price is memory, because the cache grows with every word.', 330, 122), line('More users need more memory as well, and that is a limit.', 320, 134)]);
  assert.deepEqual(read([page]), [['heading', 'A Study of Caches'], ['heading', '1. Introduction'],
    ['text', 'The cache keeps the keys and values of every word in memory, so the model does not compute them again when it writes the next word of its answer. This saves time and it makes long answers possible on small computers.'],
    ['text', 'The price is memory, because the cache grows with every word. More users need more memory as well, and that is a limit.']]);
});
test('page numbers, running headers, footnotes and references are left out', () => {
  const body = n => [line('Caches in Practice', 50, 20), line(`Page ${n} talks about topic ${n} in a full sentence that is long enough.`, 50, 200), line('* Work done at the lab during the summer.', 50, 700, 7), line(String(n), 300, 770)];
  const last = P([line('Caches in Practice', 50, 20), line('References', 50, 100, 10, 'bold'), line('[1] A. Writer. A paper about caches. In Proceedings, 2020.', 50, 120), line('4', 300, 770)]);
  assert.deepEqual(read([P(body(1)), P(body(2)), P(body(3)), last]).map(x => x[1]), [1, 2, 3].map(n => `Page ${n} talks about topic ${n} in a full sentence that is long enough.`));
});
test('text recognised on a screen is read panel by panel, without the menus', () => {
  const L = (t, x, y, w, h = 14) => ({ s: t, x, y, w, h });
  const items = [L('This panel lists the parts of the file.', 700, 80, 250), L('File Edit View Help', 10, 5, 200), L('opens it in a new process.', 250, 104, 200, 12), L('main.py', 10, 80, 60), L('The launcher keeps a list of scripts and', 250, 82, 380), L('Click a name to jump there.', 700, 100, 200), L('README.md', 10, 104, 80)];
  assert.deepEqual(read([{ w: 1000, h: 600, ocr: true, items }]).map(x => x[1]), ['The launcher keeps a list of scripts and opens it in a new process.', 'This panel lists the parts of the file. Click a name to jump there.']);
});
