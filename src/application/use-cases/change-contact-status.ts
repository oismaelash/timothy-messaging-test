/** Use case: atendente muda o status do contato manualmente. */
import { isValidStatus, type Contact, type ContactStatus } from '@/domain/contact';
import type { UnitOfWork } from '../ports';
import { ContactNotFoundError } from './send-agent-reply';

export class InvalidStatusError extends Error {
  readonly name = 'InvalidStatusError';
  constructor(public readonly status: string) {
    super(`Status inválido: ${status}`);
  }
}

export function isInvalidStatus(err: unknown): boolean {
  return err instanceof Error && err.name === 'InvalidStatusError';
}

export function makeChangeContactStatus(deps: { uow: UnitOfWork }) {
  return async function changeContactStatus(id: number, status: string): Promise<Contact> {
    if (!isValidStatus(status)) {
      throw new InvalidStatusError(status);
    }
    return deps.uow.run(async (store) => {
      const contact = await store.contacts.setStatus(id, status as ContactStatus);
      if (!contact) {
        throw new ContactNotFoundError(id);
      }
      return contact;
    });
  };
}
