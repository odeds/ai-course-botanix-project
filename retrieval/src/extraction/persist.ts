import type { Driver, ManagedTransaction } from 'neo4j-driver';
import type { ResolutionRun } from './resolve-claims.js';
import type { EmailThread } from '../import/schema.js';

export const CONSTRAINTS = [
  'CREATE CONSTRAINT extraction_entity_id IF NOT EXISTS FOR (e:Entity) REQUIRE e.id IS UNIQUE',
  'CREATE CONSTRAINT extraction_claim_id IF NOT EXISTS FOR (c:Claim) REQUIRE c.id IS UNIQUE',
];

export async function writeKnowledge(tx: ManagedTransaction, thread: EmailThread, run: ResolutionRun) {
  // Preflight imported source bodies; never manufacture Message nodes.
  const expected = thread.messages.filter(m => run.claims.some(c => c.evidence.some(e => e.messageId === m.message_id)));
  const source = await tx.run('UNWIND $ids AS id MATCH (m:Message {id:id})-[:IN_THREAD]->(:Thread {id:$threadId}) RETURN m.id AS id, m.body AS body', { ids: expected.map(m => m.message_id), threadId: thread.thread_id });
  const actual = new Map(source.records.map(r => [r.get('id'), r.get('body')]));
  if (expected.some(m => actual.get(m.message_id) !== m.body) || run.claims.some(c => c.evidence.some(e => !actual.has(e.messageId)))) throw new Error('Missing or changed imported evidence');
  for (const e of run.entities) {
    const props: Record<string, unknown> = { name:e.name, kind:e.kind, aliases:e.aliases };
    if (e.kind === 'plant') Object.assign(props, { commonName:e.commonName, scientificName:e.scientificName, scientificNameSourceUrl:e.scientificNameSource?.url ?? null, scientificNameSourceRecordId:e.scientificNameSource?.recordId ?? null, scientificNameReviewedBy:e.scientificNameSource?.reviewedBy ?? null, scientificNameReviewedAt:e.scientificNameSource?.reviewedAt ?? null });
    if (e.kind === 'product') props.form = e.form;
    if (e.kind === 'source_actor') props.sourceMessageId = e.sourceMessageId;
    const result = await tx.run('MERGE (e:Entity {id:$id}) ON CREATE SET e.kind=$kind WITH e WHERE e.kind=$kind SET e += $props RETURN e.id AS id', { id:e.id, kind:e.kind, props });
    if (result.records.length !== 1) throw new Error('Canonical entity kind conflict: '+e.id);
  }
  for (const e of run.entities) {
    if (e.kind !== 'product') continue;
    await tx.run('MATCH (e:Entity {id:$id})-[r:OF_PLANT]->() DELETE r', {id:e.id});
    if (e.plantId && e.plantLinkSource) {
      const s=e.plantLinkSource;
      const result=await tx.run('MATCH (e:Entity {id:$id}), (p:Entity {id:$plantId,kind:"plant"}) MERGE (e)-[r:OF_PLANT]->(p) SET r = $props RETURN p.id AS id', {id:e.id,plantId:e.plantId,props:{sourceUrl:s.url,sourceRecordId:s.recordId??null,reviewedBy:s.reviewedBy,reviewedAt:s.reviewedAt}});
      if(result.records.length!==1) throw new Error('Missing reviewed plant target');
    }
  }
  for (const c of run.claims) {
    await tx.run('MERGE (c:Claim {id:$id}) SET c.predicate=$predicate,c.value=$value,c.quantity=$quantity,c.unit=$unit,c.period=$period,c.eventDate=$eventDate,c.assertedAt=datetime($assertedAt),c.modality=$modality,c.extractionOwner="task02",c.resolutionIncomplete=$resolutionIncomplete', {id:c.id,resolutionIncomplete:c.resolutionIncomplete??false,predicate:c.predicate,value:c.value??null,quantity:c.quantity??null,unit:c.unit??null,period:c.period??null,eventDate:c.eventDate??null,assertedAt:c.assertedAt,modality:c.modality});
    const roles: {type:string;id:string}[]=[{type:'SUBJECT',id:c.subjectId},...c.contextIds.map(id=>({type:'CONTEXT',id}))];
    if(c.objectId) roles.push({type:'OBJECT',id:c.objectId});
    for(const role of roles) {
      // Relationship type comes only from a fixed allowlist, never model text.
      if(!['SUBJECT','OBJECT','CONTEXT'].includes(role.type)) throw new Error('Invalid role');
      const result=await tx.run('MATCH (c:Claim {id:$claimId}), (e:Entity {id:$entityId}) MERGE (c)-[:'+role.type+']->(e) RETURN e.id AS id',{claimId:c.id,entityId:role.id});
      if(result.records.length!==1) throw new Error('Missing canonical role');
    }
    const quotes=new Map<string,string[]>();
    for(const ev of c.evidence) quotes.set(ev.messageId,[...new Set([...(quotes.get(ev.messageId)??[]),ev.quote])]);
    for(const [messageId, q] of quotes) {
      const result=await tx.run('MATCH (c:Claim {id:$claimId}), (m:Message {id:$messageId}) MERGE (c)-[r:SUPPORTED_BY]->(m) SET r.quotes=reduce(acc=coalesce(r.quotes,[]), q IN $quotes | CASE WHEN q IN acc THEN acc ELSE acc+[q] END) RETURN m.id AS id',{claimId:c.id,messageId,quotes:q});
      if(result.records.length!==1) throw new Error('Missing evidence message');
    }
  }
}
export async function persistKnowledge(driver: Driver,database:string, entries: {thread:EmailThread;run:ResolutionRun}[], rebuild=false) {
  const session=driver.session({database});
  try {
    await session.executeWrite(async tx=>{for(const q of CONSTRAINTS) await tx.run(q);});
    await session.executeWrite(async tx=>{
      // Rebuild only task02-owned claims, never messages, embeddings or other modules.
      if(rebuild) await tx.run('MATCH (c:Claim {extractionOwner:"task02"}) DETACH DELETE c');
      for(const {thread,run} of entries) await writeKnowledge(tx,thread,run);
    });
  } finally { await session.close(); }
}
