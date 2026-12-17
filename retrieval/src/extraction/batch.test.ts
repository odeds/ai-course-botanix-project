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
   expect(result.summary).toEqual({threads:2,failures:1,rejected:0,claims:0});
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
