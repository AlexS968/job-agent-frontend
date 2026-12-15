// The classic/CommonJS contract also serves the imported renderer and tests.
import validation from '../../infra/page/lambda/write-validation.js';
export const {validPendingDecision, validSkillRequest, requestReasons, skillCanonical, skillUuid} = validation;
