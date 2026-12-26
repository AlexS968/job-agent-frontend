import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {BrandIcon} from '../src/app/BrandIcon.mts';
import assert from 'node:assert/strict';
import { readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';

const iconFile = 'favicon.svg';
const maxIconBytes = 4096;

export async function checkArtifact(directory) {
  const root = await realpath(directory);
  const expected = new Set(['index.html', '.vite/manifest.json']);
  const manifest = JSON.parse(await readFile(path.join(root, '.vite/manifest.json'), 'utf8'));
  assert(manifest && typeof manifest === 'object' && !Array.isArray(manifest), 'Invalid manifest');
  const entries = Object.entries(manifest).filter(([, chunk]) => chunk.isEntry);
  assert.equal(entries.length, 1, 'Expected exactly one application entry');
  assert.equal(entries[0][0], 'index.html', 'Unexpected application entry');

  function assetPath(value) {
    assert.equal(typeof value, 'string', 'Asset path must be a string');
    const relative = value.startsWith('./') ? value.slice(2) : value;
    assert(/^assets\/[A-Za-z0-9_./-]+$/.test(relative), `Invalid local asset path: ${value}`);
    assert(relative.split('/').every((part) => part && part !== '.' && part !== '..'), 'Unsafe asset path');
    return relative;
  }

  const [, entry] = entries[0];
  const singleBundle = 'Release artifact must be one JS and one CSS file';
  assert.equal(Object.keys(manifest).length, 1, singleBundle);
  for (const key of ['imports', 'dynamicImports', 'assets']) {
    if (entry[key] !== undefined) {
      assert(Array.isArray(entry[key]), `Invalid ${key} list`);
      assert.equal(entry[key].length, 0, singleBundle);
    }
  }
  assert(Array.isArray(entry.css) && entry.css.length === 1, singleBundle);
  const script = assetPath(entry.file);
  const stylesheet = assetPath(entry.css[0]);
  assert(script.endsWith('.js') && stylesheet.endsWith('.css'), singleBundle);
  expected.add(script);
  expected.add(stylesheet);

  const scripts = [];
  const styles = [];
  let mounts = 0;
  let icons = 0;
  function visit(node) {
    const attrs = Object.fromEntries((node.attrs ?? []).map(({ name, value }) => [name, value]));
    if (attrs.id === 'root') mounts += 1;
    if (node.tagName === 'script') {
      assert.equal(attrs.type, 'module', 'Unexpected non-module script');
      assert(attrs.src, 'Inline scripts are not part of this artifact contract');
      scripts.push(assetPath(attrs.src));
    }
    if (node.tagName === 'link' && attrs.rel === 'icon') {
      assert.deepEqual(attrs, {rel: 'icon', type: 'image/svg+xml', sizes: 'any', href: './' + iconFile});
      assert.equal(node.parentNode.tagName, 'head');
      icons += 1;
    } else if (node.tagName === 'link') {
      assert(['stylesheet', 'modulepreload'].includes(attrs.rel), 'Unexpected HTML link');
      const asset = assetPath(attrs.href);
      assert(expected.has(asset), 'HTML link is absent from the manifest');
      if (attrs.rel === 'stylesheet') styles.push(asset);
    }
    for (const child of node.childNodes ?? []) visit(child);
  }
  visit(parse(await readFile(path.join(root, 'index.html'), 'utf8')));
  assert.equal(mounts, 1, 'Expected one React mount point');
  assert.deepEqual(scripts, [script], 'HTML entry differs from manifest');
  assert.deepEqual(styles, [stylesheet], 'HTML CSS differs from manifest');

  assert(icons <= 1, 'Duplicate favicon');
  if (icons) expected.add(iconFile);

  async function inventory(relative = '') {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true });
    const files = await Promise.all(entries.map(async (entry) => {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      assert(!entry.isSymbolicLink(), 'Artifact must not contain symlinks');
      if (entry.isDirectory()) return inventory(name);
      assert(entry.isFile(), 'Unexpected artifact entry');
      return [name];
    }));
    return files.flat();
  }
  const comparePaths = (left, right) => left.localeCompare(right, 'en');
  const actual = (await inventory()).sort(comparePaths);
  assert.deepEqual(actual, [...expected].sort(comparePaths), 'Missing or unlisted artifact files');
  if (icons) {
    const svg = await readFile(path.join(root, iconFile), 'utf8');
    assert.equal(svg, renderToStaticMarkup(createElement(BrandIcon, {standalone: true})), 'Unexpected favicon');
    assert(Buffer.byteLength(svg) <= maxIconBytes, 'Oversized favicon');
  }
  return actual;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2, 'Artifact directory arguments are not supported');
  const files = await checkArtifact(fileURLToPath(new URL('../dist/', import.meta.url)));
  console.log(`Artifact contract PASS (${files.length} files)`);
  console.log(files.join('\n'));
}
