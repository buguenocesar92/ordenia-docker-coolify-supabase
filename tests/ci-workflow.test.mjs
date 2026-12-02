import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';

const PATH = '.github/workflows/ci.yml';

function load() {
  assert.ok(existsSync(PATH), `falta ${PATH}`);
  return readFileSync(PATH, 'utf8')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');
}

// Cuerpo de una clave de primer nivel: las líneas indentadas que la siguen hasta la próxima clave de primer nivel.
function block(text, key) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => new RegExp(`^["']?${key}["']?:\\s*$`).test(line));
  assert.notEqual(start, -1, `falta la clave de primer nivel ${key}`);
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    body.push(line);
  }
  return body.join('\n');
}

// Claves con exactamente dos espacios de indentación dentro de un bloque.
function childKeys(body) {
  return [...body.matchAll(/^ {2}([\w-]+):/gm)].map((m) => m[1]);
}

test('existe el workflow de CI', () => {
  assert.ok(existsSync(PATH), `falta ${PATH}`);
});

test('se dispara solo en pull_request y push a main', () => {
  const on = block(load(), 'on');
  assert.deepEqual(childKeys(on).sort(), ['pull_request', 'push']);
  for (const event of ['pull_request', 'push']) {
    const re = new RegExp(`^ {2}${event}:\\s*\\n\\s+branches:\\s*\\[\\s*["']?main["']?\\s*\\]\\s*$`, 'm');
    assert.match(on, re, `${event} debe limitarse a branches: [main]`);
  }
});

test('permisos mínimos: solo contents: read', () => {
  const body = block(load(), 'permissions');
  const lines = body.split('\n').filter((line) => line.trim() !== '');
  assert.deepEqual(lines.map((line) => line.trim()), ['contents: read']);
});

test('concurrency por ref con cancel-in-progress', () => {
  const body = block(load(), 'concurrency');
  assert.match(body, /^\s+group:.*github\.ref/m);
  assert.match(body, /^\s+cancel-in-progress:\s*true\s*$/m);
});

test('un solo job, en ubuntu-latest, sin matriz y con timeout corto', () => {
  const text = load();
  assert.equal(childKeys(block(text, 'jobs')).length, 1, 'debe haber exactamente un job');
  assert.match(text, /^\s+runs-on:\s*ubuntu-latest\s*$/m);
  assert.doesNotMatch(text, /^\s*(strategy|matrix):/m, 'sin strategy ni matrix');
  const timeout = text.match(/^\s+timeout-minutes:\s*(\d+)\s*$/m);
  assert.ok(timeout, 'falta timeout-minutes');
  const minutes = Number(timeout[1]);
  assert.ok(minutes > 0 && minutes <= 15, `timeout-minutes debe ser 1..15 y es ${minutes}`);
});

test('setup-node con caché npm', () => {
  const text = load();
  assert.match(text, /uses:\s*actions\/setup-node@v\d+\s*$/m);
  assert.match(text, /^\s+cache:\s*["']?npm["']?\s*$/m);
});

test('pasos npm ci, typegen, check, build y test en ese orden', () => {
  const runs = [...load().matchAll(/^\s*(?:-\s+)?run:\s*(.+?)\s*$/gm)].map((m) => m[1]);
  const expected = [
    /^npm ci(\s|$)/,
    /^npx --no-install next typegen$/,
    /^npm run check$/,
    /^npm run build$/,
    /^npm test$/,
  ];
  const positions = expected.map((re) => runs.findIndex((cmd) => re.test(cmd)));
  positions.forEach((pos, i) => assert.notEqual(pos, -1, `falta el paso ${expected[i]}`));
  for (let i = 1; i < positions.length; i++) {
    assert.ok(positions[i] > positions[i - 1], `el paso ${expected[i]} debe ir después de ${expected[i - 1]}`);
  }
});

test('no usa secretos', () => {
  assert.ok(!load().includes('secrets.'), 'el workflow no debe referenciar secrets.*');
});
