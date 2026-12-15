import type {Profile, Navigation} from './navigation.ts';

export interface AssessmentTarget {
  skillId:string;
  profile:Profile;
  vacancyId:number;
  sourceId:number;
  sourceRevision:string;
  calculationId:string;
  draft?:'zero';
  returnTo:{route:'vacancies'; profile:Profile; query:string; vacancyId:number};
}
type Authority = {state:string; owner?:string; generation:number};

// In-memory intent is scoped to the issuing authority and navigation. The Skills
// consumer must re-read card and assessment context before offering a draft.
export function createAssessmentNavigation(navigation:Navigation, authority:() => Authority) {
  let link: {target:AssessmentTarget; session:Authority; navigationGeneration:number} | undefined;
  return {
    open(target:Omit<AssessmentTarget,'returnTo'>) {
      const session = authority(), origin = navigation.getSnapshot();
      if (session.state !== 'active' || !session.owner || origin.route !== 'vacancies' || origin.profile !== target.profile) return;
      const next = {target:{...target,returnTo:{route:'vacancies' as const,profile:origin.profile,query:origin.query,vacancyId:target.vacancyId}},
        session,navigationGeneration:origin.generation+1};
      link = next;
      try { navigation.navigate('skills'); }
      catch (error) { if (link === next) link = undefined; throw error; }
      const arrived = navigation.getSnapshot();
      if (link === next && (arrived.route !== 'skills' || arrived.generation !== next.navigationGeneration ||
          arrived.profile !== origin.profile || arrived.query !== origin.query)) link = undefined;
    },
    current() {
      const session = authority(), nav = navigation.getSnapshot();
      if (!link || session.state !== 'active' || link.session.owner !== session.owner ||
          link.session.generation !== session.generation || nav.route !== 'skills' || nav.profile !== link.target.profile || nav.query !== link.target.returnTo.query ||
          link.navigationGeneration !== nav.generation) return undefined;
      return link.target;
    },
  };
}
