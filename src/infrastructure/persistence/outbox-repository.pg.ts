/** Adapter: OutboxRepository em Postgres (tabela outbox_events). */
import type { OutboxRepository, StoredOutboxEvent } from '@/application/ports';
import type { Executor } from './database';

export function createOutboxRepository(db: Executor): OutboxRepository {
  return {
    async add(event) {
      await db.query(
        'INSERT INTO outbox_events (type, contact_id, message_id, direction) VALUES ($1, $2, $3, $4)',
        [event.type, event.contactId, event.messageId, event.direction]
      );
    },
    async listUnpublished(limit = 100) {
      const rows = await db.query(
        `SELECT id, type, contact_id, message_id, direction
           FROM outbox_events WHERE published_at IS NULL ORDER BY id LIMIT $1`,
        [limit]
      );
      return rows.map(
        (row): StoredOutboxEvent => ({
          id: row.id as number,
          type: row.type as StoredOutboxEvent['type'],
          contactId: row.contact_id as number,
          messageId: row.message_id as number,
          direction: row.direction as StoredOutboxEvent['direction'],
        })
      );
    },
    async markPublished(ids) {
      if (ids.length === 0) return;
      await db.query('UPDATE outbox_events SET published_at = now() WHERE id = ANY($1::int[])', [ids]);
    },
  };
}
