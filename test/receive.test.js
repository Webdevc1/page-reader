const { test } = require('node:test'), assert = require('node:assert'), http = require('http');
const { listen, toHtml, FROM } = require('../receive.js');
const post = (port, body, headers = {}, path = '/send') => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: { origin: FROM, ...headers } }, r => { r.resume(); ok(r.statusCode); }); q.on('error', no); q.end(typeof body === 'string' ? body : JSON.stringify(body)); });

test('only the button in Chrome is let in', async () => {
  const got = [], s = listen(p => got.push(p), 47899); await new Promise(r => s.on('listening', r)); const page = { url: 'https://a.b/c', title: 'T', html: '<p>x</p>' };
  assert.equal(await post(47899, page, { origin: 'https://evil.com' }), 403); assert.equal(await post(47899, page, { origin: 'chrome-extension://other' }), 403);
  assert.equal(await post(47899, page, { host: 'evil.com:47899' }), 403); assert.equal(await post(47899, page, {}, '/x'), 403); assert.equal(await post(47899, '{'), 400); assert.equal(await post(47899, { ...page, url: 'file:///c' }), 400); assert.equal(await post(47899, { url: 'https://a.b' }), 400);
  assert.equal(got.length, 0); assert.equal(await post(47899, page), 204); assert.equal(got[0].html, '<p>x</p>'); s.close();
});
test('the copy keeps its address, and text stays text', () => {
  assert.match(toHtml({ url: 'https://a.b/"c', title: '', html: '<!DOCTYPE html><html><head lang="x"><title>q</title></head></html>' }), /^<!doctype html><html><head lang="x"><base href="https:\/\/a\.b\/&quot;c"><title>/);
  assert.match(toHtml({ url: 'https://a.b', title: '<b>', text: 'One <script>\n\nTwo' }), /&lt;b&gt;[\s\S]*<p>One &lt;script&gt;<\/p>\n<p>Two<\/p>/);
});
