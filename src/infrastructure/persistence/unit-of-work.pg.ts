/** Adapter: UnitOfWork que amarra os três repositórios à mesma transação. */
import type { Store, UnitOfWork } from '@/application/ports';
import { createContactRepository } from './contact-repository.pg';
import { createMessageRepository } from './message-repository.pg';
import { createOutboxRepository } from './outbox-repository.pg';
import type { Database, Executor } from './database';

function storeOn(db: Executor, serializeOutbox = false): Store {
  return {
    contacts: createContactRepository(db),
    messages: createMessageRepository(db),
    outbox: createOutboxRepository(db, serializeOutbox),
  };
}

export function createUnitOfWork(db: Database, serializeOutbox = false): UnitOfWork {
  return {
    run(work) {
      return db.transaction((tx) => work(storeOn(tx, serializeOutbox)));
    },
  };
}

/** Leituras/escritas sem necessidade de transação (relay, listagens). */
export function createDirectStore(db: Database): Store {
  return storeOn(db);
}
