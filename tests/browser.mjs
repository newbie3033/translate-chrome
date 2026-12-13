// Run from the repository root with Node 22+ and Chrome installed.
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const profile = mkdtempSync(join(tmpdir(), 'qingyi-smoke-'));
// Headless Chrome cannot display the optional-host approval dialog. Give the
// test copy access to the fixture server only. The packaged manifest stays intact.
const path = join(profile, 'fixture');
cpSync(resolve(process.env.EXTENSION_DIR || 'extension'), path, { recursive: true });
const manifestPath = join(path, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.optional_host_permissions = manifest.optional_host_permissions.filter(h => h !== 'http://127.0.0.1/*');
manifest.host_permissions.push('http://127.0.0.1/*');
writeFileSync(manifestPath, JSON.stringify(manifest));
const requests = [];
const server = createServer(async (req, res) => {
  if (req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    requests.push({ url: req.url, auth: req.headers.authorization, body });
    const original = body.messages.at(-1).content;
    if (original.includes('slow')) await wait(1100);
    const answer = original.startsWith('你好') ? 'Hello' : '山那边，一条静静的河流蜿蜒而过。';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const usage = { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140,
      prompt_tokens_details: { cached_tokens: 25 } };
    res.end(JSON.stringify({ usage: body.model === 'no-price' ? undefined : usage,
      choices: [{ message: { content: answer } }] }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>
    * {font:20px/1.8 Georgia,serif} body {margin:80px;background:#fcfbf6;color:#282a26}
    p {width:max-content} input {width:420px} h1 {font-size:36px}
    ::selection {background:#b4e4dc}
  </style><h1>The valley</h1><p id="sample">Beyond the mountains, a quiet river flows.</p>
    <p id="other">你好，世界</p><p id="slow">A slow request</p>
    <input value="This is an input field"><p contenteditable="true" id="editable">Editable text</p>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const local = 'http://127.0.0.1:' + server.address().port;
const pending = new Map();
const exceptions = [];
let chrome, id = 0;

function launch() {
  chrome = spawn(process.env.CHROME || 'google-chrome', [
    '--headless', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--enable-unsafe-extension-debugging', '--remote-debugging-pipe',
    '--enable-automation', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'] });
  let buffer = '';
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) >= 0) {
      const event = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      if (event.method === 'Runtime.exceptionThrown') exceptions.push(event.params.exceptionDetails);
      pending.get(event.id)?.(event);
      pending.delete(event.id);
    }
  });
}

async function shutdown() {
  const closed = new Promise(resolve => chrome.once('exit', resolve));
  await send('Browser.close').catch(() => {});
  await closed;
}

function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const serial = ++id;
    const timer = setTimeout(() => reject(new Error('Timed out: ' + method)), 10000);
    pending.set(serial, message => {
      clearTimeout(timer);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    });
    chrome.stdio[3].write(JSON.stringify({ method, params, id: serial, sessionId }) + '\0');
  });
}

async function tab(url, width = 1100, height = 840) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const command = (name, params) => send(name, params, sessionId);
  await command('Runtime.enable');
  await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const { errorText } = await command('Page.navigate', { url });
  if (errorText) throw new Error('Navigation failed for ' + url + ': ' + errorText);
  const evaluate = async expression => {
    const response = await command('Runtime.evaluate', { expression, userGesture: true, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
    return response.result.value;
  };
  const waitFor = async expression => {
    const deadline = Date.now() + 10000;
    do {
      if (await evaluate('Boolean(' + expression + ')')) return;
      await wait(50);
    } while (Date.now() < deadline);
    throw new Error('Timed out waiting for ' + expression + ' on ' + url);
  };
  // Page load can finish before the extension receives its first worker response.
  await waitFor("location.href === " + JSON.stringify(new URL(url).href) + " && document.readyState === 'complete'");
  if (url.endsWith('/usage.html')) {
    await waitFor('document.querySelector("#report:not([hidden]), #error:not([hidden])")');
    assert.equal(await evaluate('document.querySelector("#error").textContent'), '');
  } else if (url.startsWith('chrome-extension://')) {
    await waitFor('document.querySelector("#translate")?.onclick');
  }
  const shot = async (name, clip) => {
    if (!process.env.SHOTS) return;
    const { data } = await command('Page.captureScreenshot', { captureBeyondViewport: true, clip });
    writeFileSync(join(process.env.SHOTS, 'qingyi-' + name + '.png'), Buffer.from(data, 'base64'));
  };
  const mouse = (type, x, y, clickCount = 1) => command('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount });
  const click = async (x, y) => {
    await mouse('mousePressed', x, y);
    await mouse('mouseReleased', x, y);
    await wait(200);
  };
  const select = async (selector, { pastEnd = 0, reverse = false, settle = 250 } = {}) => {
    const { x, y, right, height } = await evaluate('document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect().toJSON()');
    const mid = y + height / 2;
    const start = reverse ? right - 1 : x + 1;
    const end = reverse ? x + 1 : right - 1 + pastEnd;
    await mouse('mousePressed', start, mid);
    await mouse('mouseMoved', start + (reverse ? -5 : 5), mid);
    await mouse('mouseMoved', end, mid);
    await mouse('mouseReleased', end, mid);
    await wait(settle);
  };
  return { command, evaluate, waitFor, shot, select, click, mouse };
}

launch();
try {
  const { id } = await send('Extensions.loadUnpacked', { path });
  const url = 'chrome-extension://' + id + '/';
  console.log('Loaded extension', id);
  const options = await tab(url + 'options.html');
  const run = options.evaluate;
  await options.shot('options');
  assert.equal(await run('document.querySelector("#version").textContent'), 'v' + manifest.version);
  assert.equal(await run('document.querySelector("#source").value'), 'google');
  const popup = await tab(url + 'popup.html', 364, 560);
  await popup.shot('popup', { x: 0, y: 0, width: 364, height: await popup.evaluate('document.body.offsetHeight'), scale: 1 });
  assert.equal(await popup.evaluate('document.querySelector("#target").value'), 'smart');
  assert.equal(await popup.evaluate('document.querySelector(".usage-link").href'), url + 'usage.html');
  const dashboard = await tab(url + 'usage.html', 1150, 900);
  const report = dashboard.evaluate;
  assert.equal(await report('document.querySelector("#empty").hidden'), false);
  const stats = () => report("chrome.runtime.sendMessage({ type: 'usage', period: 'all' })");

  await options.command('Page.bringToFront');
  await run(`document.querySelector('#source').value = 'custom';
    document.querySelector('#source').dispatchEvent(new Event('change'));
    document.querySelector('#base').value = '${local}/v1';
    document.querySelector('#model').value = 'local-test';
    document.querySelector('#key').value = 'test-only';
    document.querySelector('#useRate').click();
    document.querySelector('#inputRate').value = '2';
    document.querySelector('#cachedRate').value = '0.4';
    document.querySelector('#outputRate').value = '5';
    document.querySelector('#translate').click();`);
  await options.waitFor('!document.querySelector("#translate").disabled');
  await options.shot('custom');
  console.log('Test request:', await run('document.querySelector(".output").innerText'), 'requests:', requests.length);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/v1/chat/completions');
  assert.equal(requests[0].auth, 'Bearer test-only');
  assert.equal(requests[0].body.model, 'local-test');
  assert.ok(await run('document.querySelector("#result").innerText.includes("山那边")'));
  assert.equal(await run('document.querySelector(".meter").innerText'), '140 Token · 约 ¥0.00036');
  assert.equal((await stats()).totals.calls, 1);
  await dashboard.waitFor('document.querySelector("#total").textContent === "140"');
  await run("document.querySelector('#save').click()");
  await options.waitFor('!document.querySelector("#save").disabled');
  assert.equal(await run("(async()=> (await chrome.storage.local.get('source')).source)()"), 'custom');
  const storage = await run('chrome.storage.local.get(null)');
  const encrypted = storage.profiles.custom;
  assert.ok(!JSON.stringify(storage).includes('test-only'));
  assert.ok(!JSON.stringify(storage).includes(local));
  assert.ok(!JSON.stringify(storage).includes('local-test'));
  assert.ok(storage.apiUsage.ciphertext);
  assert.deepEqual(Object.keys(encrypted).sort(), ['ciphertext', 'iv', 'version']);
  assert.equal(await run("document.querySelector('#key').value"), '');
  assert.match(await run("document.querySelector('#key').placeholder"), /已加密/);
  await run("document.querySelector('#save').click()");
  await options.waitFor('!document.querySelector("#save").disabled');
  const storedAgain = await run("(async()=> (await chrome.storage.local.get('profiles')).profiles.custom)()");
  assert.notEqual(storedAgain.iv, encrypted.iv);
  assert.notEqual(storedAgain.ciphertext, encrypted.ciphertext);
  const prefs = await run("chrome.runtime.sendMessage({ type: 'prefs' })");
  assert.equal(prefs.provider, '自定义接口');
  assert.ok(!JSON.stringify(prefs).includes('test-only'), 'Credentials must stay out of content scripts');
  assert.equal(prefs.profiles, undefined);
  await run(`document.querySelector('#base').value = 'https://example.org/v1';
    document.querySelector('#base').dispatchEvent(new Event('input'));`);
  assert.equal(await run("document.querySelector('#key').value"), '', 'Changing hosts clears credentials');

  const page = await tab(local);
  const visible = async label => (await page.command('Accessibility.getFullAXTree')).nodes
    .some(node => node.name?.value === label);
  const host = 'document.querySelector("html > div[translate=no]")';
  const bounds = () => page.evaluate(host + '?.getBoundingClientRect().toJSON()');
  const sampleRect = await page.evaluate('document.querySelector("#sample").getBoundingClientRect().toJSON()');
  await page.select('#sample', { pastEnd: 100, settle: 100 });
  const beyond = await bounds();
  assert.ok(beyond && Math.abs(beyond.x - sampleRect.right) < 3, 'Anchor to selected text past the end of a line');
  await page.click(30, 45);
  await page.select('#sample', { reverse: true, settle: 100 });
  assert.ok(Math.abs((await bounds()).x - sampleRect.left) < 3, 'Backward selection follows the left edge');
  await page.click(30, 45);
  const wordX = sampleRect.left + 15;
  const wordY = sampleRect.y + sampleRect.height / 2;
  await page.mouse('mousePressed', wordX, wordY, 2);
  await page.mouse('mouseReleased', wordX, wordY, 2);
  await wait(100);
  assert.equal(await page.evaluate('getSelection().toString().trim()'), 'Beyond');
  assert.equal((await bounds())?.width, 12, 'Double click shows a compact trigger');
  await page.click(30, 45);
  await page.evaluate('document.body.style.height = "200vh"');
  await page.select('#sample', { settle: 0 });
  await page.evaluate('scrollBy(0, 4)');
  await wait(150);
  const scrolled = await bounds();
  assert.ok(scrolled, 'Scrolling while a selection settles must not cancel the trigger');
  await page.evaluate('scrollBy(0, 12)');
  await wait(90);
  assert.equal((await bounds())?.y, scrolled.y - 12, 'A visible trigger follows the selected line');
  await page.evaluate('scrollTo(0, 0)');
  await page.click(30, 45);

  const delaySelection = () => page.evaluate(`document.querySelector('#sample').addEventListener('mouseup', () => {
    const selection = getSelection();
    const range = selection.getRangeAt(0).cloneRange();
    selection.removeAllRanges();
    setTimeout(() => selection.addRange(range), 180);
  }, { once: true })`);
  await delaySelection();
  await page.select('#sample', { settle: 340 });
  assert.equal((await bounds())?.width, 12, 'Pick up a delayed final selection');
  await page.evaluate(`getSelection().setBaseAndExtent(document.querySelector('#sample').firstChild, 0,
    document.querySelector('#sample').firstChild, 6)`);
  await wait(100);
  assert.ok((await bounds()).x < sampleRect.right - 100, 'Move to a corrected word boundary');
  await page.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' });
  assert.equal(await bounds(), undefined);
  await page.click(30, 45);
  await page.select('#editable');
  assert.equal(await bounds(), undefined);
  await page.select('input');
  assert.equal(await bounds(), undefined);
  await page.select('#other', { settle: 0 });
  await page.select('#sample', { settle: 100 });
  await page.shot('trigger', { x: 35, y: 46, width: 515, height: 182, scale: 1 });
  const trigger = await bounds();
  assert.equal(trigger?.width, 12);
  assert.equal(trigger?.height, 12);
  const dotFrame = async () => (await page.command('Page.captureScreenshot', {
    clip: { x: Math.round(trigger.x), y: Math.round(trigger.y), width: 12, height: 12, scale: 1 },
  })).data;
  for (const value of ['no-preference', 'reduce']) {
    await page.command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
    await wait(80);
    const first = await dotFrame();
    await wait(220);
    assert.equal(first === await dotFrame(), value === 'reduce', 'Gradient animation follows motion preferences');
  }
  await page.command('Emulation.setEmulatedMedia', { features: [] });
  assert.equal(requests.length, 1, 'No text should be sent before clicking');
  // Click just outside the visible mark, inside the larger transparent hit area.
  await page.click(trigger.x + 15, trigger.y + 15);
  await page.shot('result');
  assert.equal((await bounds())?.width, 344);
  assert.ok(await visible('山那边，一条静静的河流蜿蜒而过。'));
  assert.ok(await visible('140 Token · 约 ¥0.00036'));
  const box = await bounds();
  await page.click(box.right - 60, box.y + 24);
  await page.click(35, 50);
  assert.ok(await bounds(), 'Pinned translation stays open on outside clicks');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].auth, 'Bearer test-only');
  assert.equal(requests[1].body.messages.at(-1).content, 'Beyond the mountains, a quiet river flows.');
  await page.command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' });
  assert.equal(await bounds(), undefined);
  await popup.evaluate(`document.querySelector('input[value="auto"]').click()`);
  await wait(90);
  await page.click(30, 45);
  await delaySelection();
  await page.select('#sample', { settle: 340 });
  assert.equal(requests.length, 2, 'A delayed script selection must not trigger automatic translation');
  console.log('Trigger placement, timing, scrolling, double-click and hit area checks passed.');
  await page.select('#other');
  assert.equal(requests.length, 3);
  assert.ok(requests[2].body.messages[0].content.includes('英语'));
  await page.select('#editable');
  await page.select('input');
  assert.equal(requests.length, 3);
  await page.select('#slow');
  await page.select('#other');
  await wait(1000);
  assert.equal(requests.length, 5);
  assert.ok(await visible('Hello'), 'A late response must not replace a newer result');

  await popup.evaluate("document.querySelector('#enabled').click()");
  await wait(100);
  await page.select('#sample');
  assert.equal(await bounds(), undefined);
  assert.equal(requests.length, 5);

  const manual = await tab(url + 'popup.html', 364, 600);
  await manual.evaluate(`document.querySelector('#original').value = 'Hello';
    document.querySelector('#translate').click()`);
  await manual.waitFor('!document.querySelector("#translate").disabled');
  assert.ok(await manual.evaluate('document.querySelector("#result").innerText.includes("山那边")'));
  assert.equal(requests.length, 6, 'Manual translation works with selection disabled');
  await manual.shot('manual');
  console.log('Selection, pinning, privacy, latest response and manual translation checks passed.');

  await shutdown();
  launch();
  const reloaded = await send('Extensions.loadUnpacked', { path });
  assert.equal(reloaded.id, id);
  const restarted = await tab(url + 'options.html');
  const after = restarted.evaluate;
  const restored = await after('chrome.storage.local.get(null)');
  assert.deepEqual(restored.profiles.custom, storedAgain);
  const metadata = await after("chrome.runtime.sendMessage({ type: 'profiles' })");
  assert.ok(metadata.profiles.custom.hasKey);
  assert.ok(!JSON.stringify(metadata).includes('test-only'));
  assert.equal(await after("document.querySelector('#key').value"), '');
  assert.equal(await after("document.querySelector('#inputRate').value"), '2');
  await after("document.querySelector('#translate').click()");
  await restarted.waitFor('!document.querySelector("#translate").disabled');
  assert.equal(requests.length, 7);
  assert.equal(requests.at(-1).auth, 'Bearer test-only');
  await restarted.shot('encrypted');
  console.log('Encrypted storage and restart checks passed.');
  const statsPage = await tab(url + 'usage.html', 1150, 900);
  const getUsage = () => statsPage.evaluate("chrome.runtime.sendMessage({type:'usage', period:'today'})");
  const saved = await getUsage();
  assert.equal(saved.totals.calls, 7);
  assert.equal(saved.totals.input, 700);
  assert.equal(saved.totals.cached, 175);
  assert.equal(saved.totals.output, 280);
  assert.equal(saved.rows[0].model, 'local-test');
  assert.equal(await statsPage.evaluate('document.querySelector("#cost").textContent'), '¥0.00252');
  await statsPage.shot('usage');
  await statsPage.evaluate("document.querySelector('input[value=today]').click()");
  await wait(100);
  assert.equal(await statsPage.evaluate('document.querySelector("#trend").hidden'), true);

  const changed = await after(`chrome.runtime.sendMessage({
    type:'testProfile', source:'custom', profile:{base:'${local}/different',model:'test'},
    text:'Hello', target:'smart', reuseKey:true })`);
  assert.match(changed.error, /重新填写/);
  await after(`(async () => {
    const {profiles} = await chrome.storage.local.get('profiles');
    const data = profiles.custom.ciphertext;
    profiles.custom.ciphertext = (data.startsWith('A') ? 'B' : 'A') + data.slice(1);
    await chrome.storage.local.set({profiles});
    document.querySelector('#translate').click();
  })()`);
  await restarted.waitFor('!document.querySelector("#translate").disabled');
  assert.match(await after("document.querySelector('#result').innerText"), /无法解密/);
  assert.equal(requests.length, 7, 'Altered records and mismatched endpoints cannot send requests');
  assert.equal((await getUsage()).totals.calls, 7);
  await after(`Promise.all(Array.from({length:4}, () => chrome.runtime.sendMessage({
    type:'testProfile', source:'custom', profile:{base:'${local}/v1',model:'no-price'},
    text:'Hello', target:'smart' })))`);
  const combined = await getUsage();
  assert.equal(combined.totals.calls, 11);
  assert.equal(combined.totals.unpriced, 4);
  assert.equal(combined.totals.estimated, 4);
  assert.ok(combined.totals.input > 700);
  assert.equal(combined.rows.length, 2);
  const beforeReset = await after('chrome.storage.local.get("profiles")');
  await statsPage.evaluate("chrome.runtime.sendMessage({type:'clearUsage'})");
  assert.equal((await getUsage()).totals.calls, 0);
  assert.deepEqual(await after('chrome.storage.local.get("profiles")'), beforeReset);
  console.log('Usage, cached input pricing, concurrent writes and reset checks passed.');
  await after("chrome.runtime.sendMessage({ type: 'removeProfile', source:'custom' })");
  const cleared = await after('chrome.storage.local.get(null)');
  assert.equal(cleared.source, 'google');
  assert.deepEqual(cleared.profiles, {});
  console.log('Tamper, origin binding and deletion checks passed.');
  assert.deepEqual(exceptions, []);
} finally {
  if (exceptions.length) console.error(exceptions);
  await shutdown();
  server.close();
  rmSync(profile, { recursive: true, force: true });
}
