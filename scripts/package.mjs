import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync } from 'fflate';

function assertVersion(version) {
  const parts = version.split('.');
  if (parts.length > 4 || parts.every(part => part === '0') ||
      parts.some(part => !/^(0|[1-9]\d*)$/.test(part) || Number(part) > 65535)) {
    throw new Error('无效的 Chrome 扩展版本号 ' + version);
  }
}

export function build(tag = '', directory = 'extension') {
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  if (manifest.manifest_version !== 3) throw new Error('需要 Manifest V3');
  assertVersion(manifest.version);
  const match = /^v?(\d+(?:\.\d+)*)(-[\w.-]+)?(\+[\w.-]+)?$/.exec(tag);
  if (match) {
    assertVersion(match[1]);
    manifest.version = match[1];
    if (match[2] || match[3]) manifest.version_name = tag.replace(/^v/, '');
  }

  // Only ship runtime files. Never follow symlinks or include local keys and dotfiles.
  const files = Object.create(null);
  for (const parent of ['', 'icons/']) {
    const allowed = parent ? /\.(png|svg)$/ : /\.(js|html|css|svg)$/;
    for (const file of readdirSync(join(directory, parent), { withFileTypes: true })) {
      if (!file.isFile() || file.name.startsWith('.') || !allowed.test(file.name)) continue;
      files[parent + file.name] = readFileSync(join(directory, parent, file.name));
    }
  }
  files['manifest.json'] = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');

  const required = [
    manifest.background.service_worker, manifest.action.default_popup, manifest.options_page,
    ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap(script => [...script.js, ...(script.css ?? [])]),
  ];
  for (const [name, data] of Object.entries(files)) {
    if (name.endsWith('.html')) {
      for (const [, path] of data.toString().matchAll(/(?:src|href)="([^"]+)"/g)) {
        if (!path.includes('://')) required.push(path);
      }
    }
  }
  for (const path of required) {
    if (!Object.hasOwn(files, path)) throw new Error('安装包缺少文件 ' + path);
  }
  const filename = 'qingyi-chrome-v' + (manifest.version_name ?? manifest.version) + '.zip';
  // A fixed local timestamp keeps identical builds byte-for-byte reproducible.
  return { filename, bytes: zipSync(files, { mtime: new Date(2000, 0, 1) }) };
}

if (import.meta.main) {
  const { filename, bytes } = build(process.argv[2]);
  mkdirSync('dist', { recursive: true });
  writeFileSync(join('dist', filename), bytes);
  console.log('dist/' + filename);
}
