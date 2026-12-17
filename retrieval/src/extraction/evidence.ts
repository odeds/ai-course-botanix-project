import type { EmailThread } from '../import/schema.js';
import type { ExtractedClaim, ExtractionResult } from './schema.js';

export interface EvidenceIssue {
  claimIndex: number;
  evidenceIndex?: number;
  code: 'unknown-message' | 'quote-mismatch' | 'assertion-time-mismatch';
  message: string;
}

export interface EvidenceCheck {
  result: ExtractionResult;
  issues: EvidenceIssue[];
}

/** Check literal provenance only. A matching quote does not prove entailment. */
export function checkEvidence(thread: EmailThread, result: ExtractionResult): EvidenceCheck {
  const messages = new Map(thread.messages.map(m => [m.message_id, m]));
  const issues: EvidenceIssue[] = [];
  const claims: ExtractedClaim[] = [];
  result.claims.forEach((claim, claimIndex) => {
    let timestampMatches = false;
    const before = issues.length;
    const seen = new Map<string, Set<string>>();
    const evidence: ExtractedClaim['evidence'] = [];
    claim.evidence.forEach((item, evidenceIndex) => {
      const source = messages.get(item.messageId);
      if (!source) {
        issues.push({ claimIndex, evidenceIndex, code: 'unknown-message', message: 'Message is not in the selected thread: ' + item.messageId });
        return;
      }
      if (!item.quote.trim() || !source.body.includes(item.quote)) {
        issues.push({ claimIndex, evidenceIndex, code: 'quote-mismatch', message: 'Quote is not an exact substring of ' + item.messageId });
        return;
      }
      // Compare the represented instant while retaining the original timestamp.
      if (Date.parse(source.sent_at) === Date.parse(claim.assertedAt)) timestampMatches = true;
      const quotes = seen.get(item.messageId) ?? new Set<string>();
      if (!quotes.has(item.quote)) {
        evidence.push(item);
        quotes.add(item.quote);
        seen.set(item.messageId, quotes);
      }
    });
    if (!timestampMatches) {
      issues.push({ claimIndex, code: 'assertion-time-mismatch', message: 'assertedAt must match the instant of at least one valid cited message' });
    }
    if (issues.length === before) claims.push({ ...claim, evidence });
  });
  return { result: { entities: result.entities, claims }, issues };
}
