import { describe, it, expect, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import type { ManagedTransaction } from 'neo4j-driver';
import { IdentityRegistry } from './identity-registry.js';
import { ExtractionResultSchema } from './schema.js';
import { runBatch } from './batch.js';
import { resolveClaims } from './resolve-claims.js';
import { writeKnowledge } from './persist.js';
import { sourceActor } from './source-actor.js';
import { EmailDatasetSchema } from '../import/schema.js';
import { buildExtractionPrompt } from './prompt.js';

const data = EmailDatasetSchema.parse(JSON.parse(await readFile(new URL('../../data/emails.json', import.meta.url), 'utf8')));
const thread = data.find(t => t.thread_id === 'THR-004')!;
const source = thread.messages[0];
const registry = new IdentityRegistry({version:'1',entities:[]});
const reviews = {version:'1',registryVersion:'1',decisions:[]};
const raw = {entities:[{localId:'writer',name:'The writer',kind:'source_actor',sourceMessageId:source.message_id}],claims:[{
  predicate:'COMPLAINS_ABOUT',subjectId:'writer',contextIds:[],value:'out of stock',modality:'reported',assertedAt:source.sent_at,
  evidence:[{messageId:source.message_id,quote:source.body}],
}]};

describe('message-scoped source actors', () => {
  it('accepts a real unnamed complaint without inferring a person or employer', async () => {
    const provider = {generate:async()=>({output:raw,model:'fixture',usage:null})};
    const result = await runBatch([thread],provider,registry,reviews);
    expect(result.summary).toMatchObject({claims:1,rejected:0,extractedClaims:1,emptyThreads:0});
    const run = result.entries[0].run;
    expect(run.entities).toEqual([sourceActor(thread.thread_id, source.message_id)]);
    expect(run.claims[0]).toMatchObject({predicate:'COMPLAINS_ABOUT',value:'out of stock'});
    expect(run.claims[0]).not.toHaveProperty('objectId');
    // Persisted actor retains its originating message ID, and evidence points to the original Message.
    const query=vi.fn().mockResolvedValue({records:[{get:(key:string)=>key==='id'?source.message_id:source.body}]});
    await writeKnowledge({run:query} as unknown as ManagedTransaction,thread,run);
    expect(query.mock.calls).toContainEqual([expect.stringContaining('MERGE (e:Entity'),expect.objectContaining({props:expect.objectContaining({kind:'source_actor',sourceMessageId:source.message_id})})]);
    expect(query.mock.calls).toContainEqual([expect.stringContaining('SUPPORTED_BY'),expect.objectContaining({messageId:source.message_id})]);
  });
  it('requires sourceMessageId exclusively on source actors', () => {
    expect(ExtractionResultSchema.safeParse({...raw,entities:[{...raw.entities[0],sourceMessageId:undefined}]}).success).toBe(false);
    expect(ExtractionResultSchema.safeParse({...raw,entities:[{...raw.entities[0],kind:'person'}]}).success).toBe(false);
  });
  it('cannot use a source message outside this thread', () => {
    const run=resolveClaims(thread,{...raw,entities:[{...raw.entities[0],sourceMessageId:'MSG-002'}]},registry,reviews);
    expect(run.claims).toEqual([]);
    expect(run.entities).toEqual([]);
  });
  it('requires each claim to cite the actor message, not evidence borrowed from another claim', () => {
    const second={...source,message_id:'other',body:'Another message.'};
    const two={...thread,messages:[source,second]};
    const result=resolveClaims(two,{...raw,claims:[raw.claims[0],{...raw.claims[0],evidence:[{messageId:'other',quote:second.body}]}]},registry,reviews);
    expect(result.claims).toHaveLength(1);
    expect(result.rejectedClaims).toHaveLength(1);
  });
  it('does not merge speakers by display names or mailbox addresses', () => {
    const renamed={...raw,entities:[{...raw.entities[0],name:'Some other display name'}]};
    expect(resolveClaims(thread,renamed,registry,reviews).claims).toEqual(resolveClaims(thread,raw,registry,reviews).claims);
    expect(sourceActor('T1','M1').id).not.toBe(sourceActor('T2','M1').id);
    expect(sourceActor('T1','M1').id).not.toBe(sourceActor('T1','M2').id);
  });
  it('does not turn a message reference into a named leadership identity', () => {
    const project={localId:'j',name:'trial',kind:'project'};
    expect(()=>resolveClaims(thread,{entities:[...raw.entities,project],claims:[{...raw.claims[0],predicate:'LEADS_PROJECT',objectId:'j',value:undefined,modality:'asserted'}]},registry,reviews)).toThrow('Invalid extraction predicates');
  });
  it('instructs extraction to retain unnamed complaints, antecedents and contiguous quotes', () => {
    const prompt=buildExtractionPrompt(thread);
    expect(prompt.version).toBe('2');
    expect(prompt.system).toContain('Do not omit an explicit first-person complaint');
    expect(prompt.system).toContain('Never join non-adjacent sentences');
    expect(prompt.system).toContain('include the sentence naming that person');
    expect(prompt.system).toContain('omit objectId and still extract the complaint');
  });
});

describe('unresolved optional complaint roles', () => {
  const product={localId:'product',name:'chamomile',kind:'product',form:'unknown'};
  const recipient={localId:'recipient',name:'Michael',kind:'person'};
  const complaint={...raw.claims[0],objectId:'product',contextIds:['product','recipient']};
  it('preserves the core complaint, unresolved mentions and explicit omission diagnostics', async () => {
    const run=resolveClaims(thread,{entities:[...raw.entities,product,recipient],claims:[complaint]},registry,reviews);
    expect(run.rejectedClaims).toEqual([]);
    expect(run.claims).toHaveLength(1);
    expect(run.claims[0]).toMatchObject({predicate:'COMPLAINS_ABOUT',value:'out of stock',contextIds:[],resolutionIncomplete:true});
    expect(run.claims[0].objectId).toBeUndefined();
    expect(run.omittedRoles).toEqual([
      {claimIndex:0,localId:'product',role:'object',reason:'unresolved-optional-role'},
      {claimIndex:0,localId:'product',role:'context',reason:'unresolved-optional-role'},
      {claimIndex:0,localId:'recipient',role:'context',reason:'unresolved-optional-role'},
    ]);
    expect(run.mentions).toContainEqual(expect.objectContaining({mention:product,status:'unresolved'}));
    expect(run.entities).toHaveLength(1);
    const query=vi.fn().mockResolvedValue({records:[{get:(key:string)=>key==='id'?source.message_id:source.body}]});
    await writeKnowledge({run:query} as unknown as ManagedTransaction,thread,run);
    expect(query.mock.calls).toContainEqual([expect.stringContaining('c.resolutionIncomplete=$resolutionIncomplete'),expect.objectContaining({resolutionIncomplete:true})]);
  });
  it('preserves the incomplete-resolution marker when equivalent core complaints deduplicate', () => {
    for (const claims of [[complaint,raw.claims[0]],[raw.claims[0],complaint]]) {
      const run=resolveClaims(thread,{entities:[...raw.entities,product,recipient],claims},registry,reviews);
      expect(run.claims).toHaveLength(1);
      expect(run.claims[0].resolutionIncomplete).toBe(true);
    }
  });
  it('still rejects unresolved complaint subjects and required delivery products', () => {
    const entities=[...raw.entities,product,recipient];
    const missingSubject=resolveClaims(thread,{entities,claims:[{...complaint,subjectId:'recipient'}]},registry,reviews);
    expect(missingSubject.claims).toEqual([]);
    expect(missingSubject.omittedRoles).toEqual([]);
    const required=resolveClaims(thread,{entities,claims:[{...complaint,predicate:'DELIVERY_REPORTED',value:undefined}]},registry,reviews);
    expect(required.claims).toEqual([]);
    expect(required.rejectedClaims[0]).toMatchObject({reason:'unresolved-roles'});
  });
});
