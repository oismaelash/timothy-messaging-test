/**
 * Testes unitários dos use cases, com MOCKS das ports (sem banco, sem HTTP).
 * Rode com: npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { makeReceiveInboundMessage } from '../src/application/use-cases/receive-inbound-message';
import { makeSendAgentReply, ContactNotFoundError } from '../src/application/use-cases/send-agent-reply';
import { makeChangeContactStatus, InvalidStatusError } from '../src/application/use-cases/change-contact-status';
import { makeSuggestReplies } from '../src/application/use-cases/suggest-replies';
import { createOpenRouterSuggester } from '../src/infrastructure/ai/openrouter-suggester';
import { createFallbackSuggester } from '../src/infrastructure/ai/fallback-suggester';
import type { Contact, ContactStatus } from '../src/domain/contact';
import type { Message, MessageDirection } from '../src/domain/message';
import type { OutboxEvent, Store, UnitOfWork } from '../src/application/ports';

// ---------- fakes em memória das ports ----------

function makeFakeStore(seed: Contact[] = []) {
  const contacts = new Map(seed.map((c) => [c.id, { ...c }]));
  const messages: Message[] = [];
  const outbox: OutboxEvent[] = [];
  let nextContactId = Math.max(0, ...seed.map((c) => c.id)) + 1;
  let nextMessageId = 1;

  const store: Store = {
    contacts: {
      async byId(id) { return contacts.get(id) ? { ...contacts.get(id)! } : null; },
      async byPhone(phone) {
        const found = [...contacts.values()].find((c) => c.phone === phone);
        return found ? { ...found } : null;
      },
      async create({ name, phone }) {
        const contact: Contact = {
          id: nextContactId++, name, phone, status: 'novo',
          lastSeenAt: null, createdAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z',
        };
        contacts.set(contact.id, contact);
        return { ...contact };
      },
      async rename(id, name) { contacts.get(id)!.name = name; },
      async setStatus(id, status: ContactStatus) {
        const c = contacts.get(id);
        if (!c) return null;
        c.status = status;
        return { ...c };
      },
      async touch() {},
      async markSeen() {},
      async listSummaries() { return []; },
    },
    messages: {
      async add({ contactId, direction, body }: { contactId: number; direction: MessageDirection; body: string }) {
        const message: Message = { id: nextMessageId++, contactId, direction, body, createdAt: '2026-12-15T00:00:00Z' };
        messages.push(message);
        return message;
      },
      async listByContact(contactId) { return messages.filter((m) => m.contactId === contactId); },
    },
    outbox: {
      async add(event) { outbox.push(event); },
      async listUnpublished() { return []; },
      async markPublished() {},
    },
  };
  const uow: UnitOfWork = { run: (work) => work(store) };
  return { store, uow, contacts, messages, outbox };
}

function contactFixture(over: Partial<Contact> = {}): Contact {
  return {
    id: 1, name: 'Maria Silva', phone: '+5585999990000', status: 'novo',
    lastSeenAt: null, createdAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z', ...over,
  };
}

const publisherCapturing = () => {
  const published: OutboxEvent[] = [];
  return { published, publisher: { publish: (e: OutboxEvent) => published.push(e) } };
};

// ---------- receiveInboundMessage ----------

test('primeira mensagem cria o contato como "novo" e grava evento na outbox', async () => {
  const { uow, outbox } = makeFakeStore();
  const { published, publisher } = publisherCapturing();
  const useCase = makeReceiveInboundMessage({ uow, publisher });

  const { contact, message } = await useCase({ name: 'Maria Silva', phone: '+5585999990000', body: 'Olá!' });

  assert.equal(contact.status, 'novo');
  assert.equal(message.direction, 'in');
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].type, 'message.created');
  assert.equal(outbox[0].messageId, message.id);
  assert.deepEqual(published, outbox); // relay publica o que a outbox gravou
});

test('mensagem de telefone conhecido reutiliza o contato e reabre se estava fechado', async () => {
  const { uow, contacts } = makeFakeStore([contactFixture({ status: 'fechado' })]);
  const useCase = makeReceiveInboundMessage({ uow, publisher: publisherCapturing().publisher });

  const { contact } = await useCase({ name: 'Maria Silva', phone: '+5585999990000', body: 'Voltei!' });

  assert.equal(contact.id, 1);
  assert.equal(contacts.get(1)!.status, 'em_atendimento');
});

test('mensagem em contato "novo" não muda o status sozinha', async () => {
  const { uow, contacts } = makeFakeStore([contactFixture()]);
  const useCase = makeReceiveInboundMessage({ uow, publisher: publisherCapturing().publisher });
  await useCase({ name: 'Maria Silva', phone: '+5585999990000', body: 'oi de novo' });
  assert.equal(contacts.get(1)!.status, 'novo');
});

// ---------- sendAgentReply ----------

test('resposta do atendente move "novo" para "em_atendimento" e publica', async () => {
  const { uow, contacts } = makeFakeStore([contactFixture()]);
  const { published, publisher } = publisherCapturing();
  const useCase = makeSendAgentReply({ uow, publisher });

  const { message } = await useCase(1, 'Oi Maria! Como posso ajudar?');

  assert.equal(message.direction, 'out');
  assert.equal(contacts.get(1)!.status, 'em_atendimento');
  assert.equal(published.length, 1);
  assert.equal(published[0].direction, 'out');
});

test('responder contato inexistente falha com ContactNotFoundError', async () => {
  const { uow } = makeFakeStore();
  const useCase = makeSendAgentReply({ uow, publisher: publisherCapturing().publisher });
  await assert.rejects(useCase(99, 'oi'), ContactNotFoundError);
});

// ---------- changeContactStatus ----------

test('status inválido é rejeitado pelo use case', async () => {
  const { uow } = makeFakeStore([contactFixture()]);
  const useCase = makeChangeContactStatus({ uow });
  await assert.rejects(useCase(1, 'arquivado'), InvalidStatusError);
});

test('mudança de status válida persiste', async () => {
  const { uow, contacts } = makeFakeStore([contactFixture()]);
  const useCase = makeChangeContactStatus({ uow });
  const updated = await useCase(1, 'fechado');
  assert.equal(updated.status, 'fechado');
  assert.equal(contacts.get(1)!.status, 'fechado');
});

// ---------- suggestReplies ----------

const history: Message[] = [
  { id: 1, contactId: 1, direction: 'in', body: 'Olá!', createdAt: '2026-12-15T00:00:00Z' },
];

test('sugestões usam a IA quando o primário responde', async () => {
  const { uow } = makeFakeStore([contactFixture()]);
  const useCase = makeSuggestReplies({
    uow,
    primary: { suggest: async () => ['Sugestão A', 'Sugestão B', 'Sugestão C'] },
    fallback: createFallbackSuggester(),
  });
  // precisa de mensagem no histórico? não — usa o que houver
  const result = await useCase(1);
  assert.equal(result.source, 'ai');
  assert.equal(result.suggestions.length, 3);
});

test('sugestões caem no fallback quando a IA falha', async () => {
  const { uow, messages } = makeFakeStore([contactFixture()]);
  messages.push(...history);
  const useCase = makeSuggestReplies({
    uow,
    primary: { suggest: async () => { throw new Error('OpenRouter fora'); } },
    fallback: createFallbackSuggester(),
  });
  const result = await useCase(1);
  assert.equal(result.source, 'fallback');
  assert.ok(result.suggestions[0].includes('Maria'));
});

test('sem primário configurado (sem OPENROUTER_API_KEY), vai direto ao fallback', async () => {
  const { uow } = makeFakeStore([contactFixture()]);
  const useCase = makeSuggestReplies({ uow, primary: null, fallback: createFallbackSuggester() });
  const result = await useCase(1);
  assert.equal(result.source, 'fallback');
});

// ---------- adapter OpenRouter (contrato com fetch mockado) ----------

test('adapter OpenRouter monta o request correto e lê as sugestões', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: unknown, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(
      JSON.stringify({ choices: [{ message: { content: '1. Uma\n- Duas\nTrês' } }] }),
      { status: 200 }
    );
  }) as typeof fetch;
  try {
    const suggester = createOpenRouterSuggester({
      apiKey: 'sk-test', model: 'deepseek/deepseek-v4.1-flash', baseUrl: 'https://openrouter.ai/api/v1',
    });
    const suggestions = await suggester.suggest({ contactName: 'Maria', history });
    assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/chat/completions');
    const payload = JSON.parse(String(calls[0].init.body));
    assert.equal(payload.model, 'deepseek/deepseek-v4.1-flash');
    assert.equal((calls[0].init.headers as Record<string, string>).authorization, 'Bearer sk-test');
    assert.deepEqual(suggestions, ['Uma', 'Duas', 'Três']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('adapter OpenRouter lança erro em resposta não-200 (use case cai no fallback)', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('erro', { status: 500 })) as typeof fetch;
  try {
    const suggester = createOpenRouterSuggester({
      apiKey: 'sk-test', model: 'deepseek/deepseek-v4.1-flash', baseUrl: 'https://openrouter.ai/api/v1',
    });
    await assert.rejects(suggester.suggest({ contactName: 'Maria', history }), /500/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
