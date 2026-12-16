/** POST /api/contacts/:id/messages - resposta do atendente pelo CRM. */
import { NextResponse } from 'next/server';
import { getApp } from '@/infrastructure/composition';
import { isContactNotFound } from '@/application/use-cases/send-agent-reply';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const contactId = Number((await ctx.params).id);
  if (!Number.isInteger(contactId)) {
    return NextResponse.json({ error: 'ID inválido' }, { status: 400 });
  }
  const body = (await request.json().catch(() => ({}))) as { body?: string };
  const text = body.body?.trim();
  if (!text) {
    return NextResponse.json({ error: 'Mensagem vazia' }, { status: 422 });
  }
  const app = await getApp();
  try {
    const result = await app.useCases.sendAgentReply(contactId, text);
    return NextResponse.json({ message: result.message }, { status: 201 });
  } catch (err) {
    if (isContactNotFound(err)) {
      return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 });
    }
    throw err;
  }
}
