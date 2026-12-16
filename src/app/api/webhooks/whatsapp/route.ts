/**
 * Webhook "como se fosse a integração com o WhatsApp".
 * Fala o protocolo do webhook da WhatsApp Cloud API (Meta):
 *  - GET: verificação (hub.mode/hub.verify_token/hub.challenge).
 *  - POST: eventos de mensagem, processados pelo parser compartilhado.
 */
import { NextResponse } from 'next/server';
import { getApp } from '@/infrastructure/composition';
import { config } from '@/infrastructure/config';
import { processWebhookPayload, type WaWebhookPayload } from '@/infrastructure/web/webhook-parser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const ok =
    params.get('hub.mode') === 'subscribe' &&
    params.get('hub.verify_token') === config.whatsappVerifyToken;
  if (!ok) {
    return new NextResponse('Forbidden', { status: 403 });
  }
  return new NextResponse(params.get('hub.challenge') ?? '', { status: 200 });
}

export async function POST(request: Request) {
  let payload: WaWebhookPayload;
  try {
    payload = (await request.json()) as WaWebhookPayload;
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }
  const app = await getApp();
  const received = await processWebhookPayload(app, payload);
  if (received.length === 0) {
    return NextResponse.json({ error: 'Nenhuma mensagem de texto válida no payload' }, { status: 422 });
  }
  return NextResponse.json({ received }, { status: 201 });
}
