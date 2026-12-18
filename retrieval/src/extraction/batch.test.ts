import {describe,it,expect,vi} from 'vitest';
import {runBatch} from './batch.js';
import {cacheKey,cachedProvider} from './cache.js';
import {IdentityRegistry} from './identity-registry.js';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {LLMProvider} from './provider.js';
const prompt={version:'1',system:'instructions',user:'data'};
const generation={output:{entities:[],claims:[]},model:'mock',usage:null};
const thread={thread_id:'T1',subject:'test',messages:[{message_id:'M1',in_reply_to:null,sent_at:'2020-01-03T10:00:00Z',sender:'a@example.test',to:['b@example.test'],body:'test'}]};
describe('batch and cache',()=>{
 it('isolates failed threads and continues',async()=>{
   const generate=vi.fn<LLMProvider['generate']>().mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(generation);
   const result=await runBatch([thread,{...thread,thread_id:'T2'}],{generate},new IdentityRegistry({version:'1',entities:[]}),{version:'1',registryVersion:'1',decisions:[]});
   expect(result.summary).toEqual({threads:2,failures:1,rejected:0,claims:0,extractedClaims:0,emptyThreads:1});
   expect(result.entries).toHaveLength(1);
 });
 it('invalidates by prompt, model and mapping versions',()=>{
   const key=cacheKey(prompt,'model','1','1');
   expect(cacheKey({...prompt,user:'new'},'model','1','1')).not.toBe(key);
   expect(cacheKey(prompt,'other','1','1')).not.toBe(key);
   expect(cacheKey(prompt,'model','2','1')).not.toBe(key);
   expect(cacheKey(prompt,'model','1','2')).not.toBe(key);
 });
 it('reuses cached generation and refreshes explicitly',async()=>{
   const dir=await mkdtemp(join(tmpdir(),'botanix-cache-'));
   try {
     const generate=vi.fn<LLMProvider['generate']>().mockResolvedValue(generation);
     const provider={generate};
     const cached=cachedProvider(provider,dir,'model','1','1');
     await cached.generate(prompt);await cached.generate(prompt);
     expect(generate).toHaveBeenCalledTimes(1);
     await cachedProvider(provider,dir,'model','1','1',true).generate(prompt);
     expect(generate).toHaveBeenCalledTimes(2);
   } finally {await rm(dir,{recursive:true,force:true});}
 });
});


describe('batch validation diagnostics', () => {
 const registry = new IdentityRegistry({version:'1',entities:[]});
 const reviews = {version:'1',registryVersion:'1',decisions:[]};
 const entity = {localId:'p',name:'Morgan',kind:'person'};
 const claim = {predicate:'PICKUP_ACCEPTED',subjectId:'p',contextIds:[],assertedAt:thread.messages[0].sent_at,modality:'requested',evidence:[{messageId:'M1',quote:'test'}]};
 it('reports predicate stage, claim index, violated rules and original output', async () => {
   const output = {entities:[entity],claims:[claim]};
   const result = await runBatch([thread],{generate:async()=>({...generation,output})},registry,reviews);
   expect(result.summary.failures).toBe(1);
   expect(result.reports[0]).toMatchObject({threadId:'T1',validation:{stage:'predicate',details:expect.arrayContaining(['claims.0: Missing object','claims.0: Invalid modality']),generation:{output,model:'mock',usage:null}}});
 });
 it('retains schema-invalid generations on cache hits without another provider call', async () => {
   const dir = await mkdtemp(join(tmpdir(),'botanix-rejected-cache-'));
   try {
     const output = {entities:[entity],claims:[{...claim,eventDate:'next Tuesday'}]};
     const generate = vi.fn<LLMProvider['generate']>().mockResolvedValue({...generation,output});
     const provider = cachedProvider({generate},dir,'mock','1','1');
     const first = await runBatch([thread],provider,registry,reviews);
     const again = await runBatch([thread],provider,registry,reviews);
     expect(again).toEqual(first);
     expect(generate).toHaveBeenCalledTimes(1);
     expect(first.reports[0]).toMatchObject({validation:{stage:'schema',details:expect.arrayContaining([expect.stringContaining('claims.0.eventDate')]),generation:{output}}});
   } finally {await rm(dir,{recursive:true,force:true});}
 });
});
