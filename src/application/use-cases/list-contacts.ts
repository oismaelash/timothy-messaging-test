/** Use case: lista de contatos do CRM (última mensagem, status, não lidas). */
import type { ContactSummary, UnitOfWork } from '../ports';

export function makeListContacts(deps: { uow: UnitOfWork }) {
  return function listContacts(): Promise<ContactSummary[]> {
    return deps.uow.run((store) => store.contacts.listSummaries());
  };
}
