import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { EmailDatasetSchema } from '../import/schema.js';
import { buildImportPlan } from '../import/plan.js';
import { buildExtractionPrompt } from './prompt.js';
import { extract, ExtractionValidationError } from './extractor.js';
import { openAIConfigFromEnv } from '../shared/openai-structured.js';
import { OpenAIProvider } from './openai-provider.js';
import type { LLMProvider } from './provider.js';

const DATASET = fileURLToPath(new URL('../../data/emails.json', import.meta.url));
const USAGE = 'Usage: npm run extract -- --thread THR-043 [--dry-run] | --list | --help';

export interface CliDependencies {
  loadDataset: () => Promise<unknown>;
  createProvider: () => LLMProvider;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export async function runCli(args: string[], deps: CliDependencies): Promise<number> {
  try {
    const { values } = parseArgs({
      args, strict: true, allowPositionals: false,
      options: {
        thread: { type: 'string' },
        'dry-run': { type: 'boolean' },
        list: { type: 'boolean' },
        help: { type: 'boolean' },
      },
    });
    if (values.help) {
      if (values.thread !== undefined || values.list || values['dry-run']) throw new Error(USAGE);
      deps.stdout(USAGE);
      return 0;
    }
    if (values.list ? values.thread !== undefined || values['dry-run'] : !values.thread?.trim()) {
      throw new Error(USAGE);
    }
    const dataset = EmailDatasetSchema.parse(await deps.loadDataset());
    // Reuse import's duplicate-ID checks before relying on source identities.
    buildImportPlan(dataset);
    const threads = [...new Map(dataset.map(t => [t.thread_id, t])).values()];
    if (values.list) {
      deps.stdout(JSON.stringify(threads.map(t => ({
        threadId: t.thread_id, subject: t.subject, messageCount: t.messages.length,
      })), null, 2));
      return 0;
    }
    const thread = threads.find(t => t.thread_id === values.thread);
    if (!thread) throw new Error('Unknown thread ID; use --list');
    const metadata = { threadId: thread.thread_id, subject: thread.subject, messageCount: thread.messages.length };
    if (values['dry-run']) {
      deps.stdout(JSON.stringify({ ...metadata, mode: 'dry-run', prompt: buildExtractionPrompt(thread) }, null, 2));
      return 0;
    }
    // Only construct a real provider after parsing arguments and selecting a thread.
    const run = await extract(thread, deps.createProvider());
    deps.stdout(JSON.stringify({ ...metadata, mode: 'extraction', ...run }, null, 2));
    if (run.rejectedClaims.length) {
      deps.stderr('Evidence validation rejected ' + run.rejectedClaims.length + ' claim(s); inspect rejectedClaims in JSON');
      return 1;
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Extraction failed';
    deps.stderr(message);
    if (error instanceof ExtractionValidationError) {
      deps.stderr(error.details.join('\n'));
    }
    return 1;
  }
}

async function main(): Promise<void> {
  process.exitCode = await runCli(process.argv.slice(2), {
    loadDataset: async () => JSON.parse(await readFile(DATASET, 'utf8')) as unknown,
    createProvider: () => new OpenAIProvider(openAIConfigFromEnv()),
    stdout: text => console.log(text),
    stderr: text => console.error(text),
  });
}

// Importing this module in unit tests must not execute the command.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  void main().catch(() => {
    console.error('Extraction command failed');
    process.exitCode = 1;
  });
}
