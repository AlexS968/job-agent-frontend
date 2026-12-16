export const at='2026-02-01 10:00:00+00';
const channels=['LINKEDIN','HIMALAYAS','CAREER_BOARDS'];
const areas=['GERMANY','AUSTRIA','REMOTE_EUROPE','REMOTE_WORLDWIDE','UNKNOWN'];
const counts={vacancies:5,candidates:2,candidateV3:1,candidateLegacyV2:1,shortlistDe:2,shortlistAt:1,
  channelOnly:4,candidateReview:1,notCandidate:1,candidateUnknown:1};
export const report={asOf:at,total:13,overlap:1,channels:channels.map(channel=>({channel,label:channel,...counts})),
  employers:[{channel:'CAREER_BOARDS',label:'<b>Example</b>',...counts}],employersTruncated:true,
  enrichment:{pending:3,oldestPendingAt:at,heldRecords:4,notices:[{reason:'ACCOUNTING_MISMATCH'}],
    checkpoint:{confirmedAt:at,providerConfirmedLeft:0}}};
export const months={coverage:'UNKNOWN',months:['2025-12','2026-01'].map((month,i)=>({
  month,total:i,overlap:0,sources:channels.map(channel=>({channel,label:channel,
    vacancies:channel==='CAREER_BOARDS'?i:0,coverage:'UNKNOWN'})),
  geographies:areas.map(geography=>({geography,label:geography,vacancies:geography==='UNKNOWN'?i:0})),
  boards:i?[{board:'lever:eu:example',employer:'Example',vacancies:1}]:[],boardsTruncated:false,
}))};
const policies={policyVersion:'rules-v3',countryEvidencePolicy:'country-v1'};
export const diagnostic={...policies,profile:'alex-de',profileVersion:'v3',stored:3,roleRelevant:2,shortlisted:1,
  stages:{SHORTLISTED:1,NO_EVALUATION:2},exclusions:{COUNTRY:1},unknowns:{SALARY_UNKNOWN:2},feedbackVacancies:1,
  feedback:[{decision:'INTERESTED',reason:null,count:1}],crossSourceOverlap:0,asOf:at,sourceVersions:{'input-v2':3},
  examples:[{stage:'SHORTLISTED',title:'<script>test</script>',url:'https://example.test/a'},
    {stage:'EXCLUDED',title:'Unsafe posting',url:'javascript:alert(1)'}],
  comparison:{summary:'Insufficient pairs.',previousVersion:'v2',currentEvaluated:1,previousEvaluated:2,
    matchedVacancies:1,pairedFeedback:0}};
export const page=(name,nextOffset=null)=>({...policies,nextOffset,rows:name?[{profile:'alex-at',profileVersion:null,
  source:name,stored:4,observed:7,evaluated:2,shortlisted:1,excluded:1,roleUnmatched:0,countryUnknown:1,
  exclusions:{ROLE:1},unknowns:{LOCATION:2},crossSourceOverlap:1,asOf:at}]:[]});
