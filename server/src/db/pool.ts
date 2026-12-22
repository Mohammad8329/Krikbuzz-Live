import pg, { type QueryResult, type QueryResultRow } from 'pg';

const { Pool } = pg;

export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<R>>;
}

export function createPool(databaseUrl: string, ssl: boolean): pg.Pool {
  return new Pool({
    connectionString: databaseUrl,
    // Supabase pooler presents a valid certificate; allow overriding via DATABASE_SSL=false for local Postgres.
    ssl: ssl ? { rejectUnauthorized: false } : false,
  });
}
