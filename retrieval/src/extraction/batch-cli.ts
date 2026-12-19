import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { EmailDatasetSchema } from '../import/schema.js';
import { buildImportPlan } from '../import/plan.js';
import { createDriver,neo4jConfigFromEnv } from '../shared/neo4j.js';
import { loadIdentityRegistry } from './identity-registry.js';
import { createContextResolver,IdentityReviewsSchema } from './context-resolver.js';
import { openAIConfigFromEnv } from '../shared/openai-structured.js';
import { OpenAIProvider, openAIFingerprint } from './openai-provider.js';
import { reportReplayProvider } from './replay.js';
import { cachedProvider } from './cache.js';
import { runBatch } from './batch.js';
import { persistKnowledge } from './persist.js';

async function main(){
  const {values:v}=parseArgs({strict:true,options:{all:{type:'boolean'},thread:{type:'string'},persist:{type:'boolean'},rebuild:{type:'boolean'},refresh:{type:'boolean'},registry:{type:'string'},reviews:{type:'string'},'replay-report':{type:'string'},help:{type:'boolean'}}});
  if(v.help){console.log('npm run extract:batch -- --all | --thread ID [--persist] [--rebuild] [--refresh] [--registry PATH] [--reviews PATH] [--replay-report PATH]');return;}
  if(Boolean(v.all)===Boolean(v.thread)|| (v.rebuild&&(!v.all||!v.persist))) throw new Error('Select --all or --thread ID; --rebuild requires --all --persist');
  const raw=JSON.parse(await readFile(fileURLToPath(new URL('../../data/emails.json',import.meta.url)),'utf8'));
  buildImportPlan(raw);
  const threads=[...new Map(EmailDatasetSchema.parse(raw).map(t=>[t.thread_id,t])).values()].filter(t=>v.all||t.thread_id===v.thread);
  if(!threads.length) throw new Error('No matching threads');
  const registry=await loadIdentityRegistry(v.registry);
  const reviews=IdentityReviewsSchema.parse(JSON.parse(await readFile(v.reviews??fileURLToPath(new URL('../shared/identity-reviews.json',import.meta.url)),'utf8')));
  createContextResolver(registry,reviews); // validate configuration before paid calls
  if(v['replay-report'] && v.refresh) throw new Error('--replay-report cannot be combined with --refresh');
  const provider = v['replay-report']
    ? reportReplayProvider(JSON.parse(await readFile(v['replay-report'],'utf8')))
    : (() => {
      const config=openAIConfigFromEnv();
      return cachedProvider(new OpenAIProvider(config),resolve('.extraction-cache'),openAIFingerprint(config),registry.version,reviews.version,Boolean(v.refresh));
    })();
  const result=await runBatch(threads,provider,registry,reviews);
  let persisted=false;
  // Explicit persistence only. Never rebuild from a failed or incomplete run.
  if(v.persist && result.summary.failures===0 && (!v.rebuild|| (result.summary.rejected===0 && result.summary.claims>0))) {
    const db=neo4jConfigFromEnv();const driver=createDriver(db);
    try {await persistKnowledge(driver,db.database,result.entries,Boolean(v.rebuild));persisted=true;}
    finally {await driver.close();}
  }
  console.log(JSON.stringify({summary:result.summary,persisted,generationSource:v['replay-report']?'report-replay':'provider-or-cache',reports:result.reports},null,2));
  if(result.summary.failures||result.summary.rejected||(v.persist&&!persisted)) process.exitCode=1;
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Batch failed');process.exitCode=1;});
