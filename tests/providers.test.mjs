import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLanguage, resolveTarget, validateProfile, translate, sources } from '../extension/providers.js';

globalThis.chrome = {
  permissions: { contains: async () => true },
  i18n: { detectLanguage: async () => ({ isReliable: false, languages: [{ language: 'ky', percentage: 100 }] }) },
};
const sample = { text: 'Hello world', target: 'smart', source: 'google' };
const custom = {
  ...sample, source: 'custom',
  profile: { base: 'https://example.org/models/v1/', model: 'model-a', key: 'test-key' },
};
const completion = content => Response.json({ choices: [{ message: { content } }] });

test('smart target recognizes CJK scripts, explicit targets win', () => {
  assert.equal(resolveTarget('如何使用 Chrome？', 'smart'), 'en');
  assert.equal(resolveTarget('你好，世界', 'smart'), 'en');
  assert.equal(resolveTarget('Hello, 世界 is a phrase.', 'smart'), 'zh-CN');
  assert.equal(resolveTarget('今日は晴れです。', 'smart'), 'zh-CN');
  assert.equal(resolveTarget('你好', 'ja'), 'ja');
  assert.throws(() => resolveTarget('Hello', '__proto__'));
});

test('unreliable short English detection falls back to English', async t => {
  assert.equal(await detectLanguage('Hello world'), 'en');
  assert.equal(await detectLanguage('안녕'), 'ko');
  t.mock.method(chrome.i18n, 'detectLanguage', async () => ({ isReliable: true, languages: [{ language: 'fr' }] }));
  assert.equal(await detectLanguage('La rivière traverse la vallée.'), 'fr');
});

test('base URLs and full endpoints preserve paths and query parameters', () => {
  for (const base of ['https://example.org/models/v1', 'https://example.org/models/v1/chat/completions/']) {
    const result = validateProfile('custom', { base: base + '?version=1', model: 'demo' });
    assert.equal(result.endpoint, 'https://example.org/models/v1/chat/completions?version=1');
    assert.equal(result.origin, 'https://example.org/*');
  }
  const local = validateProfile('custom', { base: 'http://127.0.0.1:8000/v1', model: 'demo' });
  assert.equal(local.origin, 'http://127.0.0.1/*');
  assert.equal(local.endpoint, 'http://127.0.0.1:8000/v1/chat/completions');
});

test('invalid URLs, missing credentials and unknown services are rejected', () => {
  for (const base of ['http://remote.example/v1', 'http://localhost.example', 'file:///tmp', 'https://user:pass@example.org', 'wrong']) {
    assert.throws(() => validateProfile('custom', { base, model: 'demo' }));
  }
  assert.throws(() => validateProfile('custom', { base: 'https://example.org' }), /模型名称/);
  assert.throws(() => validateProfile('openai'), /密钥/);
  assert.throws(() => validateProfile('toString'), /翻译源/);
  assert.equal(validateProfile('ollama').key, '');
});

test('custom endpoint receives only translation messages and optional bearer credentials', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => completion('你好世界'));
  assert.deepEqual(await translate(custom), { target: 'zh-CN', text: '你好世界' });
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://example.org/models/v1/chat/completions');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer test-key');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.redirect, 'error');
  const body = JSON.parse(init.body);
  assert.equal(body.model, 'model-a');
  assert.equal(body.messages.length, 2);
  assert.deepEqual(body.messages[1], { role: 'user', content: sample.text });
  assert.match(body.messages[0].content, /简体中文/);
  assert.ok(!init.body.includes('test-key'));
  await translate({ ...custom, profile: { ...custom.profile, key: '' } });
  assert.ok(!('Authorization' in fetch.mock.calls[1].arguments[1].headers));
});

test('presets lock the host and support model overrides', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => completion([{ type: 'text', text: '翻译' }]));
  for (const source of ['deepseek', 'qwen', 'openai', 'gemini', 'ollama']) {
    const profile = { ...custom.profile, model: 'new-model' };
    assert.equal((await translate({ ...custom, source, profile })).text, '翻译');
    const [url, init] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url, sources[source].base + '/chat/completions');
    assert.equal(JSON.parse(init.body).model, 'new-model');
  }
});

test('Google translation preserves punctuation, paragraphs and escaped input', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([[['你好！\n'], ['世界。']]]));
  const text = 'Hi!\nWorld. & ? #';
  assert.equal((await translate({ ...sample, text })).text, '你好！\n世界。');
  const url = new URL(fetch.mock.calls[0].arguments[0]);
  assert.equal(url.searchParams.get('q'), text);
  assert.equal(url.searchParams.get('tl'), 'zh-CN');
});

test('MyMemory checks byte length before sending and handles quota warnings', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    responseData: { translatedText: '你好' }, responseStatus: '200', quotaFinished: false,
  }));
  const input = { ...sample, source: 'memory' };
  await assert.rejects(translate({ ...input, text: '译'.repeat(167) }), /500 字节/);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await translate(input)).text, '你好');
  assert.equal(new URL(fetch.mock.calls[0].arguments[0]).searchParams.get('langpair'), 'en|zh-CN');
  fetch.mock.mockImplementation(async () => Response.json({ quotaFinished: true }));
  await assert.rejects(translate(input), /额度/);
});

test('local translation, invalid input and denied permissions never contact a server', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected fetch'); });
  assert.deepEqual(await translate({ ...sample, source: 'browser' }), { sourceLanguage: 'en', target: 'zh-CN' });
  t.mock.method(chrome.permissions, 'contains', async () => false);
  await assert.rejects(translate(custom), /权限/);
  await assert.rejects(translate({ ...sample, text: '  ' }), /输入/);
  await assert.rejects(translate({ ...sample, text: 'A'.repeat(5001) }), /5000/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('errors are actionable, never include remote bodies and never fall back silently', async t => {
  const fetch = t.mock.method(globalThis, 'fetch');
  for (const [response, message] of [
    [new Response('test-key', { status: 401 }), /密钥/],
    [new Response('', { status: 429 }), /额度/],
    [new Response('<html>'), /JSON/],
    [Response.json({ choices: [] }), /有效译文/],
  ]) {
    fetch.mock.mockImplementation(async () => response);
    await assert.rejects(translate(custom), e => message.test(e.message) && !e.message.includes('test-key'));
  }
  assert.equal(fetch.mock.callCount(), 4);
});
