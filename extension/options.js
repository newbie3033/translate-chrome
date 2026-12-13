import { $, icon, initialize, bindTranslator } from './pages.js';
import { sources, validateProfile } from './providers.js';
import { referenceRate } from './usage.js';

const prefs = await initialize();
const drafts = structuredClone(prefs.profiles);
const source = $('#source');
const base = $('#base');
const model = $('#model');
const key = $('#key');
const remove = $('#remove');
const status = $('#feedback');
const error = $('#saveError');
let current = prefs.source;
let keyAddress = '';
let feedbackTimer;

$('#version').textContent = 'v' + chrome.runtime.getManifest().version;

function updateHints() {
  $('#modeHint').textContent = $('[name=mode]:checked').value === 'auto'
    ? '松开鼠标后，选中的文字会自动发送至当前翻译源。'
    : '选中文字后，点击选区旁的渐变小圆点即可翻译。';
  $('#targetHint').textContent = $('#target').value === 'smart'
    ? '智能互译将中文译成英语，其他语言译成简体中文。'
    : '自动识别原文语言，翻译为所选语言。';
}

function showSource() {
  const preset = sources[current];
  const draft = drafts[current] ?? preset;
  $('#testSource').textContent = preset.name;
  $('#sourceHint').textContent = preset.hint || '使用你的 API 密钥，调用可能产生费用。';
  $('#config').hidden = preset.base === undefined;
  $('#baseField').hidden = current !== 'custom';
  $('#optional').hidden = !preset.optionalKey;
  $('#keyField').hidden = current === 'ollama';
  base.value = draft.base ?? '';
  model.value = draft.model ?? '';
  setRate(draft.rate);
  key.value = draft.key ?? '';
  keyAddress = address(base.value);
  updateKeyHint();
  showError(prefs.profiles[current]?.unreadable ? '无法解密此配置，请重新填写并保存，或清除该配置。' : '');
  setVisible(false);
  remove.hidden = !prefs.profiles[current];
  $('#privacy').textContent = current === 'browser'
    ? 'Chrome 使用本地语言包翻译，原文不会发送至云端翻译服务。轻译不保存翻译历史。'
    : '仅将待翻译的文字发送至所选服务，不发送网页地址或上下文。轻译不保存翻译历史。' +
      (preset.base !== undefined ? '模型配置及 API 密钥在本机使用 AES-256-GCM 加密保存，不参与同步。' : '');
}

function setVisible(visible) {
  key.type = visible ? 'text' : 'password';
  $('#reveal').setAttribute('aria-label', visible ? '隐藏密钥' : '显示密钥');
  $('#reveal').replaceChildren(icon(visible ? 'hidden' : 'eye'));
}

function showRate() {
  const manual = $('#useRate').checked;
  $('#rateFields').hidden = !manual;
  const hint = $('#rateHint');
  if (manual) {
    hint.textContent = '新单价只用于之后的调用。免费时输入和输出均填 0。';
    return;
  }
  const rate = referenceRate(current, model.value.trim());
  if (!rate) {
    hint.textContent = '该模型暂无参考价。开启自定义单价即可估算费用。';
    return;
  }
  const unit = rate.currency === 'CNY' ? '¥' : '$';
  hint.textContent = '每百万 Token 参考价 · 输入 ' + unit + rate.input +
    '，缓存输入 ' + unit + rate.cached + '，输出 ' + unit + rate.output + '。';
  if (current === 'deepseek') hint.textContent += '按北京时间分时估算，未扣除法定节假日。';
  if (current === 'qwen') hint.textContent += '此处显示非思考模式单价。';
}

function setRate(rate) {
  $('#useRate').checked = Boolean(rate);
  $('#currency').value = rate?.currency ?? referenceRate(current, model.value)?.currency ?? 'CNY';
  for (const name of ['input', 'cached', 'output']) {
    $('#' + name + 'Rate').value = rate?.[name] ?? '';
  }
  showRate();
}

