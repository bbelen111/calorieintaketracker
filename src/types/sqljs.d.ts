/** The part of `sql.js` the food catalog uses; the package ships no types. */
declare module 'sql.js' {
  export type SqlValue = number | string | Uint8Array | null;
  export type SqlRow = Record<string, SqlValue>;

  export interface Statement {
    bind(params?: Record<string, SqlValue>): boolean;
    step(): boolean;
    getAsObject(): SqlRow;
    free(): boolean;
  }

  export interface Database {
    prepare(sql: string): Statement;
  }

  export interface SqlJsStatic {
    Database: new (data?: Uint8Array) => Database;
  }

  export default function initSqlJs(config?: {
    locateFile?: (file: string) => string;
  }): Promise<SqlJsStatic>;
}
