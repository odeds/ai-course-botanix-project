import { describe, expect, it } from 'vitest';
import type { EmailThread } from '../import/schema.js';
import type { ExtractedClaim, ExtractionResult } from './schema.js';
import { checkEvidence } from './evidence.js';

const thread: EmailThread = {
  thread_id: 'T1', subject: 'Trial', messages: [
    { message_id: 'M1', in_reply_to: null, sent_at: '2020-01-03T10:00:00+01:00', sender: 'a@example.test', to: ['b@example.test'], body: 'Ask Morgan.\n  Morgan leads the trial.' },
    { message_id: 'M2', in_reply_to: 'M1', sent_at: '2020-01-03T11:00:00+01:00', sender: 'b@example.test', to: ['a@example.test'], body: 'Confirmed.' },
  ],
};
const claim: ExtractedClaim = {
  predicate: 'LEADS_PROJECT', subjectId: 'e1', objectId: 'e2', contextIds: [],
  assertedAt: thread.messages[0].sent_at, modality: 'asserted',
  evidence: [{ messageId: 'M1', quote: '  Morgan leads the trial.' }],
};
const result = (claims: ExtractedClaim[] = [claim]): ExtractionResult => ({
  entities: [{ localId: 'e1', name: 'Morgan', kind: 'person' }, { localId: 'e2', name: 'Trial', kind: 'project' }], claims,
});
describe('literal evidence validation', () => {
  it('accepts exact quotes without changing whitespace', () => {
    const input = result();
    expect(checkEvidence(thread, input)).toEqual({ result: input, issues: [] });
  });
  it('rejects unknown or out-of-thread IDs', () => {
    const checked = checkEvidence(thread, result([{ ...claim, evidence: [{ messageId: 'M999', quote: claim.evidence[0].quote }] }]));
    expect(checked.issues).toContainEqual(expect.objectContaining({ claimIndex: 0, evidenceIndex: 0, code: 'unknown-message' }));
    expect(checked.result.claims).toEqual([]);
  });
  it.each(['Morgan manages everything.', 'morgan leads the trial.', 'Ask Morgan. Morgan leads the trial.', '   '])('rejects unsupported literal quote %j', quote => {
    const checked = checkEvidence(thread, result([{ ...claim, evidence: [{ messageId: 'M1', quote }] }]));
    expect(checked.issues).toContainEqual(expect.objectContaining({ code: 'quote-mismatch' }));
    expect(checked.result.claims).toEqual([]);
  });
  it('rejects an unrelated assertion timestamp', () => {
    const checked = checkEvidence(thread, result([{ ...claim, assertedAt: thread.messages[1].sent_at }]));
    expect(checked.issues).toContainEqual(expect.objectContaining({ code: 'assertion-time-mismatch' }));
  });
  it('accepts an equivalent timestamp with another offset', () => {
    expect(checkEvidence(thread, result([{ ...claim, assertedAt: '2020-01-03T09:00:00Z' }])).issues).toEqual([]);
  });
  it('accepts multi-message evidence when assertion time matches one source', () => {
    expect(checkEvidence(thread, result([{ ...claim, evidence: [...claim.evidence, { messageId: 'M2', quote: 'Confirmed.' }] }])).issues).toEqual([]);
  });
  it('deduplicates identical message/quote pairs without mutating input', () => {
    const input = result([{ ...claim, evidence: [...claim.evidence, ...claim.evidence] }]);
    expect(checkEvidence(thread, input).result.claims[0].evidence).toEqual(claim.evidence);
    expect(input.claims[0].evidence).toHaveLength(2);
  });
  it('rejects an entire claim when one of its quotes is invalid', () => {
    const checked = checkEvidence(thread, result([claim, { ...claim, evidence: [...claim.evidence, { messageId: 'M2', quote: 'Invented.' }] }]));
    expect(checked.result.claims).toEqual([claim]);
    expect(checked.issues).toContainEqual(expect.objectContaining({ claimIndex: 1, evidenceIndex: 1 }));
  });
  it('does not confuse literal provenance with entailment', () => {
    const unrelated = { ...claim, evidence: [{ messageId: 'M1', quote: 'Ask Morgan.' }] };
    expect(checkEvidence(thread, result([unrelated])).issues).toEqual([]);
  });
  it('accepts empty claims', () => expect(checkEvidence(thread, result([])).issues).toEqual([]));
});
