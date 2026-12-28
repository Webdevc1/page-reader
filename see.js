// Explains a chart or picture with a model in Ollama that can see. Runs on this computer like the rest.
const SEES = /qwen3\.5|qwen[\d.]*-?vl|vision|llava|moondream|minicpm-v|gemma3|gemma4/i;
async function explain({ url }, { image, title, cap, near, lang = 'en' }, signal = AbortSignal.timeout(240000)) {
  let names;
  try { names = ((await (await fetch(url + '/api/tags', { signal: AbortSignal.timeout(4000) })).json()).models || []).map(m => m.name); } catch { throw new Error('Explaining pictures needs Ollama, and it is not running. Start it and try again.'); }
  const model = names.find(n => SEES.test(n));
  if (!model) throw new Error('Ollama has no model that can see pictures. Run "ollama pull qwen3.5:4b" once, then try again.');
  const name = lang === 'en' || lang === 'other' ? '' : new Intl.DisplayNames('en', { type: 'language' }).of(lang);
  const prompt = `This picture is from "${title || 'a page'}".${cap ? `\nIts caption: ${cap}` : ''}${near ? `\nText around it: ${near}` : ''}

Explain it to a student who can't see it, in 3 to 5 short sentences of plain text, no lists.
If it is a chart: say what the axes or parts are, what the main trend or comparison is, and the numbers you can clearly read.
If it is a diagram: go through it in order and say how the parts connect.
If it is a photo or a decoration: one sentence is enough.
Only say what you can see. If a number is hard to read, say "about" or leave it out.${name ? ` Answer in ${name}.` : ''}`;
  let res, data;
  try {
    res = await fetch(url + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, signal, body: JSON.stringify({ model, stream: false, think: false, keep_alive: '3m', options: { temperature: 0.2, num_ctx: 4096, num_predict: 400 }, messages: [{ role: 'user', content: prompt, images: [image] }] }) });
    data = await res.json();
  } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'The AI took too long on this picture.' : 'Ollama stopped answering.'); }
  if (!res.ok) throw new Error(`Ollama says: ${String(data?.error || res.status).slice(0, 160)}`);
  const text = (data.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/[*_#`]+/g, '').replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('The AI had nothing to say about this picture. Try again.');
  return { text, model };
}
module.exports = { explain, SEES };
