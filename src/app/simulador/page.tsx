'use client';

/**
 * Simulador de WhatsApp: o "celular do cliente".
 * Envia via /api/simulator/send (WebhookGuru na frente, ou direto ao back no
 * modo local) e atualiza a conversa em tempo real por SSE, sem recarregar.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime } from '@/lib/format';

interface Identity { name: string; phone: string }
interface Message { id: number; direction: 'in' | 'out'; body: string; createdAt: string }

const IDENTITY_KEY = 'timothy-sim:identity';

export default function SimuladorPage() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [contactId, setContactId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  // Recupera a sessão do "aparelho" e reencontra a conversa pelo telefone.
  // Aceita ?nome=&telefone= na URL para abrir uma conversa direto (link de demo).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nome = params.get('nome')?.trim();
    const telefone = params.get('telefone')?.trim();
    if (nome && telefone) {
      window.localStorage.setItem(IDENTITY_KEY, JSON.stringify({ name: nome, phone: telefone }));
    }
    const saved = window.localStorage.getItem(IDENTITY_KEY);
    if (!saved) return;
    const id = JSON.parse(saved) as Identity;
    setIdentity(id);
    fetch(`/api/contacts?phone=${encodeURIComponent(id.phone)}`)
      .then((r) => r.json())
      .then((data) => { if (data.contact) setContactId(data.contact.id); })
      .catch(() => {});
  }, []);

  const refresh = useCallback(async () => {
    if (contactId == null) return;
    try {
      const r = await fetch(`/api/contacts/${contactId}`);
      const data = await r.json();
      setMessages(data.messages ?? []);
    } catch { /* EventSource tenta de novo sozinho */ }
  }, [contactId]);

  // Carga inicial + atualização em tempo real via SSE.
  useEffect(() => {
    if (contactId == null) return;
    refresh();
    const source = new EventSource(`/api/events?contactId=${contactId}`);
    source.onmessage = () => refresh();
    return () => source.close();
  }, [contactId, refresh]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [messages]);

  function identify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const phone = String(form.get('phone') ?? '').trim();
    if (!name || !phone) return;
    window.localStorage.setItem(IDENTITY_KEY, JSON.stringify({ name, phone }));
    setIdentity({ name, phone });
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!identity || !draft.trim() || sending) return;
    setSending(true);
    try {
      const r = await fetch('/api/simulator/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: identity.name, phone: identity.phone, body: draft.trim() }),
      });
      const data = await r.json();
      if (r.ok) {
        setDraft('');
        if (data.received?.[0]?.contactId) {
          setContactId(data.received[0].contactId);
        } else {
          // Modo WebhookGuru: a mensagem volta pelo webhook; reencontra pelo telefone.
          for (let attempt = 0; attempt < 5 && contactId == null; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            const lookup = await fetch(`/api/contacts?phone=${encodeURIComponent(identity.phone)}`);
            const found = await lookup.json();
            if (found.contact) {
              setContactId(found.contact.id);
              break;
            }
          }
        }
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="phone-shell">
      <div className="phone-header">
        <strong>{identity ? 'Timothy' : 'WhatsApp (simulado)'}</strong>
        <span>{identity ? 'online' : 'Identifique-se para conversar'}</span>
      </div>

      {!identity ? (
        <form className="identify-form" onSubmit={identify}>
          <label htmlFor="name">Seu nome</label>
          <input id="name" name="name" placeholder="Maria Silva" required />
          <label htmlFor="phone">Seu telefone</label>
          <input id="phone" name="phone" placeholder="+55 85 99999-0000" required />
          <button type="submit" className="wa">Iniciar conversa</button>
        </form>
      ) : (
        <>
          <div className="chat-area" ref={chatRef}>
            {messages.map((m) => (
              <div key={m.id} className={`bubble ${m.direction === 'out' ? 'in' : 'out'}`}>
                {m.body}
                <time>{formatTime(m.createdAt)}</time>
              </div>
            ))}
          </div>
          <form className="chat-input" onSubmit={send}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Mensagem"
              autoFocus
            />
            <button type="submit" className="wa" disabled={sending || !draft.trim()}>Enviar</button>
          </form>
        </>
      )}
    </div>
  );
}
