/**
 * Teste de ponta a ponta: sobe o app (next dev) com um Postgres embutido
 * (PGlite) em diretório temporário e exercita o fluxo completo do teste:
 * cliente manda mensagem -> aparece no CRM -> atendente responde ->
 * resposta visível para o cliente -> status, sugestões e tempo real (SSE).
 *
 * Rode com: npm run test:integration
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
let server;

async function waitForServer(timeoutMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if ((await fetch(BASE)).ok) return;
    } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('Servidor não respondeu a tempo');
}

before(async () => {
  server = spawn('npx', ['next', 'dev', '-p', String(PORT)], {
    env: { ...process.env, PGLITE_DIR: mkdtempSync(join(tmpdir(), 'timothy-e2e-')) },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(() => { server?.kill('SIGTERM'); });

function webhookPayload(name, phone, text) {
  return {
    entry: [{
      changes: [{
        value: {
          contacts: [{ profile: { name } }],
          messages: [{ from: phone, type: 'text', text: { body: text } }],
        },
      }],
    }],
  };
}

test('fluxo completo: cliente -> CRM -> resposta -> cliente', async () => {
  // 1. Cliente envia mensagem pelo caminho do simulador (modo local direto).
  const send = await fetch(`${BASE}/api/simulator/send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Maria Silva', phone: '+5585999990000', body: 'Olá! Quero saber dos planos.' }),
  });
  assert.equal(send.status, 201);
  const { received, forwarded } = await send.json();
  assert.equal(forwarded, false); // sem WEBHOOKGURU_ENDPOINT, envio direto local
  const contactId = received[0].contactId;

  // 2. Contato aparece na lista do CRM como "novo" com 1 não lida.
  const list = await (await fetch(`${BASE}/api/contacts`)).json();
  const summary = list.contacts.find((c) => c.id === contactId);
  assert.equal(summary.status, 'novo');
  assert.equal(summary.unreadCount, 1);
  assert.equal(summary.lastMessage, 'Olá! Quero saber dos planos.');

  // 3. Atendente abre a conversa: histórico aparece e zera não lidas.
  const conv = await (await fetch(`${BASE}/api/contacts/${contactId}?as=agent`)).json();
  assert.equal(conv.messages.length, 1);
  const listAfter = await (await fetch(`${BASE}/api/contacts`)).json();
  assert.equal(listAfter.contacts.find((c) => c.id === contactId).unreadCount, 0);

  // 4. Atendente responde; status vira "em_atendimento".
  const reply = await fetch(`${BASE}/api/contacts/${contactId}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'Oi Maria! Claro, vou te apresentar os planos.' }),
  });
  assert.equal(reply.status, 201);
  const after2 = await (await fetch(`${BASE}/api/contacts/${contactId}`)).json();
  assert.equal(after2.contact.status, 'em_atendimento');
  assert.deepEqual(after2.messages.map((m) => m.direction), ['in', 'out']);

  // 5. Cliente (simulador) encontra a resposta consultando pelo telefone.
  const lookup = await (await fetch(`${BASE}/api/contacts?phone=${encodeURIComponent('+5585999990000')}`)).json();
  assert.equal(lookup.contact.id, contactId);

  // 6. Mudança de status para fechado; nova mensagem reabre a conversa.
  const patch = await fetch(`${BASE}/api/contacts/${contactId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'fechado' }),
  });
  assert.equal((await patch.json()).contact.status, 'fechado');
  await fetch(`${BASE}/api/webhooks/whatsapp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(webhookPayload('Maria Silva', '+5585999990000', 'Voltei com outra dúvida')),
  });
  const after3 = await (await fetch(`${BASE}/api/contacts/${contactId}`)).json();
  assert.equal(after3.contact.status, 'em_atendimento');

  // 7. Sugestões de resposta (fallback local sem OPENROUTER_API_KEY).
  const sug = await (await fetch(`${BASE}/api/contacts/${contactId}/suggestions`)).json();
  assert.equal(sug.source, 'fallback');
  assert.equal(sug.suggestions.length, 3);
  assert.ok(sug.suggestions[0].includes('Maria'));

  // 8. Validações: payload vazio, mensagem vazia, status inválido.
  assert.equal((await fetch(`${BASE}/api/webhooks/whatsapp`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entry: [] }),
  })).status, 422);
  assert.equal((await fetch(`${BASE}/api/contacts/${contactId}/messages`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body: '  ' }),
  })).status, 422);
  assert.equal((await fetch(`${BASE}/api/contacts/${contactId}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'arquivado' }),
  })).status, 422);
});

test('contrato do webhook da Meta: verificação GET e payload completo (mock local)', async () => {
  const challenge = 'abc123';
  const okVerify = await fetch(
    `${BASE}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=timothy-verify-token&hub.challenge=${challenge}`
  );
  assert.equal(okVerify.status, 200);
  assert.equal(await okVerify.text(), challenge);
  const badVerify = await fetch(
    `${BASE}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=${challenge}`
  );
  assert.equal(badVerify.status, 403);

  // Payload completo no formato real (metadata + contacts + messages).
  const fullPayload = {
    object: 'whatsapp_business_account',
    entry: [{
      id: '1234567890',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '1555000111', phone_number_id: '999888777' },
          contacts: [{ profile: { name: 'João Souza' }, wa_id: '5585988881111' }],
          messages: [{
            from: '5585988881111', id: 'wamid.MOCK', timestamp: '1734300000',
            type: 'text', text: { body: 'Bom dia, preciso de ajuda com a instalação.' },
          }],
        },
      }],
    }],
  };
  const r = await fetch(`${BASE}/api/webhooks/whatsapp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(fullPayload),
  });
  assert.equal(r.status, 201);

  // Evento só de status (confirmação de entrega) não vira mensagem.
  const statusOnly = {
    entry: [{
      changes: [{
        value: {
          metadata: { phone_number_id: '999888777' },
          statuses: [{ id: 'wamid.MOCK', status: 'delivered', timestamp: '1734300001' }],
        },
      }],
    }],
  };
  const r2 = await fetch(`${BASE}/api/webhooks/whatsapp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(statusOnly),
  });
  assert.equal(r2.status, 422);
});

test('tempo real: evento SSE chega ao assinante após nova mensagem', async () => {
  // cria a conversa
  const send = await fetch(`${BASE}/api/simulator/send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Carlos Reis', phone: '+5585966660000', body: 'Tem alguém aí?' }),
  });
  const { received } = await send.json();
  const contactId = received[0].contactId;

  // assina o canal SSE da conversa e espera o próximo evento
  const controller = new AbortController();
  const sse = await fetch(`${BASE}/api/events?contactId=${contactId}`, {
    headers: { accept: 'text/event-stream' },
    signal: controller.signal,
  });
  assert.equal(sse.status, 200);
  const reader = sse.body.getReader();

  const eventPromise = (async () => {
    const decoder = new TextDecoder();
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      const text = decoder.decode(value);
      const line = text.split('\n').find((l) => l.startsWith('data: '));
      if (line) return JSON.parse(line.slice(6));
    }
    return null;
  })();

  // nova mensagem dispara o relay da outbox -> hub SSE
  await fetch(`${BASE}/api/contacts/${contactId}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'Oi Carlos! Estamos aqui sim.' }),
  });

  const event = await eventPromise;
  controller.abort();
  assert.ok(event, 'nenhum evento SSE recebido em 15s');
  assert.equal(event.type, 'message.created');
  assert.equal(event.contactId, contactId);
  assert.equal(event.direction, 'out');
});
