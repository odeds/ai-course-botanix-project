import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { RetrieverRequest, SearchRetriever } from '../shared/contracts.js';
import { CORPUS_SIZE, RetrieverRequestSchema } from '../shared/request.js';
import { runBaseline } from './baseline.js';
import { buildDocuments, loadDocuments, textHash, type MessageDocument } from './documents.js';
import { buildEmbeddingIndex, readEmbeddingIndex, writeEmbeddingIndex } from './embedding-index.js';
import { createKeywordRetriever, tokenize } from './keyword.js';
import { createOpenAIEmbedder, listPriceUsd, embeddingConfigFromEnv, type DocumentEmbedder } from '../shared/openai-embedder.js';
import { topHits } from './rank.js';
import { cosine, createVectorRetriever } from './vector.js';

const documents = await loadDocuments();
const ids = (hits: { messageId: string }[]) => hits.map((hit) => hit.messageId);

function makeDocuments(bodies: Record<string, string>, subject = 'Subject'): MessageDocument[] {
  return buildDocuments([
    {
      thread_id: 'THR-X',
      subject,
      messages: Object.entries(bodies).map(([message_id, body]) => ({
        message_id,
        in_reply_to: null,
        sent_at: '2020-01-03T16:13:00+01:00',
        sender: 'a@example.test',
        to: ['b@example.test'],
        body,
      })),
    },
  ]);
}

/** Vectors counted by hand: [mentions of sage, mentions of mint, 1]. No network. */
function fakeEmbedder(model = 'fake-1') {
  const toVector = (text: string) => [text.split('sage').length - 1, text.split('mint').length - 1, 1];
  const embedMany = vi.fn(async (texts: string[]) => ({ vectors: texts.map(toVector), tokens: texts.length * 10 }));
  const embed = vi.fn(async (text: string) => toVector(text));
  return { provider: 'fake', model, embedMany, embed } satisfies DocumentEmbedder;
}

describe('documents', () => {
  it('makes one document per message and leaves the source unchanged', () => {
    expect(documents).toHaveLength(CORPUS_SIZE);
    const doc = documents.find((d) => d.id === 'MSG-067')!;
    expect(doc.searchText).toBe(`Packing the Alder House sage\n${doc.source.body}`);
    expect(doc.source).toMatchObject({ threadId: 'THR-046', sender: 'anna@botanix.example', in_reply_to: null });
  });
});

describe('request limits', () => {
  const parse = (extra: object) => RetrieverRequestSchema.safeParse({ question: 'q', mode: 'keyword', ...extra });

  it('defaults topK to 5 and evidenceLimit to 30', () => {
    expect(parse({}).data).toMatchObject({ topK: 5, evidenceLimit: 30 });
  });

  it.each([{ topK: 1, evidenceLimit: 1 }, { topK: 56, evidenceLimit: 56 }])('accepts the boundary %o', (limits) => {
    expect(parse(limits).data).toMatchObject(limits);
  });

  it.each([
    { topK: 0 },
    { topK: -1 },
    { topK: 2.5 },
    { topK: '5' },
    { topK: NaN },
    { topK: 57, evidenceLimit: 56 },
    { evidenceLimit: 57 },
    { topK: 10, evidenceLimit: 9 },
    { evidenceLimit: 3 }, // below the default topK of 5: rejected, not clamped
    { question: '   ' },
    { mode: 'magic' },
  ])('rejects %o', (extra) => {
    expect(parse(extra).success).toBe(false);
  });
});

describe('topHits', () => {
  it('orders ties by message ID whatever the input order', () => {
    const hits = [
      { messageId: 'MSG-003', score: 1 },
      { messageId: 'MSG-001', score: 1 },
      { messageId: 'MSG-002', score: 2 },
    ];
    expect(ids(topHits(hits, 3))).toEqual(['MSG-002', 'MSG-001', 'MSG-003']);
    expect(ids(topHits([...hits].reverse(), 2))).toEqual(['MSG-002', 'MSG-001']);
  });

  it.each([0, -1, 1.5, NaN])('rejects k = %s', (k) => {
    expect(() => topHits([], k)).toThrow('k must be');
  });
});

