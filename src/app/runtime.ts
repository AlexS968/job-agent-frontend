import {createAssessmentNavigation} from './assessment-target.ts';
import { decodeConfig } from '../api/config.ts';
import type { PublicConfig } from '../api/config.ts';
import { createNavigation } from './navigation.ts';
import type { NavigationHost } from './navigation.ts';
import { createSessionOwner } from '../session/owner.ts';
import type { SessionOptions } from '../session/owner.ts';
import { createPendingWrites } from '../api/pending.ts';
import { createTransport } from '../api/transport.ts';

export interface RuntimeOptions extends SessionOptions { host: NavigationHost; storage: Storage }
export function createRuntime(options: RuntimeOptions) {
  let snapshot: {active: boolean; waking: boolean; configError: string; returnNotice: string; config: PublicConfig | null} = {active: false, waking: false, configError: '', returnNotice: '', config: null};
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<typeof snapshot>) => { snapshot = {...snapshot, ...patch}; listeners.forEach(listener => listener()); };
  const returnNotice = (message: string) => { if (snapshot.returnNotice !== message) publish({returnNotice: message}); };
  const session = createSessionOwner(options), navigation = createNavigation(options.host, options.storage, returnNotice);
  const pending = createPendingWrites(options.storage, () => session.getSnapshot().owner);
  const api = createTransport(session, navigation, pending, options.request, (active, waking) => publish({active, waking}));
  const assessment = createAssessmentNavigation(navigation,session.getSnapshot);
  let mounts = 0, cleanup = () => {};
  return {
    session, navigation, pending, api, assessment,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    mount() {
      mounts++;
      if (mounts === 1) {
        const navCleanup = navigation.connect();
        const stopNav = navigation.subscribe(() => api.cancel());
        let sessionGeneration = session.getSnapshot().generation;
        const stopSession = session.subscribe(() => {
          const state = session.getSnapshot();
          if (state.generation !== sessionGeneration) { sessionGeneration = state.generation; api.cancel(); }
          if (state.state === 'active') {
            try { navigation.restoreSignIn(); }
            catch { returnNotice('The saved sign-in return is unavailable. Sign-in and pending saves are unaffected.'); }
          }
        });
        const sessionCleanup = session.connect();
        const controller = new AbortController();
        void options.request('/config', {cache: 'no-store', signal: controller.signal}).then(async response => {
          if (!response.ok) throw Error('Config unavailable');
          const body: unknown = await response.json();
          const config = decodeConfig(body);
          if (!controller.signal.aborted) publish({configError: '', config});
        }).catch(() => { if (!controller.signal.aborted) publish({configError: 'Site configuration is temporarily unavailable.'}); });
        cleanup = () => { controller.abort(); api.cancel(); stopNav(); stopSession(); navCleanup(); sessionCleanup(); };
      }
      let stopped = false;
      return () => { if (!stopped) { stopped = true; if (--mounts === 0) cleanup(); } };
    },
    async signIn() {
      publish({returnNotice: ''});
      try { navigation.rememberSignIn(); }
      catch { returnNotice('Sign-in is available, but the return link could not be saved.'); }
      return session.login();
    },
  };
}
export type ApplicationRuntime = ReturnType<typeof createRuntime>;
