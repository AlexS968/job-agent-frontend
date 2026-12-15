import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  optimizeDeps: {include: ['./infra/page/lambda/browser-session.js', './infra/page/lambda/write-validation.js']},
  build: {
    manifest: true,
    // Bundle only these shared CommonJS helpers, never the legacy app renderer.
    commonjsOptions: {include: [/node_modules/, /infra\/page\/lambda\/(browser-session|write-validation)\.js$/]},
    outDir: 'dist',
    emptyOutDir: true,
  },
});
