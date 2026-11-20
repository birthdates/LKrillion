import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  __krillionSqlite?: Database.Database;
};

const dbPath = process.env.DATABASE_URL ?? "./krillion.db";

const sqlite =
  globalForDb.__krillionSqlite ??
  new Database(dbPath, {
    fileMustExist: false,
  });

sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

if (process.env.NODE_ENV !== "production") {
  globalForDb.__krillionSqlite = sqlite;
}

export const db = drizzle(sqlite, { schema });
export { sqlite };
