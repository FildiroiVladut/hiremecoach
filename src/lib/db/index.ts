import "server-only";
import { io } from "next/cache";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

// Both drivers expose the same query API; one type keeps call sites simple.
type Db = PostgresJsDatabase<typeof schema>;

/**
 * With DATABASE_URL set (Neon, Supabase, any Postgres), the app uses it.
 * Without it, it runs PGlite: real Postgres compiled to WebAssembly, stored
 * in ./.data, so local development needs nothing installed.
 * Migrations run once per process, before the first query.
 */

async function connect(): Promise<Db> {
  const migrationsFolder = path.join(process.cwd(), "drizzle");

  if (process.env.DATABASE_URL) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const db = drizzle(postgres(process.env.DATABASE_URL, { max: 5, prepare: false }), { schema });
    await migrate(db, { migrationsFolder });
    return db;
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dataDir = path.join(process.cwd(), ".data", "pglite");
  mkdirSync(dataDir, { recursive: true });
  const db = drizzle(new PGlite(dataDir), { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as Db;
}

// Kept on globalThis so dev hot reloads reuse one connection (PGlite allows one per folder).
const g = globalThis as unknown as { __hmcDb?: Promise<Db> };

/**
 * Every query is request-time I/O: `io()` tells Next.js so, and keeps the
 * clock reads inside the database driver out of prerendering.
 */
export async function getDb(): Promise<Db> {
  await io();
  g.__hmcDb ??= connect().catch((err) => {
    g.__hmcDb = undefined;
    throw err;
  });
  return g.__hmcDb;
}

export { schema };
