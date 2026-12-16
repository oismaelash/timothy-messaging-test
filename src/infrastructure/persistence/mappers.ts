/** Linha -> objeto de domínio, com datas em ISO UTC vindas do SQL. */
import type { Contact, ContactStatus } from '@/domain/contact';
import type { Message, MessageDirection } from '@/domain/message';

export const CONTACT_COLUMNS = `
  id, name, phone, status,
  to_char(last_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_seen_at,
  to_char(created_at  AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
  to_char(updated_at  AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at
`;

export const MESSAGE_COLUMNS = `
  id, contact_id, direction, body,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
`;

export function toContact(row: Record<string, unknown>): Contact {
  return {
    id: row.id as number,
    name: row.name as string,
    phone: row.phone as string,
    status: row.status as ContactStatus,
    lastSeenAt: (row.last_seen_at as string) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export function toMessage(row: Record<string, unknown>): Message {
  return {
    id: row.id as number,
    contactId: row.contact_id as number,
    direction: row.direction as MessageDirection,
    body: row.body as string,
    createdAt: row.created_at as string,
  };
}
