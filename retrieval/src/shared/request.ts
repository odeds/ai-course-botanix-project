import { z } from 'zod';

/** Messages in data/emails.json. Limits above this make no sense for this corpus. */
export const CORPUS_SIZE = 56;

const limit = z.int().min(1).max(CORPUS_SIZE);

/**
 * Request contract shared by the baseline and graph modes. Fills in the default limits and
 * rejects invalid ones; it never clamps. The HTTP layer should turn a failure into a 400.
 */
export const InvestigationRequestSchema = z
  .object({
    question: z.string().trim().min(1, 'question must not be empty'),
    mode: z.enum(['keyword', 'vector', 'graph']),
    topK: limit.default(5),
    evidenceLimit: limit.default(30),
  })
  .refine((r) => r.topK <= r.evidenceLimit, {
    path: ['topK'],
    error: 'topK (default 5) must not be greater than evidenceLimit (default 30)',
  });
