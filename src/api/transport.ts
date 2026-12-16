import { createReadRecovery } from './released-read-recovery.mjs';
import type { Request } from '../session/released-session.mjs';
import type { SessionOwner } from '../session/owner.ts';
import type { Navigation } from '../app/navigation.ts';
import type { PendingLease, PendingWrites } from './pending.ts';

const paths = new Set(['/vacancies', '/source-report', '/market-analysis', '/quality', '/yield']);
async function responseBody(response: Response, check: () => void): Promise<unknown> {
  try { const body: unknown = await response.json(); check(); return body; }
  catch (cause) {
    check();
    if (!response.ok && !(cause && typeof cause === 'object' && 'code' in cause)) {
      throw Object.assign(Error('HTTP error response was not JSON.'), {status: response.status, cause});
    }
    throw cause;
  }
}
export function createTransport(session: SessionOwner, navigation: Navigation, pending: PendingWrites,
                                request: Request, status: (active: boolean, waking: boolean) => void) {
  const recovery = createReadRecovery({fetcher: request, status});
  const writes = new Set<string>();
  const writeListeners = new Set<() => void>();
  let writeRevision = 0;
  function notifyWrites() {
    writeRevision++;
    for (const listener of writeListeners) {
      try { listener(); }
      catch { /* Presentation failures cannot determine the write outcome. */ }
    }
  }
  const changed = () => Object.assign(Error('Screen or profile changed; reopen the current view.'), {code: 'CONTEXT_CHANGED'});
  function route(url: string) {
    const parsed = new URL(url, 'https://local.invalid');
    if (!url.startsWith('/') || url.startsWith('//') || parsed.origin !== 'https://local.invalid' || !paths.has(parsed.pathname)) throw Error('Unsupported protected read route.');
  }
  return {
    cancel: () => recovery.cancel(),
    isSubmitting: (value:PendingLease) => writes.has(value.key),
    writing: () => writes.size > 0,
    writeVersion: () => writeRevision,
    subscribeWrites(listener:() => void) {
      writeListeners.add(listener);
      return () => {writeListeners.delete(listener);};
    },
    async read<T>(url: string, decode: (body: unknown) => T, signal?: AbortSignal): Promise<T> {
      route(url); const epoch = navigation.getSnapshot().generation;
      const check = () => {
        if (signal?.aborted) throw new DOMException('Read cancelled', 'AbortError');
        if (epoch !== navigation.getSnapshot().generation) throw changed();
      };
      const response = await session.read(url, {cache: 'no-store', signal}, recovery.read);
      check(); const body = await responseBody(response, check); check();
      if (!response.ok) throw Object.assign(Error('Protected read was not confirmed.'), {status: response.status, body});
      const result = decode(body); check(); return result;
    },
    async submit(value: PendingLease): Promise<unknown> {
      pending.assertCurrent(value);
      if (writes.has(value.key)) throw Error('This retained request is already being submitted.');
      const epoch = navigation.getSnapshot().generation;
      writes.add(value.key);
      const check = () => { if (epoch !== navigation.getSnapshot().generation) throw changed(); };
      try {
        notifyWrites();
        // Exactly one HTTP write, using the retained bytes; no read/recovery retry path.
        const response = await session.write('/feedback', value.serialized);
        check(); const body = await responseBody(response, check); check();
        if (!response.ok) throw Object.assign(Error('Save is unconfirmed. Keep the original retained request.'), {status: response.status, body});
        pending.confirm(value, body); return body;
      } catch (error) {
        const detail = error && typeof error === 'object' ? error as {status?: number; body?: unknown} : {};
        throw Object.assign(Error('Save is not confirmed. Resolve or explicitly retry only the retained request.'), {code: 'WRITE_UNCONFIRMED', status: detail.status, body: detail.body, cause: error});
      } finally { writes.delete(value.key); notifyWrites(); }
    },
  };
}
export type ProtectedTransport = ReturnType<typeof createTransport>;
