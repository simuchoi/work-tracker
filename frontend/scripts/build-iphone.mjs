import { readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const root = new URL('../', import.meta.url);
const target = new URL('../iphone/Work_Tracker_TEMPLATE.txt', root);
const read = path => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n');
const version = /(<span class="version-mark">)(\d+)\.(\d+)(<\/span>)/;
const index = read('index.html');
if (!version.test(index)) throw Error('Нет номера версии в index.html');
const versioned = process.argv.includes('--bump')
  ? index.replace(version, (_, tag, major, minor, end) => tag + major + '.' + String(+minor + 1).padStart(2, '0') + end)
  : index;
const [, , major, minor] = versioned.match(version);
const html = versioned.replace(/(<div class="footer-note">Версия )\d+\.\d+/, (_, prefix) => prefix + major + '.' + minor);

const icon = readFileSync(new URL('assets/icon.png', root)).toString('base64');
const bundle = html
  .replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, path) => '<style>' + read(path) + '</style>')
  .replace(/<script src="([^"]+)"><\/script>/g, (_, path) => {
    const source = read(path);
    new Script(source, { filename: path });
    return '<script>' + source + '</script>';
  })
  .replaceAll('href="assets/icon.png"', 'href="data:image/png;base64,' + icon + '"');

if (bundle.split('WT_SEED_BASE64_REPLACE_ME').length !== 2 ||
    /<script\b[^>]*\bsrc=|<link\b[^>]*\bhref="(?!data:)/i.test(bundle)) {
  throw Error('Проверь маркер WT Open и внешние ресурсы');
}

function writeAtomic(url, contents) {
  const name = fileURLToPath(url);
  const temp = name + '.' + process.pid + '.tmp';
  try {
    writeFileSync(temp, contents);
    renameSync(temp, name);
  } finally {
    rmSync(temp, { force: true });
  }
}

if (process.argv.includes('--check')) {
  if (read(target) !== bundle) throw Error('Шаблон iPhone устарел. Выполни npm run build');
} else {
  writeAtomic(target, bundle);
  if (html !== index) writeAtomic(new URL('index.html', root), html);
}
console.log('Work Tracker ' + html.match(version).slice(2, 4).join('.') + ' · iPhone');
