import { existsSync, cpSync, mkdirSync, readFileSync, readdirSync, watch, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const intermediate = join(root, '.build', 'compiled');
const dist = join(root, 'dist');

function compile() {
  const localTsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  const args = ['-p', 'tsconfig.json', '--outDir', '.build/compiled'];
  const result = existsSync(localTsc)
    ? spawnSync(process.execPath, [localTsc, ...args], { cwd: root, stdio: 'inherit' })
    : process.platform === 'win32'
      ? spawnSync('tsc -p tsconfig.json --outDir .build/compiled', { cwd: root, stdio: 'inherit', shell: true })
      : spawnSync('tsc', args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('TypeScript compilation failed');
}

function bundle(entry) {
  const modules = new Map();
  const css = JSON.stringify(readFileSync(join(root, 'src', 'styles', 'sidebar.css'), 'utf8'));
  const moduleName = (file) => relative(intermediate, file).split(sep).join('/');
  function visit(file) {
    const name = moduleName(file);
    if (modules.has(name)) return;
    if (name.startsWith('../') || !name.endsWith('.js')) throw new Error('Invalid compiled module path');
    modules.set(name, '');
    const source = readFileSync(file, 'utf8').replace(/\brequire\("(\.[^"]+)"\)/gu, (_, dependency) => {
      const target = resolve(dirname(file), dependency + '.js');
      visit(target);
      return 'load(' + JSON.stringify(moduleName(target)) + ')';
    });
    if (/\brequire\(/u.test(source)) throw new Error('Unexpected non-local module in production code');
    modules.set(name, source);
  }

  visit(join(intermediate, entry));
  const table = [...modules].map(([name, source]) =>
    JSON.stringify(name) + ': function (exports, load) {\n' + source + '\n}'
  ).join(',\n');
  return '(() => {\n"use strict";\nconst __SIDEBAR_CSS__ = ' + (entry.startsWith('content') ? css : '""') +
    ';\nconst modules = {\n' + table + '\n};\nconst cache = Object.create(null);\n' +
    'function load(name) {\n  if (cache[name]) return cache[name];\n  const exports = Object.create(null);\n' +
    '  cache[name] = exports;\n  modules[name](exports, load);\n  return exports;\n}\nload(' + JSON.stringify(entry) + ');\n})();\n';
}

function build() {
  compile();
  const background = bundle('background/index.js');
  const content = bundle('content/index.js');
  mkdirSync(dist, { recursive: true });
  for (const file of readdirSync(join(root, 'public'))) {
    cpSync(join(root, 'public', file), join(dist, file), { recursive: true });
  }
  writeFileSync(join(dist, 'background.js'), background);
  writeFileSync(join(dist, 'content.js'), content);
  writeFileSync(join(dist, 'page.js'), bundle('page/index.js'));
  console.log('Built unpacked Chrome extension in dist/');
}

build();
if (process.argv.includes('--watch')) {
  let timer;
  for (const directory of ['src', 'public']) {
    watch(join(root, directory), { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          build();
        } catch (error) {
          console.error(error.message);
        }
      }, 120);
    });
  }
}

