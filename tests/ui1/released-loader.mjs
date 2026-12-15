import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
registerHooks({resolve(specifier, context, next) {
  if (specifier === '../lambda/browser-session.js') return next(fileURLToPath(new URL('../../src/session/released-session.mjs', import.meta.url)), context);
  if (specifier === '../lambda/read-recovery.js') return next(fileURLToPath(new URL('../../src/api/released-read-recovery.mjs', import.meta.url)), context);
  return next(specifier, context);
}});
