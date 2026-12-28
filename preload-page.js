// The only thing web pages can trigger in the reader: "someone double-clicked here".
const { ipcRenderer } = require('electron');
addEventListener('dblclick', e => {
  if (!e.isTrusted || e.target.closest?.('a,button,input,textarea,select,video,audio,[contenteditable]')) return;
  ipcRenderer.send('page-dblclick', { x: e.clientX, y: e.clientY });
}, true);
