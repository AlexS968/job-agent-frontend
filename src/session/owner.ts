import { createBrowserSession } from './released-session.mjs';
import type { BrowserSession, Request } from './released-session.mjs';

export interface SessionSnapshot {
  state: 'checking' | 'active' | 'signed-out'; owner?: string; generation: number;
  message: string; logoutUnconfirmed: boolean; checkFailed?: boolean;
}
interface Channel {
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  postMessage(value: string): void; close(): void;
}
export interface SessionOptions {
  request: Request;
  events: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  channel?: () => Channel;
}
export function createSessionOwner(options: SessionOptions) {
  let snapshot: SessionSnapshot = {state: 'signed-out', generation: 0, message: '', logoutUnconfirmed: false};
  let helper: BrowserSession | undefined, connections = 0, lifecycle = 0;
  let notifyLogout: (() => void) | undefined;
  const listeners = new Set<() => void>();
  const controllers = new Set<AbortController>();
  function publish(patch: Partial<SessionSnapshot>) {
    snapshot = {...snapshot, ...patch}; listeners.forEach(listener => listener());
  }
  function clear(message = '') {
    publish({state: 'signed-out', owner: undefined, generation: snapshot.generation + 1, message, logoutUnconfirmed: false, checkFailed: false});
  }
  function current() {
    if (!helper || !connections) throw Object.assign(Error('Session is not connected.'), {code: 'SESSION_ENDED'});
    return helper;
  }
  async function ensure() {
    const selected = current(), epoch = lifecycle;
    try { return await selected.ensure(); }
    catch (error) {
      if (epoch === lifecycle) publish({checkFailed: true, message: 'Session temporarily unavailable. Retry without replacing pending requests.'});
      throw error;
    }
  }
  let cleanupActive = () => {};
  function disconnectHandle() {
    let disconnected = false;
    return () => {
      if (disconnected) return;
      disconnected = true;
      if (--connections === 0) cleanupActive();
    };
  }
  function connect() {
    connections++;
    if (connections > 1) return disconnectHandle();
    const epoch = ++lifecycle;
    const request: Request = async (url, init = {}) => {
      const controller = new AbortController(); controllers.add(controller);
      const abort = () => controller.abort();
      init.signal?.addEventListener('abort', abort, {once: true});
      if (init.signal?.aborted) abort();
      try { return await options.request(url, {...init, signal: controller.signal}); }
      finally { controllers.delete(controller); init.signal?.removeEventListener('abort', abort); }
    };
    helper = createBrowserSession({request,
      ended(reason) {
        if (epoch === lifecycle) clear(reason === 'REAUTHENTICATE'
          ? 'Sign in again. Pending requests are retained.'
          : reason === 'ENDED' && snapshot.owner ? 'Session ended. Pending requests are retained.' : '');
      },
      restored(metadata) {
        if (epoch !== lifecycle) return;
        const owner = JSON.stringify([metadata.issuer, metadata.subject]);
        publish({state: 'active', owner, generation: snapshot.generation + (owner !== snapshot.owner ? 1 : 0), message: '', logoutUnconfirmed: false, checkFailed: false});
      },
    });
    const channel = options.channel?.();
    notifyLogout = () => { if (epoch === lifecycle) channel?.postMessage('ended'); };
    const onMessage = (event: MessageEvent) => { if (event.data === 'ended' && epoch === lifecycle) helper?.invalidate(); };
    const onFocus = () => { if (snapshot.state === 'active') void ensure().catch(() => {}); };
    channel?.addEventListener('message', onMessage); options.events.addEventListener('focus', onFocus);
    publish({state: 'checking', message: ''});
    void ensure().catch(() => { if (epoch === lifecycle && snapshot.state === 'checking') publish({state: 'signed-out'}); });
    cleanupActive = () => {
      lifecycle++; controllers.forEach(controller => controller.abort()); controllers.clear();
      helper?.invalidate(); helper = undefined; notifyLogout = undefined;
      options.events.removeEventListener('focus', onFocus); channel?.removeEventListener('message', onMessage); channel?.close();
      clear();
    };
    // The returned cleanup is stable and idempotent under StrictMode.
    return disconnectHandle();
  }
  return {
    connect, ensure,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    read(url: string, init: RequestInit, read: Request) { return current().read(url, init, read); },
    write(url: string, payload: string) { return current().write(url, payload); },
    async login() { clear(); return current().login(); },
    async logout() {
      const selected = current(), epoch = lifecycle;
      clear('Signing out…');
      try {
        await selected.logout();
        if (epoch === lifecycle) publish({message: 'Signed out. Pending requests are retained.', logoutUnconfirmed: false});
        // Channel broadcasting is handled through the single active connection below.
        notifyLogout?.();
      } catch (error) {
        if (epoch === lifecycle) publish({message: 'Sign-out is not confirmed. Retry before leaving a shared browser.', logoutUnconfirmed: true});
        throw error;
      }
    },
    invalidate() { current().invalidate(); },
  };
  // Assigned by connection ownership; never stored outside this session owner.
}
export type SessionOwner = ReturnType<typeof createSessionOwner>;
