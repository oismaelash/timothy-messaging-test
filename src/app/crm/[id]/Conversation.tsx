'use client';

/**
 * Conversa do CRM: histórico com o contato, resposta do atendente,
 * mudança de status e sugestões de resposta com IA.
 * Atualiza em tempo real via SSE e marca a conversa como lida.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime } from '@/lib/format';
import { CONTACT_STATUSES, STATUS_LABEL, type ContactStatus } from '@/domain/contact';

interface Contact { id: number; name: string; phone: string; status: ContactStatus }
interface Message { id: number; direction: 'in' | 'out'; body: string; createdAt: string }

export default function Conversation({ contactId }: { contactId: number }) {
  const [contact, setContact] = useState<Contact | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [suggestions, setSuggestions] = useState<{ source: string; suggestions: string[] } | null>(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  // as=agent: a leitura pelo atendente marca a conversa como vista.
  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`/api/contacts/${contactId}?as=agent`);
      if (!r.ok) return;
      const data = await r.json();
      setContact(data.contact);
      setMessages(data.messages ?? []);
    } catch { /* próximo evento tenta de novo */ }
  }, [contactId]);

  useEffect(() => {
    refresh();
    const source = new EventSource(`/api/events?contactId=${contactId}`);
    source.onmessage = () => refresh();
    return () => source.close();
  }, [refresh, contactId]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [messages]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      const r = await fetch(`/api/contacts/${contactId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: draft.trim() }),
      });
      if (r.ok) {
        setDraft('');
        setSuggestions(null);
        await refresh();
      }
    } finally {
      setSending(false);
    }
  }

  async function changeStatus(status: string) {
    await fetch(`/api/contacts/${contactId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    await refresh();
  }

  async function loadSuggestions() {
    setLoadingSuggestions(true);
    try {
      const r = await fetch(`/api/contacts/${contactId}/suggestions`);
      if (r.ok) setSuggestions(await r.json());
    } finally {
      setLoadingSuggestions(false);
    }
  }

  if (!contact) {
    return <div className="crm-layout"><section className="crm-empty">Carregando conversa...</section></div>;
  }

  return (
    <div className="crm-layout">
      <section className="crm-conv">
        <header className="crm-conv-header">
          <div className="who">
            <a className="link-back" href="/crm">&#8592; Contatos</a>
            <strong>{contact.name}</strong>
            <span>{contact.phone}</span>
          </div>
          <label style={{ fontSize: 13, color: 'var(--gray-600)' }}>
            Status:{' '}
            <select value={contact.status} onChange={(e) => changeStatus(e.target.value)}>
              {CONTACT_STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </label>
        </header>

        <div className="chat-area" ref={chatRef}>
          {messages.map((m) => (
            <div key={m.id} className={`bubble ${m.direction}`}>
              {m.body}
              <time>{formatTime(m.createdAt)}{m.direction === 'out' ? ' · você' : ''}</time>
            </div>
          ))}
        </div>

        {suggestions && (
          <div className="crm-suggestions">
            <span className="src">
              Sugestões {suggestions.source === 'ai' ? 'geradas por IA' : 'padrão (configure OPENROUTER_API_KEY para usar IA)'}
            </span>
            {suggestions.suggestions.map((s, i) => (
              <button key={i} className="suggestion" type="button" onClick={() => setDraft(s)}>
                {s}
              </button>
            ))}
          </div>
        )}

        <form className="chat-input" onSubmit={send}>
          <button type="button" onClick={loadSuggestions} disabled={loadingSuggestions}>
            {loadingSuggestions ? 'Gerando...' : 'Sugerir com IA'}
          </button>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Responder como atendente..." />
          <button type="submit" disabled={sending || !draft.trim()}>Enviar</button>
        </form>
      </section>
    </div>
  );
}
