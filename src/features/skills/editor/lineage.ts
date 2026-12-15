import {skillCanonical,skillUuid} from '../../../api/released-write-validation.mjs';
import {object} from '../api.ts';

type Fields = Record<string,unknown>;
export type Prior = {id:string;name:string;assessment:Fields};
export type Lineage = {ids:string[];entries:Prior[];complete:boolean};

const suggestions = new Map([
  ['NONE',[0]],['BASIC',[1,2]],['GOOD',[2,3]],['EXCELLENT',[3,4]],
]);

export function suggestedLevels(legacy:Fields|null,v2:unknown) {
  if (v2!==null || typeof legacy?.level!=='string' || (legacy.scale ?? 'PROFICIENCY_V1')!=='PROFICIENCY_V1') return [];
  return suggestions.get(legacy.level) ?? [];
}

function identity(page:Fields) {
  const {skill,v2Revision,inventoryRevision,dictionaryVersion,remapFrom,assessment,v2,classification} = page;
  return skillCanonical({skill,v2Revision,inventoryRevision,dictionaryVersion,remapFrom,assessment,v2,classification});
}

// Continuation pages are part of one review. Never combine two versions.
export async function collectLineage(first:Fields,next:(offset:number)=>Promise<Fields>):Promise<Lineage> {
  const sources = first.remapFrom;
  const target = object(first.skill)?.skillId;
  if (!Array.isArray(sources) || !sources.every(skillUuid) || new Set(sources).size!==sources.length ||
      !skillUuid(target) || sources.includes(target)) throw Error('Invalid remap sources.');
  const ids = [...sources].sort((a,b)=>{
    if (a===b) return 0;
    return a<b ? -1 : 1;
  });
  const entries:Prior[] = [];
  const remaining = new Set(ids);
  let page = first;
  while (true) {
    const rows = page.previousAssessments ?? [];
    if (!Array.isArray(rows) || rows.length>20 || identity(page)!==identity(first)) throw Error('Lineage changed.');
    for (const value of rows) {
      const row = object(value);
      const assessment = object(row?.assessment);
      if (!row || !skillUuid(row.skillId) || !remaining.delete(row.skillId) ||
          typeof row.name!=='string' || !row.name.trim() || !assessment) throw Error('Invalid prior assessment.');
      entries.push({id:row.skillId,name:row.name,assessment});
    }
    if (page.nextOffset===null) break;
    if (!remaining.size || !rows.length || page.nextOffset!==entries.length || entries.length>1000) throw Error('Invalid lineage page.');
    page = await next(entries.length);
  }
  return {ids,entries,complete:!remaining.size && (!ids.length || skillUuid(first.inventoryRevision))};
}
