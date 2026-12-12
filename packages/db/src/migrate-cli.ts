import { readDbEnv } from './env.js';
import { runMigrations } from './migrate.js';

await runMigrations(readDbEnv().DATABASE_URL);
console.warn('Migrations applied.');
