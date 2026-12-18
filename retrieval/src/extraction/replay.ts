import { z } from 'zod';
import type { Generation, LLMProvider } from './provider.js';

const usage = z.object({ inputTokens:z.number().int().nonnegative(), outputTokens:z.number().int().nonnegative(), totalTokens:z.number().int().nonnegative() }).nullable();
const metadata = { model:z.string().min(1), usage };
const reportSchema = z.object({ reports:z.array(z.object({
  threadId:z.string().min(1),
  extraction:z.object({ ...metadata, promptVersion:z.string(),
    result:z.object({ entities:z.array(z.unknown()), claims:z.array(z.unknown()) }),
    rejectedClaims:z.array(z.object({claimIndex:z.number().int().nonnegative(),claim:z.unknown()})),
  }).optional(),
  validation:z.object({ generation:z.object({ ...metadata, output:z.unknown() }) }).optional(),
})) });

/** Replay captured provider output, never saved canonical claims or guessed repairs. */
export function reportReplayProvider(raw: unknown): LLMProvider {
  const report=reportSchema.parse(raw);
  const generations=new Map<string,Generation>();
  for (const entry of report.reports) {
    if (generations.has(entry.threadId)) throw new Error('Duplicate replay thread: '+entry.threadId);
    if (entry.validation) {
      generations.set(entry.threadId,{...entry.validation.generation,promptVersion:'unknown (report)'});
      continue;
    }
    if (!entry.extraction) throw new Error('No captured generation for replay thread: '+entry.threadId);
    const e=entry.extraction;
    const count=e.result.claims.length+e.rejectedClaims.length;
    const rejected=new Map<number,unknown>();
    for (const item of e.rejectedClaims) {
      if (item.claimIndex>=count || rejected.has(item.claimIndex)) throw new Error('Invalid replay rejection indexes: '+entry.threadId);
      rejected.set(item.claimIndex,item.claim);
    }
    let acceptedIndex=0;
    const claims=Array.from({length:count},(_,i)=>rejected.has(i)?rejected.get(i):e.result.claims[acceptedIndex++]);
    generations.set(entry.threadId,{output:{entities:e.result.entities,claims},model:e.model,usage:e.usage,promptVersion:e.promptVersion});
  }
  return {async generate(prompt) {
    const threadId=JSON.parse(prompt.user).thread_id;
    const generation=generations.get(threadId);
    if (!generation) throw new Error('Missing replay thread: '+threadId);
    return structuredClone(generation);
  }};
}
