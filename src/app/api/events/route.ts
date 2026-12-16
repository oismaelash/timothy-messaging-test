/**
 * Tempo real por Server-Sent Events. O CRM assina sem filtro; o simulador
 * assina com ?contactId=. Os eventos vêm da outbox (gravada junto com cada
 * mensagem), publicada pelo relay após o commit.
 */
import { getApp } from '@/infrastructure/composition';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const contactIdParam = new URL(request.url).searchParams.get('contactId');
  const contactId = contactIdParam ? Number(contactIdParam) : null;
  const app = await getApp();

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const unsubscribe = app.hub.subscribe(contactId, (chunk) => {
        controller.enqueue(encoder.encode(chunk));
      });
      // Comentário inicial abre o stream; keepalive a cada 25s.
      controller.enqueue(encoder.encode(': connected\n\n'));
      const keepalive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch { /* stream fechado */ }
      }, 25000);
      request.signal.addEventListener('abort', () => {
        clearInterval(keepalive);
        unsubscribe();
        try { controller.close(); } catch { /* já fechado */ }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}
