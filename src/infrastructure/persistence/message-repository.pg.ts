/** Adapter: MessageRepository em Postgres. */
import type { MessageRepository } from '@/application/ports';
import { MESSAGE_COLUMNS, toMessage } from './mappers';
import type { Executor } from './database';

export function createMessageRepository(db: Executor): MessageRepository {
  return {
    async add({ contactId, direction, body }) {
      const rows = await db.query(
        `INSERT INTO messages (contact_id, direction, body)
         VALUES ($1, $2, $3)
         RETURNING ${MESSAGE_COLUMNS}`,
        [contactId, direction, body]
      );
      return toMessage(rows[0]);
    },
    async listByContact(contactId) {
      const rows = await db.query(
        `SELECT ${MESSAGE_COLUMNS} FROM messages WHERE contact_id = $1 ORDER BY created_at, id`,
        [contactId]
      );
      return rows.map(toMessage);
    },
  };
}
