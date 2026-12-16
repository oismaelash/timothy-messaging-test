/**
 * Use case: receber mensagem do cliente (vinda do "WhatsApp").
 * Cria o contato na primeira mensagem, aplica a regra de status do domínio,
 * grava mensagem e evento de outbox NA MESMA transação e publica no tempo
 * real depois do commit.
 */
import { statusAfterInbound, type Contact } from '@/domain/contact';
import type { Message } from '@/domain/message';
import type { EventPublisher, UnitOfWork } from '../ports';

export interface ReceiveInboundInput {
  name: string;
  phone: string;
  body: string;
}

export function makeReceiveInboundMessage(deps: { uow: UnitOfWork; publisher: EventPublisher }) {
  return async function receiveInboundMessage(
    input: ReceiveInboundInput
  ): Promise<{ contact: Contact; message: Message }> {
    const result = await deps.uow.run(async (store) => {
      let contact = await store.contacts.byPhone(input.phone);
      if (!contact) {
        contact = await store.contacts.create({ name: input.name, phone: input.phone });
      } else {
        if (contact.name !== input.name) {
          await store.contacts.rename(contact.id, input.name);
        }
        const next = statusAfterInbound(contact.status);
        if (next !== contact.status) {
          await store.contacts.setStatus(contact.id, next);
        }
        await store.contacts.touch(contact.id);
        contact = (await store.contacts.byId(contact.id))!;
      }
      const message = await store.messages.add({
        contactId: contact.id,
        direction: 'in',
        body: input.body,
      });
      await store.outbox.add({
        type: 'message.created',
        contactId: contact.id,
        messageId: message.id,
        direction: 'in',
      });
      return { contact, message };
    });
    // Pós-commit: o relay drena a outbox e publica no tempo real.
    deps.publisher.publish({
      type: 'message.created',
      contactId: result.contact.id,
      messageId: result.message.id,
      direction: 'in',
    });
    return result;
  };
}
