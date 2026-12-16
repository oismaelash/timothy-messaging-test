import type { StoredOutboxEvent } from '@/application/ports';
import type { Executor } from '../persistence/database';

export const OUTBOX_BATCH_SIZE = 100;

export function createSharedOutboxFeed(db: Executor) {
  return {
    async head(contactId: number | null): Promise<number> {
      const where = contactId === null ? '' : 'WHERE contact_id = $1';
      const [row] = await db.query<{ id: number }>(
        `SELECT id FROM outbox_events ${where} ORDER BY id DESC LIMIT 1`,
        contactId === null ? [] : [contactId]
      );
      return row?.id ?? 0;
    },
    async after(id: number, contactId: number | null): Promise<StoredOutboxEvent[]> {
      const contactFilter = contactId === null ? '' : 'AND contact_id = $3';
      return db.query<StoredOutboxEvent>(
        `SELECT id, type, contact_id AS "contactId", message_id AS "messageId", direction
           FROM outbox_events WHERE id > $1 ${contactFilter} ORDER BY id LIMIT $2`,
        contactId === null ? [id, OUTBOX_BATCH_SIZE] : [id, OUTBOX_BATCH_SIZE, contactId]
      );
    },
  };
}
