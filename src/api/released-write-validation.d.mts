export interface DecisionRequest {
  requestId: string; profile: 'alex-de' | 'alex-at'; vacancyId: number;
  context: {version: 'review-v1'; hash: string};
  decision: 'INTERESTED' | 'NOT_INTERESTED' | 'NEED_MORE_INFO'; reason?: string | null; reasons?: string[];
}
export interface SkillRequest {
  action: 'skills_inventory' | 'skills_v2_assess' | 'skills_v2_classify' | 'skills_v2_activate' | 'skills_v2_override' | 'skills_llm_dictionary';
  profile: 'alex-de' | 'alex-at' | 'ALL'; requestId: string; expectedRevision: string;
  skillId?: string; payload: Record<string, unknown>;
}
export function validPendingDecision(value: unknown, profile: string, vacancyId: number): value is DecisionRequest;
export function validSkillRequest(value: unknown): value is SkillRequest;
export function requestReasons(value: {reason?: string | null; reasons?: string[]}): string[];
export function skillCanonical(value: unknown): string;
export function skillUuid(value: unknown): value is string;

export const decisionReasons: Readonly<Record<DecisionRequest['decision'], readonly string[]>>;
export function canonicalReasons(decision: DecisionRequest['decision'], values: string[]): string[];
