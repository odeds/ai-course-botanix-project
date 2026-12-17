import { describe, expect, it, vi } from 'vitest';
import type { EmailThread } from '../import/schema.js';
import type { LLMProvider } from './provider.js';
import { extract } from './extractor.js';

const thread: EmailThread = {
  thread_id: 'T1', subject: 'Trial', messages: [
    { message_id: 'M1', in_reply_to: null, sent_at: '2020-01-03T10:00:00Z', sender: 'a@example.test', to: ['b@example.test'], body: 'Morgan leads the Orchid trial.' },
  ],
};
const entities = [{ localId: 'e1', name: 'Morgan', kind: 'person' }, { localId: 'e2', name: 'Orchid trial', kind: 'project' }];
const claim = { predicate: 'LEADS_PROJECT', subjectId: 'e1', objectId: 'e2', contextIds: [], assertedAt: thread.messages[0].sent_at, modality: 'asserted', evidence: [{ messageId: 'M1', quote: thread.messages[0].body }] };
function provider(output: unknown) {
  return { generate: vi.fn<LLMProvider['generate']>().mockResolvedValue({ output, model: 'mock', usage: null }) };
}
describe('extraction orchestration', () => {
  it('builds prompt, calls provider once and returns validated output and metadata', async () => {
    const mock = provider({ entities, claims: [claim] });
    const run = await extract(thread, mock);
    expect(mock.generate).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mock.generate.mock.calls[0][0].user)).toEqual(thread);
    expect(run).toMatchObject({ result: { entities, claims: [claim] }, model: 'mock', promptVersion: '1', usage: null });
  });
  it('rejects invalid shape and dangling IDs', async () => {
    await expect(extract(thread, provider({}))).rejects.toMatchObject({ stage: 'schema' });
    await expect(extract(thread, provider({ entities, claims: [{ ...claim, objectId: 'missing' }] }))).rejects.toMatchObject({ stage: 'schema' });
  });
  it('rejects invalid predicate roles and names', async () => {
    await expect(extract(thread, provider({ entities, claims: [{ ...claim, objectId: 'e1' }] }))).rejects.toMatchObject({ stage: 'predicate' });
    await expect(extract(thread, provider({ entities, claims: [{ ...claim, predicate: 'MADE_UP' }] }))).rejects.toMatchObject({ stage: 'predicate' });
  });
  it('preserves provider failures', async () => {
    const mock = provider({});
    mock.generate.mockRejectedValue(new Error('provider failed'));
    await expect(extract(thread, mock)).rejects.toThrow('provider failed');
  });
  it('accepts empty output', async () => {
    expect((await extract(thread, provider({ entities: [], claims: [] }))).result).toEqual({ entities: [], claims: [] });
  });
  it('quarantines claims with invalid source evidence', async () => {
    const run = await extract(thread, provider({ entities, claims: [{ ...claim, evidence: [{ messageId: 'missing', quote: 'invented' }] }] }));
    expect(run.result.claims).toEqual([]);
    expect(run.rejectedClaims[0].claim.evidence[0].messageId).toBe('missing');
    expect(run.rejectedClaims[0].issues).toContainEqual(expect.objectContaining({ code: 'unknown-message' }));
    expect(run.evidenceStatus).toBe('literal-checked');
  });
});
