import { mkdir, readFile } from "node:fs/promises";
import pg from "pg";
import { drizzle as drizzlePostgres, type NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { PgliteQueryResultHKT } from "drizzle-orm/pglite";
import * as schema from "./schema.ts";

type DbMode = "postgres" | "pglite";
type Database = PgDatabase<NodePgQueryResultHKT | PgliteQueryResultHKT, typeof schema>;

interface Connection {
  db: Database;
  applySchema: (ddl: string) => Promise<void>;
  close: () => Promise<void>;
}

let connection: Promise<Connection> | undefined;
let connectionMode: DbMode | undefined;
let schemaReady: Promise<Database> | undefined;
let closing: Promise<void> | undefined;

export function getDbMode(): DbMode {
  return connectionMode ?? (process.env.DATABASE_URL?.trim() ? "postgres" : "pglite");
}

async function openConnection(databaseUrl: string | undefined): Promise<Connection> {
  const isServerless = Boolean(process.env.NETLIFY || process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
  if (databaseUrl) {
    const pool = new pg.Pool({
      connectionString: databaseUrl,
      max: isServerless ? 2 : 10,
      idleTimeoutMillis: 10_000,
    });
    return {
      db: drizzlePostgres(pool, { schema }),
      async applySchema(ddl) {
        const client = await pool.connect();
        let discard = false;
        try {
          await client.query("BEGIN");
          // Serialize schema DDL across processes pointing at the same database.
          await client.query("SELECT pg_advisory_xact_lock($1, $2)", [104, 1]);
          await client.query(ddl);
          await client.query("COMMIT");
        } catch (error) {
          try {
            await client.query("ROLLBACK");
          } catch {
            discard = true;
          }
          throw error;
        } finally {
          client.release(discard);
        }
      },
      close: () => pool.end(),
    };
  }

  const [{ PGlite }, { drizzle }] = await Promise.all([
    import("@electric-sql/pglite"),
    import("drizzle-orm/pglite"),
  ]);
  const inMemory = process.env.NODE_ENV === "test" || process.env.VITEST !== undefined;
  const dataDir = inMemory
    ? "memory://"
    : isServerless
      ? "/tmp/hangarflow-pglite"
      : ".data/pglite";
  if (!inMemory) await mkdir(dataDir, { recursive: true });

  const client = await PGlite.create(dataDir);
  return {
    db: drizzle(client, { schema }),
    async applySchema(ddl) {
      await client.exec(ddl);
    },
    close: () => client.close(),
  };
}

function getConnection(): Promise<Connection> {
  if (!connection) {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    connectionMode = databaseUrl ? "postgres" : "pglite";
    connection = openConnection(databaseUrl).catch((error: unknown) => {
      connection = undefined;
      connectionMode = undefined;
      throw error;
    });
  }
  return connection;
}

export async function getDb(): Promise<Database> {
  if (closing) await closing;
  return (await getConnection()).db;
}

async function readMigration(filename: string): Promise<string> {
  if (import.meta.url) {
    try {
      return await readFile(new URL(`./migrations/${filename}`, import.meta.url), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  // The Netlify bundle includes migrations under its working directory.
  return readFile(`db/migrations/${filename}`, "utf8");
}

export async function ensureSchema(): Promise<Database> {
  if (closing) await closing;
  schemaReady ??= getConnection().then(async ({ db, applySchema }) => {
    const migrations = await Promise.all([
      readMigration("0001_initial.sql"),
      readMigration("0003_auth_tables.sql"),
      readMigration("0004_hangar14_disciplines_and_training.sql"),
    ]);
    await applySchema(migrations.join("\n"));
    return db;
  }).catch((error: unknown) => {
    schemaReady = undefined;
    throw error;
  });
  return schemaReady;
}

export function closeDb(): Promise<void> {
  closing ??= (async () => {
    try {
      await schemaReady?.catch(() => undefined);
      const current = await connection?.catch(() => undefined);
      await current?.close();
    } finally {
      connection = undefined;
      connectionMode = undefined;
      schemaReady = undefined;
    }
  })().finally(() => {
    closing = undefined;
  });
  return closing;
}
