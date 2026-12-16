/**
 * Envio do simulador. Com WEBHOOKGURU_ENDPOINT configurado, o payload no
 * formato Meta é postado no WebhookGuru, que entrega de volta no webhook
 * público do back-end (caminho de produção/demo). Sem a variável, o payload
 * é processado localmente pelo MESMO parser do webhook (modo local, sem
 * chamada externa).
 */
import { NextResponse } from 'next/server';
import { getApp } from '@/infrastructure/composition';
import { config } from '@/infrastructure/config';
import { processWebhookPayload, type WaWebhookPayload } from '@/infrastructure/web/webhook-parser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    name?: string;
    phone?: string;
    body?: string;
  };
  const name = body.name?.trim();
  const phone = body.phone?.trim();
  const text = body.body?.trim();
  if (!name || !phone || !text) {
    return NextResponse.json({ error: 'Informe nome, telefone e mensagem' }, { status: 422 });
  }

  const payload: WaWebhookPayload = {
    entry: [{
      changes: [{
        value: {
          contacts: [{ profile: { name } }],
          messages: [{ from: phone, type: 'text', text: { body: text } }],
        },
      }],
    }],
  };

  if (config.webhookGuruEndpoint) {
    const upstream = await fetch(config.webhookGuruEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!upstream.ok) {
      return NextResponse.json(
        { error: `WebhookGuru respondeu ${upstream.status}` },
        { status: 502 }
      );
    }
    return NextResponse.json({ forwarded: true }, { status: 202 });
  }

  const app = await getApp();
  const received = await processWebhookPayload(app, payload);
  return NextResponse.json({ received, forwarded: false }, { status: 201 });
}
