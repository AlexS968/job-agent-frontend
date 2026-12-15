import type { Request } from '../session/released-session.mjs';
export interface ReadRecovery { read: Request; cancel(): void }
export function createReadRecovery(options?: {
  fetcher?: Request; now?: () => number; budgetMs?: number; requestMs?: number;
  delayMs?: number; status?: (active: boolean, waking: boolean) => void;
}): ReadRecovery;
