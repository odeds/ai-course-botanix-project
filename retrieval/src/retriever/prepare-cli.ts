import '../shared/env.js';
import { createDriver, neo4jConfigFromEnv } from '../shared/neo4j.js';
import { prepareRetriever } from './prepare.js';

async function main(): Promise<void> {
  const config = neo4jConfigFromEnv();
  const driver = createDriver(config);
  try {
    const result = await prepareRetriever(driver, config.database);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await driver.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
