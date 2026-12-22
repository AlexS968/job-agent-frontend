/* Shared retained-write contract for the legacy renderer and React adapter. */
// String relational comparison is locale-independent UTF-16 ordering, like default sort.
function canonicalCompare(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}
function exactKeys(value, expected) {
  const keys = Object.keys(value);
  return keys.length === expected.length && expected.every(key => Object.hasOwn(value, key));
}
const decisionReasons = Object.freeze({
  INTERESTED: Object.freeze([]),
  NOT_INTERESTED: Object.freeze(["ROLE_MISMATCH", "SENIORITY", "LOCATION_OR_WORK_COUNTRY", "REMOTE_POLICY",
    "SALARY", "TECH_STACK", "COMPANY_OR_BUSINESS_MODEL", "OTHER"]),
  NEED_MORE_INFO: Object.freeze(["WORK_COUNTRY_UNCONFIRMED", "SALARY_UNKNOWN", "REMOTE_POLICY_UNKNOWN",
    "ROLE_DETAILS_UNKNOWN", "OTHER"])
});
function requestReasons(value) {
  return Object.hasOwn(value, "reasons") ? value.reasons : (value.reason ? [value.reason] : []);
}
function canonicalReasons(decision, values) {
  const allowed = decisionReasons[decision];
  if (!allowed || !Array.isArray(values) || values.some(x => typeof x !== "string" || !allowed.includes(x))
      || new Set(values).size !== values.length || (decision === "NEED_MORE_INFO" && !values.length)
      || (decision === "NOT_INTERESTED" && values.length !== 1)
      || (decision === "INTERESTED" && values.length)) throw Error("Choose valid reasons.");
  return allowed.filter(x => values.includes(x));
}
function validPendingDecision(saved, selectedProfile, vacancyId) {
  return saved && (exactKeys(saved, ["context", "decision", "profile", "reason", "requestId", "vacancyId"]) || exactKeys(saved, ["context", "decision", "profile", "reasons", "requestId", "vacancyId"]))
    && typeof saved.requestId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(saved.requestId)
    && ["alex-de", "alex-at"].includes(saved.profile) && saved.profile === selectedProfile
    && Number.isSafeInteger(saved.vacancyId) && saved.vacancyId === vacancyId
    && saved.context && exactKeys(saved.context, ["hash", "version"])
    && saved.context.version === "review-v1" && typeof saved.context.hash === "string" && /^[0-9a-f]{64}$/.test(saved.context.hash)
    && Object.hasOwn(decisionReasons, saved.decision)
    && (Object.hasOwn(saved, "reasons") ? (() => {
      try { return JSON.stringify(canonicalReasons(saved.decision, saved.reasons)) === JSON.stringify(saved.reasons); }
      catch { return false; }
    })() : (saved.decision === "INTERESTED" ? saved.reason === null : decisionReasons[saved.decision].includes(saved.reason)));
}
const skillLevels = ["NOT_ASSESSED", "NONE", "BASIC", "GOOD", "EXCELLENT"];
const skillUuid = value => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const skillCanonical = value => JSON.stringify(value, function(_key, item) {
  return item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort(canonicalCompare).map(key=>[key,item[key]])) : item;
});
function validSkillRequest(data) {
  if(!data || !["alex-de","alex-at","ALL"].includes(data.profile) || !skillUuid(data.requestId) || data.requestId[14]!=="4" || !/^[89ab]$/.test(data.requestId[19]) || !skillUuid(data.expectedRevision)) return false;
  const assessmentKeys = ["action", "expectedRevision", "payload", "profile", "requestId", "skillId"];
  const actionKeys = ["action", "expectedRevision", "payload", "profile", "requestId"];
  if(data.action==="skills_v2_classify")return exactKeys(data, assessmentKeys) &&
    skillUuid(data.skillId) && exactKeys(data.payload||{}, ["classification", "dictionaryVersion"]) &&
    [null,"HARD","SOFT","UNCLASSIFIED"].includes(data.payload.classification);
  if(data.action==="skills_llm_dictionary") {
    const p=data.payload;
    return exactKeys(data, actionKeys) && data.profile!=="ALL" && p &&
      exactKeys(p,["vacancyId","sourceId","extractionId","nameKey","decision","targetSkillId"]) &&
      [p.vacancyId,p.sourceId].every(v=>Number.isSafeInteger(v)&&v>0) && typeof p.extractionId==="string" && /^[1-9][0-9]{0,15}$/.test(p.extractionId) &&
      typeof p.nameKey==="string" && p.nameKey.length>0 && p.nameKey.length<=80 && p.nameKey===p.nameKey.trim().normalize("NFC").toLowerCase().normalize("NFC") &&
      ["ACCEPT","REJECT","LINK"].includes(p.decision) && (p.decision==="LINK"?skillUuid(p.targetSkillId):p.targetSkillId===null);
  }
  if(data.action==="skills_v2_override")return exactKeys(data, actionKeys) &&
    data.profile!=="ALL"&&typeof data.payload?.identity==="string"&&skillUuid(data.payload.alternative);
  if(data.action==="skills_v2_activate")return exactKeys(data, actionKeys)&&data.profile==="ALL"&&skillCanonical(data.payload)==='{"confirm":true}';
  if(!exactKeys(data, assessmentKeys) || !skillUuid(data.skillId))return false;
  const p=data.payload;
  if(data.action==="skills_v2_assess")return p?.scale==="v2.0" && ["self","migration_confirmed"].includes(p.source)
    && (p.level===null || Number.isInteger(p.level)&&p.level>=0&&p.level<=4)
    && [null,"HARD","SOFT","UNCLASSIFIED"].includes(p.classification)
    && typeof p.dictionaryVersion==="string" && Array.isArray(p.from) && p.from.every(skillUuid);
  if(data.action!=="skills_inventory" || !p || !exactKeys(p, ["dictionaryVersion", "evidence", "from", "languageLevel", "level", "qualificationConfirmed", "version", "years"]))return false;
  return skillLevels.includes(p.level) && (p.years===null || typeof p.years==="number" && Number.isFinite(p.years) && p.years>=0 && p.years<=100)
    && (p.version===null || typeof p.version==="string" && p.version.length>0 && p.version.length<=80)
    && [null,"A1","A2","B1","B2","C1","C2"].includes(p.languageLevel)
    && (p.qualificationConfirmed===null || typeof p.qualificationConfirmed==="boolean")
    && (!(p.languageLevel!==null || p.qualificationConfirmed!==null) || p.level==="NOT_ASSESSED")
    && typeof p.evidence==="string" && new TextEncoder().encode(p.evidence).length<=512
    && typeof p.dictionaryVersion==="string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(p.dictionaryVersion)
    && Array.isArray(p.from) && p.from.length<=256 && p.from.every(skillUuid) && new Set(p.from).size===p.from.length
    && JSON.stringify(p.from)===JSON.stringify([...p.from].sort(canonicalCompare));
}

if (typeof module !== "undefined") module.exports = {decisionReasons, canonicalReasons, validPendingDecision, validSkillRequest, requestReasons, skillCanonical, skillUuid};