describe('keyword search', () => {
  it('keeps codes whole, splits hyphenated words and drops stop words and possessives', () => {
    expect(tokenize("Who booked PU-317 for Anna’s call-off?")).toEqual(['booked', 'pu-317', 'anna', 'call', 'off']);
  });

  it('scores a rare word above a common one', async () => {
    const retriever = createKeywordRetriever(
      makeDocuments({ A: 'delivery one', B: 'delivery two', C: 'delivery three', D: 'sage four' }),
    );
    const hits = await retriever.search('sage delivery', 4);
    expect(hits[0].messageId).toBe('D');
    expect(ids(hits.slice(1))).toEqual(['A', 'B', 'C']);
  });

  it.each(['', '   ', 'who was the?', 'zzzz'])('returns no hits for %j', async (question) => {
    expect(await createKeywordRetriever(documents).search(question, 5)).toEqual([]);
  });

  it('finds every email that names booking PU-317, and only those', async () => {
    const hits = await createKeywordRetriever(documents).search('PU-317', 56);
    expect(ids(hits).sort()).toEqual(['MSG-067', 'MSG-068']);
  });
});

describe('cosine', () => {
  it('measures direction, not length', () => {
    expect(cosine([1, 2], [2, 4])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([1, 0], [-3, 0])).toBe(-1);
  });

  it('rejects different dimensions, empty vectors and zero vectors', () => {
    expect(() => cosine([1, 2], [1, 2, 3])).toThrow('dimension mismatch');
    expect(() => cosine([], [])).toThrow('dimension mismatch');
    expect(() => cosine([0, 0], [1, 2])).toThrow('zero vector');
  });
});

describe('vector search', () => {
  const docs = makeDocuments({ A: 'mint mint', B: 'sage sage', C: 'sage mint' });

  it('ranks by cosine similarity to the question', async () => {
    const embedder = fakeEmbedder();
    const { index } = await buildEmbeddingIndex(docs, embedder);
    const hits = await createVectorRetriever(docs, index, embedder).search('sage sage', 3);
    expect(ids(hits)).toEqual(['B', 'C', 'A']);
    expect(hits[0].score).toBeCloseTo(1);
  });

  it('returns no hits for an empty question, without calling the provider', async () => {
    const embedder = fakeEmbedder();
    const { index } = await buildEmbeddingIndex(docs, embedder);
    expect(await createVectorRetriever(docs, index, embedder).search('  ', 3)).toEqual([]);
    expect(embedder.embed).not.toHaveBeenCalled();
  });

  it('fails when the question vector has another dimension', async () => {
    const embedder = fakeEmbedder();
    const { index } = await buildEmbeddingIndex(docs, embedder);
    embedder.embed.mockResolvedValue([1, 2]);
    await expect(createVectorRetriever(docs, index, embedder).search('sage', 3)).rejects.toThrow('dimension mismatch');
  });

  it('refuses an index from another model, or one that is out of date', async () => {
    const { index } = await buildEmbeddingIndex(docs, fakeEmbedder());
    expect(() => createVectorRetriever(docs, index, fakeEmbedder('fake-2'))).toThrow('npm run index');
    const edited = makeDocuments({ A: 'mint, edited', B: 'sage sage', C: 'sage mint' });
    expect(() => createVectorRetriever(edited, index, fakeEmbedder())).toThrow('no current embedding for A');
  });
});

describe('embedding cache', () => {
  const docs = makeDocuments({ A: 'mint', B: 'sage' });

  it('embeds only new or changed text', async () => {
    const embedder = fakeEmbedder();
    const first = await buildEmbeddingIndex(docs, embedder);
    expect(first).toMatchObject({ embedded: 2, reused: 0, tokens: 20, index: { dimensions: 3 } });

    const same = await buildEmbeddingIndex(docs, embedder, first.index);
    expect(same).toMatchObject({ embedded: 0, reused: 2, tokens: 0, index: first.index });
    expect(embedder.embedMany).toHaveBeenCalledTimes(1);

    const edited = makeDocuments({ A: 'mint', B: 'sage sage' });
    expect(await buildEmbeddingIndex(edited, embedder, first.index)).toMatchObject({ embedded: 1, reused: 1 });
    expect(embedder.embedMany).toHaveBeenLastCalledWith(['Subject\nsage sage']);
  });

  it('ships vectors that match the current emails', async () => {
    const shared = await readEmbeddingIndex();
    expect(Object.keys(shared!.entries)).toHaveLength(CORPUS_SIZE);
    expect(await buildEmbeddingIndex(documents, createOpenAIEmbedder(embeddingConfigFromEnv({})), shared)).toMatchObject({
      embedded: 0,
      reused: CORPUS_SIZE,
    });
  });

  it('re-embeds everything when the model changes', async () => {
    const { index } = await buildEmbeddingIndex(docs, fakeEmbedder());
    expect(await buildEmbeddingIndex(docs, fakeEmbedder('fake-2'), index)).toMatchObject({ embedded: 2, reused: 0 });
  });

  it('survives a round trip to disk and reports a damaged file', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'baseline-'));
    try {
      const path = join(folder, 'cache', 'embeddings.json');
      expect(await readEmbeddingIndex(path)).toBeNull();
      const { index } = await buildEmbeddingIndex(docs, fakeEmbedder());
      await writeEmbeddingIndex(index, path);
      expect(await readEmbeddingIndex(path)).toEqual(index);
      await writeFile(path, '{"provider":');
      await expect(readEmbeddingIndex(path)).rejects.toThrow('is damaged');
    } finally {
      await rm(folder, { recursive: true });
    }
  });
});

