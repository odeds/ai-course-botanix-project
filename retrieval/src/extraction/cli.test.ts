import { describe, expect, it, vi } from 'vitest';
import { runCli } from './cli.js';
import type { LLMProvider } from './provider.js';

const message = { message_id: 'M1', in_reply_to: null, sent_at: '2020-01-03T10:00:00Z', sender: 'a@example.test', to: ['b@example.test'], body: 'Morgan leads the Orchid trial.' };
const thread = { thread_id: 'T1', subject: 'Trial', messages: [message] };
const second = { thread_id: 'T2', subject: 'Other', messages: [{ ...message, message_id: 'M2', body: 'Other email.' }] };
const entities = [{ localId: 'e1', name: 'Morgan', kind: 'person' }, { localId: 'e2', name: 'Orchid trial', kind: 'project' }];
const claim = { predicate: 'LEADS_PROJECT', subjectId: 'e1', objectId: 'e2', contextIds: [], assertedAt: message.sent_at, modality: 'asserted', evidence: [{ messageId: 'M1', quote: message.body }] };

function setup(raw: unknown = [thread, second], output: unknown = { entities, claims: [claim] }) {
  const generate = vi.fn<LLMProvider['generate']>().mockResolvedValue({ output, model: 'mock', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } });
  const deps = {
    loadDataset: vi.fn(async () => raw),
    createProvider: vi.fn(() => ({ generate })),
    stdout: vi.fn<(text: string) => void>(),
    stderr: vi.fn<(text: string) => void>(),
  };
  return { deps, generate };
}

describe('extraction CLI', () => {
  it('extracts one selected thread and emits machine-readable literal-checked results', async () => {
    const { deps, generate } = setup();
    expect(await runCli(['--thread', 'T1'], deps)).toBe(0);
    expect(deps.createProvider).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(JSON.parse(generate.mock.calls[0][0].user)).toEqual(thread);
    expect(JSON.parse(deps.stdout.mock.calls[0][0])).toEqual({
      threadId: 'T1', subject: 'Trial', messageCount: 1, mode: 'extraction',
      evidenceStatus: 'literal-checked', rejectedClaims: [], result: { entities, claims: [claim] },
      model: 'mock', promptVersion: '1', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    });
    expect(deps.stderr).not.toHaveBeenCalled();
  });
  it('dry-runs without constructing a provider', async () => {
    const { deps } = setup();
    expect(await runCli(['--thread', 'T2', '--dry-run'], deps)).toBe(0);
    const data = JSON.parse(deps.stdout.mock.calls[0][0]);
    expect(data.mode).toBe('dry-run');
    expect(JSON.parse(data.prompt.user)).toEqual(second);
    expect(deps.createProvider).not.toHaveBeenCalled();
  });
  it('lists threads without constructing a provider', async () => {
    const { deps } = setup();
    expect(await runCli(['--list'], deps)).toBe(0);
    expect(JSON.parse(deps.stdout.mock.calls[0][0])).toEqual([
      { threadId: 'T1', subject: 'Trial', messageCount: 1 },
      { threadId: 'T2', subject: 'Other', messageCount: 1 },
    ]);
    expect(deps.createProvider).not.toHaveBeenCalled();
  });
  it('prints help without reading the dataset', async () => {
    const { deps } = setup();
    expect(await runCli(['--help'], deps)).toBe(0);
    expect(deps.stdout).toHaveBeenCalledWith(expect.stringContaining('Usage:'));
    expect(deps.loadDataset).not.toHaveBeenCalled();
    expect(deps.createProvider).not.toHaveBeenCalled();
  });
  it.each([
    [], ['--dry-run'], ['--thread'], ['--thread', ''], ['--list', '--thread', 'T1'],
    ['--list', '--dry-run'], ['--unknown'], ['T1'], ['--help', '--list'],
  ].map(args => ({ args })))('rejects invalid arguments: $args', async ({ args }) => {
    const { deps } = setup();
    expect(await runCli(args, deps)).toBe(1);
    expect(deps.loadDataset).not.toHaveBeenCalled();
    expect(deps.createProvider).not.toHaveBeenCalled();
    expect(deps.stderr).toHaveBeenCalled();
    expect(deps.stdout).not.toHaveBeenCalled();
  });
  it('rejects an unknown thread before constructing a provider', async () => {
    const { deps } = setup();
    expect(await runCli(['--thread', 'missing'], deps)).toBe(1);
    expect(deps.stderr).toHaveBeenCalledWith('Unknown thread ID; use --list');
    expect(deps.createProvider).not.toHaveBeenCalled();
  });
  it('rejects invalid source data before making requests', async () => {
    const { deps } = setup([{ thread_id: 'T1' }]);
    expect(await runCli(['--thread', 'T1'], deps)).toBe(1);
    expect(deps.createProvider).not.toHaveBeenCalled();
  });
  it('rejects conflicting duplicate thread IDs', async () => {
    const { deps } = setup([thread, { ...second, thread_id: 'T1' }]);
    expect(await runCli(['--thread', 'T1'], deps)).toBe(1);
    expect(deps.createProvider).not.toHaveBeenCalled();
  });
  it('reports provider failure without successful JSON output', async () => {
    const { deps, generate } = setup();
    generate.mockRejectedValue(new Error('provider failed'));
    expect(await runCli(['--thread', 'T1'], deps)).toBe(1);
    expect(deps.stderr).toHaveBeenCalledWith('provider failed');
    expect(deps.stdout).not.toHaveBeenCalled();
  });
  it('retains rejected evidence diagnostics and exits nonzero', async () => {
    const { deps } = setup([thread], { entities, claims: [{ ...claim, evidence: [{ messageId: 'M1', quote: 'Invented.' }] }] });
    expect(await runCli(['--thread', 'T1'], deps)).toBe(1);
    const data = JSON.parse(deps.stdout.mock.calls[0][0]);
    expect(data.result.claims).toEqual([]);
    expect(data.rejectedClaims[0].issues).toContainEqual(expect.objectContaining({ code: 'quote-mismatch' }));
    expect(deps.stderr).toHaveBeenCalledWith(expect.stringContaining('rejected 1'));
  });
  it('reports predicate validation details', async () => {
    const { deps } = setup([thread], { entities, claims: [{ ...claim, predicate: 'MADE_UP' }] });
    expect(await runCli(['--thread', 'T1'], deps)).toBe(1);
    expect(deps.stderr).toHaveBeenCalledWith('Extraction failed predicate validation');
    expect(deps.stderr).toHaveBeenCalledWith(expect.stringContaining('Unknown predicate'));
    expect(deps.stdout).not.toHaveBeenCalled();
  });
});
