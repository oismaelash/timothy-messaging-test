/**
 * Use case: abrir a conversa. Quando quem lê é o atendente (as=agent),
 * marca como vista; o simulador lê sem marcar.
 */
import type { Contact } from '@/domain/contact';
import type { Message } from '@/domain/message';
import type { UnitOfWork } from '../ports';
import { ContactNotFoundError } from './send-agent-reply';

export function makeGetConversation(deps: { uow: UnitOfWork }) {
  return async function getConversation(
    contactId: number,
    opts: { asAgent?: boolean } = {}
  ): Promise<{ contact: Contact; messages: Message[] }> {
    return deps.uow.run(async (store) => {
      const contact = await store.contacts.byId(contactId);
      if (!contact) {
        throw new ContactNotFoundError(contactId);
      }
      if (opts.asAgent) {
        await store.contacts.markSeen(contactId);
      }
      const messages = await store.messages.listByContact(contactId);
      return { contact, messages };
    });
  };
}

export function makeFindContactByPhone(deps: { uow: UnitOfWork }) {
  return function findContactByPhone(phone: string) {
    return deps.uow.run((store) => store.contacts.byPhone(phone));
  };
}
