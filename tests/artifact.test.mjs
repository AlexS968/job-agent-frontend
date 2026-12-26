import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkArtifact } from '../scripts/check-artifact.mjs';

async function fixture(t, { manifest, html, extra } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'frontend-artifact-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, '.vite'));
  await mkdir(path.join(root, 'assets'));
  await writeFile(path.join(root, 'assets/main.js'), 'export {};');
  await writeFile(path.join(root, 'assets/main.css'), 'body {}');
  const entry = { 'index.html': { file: 'assets/main.js', isEntry: true, css: ['assets/main.css'] } };
  await writeFile(path.join(root, '.vite/manifest.json'), JSON.stringify(manifest ?? entry));
  await writeFile(path.join(root, 'index.html'), html ?? '<div id="root"></div><script type="module" src="./assets/main.js"></script><link rel="stylesheet" href="./assets/main.css">');
  if (extra) await writeFile(path.join(root, extra), 'unexpected');
  return root;
}

test('accepts a complete local Vite artifact', async (t) => {
  assert.equal((await checkArtifact(await fixture(t))).length, 4);
});
test('rejects missing manifest assets', async (t) => {
  const root = await fixture(t);
  await rm(path.join(root, 'assets/main.js'));
  await assert.rejects(checkArtifact(root), /Missing or unlisted/);
});
test('rejects a stale HTML entry', async (t) => {
  const root = await fixture(t, { html: '<div id="root"></div><script type="module" src="./assets/old.js"></script>' });
  await assert.rejects(checkArtifact(root), /HTML entry differs/);
});
test('rejects absent CSS links', async (t) => {
  const root = await fixture(t, { html: '<div id="root"></div><script type="module" src="./assets/main.js"></script>' });
  await assert.rejects(checkArtifact(root), /HTML CSS differs/);
});
test('rejects external scripts, traversal and encoded paths', async (t) => {
  for (const src of ['https://example.test/x.js', '//example.test/x.js', './assets/../x.js', './assets/%2e%2e/x.js']) {
    const root = await fixture(t, { html: `<div id="root"></div><script type="module" src="${src}"></script>` });
    await assert.rejects(checkArtifact(root), /Invalid local asset path|Unsafe asset path/);
  }
});
test('rejects accidental private or legacy files in the build', async (t) => {
  const root = await fixture(t, { extra: 'private.json' });
  await assert.rejects(checkArtifact(root), /Missing or unlisted/);
});
test('rejects a second application entry', async (t) => {
  const manifest = {
    'index.html': { file: 'assets/main.js', isEntry: true },
    'legacy.js': { file: 'assets/legacy.js', isEntry: true },
  };
  await assert.rejects(checkArtifact(await fixture(t, { manifest })), /exactly one application entry/);
});
test('rejects dangling manifest imports because split bundles are unsupported', async (t) => {
  const manifest = { 'index.html': {
    file: 'assets/main.js', isEntry: true, css: ['assets/main.css'], imports: ['missing'],
  } };
  await assert.rejects(checkArtifact(await fixture(t, { manifest })), /one JS and one CSS file/);
});
test('rejects additional chunks, including a dynamic import', async (t) => {
  const manifest = {
    'index.html': {
      file: 'assets/main.js', isEntry: true, css: ['assets/main.css'], dynamicImports: ['lazy.js'],
    },
    'lazy.js': { file: 'assets/lazy.js', isDynamicEntry: true },
  };
  const root = await fixture(t, { manifest, extra: 'assets/lazy.js' });
  await assert.rejects(checkArtifact(root), /one JS and one CSS file/);
});
test('rejects a dynamic import listed without its chunk', async (t) => {
  const manifest = { 'index.html': {
    file: 'assets/main.js', isEntry: true, css: ['assets/main.css'], dynamicImports: ['lazy.js'],
  } };
  await assert.rejects(checkArtifact(await fixture(t, { manifest })), /one JS and one CSS file/);
});
test('rejects a manifest-listed emitted asset', async (t) => {
  const manifest = { 'index.html': {
    file: 'assets/main.js', isEntry: true, css: ['assets/main.css'], assets: ['assets/font.woff2'],
  } };
  const root = await fixture(t, { manifest, extra: 'assets/font.woff2' });
  await assert.rejects(checkArtifact(root), /one JS and one CSS file/);
});
test('requires exactly one manifest stylesheet', async (t) => {
  for (const css of [[], ['assets/main.css', 'assets/extra.css']]) {
    const manifest = { 'index.html': { file: 'assets/main.js', isEntry: true, css } };
    await assert.rejects(checkArtifact(await fixture(t, { manifest })), /one JS and one CSS file/);
  }
});
test('rejects a missing React mount', async (t) => {
  const html = '<script type="module" src="./assets/main.js"></script><link rel="stylesheet" href="./assets/main.css">';
  await assert.rejects(checkArtifact(await fixture(t, { html })), /React mount point/);
});

test('CLI rejects a caller-supplied artifact directory', async (t) => {
  const root = await fixture(t);
  const cli = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, root], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Artifact directory arguments are not supported/);
  assert.doesNotMatch(result.stdout, /Artifact contract PASS/);
});

test('accepts only the exact standalone React mark as a declared favicon', async (t) => {
  const {createElement} = await import('react');
  const {renderToStaticMarkup} = await import('react-dom/server');
  const {BrandIcon} = await import('../src/app/BrandIcon.mts');
  const standalone = renderToStaticMarkup(createElement(BrandIcon, {standalone: true}));
  const shell = renderToStaticMarkup(createElement(BrandIcon));
  assert.equal(standalone, shell.replace(' aria-hidden="true" focusable="false"', ''));
  assert.doesNotMatch(standalone, /<script|<image|<use|<style|\son\w+=|href=|url\(/i);
  const link = '<link rel="icon" type="image/svg+xml" sizes="any" href="./favicon.svg">';
  const html = '<head>'+link+'</head><div id="root"></div><script type="module" src="./assets/main.js"></script><link rel="stylesheet" href="./assets/main.css">';
  const root = await fixture(t, {html});
  await assert.rejects(checkArtifact(root), /Missing or unlisted/);
  await writeFile(path.join(root, 'favicon.svg'), standalone);
  assert.ok((await checkArtifact(root)).includes('favicon.svg'));
  await writeFile(path.join(root, 'favicon.svg'), '<svg onload="unsafe()"/>');
  await assert.rejects(checkArtifact(root), /Unexpected favicon/);
  await writeFile(path.join(root, 'index.html'), html.replace(link, link + link));
  await assert.rejects(checkArtifact(root), /Duplicate favicon/);
});
