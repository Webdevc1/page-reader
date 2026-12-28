// Every voice is a recipe: two Kokoro voices, how much of each, a pitch and a sound.
export const BASE = {
  'British men': { bm_george: 'George', bm_lewis: 'Lewis', bm_fable: 'Fable', bm_daniel: 'Daniel' },
  'British women': { bf_emma: 'Emma', bf_isabella: 'Isabella', bf_alice: 'Alice', bf_lily: 'Lily' },
  'American men': { am_michael: 'Michael', am_fenrir: 'Fenrir', am_onyx: 'Onyx', am_puck: 'Puck', am_echo: 'Echo', am_eric: 'Eric', am_liam: 'Liam', am_adam: 'Adam' },
  'American women': { af_heart: 'Heart', af_bella: 'Bella', af_nicole: 'Nicole (whispers)', af_sarah: 'Sarah', af_nova: 'Nova', af_sky: 'Sky', af_river: 'River', af_kore: 'Kore', af_jessica: 'Jessica', af_alloy: 'Alloy', af_aoede: 'Aoede' },
};
export const nameOf = id => { for (const g of Object.values(BASE)) if (g[id]) return g[id].split(' (')[0]; return id; };

export const FX = {
  clean: { label: 'Clean', wet: 0, low: 20000, high: 10, bass: 0, echo: 0 },
  deep: { label: 'Deep water', wet: 0.1, low: 9000, high: 10, bass: 4, echo: 0 },
  trench: { label: 'Trench', wet: 0.32, low: 5200, high: 10, bass: 6, echo: 0.22 },
  hall: { label: 'Stone hall', wet: 0.42, low: 14000, high: 60, bass: 1, echo: 0.1 },
  radio: { label: 'Old radio', wet: 0, low: 3200, high: 420, bass: 0, echo: 0, drive: 3 },
};

export const CAST = [
  { id: 'alcom', name: 'Alcom', about: 'The warden, clear enough for long reads', a: 'bm_george', b: 'bm_lewis', mix: 0, pitch: 0.9, fx: 'deep' },
  { id: 'alcom-trench', name: 'Alcom in the trench', about: 'His desktop voice, echo and all', a: 'bm_george', b: 'bm_lewis', mix: 0, pitch: 0.84, fx: 'trench' },
  { id: 'judge', name: 'The Judge', about: 'Huge, slow-burning, unimpressed', a: 'am_onyx', b: 'am_fenrir', mix: 0.4, pitch: 0.8, fx: 'hall' },
  { id: 'melvi', name: 'Melvi', about: 'The Livyatan, rough and rumbling', a: 'am_fenrir', b: 'am_onyx', mix: 0, pitch: 0.88, fx: 'deep' },
  { id: 'storyteller', name: 'Storyteller', about: 'Fable with some George', a: 'bm_fable', b: 'bm_george', mix: 0.35, pitch: 1, fx: 'clean' },
  { id: 'lecturer', name: 'Lecturer', about: 'Michael with some Lewis', a: 'am_michael', b: 'bm_lewis', mix: 0.3, pitch: 0.98, fx: 'clean' },
  { id: 'professor', name: 'Professor', about: 'Emma with some Isabella', a: 'bf_emma', b: 'bf_isabella', mix: 0.35, pitch: 1, fx: 'clean' },
  { id: 'heart', name: 'Heart', about: 'Warm American voice', a: 'af_heart', b: 'af_bella', mix: 0, pitch: 1, fx: 'clean' },
  { id: 'siren', name: 'Siren', about: 'Half whisper, from far away', a: 'af_nicole', b: 'bf_emma', mix: 0.45, pitch: 1.02, fx: 'hall' },
  { id: 'radio', name: 'Submarine radio', about: 'Adam and Eric through an old speaker', a: 'am_adam', b: 'am_eric', mix: 0.5, pitch: 0.98, fx: 'radio' },
  { id: 'hatchling', name: 'Hatchling', about: 'Small and quick', a: 'am_puck', b: 'af_sky', mix: 0.5, pitch: 1.26, fx: 'clean' },
];

// Pages in these languages are read by a native voice, with the pitch and sound of the voice you picked.
export const LANGS = { hi: 'Hindi', es: 'Spanish', fr: 'French', it: 'Italian', pt: 'Portuguese' };
const NATIVE = { hi: ['hm_omega', 'hf_alpha'], es: ['em_alex', 'ef_dora'], fr: ['ff_siwis', 'ff_siwis'], it: ['im_nicola', 'if_sara'], pt: ['pm_alex', 'pf_dora'] };
export const nativeVoice = (v, lang) => {
  if (!LANGS[lang]) return v;
  const woman = ((v.mix > 0.5 && v.b) || v.a)[1] === 'f';
  return { ...v, a: NATIVE[lang][woman ? 1 : 0], b: null, mix: 0, lang };
};
