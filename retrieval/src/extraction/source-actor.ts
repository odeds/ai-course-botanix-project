import { createHash } from 'node:crypto';
import type { CanonicalEntity } from './identity-registry.js';

/** A message-scoped speaker reference, never a person/employer identity. */
export function sourceActor(threadId: string, messageId: string): CanonicalEntity {
  const key = createHash('sha256').update(JSON.stringify(['source-actor-v1', threadId, messageId])).digest('hex');
  return { id: 'source-actor-' + key, name: 'Sender of ' + messageId,
    kind: 'source_actor', sourceMessageId: messageId, aliases: [] };
}
