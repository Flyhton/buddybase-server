import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzleNode } from 'drizzle-orm/node-postgres';
import { migrate as migrateNode } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { config, isTest } from '../config.js';
import * as schema from './schema.js';

export type Database = ReturnType<typeof drizzleNode<typeof schema>>;

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, '../../drizzle');

async function create(): Promise<{ db: Database; close: () => Promise<void> }> {
  if (isTest) {
    // PGlite verhält sich wie PostgreSQL und kann dieselben Drizzle-Migrationen anwenden.
    const client = new PGlite();
    const database = drizzlePglite(client, { schema });
    await migratePglite(database, { migrationsFolder });
    return { db: database as unknown as Database, close: () => client.close() };
  }

  const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
  const database = drizzleNode(pool, { schema });
  // Drizzle trackt angewendete Migrationen in „drizzle.__drizzle_migrations"
  // und ist damit idempotent – auch bei jedem Server-Neustart.
  await migrateNode(database, { migrationsFolder });
  return { db: database, close: () => pool.end() };
}

const instance = await create();

export const db = instance.db;
export const closeDatabase = instance.close;
