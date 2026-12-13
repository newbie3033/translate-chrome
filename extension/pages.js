import { defaults, languages, sources } from './providers.js';

export const $ = selector => document.querySelector(selector);
export const { icon, copy, getResult } = Qingyi;

export async function initialize(isPopup = false) {
  for (const node of document.querySelectorAll('[data-icon]')) node.append(icon(node.dataset.icon));
  const prefs = await chrome.storage.local.get(defaults);
  try {
    const { profiles } = await Qingyi.send({ type: 'profiles' });
    prefs.profiles = profiles;
  } catch (error) {
    prefs.profiles = {};
    const warning = document.createElement('p');
    warning.className = 'error';
    warning.setAttribute('role', 'alert');
    warning.textContent = error.message;
    $('main').prepend(warning);
  }
  $('#enabled').checked = prefs.enabled;
  for (const radio of document.querySelectorAll('[name=mode]')) radio.checked = radio.value === prefs.mode;
  for (const [value, label] of Object.entries(languages)) $('#target').add(new Option(label, value));
  $('#target').value = prefs.target;

  const free = document.createElement('optgroup');
  free.label = '免密钥翻译';
  const models = document.createElement('optgroup');
  models.label = '大模型';
  for (const [value, provider] of Object.entries(sources)) {
    const group = provider.base === undefined ? free : models;
    if (isPopup && group === models && !prefs.profiles[value]) continue;
    group.append(new Option(provider.name, value));
  }
  $('#source').append(free);
  if (models.children.length) $('#source').append(models);
  if (isPopup) $('#source').add(new Option('＋ 配置大模型…', 'manage'));
  $('#source').value = prefs.source;
  return prefs;
}

export function bindTranslator(request) {
  let sequence = 0;
  const output = $('#result');
  const original = $('#original');
  const button = $('#translate');
  const label = $('#resultLabel');
  const copyButton = $('#copy');
  const meter = document.createElement('div');
  meter.className = 'meter';
  output.after(meter);
  function invalidate() {
    ++sequence;
    $('.output').hidden = true;
    button.disabled = false;
    output.textContent = '';
  }
  for (const selector of ['#source', '#target', '#original', '#config']) {
    $(selector)?.addEventListener('input', invalidate);
  }

  async function run() {
    const text = original.value.trim();
    if (!text) return original.focus();
    const id = ++sequence;
    const status = message => {
      if (id === sequence) label.textContent = message;
    };
    status('正在翻译…');
    meter.textContent = '';
    output.textContent = '';
    output.className = '';
    $('.output').hidden = false;
    copyButton.hidden = true;
    button.disabled = true;
    try {
      const translation = await request(text, $('#target').value, $('#source').value);
      if (sequence !== id) return;
      const result = await getResult(translation, text, status);
      if (sequence !== id) return;
      label.textContent = languages[result.target];
      output.textContent = result.text;
      meter.textContent = result.meter || '';
      copyButton.hidden = false;
    } catch (error) {
      if (sequence !== id) return;
      label.textContent = '翻译失败';
      output.className = 'error';
      output.textContent = error.message;
    } finally {
      if (sequence === id) button.disabled = false;
    }
  }
  copyButton.onclick = () => copy(copyButton, output.textContent);
  original.addEventListener('keydown', e => {
    if (!e.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      button.click();
    }
  });
  button.onclick = run;
  return invalidate;
}