function fields() {
  const rate = $('#useRate').checked ? {
    currency: $('#currency').value,
    input: $('#inputRate').valueAsNumber,
    output: $('#outputRate').valueAsNumber,
    cached: $('#cachedRate').value === '' ? undefined : $('#cachedRate').valueAsNumber,
  } : null;
  return { base: base.value.trim(), model: model.value.trim(), key: key.value.trim(), rate };
}

$('#useRate').onchange = showRate;
model.addEventListener('input', showRate);

function notify(text) {
  clearTimeout(feedbackTimer);
  status.textContent = text;
  feedbackTimer = setTimeout(() => { status.textContent = ''; }, 3200);
}

function showError(message) {
  error.textContent = message;
  error.hidden = !message;
  if (message) error.scrollIntoView({ block: 'nearest' });
}

async function authorize(id, profile, reuseKey) {
  const config = validateProfile(id, profile, { hasSavedKey: reuseKey });
  if (config && !await chrome.permissions.request({ origins: [config.origin] })) {
    throw new Error('需要允许访问该服务才能翻译，请重试并授权。');
  }
}

function address(value) {
  try { return new URL(value).href; } catch { return ''; }
}

function canReuseKey() {
  const saved = prefs.profiles[current];
  return Boolean(saved?.hasKey && address(base.value) && address(base.value) === address(saved.base));
}

function updateKeyHint() {
  key.placeholder = canReuseKey() ? '已加密保存，留空沿用原密钥' : '输入 API Key';
  $('#reveal').hidden = !key.value;
}

key.addEventListener('input', () => {
  keyAddress = address(base.value);
  if (!key.value) setVisible(false);
  updateKeyHint();
});
base.addEventListener('input', () => {
  if (key.value && keyAddress && address(base.value) !== keyAddress) {
    key.value = '';
    setVisible(false);
  }
  updateKeyHint();
});

$('#reveal').onclick = () => setVisible(key.type === 'password');
source.onchange = () => {
  if (sources[current].base !== undefined) drafts[current] = fields();
  current = source.value;
  showSource();
};

document.addEventListener('input', e => {
  if (e.target.id === 'original') return;
  notify('');
  showError('');
  updateHints();
});

$('#save').onclick = async () => {
  const id = current;
  const profile = fields();
  const reuseKey = canReuseKey() && !profile.key;
  const values = {
    enabled: $('#enabled').checked, mode: $('[name=mode]:checked').value,
    source: id, target: $('#target').value,
  };
  const button = $('#save');
  button.disabled = true;
  showError('');
  try {
    await authorize(id, profile, reuseKey);
    const info = await Qingyi.send({ type: 'saveProfile', ...values, profile, reuseKey });
    if (sources[id].base !== undefined) {
      prefs.profiles[id] = info;
      drafts[id] = info;
    }
    Object.assign(prefs, values);
    if (id === current) showSource();
    notify(info.hasKey ? '已加密保存' : '已保存');
  } catch (err) {
    showError(err.message);
  } finally {
    button.disabled = false;
  }
};

remove.onclick = async () => {
  if (!confirm('清除 ' + sources[current].name + ' 的模型和密钥？如正在使用该服务，将切换到 Google 翻译。')) return;
  const id = current;
  try {
    await Qingyi.send({ type: 'removeProfile', source: id });
    delete prefs.profiles[id];
    delete drafts[id];
    if (current === id) showSource();
    invalidate();
    notify('已清除');
  } catch (err) {
    showError(err.message);
  }
};

const invalidate = bindTranslator(async (text, target, id) => {
  const profile = fields();
  const reuseKey = canReuseKey() && !profile.key;
  await authorize(id, profile, reuseKey);
  return Qingyi.send({ type: 'testProfile', text, target, source: id, profile, reuseKey });
});

updateHints();
showSource();