describe('OpenAI embedder', () => {
  const config = { apiKey: 'test-key', model: 'text-embedding-3-small', baseUrl: 'https://api.openai.com/v1' };
  const respond = (body: unknown, status = 200) =>
    vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));

  it('sends all texts in one request and returns vectors in input order', async () => {
    const fetchFn = respond({
      data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }],
      usage: { prompt_tokens: 7 },
    });
    const result = await createOpenAIEmbedder(config, fetchFn).embedMany(['a', 'b']);
    expect(result).toEqual({ vectors: [[1, 0], [0, 1]], tokens: 7 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/embeddings');
    expect(JSON.parse(init!.body as string)).toMatchObject({ model: 'text-embedding-3-small', input: ['a', 'b'] });
  });

  it('fails when an embedding is missing', async () => {
    const fetchFn = respond({ data: [{ index: 0, embedding: [1] }] });
    await expect(createOpenAIEmbedder(config, fetchFn).embedMany(['a', 'b'])).rejects.toThrow('1 embeddings for 2 texts');
  });

  it('reports the status and code but not the message, which can repeat part of the key', async () => {
    const fetchFn = respond({ error: { code: 'invalid_api_key', message: 'Incorrect key: test-key' } }, 401);
    const error = await createOpenAIEmbedder(config, fetchFn).embed('a').catch((e: Error) => e);
    expect(error).toMatchObject({ message: expect.stringContaining('HTTP 401 (invalid_api_key)') });
    expect((error as Error).message).not.toContain('test-key');
  });

  it('needs a key to embed, but not to reuse vectors that are already there', async () => {
    const fetchFn = respond({});
    const embedder = createOpenAIEmbedder(embeddingConfigFromEnv({}), fetchFn);
    await expect(embedder.embed('a')).rejects.toThrow('OPENAI_API_KEY');

    const docs = makeDocuments({ A: 'mint' });
    const entries = { A: { textHash: textHash(docs[0].searchText), vector: [1, 0] } };
    const shared = { provider: embedder.provider, model: embedder.model, dimensions: 2, entries };
    expect(await buildEmbeddingIndex(docs, embedder, shared)).toMatchObject({ embedded: 0, reused: 1, index: shared });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('knows only published prices', () => {
    expect(listPriceUsd('text-embedding-3-small', 1_000_000)).toBe(0.02);
    expect(listPriceUsd('something-else', 10)).toBeNull();
    expect(listPriceUsd('text-embedding-3-small', null)).toBeNull();
  });
});

