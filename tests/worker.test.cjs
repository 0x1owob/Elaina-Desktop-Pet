const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../extension/core.js');
const source = fs.readFileSync(path.join(__dirname, '../extension/worker.js'), 'utf8');
function environment({ url = 'https://example.com/', present = false, injectionFails = false } = {}) {
  const calls = [], stored = { settings: { ...C.DEFAULTS } }; let listener;
  const chrome = { runtime: { id: 'test', onMessage: { addListener: f => { listener = f; } } },
    storage: { local: { get: async () => stored, set: async value => Object.assign(stored, value) } },
    tabs: { query: async () => [{ id: 7, url }], sendMessage: async (id, message) => {
      calls.push(['message', id, message.command]); if (!present) throw new Error('no receiver');
      return { ready: true, accepted: true };
    } }, scripting: { executeScript: async request => { calls.push(['inject', request]); if (injectionFails) throw new Error('denied'); present = true; } } };
  vm.runInNewContext(source, { chrome, ElainaCore: C, importScripts: () => {} });
  return { calls, stored, listener, request: command => new Promise(resolve => {
    const result = listener({ type: 'ELAINA_UI', command }, { id: 'test' }, resolve); assert.equal(result, true);
  }) };
}
test('status never injects or claims a missing page instance is active', async () => {
  const env = environment(); const result = await env.request('status');
  assert.equal(result.active, false); assert.equal(result.supported, true); assert.equal(env.calls.some(x => x[0] === 'inject'), false);
});
test('activation requires an explicit command and confirms a live receiver', async () => {
  const env = environment(); env.stored.settings.hidden = true;
  const result = await env.request('activate'); assert.equal(result.ok, true); assert.equal(result.active, true);
  assert.equal(env.stored.settings.hidden, false);
  const inject = env.calls.find(x => x[0] === 'inject')[1]; assert.equal(inject.target.tabId, 7);
  assert.deepEqual(Array.from(inject.files), ['core.js', 'content.js']);
});
test('blocked Chrome pages fail clearly without script injection', async () => {
  for (const url of ['chrome://settings', 'edge://extensions', 'file:///private/example.html', 'chrome-extension://other/']) {
    const env = environment({ url }); const result = await env.request('activate');
    assert.equal(result.ok, false); assert.equal(result.active, false); assert.ok(result.error.includes('http')); assert.equal(env.calls.length, 0);
  }
});
test('failed injection cannot become a success status', async () => {
  const env = environment({ injectionFails: true }); const result = await env.request('activate');
  assert.equal(result.ok, false); assert.equal(result.active, false); assert.ok(result.error);
});
test('test commands do not auto-inject on another site or tab', async () => {
  const env = environment(); const result = await env.request('bread');
  assert.equal(result.ok, false); assert.equal(env.calls.some(x => x[0] === 'inject'), false);
});
test('content-script senders and other extensions cannot drive the worker UI commands', () => {
  const env = environment();
  for (const sender of [{ id: 'other' }, { id: 'test', tab: { id: 7 } }]) {
    assert.equal(env.listener({ type: 'ELAINA_UI', command: 'activate' }, sender, () => assert.fail('should not respond')), false);
  }
});
