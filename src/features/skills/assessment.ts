import {object} from './api.ts';
import type {Kind,SkillRow} from './api.ts';

const v2Levels = ['None','Familiar','Basic','Confident','Expert'];
const theoryLevels = ['No knowledge','Theory only','Practical experience','Theory and practical experience'];
const proficiency = ['NONE','BASIC','GOOD','EXCELLENT'];
const languageLevels = ['none','A1','A2','B1','B2','C1','C2','native'];
const unassessed = 'Not assessed';
const unknown = 'Assessment unavailable';
export const classificationLabels = {HARD:'Hard',SOFT:'Soft',UNCLASSIFIED:'Unclassified'};

function levelLabel(value:unknown, labels:string[]) {
  if (value === null) return unassessed;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= labels.length) return unknown;
  return value + ' — ' + labels[value];
}
function cefr(value:unknown, empty:string) {
  return value == null ? empty : typeof value === 'string' && languageLevels.includes(value) ? 'CEFR: ' + value : unknown;
}
function certification(value:unknown) {
  const fact = object(value);
  if (!fact) return unknown;
  if (fact.held === false) return 'Not held';
  if (fact.held === null) return unassessed;
  if (fact.held !== true) return unknown;
  if (fact.expiry == null) return 'Held';
  if (typeof fact.expiry !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fact.expiry)) return unknown;
  const parsed = new Date(fact.expiry + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === fact.expiry ? 'Held until ' + fact.expiry : unknown;
}
function education(value:unknown) {
  const fact = object(value);
  if (!fact || typeof fact.type !== 'string' || !['ACADEMIC','VOCATIONAL','OTHER'].includes(fact.type)) return unknown;
  if (fact.level != null && (fact.type !== 'ACADEMIC' || typeof fact.level !== 'string' ||
      !['BACHELOR','MASTER','DOCTORATE'].includes(fact.level))) return unknown;
  if (fact.field != null && (typeof fact.field !== 'string' || [...fact.field].length > 160)) return unknown;
  return [fact.type,fact.level,fact.field].filter(Boolean).join(' · ');
}
function v2Label(payload:Record<string,unknown>, kind:Kind) {
  if (kind === 'TECHNOLOGY' || kind === 'COMPETENCY') return payload.fact == null ? levelLabel(payload.level,v2Levels) : unknown;
  if (payload.level != null) return unknown;
  if (kind === 'LANGUAGE') return cefr(payload.fact,unassessed);
  if (payload.fact === null) return unassessed;
  return kind === 'EDUCATION' ? education(payload.fact) : certification(payload.fact);
}
function legacyLabel(payload:Record<string,unknown>, kind:Kind) {
  if (kind === 'LANGUAGE') return cefr(payload.languageLevel,'Language level not assessed');
  if (kind === 'CERTIFICATION' || kind === 'EDUCATION') {
    if (payload.qualificationConfirmed === true) return 'Qualification confirmed';
    if (payload.qualificationConfirmed === false) return 'Qualification not held';
    return payload.qualificationConfirmed == null ? 'Qualification not assessed' : unknown;
  }
  if (payload.scale === 'THEORY_PRACTICE_V1') {
    const label = levelLabel(payload.score,theoryLevels);
    return label === unassessed || label === unknown ? label : label + ' (original theory/practice scale)';
  }
  if (payload.level == null || payload.level === 'NOT_ASSESSED') return unassessed;
  return typeof payload.level === 'string' && proficiency.includes(payload.level) ? 'Legacy proficiency — ' + payload.level : unknown;
}

export function assessmentLabel(row:Pick<SkillRow,'v2'|'legacy'|'kind'>) {
  const value = row.v2 ?? row.legacy;
  if (value == null) return unassessed;
  const payload = object(value);
  if (!payload) return unknown;
  if (!Object.hasOwn(payload,'level') && Object.hasOwn(payload,'classification') && !Object.hasOwn(payload,'fact')) {
    if (payload.classification == null) return 'Classification changed: Automatic';
    if (typeof payload.classification === 'string' && Object.hasOwn(classificationLabels,payload.classification)) {
      return 'Classification changed: ' + classificationLabels[payload.classification as SkillRow['classification']];
    }
    return unknown;
  }
  if (row.v2 != null && payload.scale !== 'v2.0') return unknown;
  return payload.scale === 'v2.0' ? v2Label(payload,row.kind) : legacyLabel(payload,row.kind);
}

export function frequencyLabel({frequency,frequencyComplete}:Pick<SkillRow,'frequency'|'frequencyComplete'>) {
  if (frequency === null) return 'Unknown';
  if (frequencyComplete) return String(frequency);
  return frequency > 0 ? '≥' + frequency + ' (partial)' : 'Unknown';
}
