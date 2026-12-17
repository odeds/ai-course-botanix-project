import {describe,it,expect,vi} from 'vitest';
import type {ManagedTransaction} from 'neo4j-driver';
import {writeKnowledge} from './persist.js';
import type {ResolutionRun} from './resolve-claims.js';
const thread={thread_id:'T1',subject:'test',messages:[{message_id:'M1',in_reply_to:null,sent_at:'2020-01-03T10:00:00Z',sender:'a@example.test',to:['b@example.test'],body:'Morgan leads trial.'}]};
const run:ResolutionRun={registryVersion:'1',reviewsVersion:'1',mentions:[],rejectedClaims:[],entities:[{id:'p',name:'Morgan',kind:'person',aliases:[]},{id:'j',name:'trial',kind:'project',aliases:[]}],claims:[{id:'claim-test',predicate:'LEADS_PROJECT',subjectId:'p',objectId:'j',contextIds:[],assertedAt:thread.messages[0].sent_at,modality:'asserted',evidence:[{messageId:'M1',quote:thread.messages[0].body}]}]};
describe('knowledge persistence',()=>{
 it('rejects missing sources before writing',async()=>{
  const query=vi.fn().mockResolvedValue({records:[]});
  await expect(writeKnowledge({run:query} as unknown as ManagedTransaction,thread,run)).rejects.toThrow('Missing or changed');
  expect(query).toHaveBeenCalledTimes(1);
 });
 it('uses parameterized merge and existing message evidence',async()=>{
  const query=vi.fn().mockResolvedValue({records:[{get:(key:string)=>key==='id'?'M1':thread.messages[0].body}]});
  await writeKnowledge({run:query} as unknown as ManagedTransaction,thread,run);
  expect(query.mock.calls.some(([q,p])=>q.includes('SUPPORTED_BY')&&p.messageId==='M1'&&p.quotes[0]===thread.messages[0].body)).toBe(true);
  expect(query.mock.calls.some(([q])=>q.includes('MERGE (c:Claim'))).toBe(true);
  expect(query.mock.calls.some(([q])=>q.includes('CREATE (m:Message'))).toBe(false);
 });
});
