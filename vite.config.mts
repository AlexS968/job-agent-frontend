import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {BrandIcon} from './src/app/BrandIcon.mts';
import { defineConfig } from 'vite';

// The Page reader accepts a flat, ASCII 64x64 viewBox with rect/circle/line/path,
// geometric attributes, #RGB/#RRGGBB, none/round and M/L/H/V/Z (either case).
// Coordinate new elements, attributes or commands with the backend snapshot and
// connected check before publishing. No styles, references, events or scripts.
const favicon = 'favicon.svg';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'brand-favicon',
    apply: 'build',
    transformIndexHtml() {
      return [{tag: 'link', attrs: {rel: 'icon', type: 'image/svg+xml', sizes: 'any', href: './' + favicon}}];
    },
    async writeBundle({dir}) {
      if (!dir) throw new Error('Missing output directory');
      const svg = renderToStaticMarkup(createElement(BrandIcon, {standalone: true}));
      await writeFile(resolve(dir, favicon), svg, {flag: 'wx'});
    },
  }],
  optimizeDeps: {include: ['./infra/page/lambda/browser-session.js', './infra/page/lambda/write-validation.js']},
  build: {
    manifest: true,
    // Bundle only these shared CommonJS helpers, never the legacy app renderer.
    commonjsOptions: {include: [/node_modules/, /infra\/page\/lambda\/(browser-session|write-validation)\.js$/]},
    outDir: 'dist',
    emptyOutDir: true,
  },
});
