// Types from docs/00-contracts.md, copied verbatim. That document is the source of truth: change it there first.
export interface EmailThread {
  thread_id: string; subject: string; messages: EmailMessage[];
}
export interface EmailMessage {
  message_id: string; in_reply_to: string | null; sent_at: string;
  sender: string; to: string[]; body: string;
}
export interface Evidence { messageId: string; quote: string }
export interface NameSource {
  url: string; recordId?: string; reviewedBy: string; reviewedAt: string;
}
export interface EntityBase { id: string; name: string; aliases: string[] }
export interface Plant extends EntityBase {
  kind: 'plant'; commonName: string; scientificName: string | null;
  scientificNameSource?: NameSource;
}
export interface Product extends EntityBase {
  kind: 'product'; form: 'seed' | 'fresh' | 'dried' | 'other' | 'unknown';
  plantId?: string; plantLinkSource?: NameSource;
}
export interface OtherEntity extends EntityBase {
  kind: 'person' | 'organization' | 'project' | 'booking';
}
export type Entity = Plant | Product | OtherEntity;
export interface Claim {
  id: string; predicate: string; subjectId: string;
  objectId?: string; contextIds: string[]; value?: string;
  quantity?: number; unit?: string; period?: string;
  eventDate?: string; assertedAt: string;
  modality: 'asserted' | 'requested' | 'booked' | 'reported' | 'inferred';
  evidence: Evidence[];
}
export interface Hit { messageId: string; score: number }
export type JsonValue = string | number | boolean | null
  | JsonValue[] | { [key: string]: JsonValue };
export interface QueryTrace {
  text: string; parameters: Record<string, JsonValue>; returnedRows: number;
}
export interface GraphEdge { source: string; target: string; label: string }
export interface StepBase {
  explanation: string; messageIds: string[]; query?: QueryTrace;
}
export interface AggregateGroup {
  key: string; count: number; incidentIds: string[]; messageIds: string[];
}
export interface CalculationInput {
  name: string; value: number; unit: string; messageIds: string[];
}
export type Step = StepBase & (
  | { kind: 'search'; method: 'keyword' | 'vector'; topK: number; hits: Hit[] }
  | { kind: 'traverse'; relationships: GraphEdge[] }
  | { kind: 'aggregate'; scope: 'whole-corpus' | 'retrieved';
      groups: AggregateGroup[]; denominator: number }
  | { kind: 'calculate'; inputs: CalculationInput[]; formula: string;
      result: { value: number; unit: string } }
);
export interface InvestigationRequest {
  question: string; mode: 'keyword' | 'vector' | 'graph';
  topK?: number; evidenceLimit?: number;
}
export interface RetrievalBudget {
  topK: number; evidenceLimit: number;
  contextMessageIds: string[]; contextTokens: number | null;
}
export interface Investigation {
  answer: string; evidence: Evidence[]; steps: Step[];
  gaps: string[]; conflicts: string[]; budget: RetrievalBudget;
  graph: { nodes: {id: string; label: string; kind: string}[];
           edges: GraphEdge[] };
}
export interface Retriever { search(question: string, k: number): Promise<Hit[]> }
export interface Embedder { embed(text: string): Promise<number[]> }
