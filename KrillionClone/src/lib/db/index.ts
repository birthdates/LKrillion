import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  __krillionPgPool?: Pool;
};

function getDatabaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf-8");
      const match = content.match(/^DATABASE_URL=["']?([^"'\r\n]+)["']?/m);
      if (match) {
        process.env.DATABASE_URL = match[1];
        return match[1];
      }
    }
  } catch {}
  return "postgres://localhost:5432/lkrillion";
}

const connectionString = getDatabaseUrl();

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
