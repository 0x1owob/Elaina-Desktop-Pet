'use strict';
const byID = id => document.getElementById(id);
let settings = { ...ElainaCore.DEFAULTS }, active = false, supported = false, busy = false;
function status(text, error = false) { byID('status').textContent = text; byID('status').classList.toggle('error', error); }
function refresh() {
  for (const name of ['height', 'flightSpeed']) byID(name).value = String(settings[name]);
  for (const name of ['paused', 'hidden']) byID(name).checked = settings[name];
  byID('bubbleOpacity').value = String(Math.round(settings.bubbleOpacity * 100));
  byID('opacityValue').textContent = `${Math.round(settings.bubbleOpacity * 100)}%`;
  byID('activate').disabled = busy || !supported;
  for (const name of ['bread', 'thought']) byID(name).disabled = busy || !active || settings.hidden || settings.paused;
}
async function command(name) {
  return chrome.runtime.sendMessage({ type: 'ELAINA_UI', command: name });
}
async function inspect() {
  try {
    const result = await command('status');
    settings = ElainaCore.normalizeSettings(result.settings); active = result.active === true; supported = result.supported === true;
    status(result.error || (active ? '她已在這一頁歇腳。' : '這一頁還沒有她的足跡。'), !result.ok);
  } catch (_) { status('擴充功能已重新載入，請關閉後再開啟。', true); }
  refresh();
}
byID('activate').addEventListener('click', async () => {
  busy = true; refresh(); status('正請她來這一頁歇腳…');
  try {
    const result = await command('activate'); active = result.ok === true;
    settings = ElainaCore.normalizeSettings(result.settings || settings);
    status(result.ok ? '她已經到了。關閉這個選單就能看見她。' : result.error, !result.ok);
  } catch (_) { active = false; status('啟用未完成，請重新開啟擴充功能再試。', true); }
  busy = false; refresh();
});
let saving = Promise.resolve();
function save() {
  settings = ElainaCore.normalizeSettings({ height: Number(byID('height').value), flightSpeed: byID('flightSpeed').value,
    bubbleOpacity: Number(byID('bubbleOpacity').value) / 100, paused: byID('paused').checked, hidden: byID('hidden').checked });
  const snapshot = { ...settings }; refresh();
  saving = saving.catch(() => {}).then(() => chrome.storage.local.set({ settings: snapshot })).catch(() => status('設定未能保存，請重新開啟擴充功能。', true));
}
for (const id of ['height', 'flightSpeed', 'paused', 'hidden']) byID(id).addEventListener('change', save);
byID('bubbleOpacity').addEventListener('input', save);
for (const name of ['bread', 'thought']) byID(name).addEventListener('click', async () => {
  busy = true; refresh();
  try { await saving; const result = await command(name); if (result.ok) window.close(); else status(result.error, true); }
  catch (_) { status('操作未完成，請回到網頁重新啟用。', true); }
  busy = false; refresh();
});
inspect();
