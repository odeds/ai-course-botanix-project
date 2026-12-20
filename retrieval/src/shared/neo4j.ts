import neo4j, { type Driver } from 'neo4j-driver';

export interface Neo4jConfig {
  uri: string;
  user: string;
  password: string;
  database: string;
}

/** Reads connection settings from the environment. No secrets are defaulted. `_USERNAME` is the name in Aura's credentials file. */
export function neo4jConfigFromEnv(env: NodeJS.ProcessEnv = process.env, prefix = 'NEO4J'): Neo4jConfig {
  const password = env[`${prefix}_PASSWORD`];
  if (!password) {
    throw new Error(`${prefix}_PASSWORD is not set (see .env.example)`);
  }
  return {
    uri: env[`${prefix}_URI`] ?? 'bolt://localhost:7687',
    user: env[`${prefix}_USER`] ?? env[`${prefix}_USERNAME`] ?? 'neo4j',
    password,
    database: env[`${prefix}_DATABASE`] ?? 'neo4j',
  };
}

export function createDriver(config: Neo4jConfig): Driver {
  return neo4j.driver(config.uri, neo4j.auth.basic(config.user, config.password));
}
