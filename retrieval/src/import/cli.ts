import '../shared/env.js';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createDriver, neo4jConfigFromEnv } from '../shared/neo4j.js';
import { buildImportPlan } from './plan.js';
import { compareCounts, importDataset } from './import.js';

const DATASET = fileURLToPath(new URL('../../data/emails.json', import.meta.url));

async function main(): Promise<void> {
  const raw = JSON.parse(await readFile(DATASET, 'utf8')) as unknown;
  const plan = buildImportPlan(raw);
  console.log('Expected from JSON:', plan.counts);
  if (plan.unresolvedReplies.length > 0) {
    console.warn('Unresolved replies (not imported as links):', plan.unresolvedReplies);
  }

  const config = neo4jConfigFromEnv();
  const driver = createDriver(config);
  try {
    const { graph } = await importDataset(driver, config.database, raw);
    console.log('Graph counts:', graph);
    const mismatches = compareCounts(plan, graph);
    if (mismatches.length > 0) {
      console.error('Mismatch:\n' + mismatches.join('\n'));
      process.exitCode = 1;
    } else {
      console.log('Graph matches JSON.');
    }
  } finally {
    await driver.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
