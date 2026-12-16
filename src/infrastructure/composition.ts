/**
 * Composition root: monta adapters concretos atrás das ports e expõe os
 * use cases prontos para as rotas (adapters de entrada HTTP).
 *
 * Singleton em globalThis: o Next em dev carrega módulos por rota, e o
 * banco embutido e o hub SSE precisam ser a MESMA instância no processo.
 */
import { makeReceiveInboundMessage } from '@/application/use-cases/receive-inbound-message';
import { makeSendAgentReply } from '@/application/use-cases/send-agent-reply';
import { makeChangeContactStatus } from '@/application/use-cases/change-contact-status';
import { makeListContacts } from '@/application/use-cases/list-contacts';
import { makeFindContactByPhone, makeGetConversation } from '@/application/use-cases/get-conversation';
import { makeSuggestReplies } from '@/application/use-cases/suggest-replies';
import type { EventPublisher, Store } from '@/application/ports';
import { config } from './config';
import { createDatabase } from './persistence/database';
import { createDirectStore, createUnitOfWork } from './persistence/unit-of-work.pg';
import { SseHub } from './realtime/sse-hub';
import { createFallbackSuggester } from './ai/fallback-suggester';
import { createOpenRouterSuggester } from './ai/openrouter-suggester';

export interface App {
  useCases: {
    receiveInboundMessage: ReturnType<typeof makeReceiveInboundMessage>;
    sendAgentReply: ReturnType<typeof makeSendAgentReply>;
    changeContactStatus: ReturnType<typeof makeChangeContactStatus>;
    listContacts: ReturnType<typeof makeListContacts>;
    getConversation: ReturnType<typeof makeGetConversation>;
    findContactByPhone: ReturnType<typeof makeFindContactByPhone>;
    suggestReplies: ReturnType<typeof makeSuggestReplies>;
  };
  hub: SseHub;
  store: Store;
}

const globalCache = globalThis as unknown as { __timothyApp?: Promise<App> };

/**
 * Relay da outbox: publica no hub os eventos gravados e marca como
 * publicados. Roda inline após cada escrita (drenagem imediata); num
 * cenário com várias instâncias, viraria um worker com lock — ver README.
 */
function makeRelayPublisher(store: Store, hub: SseHub): EventPublisher {
  return {
    publish() {
      // Drena de forma assíncrona: a resposta HTTP não espera o relay.
      void (async () => {
        const pending = await store.outbox.listUnpublished();
        for (const event of pending) {
          hub.publish(event);
        }
        await store.outbox.markPublished(pending.map((e) => e.id));
      })().catch(() => {
        // Falha no relay não derruba o fluxo; a próxima escrita redrena.
      });
    },
  };
}

export function getApp(): Promise<App> {
  if (!globalCache.__timothyApp) {
    globalCache.__timothyApp = (async (): Promise<App> => {
      const db = await createDatabase(config);
      const uow = createUnitOfWork(db);
      const store = createDirectStore(db);
      const hub = new SseHub();
      const publisher = makeRelayPublisher(store, hub);
      const suggester = config.openRouter.apiKey
        ? createOpenRouterSuggester(config.openRouter)
        : null;
      return {
        hub,
        store,
        useCases: {
          receiveInboundMessage: makeReceiveInboundMessage({ uow, publisher }),
          sendAgentReply: makeSendAgentReply({ uow, publisher }),
          changeContactStatus: makeChangeContactStatus({ uow }),
          listContacts: makeListContacts({ uow }),
          getConversation: makeGetConversation({ uow }),
          findContactByPhone: makeFindContactByPhone({ uow }),
          suggestReplies: makeSuggestReplies({
            uow,
            primary: suggester,
            fallback: createFallbackSuggester(),
          }),
        },
      };
    })();
  }
  return globalCache.__timothyApp;
}

/** Usado só pelos testes para isolar cada suíte. */
export function resetAppForTests(): void {
  delete globalCache.__timothyApp;
}
