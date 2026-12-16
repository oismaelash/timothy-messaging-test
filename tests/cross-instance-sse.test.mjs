/**
 * Build first, then run:
 * TIMOTHY_TEST_PG_BIN=/path/to/postgresql/bin node --test tests/cross-instance-sse.test.mjs
 * Optionally set TIMOTHY_TEST_PG_SHARE to PostgreSQL's share dir for a relocated install.
 * The test boots a disposable PostgreSQL cluster (private Unix socket, no TCP)
 * and two loopback Next processes. It never uses the caller's DATABASE_URL.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const pgBin = process.env.TIMOTHY_TEST_PG_BIN;
const pgShare = process.env.TIMOTHY_TEST_PG_SHARE;
const post = async (base, path, body) => {
  const response = await fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 201, await response.clone().text());
  return response.json();
};

async function openStream(base, path) {
  const controller = new AbortController();
  const close = () => controller.abort();
  try {
    const response = await fetch(base + path, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    const frame = async () => {
      while (!pending.includes('\n\n')) {
        const { done, value } = await reader.read();
        assert.equal(done, false, 'stream closed before the expected SSE frame');
        pending += decoder.decode(value, { stream: true });
      }
      const end = pending.indexOf('\n\n');
      const next = pending.slice(0, end);
      pending = pending.slice(end + 2);
      return next;
    };
    assert.equal(await frame(), ': connected');
    return {
      close,
      async event() {
        for (;;) {
          const next = await frame();
          if (next.startsWith('data: ')) return JSON.parse(next.slice(6));
        }
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

function startApp(t, databaseUrl, pgliteDir) {
  return new Promise((resolveApp, reject) => {
    const app = spawn(process.execPath, [
      'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '0',
    ], {
      env: {
        PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1', DATABASE_URL: databaseUrl,
        PGLITE_DIR: pgliteDir, WEBHOOKGURU_ENDPOINT: '', OPENROUTER_API_KEY: '',
      },
    });
    const exit = once(app, 'exit');
    t.after(async () => {
      app.kill('SIGTERM');
      const exited = await Promise.race([exit.then(() => true), sleep(3000, false, { ref: false })]);
      if (!exited) { app.kill('SIGKILL'); await exit; }
    });
    let logs = '';
    const timer = setTimeout(() => reject(new Error(`Next startup timed out:\n${logs}`)), 15000);
    const finish = () => clearTimeout(timer);
    const read = (chunk) => {
      logs += String(chunk);
      const address = logs.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (address && logs.includes('Ready in')) { finish(); resolveApp(address[0]); }
    };
    app.stdout.on('data', read);
    app.stderr.on('data', read);
    app.on('error', (error) => { finish(); reject(error); });
    app.on('exit', (code) => { finish(); reject(new Error(`Next exited (${code}):\n${logs}`)); });
  });
}

test('shared Postgres: reply crosses processes, contact filter holds, reconnect reads snapshot', {
  skip: !pgBin && 'Set TIMOTHY_TEST_PG_BIN to run against a disposable cluster',
  timeout: 60000,
}, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'timothy-sse-'));
  const data = join(dir, 'data');
  const pg = (name, args) => execFileSync(join(resolve(pgBin), name), args, { timeout: 20000 });
  let clusterStarted = false;
  let stream;
  t.after(() => {
    stream?.close();
    if (clusterStarted) pg('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  });
  pg('initdb', ['-D', data, '-U', 'timothy_test', '--auth=trust', '--locale=C', '--encoding=UTF8',
    ...(pgShare ? ['-L', resolve(pgShare)] : []),
  ]);
  pg('pg_ctl', ['-D', data, '-l', join(dir, 'pg.log'), '-o',
    `-c listen_addresses= -c unix_socket_directories=${dir}`, '-w', 'start']);
  clusterStarted = true;
  const database = new URL('postgresql://timothy_test@localhost/postgres');
  database.searchParams.set('host', dir);
  const [writer, reader] = await Promise.all([
    startApp(t, String(database), join(dir, 'pglite-a')),
    startApp(t, String(database), join(dir, 'pglite-b')),
  ]);
  assert.notEqual(writer, reader);
  const init = (name, phone) => post(writer, '/api/simulator/send', { name, phone, body: 'Synthetic hello' });
  const [a, b] = await Promise.all([
    init('Contact A', '15550100001'), init('Contact B', '15550100002'),
    // Exercise concurrent first access to the disposable database.
    fetch(`${reader}/api/contacts`, { signal: AbortSignal.timeout(10000) }).then((r) => assert.equal(r.status, 200)),
  ]);
  const contactId = a.received[0].contactId;
  const otherId = b.received[0].contactId;
  const route = `/api/events?contactId=${contactId}`;
  const reply = (id, body) => post(writer, `/api/contacts/${id}/messages`, { body });
  const payload = (messageId) => ({ type: 'message.created', contactId, messageId, direction: 'out' });

  stream = await openStream(reader, route);
  await reply(otherId, 'Only for contact B');
  const first = await reply(contactId, 'First cross-instance reply');
  assert.deepEqual(await stream.event(), payload(first.message.id));
  const second = await reply(contactId, 'Second cross-instance reply');
  assert.deepEqual(await stream.event(), payload(second.message.id));
  stream.close();

  const missed = await reply(contactId, 'Reply while the stream is closed');
  stream = await openStream(reader, route);
  // Mirrors the client's authoritative refresh on EventSource.onopen.
  const snapshot = await fetch(`${reader}/api/contacts/${contactId}`, { signal: AbortSignal.timeout(10000) });
  assert.equal(snapshot.status, 200);
  assert.equal((await snapshot.json()).messages.at(-1).id, missed.message.id);
  const live = await reply(contactId, 'Reply after reconnect');
  assert.deepEqual(await stream.event(), payload(live.message.id));
  stream.close();
});
