import { defaults, languages, sources, translate, validateProfile } from './providers.js';
import { decryptProfile, encryptProfile } from './vault.js';
import { recordUsage, summarize, usageLabel } from './usage.js';

const restricted = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
const optionsURL = chrome.runtime.getURL('options.html');
const popupURL = chrome.runtime.getURL('popup.html');
const usageURL = chrome.runtime.getURL('usage.html');
const publicMessages = ['prefs', 'translate', 'options'];

// Serialize read-modify-write operations across parallel requests and tabs.
let pending = Promise.resolve();
function serialize(task) {
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}

async function storedProfiles() {
  const { profiles } = await chrome.storage.local.get({ profiles: {} });
  return profiles;
}

async function readLedger() {
  const { apiUsage } = await chrome.storage.local.get('apiUsage');
  if (!apiUsage) return {};
  try {
    return await decryptProfile('usage', apiUsage);
  } catch {
    throw new Error('无法解密用量记录。清空统计后可重新开始记录。');
  }
}

async function trackedTranslation(args) {
  let entry, result;
  try {
    result = await translate(args, value => { entry = value; });
  } finally {
    if (entry) {
      try {
        await serialize(async () => {
          const ledger = await readLedger();
          recordUsage(ledger, entry);
          await chrome.storage.local.set({ apiUsage: await encryptProfile('usage', ledger) });
        });
        if (result && entry.model) result.meter = usageLabel(entry);
      } catch {
        // A statistics storage problem must not lose the translation or retry a paid call.
        if (result) result.meter = '本次用量未能保存';
      }
    }
  }
  return result;
}

async function describeProfiles(details) {
  const profiles = await storedProfiles();
  for (const [id, record] of Object.entries(profiles)) {
    if (!details) {
      profiles[id] = {};
      continue;
    }
    try {
      const { base, model, key, rate } = await decryptProfile(id, record);
      profiles[id] = { base, model, rate, hasKey: Boolean(key) };
    } catch {
      // Allow replacing or deleting a damaged record without losing the others.
      profiles[id] = { unreadable: true };
    }
  }
  return { profiles };
}

async function formProfile(message, profiles) {
  const { source, profile, reuseKey } = message;
  const config = validateProfile(source, profile, { hasSavedKey: reuseKey });
  if (!config) return;
  const values = { base: config.base, model: config.model, key: config.key, rate: config.rate };
  if (reuseKey && !values.key) {
    const saved = await decryptProfile(source, profiles[source]);
    if (new URL(saved.base).href !== values.base || !saved.key) {
      throw new Error('接口或密钥已更改，请重新填写密钥。');
    }
    values.key = saved.key;
  }
  validateProfile(source, values);
  return values;
}

async function update(message) {
  const { source } = message;
  if (!Object.hasOwn(sources, source)) throw new Error('翻译源无效。');
  const profiles = await storedProfiles();
  if (message.type === 'removeProfile') {
    delete profiles[source];
    const active = await chrome.storage.local.get({ source: defaults.source });
    const values = active.source === source ? { profiles, source: defaults.source } : { profiles };
    await chrome.storage.local.set(values);
    return {};
  }
  const { enabled, mode, target } = message;
  const values = { enabled, mode, target, source };
  const profile = await formProfile(message, profiles);
  if (profile) {
    profiles[source] = await encryptProfile(source, profile);
    values.profiles = profiles;
  }
  await chrome.storage.local.set(values);
  return profile ? { base: profile.base, model: profile.model, rate: profile.rate, hasKey: Boolean(profile.key) } : {};
}

async function handle(message, sender) {
  await restricted;
  if (message.type === 'options') {
    await chrome.runtime.openOptionsPage();
    return {};
  }
  if (message.type === 'usage') {
    return serialize(async () => summarize(await readLedger(), message.period));
  }
  if (message.type === 'clearUsage') {
    return serialize(async () => {
      await chrome.storage.local.remove('apiUsage');
      return {};
    });
  }
  if (message.type === 'profiles') return serialize(() => describeProfiles(sender.url === optionsURL));
  if (message.type === 'saveProfile' || message.type === 'removeProfile') {
    return serialize(() => update(message));
  }
  if (message.type === 'testProfile') {
    const profile = await formProfile(message, await storedProfiles());
    return trackedTranslation({ text: message.text, target: message.target, source: message.source, profile });
  }
  const prefs = await chrome.storage.local.get(defaults);
  if (message.type === 'prefs') {
    return { ...prefs, languages, provider: sources[prefs.source].name };
  }
  if (!prefs.enabled && sender.url !== popupURL) throw new Error('划词翻译已关闭。');
  if (message.source !== prefs.source) throw new Error('翻译源已更改，请重新选择文字。');
  let profile;
  if (sources[prefs.source].base !== undefined) {
    await pending;
    const record = (await storedProfiles())[prefs.source];
    profile = await decryptProfile(prefs.source, record);
  }
  return trackedTranslation({ text: message.text, target: message.target, source: prefs.source, profile });
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const type = message?.type;
  const permitted = publicMessages.includes(type)
    || (sender.url === usageURL && ['usage', 'clearUsage'].includes(type))
    || (type === 'profiles' && [popupURL, optionsURL].includes(sender.url))
    || (sender.url === optionsURL && ['saveProfile', 'removeProfile', 'testProfile'].includes(type));
  if (!permitted) return;
  handle(message, sender).then(reply, error => reply({ error: error.message }));
  return true;
});
