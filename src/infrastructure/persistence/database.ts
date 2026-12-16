/**
 * Adapter de banco: driver Postgres com duas configurações.
 *  - DATABASE_URL definida: Postgres real (ex.: Neon) via `pg`.
 *  - Sem DATABASE_URL: PGlite (Postgres embutido em WASM) persistido em disco.
 *
 * Expõe `query` e `transaction`; quem usa não sabe qual driver está atrás.
 */

export interface Executor {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Database extends Executor {
  transaction<T>(work: (tx: Executor) => Promise<T>): Promise<T>;
}

/** Cria o schema na primeira conexão. Idempotente. */
export async function migrate(db: Executor): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS contacts (
      id           SERIAL PRIMARY KEY,
      name         TEXT NOT NULL,
      phone        TEXT NOT NULL UNIQUE,
      status       TEXT NOT NULL DEFAULT 'novo'
                   CHECK (status IN ('novo', 'em_atendimento', 'fechado')),
      last_seen_at TIMESTAMPTZ,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id         SERIAL PRIMARY KEY,
      contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      direction  TEXT NOT NULL CHECK (direction IN ('in', 'out')),
      body       TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_messages_contact_created ON messages (contact_id, created_at, id)'
  );
  // Outbox transacional: o evento grava junto com a mensagem e o relay
  // publica depois do commit, sem Redis ou broker externo.
  await db.query(`
    CREATE TABLE IF NOT EXISTS outbox_events (
      id           SERIAL PRIMARY KEY,
      type         TEXT NOT NULL,
      contact_id   INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      message_id   INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      direction    TEXT NOT NULL CHECK (direction IN ('in', 'out')),
      published_at TIMESTAMPTZ,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_outbox_unpublished ON outbox_events (id) WHERE published_at IS NULL'
  );
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_outbox_contact_id ON outbox_events (contact_id, id)'
  );
}

export async function createDatabase(config: { databaseUrl: string; pgliteDir: string }): Promise<Database> {
  if (config.databaseUrl) {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: config.databaseUrl });
    const db: Database = {
      async query(text, params = []) {
        const result = await pool.query(text, params);
        return result.rows as never[];
      },
      async transaction(work) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const tx: Executor = {
            async query(text, params = []) {
              const result = await client.query(text, params);
              return result.rows as never[];
            },
          };
          const out = await work(tx);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
    };
    // Two instances can boot against the same empty database concurrently.
    await db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1::bigint)', [851284054]);
      await migrate(tx);
    });
    return db;
  }

  const { PGlite } = await import('@electric-sql/pglite');
  const client = new PGlite(config.pgliteDir);
  const exec = (c: { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): Executor => ({
    async query(text, params = []) {
      const result = await c.query(text, params);
      return result.rows as never[];
    },
  });
  const db: Database = {
    ...exec(client),
    async transaction(work) {
      // PGlite: transação com API própria; BEGIN manual em cima da mesma
      // conexão única também funciona, mas a API garante isolamento.
      return client.transaction(async (tx) => work(exec(tx)));
    },
  };
  await migrate(db);
  return db;
}
