import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { build } from '../scripts/package.mjs';
import { releaseNotes } from '../scripts/notes.mjs';

test('extension ZIP has a root manifest, packaged assets and no development files', () => {
  const original = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
  const { filename, bytes } = build();
  assert.equal(filename, 'qingyi-chrome-v' + original.version + '.zip');
  assert.deepEqual(bytes, build().bytes);
  const files = unzipSync(bytes);
  assert.deepEqual(JSON.parse(strFromU8(files['manifest.json'])), original);
  for (const path of ['worker.js', 'ui.js', 'icons/128.png', 'options.html', 'usage.html']) assert.ok(files[path]);
  assert.ok(Object.keys(files).every(path => !path.includes('/') || path.startsWith('icons/')));
  assert.ok(!files['package.json'] && !files['.env']);
});

test('tags select the package version without modifying the source manifest', () => {
  const before = readFileSync('extension/manifest.json', 'utf8');
  for (const tag of ['v1.2.3', '1.2.3', 'v1.2.3-rc.1']) {
    const { filename, bytes } = build(tag);
    const manifest = JSON.parse(strFromU8(unzipSync(bytes)['manifest.json']));
    assert.equal(manifest.version, '1.2.3');
    assert.equal(filename, 'qingyi-chrome-v' + tag.replace(/^v/, '') + '.zip');
    if (tag.includes('-rc')) assert.equal(manifest.version_name, '1.2.3-rc.1');
  }
  for (const tag of ['v0.0.0', 'v1.03.0', 'v1.65536.1', '1.2.3.4.5']) assert.throws(() => build(tag));
  assert.equal(build('nightly').filename, build().filename);
  assert.equal(readFileSync('extension/manifest.json', 'utf8'), before);
});

test('release notes use reachable tag history, include the first release and skip merge commits', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'qingyi-git-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=CI', '-c', 'user.email=ci@example.com',
    '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, stdio: 'pipe' });
  const commit = subject => git('commit', '--allow-empty', '-m', subject);
  git('init', '-b', 'main');
  commit('feat: 首次划词翻译');
  git('tag', '-a', 'v1.0.0', '-m', 'first');
  assert.match(releaseNotes('v1.0.0', cwd), /feat: 首次划词翻译/);
  git('switch', '-c', 'side');
  commit('fix: 修复选区定位');
  git('switch', 'main');
  commit('feat: 用量统计');
  git('merge', '--no-ff', 'side', '-m', 'merge side');
  git('tag', 'v1.1.0');
  const notes = releaseNotes('v1.1.0', cwd);
  assert.match(notes, /fix: 修复选区定位/);
  assert.match(notes, /feat: 用量统计/);
  assert.doesNotMatch(notes, /首次划词翻译|merge side/);
  assert.throws(() => releaseNotes('v1.0.0', cwd), /当前提交/);
  commit('chore: $(echo test) `literal`');
  git('tag', 'v1.1.1');
  const patch = releaseNotes('v1.1.1', cwd);
  assert.ok(patch.includes('$(echo test) `literal`'));
  assert.doesNotMatch(patch, /用量统计|选区定位/);
});
