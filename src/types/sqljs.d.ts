/**
 * The part of `sql.js` the food catalog and the `scripts/food-db` commands
 * use; the package ships no types.
 */
declare module 'sql.js' {
  export type SqlValue = number | string | Uint8Array | null;
  export type SqlRow = Record<string, SqlValue>;

  export interface Statement {
    bind(params?: Record<string, SqlValue>): boolean;
    step(): boolean;
    getAsObject(): SqlRow;
    run(params?: Record<string, SqlValue>): void;
    free(): boolean;
  }

  export interface QueryExecResult {
    columns: string[];
    values: SqlValue[][];
  }

  export interface Database {
    prepare(sql: string): Statement;
    run(sql: string): Database;
    exec(sql: string): QueryExecResult[];
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: Uint8Array) => Database;
  }

  export default function initSqlJs(config?: {
    locateFile?: (file: string) => string;
  }): Promise<SqlJsStatic>;
}
