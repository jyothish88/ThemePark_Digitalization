import mongoose from 'mongoose';
import pg from 'pg';
import { readDbEnv } from './env.js';
import { runMigrations } from './migrate.js';

/** Drops all ParkPal data in Postgres and Mongo, then re-applies migrations. Dev only. */
const env = readDbEnv();
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to reset a production database.');
  process.exit(1);
}
const client = new pg.Client({ connectionString: env.DATABASE_URL });
await client.connect();
await client.query(`
  DROP PUBLICATION IF EXISTS parkpal_cdc;
  DROP SCHEMA IF EXISTS drizzle CASCADE;
  DROP SCHEMA public CASCADE;
  CREATE SCHEMA public;
`);
await client.end();
await mongoose.connect(env.MONGO_URL, { serverSelectionTimeoutMS: 5000 });
await mongoose.connection.dropDatabase();
await mongoose.disconnect();
await runMigrations(env.DATABASE_URL);
console.warn('Database reset and migrated.');
