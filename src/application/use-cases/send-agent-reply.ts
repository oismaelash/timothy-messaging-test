/**
 * Use case: atendente responde pelo CRM. A resposta em contato "novo"
 * move para "em_atendimento" (regra do domínio) e o evento segue o mesmo
 * caminho da mensagem do cliente: outbox na transação, publicação pós-commit.
 */
import { statusAfterAgentReply, type Contact } from '@/domain/contact';
import type { Message } from '@/domain/message';
import type { EventPublisher, UnitOfWork } from '../ports';

export class ContactNotFoundError extends Error {
  readonly name = 'ContactNotFoundError';
  constructor(public readonly contactId: number) {
    super(`Contato ${contactId} não encontrado`);
  }
}

/** instanceof falha entre bundles separados do Next em dev; compare pelo name. */
export function isContactNotFound(err: unknown): boolean {
  return err instanceof Error && err.name === 'ContactNotFoundError';
}

export function makeSendAgentReply(deps: { uow: UnitOfWork; publisher: EventPublisher }) {
  return async function sendAgentReply(
    contactId: number,
    body: string
  ): Promise<{ contact: Contact; message: Message }> {
    const result = await deps.uow.run(async (store) => {
      const existing = await store.contacts.byId(contactId);
      if (!existing) {
        throw new ContactNotFoundError(contactId);
      }
      const message = await store.messages.add({ contactId, direction: 'out', body });
      const next = statusAfterAgentReply(existing.status);
      if (next !== existing.status) {
        await store.contacts.setStatus(contactId, next);
      }
      await store.contacts.touch(contactId);
      await store.outbox.add({
        type: 'message.created',
        contactId,
        messageId: message.id,
        direction: 'out',
      });
      const contact = (await store.contacts.byId(contactId))!;
      return { contact, message };
    });
    deps.publisher.publish({
      type: 'message.created',
      contactId,
      messageId: result.message.id,
      direction: 'out',
    });
    return result;
  };
}
