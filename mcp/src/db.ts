import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_DB_PATH = path.resolve(__dirname, "../../data/consciencia.db");
const DEFAULT_DB_PATH = existsSync(LOCAL_DB_PATH) ? LOCAL_DB_PATH : "/home/paulovolker/Consciencia/data/consciencia.db";

let dbInstance: DatabaseSync | null = null;
const columnCache = new Map<string, string[]>();

export function getDbPath(): string {
  return process.env.CONSCIENCIA_DB_PATH || DEFAULT_DB_PATH;
}

export function hasDb(): boolean {
  return existsSync(getDbPath());
}

/**
 * Returns a read-only SQLite connection to consciencia.db.
 * Opens lazily so the MCP server can boot even before ETL finishes.
 */
export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }
  const dbPath = getDbPath();
  if (!existsSync(dbPath)) {
    throw new Error(
      `Banco SQLite não encontrado em "${dbPath}". Execute o pipeline ETL (Forja) ou defina CONSCIENCIA_DB_PATH.`
    );
  }
  dbInstance = new DatabaseSync(dbPath, { readOnly: true });
  return dbInstance;
}

export function getTableColumns(tableName: string): string[] {
  const cached = columnCache.get(tableName);
  if (cached) return cached;

  const db = getDb();
  const rows = db.prepare(`PRAGMA table_info("${tableName}")`).all() as Array<{ name: string }>;
  const cols = rows.map((r) => r.name);
  columnCache.set(tableName, cols);
  return cols;
}

export function tableExists(tableName: string): boolean {
  const db = getDb();
  const row = db
    .prepare(`SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?`)
    .get(tableName) as { name: string } | undefined;
  return Boolean(row);
}

/**
 * Resolves the foreign key column name in an N:M join table dynamically.
 */
export function resolveJoinColumn(tableName: string, candidates: string[], fallbackExclude = ["id", "experiment_id", "is_primary_ref"]): string {
  const cols = getTableColumns(tableName);
  for (const c of candidates) {
    if (cols.includes(c)) return c;
  }
  const remaining = cols.find((c) => !fallbackExclude.includes(c));
  if (!remaining) {
    throw new Error(`Não foi possível resolver coluna FK na tabela "${tableName}" (colunas: ${cols.join(", ")})`);
  }
  return remaining;
}

/**
 * Converts a free-text user query into a safe FTS5 MATCH expression.
 */
export function buildFtsMatchQuery(rawQuery: string): string {
  const tokens = rawQuery
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}_]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) {
    return '""';
  }
  // Quote each token as a prefix/exact term and join with OR for broad recall; BM25 ranks multi-term hits higher.
  return tokens.map((t) => `"${t.replace(/"/g, "")}"*`).join(" OR ");
}

export function safeJsonResponse(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}
