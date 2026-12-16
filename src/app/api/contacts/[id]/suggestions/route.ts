/** GET /api/contacts/:id/suggestions - sugestões de resposta (IA com fallback local). */
import { NextResponse } from 'next/server';
import { getApp } from '@/infrastructure/composition';
import { isContactNotFound } from '@/application/use-cases/send-agent-reply';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const contactId = Number((await ctx.params).id);
  if (!Number.isInteger(contactId)) {
    return NextResponse.json({ error: 'ID inválido' }, { status: 400 });
  }
  const app = await getApp();
  try {
    const result = await app.useCases.suggestReplies(contactId);
    return NextResponse.json(result);
  } catch (err) {
    if (isContactNotFound(err)) {
      return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 });
    }
    throw err;
  }
}
