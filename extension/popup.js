import { $, initialize, bindTranslator } from './pages.js';

const prefs = await initialize(true);
const openSettings = () => chrome.runtime.openOptionsPage();
$('#settings').onclick = $('#manage').onclick = openSettings;
if (navigator.platform.startsWith('Mac')) $('#shortcut').textContent = '⌘ + Enter';

$('#enabled').onchange = e => chrome.storage.local.set({ enabled: e.target.checked });
for (const radio of document.querySelectorAll('[name=mode]')) {
  radio.onchange = () => chrome.storage.local.set({ mode: radio.value });
}
$('#target').onchange = e => chrome.storage.local.set({ target: e.target.value });
$('#target').title = '智能互译会将中文译成英语，其他语言译成简体中文';
$('#source').onchange = e => {
  if (e.target.value === 'manage') {
    e.target.value = prefs.source;
    return openSettings();
  }
  prefs.source = e.target.value;
  return chrome.storage.local.set({ source: prefs.source });
};

bindTranslator((text, target, source) => Qingyi.send({ type: 'translate', text, target, source }));
