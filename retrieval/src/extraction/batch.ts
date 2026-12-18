import type { EmailThread } from '../import/schema.js';
import type { LLMProvider } from './provider.js';
import type { IdentityRegistry } from './identity-registry.js';
import { extract, ExtractionValidationError } from './extractor.js';
import { resolveClaims } from './resolve-claims.js';

export async function runBatch(threads:EmailThread[],provider:LLMProvider,registry:IdentityRegistry,reviews:unknown) {
  const entries: {thread:EmailThread;run:ReturnType<typeof resolveClaims>}[]=[];
  const reports: unknown[]=[];
  let failures=0, rejected=0, claims=0, extractedClaims=0, emptyThreads=0;
  for(const thread of threads) {
    try {
      const extraction=await extract(thread,provider);
      const run=resolveClaims(thread,extraction.result,registry,reviews);
      entries.push({thread,run});
      const rawCount = extraction.result.claims.length + extraction.rejectedClaims.length;
      extractedClaims += rawCount;
      if (rawCount === 0) emptyThreads++;
      claims+=run.claims.length;
      rejected+=extraction.rejectedClaims.length+run.rejectedClaims.length;
      reports.push({threadId:thread.thread_id,extraction, resolution:run});
    } catch(error) {
      failures++;
      reports.push({
        threadId: thread.thread_id,
        error: error instanceof Error ? error.message : 'Extraction failed',
        ...(error instanceof ExtractionValidationError ? {
          validation: { stage: error.stage, details: error.details, generation: error.generation },
        } : {}),
      });
    }
  }
  return {entries,reports,summary:{threads:threads.length,failures,rejected,claims,extractedClaims,emptyThreads}};
}
