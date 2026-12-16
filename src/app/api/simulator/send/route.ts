/**
 * Envio do simulador. Com WEBHOOKGURU_ENDPOINT configurado, o payload no
 * formato Meta é postado no WebhookGuru, que entrega de volta no webhook
 * público do back-end (caminho de produção/demo). Sem a variável, o payload
 * é processado localmente pelo MESMO parser do webhook (modo local, sem
 * chamada externa).
 */
import { createHash, randomUUID } from 'node:crypto';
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

  // IDs da demo: todos fictícios. Mantenha o telefone informado como chave
  // do contato para que o simulador encontre conversas já existentes.
  const digest = createHash('sha256').update(phone).digest();
  const demoUserId = `US.sim.${digest.subarray(0, 8).toString('hex')}`;
  const payload = {
    object: 'whatsapp_business_account',
    entry: [{
      id: '0',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '12025550100', phone_number_id: '0' },
          contacts: [{ profile: { name }, wa_id: phone, user_id: demoUserId }],
          messages: [{
            from: phone,
            from_user_id: demoUserId,
            id: `wamid.sim.${randomUUID()}`,
            timestamp: String(Math.floor(Date.now() / 1000)),
            type: 'text',
            text: { body: text },
          }],
        },
      }],
    }],
  } satisfies WaWebhookPayload;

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
