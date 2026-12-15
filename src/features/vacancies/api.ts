import type { ProtectedTransport } from '../../api/transport.ts';
import type { Profile } from '../../app/navigation.ts';

export type RecordValue = Record<string, unknown>;
export const record = (value: unknown): RecordValue =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
export const text = (value: unknown) => typeof value === 'string' ? value : '';
export const strings = (value: unknown) => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
export const rows = (value: unknown) => Array.isArray(value) ? value.map(record) : [];
export const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export type Vacancy = RecordValue & {vacancyId: number; title: string};
export type Page = {items: Vacancy[]; total: number; nextOffset: number | null; pageLimitReached: boolean;
  counts: {normal: number; excluded: number} | null; enrichment: RecordValue};

function decodeCards(body: RecordValue): Vacancy[] {
  if (!Array.isArray(body.items)) throw new Error('Invalid vacancy response. Retry this read.');
  const ids = new Set<number>();
  return body.items.map(raw => {
    const item = record(raw);
    if (!count(item.vacancyId) || item.vacancyId === 0 || typeof item.title !== 'string' || ids.has(item.vacancyId)) {
      throw new Error('Invalid vacancy response. Retry this read.');
    }
    ids.add(item.vacancyId);
    return {...item, vacancyId: item.vacancyId, title: item.title};
  });
}
export function decodePage(value: unknown, profile: Profile, selected: string, offset: number): Page {
  const body = record(value);
  const items = decodeCards(body);
  const {total, nextOffset} = body;
  if (body.profile !== profile || body.offset !== offset || !count(total) || items.length > 20 ||
      (items.length > 0 && offset + items.length > total) ||
      (nextOffset !== null && (!count(nextOffset) || !items.length || nextOffset !== offset + items.length || nextOffset > 1000 || nextOffset >= total))) {
    throw new Error('Invalid vacancy page. Retry this read.');
  }
  const {normal, excluded} = record(body.skillsCounts);
  if (body.skills !== selected || !count(normal) || !count(excluded) || total !== (selected === 'EXCLUDED' ? excluded : normal)) {
    throw new Error('Skills list counts are unavailable or inconsistent. Retry this read.');
  }
  return {items, total, nextOffset, pageLimitReached: body.pageLimitReached === true,
    counts: {normal, excluded}, enrichment: record(body.enrichment)};
}

function exactCard(profile: Profile, vacancyId: number, expected?: string) {
  const query = new URLSearchParams({profile, vacancyId: String(vacancyId), source: 'ALL', status: 'ALL', limit: '1'});
  if (expected) query.set('expectedCalculationId', expected);
  return '/vacancies?' + query;
}
function decodeExact(value: unknown, profile: Profile, id: number) {
  const body = record(value);
  const [item, extra] = decodeCards(body);
  if (body.profile !== profile || !item || extra || item.vacancyId !== id) {
    throw new Error('The selected vacancy context is unavailable.');
  }
  return item;
}

export function evidenceIdentity(item: Vacancy) {
  const exclusion = record(item.skillsExclusion);
  const id = exclusion.calculationId;
  return typeof id === 'string' && /^[1-9][0-9]{0,15}$/.test(id) && BigInt(id) <= BigInt(Number.MAX_SAFE_INTEGER) ? id : undefined;
}

export async function readDetails(api: Pick<ProtectedTransport, 'read'>, profile: Profile, item: Vacancy, signal: AbortSignal, offset = 0) {
  const decode = (value: unknown) => decodeExact(value, profile, item.vacancyId);
  const expected = evidenceIdentity(item);
  const original = record(item.skillsExclusion);
  const full = await api.read(exactCard(profile, item.vacancyId, expected), decode, signal);
  const current = record(full.skillsExclusion);
  const review = (card: Vacancy) => record(card.reviewContext).hash;
  const sourceChanged = original.sourceId != null && original.sourceId !== current.sourceId;
  if (review(item) !== review(full) || sourceChanged) return {item: full, updated: true, reason: null};
  if (!expected || original.sourceId == null) return {item: full, updated: record(full.comparison).reasonContext === 'UPDATED', reason: null};
  const query = new URLSearchParams({profile, view: 'skills', action: 'card', vacancyId: String(item.vacancyId),
    sourceId: String(original.sourceId), expectedCalculationId: expected, offset: String(offset), limit: '20'});
  signal.throwIfAborted();
  const reason = await api.read('/vacancies?' + query, value => {
    const body = record(value);
    if (typeof body.state !== 'string' || body.expectedCalculationId !== expected ||
        !['UNCHANGED', 'UPDATED'].includes(text(body.reasonContext))) throw new Error('Invalid Skills evidence response.');
    if (body.nextOffset != null && (!count(body.nextOffset) || body.nextOffset <= offset ||
        body.nextOffset > 1024 || !Array.isArray(body.items) || body.items.length === 0)) throw new Error('Invalid Skills evidence continuation.');
    return body;
  }, signal);
  if ((offset > 0 && reason.reasonContext === 'UPDATED' && reason.identity !== expected) || reason.state === 'CONTEXT_CHANGED' || (reason.sourceId != null && reason.sourceId !== current.sourceId) ||
      (reason.sourceRevision != null && reason.sourceRevision !== current.sourceRevision) ||
      (reason.state === 'CURRENT' && reason.identity !== evidenceIdentity(full))) {
    signal.throwIfAborted();
    const refreshed = await api.read(exactCard(profile, item.vacancyId), decode, signal);
    return {item: refreshed, updated: true, reason: null};
  }
  return {item: full, updated: reason.reasonContext === 'UPDATED' || record(full.comparison).reasonContext === 'UPDATED', reason};
}

export function readError(error: unknown, details = false) {
  if (record(error).name === 'AbortError') {
    return details ? 'This details read was interrupted. Retry details.' : 'This vacancy read was interrupted. Retry this read.';
  }
  const status = record(error).status;
  if (status === 401 || status === 403 || record(error).code === 'SESSION_ENDED') return 'Access expired or denied. Sign in again.';
  if (status === 400) return 'Check the selected filters and the From/To publication-date range, then retry.';
  if (status === 413) return details ? 'Stored details exceed the byte limit. Use the original posting.' :
    'Stored data exceeds the response limit. No vacancies were skipped; report this selection for correction.';
  if (status === 503) return 'This read or current/archive classification is unavailable. Retry later; saved decisions remain accessible.';
  if (error instanceof SyntaxError) return 'Invalid vacancy response. Retry this read.';
  return error instanceof Error ? error.message : 'Vacancies could not be loaded. Please retry later.';
}

export type ReadState<T> = {data?: T; error?: string};
export function startRead<T>(request: (signal: AbortSignal) => Promise<T>, publish: (state: ReadState<T>) => void, details = false) {
  const controller = new AbortController();
  let current = true;
  void request(controller.signal).then(data => {
    if (current && !controller.signal.aborted) publish({data});
  }).catch(error => {
    if (current && !controller.signal.aborted) publish({error: readError(error, details)});
  });
  return () => { current = false; controller.abort(); };
}
