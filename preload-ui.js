const { contextBridge, ipcRenderer, webUtils } = require('electron');
const ask = ch => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('bridge', {
  start: ask('start'), open: ask('open'), openText: ask('open-text'), nav: ask('nav'), clipboard: ask('clipboard'),
  scan: ask('scan'), points: ask('points'), pointsStop: ask('points-stop'), focus: ask('focus'), seek: ask('seek'), ask: ask('ask'), simple: ask('simple'), simpleStop: ask('simple-stop'), openOut: ask('open-out'), askStop: ask('ask-stop'), askStatus: ask('ask-status'), askSetup: ask('ask-setup'), pick: ask('pick'), chromeSetup: ask('chrome-setup'), openFile: f => ipcRenderer.invoke('open-file', webUtils.getPathForFile(f)),
  pictures: ask('pictures'), pictureShow: ask('picture-show'), pictureGet: ask('picture-get'), pictureExplain: ask('picture-explain'), copy: ask('copy'), show: ask('show'), tts: ask('tts'), drop: () => ipcRenderer.send('tts-drop'),
  save: ask('save'), bounds: b => ipcRenderer.send('bounds', b), playing: p => ipcRenderer.send('playing', p),
  on: fn => ipcRenderer.on('event', (_e, name, data) => fn(name, data)),
});
