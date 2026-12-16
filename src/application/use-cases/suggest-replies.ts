/**
 * Use case: sugerir respostas para o atendente.
 * Tenta o suggestor primário (IA via OpenRouter); qualquer falha ou
 * configuração ausente cai no fallback local — a feature nunca quebra.
 */
import type { ReplySuggester, UnitOfWork } from '../ports';
import { ContactNotFoundError } from './send-agent-reply';

export interface SuggestionResult {
  source: 'ai' | 'fallback';
  suggestions: string[];
}

export function makeSuggestReplies(deps: {
  uow: UnitOfWork;
  primary: ReplySuggester | null;
  fallback: ReplySuggester;
}) {
  return async function suggestReplies(contactId: number): Promise<SuggestionResult> {
    const { contact, messages } = await deps.uow.run(async (store) => {
      const found = await store.contacts.byId(contactId);
      if (!found) {
        throw new ContactNotFoundError(contactId);
      }
      return { contact: found, messages: await store.messages.listByContact(contactId) };
    });

    if (deps.primary) {
      try {
        const suggestions = await deps.primary.suggest({ contactName: contact.name, history: messages });
        if (suggestions.length > 0) {
          return { source: 'ai', suggestions };
        }
      } catch {
        // Cai no fallback abaixo.
      }
    }
    return {
      source: 'fallback',
      suggestions: await deps.fallback.suggest({ contactName: contact.name, history: messages }),
    };
  };
}
