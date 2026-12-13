// Standard text prices per million tokens. See README for sources and scope.
export function referenceRate(source, model, date = new Date(), thinking = false) {
  const rate = (currency, input, cached, output) => ({ currency, input, cached, output });
  if (source === 'ollama') return rate('CNY', 0, 0, 0);
  if (source === 'openai' && model === 'gpt-4.1-mini') return rate('USD', 0.4, 0.1, 1.6);
  if (source === 'gemini' && model === 'gemini-4-hydrogen') return rate('USD', 1.5, 0.075, 7.5);
  if (source === 'qwen' && model === 'qwen-plus') return rate('CNY', 0.8, 0.16, thinking ? 8 : 2);
  if (source === 'deepseek') {
    const beijing = new Date(date.getTime() + 8 * 3600000);
    const hour = beijing.getUTCHours();
    const weekday = beijing.getUTCDay();
    const peak = weekday >= 1 && weekday <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18));
    const multiplier = peak ? 2 : 1;
    if (model === 'deepseek-flash') return rate('CNY', multiplier, 0.02 * multiplier, 4 * multiplier);
    if (model === 'deepseek-v4-pro') return rate('CNY', 4.5 * multiplier, 0.15 * multiplier, 13.5 * multiplier);
  }
  return null;
}

export function validateRate(rate) {
  if (!rate) return null;
  const { currency, input, cached = input, output } = rate;
  if (!['CNY', 'USD'].includes(currency) ||
      ![input, cached, output].every(x => Number.isFinite(x) && x >= 0 && x <= 1e9)) {
    throw new Error('请填写有效的输入和输出单价，免费时填 0。');
  }
  return { currency, input, cached, output };
}

function count(...values) {
  for (const value of values) {
    const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    if (Number.isSafeInteger(n) && n >= 0) return n;
  }
}

function approximate(text) {
  // A rough fallback for compatible services without a usage object.
  const ascii = text.match(/[\x00-\x7f]/g)?.length ?? 0;
  return Math.ceil(ascii / 4 + (text.length - ascii));
}

export function tokenCounts(usage, messages, answer) {
  const u = usage || {};
  let input = count(u.prompt_tokens, u.input_tokens);
  let output = count(u.completion_tokens, u.output_tokens);
  let total = count(u.total_tokens);
  const hits = count(u.prompt_tokens_details?.cached_tokens, u.prompt_cache_hit_tokens,
    u.input_tokens_details?.cached_tokens, u.cached_tokens) ?? 0;
  const misses = count(u.prompt_cache_miss_tokens);
  if (input == null && misses != null) input = hits + misses;
  // Some proxies use all-zero placeholders even when the model returned text.
  if (answer && !input && !output && !total) input = output = total = undefined;
  if (total != null) {
    if (input == null && output <= total) input = total - output;
    if (output == null && input <= total) output = total - input;
  }
  const estimated = input == null || output == null;
  if (estimated) {
    const promptGuess = messages.reduce((sum, m) => sum + approximate(m.content) + 3, 3);
    const answerGuess = approximate(answer);
    if (total != null && input == null && output == null) {
      // Keep a reported total intact even if the prompt/completion split is missing.
      input = Math.min(total, Math.max(hits, Math.round(total * promptGuess / (promptGuess + answerGuess))));
      output = total - input;
    } else {
      input ??= Math.max(hits, promptGuess);
      output ??= answerGuess;
    }
  }
  return { input, output, cached: Math.min(input, hits), estimated };
}

export function localDay(date = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

function emptyTotals() {
  return { calls: 0, input: 0, output: 0, cached: 0, estimated: 0, unpriced: 0, costs: {} };
}

export function usageEntry(source, config, usage, messages, answer, date = new Date()) {
  const entry = { ...emptyTotals(), day: localDay(date), source, model: config?.model ?? '', calls: 1 };
  if (!config) return entry;
  const tokens = tokenCounts(usage, messages, answer);
  Object.assign(entry, tokens, { estimated: Number(tokens.estimated) });
  const thinking = usage?.completion_tokens_details?.reasoning_tokens > 0;
  const rate = config.rate ?? referenceRate(source, config.model, date, thinking);
  if (!rate) {
    entry.unpriced = 1;
  } else {
    // Cached tokens are a subset of input. Preserve small fractions until display.
    entry.costs[rate.currency] = ((tokens.input - tokens.cached) * rate.input
      + tokens.cached * rate.cached + tokens.output * rate.output) / 1e6;
  }
  return entry;
}

function add(target, entry) {
  for (const key of ['calls', 'input', 'output', 'cached', 'estimated', 'unpriced']) target[key] += entry[key];
  for (const [currency, amount] of Object.entries(entry.costs)) {
    target.costs[currency] = (target.costs[currency] ?? 0) + amount;
  }
}

function mergeRow(rows, entry) {
  let row = rows.find(item => item.source === entry.source && item.model === entry.model);
  if (!row) {
    row = { ...emptyTotals(), source: entry.source, model: entry.model };
    rows.push(row);
  }
  add(row, entry);
}

export function recordUsage(ledger, entry) {
  mergeRow(ledger[entry.day] ??= [], entry);
}

export function summarize(ledger, period, now = new Date()) {
  const today = localDay(now);
  const start = new Date(now);
  if (period === 'week') start.setDate(start.getDate() - 6);
  if (period === 'month') start.setDate(1);
  const first = period === 'all' ? '' : localDay(start);
  const totals = emptyTotals();
  const rows = [];
  const days = {};
  if (period === 'week' || period === 'month') {
    for (let date = start; localDay(date) <= today; date.setDate(date.getDate() + 1)) {
      days[localDay(date)] = emptyTotals();
    }
  }
  for (const [day, entries] of Object.entries(ledger)) {
    if (day < first || day > today) continue;
    for (const entry of entries) {
      add(totals, entry);
      if (days[day]) add(days[day], entry);
      mergeRow(rows, entry);
    }
  }
  rows.sort((a, b) => (b.input + b.output) - (a.input + a.output) || b.calls - a.calls);
  return { totals, rows, days };
}

export function formatCosts({ costs, unpriced, calls }) {
  const parts = Object.entries(costs).sort().map(([currency, value]) => {
    const symbol = currency === 'CNY' ? '¥' : '$';
    if (value > 0 && value < 1e-8) return '<' + symbol + '0.00000001';
    return symbol + value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 8 });
  });
  return parts.join(' / ') || (unpriced ? '未定价' : calls ? '免费' : '—');
}

export function usageLabel(entry) {
  const tokens = (entry.input + entry.output).toLocaleString('zh-CN');
  const cost = entry.unpriced ? '未定价' : '约 ' + formatCosts(entry);
  return (entry.estimated ? '估算 ' : '') + tokens + ' Token · ' + cost;
}
