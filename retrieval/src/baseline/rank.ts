import type { Hit } from '../shared/contracts.js';

/** Best score first. Equal scores are ordered by message ID, so the same search always returns the same list. */
export function topHits(hits: Hit[], k: number): Hit[] {
  if (!Number.isInteger(k) || k < 1) throw new Error(`k must be a positive integer, got ${k}`);
  return [...hits]
    .sort((a, b) => b.score - a.score || (a.messageId < b.messageId ? -1 : a.messageId > b.messageId ? 1 : 0))
    .slice(0, k);
}
