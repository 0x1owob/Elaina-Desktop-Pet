'use strict';
importScripts('core.js');

// The worker handles user commands only. Page animation never keeps it alive.
const unsupported = '這個頁面無法顯示伊蕾娜。請開啟一般的 http／https 網頁後，再點「在此頁啟用」。';
async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !Number.isInteger(tab.id)) throw new Error('找不到目前的分頁。');
  if (tab.url && !/^https?:\/\//i.test(tab.url)) throw new Error(unsupported);
  return tab;
}
async function send(tabID, command) {
  return chrome.tabs.sendMessage(tabID, { type: 'ELAINA_PAGE', command });
}
async function handle(message) {
  const stored = await chrome.storage.local.get('settings');
  const settings = ElainaCore.normalizeSettings(stored.settings);
  let tab;
  try { tab = await currentTab(); }
  catch (error) { return { ok: false, supported: false, active: false, settings, error: error.message }; }
  if (message.command === 'status') {
    try { return { ok: true, supported: true, active: true, settings, state: await send(tab.id, 'status') }; }
    catch (_) { return { ok: true, supported: true, active: false, settings }; }
  }
  if (message.command === 'activate') {
    try {
      await chrome.storage.local.set({ settings: { ...settings, hidden: false } });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['core.js', 'content.js'] });
      const state = await send(tab.id, 'show');
      return { ok: true, supported: true, active: true, settings: { ...settings, hidden: false }, state };
    } catch (_) {
      return { ok: false, supported: false, active: false, settings,
        error: '這個頁面未能啟用伊蕾娜，可能是受保護頁面或分頁已切換。請到一般網頁再試一次。' };
    }
  }
  if (!['bread', 'thought'].includes(message.command)) return { ok: false, error: '無法辨識的操作。' };
  try {
    const state = await send(tab.id, message.command);
    return { ok: state.accepted === true, active: true, settings, state,
      error: state.accepted ? undefined : '請先顯示角色、取消暫停並離開全螢幕，再試一次。' };
  } catch (_) { return { ok: false, active: false, settings, error: '請先在目前的網頁啟用伊蕾娜。' }; }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || message.type !== 'ELAINA_UI' || sender.id !== chrome.runtime.id || sender.tab) return false;
  handle(message).then(respond, () => respond({ ok: false, error: '操作未完成，請重新開啟擴充功能再試。' }));
  return true;
});
