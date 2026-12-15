import type { Profile, Route } from './navigation.ts';
import type { ProtectedTransport } from '../api/transport.ts';
import type { PendingWrites } from '../api/pending.ts';

// A feature owns its DOM/drafts; shared services retain authentication and writes.
export interface ScreenServices {
  readonly profile: Profile; readonly route: Route; readonly query: string;
  readonly api: ProtectedTransport; readonly pending: PendingWrites;
  readonly signal: AbortSignal;
}
// UI-4 must remove handlers/timers/subscriptions and clear only this host on dispose.
export type LegacyReportMount = (host: HTMLElement, services: ScreenServices) => () => void;
