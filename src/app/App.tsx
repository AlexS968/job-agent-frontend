import {SourceReport} from '../features/reports/SourceReport.tsx';
import {MarketAnalysis} from '../features/reports/MarketAnalysis.tsx';
import {defaults} from '../features/reports/reads.ts';
import {createEditor} from '../features/skills/editor/model.ts';
import type {VacancyBookmark} from '../features/vacancies/Vacancies.tsx';
import {createSkillsRecovery} from '../features/skills/recovery/coordinator.ts';
import {createSkillsBookmark} from '../features/skills/api.ts';
import {Skills} from '../features/skills/Skills.tsx';
import {createOverrides} from '../features/vacancies/comparison/override.ts';
import { useLayoutEffect, useMemo, useState } from 'react';
import { routes } from './navigation.ts';
import type { Route } from './navigation.ts';
import { useApplication } from './context.tsx';
import { createDecisions } from '../features/vacancies/decisions/coordinator.ts';
import { Vacancies } from '../features/vacancies/Vacancies.tsx';

// The application name next to the mark provides its accessible label.
function BrandIcon() {
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="40" height="40" aria-hidden="true" focusable="false">
    <rect width="64" height="64" fill="#153e75"/>
    <circle cx="28" cy="28" r="12" fill="none" stroke="#fff" strokeWidth="4"/>
    <line x1="37" y1="37" x2="49" y2="49" stroke="#fff" strokeWidth="4.5" strokeLinecap="round"/>
    <path d="M22 28.5l4.2 4.2 7.3-8.4" fill="none" stroke="#f0a04b" strokeWidth="3.5"
          strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

const labels: Record<Route, string> = {vacancies: 'Vacancies', skills: 'Skills', 'source-report': 'Source Report', 'market-analysis': 'Market Analysis'};
export function App({storage}: {storage: Storage}) {
  const {runtime, session, navigation, loading} = useApplication();
  useLayoutEffect(()=>{
    document.title='Job Agent '+labels[navigation.route];
  },[navigation.route]);
  const [actionError, setActionError] = useState('');
  const [reportFilters,setReportFilters] = useState(defaults);
  useLayoutEffect(()=>setReportFilters(defaults),[session.owner,session.generation]);
  const signedIn = session.state === 'active';
  const decisions = useMemo(() => createDecisions({
    profile: navigation.profile, api: runtime.api, pending: runtime.pending,
    current: () => {
      const currentSession = runtime.session.getSnapshot(), currentNav = runtime.navigation.getSnapshot();
      return Boolean(session.owner) && currentSession.state === 'active' && currentSession.owner === session.owner &&
        currentSession.generation === session.generation && currentNav.route === 'vacancies' &&
        currentNav.profile === navigation.profile && currentNav.generation === navigation.generation;
    },
    writable: () => runtime.getSnapshot().config?.feedbackEnabled === true,
  }), [runtime, session.owner, session.generation, navigation.profile, navigation.generation]);
  const overrides = useMemo(() => createOverrides(runtime),[runtime,session.owner,session.generation]);
  const authority = session.state === 'active' ? session.owner : undefined;
  const skillsBookmark = useMemo(() => createSkillsBookmark(),[authority,session.generation]);
  const recovery = useMemo(() => createSkillsRecovery(runtime,overrides),
    [runtime,overrides,session.owner,session.generation,navigation.generation]);
  const editor = useMemo(()=>createEditor(runtime,recovery.current),[runtime,recovery]);
  const vacancyBookmark = useMemo<VacancyBookmark>(()=>({}),[authority,session.generation,navigation.profile]);
  const assessment = navigation.route === 'skills' ? runtime.assessment.current() : undefined;
  useLayoutEffect(()=>{
    if (assessment) vacancyBookmark.returnId = assessment.returnTo.vacancyId;
  },[assessment,vacancyBookmark]);
  async function signIn() {
    setActionError('');
    try { window.location.assign(await runtime.signIn()); }
    catch { setActionError('Sign-in is unavailable. Retry without replacing pending requests.'); }
  }
  return <main>
    <header>
      <div className="brand"><BrandIcon /><p>Job Agent AI <span>Vacancy review</span></p></div>
      {signedIn && <nav id="site-navigation" aria-label="Job Agent">
        {routes.map(route => <a key={route} href={'#' + route} aria-current={navigation.route === route ? 'page' : undefined}>{labels[route]}</a>)}
      </nav>}
      {!signedIn && <button id="signin" type="button" disabled={session.state === 'checking'} onClick={() => void signIn()}>Sign in</button>}
      {(signedIn || session.logoutUnconfirmed) && <button id="signout" type="button" onClick={() => {
        setActionError(''); void runtime.session.logout().catch(() => {});
      }}>{session.logoutUnconfirmed ? 'Retry sign out' : 'Sign out'}</button>}
    </header>
    {!signedIn && <section id="welcome"><h1>Your vacancy review, in one place</h1><p>Browse stored opportunities and keep your decisions across web and Telegram.</p></section>}
    <div id="read-loading" role="status" aria-live="polite" hidden={!loading.active}>
      <span className="loading-spinner" aria-hidden="true" />{loading.waking ? 'The database is waking up…' : 'Loading data…'}
    </div>
    <p id="auth-state" role="status">{actionError || session.message || (session.state === 'checking' ? 'Checking session…' : '')}</p>
    {loading.returnNotice && <p id="sign-in-return-state" className="caveat" role="status">{loading.returnNotice}</p>}
    {loading.configError && <p className="warning" role="status">{loading.configError}</p>}
    {!signedIn && session.state !== 'checking' && session.checkFailed && <button type="button" onClick={() => { void runtime.session.ensure().catch(() => {}); }}>Retry session check</button>}
    {signedIn && <>
      {navigation.route !== 'skills' && <nav id="profiles" aria-label="Evaluation profile">
        <button type="button" aria-pressed={navigation.profile === 'alex-de'} onClick={() => runtime.navigation.setProfile('alex-de')}>Germany</button>
        <button type="button" aria-pressed={navigation.profile === 'alex-at'} onClick={() => runtime.navigation.setProfile('alex-at')}>Austria</button>
      </nav>}
      <section id={navigation.route + '-outlet'} aria-labelledby="screen-heading"
        key={session.generation + ':' + session.owner + ':' + navigation.route +
          (navigation.route === 'vacancies' ? '' : ':' + navigation.profile)}>
        <h1 id="screen-heading">{labels[navigation.route]}</h1>
        {navigation.route === 'vacancies' ? <Vacancies bookmark={vacancyBookmark} storage={storage} profile={navigation.profile} api={runtime.api} decisions={decisions} overrides={overrides}/> :
          navigation.route === 'skills' ? <Skills editor={editor} key={navigation.generation} query={navigation.query} target={assessment} bookmark={skillsBookmark}
            api={runtime.api} pending={runtime.pending} recovery={recovery} returnToVacancies={() => runtime.navigation.navigate('vacancies')}/> :
          navigation.route === 'source-report' ? <SourceReport key={navigation.generation} api={runtime.api} profile={navigation.profile}
            filters={reportFilters} change={setReportFilters}/> : <MarketAnalysis key={navigation.generation} api={runtime.api}/>}
      </section>
    </>}
  </main>;
}
