import type { Profile } from '../../app/navigation.ts';

export const collections = {CURRENT: 'Current', HISTORICAL: 'Historical archive', DECISIONS: 'My decisions'};
export type Collection = keyof typeof collections;
export const sortKey = 'job-agent-vacancy-sort';
const sorts = {DEFAULT: 'Default order', SKILL_MATCH: 'Skill match', NEWEST: 'Newest first', OLDEST: 'Oldest first'};
export const controls = {
  skills: {label: 'Skills list', initial: 'NORMAL', options: {NORMAL: 'Normal', EXCLUDED: 'Excluded by Skills'}},
  ownerDecision: {label: 'Owner decision', initial: 'ALL', options: {ALL: 'All owner decisions', INTERESTED: 'Interested', NOT_INTERESTED: 'Not a fit', NEED_MORE_INFO: 'Needs clarification', NONE: 'No saved decision'}},
  status: {label: 'List scope', initial: 'ALL', options: {ALL: '', CANDIDATES: 'Role candidates and unclear roles', SHORTLIST: 'Country-confirmed shortlist', EXCLUDED: 'Excluded by the current assessment', UNASSESSED: 'Without a current assessment'}},
  source: {label: 'Source', initial: 'ALL', options: {ALL: 'All sources', LINKEDIN: 'LinkedIn alerts', HIMALAYAS: 'Himalayas', CAREER_BOARDS: 'Verified company career boards'}},
  sort: {label: 'Source date order', initial: 'DEFAULT', options: sorts},
  publication: {label: 'Source date evidence', initial: 'ALL', options: {ALL: 'All source dates', KNOWN: 'Known source dates', UNKNOWN: 'Unknown or unresolved source dates'}},
  publishedFrom: {label: 'Source date from (inclusive UTC date)', initial: ''},
  publishedTo: {label: 'Source date to (inclusive UTC date)', initial: ''},
  reviewed: {label: 'Owner review', initial: 'ALL', options: {ALL: 'All review states', UNREVIEWED: 'Unreviewed', REVIEWED: 'Reviewed: a saved decision exists'}},
  availability: {label: 'Source availability', initial: 'ALL', options: {ALL: 'All availability evidence', OPEN: 'Source-supported open', CLOSED: 'Source-supported closed', UNVERIFIED: 'Unverified'}},
  geography: {label: 'Advertised geography (independent of evaluation profile)', initial: 'ALL', options: {ALL: 'All advertised geographies', GERMANY: 'Germany', AUSTRIA: 'Austria', REMOTE_EUROPE: 'Remote Europe', REMOTE_WORLDWIDE: 'Remote Worldwide', UNKNOWN: 'Unknown or not classified by the current vocabulary'}},
  arrangement: {label: 'Advertised working arrangement', initial: 'ALL', options: {ALL: 'All arrangements', REMOTE: 'Remote', HYBRID: 'Hybrid', ONSITE: 'On-site', UNKNOWN: 'Unknown or conflicting'}},
};
export type Filter = keyof typeof controls;
export type Selection = Record<Filter, string> & {cohort: Collection};
export const filterKeys = Object.keys(controls) as Filter[];

export function readSort(storage: Storage) {
  try {
    const value = storage.getItem(sortKey);
    return value && Object.hasOwn(sorts, value) ? value : 'DEFAULT';
  } catch { return 'DEFAULT'; }
}
export function saveSort(storage: Storage, value: string | null) {
  try {
    if (value === null) storage.removeItem(sortKey);
    else storage.setItem(sortKey, value);
  } catch { /* The in-tab sort remains usable. */ }
}
export function selectionFor(cohort: Collection, sort: string): Selection {
  const values = Object.fromEntries(filterKeys.map(key => [key, controls[key].initial])) as Record<Filter, string>;
  return {...values, cohort, sort};
}
export function changeFilter(selection: Selection, key: Filter, value: string): Selection {
  const next = {...selection, [key]: value};
  if (next.publication === 'UNKNOWN') { next.publishedFrom = ''; next.publishedTo = ''; }
  return next;
}
export function listUrl(profile: Profile, selection: Selection, offset: number) {
  return '/vacancies?' + new URLSearchParams({profile, ...selection, offset: String(offset), limit: '20'});
}
export function dateRangeValid({publishedFrom, publishedTo}: Selection) {
  return !publishedFrom || !publishedTo || publishedFrom <= publishedTo;
}

export type PagePosition = {offset: number; visited: number[]};
export const initialPage: PagePosition = {offset: 0, visited: []};
export function nextPage(position: PagePosition, continuation: number | null): PagePosition {
  return continuation === null ? position : {offset: continuation, visited: [...position.visited, position.offset]};
}
export function previousPage(position: PagePosition): PagePosition {
  const offset = position.visited.at(-1);
  return offset === undefined ? position : {offset, visited: position.visited.slice(0, -1)};
}

export function knownPages(position: PagePosition, continuation: number | null): PagePosition[] {
  return [...position.visited.map((offset, index) => ({offset, visited: position.visited.slice(0, index)})),
    position, ...(continuation === null ? [] : [nextPage(position, continuation)])];
}
