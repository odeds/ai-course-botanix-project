import type { SearchRetriever } from '../shared/contracts.js';
import type { MessageDocument } from './documents.js';
import { topHits } from './rank.js';

// Words that carry the grammar of a question, not its subject. Without this list,
// "who", "was" and "the" would add score to unrelated emails.
const STOP_WORDS = new Set(
  `a an and any are as at be been but by can could did do does for from had has have he her his how i if in is it
   its me my of on or our she so that the their them there they this to us was we were what when where which who
   whom why will with would you your`.split(/\s+/),
);

/**
 * Lowercase words without stop words. Codes containing a digit stay whole ("PU-317" -> "pu-317")
 * while ordinary hyphenated words are split ("goods-in" -> "goods"). No stemming: "runs" does not match "running".
 */
export function tokenize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/'s\b/g, '')
    .replace(/'/g, '')
    .match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [];
  return words
    .flatMap((word) => (/\d/.test(word) ? [word] : word.split('-')))
    .filter((word) => !STOP_WORDS.has(word));
}

// Standard BM25 constants: K1 limits how much repeating a word helps, B how much long emails are penalized.
const K1 = 1.2;
const B = 0.75;

/**
 * BM25 over subject + body. A matching word is worth more when few emails contain it.
 * Emails sharing no word with the question are left out, so fewer than k hits may come back.
 */
export function createKeywordRetriever(documents: MessageDocument[]): SearchRetriever {
  const documentFrequency = new Map<string, number>();
  const indexed = documents.map(({ id, searchText }) => {
    const tokens = tokenize(searchText);
    const counts = new Map<string, number>();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    for (const token of counts.keys()) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    return { id, counts, length: tokens.length };
  });
  const averageLength = indexed.reduce((sum, d) => sum + d.length, 0) / indexed.length || 1;

  const rarity = (token: string): number => {
    const n = documentFrequency.get(token) ?? 0;
    return Math.log(1 + (indexed.length - n + 0.5) / (n + 0.5));
  };

  return {
    async search(question, k) {
      const terms = [...new Set(tokenize(question))];
      const hits = indexed.map((document) => ({
        messageId: document.id,
        score: terms.reduce((score, term) => {
          const count = document.counts.get(term) ?? 0;
          const lengthPenalty = 1 - B + (B * document.length) / averageLength;
          return score + (rarity(term) * count * (K1 + 1)) / (count + K1 * lengthPenalty);
        }, 0),
      }));
      return topHits(hits.filter((hit) => hit.score > 0), k);
    },
  };
}
