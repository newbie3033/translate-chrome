// Only the extension worker reads this store. chrome.storage.local holds
// authenticated ciphertext, never the CryptoKey or an exported copy of it.
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const version = 1;

export function generateKey() {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('qingyi-vault', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('keys');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Writes are serialized in the worker. Use add, never overwrite an existing key.
// Wait for a durable IDB commit before writing ciphertext to extension storage.
async function deviceKey(create) {
  const db = await database();
  try {
    const saved = await new Promise((resolve, reject) => {
      const request = db.transaction('keys').objectStore('keys').get('profiles');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (saved) return saved;
    if (!create) throw new Error('Missing encryption key');
    const key = await generateKey();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('keys', 'readwrite', { durability: 'strict' });
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.objectStore('keys').add(key, 'profiles');
    });
    return key;
  } finally {
    db.close();
  }
}

function parameters(source, iv) {
  return {
    name: 'AES-GCM', iv, tagLength: 128,
    additionalData: encoder.encode('qingyi:profile:' + version + ':' + source),
  };
}

function toBase64(bytes) {
  let chars = '';
  for (const byte of bytes) chars += String.fromCharCode(byte);
  return btoa(chars);
}

function fromBase64(text) {
  return Uint8Array.from(atob(text), c => c.charCodeAt(0));
}

export async function seal(source, profile, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(JSON.stringify(profile));
  const ciphertext = await crypto.subtle.encrypt(parameters(source, iv), key, bytes);
  return { version, iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) };
}

export async function unseal(source, record, key) {
  if (record.version !== version) throw new Error('Unknown profile version');
  const iv = fromBase64(record.iv);
  if (iv.byteLength !== 12) throw new Error('Invalid IV');
  const bytes = await crypto.subtle.decrypt(parameters(source, iv), key, fromBase64(record.ciphertext));
  return JSON.parse(decoder.decode(bytes));
}

export async function encryptProfile(source, profile) {
  try {
    return await seal(source, profile, await deviceKey(true));
  } catch {
    throw new Error('本机加密失败，配置未保存。请检查浏览器存储后重试。');
  }
}

export async function decryptProfile(source, record) {
  try {
    return await unseal(source, record, await deviceKey(false));
  } catch {
    throw new Error('无法解密此配置，请在设置中重新填写并保存，或清除该配置。');
  }
}
