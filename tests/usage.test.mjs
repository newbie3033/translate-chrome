import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCosts, localDay, recordUsage, referenceRate, summarize,
  tokenCounts, usageEntry, usageLabel, validateRate } from '../extension/usage.js';
import { translate } from '../extension/providers.js';

const input = [{ role: 'system', content: '翻译' }, { role: 'user', content: 'Hello world!' }];
const output = '你好世界！';
const rates = { currency: 'CNY', input: 2, cached: 0.4, output: 5 };
const sample = { model: 'my-model', rate: rates };
const usage = { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140,
  prompt_tokens_details: { cached_tokens: 25 }, completion_tokens_details: { reasoning_tokens: 10 } };
const entry = (config = sample, date) => usageEntry('custom', config, usage, input, output, date);

test('reported usage includes cached and reasoning tokens without double counting', () => {
  const item = entry();
  assert.equal(item.input, 100);
  assert.equal(item.output, 40);
  assert.equal(item.cached, 25);
  assert.equal(item.estimated, 0);
  assert.equal(item.costs.CNY, 0.00036);
  assert.equal(usageLabel(item), '140 Token · 约 ¥0.00036');
  assert.ok(!JSON.stringify(item).includes('Hello'));
  assert.ok(!JSON.stringify(item).includes(output));
});

test('partial and missing usage preserve reported totals and identify estimation', () => {
  const counts = u => tokenCounts(u, input, output);
  assert.deepEqual(counts({ input_tokens: 5, total_tokens: 9 }), { input: 5, output: 4, cached: 0, estimated: false });
  assert.deepEqual(counts({ prompt_cache_hit_tokens: 25, prompt_cache_miss_tokens: 75, completion_tokens: 40 }),
    { input: 100, output: 40, cached: 25, estimated: false });
  assert.equal(counts({ ...usage, prompt_tokens_details: { cached_tokens: 555 } }).cached, 100);
  assert.equal(counts({ prompt_tokens: '77', completion_tokens: '10' }).input, 77);
  assert.ok(counts({ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }).estimated);
  const partial = counts({ total_tokens: 123 });
  assert.equal(partial.input + partial.output, 123);
  assert.ok(partial.estimated);
  const missing = counts(null);
  assert.ok(missing.estimated && missing.input > 0 && missing.output > 0);
  assert.match(usageLabel(usageEntry('custom', sample, null, input, output)), /估算/);
});

test('pricing distinguishes zero, missing rates and different currencies', () => {
  assert.equal(formatCosts(entry({ model: 'unknown' })), '未定价');
  assert.equal(formatCosts(usageEntry('memory')), '免费');
  assert.equal(formatCosts(usageEntry('ollama', { model: 'local' }, usage, input, output)), '¥0.00');
  assert.equal(formatCosts({ costs: { USD: 0.0000000003 } }), '<$0.00000001');
  assert.deepEqual(validateRate({ currency: 'USD', input: 0, output: 1 }), { currency: 'USD', input: 0, cached: 0, output: 1 });
  for (const rate of [{ ...rates, input: -1 }, { ...rates, output: Infinity }, { ...rates, currency: 'XXX' }, { ...rates, input: null }]) {
    assert.throws(() => validateRate(rate), /单价/);
  }
});

test('reference pricing respects model identity, time of day and reasoning', () => {
  assert.equal(referenceRate('custom', 'gpt-4.1-mini'), null);
  assert.equal(referenceRate('openai', 'another-model'), null);
  assert.equal(referenceRate('openai', 'gpt-4.1-mini').cached, 0.1);
  assert.equal(referenceRate('qwen', 'qwen-plus', new Date(), true).output, 8);
  assert.equal(referenceRate('deepseek', 'deepseek-flash', new Date('2026-12-07T01:00:00Z')).input, 2);
  assert.equal(referenceRate('deepseek', 'deepseek-flash', new Date('2026-12-07T04:00:00Z')).input, 1);
  assert.equal(referenceRate('deepseek', 'deepseek-flash', new Date('2026-12-12T01:00:00Z')).input, 1);
});

test('day buckets handle month/year boundaries and retain costs at call time', () => {
  const now = new Date(2026, 0, 2, 10);
  const ledger = {};
  for (const row of [
    entry(sample, now),
    entry({ ...sample, rate: { ...rates, output: 10 } }, now),
    entry({ ...sample, rate: { ...rates, currency: 'USD' } }, new Date(2026, 0, 1)),
    entry({ model: 'no-price' }, new Date(2025, 11, 27)),
    usageEntry('google', null, null, null, null, new Date(2025, 11, 26)),
  ]) recordUsage(ledger, row);
  assert.equal(localDay(now), '2026-01-02');
  assert.equal(ledger['2026-01-02'].length, 1);
  assert.equal(summarize(ledger, 'today', now).totals.calls, 2);
  assert.equal(summarize(ledger, 'month', now).totals.calls, 3);
  const week = summarize(ledger, 'week', now);
  assert.equal(Object.keys(week.days).length, 7);
  assert.equal(week.totals.calls, 4);
  assert.equal(week.totals.unpriced, 1);
  assert.equal(week.rows.length, 2);
  assert.equal(formatCosts(week.totals), '¥0.00092 / $0.00036');
  assert.equal(summarize(ledger, 'all', now).totals.calls, 5);
});

test('only network calls are metered, including truncated responses with usage', async t => {
  globalThis.chrome = { permissions: { contains: async () => true } };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    usage, choices: [{ message: { content: output }, finish_reason: 'length' }],
  }));
  const events = [];
  const meter = event => events.push(event);
  const args = { source: 'custom', target: 'smart', profile: { ...sample, base: 'https://example.com/v1' }, text: 'Hi' };
  await assert.rejects(translate(args, meter), /长度/);
  assert.equal(events.length, 1);
  assert.equal(events[0].costs.CNY, 0.00036);
  fetch.mock.mockImplementation(async () => new Response('', { status: 429 }));
  await assert.rejects(translate(args, meter), /额度/);
  await translate({ source: 'memory', target: 'zh-CN', text: '你好' }, meter);
  await translate({ source: 'browser', target: 'en', text: '你好' }, meter);
  assert.equal(events.length, 1);
  fetch.mock.mockImplementation(async () => Response.json([[[output]]]));
  await translate({ source: 'google', target: 'smart', text: 'Hi' }, meter);
  assert.equal(events[1].calls, 1);
  assert.equal(events[1].input, 0);
});
