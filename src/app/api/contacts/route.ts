/** GET /api/contacts - lista contatos (CRM) ou busca um por telefone (?phone=). */
import { NextResponse } from 'next/server';
import { getApp } from '@/infrastructure/composition';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const app = await getApp();
  const phone = new URL(request.url).searchParams.get('phone');
  if (phone) {
    const contact = await app.useCases.findContactByPhone(phone);
    return NextResponse.json({ contact });
  }
  const contacts = await app.useCases.listContacts();
  return NextResponse.json({ contacts });
}
