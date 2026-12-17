'use client';

/**
 * Simulador de WhatsApp: o "celular do cliente".
 * Envia via /api/simulator/send (WebhookGuru na frente, ou direto ao back no
 * modo local) e atualiza a conversa em tempo real por SSE, sem recarregar.
 */
import { useEffect, useRef, useState } from 'react';
import { formatTime } from '@/lib/format';
import { Avatar, ChatViewport, Icon, ThemeSwitch } from '../chat/ui';

interface Identity { name: string; phone: string }
interface Message { id: number; direction: 'in' | 'out'; body: string; createdAt: string }

const IDENTITY_KEY = 'timothy-sim:identity';

export default function SimuladorPage() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [contactId, setContactId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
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

  useEffect(() => {
    if (contactId == null) return;

    const controller = new AbortController();
    let loading = false;
    let queued = false;

    async function refresh() {
      if (controller.signal.aborted) return;
      if (loading) {
        queued = true;
        return;
      }
      loading = true;
      try {
        const r = await fetch(`/api/contacts/${contactId}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!r.ok) return;
        const data: { messages: Message[] } = await r.json();
        if (controller.signal.aborted) return;
        setMessages((current) => {
          const next = data.messages;
          // Messages are append-only. Don't jump to the bottom on an idle sync.
          return current.length === next.length &&
            current.every((message, index) => message.id === next[index].id) ? current : next;
        });
      } catch { /* Retry on the next event, reconnection or return to the tab. */ }
      finally {
        loading = false;
        if (queued) {
          queued = false;
          void refresh();
        }
      }
    }

    function refreshIfVisible() {
      if (!document.hidden && !loading) void refresh();
    }

    void refresh();
    const source = new EventSource(`/api/events?contactId=${contactId}`);
    source.onopen = refresh;
    source.onmessage = refresh;
    // The shared outbox resumes at a high-water mark on each connection.
    // Reconcile on open/reopen or when the tab becomes visible, without polling the UI.
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      document.removeEventListener('visibilitychange', refreshIfVisible);
      source.close();
      controller.abort();
    };
  }, [contactId]);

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

  function switchClient() {
    window.localStorage.removeItem(IDENTITY_KEY);
    try { window.history.replaceState({}, '', '/simulador'); } catch { /* URL pode estar bloqueada em iframe. */ }
    setIdentity(null);
    setContactId(null);
    setMessages([]);
    setDraft('');
    setError('');
    setSending(false);
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!identity || !draft.trim() || sending) return;
    setSending(true);
    setError('');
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
      } else { setError('Não foi possível enviar. Seu texto foi mantido.'); }
    } catch { setError('Não foi possível confirmar o envio. Confira a conversa antes de tentar novamente.'); } finally {
      setSending(false);
    }
  }

  return <main className="chat-product simulator-stage">
    <ChatViewport />
    <div className="simulator-caption"><a href="/" className="chat-link"><Icon name="back" /> Início</a><span>Simulador • Timothy</span>{identity ? <button type="button" className="sim-switch" onClick={switchClient}>Trocar de cliente</button> : <span />}</div>
    <section className="simulator-frame" aria-label="Simulador de mensagens">
      <header className="thread-header simulator-header">
        <a href="/" className="chat-icon-button simulator-back" aria-label="Início"><Icon name="back" /></a>
        <Avatar name="Timothy" />
        <div className="thread-who"><strong>Timothy</strong><small>{identity ? 'Conversa simulada' : 'Simulador de mensagens'}</small></div>
        {identity ? <button type="button" className="chat-icon-button simulator-switch" aria-label="Trocar de cliente" title="Trocar de cliente" onClick={switchClient}><Icon name="switch" /></button> : null}
        <ThemeSwitch />
      </header>
      {!identity ? <form className="simulator-identify" onSubmit={identify}>
        <div className="sim-hero-icon"><Icon name="chat" /></div>
        <h1>Inicie uma conversa</h1>
        <p>Você está no lado do cliente. Use um nome e um telefone fictícios para testar o atendimento.</p>
        <label htmlFor="name">Seu nome</label><input id="name" name="name" placeholder="Cliente fictício" required />
        <label htmlFor="phone">Seu telefone</label><input id="phone" name="phone" inputMode="tel" type="tel" placeholder="+1 202 555 0123" required />
        <button type="submit" className="sim-start">Iniciar conversa</button>
      </form> : <>
        <div className="thread-history chat-wall" ref={chatRef} role="log" aria-label="Histórico da conversa" tabIndex={0}>
          <p className="thread-note">Conversa de demonstração. Use apenas dados fictícios.</p>
          {messages.map((m) => <div key={m.id} className={`chat-bubble ${m.direction === 'in' ? 'out' : 'in'}`}>
            {m.body}<time dateTime={m.createdAt}>{formatTime(m.createdAt)}{m.direction === 'in' && <span title="Mensagem registrada" aria-label="Mensagem registrada"><Icon name="check" /></span>}</time>
          </div>)}
        </div>
        {error && <p className="thread-error" role="alert">{error}</p>}
        <form className="thread-composer simulator-composer" onSubmit={send}>
          <input aria-label="Mensagem" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Mensagem" />
          <button type="submit" className="chat-send" aria-label="Enviar" title="Enviar" disabled={sending || !draft.trim()}><Icon name="send" /></button>
        </form>
      </>}
    </section>
  </main>;
}
