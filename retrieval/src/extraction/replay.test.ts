import {describe,it,expect} from 'vitest';
import {reportReplayProvider} from './replay.js';
import {buildExtractionPrompt} from './prompt.js';
import {runBatch} from './batch.js';
import {IdentityRegistry} from './identity-registry.js';

const thread={thread_id:'T1',subject:'Seeds',messages:[{message_id:'M1',in_reply_to:null,sent_at:'2020-01-03T10:00:00Z',sender:'a@example.test',to:['b@example.test'],body:'We promise 600 seeds.'}]};
const registry=new IdentityRegistry({version:'1',entities:[{id:'seeds',name:'seeds',aliases:[],kind:'product',form:'seed'}]});
const reviews={version:'1',registryVersion:'1',decisions:[{threadId:'T1',name:'seeds',kind:'product',form:'seed',canonicalId:'seeds',evidence:{messageId:'M1',quote:'600 seeds'},reviewedBy:'Test reviewer',reviewedAt:'2020-01-03'}]};
const entities=[{localId:'a',name:'sender',kind:'source_actor',sourceMessageId:'M1'},{localId:'p',name:'seeds',kind:'product',form:'seed'}];
const claim={predicate:'DELIVERY_PROMISED',subjectId:'a',objectId:'p',contextIds:[],quantity:600,unit:'seed',modality:'booked',assertedAt:thread.messages[0].sent_at,evidence:[{messageId:'M1',quote:thread.messages[0].body}]};
const generation={output:{entities,claims:[claim]},model:'historical-model',usage:{inputTokens:100,outputTokens:50,totalTokens:150}};
const failed={threadId:'T1',error:'Old predicate failure',validation:{generation}};
const successful={threadId:'T1',extraction:{result:generation.output,model:generation.model,usage:generation.usage,promptVersion:'2',rejectedClaims:[]}};

describe('captured report replay',()=>{
 it('revalidates a previously failed quantity claim without API credentials or calls',async()=>{
  const r=await runBatch([thread],reportReplayProvider({reports:[failed]}),registry,reviews);
  expect(r.summary).toMatchObject({failures:0,claims:1,rejected:0});
  expect(r.entries[0].run.claims[0]).toMatchObject({predicate:'DELIVERY_PROMISED',quantity:600,unit:'seed'});
  expect(r.reports[0]).toMatchObject({extraction:{model:'historical-model',usage:generation.usage,promptVersion:'unknown (report)'}});
 });
 it('still rejects an unsupported promised quantity unit',async()=>{
  const invalid={...failed,validation:{generation:{...generation,output:{entities,claims:[{...claim,unit:'box'}]}}}};
  const r=await runBatch([thread],reportReplayProvider({reports:[invalid]}),registry,reviews);
  expect(r.summary).toMatchObject({failures:1,claims:0});
  expect(r.reports[0]).toMatchObject({validation:{stage:'predicate',details:['claims.0: Invalid or missing unit']}});
 });
 it('restores evidence-rejected claims at their original indexes and rejects them again',async()=>{
  const bad={...claim,evidence:[{messageId:'M1',quote:'Fabricated quote'}]};
  const report={reports:[{...successful,extraction:{...successful.extraction,rejectedClaims:[{claimIndex:0,claim:bad}]}}]};
  const r=await runBatch([thread],reportReplayProvider(report),registry,reviews);
  expect(r.summary).toMatchObject({failures:0,extractedClaims:2,claims:1,rejected:1});
  expect(r.reports[0]).toMatchObject({extraction:{promptVersion:'2',rejectedClaims:[{claimIndex:0,claim:bad}]}});
 });
 it('ignores prior canonical claims, clones generations and preserves input',async()=>{
  const report={reports:[{...successful,resolution:{claims:[{predicate:'MADE_UP'}]}}]};
  const before=structuredClone(report);
  const provider=reportReplayProvider(report);
  const output=await provider.generate(buildExtractionPrompt(thread));
  (output.output as {claims:unknown[]}).claims.length=0;
  expect((await provider.generate(buildExtractionPrompt(thread))).output).toEqual(generation.output);
  expect(report).toEqual(before);
 });
 it('rejects missing/duplicate generations and corrupted rejection indexes',async()=>{
  expect(()=>reportReplayProvider({reports:[failed,failed]})).toThrow('Duplicate');
  expect(()=>reportReplayProvider({reports:[{threadId:'T1',error:'Network failure'}]})).toThrow('No captured');
  for(const claimIndex of [4,-1])expect(()=>reportReplayProvider({reports:[{...successful,extraction:{...successful.extraction,rejectedClaims:[{claimIndex,claim}]}}]})).toThrow();
  const provider=reportReplayProvider({reports:[]});
  await expect(provider.generate(buildExtractionPrompt(thread))).rejects.toThrow('Missing replay thread');
 });
});
