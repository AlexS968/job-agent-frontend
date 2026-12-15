import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { ApplicationRuntime } from './runtime.ts';

const ApplicationContext = createContext<ApplicationRuntime | null>(null);
export function ApplicationProvider({runtime, children}: {runtime: ApplicationRuntime; children: ReactNode}) {
  useEffect(() => runtime.mount(), [runtime]);
  return <ApplicationContext.Provider value={runtime}>{children}</ApplicationContext.Provider>;
}
export function useApplication() {
  const runtime = useContext(ApplicationContext);
  if (!runtime) throw Error('Screens must use the shared ApplicationProvider.');
  const session = useSyncExternalStore(runtime.session.subscribe, runtime.session.getSnapshot);
  const navigation = useSyncExternalStore(runtime.navigation.subscribe, runtime.navigation.getSnapshot);
  const loading = useSyncExternalStore(runtime.subscribe, runtime.getSnapshot);
  return {runtime, session, navigation, loading};
}
