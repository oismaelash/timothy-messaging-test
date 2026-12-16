/**
 * Verifica persistência real: escreve com o servidor no ar, derruba, sobe de
 * novo no MESMO diretório de dados e confirma que as mensagens continuam lá.
 * Rode com: npm test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3101;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = mkdtempSync(join(tmpdir(), 'timothy-persist-'));
let server;

async function start() {
  server = spawn('npx', ['next', 'dev', '-p', String(PORT)], {
    env: { ...process.env, PGLITE_DIR: DATA_DIR },
    stdio: 'ignore',
  });
  const startAt = Date.now();
  while (Date.now() - startAt < 90000) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch { /* subindo */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Servidor não respondeu a tempo');
}

async function stop() {
  server?.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 2000));
}

before(start);
after(stop);

test('dados sobrevivem a reinício do servidor no mesmo diretório', async () => {
  await fetch(`${BASE}/api/webhooks/whatsapp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      entry: [{ changes: [{ value: {
        contacts: [{ profile: { name: 'Ana Lima' } }],
        messages: [{ from: '+5585977770000', type: 'text', text: { body: 'Persistência?' } }],
      } }] }],
    }),
  });

  await stop();
  await start();

  const lookup = await (await fetch(`${BASE}/api/contacts?phone=${encodeURIComponent('+5585977770000')}`)).json();
  assert.ok(lookup.contact, 'contato sumiu após reinício');
  const conv = await (await fetch(`${BASE}/api/contacts/${lookup.contact.id}`)).json();
  assert.equal(conv.messages.length, 1);
  assert.equal(conv.messages[0].body, 'Persistência?');
});
