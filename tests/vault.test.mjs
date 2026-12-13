import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKey, seal, unseal } from '../extension/vault.js';

const profile = {
  base: 'https://example.com/v1?token=test-query-token',
  model: '翻译模型', key: 'test-secret-key',
};

test('profile keys are non-exportable AES-256-GCM keys', async () => {
  const key = await generateKey();
  assert.equal(key.algorithm.name, 'AES-GCM');
  assert.equal(key.algorithm.length, 256);
  assert.equal(key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', key));
});

test('the entire profile is encrypted with a fresh 96-bit IV per save', async () => {
  const key = await generateKey();
  const a = await seal('custom', profile, key);
  const b = await seal('custom', profile, key);
  assert.equal(atob(a.iv).length, 12);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.deepEqual(Object.keys(a).sort(), ['ciphertext', 'iv', 'version']);
  assert.ok(!JSON.stringify(a).includes(profile.key));
  assert.deepEqual(await unseal('custom', JSON.parse(JSON.stringify(a)), key), profile);
});

test('authentication rejects provider substitution, altered data, and wrong keys', async () => {
  const key = await generateKey();
  const record = await seal('custom', profile, key);
  await assert.rejects(unseal('openai', record, key));
  await assert.rejects(unseal('custom', record, await generateKey()));
  await assert.rejects(unseal('custom', { ...record, version: 0 }, key));
  for (const field of ['iv', 'ciphertext']) {
    const changed = Buffer.from(record[field], 'base64');
    changed[0] ^= 1;
    await assert.rejects(unseal('custom', { ...record, [field]: changed.toString('base64') }, key));
  }
});
