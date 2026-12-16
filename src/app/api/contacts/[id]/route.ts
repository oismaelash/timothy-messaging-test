/**
 * GET   /api/contacts/:id?as=agent - contato + histórico (marca como visto quando as=agent).
 * PATCH /api/contacts/:id          - muda o status (novo | em_atendimento | fechado).
 */
import { NextResponse } from 'next/server';
import { getApp } from '@/infrastructure/composition';
import { isContactNotFound } from '@/application/use-cases/send-agent-reply';
import { isInvalidStatus } from '@/application/use-cases/change-contact-status';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

function parseId(raw: string): number | null {
  const id = Number(raw);
  return Number.isInteger(id) ? id : null;
}

export async function GET(request: Request, ctx: Ctx) {
  const contactId = parseId((await ctx.params).id);
  if (contactId == null) {
    return NextResponse.json({ error: 'ID inválido' }, { status: 400 });
  }
  const app = await getApp();
  try {
    // O simulador também lê esta rota; só a visão do atendente marca como lida.
    const asAgent = new URL(request.url).searchParams.get('as') === 'agent';
    const result = await app.useCases.getConversation(contactId, { asAgent });
    return NextResponse.json(result);
  } catch (err) {
    if (isContactNotFound(err)) {
      return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 });
    }
    throw err;
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  const contactId = parseId((await ctx.params).id);
  if (contactId == null) {
    return NextResponse.json({ error: 'ID inválido' }, { status: 400 });
  }
  const body = (await request.json().catch(() => ({}))) as { status?: string };
  const app = await getApp();
  try {
    const contact = await app.useCases.changeContactStatus(contactId, String(body.status ?? ''));
    return NextResponse.json({ contact });
  } catch (err) {
    if (isInvalidStatus(err)) {
      return NextResponse.json({ error: 'Status deve ser um de: novo, em_atendimento, fechado' }, { status: 422 });
    }
    if (isContactNotFound(err)) {
      return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 });
    }
    throw err;
  }
}
