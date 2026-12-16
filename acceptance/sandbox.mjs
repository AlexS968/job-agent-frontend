import assert from 'node:assert/strict';

export function verifySandbox(text){
  const required={
    'Layer 1 Sandbox':'Namespace',
    'PID namespaces':'Yes',
    'Network namespaces':'Yes',
    'Seccomp-BPF sandbox':'Yes',
    'Seccomp-BPF sandbox supports TSYNC':'Yes',
  };
  const fields={};
  for(const line of text.split(/\r?\n/)){
    const parts=line.trim().split(/\t+| {2,}/);
    if(Object.hasOwn(required,parts[0])){
      assert.equal(parts.length,2,'Ambiguous sandbox field');
      assert.ok(!Object.hasOwn(fields,parts[0]),'Duplicate sandbox field');
      fields[parts[0]]=parts[1];
    }
  }
  assert.deepEqual(fields,required,'Incomplete or negative native sandbox evidence');
  return fields;
}
