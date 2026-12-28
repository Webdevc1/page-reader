// Makes the speech in its own process, one sentence at a time, so the window never freezes.
const engine = require('./engine.js');
const port = process.parentPort;
let queue = Promise.resolve();
let dropBefore = 0;   // sentences asked for before this id are no longer wanted

port.on('message', ({ data }) => {
  const { id, type, text, voice } = data;
  if (type === 'drop') { dropBefore = id; return; }
  queue = queue.then(async () => {
    if (type === 'speak' && id < dropBefore) return port.postMessage({ id, dropped: true });
    try {
      let last = 0;
      await engine.init(p => { if (p - last > 0.01) { last = p; port.postMessage({ progress: p }); } });
      if (type === 'init') return port.postMessage({ id, ok: true });
      const audio = await engine.speak(text, voice);
      // typed arrays don't survive this channel, so the sound goes over as base64
      port.postMessage({ id, audio64: Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength).toString('base64'), sampleRate: engine.SAMPLE_RATE });
    } catch (e) { port.postMessage({ id, error: String(e?.message || e) }); }
  });
});
