import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

// Import this first in a command that reads settings: it loads retrieval/.env, whatever folder the
// command is started from. Variables already set in the terminal win over the file.
config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
