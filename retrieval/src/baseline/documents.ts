import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { EmailDatasetSchema } from '../import/schema.js';
import type { EmailMessage } from '../shared/contracts.js';

const DATASET = fileURLToPath(new URL('../../data/emails.json', import.meta.url));

/** The original message plus its thread, the same shape as GET /api/messages/:id. */
export interface SourceMessage extends EmailMessage {
  threadId: string;
  subject: string;
}

/** One message = one retrieval document. Only `searchText` is searched; `source` stays untouched for evidence. */
export interface MessageDocument {
  id: string;
  searchText: string;
  source: SourceMessage;
}

export function buildDocuments(raw: unknown): MessageDocument[] {
  const documents = new Map<string, MessageDocument>();
  for (const thread of EmailDatasetSchema.parse(raw)) {
    for (const message of thread.messages) {
      const id = message.message_id;
      if (documents.has(id)) throw new Error(`duplicate message ID ${id}`);
      documents.set(id, {
        id,
        searchText: `${thread.subject}\n${message.body}`,
        source: { ...message, threadId: thread.thread_id, subject: thread.subject },
      });
    }
  }
  return [...documents.values()];
}

export async function loadDocuments(path = DATASET): Promise<MessageDocument[]> {
  return buildDocuments(JSON.parse(await readFile(path, 'utf8')));
}

/** Fingerprint of the embedded text, so a cached vector is never reused for text that changed. */
export function textHash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
