import type {Overrides} from './comparison/override.ts';
import {useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import type {Profile} from '../../app/navigation.ts';
import type {ProtectedTransport} from '../../api/transport.ts';
import {decodePage, record, rows, startRead, text} from './api.ts';
import type {Page, ReadState} from './api.ts';
import {grouped, sections} from './presentation.ts';
import {changeFilter, collections, controls, dateRangeValid, filterKeys, initialPage, listUrl, nextPage, previousPage, readSort, saveSort, selectionFor} from './selection.ts';
import type {Collection, Filter, Selection} from './selection.ts';
import {listenForDateCommit} from './dateCommit.ts';
import type {Decisions} from './decisions/coordinator.ts';
import {decisionAffectsList, reviewContext} from './decisions/contract.ts';
import {DecisionEditor} from './decisions/DecisionEditor.tsx';
import {RecoveryPanel} from './decisions/RecoveryPanel.tsx';
import type {Vacancy} from './api.ts';
import {country, VacancyCard} from './VacancyCard.tsx';

const scopes: Record<Collection, string> = {CURRENT: 'All current observations', HISTORICAL: 'All historical observations', DECISIONS: 'All saved decisions'};
const firstFilters: Filter[] = ['ownerDecision', 'status', 'source', 'sort'];
const collectionsList = Object.keys(collections) as Collection[];
const filterText = (key: Filter, value: string, cohort: Collection) => {
  if (key === 'status' && value === 'ALL') return scopes[cohort];
  const control = controls[key];
  return 'options' in control ? (control.options as Record<string, string>)[value] : value;
};
function DateControl({id, value, disabled, commit}: {
  id: string; value: string; disabled: boolean; commit: (value: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (field.current) field.current.value = value;
  }, [value, disabled]);
  useLayoutEffect(() => {
    const input = field.current;
    if (input) return listenForDateCommit(input, value, commit);
  }, [value, commit]);
  return <input ref={field} id={id} type="date" min="0001-01-01" max="9999-12-31"
    aria-describedby="publication-filter-help" defaultValue={value} disabled={disabled}/>;
}

function FilterControl({name, selection, change, displayedSort}: {
  name: Filter; selection: Selection; change: (key: Filter, value: string) => void; displayedSort: string;
}) {
  const descriptor = controls[name];
  const id = 'vacancy-' + name;
  return <div className="filter"><label htmlFor={id}>{descriptor.label}</label>
    {'options' in descriptor ? <select id={id} value={name === 'sort' ? displayedSort : selection[name]}
      onChange={event => change(name, event.target.value)}>
      {Object.keys(descriptor.options).map(value => <option key={value} value={value}>{filterText(name, value, selection.cohort)}</option>)}
    </select> : <DateControl id={id} value={selection[name]} disabled={selection.publication === 'UNKNOWN'}
      commit={value => change(name, value)}/>}
  </div>;
}

const notices: Record<string, string> = {
  BUDGET_EXHAUSTED: 'Acquisition allowance is exhausted. Check Source report; this is not proof of account exhaustion.',
  CHECKPOINT_REQUIRED: 'Acquisition accounting requires a verified checkpoint. See Source report.',
  CHECKPOINT_EXPIRED: 'Acquisition accounting needs renewal. See Source report.',
  UNACCOUNTED_USAGE: 'Acquisition usage requires reconciliation. See Source report.',
  ACCOUNTING_MISMATCH: 'Acquisition accounting needs operator attention. See Source report.',
};

export function PageStatus({page, offset, profile, selection}: {page: Page; offset: number; profile: Profile; selection: Selection}) {
  const range = page.items.length ? (offset + 1) + '–' + (offset + page.items.length) + ' of ' + page.total : '0 of ' + page.total;
  return <>{collections[selection.cohort]} · {range} · {country(profile)}. {page.items.length ?
    'Results reflect this request; new intake may change later pages.' : 'No matching observations. Reset filters or choose another collection.'}
    {page.pageLimitReached && ' Pagination limit reached; narrow the filters to inspect more matches.'}</>;
}

export type VacancyBookmark = {returnId?:number;selection?:Selection;position?:typeof initialPage};
function Results({api, profile, selection, onRanked, decide, overrides,bookmark,restore}: {
  bookmark?:VacancyBookmark;restore:boolean;
  api: Pick<ProtectedTransport, 'read'>; profile: Profile; selection: Selection; onRanked: () => void; decide?: Decisions; overrides?:Overrides;
}) {
  const [position, setPosition] = useState(()=>restore && bookmark?.selection===selection ? bookmark.position ?? initialPage : initialPage);
  useLayoutEffect(()=>{
    if (bookmark) {
      bookmark.selection=selection;
      bookmark.position=position;
    }
  },[bookmark,selection,position]);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ReadState<Page>>({});
  const [visible, setVisible] = useState<{page: Page; offset: number}>();
  const status = useRef<HTMLParagraphElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const focusPage = useRef(false);
  const {offset, visited} = position;
  const valid = dateRangeValid(selection);
  useEffect(() => {
    if (!valid) return;
    const ticket = overrides?.beginRead() ?? 0;
    return startRead(signal => api.read(listUrl(profile, selection, offset),
      body => decodePage(body, profile, selection.skills, offset), signal), next => {
      setState(next);
      if (next.data) {
        next.data.items.forEach(item => overrides?.observe(item,profile,ticket));
        setVisible({page: next.data, offset});
        if (next.data.items.some(item => record(item.comparison).formulaVersion === 'v2.0')) onRanked();
      }
    });
  }, [api, profile, selection, offset, attempt, valid, onRanked, overrides]);
  useEffect(() => {
    if (state.data && bookmark?.returnId) {
      const card = results.current?.querySelector<HTMLElement>('[data-vacancy-id="'+bookmark.returnId+'"]');
      const section = card?.closest('details');
      if (section) section.open = true;
      (card ?? status.current)?.focus();
      delete bookmark.returnId;
    }
    if (state.data && focusPage.current) {
      focusPage.current = false;
      status.current?.focus();
      status.current?.scrollIntoView?.({block: 'start'});
    }
  }, [state.data]);

  function move(next: typeof initialPage) {
    focusPage.current = true;
    setState({});
    setPosition(next);
  }
  const page = state.data;
  const messages = [...new Set(rows(page?.enrichment.notices).map(notice =>
    notices[text(notice.reason)] ?? 'Acquisition requires operator review. See Source report.'))];
  return <>
    {page?.counts && <p role="status">Normal: {page.counts.normal} · Excluded by Skills: {page.counts.excluded} · Selected list total: {page.total}</p>}
    {messages.length > 0 && <p className="warning" role="status">{messages.join(' ')}</p>}
    <p ref={status} role="status" tabIndex={-1}>{!valid ? 'Check the From/To publication-date range.' :
      state.error ? country(profile) + ' vacancies could not be loaded. ' + state.error :
      page ? <PageStatus page={page} offset={offset} profile={profile} selection={selection}/> : 'Loading vacancies…'}</p>
    {state.error && <button type="button" onClick={() => {setState({}); setAttempt(a => a + 1);}}>Retry this read</button>}
    {visible && <div ref={results} key={visible.offset} aria-busy={!page && !state.error}>
      {grouped(visible.page.items, selection.sort).map(({section, items}, index) => {
        const cards = items.map(item => <DecisionCard key={item.vacancyId} item={item} profile={profile} api={api} suspended={!page} service={decide} overrides={overrides}/>);
        if (section === 'BLOCKERS') return <details key={index}><summary>Blockers</summary>{cards}</details>;
        return section ? <section key={index}><h2>{sections[section]}</h2>{cards}</section> : <div key={index}>{cards}</div>;
      })}
    </div>}
    {page && <nav className="pagination" aria-label="Vacancy pages">
      {visited.length > 0 && <button type="button" onClick={() => move(previousPage(position))}>Previous</button>}
      {page.nextOffset !== null && <button type="button" onClick={() => {
        if (page.nextOffset !== null) move(nextPage(position, page.nextOffset));
      }}>Next</button>}
    </nav>}
  </>;
}

function DecisionCard({item,profile,api,suspended,service,overrides}: {
  item:Vacancy; profile:Profile; api:Pick<ProtectedTransport,'read'>; suspended:boolean; service?:Decisions; overrides?:Overrides;
}) {
  return <VacancyCard item={item} profile={profile} api={api} suspended={suspended} overrides={overrides} decorate={service?.card}
    decision={service ? current => <DecisionEditor key={reviewContext(current.reviewContext)?.hash} item={current} service={service}/> : undefined}/>;
}

const emptySubscription = () => () => {};
const noRevision = () => 0;

export function Vacancies({storage, profile, api, decisions, overrides,bookmark}: {bookmark?:VacancyBookmark; storage: Storage; profile: Profile; api: Pick<ProtectedTransport, 'read'>; decisions?: Decisions; overrides?:Overrides}) {
  const [selection, select] = useState(() => (bookmark?.returnId && bookmark.selection) || selectionFor('CURRENT', readSort(storage)));
  const [ranked, setRanked] = useState(false);
  const markRanked = useRef(() => setRanked(true)).current;
  const [filterOpen, setFilterOpen] = useState(() => !globalThis.matchMedia?.('(max-width:640px)').matches);
  const [revision, bump] = useState(0);
  const [dateReset, resetDates] = useState(0);
  useEffect(() => {
    const narrow = globalThis.matchMedia?.('(max-width:640px)');
    if (!narrow) return;
    const resize = (event: MediaQueryListEvent) => setFilterOpen(!event.matches);
    narrow.addEventListener('change', resize);
    return () => narrow.removeEventListener('change', resize);
  }, []);
  useSyncExternalStore(decisions?.subscribe ?? emptySubscription, decisions?.getSnapshot ?? noRevision, decisions?.getSnapshot ?? noRevision);
  const confirmed = decisions?.saveRevision() ?? 0;
  const refreshOnSave = decisionAffectsList(selection);
  const displayedSort = selection.sort === 'DEFAULT' && ranked ? 'SKILL_MATCH' : selection.sort;
  function change(key: Filter, value: string, persist = true) {
    if (key === 'sort' && persist) saveSort(storage, value);
    select(current => changeFilter(current, key, value));
    bump(n => n + 1);
  }
  function choose(cohort: Collection) {
    resetDates(value => value + 1);
    select(selectionFor(cohort, readSort(storage)));
    bump(n => n + 1);
  }
  function reset() {
    saveSort(storage, null);
    choose('CURRENT');
  }
  const active = filterKeys.filter(key => selection[key] !== controls[key].initial);
  const control = (name: Filter) => <FilterControl key={'options' in controls[name] ? name : name + ':' + profile + ':' + dateReset} name={name} selection={selection} change={change} displayedSort={displayedSort}/>;
  return <>
    <nav className="collections" aria-label="Vacancy collections">{collectionsList.map(cohort =>
      <button key={cohort} type="button" aria-pressed={selection.cohort === cohort} onClick={() => choose(cohort)}>{collections[cohort]}</button>)}</nav>
    <h2>{collections[selection.cohort]}</h2>
    {control('skills')}
    <p className="context">{country(profile)} evaluation profile — vacancy review</p>
    <details open={filterOpen} onToggle={event => { if (event.target === event.currentTarget) setFilterOpen(event.currentTarget.open); }}>
      <summary className="mobile-filter-summary">Filters ({active.length})</summary>
      <div className="primary-filters">{firstFilters.map(control)}</div>
      <details><summary>More filters ({active.length})</summary><div className="secondary-filters">
        {filterKeys.filter(key => key !== 'skills' && !firstFilters.includes(key)).map(control)}
      </div></details>
      <div id="active-filters" aria-label="Active filters">{active.map(key =>
        <button key={key} type="button" aria-label={'Remove ' + controls[key].label + ' filter'} onClick={() => change(key, controls[key].initial, false)}>
          {controls[key].label}: {filterText(key, selection[key], selection.cohort)} ×
        </button>)}</div>
      <button id="reset-vacancy-filters" type="button" onClick={reset}>Reset filters</button>
      <details><summary>How filters and counts work</summary>
        <p id="publication-filter-help">Filters combine with AND. Date ranges select known publication or update dates in UTC. Date-only claims have no assumed time. Unknown dates sort last.</p>
        <p>Counts are distinct stored vacancies for this selection. Re-fetching an old vacancy does not make it new. The historical archive does not refresh old assessments. My decisions spans both collections.</p>
        <p>Unknown pay or work-country eligibility is not a confirmed exclusion. Owner decisions do not change selection criteria.</p>
      </details>
    </details>
    <p className="caveat">Facts are source claims and may be unverified. Advertised location is not permission to work. Details retains evidence and uncertainty.</p>
    {confirmed > 0 && <p role="status">Decision saved. Earlier decisions remain in history.</p>}
    {decisions && <RecoveryPanel key={profile} service={decisions} overrides={overrides}
      draw={item => <DecisionCard item={item} profile={profile} api={api} suspended={false} service={decisions} overrides={overrides}/>}/>}
    <Results bookmark={bookmark} restore={revision===0 && confirmed===0} key={profile + ':' + revision + ':' + (refreshOnSave ? confirmed : 0)}
      selection={selection} profile={profile} api={api} onRanked={markRanked} decide={decisions} overrides={overrides}/>
  </>;
}