describe('runBaseline', () => {
  const keyword = createKeywordRetriever(documents);
  const question = 'who runs the Centella project for Shannel?';

  it('reports exactly what the search returned', async () => {
    const { step, budget, context } = await runBaseline(
      { question, mode: 'keyword' },
      { documents, retrievers: { keyword } },
    );
    const actual = await keyword.search(question, 5);
    expect(step).toMatchObject({ kind: 'search', method: 'keyword', topK: 5, hits: actual, messageIds: ids(actual) });
    expect(step.query).toBeUndefined(); // no Cypher ran, so none is claimed
    expect(budget).toEqual({ topK: 5, evidenceLimit: 30, contextMessageIds: ids(actual), contextTokens: null });
    expect(context.map((m) => m.message_id)).toEqual(ids(actual));
    expect(ids(actual)).toContain('MSG-061'); // names Steph
  });

  it('reports fewer hits than topK when fewer emails match', async () => {
    const { step, budget } = await runBaseline(
      { question: 'PU-317', mode: 'keyword', topK: 10, evidenceLimit: 12 },
      { documents, retrievers: { keyword } },
    );
    expect(step.topK).toBe(10);
    expect(step.hits).toHaveLength(2);
    expect(budget).toMatchObject({ topK: 10, evidenceLimit: 12, contextMessageIds: step.messageIds });
  });

  it('uses the caller\'s token counter on the actual context', async () => {
    const { budget } = await runBaseline(
      { question, mode: 'keyword', topK: 2 },
      { documents, retrievers: { keyword }, countContextTokens: (context) => context.length * 100 },
    );
    expect(budget.contextTokens).toBe(200);
  });

  it('rejects bad limits before searching', async () => {
    const search = vi.fn<SearchRetriever['search']>();
    const request: RetrieverRequest = { question, mode: 'keyword', topK: 57, evidenceLimit: 56 };
    await expect(runBaseline(request, { documents, retrievers: { keyword: { search } } })).rejects.toThrow();
    expect(search).not.toHaveBeenCalled();
  });

  it('refuses graph mode, a missing retriever and unknown message IDs', async () => {
    const run = (mode: RetrieverRequest['mode'], retriever?: SearchRetriever) =>
      runBaseline({ question, mode }, { documents, retrievers: { keyword: retriever } });
    await expect(run('graph', keyword)).rejects.toThrow('graph mode');
    await expect(run('vector', keyword)).rejects.toThrow('no vector retriever');
    await expect(run('keyword', { search: async () => [{ messageId: 'MSG-999', score: 1 }] })).rejects.toThrow('MSG-999');
  });
});

describe('review regression cases', () => {
  it.each([
    [{ messageId: 'MSG-061', score: 1 }, { messageId: 'MSG-060', score: 1 }],
    [{ messageId: 'MSG-061', score: 1 }, { messageId: 'MSG-061', score: 1 }],
    [{ messageId: 'MSG-061', score: Infinity }],
  ].map((hits, i) => ({ hits, topK: i === 0 ? 1 : 2 })))('rejects invalid retriever results', async ({ hits, topK }) => {
    await expect(runBaseline({ question: 'q', mode: 'keyword', topK }, { documents, retrievers: { keyword: { search: async () => hits } } })).rejects.toThrow();
  });
  it.each([[], [0,0,0], [1,2], [1,Infinity,2]].map(vector => ({ vector })))('rejects malformed reused vectors $vector', async ({ vector }) => {
    const docs = makeDocuments({ A: 'mint' });
    const embedder = fakeEmbedder();
    const { index } = await buildEmbeddingIndex(docs, embedder);
    index.entries.A.vector = vector;
    await expect(buildEmbeddingIndex(docs, embedder, index)).rejects.toThrow();
  });
  it('rejects short provider batches', async () => {
    const embedder = fakeEmbedder();
    embedder.embedMany.mockResolvedValue({ vectors: [[1,0,1]], tokens: 10 });
    await expect(buildEmbeddingIndex(makeDocuments({A:'mint',B:'sage'}), embedder)).rejects.toThrow('batch size mismatch');
  });
  it('rejects corrupt on-disk dimensions and preserves the previous cache on invalid write', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'baseline-review-'));
    try {
      const path = join(folder, 'index.json');
      const { index } = await buildEmbeddingIndex(makeDocuments({A:'mint'}), fakeEmbedder());
      await writeEmbeddingIndex(index, path);
      const invalid = { ...index, dimensions: 99 };
      await expect(writeEmbeddingIndex(invalid, path)).rejects.toThrow();
      expect(await readEmbeddingIndex(path)).toEqual(index);
      await writeFile(path, JSON.stringify(invalid));
      await expect(readEmbeddingIndex(path)).rejects.toThrow('is damaged');
    } finally { await rm(folder, {recursive:true,force:true}); }
  });
  it.each(['http://api.openai.com/v1','https://other.example/v1','https://api.openai.com/v1?x=1'])('rejects untrusted endpoint %s', baseUrl => {
    expect(() => embeddingConfigFromEnv({ OPENAI_BASE_URL: baseUrl })).toThrow('official HTTPS');
    expect(() => createOpenAIEmbedder({ apiKey:'test',model:'test',baseUrl })).toThrow('official HTTPS');
  });
  it('rejects zero and nonfinite vectors', () => {
    expect(() => cosine([Infinity,1],[1,2])).toThrow('nonfinite');
    expect(() => cosine([0,0],[1,2])).toThrow('zero');
  });
});
