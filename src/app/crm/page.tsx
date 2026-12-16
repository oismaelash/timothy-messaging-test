'use client';

/**
 * CRM: lista de contatos que enviaram mensagem.
 * Atualiza em tempo real via SSE (eventos da outbox), sem recarregar.
 */
import { useCallback, useEffect, useState } from 'react';
import { formatTime } from '@/lib/format';
import { STATUS_LABEL } from '@/domain/contact';

interface ContactSummary {
  id: number;
  name: string;
  phone: string;
  status: 'novo' | 'em_atendimento' | 'fechado';
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export default function CrmPage() {
  const [contacts, setContacts] = useState<ContactSummary[]>([]);

  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/contacts');
      const data = await r.json();
      setContacts(data.contacts ?? []);
    } catch { /* próximo evento tenta de novo */ }
  }, []);

  useEffect(() => {
    load();
    const source = new EventSource('/api/events');
    source.onmessage = () => load();
    return () => source.close();
  }, [load]);

  return (
    <div className="crm-layout">
      <aside className="crm-list">
        <div className="crm-list-header">
          <h1>CRM - Atendimento</h1>
          <p><a className="link-back" href="/">&#8592; Início</a></p>
        </div>
        <div className="crm-contacts">
          {contacts.length === 0 && (
            <p style={{ padding: 16, fontSize: 14, color: 'var(--gray-600)' }}>
              Nenhum contato ainda. Envie uma mensagem pelo simulador.
            </p>
          )}
          {contacts.map((c) => (
            <a key={c.id} className="crm-contact" href={`/crm/${c.id}`}>
              <div className="row">
                <span className="name">{c.name}</span>
                {c.lastMessageAt && <span className="time">{formatTime(c.lastMessageAt)}</span>}
              </div>
              <div className="row">
                <span className="preview">{c.lastMessage ?? c.phone}</span>
                {c.unreadCount > 0 && <span className="unread">{c.unreadCount}</span>}
              </div>
              <div className="row" style={{ marginTop: 4 }}>
                <span className={`badge ${c.status}`}>{STATUS_LABEL[c.status]}</span>
              </div>
            </a>
          ))}
        </div>
      </aside>
      <section className="crm-empty">Selecione um contato para abrir a conversa.</section>
    </div>
  );
}
