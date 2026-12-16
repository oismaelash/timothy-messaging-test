/**
 * Ports: as interfaces de saída (e o barramento de eventos) de que os
 * use cases precisam. Os adapters de infraestrutura implementam estas
 * interfaces; os testes unitários implementam com mocks.
 */
import type { Contact, ContactStatus } from '@/domain/contact';
import type { Message, MessageDirection } from '@/domain/message';

export interface ContactSummary extends Contact {
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export interface ContactRepository {
  byId(id: number): Promise<Contact | null>;
  byPhone(phone: string): Promise<Contact | null>;
  create(input: { name: string; phone: string }): Promise<Contact>;
  rename(id: number, name: string): Promise<void>;
  setStatus(id: number, status: ContactStatus): Promise<Contact | null>;
  touch(id: number): Promise<void>;
  markSeen(id: number): Promise<void>;
  listSummaries(): Promise<ContactSummary[]>;
}

export interface MessageRepository {
  add(input: { contactId: number; direction: MessageDirection; body: string }): Promise<Message>;
  listByContact(contactId: number): Promise<Message[]>;
}

/** Evento de domínio gravado na outbox NA MESMA transação da mensagem. */
export interface OutboxEvent {
  type: 'message.created';
  contactId: number;
  messageId: number;
  direction: MessageDirection;
}

export interface StoredOutboxEvent extends OutboxEvent {
  id: number;
}

export interface OutboxRepository {
  add(event: OutboxEvent): Promise<void>;
  listUnpublished(limit?: number): Promise<StoredOutboxEvent[]>;
  markPublished(ids: number[]): Promise<void>;
}

/** Conjunto de repositórios amarrados a uma transação. */
export interface Store {
  contacts: ContactRepository;
  messages: MessageRepository;
  outbox: OutboxRepository;
}

/** Abre a transação, entrega o Store transacional e faz commit/rollback. */
export interface UnitOfWork {
  run<T>(work: (store: Store) => Promise<T>): Promise<T>;
}

/** Publicador de tempo real (SSE). contactId null = canal do CRM (todos). */
export interface EventPublisher {
  publish(event: OutboxEvent): void;
}

/** Sugestor de respostas (IA ou fallback local). */
export interface ReplySuggester {
  suggest(input: { contactName: string; history: Message[] }): Promise<string[]>;
}
