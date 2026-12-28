// Runs when you click the button: takes the page as you see it, signed in, and hands it to the reader on this computer.
const READER = 'http://127.0.0.1:47831/send';
const say = (t, again) => { document.getElementById('say').textContent = t; document.getElementById('again').hidden = !again; };

// Runs inside the page. Only what you selected, if you selected something; otherwise a copy without scripts.
function take() {
  const picked = String(getSelection()).trim();
  if (picked.length > 40) return { text: picked };
  // Gmail keeps the whole app around the mail, so take the open mails only
  if (location.hostname === 'mail.google.com') {
    const mails = [...document.querySelectorAll('.a3s')].filter(e => e.checkVisibility()).map(e => e.innerText.trim()).filter(Boolean);
    return mails.length ? { text: [document.querySelector('h2.hP')?.innerText || '', ...mails].filter(Boolean).join('\n\n') } : { problem: 'Open a mail first, then click me again.' };
  }
  const copy = document.documentElement.cloneNode(true);
  copy.querySelectorAll('script, noscript, iframe, object, embed, base, meta[http-equiv], link[rel~=preload], link[rel~=modulepreload]').forEach(e => e.remove());
  return { html: copy.outerHTML };
}

const base64 = async blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });

async function collect(tab) {
  const url = tab.url || '', title = tab.title || '';
  if (!/^https?:/i.test(url)) return { problem: "I can't read this kind of tab. Open a normal web page." };
  if (/^https?:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch|shorts|live)|youtu\.be\/)/i.test(url)) return { url, title, link: true };
  // Google Docs draws its text as a picture. Its simple view has the real text.
  const doc = url.match(/^(https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[\w-]+)/);
  if (doc) {
    const r = await fetch(doc[1] + '/mobilebasic', { credentials: 'include' });
    if (!r.ok || !r.url.startsWith('https://docs.google.com/')) return { problem: "I couldn't get the text of this document. Select the text (Ctrl+A) and copy it, then press Ctrl+Alt+R." };
    return { url, title, html: await r.text() };
  }
  if (/\.pdf(?:$|[?#])/i.test(url) || tab.pdf) {
    const r = await fetch(url, { credentials: 'include' }), b = await r.blob();
    if (r.ok && (await b.slice(0, 1024).text()).includes('%PDF')) return { url, title, pdf: await base64(b) };
  }
  const [got] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: take });
  return { url, title, ...got.result };
}

async function go() {
  say('Sending this page...');
  let page;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    page = await collect(tab);
  } catch { return say("Chrome doesn't let me read this page. Copy its text and press Ctrl+Alt+R instead."); }
  if (page.problem) return say(page.problem, true);
  try {
    const r = await fetch(READER, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(page) });
    if (!r.ok) return say('The reader said no to this page. It may be too big.', true);
  } catch { return say("Page Reader isn't open. Open it, then try again.", true); }
  say('Sent to Page Reader.');
  setTimeout(() => close(), 900);
}
document.getElementById('again').onclick = go;
go();
