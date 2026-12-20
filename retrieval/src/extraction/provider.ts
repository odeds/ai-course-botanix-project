import type { TokenUsage } from '../shared/openai-structured.js';
import type { ExtractionPrompt } from './prompt.js';

export interface Generation {
  output: unknown;
  /** Historical prompt version when replaying captured output. */
  promptVersion?: string;
  model: string;
  usage: TokenUsage | null;
}

export interface LLMProvider {
  generate(prompt: ExtractionPrompt): Promise<Generation>;
}
