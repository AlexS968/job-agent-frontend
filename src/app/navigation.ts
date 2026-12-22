export const routes = ['vacancies', 'source-report', 'market-analysis', 'skills'] as const;
export type Route = typeof routes[number];
export type Profile = 'alex-de' | 'alex-at';
export const isRoute = (value: unknown): value is Route => routes.some(route => route === value);
export const routeFromHash = (hash: string): Route => isRoute(hash.slice(1)) ? hash.slice(1) as Route : 'vacancies';
const signInQueryKey = 'job-agent-sign-in-query-v1';
const deepLinkKeys = ['skillProfile', 'assess', 'skillVacancy', 'skillSource', 'skillContext', 'draft'];
export interface NavigationSnapshot { route: Route; profile: Profile; query: string; generation: number }
export interface NavigationHost {
  location: Pick<Location, 'hash' | 'search' | 'href'>;
  history: Pick<History, 'replaceState'>;
  addEventListener: Window['addEventListener']; removeEventListener: Window['removeEventListener'];
}
export function createNavigation(host: NavigationHost, storage: Storage, notice: (message: string) => void = () => {}) {
  let snapshot: NavigationSnapshot = {route: routeFromHash(host.location.hash), profile: 'alex-de', query: host.location.search, generation: 0};
  const listeners = new Set<() => void>();
  let handledReturn = false, noticeIssued = false, skipReturn = false, skipQuery = false;
  const retentionNotice = 'Sign-in is available, but the return link could not be saved. Use the navigation after signing in.';
  function warn(message: string) { if (!noticeIssued) { noticeIssued = true; notice(message); } }
  function clearQuery() { try { storage.removeItem(signInQueryKey); } catch { /* Best effort; never block authentication. */ } }
  function clearReturn() {
    try { storage.removeItem('sign-in-view'); } catch { /* Best effort. */ }
    clearQuery();
  }
  function decodeQuery(raw: string) {
    if (raw.length > 8192) throw Error('Invalid saved query');
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid saved query');
    const record = value as Record<string, unknown>;
    if (record.version !== 1 || typeof record.search !== 'string' || Object.keys(record).length !== 2 || !Object.hasOwn(record, 'search') || !Object.hasOwn(record, 'version')) throw Error('Invalid saved query');
    const saved = new URLSearchParams(record.search);
    for (const key of saved.keys()) if (!deepLinkKeys.includes(key)) throw Error('Invalid saved query');
    return saved;
  }

  function update(patch: Partial<NavigationSnapshot>) {
    snapshot = {...snapshot, ...patch, generation: snapshot.generation + 1};
    listeners.forEach(listener => listener());
  }
  function sync() {
    const route = routeFromHash(host.location.hash), query = host.location.search;
    if (route !== snapshot.route || query !== snapshot.query) update({route, query});
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    connect() {
      host.addEventListener('hashchange', sync); host.addEventListener('popstate', sync); sync();
      return () => { host.removeEventListener('hashchange', sync); host.removeEventListener('popstate', sync); };
    },
    navigate(route: Route) { host.location.hash = '#' + route; sync(); },
    openSkill(profile:Profile,skillId:string) {
      const url=new URL(host.location.href);
      for(const key of deepLinkKeys)url.searchParams.delete(key);
      url.searchParams.set('skillProfile',profile);url.searchParams.set('assess',skillId);url.hash='#skills';
      host.history.replaceState(null,'',url.pathname+url.search+url.hash);sync();
    },
    setProfile(profile: Profile) {
      if (!['alex-de', 'alex-at'].includes(profile)) throw Error('Unsupported profile.');
      if (profile !== snapshot.profile) update({profile});
    },
    rememberSignIn() {
      handledReturn = false; noticeIssued = false; skipReturn = false; skipQuery = true;
      clearReturn();
      try { storage.setItem('sign-in-view', snapshot.route); }
      catch { skipReturn = true; warn(retentionNotice); return; }
      try {
        const current = new URLSearchParams(host.location.search), retained = new URLSearchParams();
        for (const key of deepLinkKeys) for (const value of current.getAll(key)) retained.append(key, value);
        const record = JSON.stringify({version: 1, search: retained.toString()});
        if (record.length > 8192) { warn(retentionNotice); return; }
        storage.setItem(signInQueryKey, record);
        if (storage.getItem(signInQueryKey) !== record) throw Error('Return link was not retained');
        skipQuery = false;
      } catch { clearQuery(); warn(retentionNotice); }
    },
    restoreSignIn() {
      if (handledReturn) return;
      handledReturn = true;
      try {
        if (skipReturn) return;
        const route = storage.getItem('sign-in-view');
        const raw = skipQuery ? null : storage.getItem(signInQueryKey);
        if (route === null && raw === null) return;
        if (!isRoute(route)) throw Error('Invalid saved route');
        const url = new URL(host.location.href); url.hash = '#' + route;
        if (raw !== null) {
          const saved = decodeQuery(raw);
          for (const key of deepLinkKeys) if (!url.searchParams.has(key)) {
            for (const entry of saved.getAll(key)) url.searchParams.append(key, entry);
          }
        }
        host.history.replaceState(null, '', url.pathname + url.search + url.hash); sync();
      } catch { warn('The saved sign-in return is unavailable. Your current page and pending saves are unchanged.'); }
      finally { clearReturn(); }
    },
  };
}
export type Navigation = ReturnType<typeof createNavigation>;
