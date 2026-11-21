import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  __krillionPgPool?: Pool;
};

const connectionString =
  process.env.DATABASE_URL ?? "postgres://localhost:5432/lkrillion";

export const pool =
  globalForDb.__krillionPgPool ??
  new Pool({
    connectionString,
    max: 20, // Max 20 concurrent connections in the pool
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__krillionPgPool = pool;
}

export const db = drizzle(pool, { schema });
