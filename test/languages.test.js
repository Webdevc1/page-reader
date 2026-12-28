const { test } = require('node:test');
const assert = require('node:assert');
const { detect, clean, split } = require('../page/speech.js');
const { foreignPhonemes } = require('../engine.js');
const vocab = require('../voices/vocab.json');
const { check, numbers } = require('../digest.js');
const T = {
  en: 'The cache stores the keys and the values of every word that the model has already seen, so it is not computed again.',
  hi: 'भाषा मॉडल हर नए शब्द के लिए पुराने सभी शब्दों को देखता है। इसलिए मॉडल पुराने शब्दों की keys और values को cache में रखता है।',
  es: 'El modelo guarda las claves y los valores de todas las palabras que ya ha visto, por lo que no se calculan de nuevo en cada paso.',
  fr: 'Le modèle garde les clés et les valeurs de tous les mots qu’il a déjà vus, et elles ne sont pas calculées de nouveau.',
  it: 'Il modello conserva le chiavi e i valori di tutte le parole che ha già visto, e non sono calcolate di nuovo per ogni parola.',
  pt: 'O modelo guarda as chaves e os valores de todas as palavras que já viu, e por isso não são calculados de novo em cada passo.',
  de: 'Das Modell speichert die Schlüssel und die Werte aller Wörter, die es schon gesehen hat, und sie werden nicht noch einmal berechnet.',
};
test('the language is recognised from the text', () => { for (const k in T) assert.equal(detect(T[k]), k); });
test('a wrong label on the page does not fool it', () => { assert.equal(detect(T.en, 'fr'), 'en'); assert.equal(detect(T.es, 'en'), 'es'); });
test('Chinese and Marathi use the page\'s label', () => { assert.equal(detect('模型会保存它已经看过的每个词的键和值，因此不需要在每一步重新计算它们。这就是缓存的作用，它让生成速度更快。', 'zh-CN'), 'zh'); assert.equal(detect(T.hi, 'mr'), 'mr'); });
test('Hindi sentences end at the danda, and nothing in them turns into English', () => {
  assert.equal(split(T.hi).length, 2);
  assert.equal(clean('यह 5 × 3 = 15 है [12]', { lang: 'hi' }), 'यह 5 × 3 = 15 है');
});
test('every sound of the five languages is one the voice model knows', async () => {
  for (const k of ['hi', 'es', 'fr', 'it', 'pt']) {
    const p = await foreignPhonemes(T[k], k), lost = [...p].filter(c => !(c in vocab));
    assert.ok(p.length > T[k].length * 0.6, `${k} ${p}`); assert.deepEqual(lost, [], k); assert.ok(!/[_|(]/.test(p), p);
  }
  assert.match(await foreignPhonemes('El chico.', 'es'), /ʧ/);
});
test('key points in Hindi are checked against Hindi sentences', () => {
  const items = split(T.hi).map(([a, b]) => ({ kind: 'text', text: T.hi.slice(a, b) })), part = items.map((x, i) => ({ ...x, i })), known = new Set();
  const ok = check({ sources: [0], point: 'भाषा मॉडल हर नए शब्द के लिए पुराने शब्दों को देखता है।', context: 'इससे काम बढ़ता है।', took: 'पुराने सभी शब्दों को देखता है' }, part, items, known);
  assert.equal(ok.sources[0].i, 0);
  assert.equal(check({ sources: [0], point: 'दिल्ली में कल भारी बारिश होने की संभावना है।', context: 'मौसम बदल रहा है।', took: 'बारिश' }, part, items, known), null);
  assert.deepEqual(numbers('२५ बार'), ['25']);
});
