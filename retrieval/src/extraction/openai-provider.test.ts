import { describe, expect, it, vi } from 'vitest';
import { openAIConfigFromEnv } from '../shared/openai-structured.js';
import { OpenAIProvider } from './openai-provider.js';
import { ExtractionResultSchema } from './schema.js';

const config = { apiKey: 'test-key', model: 'test-model', timeoutMs: 1000, maxOutputTokens: 4096 };
const prompt = { version: '1', system: 'Extract JSON. Omit unknown optional fields.', user: '{"messages":[]}' };
const output = { entities: [{ localId: 'e1', name: 'Morgan', kind: 'person', form: null, sourceMessageId: null }], claims: [] };
const envelope = {
  status: 'completed', model: 'test-model-snapshot',
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(output) }] }],
  usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
};
function mock(payload: unknown, status = 200) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(payload), { status }));
}

describe('OpenAI provider', () => {
  it('sends strict schema, separate roles, no storage and token cap', async () => {
    const request = mock(envelope);
    const result = await new OpenAIProvider(config, request).generate(prompt);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer test-key' });
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model: 'test-model', store: false, max_output_tokens: 4096 });
    expect(body.input[0].role).toBe('system');
    expect(body.input[0].content).toContain('use null');
    expect(body.input[1]).toEqual({ role: 'user', content: prompt.user });
    expect(body.text.format).toMatchObject({ type: 'json_schema', strict: true });
    const entity = body.text.format.schema.properties.entities.items;
    expect(entity.required).toContain('form');
    expect(entity.additionalProperties).toBe(false);
    expect(result.model).toBe('test-model-snapshot');
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15 });
    expect(ExtractionResultSchema.parse(result.output)).toEqual({ entities: [{ localId: 'e1', name: 'Morgan', kind: 'person' }], claims: [] });
  });
  it('preserves a source actor message reference through the strict wire adapter', async () => {
    const data = { entities: [{localId:'speaker',name:'Sender of M1',kind:'source_actor',form:null,sourceMessageId:'M1'}], claims:[] };
    const response = { ...envelope, output: [{type:'message',content:[{type:'output_text',text:JSON.stringify(data)}]}] };
    const result = await new OpenAIProvider(config, mock(response)).generate(prompt);
    expect(ExtractionResultSchema.parse(result.output).entities[0]).toEqual({localId:'speaker',name:'Sender of M1',kind:'source_actor',sourceMessageId:'M1'});
  });
  it('normalizes nullable claim fields without removing numeric zero', async () => {
    const claim = { predicate: 'MONTHLY_SUPPLY', subjectId: 'e1', objectId: 'e2', contextIds: [], value: null, quantity: 0, unit: 'seed', period: 'month', eventDate: null, assertedAt: '2020-01-03T10:00:00Z', modality: 'reported', evidence: [{ messageId: 'M1', quote: 'No seeds this month.' }] };
    const data = { entities: [], claims: [claim] };
    const response = { ...envelope, output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }] };
    const result = await new OpenAIProvider(config, mock(response)).generate(prompt);
    const { value, eventDate, ...expected } = claim;
    expect(result.output).toEqual({ entities: [], claims: [expected] });
  });
  it('returns null for unavailable usage', async () => {
    const result = await new OpenAIProvider(config, mock({ ...envelope, usage: undefined })).generate(prompt);
    expect(result.usage).toBeNull();
  });
  it('rejects a refusal', async () => {
    const response = { ...envelope, output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No' }] }] };
    await expect(new OpenAIProvider(config, mock(response)).generate(prompt)).rejects.toThrow('refused');
  });
  it('rejects incomplete responses', async () => {
    await expect(new OpenAIProvider(config, mock({ ...envelope, status: 'incomplete' })).generate(prompt)).rejects.toThrow('not completed');
  });
  it('rejects invalid model JSON', async () => {
    const response = { ...envelope, output: [{ type: 'message', content: [{ type: 'output_text', text: '{' }] }] };
    await expect(new OpenAIProvider(config, mock(response)).generate(prompt)).rejects.toThrow('Invalid model JSON');
  });
  it('rejects invalid wire shape', async () => {
    const response = { ...envelope, output: [{ type: 'message', content: [{ type: 'output_text', text: '{"entities":[{}],"claims":[]}' }] }] };
    await expect(new OpenAIProvider(config, mock(response)).generate(prompt)).rejects.toThrow('Invalid structured model output');
  });
  it('rejects missing output and malformed envelopes', async () => {
    await expect(new OpenAIProvider(config, mock({ ...envelope, output: [] })).generate(prompt)).rejects.toThrow('Expected one');
    await expect(new OpenAIProvider(config, mock({})).generate(prompt)).rejects.toThrow('Invalid OpenAI response envelope');
  });
  it('reports HTTP status without leaking body', async () => {
    await expect(new OpenAIProvider(config, mock({ secret: 'test-key' }, 429)).generate(prompt)).rejects.toThrow(/^OpenAI HTTP 429$/);
  });
  it('sanitizes network errors', async () => {
    const request = vi.fn<typeof fetch>().mockRejectedValue(new Error('test-key'));
    await expect(new OpenAIProvider(config, request).generate(prompt)).rejects.toThrow(/^OpenAI request or response decoding failed$/);
  });
  it('aborts a stalled request', async () => {
    const request = vi.fn<typeof fetch>(async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }));
    await expect(new OpenAIProvider({ ...config, timeoutMs: 5 }, request).generate(prompt)).rejects.toThrow('timed out');
  });
  it('requires explicit key and model and validates numeric limits', () => {
    expect(() => openAIConfigFromEnv({})).toThrow('OPENAI_API_KEY');
    expect(() => openAIConfigFromEnv({ OPENAI_API_KEY: 'key' })).toThrow('OPENAI_MODEL');
    expect(() => openAIConfigFromEnv({ OPENAI_API_KEY: 'key', OPENAI_MODEL: 'model', OPENAI_TIMEOUT_MS: '-1' })).toThrow('OPENAI_TIMEOUT_MS');
    expect(() => openAIConfigFromEnv({ OPENAI_API_KEY: 'key', OPENAI_MODEL: 'model', OPENAI_MAX_OUTPUT_TOKENS: 'NaN' })).toThrow('OPENAI_MAX_OUTPUT_TOKENS');
    expect(openAIConfigFromEnv({ OPENAI_API_KEY: 'key', OPENAI_MODEL: 'model' })).toEqual({ apiKey: 'key', model: 'model', timeoutMs: 60000, maxOutputTokens: 4096 });
  });
});
