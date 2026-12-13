import { execFileSync } from 'node:child_process';

export function releaseNotes(tag, cwd = process.cwd()) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trimEnd();
  if (!tag || git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}') !== git('rev-parse', 'HEAD')) {
    throw new Error('发布标签必须指向当前提交');
  }

  // Follow the commit graph, not the creation time or lexical order of tags.
  const tags = git('tag', '--merged', 'HEAD').split('\n').filter(name => name && name !== tag);
  const previous = tags.length ? git('describe', '--tags', '--abbrev=0', '--exclude=' + tag, 'HEAD') : '';
  const range = previous ? 'refs/tags/' + previous + '..HEAD' : 'HEAD';
  const log = git('log', '--no-merges', '--format=%h%x00%s', range, '--');
  const lines = log ? log.split('\n').map(line => {
    const [hash, subject] = line.split('\x00');
    return '- ' + subject + ' (`' + hash + '`)';
  }) : ['- 此版本没有新增的非合并提交。'];

  return [
    '## 变更说明', '', ...lines, '',
    '## 安装方法', '',
    '下载下方的 `qingyi-chrome-*.zip` 并解压。在 `chrome://extensions/` 开启开发者模式，点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的目录。', '',
  ].join('\n');
}

if (import.meta.main) process.stdout.write(releaseNotes(process.argv[2]));
