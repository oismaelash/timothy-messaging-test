/** SSE: CRM sem filtro; simulador com ?contactId=. */
import { getApp } from '@/infrastructure/composition';
import { OUTBOX_BATCH_SIZE } from '@/infrastructure/realtime/shared-outbox-feed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const POLL_MS = 1000;
const KEEPALIVE_MS = 25000;

export async function GET(request: Request) {
  const param = new URL(request.url).searchParams.get('contactId');
  const contactId = param === null ? null : Number(param);
  if (param !== null && (!/^\d+$/.test(param) || !contactId || contactId > 2147483647)) {
    return new Response('contactId inválido', { status: 400 });
  }

  const { hub, sharedFeed } = await getApp();
  // A conexão nova parte do presente. O cliente recarrega o snapshot no
  // onopen (incluindo reconexão) para cobrir o período sem stream.
  let cursor = sharedFeed ? await sharedFeed.head(contactId) : 0;
  const encoder = new TextEncoder();
  let dispose = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let stopped = false;
      let pollTimer: ReturnType<typeof setTimeout> | undefined;
      let keepalive: ReturnType<typeof setInterval> | undefined;
      let unsubscribe: (() => void) | undefined;

      function stop(close: boolean) {
        if (stopped) return;
        stopped = true;
        clearTimeout(pollTimer);
        clearInterval(keepalive);
        unsubscribe?.();
        request.signal.removeEventListener('abort', abort);
        if (close) controller.close();
      }
      const abort = () => stop(true);
      dispose = () => stop(false);
      request.signal.addEventListener('abort', abort, { once: true });
      if (request.signal.aborted) return abort();

      function send(chunk: string) {
        if (!stopped) controller.enqueue(encoder.encode(chunk));
      }

      send(': connected\n\n');
      keepalive = setInterval(() => {
        if ((controller.desiredSize ?? 0) > 0) send(': ping\n\n');
      }, KEEPALIVE_MS);

      if (!sharedFeed) {
        unsubscribe = hub.subscribe(contactId, send);
        return;
      }
      const feed = sharedFeed;
      async function poll() {
        let delay = POLL_MS;
        try {
          if ((controller.desiredSize ?? 0) > 0) {
            const events = await feed.after(cursor, contactId);
            if (stopped) return;
            if (events.length) {
              send(events.map(({ id: _, ...event }) => `data: ${JSON.stringify(event)}\n\n`).join(''));
              cursor = events[events.length - 1].id;
              if (events.length === OUTBOX_BATCH_SIZE) delay = 0;
            }
          }
        } catch (err) {
          // O EventSource se reconecta e o cliente lê o snapshot novamente.
          console.warn('Falha na leitura da outbox SSE.', err instanceof Error ? err.name : 'UnknownError');
          stop(true);
        }
        if (!stopped) pollTimer = setTimeout(poll, delay);
      }
      pollTimer = setTimeout(poll, POLL_MS);
    },
    cancel() { dispose(); },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}
