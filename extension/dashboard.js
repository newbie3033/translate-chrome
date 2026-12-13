import { $, icon } from './pages.js';
import { sources } from './providers.js';
import { formatCosts } from './usage.js';

const number = x => x.toLocaleString('zh-CN');
const tokens = row => row.input + row.output;
const compact = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
const clear = $('#clear');
let sequence = 0;

for (const node of document.querySelectorAll('[data-icon]')) node.append(icon(node.dataset.icon));

function write(parent, tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

function summary(totals) {
  $('#total').textContent = number(tokens(totals));
  $('#split').textContent = '输入 ' + number(totals.input) + '  ·  输出 ' + number(totals.output);
  const cost = $('#cost');
  const label = formatCosts(totals);
  cost.classList.toggle('long', label.length > 13 || label.includes('/'));
  cost.replaceChildren();
  for (const amount of label.split(' / ')) write(cost, 'span', amount);
  $('#costNote').textContent = totals.unpriced
    ? number(totals.unpriced) + ' 次未定价，未计入费用' : '按调用时的单价估算';
  $('#calls').textContent = number(totals.calls);
  $('#callNote').textContent = totals.estimated
    ? '其中 ' + number(totals.estimated) + ' 次含估算 Token' : '含设置页的翻译测试';
}

function chart(days) {
  const entries = Object.entries(days);
  const max = Math.max(0, ...Object.values(days).map(tokens));
  $('#trend').hidden = !max;
  const bars = $('#bars');
  bars.replaceChildren();
  if (!max) return;
  const sparse = entries.length > 10;
  const step = Math.ceil(entries.length / 7);
  entries.forEach(([date, row], index) => {
    const column = write(bars, 'div', '');
    column.className = 'column';
    column.title = date + ' · 输入 ' + number(row.input) + ' · 输出 ' + number(row.output);
    column.setAttribute('role', 'img');
    column.setAttribute('aria-label', column.title);
    const total = tokens(row);
    if (total) {
      if (!sparse) write(column, 'b', total >= 10000 ? compact.format(total) : number(total));
      const stack = write(column, 'div', '');
      stack.className = 'stack';
      stack.style.height = Math.max(2, total / max * 97) + 'px';
      write(stack, 'div', '').style.height = row.output / total * 100 + '%';
    }
    if (!sparse || index % step === 0) write(column, 'small', date.slice(5).replace('-', '/'));
  });
}

function table(rows) {
  const tbody = $('#rows');
  tbody.replaceChildren();
  $('#empty').hidden = rows.length !== 0;
  $('#count').textContent = rows.length + ' 项';
  for (const row of rows) {
    const tr = write(tbody, 'tr', '');
    const name = write(tr, 'td', sources[row.source]?.name || row.source);
    if (row.model) write(name, 'small', row.model);
    write(tr, 'td', number(row.calls));
    for (const count of [row.input, row.cached, row.output, tokens(row)]) {
      write(tr, 'td', row.model ? number(count) : '—');
    }
    if (row.estimated) write(tr.lastChild, 'small', row.estimated + ' 次含估算');
    const fee = write(tr, 'td', formatCosts(row));
    if (row.unpriced && row.unpriced < row.calls) write(fee, 'small', row.unpriced + ' 次未定价');
  }
}

async function refresh() {
  const id = ++sequence;
  try {
    const period = $('input[name=period]:checked').value;
    const data = await Qingyi.send({ type: 'usage', period });
    if (id !== sequence) return;
    summary(data.totals);
    chart(data.days);
    table(data.rows);
    $('#error').hidden = true;
    $('#report').hidden = false;
  } catch (error) {
    if (id !== sequence) return;
    $('#report').hidden = true;
    $('#error').textContent = error.message;
    $('#error').hidden = false;
  }
}

$('#settings').onclick = () => chrome.runtime.openOptionsPage();
$('#period').onchange = refresh;
clear.onclick = async () => {
  if (!confirm('清空所有日期的 API 用量和费用记录？此操作无法撤销，翻译源和密钥会保留。')) return;
  clear.disabled = true;
  try {
    await Qingyi.send({ type: 'clearUsage' });
    await refresh();
  } catch (error) {
    $('#error').textContent = error.message;
    $('#error').hidden = false;
  } finally {
    clear.disabled = false;
  }
};
chrome.storage.local.onChanged.addListener(changes => {
  if (changes.apiUsage) refresh();
});
window.addEventListener('focus', refresh);
refresh();
