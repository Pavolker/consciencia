import { DatabaseSync } from "node:sqlite";
export declare function getDbPath(): string;
export declare function hasDb(): boolean;
/**
 * Returns a read-only SQLite connection to consciencia.db.
 * Opens lazily so the MCP server can boot even before ETL finishes.
 */
export declare function getDb(): DatabaseSync;
export declare function getTableColumns(tableName: string): string[];
export declare function tableExists(tableName: string): boolean;
/**
 * Resolves the foreign key column name in an N:M join table dynamically.
 */
export declare function resolveJoinColumn(tableName: string, candidates: string[], fallbackExclude?: string[]): string;
/**
 * Converts a free-text user query into a safe FTS5 MATCH expression.
 */
export declare function buildFtsMatchQuery(rawQuery: string): string;
export declare function safeJsonResponse(data: unknown): {
    content: {
        type: "text";
        text: string;
    }[];
};
