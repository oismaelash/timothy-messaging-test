/** Adapter: ContactRepository em Postgres (vale para pg e PGlite). */
import type { ContactRepository, ContactSummary } from '@/application/ports';
import type { Contact, ContactStatus } from '@/domain/contact';
import { CONTACT_COLUMNS, toContact } from './mappers';
import type { Executor } from './database';

export function createContactRepository(db: Executor): ContactRepository {
  return {
    async byId(id) {
      const rows = await db.query(`SELECT ${CONTACT_COLUMNS} FROM contacts WHERE id = $1`, [id]);
      return rows[0] ? toContact(rows[0]) : null;
    },
    async byPhone(phone) {
      const rows = await db.query(`SELECT ${CONTACT_COLUMNS} FROM contacts WHERE phone = $1`, [phone]);
      return rows[0] ? toContact(rows[0]) : null;
    },
    async create({ name, phone }) {
      const rows = await db.query(
        `INSERT INTO contacts (name, phone) VALUES ($1, $2) RETURNING ${CONTACT_COLUMNS}`,
        [name, phone]
      );
      return toContact(rows[0]);
    },
    async rename(id, name) {
      await db.query('UPDATE contacts SET name = $2, updated_at = now() WHERE id = $1', [id, name]);
    },
    async setStatus(id, status: ContactStatus) {
      const rows = await db.query(
        `UPDATE contacts SET status = $2, updated_at = now() WHERE id = $1 RETURNING ${CONTACT_COLUMNS}`,
        [id, status]
      );
      return rows[0] ? toContact(rows[0]) : null;
    },
    async touch(id) {
      await db.query('UPDATE contacts SET updated_at = now() WHERE id = $1', [id]);
    },
    async markSeen(id) {
      await db.query('UPDATE contacts SET last_seen_at = now() WHERE id = $1', [id]);
    },
    async listSummaries() {
      const rows = await db.query(
        `SELECT ${CONTACT_COLUMNS},
           (SELECT body FROM messages m
             WHERE m.contact_id = contacts.id
             ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message,
           to_char((SELECT max(m.created_at) FROM messages m WHERE m.contact_id = contacts.id)
             AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_message_at,
           (SELECT count(*)::int FROM messages m
             WHERE m.contact_id = contacts.id AND m.direction = 'in'
               AND (contacts.last_seen_at IS NULL OR m.created_at > contacts.last_seen_at)
           ) AS unread_count
         FROM contacts
         ORDER BY last_message_at DESC NULLS LAST, contacts.created_at DESC`
      );
      return rows.map((row): ContactSummary => {
        const contact = toContact(row);
        return {
          ...contact,
          lastMessage: (row.last_message as string) ?? null,
          lastMessageAt: (row.last_message_at as string) ?? null,
          unreadCount: row.unread_count as number,
        };
      });
    },
  };
}
