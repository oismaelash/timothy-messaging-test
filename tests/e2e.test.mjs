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
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = mkdtempSync(join(tmpdir(), 'timothy-e2e-'));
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
  // Teste hermetico: ignora chaves/URLs externas do shell e usa o modo local inerte.
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-H', '127.0.0.1', '-p', String(PORT)], {
    env: { ...process.env, PGLITE_DIR: DATA_DIR, OPENROUTER_API_KEY: '', WEBHOOKGURU_ENDPOINT: '', DATABASE_URL: '' },
    stdio: 'ignore',
  });
  await waitForServer();
});

async function stopServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await exited;
}

after(async () => {
  await stopServer(server);
  rmSync(DATA_DIR, { recursive: true, force: true });
});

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

test('simulador envia envelope de texto ao relay local, e o webhook recebe o mesmo evento', async () => {
  const captured = [];
  const relay = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    captured.push({ method: req.method, contentType: req.headers['content-type'],
      payload: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
    res.writeHead(204).end();
  });
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');

  const mockPort = 3102;
  const mockBase = `http://127.0.0.1:${mockPort}`;
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-H', '127.0.0.1', '-p', String(mockPort)], {
    env: { ...process.env, DATABASE_URL: '', OPENROUTER_API_KEY: '',
      WEBHOOKGURU_ENDPOINT: `http://127.0.0.1:${relay.address().port}`,
      PGLITE_DIR: mkdtempSync(join(tmpdir(), 'timothy-relay-')) },
    stdio: 'ignore',
  });
  try {
    const deadline = Date.now() + 45_000;
    let ready = false;
    while (Date.now() < deadline) {
      if (await fetch(mockBase).then((r) => r.ok).catch(() => false)) { ready = true; break; }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.ok(ready, 'app com relay local indisponível');
    const phone = '+12025550123';
    const name = 'Cliente fictício';
    const body = 'Olá, mensagem de exemplo.';
    const jsonHeaders = { 'content-type': 'application/json' };
    const earliestSecond = Math.floor(Date.now() / 1000);
    for (let i = 0; i < 2; i++) {
      const response = await fetch(`${mockBase}/api/simulator/send`, {
        method: 'POST', headers: jsonHeaders, body: JSON.stringify({ phone, name, body }),
      });
      assert.equal(response.status, 202);
      assert.deepEqual(await response.json(), { forwarded: true });
    }
    assert.equal(captured.length, 2);
    const { method, contentType, payload } = captured[0];
    assert.equal(method, 'POST');
    assert.equal(contentType, 'application/json');
    assert.equal(payload.object, 'whatsapp_business_account');
    assert.equal(payload.entry[0].id, '0');
    const { field, value } = payload.entry[0].changes[0];
    assert.equal(field, 'messages');
    assert.equal(value.messaging_product, 'whatsapp');
    assert.deepEqual(value.metadata, { display_phone_number: '12025550100', phone_number_id: '0' });
    assert.equal(value.contacts[0].profile.name, name);
    assert.equal(value.contacts[0].wa_id, phone);
    assert.match(value.contacts[0].user_id, /^US\.sim\.[a-f0-9]{16}$/);
    const message = value.messages[0];
    assert.equal(message.from, phone);
    assert.equal(message.from_user_id, value.contacts[0].user_id);
    assert.match(message.id, /^wamid\.sim\.[a-f0-9-]{36}$/);
    assert.match(message.timestamp, /^\d+$/);
    assert.ok(Number(message.timestamp) >= earliestSecond && Number(message.timestamp) <= Math.floor(Date.now() / 1000));
    assert.deepEqual([message.type, message.text.body], ['text', body]);
    const sentAgain = captured[1].payload.entry[0].changes[0].value.messages[0];
    assert.notEqual(sentAgain.id, message.id);
    assert.equal(sentAgain.from_user_id, message.from_user_id);

    // Entrega um único evento de volta, como faria o relay externo.
    const webhook = await fetch(`${mockBase}/api/webhooks/whatsapp`, {
      method: 'POST', headers: jsonHeaders, body: JSON.stringify(payload),
    });
    assert.equal(webhook.status, 201);
    const { received } = await webhook.json();
    const lookup = await (await fetch(`${mockBase}/api/contacts?phone=${encodeURIComponent(phone)}`)).json();
    assert.equal(lookup.contact.id, received[0].contactId);
    const conv = await (await fetch(`${mockBase}/api/contacts/${received[0].contactId}`)).json();
    assert.deepEqual(conv.messages.map((m) => [m.direction, m.body]), [['in', body]]);
  } finally {
    await stopServer(app);
    await new Promise((resolve) => relay.close(resolve));
  }
});
