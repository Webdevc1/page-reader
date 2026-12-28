// Runs the Windows text reader (read-text.ps1). Pictures are temporary files, deleted right after.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
let n = 0;
const temp = ext => path.join(os.tmpdir(), `page-reader-${process.pid}-${Date.now()}-${n++}.${ext}`);

function run(args, seconds) {
  // READER_OCR: a stand-in program, for the tests on other systems
  const stand = process.env.READER_OCR;
  if (!stand && process.platform !== 'win32') return Promise.reject(new Error('Reading text in pictures only works on Windows.'));
  const [cmd, list] = stand ? [process.env.READER_NODE || 'node', [stand, ...args]] : ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'read-text.ps1'), ...args]];
  return new Promise((ok, no) => {
    const p = spawn(cmd, list, { windowsHide: true }); let out = '', err = '';
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
    const t = setTimeout(() => p.kill(), seconds * 1000);
    p.on('error', e => { clearTimeout(t); no(e); });
    p.on('close', c => { clearTimeout(t); try { if (c !== 0) throw new Error(err.trim().split('\n')[0].slice(0, 200) || 'the Windows text reader stopped'); ok(JSON.parse(out)); } catch (e) { no(e); } });
  });
}
async function readImages(buffers) {
  const files = buffers.map(b => { const f = temp(b[0] === 0x89 ? 'png' : 'jpg'); fs.writeFileSync(f, b, { mode: 0o600 }); return f; }), list = temp('txt');
  try { fs.writeFileSync(list, files.join('\n')); return (await run(['-List', list], 30 + 10 * files.length)).pages; }
  finally { for (const f of [...files, list]) try { fs.unlinkSync(f); } catch { } }
}
async function readWindow() {
  const file = temp('png');
  try { const r = await run(['-Capture', file], 45); return { title: r.title, pid: r.pid, page: r.pages[0], png: fs.readFileSync(file) }; }
  finally { try { fs.unlinkSync(file); } catch { } }
}
module.exports = { readImages, readWindow };
