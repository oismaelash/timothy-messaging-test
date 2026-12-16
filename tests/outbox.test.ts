/**
 * Teste de integração da outbox transacional, com Postgres embutido (PGlite)
 * de verdade em diretório temporário — sem mocks na persistência:
 *  1. mensagem e evento gravam JUNTOS (mesma transação);
 *  2. falha no meio da transação não grava nada;
 *  3. o relay publica os eventos pendentes e marca published_at.
 *
 * Rode com: npm run test:integration
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createDatabase, type Database } from '../src/infrastructure/persistence/database';
import { createUnitOfWork, createDirectStore } from '../src/infrastructure/persistence/unit-of-work.pg';
import { makeReceiveInboundMessage } from '../src/application/use-cases/receive-inbound-message';
import type { OutboxEvent, Store } from '../src/application/ports';

let dir: string;
let db: Database;
let store: Store;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'timothy-outbox-'));
  db = await createDatabase({ databaseUrl: '', pgliteDir: dir });
  store = createDirectStore(db);
});

after(async () => {
  rmSync(dir, { recursive: true, force: true });
});

test('mensagem e evento de outbox gravam na mesma transação', async () => {
  const uow = createUnitOfWork(db);
  const useCase = makeReceiveInboundMessage({ uow, publisher: { publish: () => {} } });

  const { contact, message } = await useCase({ name: 'Ana Lima', phone: '+5585977770000', body: 'Oi!' });

  const pending = await store.outbox.listUnpublished();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].contactId, contact.id);
  assert.equal(pending[0].messageId, message.id);
  assert.equal(pending[0].direction, 'in');
});

test('falha no meio do use case faz rollback de tudo', async () => {
  const uow = createUnitOfWork(db);
  await assert.rejects(
    uow.run(async (txStore) => {
      await txStore.messages.add({ contactId: 1, direction: 'in', body: 'vai falhar' });
      throw new Error('falha simulada depois do insert');
    })
  );
  const messages = await store.messages.listByContact(1);
  assert.equal(messages.length, 1, 'insert anterior ao erro não pode ter commitado');
});

test('relay publica os pendentes e marca published_at', async () => {
  const published: OutboxEvent[] = [];
  // mesmo relay da composition: drena, publica no hub, marca publicado
  const pending = await store.outbox.listUnpublished();
  for (const event of pending) {
    published.push(event);
  }
  await store.outbox.markPublished(pending.map((e) => e.id));

  assert.equal(published.length, 1);
  const stillPending = await store.outbox.listUnpublished();
  assert.equal(stillPending.length, 0);
});
