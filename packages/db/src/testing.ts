import mongoose from 'mongoose';
import pg from 'pg';
import { runMigrations } from './migrate.js';

/** Swap the database name in a Postgres or Mongo URL. */
export function withDatabase(url: string, name: string): string {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

/**
 * Integration tests get their own databases (`<name>` in Postgres and Mongo), recreated from scratch and migrated.
 * Dev data in `parkpal` is never touched.
 */
export async function freshTestDatabases(
  databaseUrl: string,
  mongoUrl: string,
  name = 'parkpal_test',
) {
  if (!/^[a-z_]+$/.test(name)) throw new Error('test database name must be [a-z_]+');
  const admin = new pg.Client({ connectionString: databaseUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const pgUrl = withDatabase(databaseUrl, name);
  await runMigrations(pgUrl);
  const mUrl = withDatabase(mongoUrl, name);
  const m = await mongoose.createConnection(mUrl, { serverSelectionTimeoutMS: 5000 }).asPromise();
  await m.dropDatabase();
  await m.close();
  return { databaseUrl: pgUrl, mongoUrl: mUrl };
}

/** Loads the repo-root .env (tests run from a package folder) and returns the connection URLs. */
export function loadRootEnv() {
  let dir = new URL('./', import.meta.url);
  for (let i = 0; i < 6; i++) {
    try {
      process.loadEnvFile(new URL('.env', dir));
      break;
    } catch {
      dir = new URL('../', dir);
    }
  }
  const need = (k: string) => {
    const v = process.env[k];
    if (!v)
      throw new Error(
        `${k} is not set: run \`pnpm env:gen\` and start the infra with \`pnpm infra:up\``,
      );
    return v;
  };
  return {
    databaseUrl: need('DATABASE_URL'),
    mongoUrl: need('MONGO_URL'),
    redisUrl: need('REDIS_URL'),
  };
}

/** Redis URL pointing at a numbered database reserved for tests. */
export const testRedisUrl = (redisUrl: string, dbIndex: number) =>
  `${redisUrl.replace(/\/\d+$/, '')}/${dbIndex}`;
