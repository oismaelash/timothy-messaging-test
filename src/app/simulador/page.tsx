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

function readIdentity(value: unknown): Identity | null {
  if (!value || typeof value !== 'object') return null;
  const { name, phone } = value as Partial<Identity>;
  if (typeof name !== 'string' || typeof phone !== 'string') return null;
  return name.trim() && phone.trim() ? { name: name.trim(), phone: phone.trim() } : null;
}

function storeIdentity(identity: Identity | null) {
  try {
    if (identity) window.localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    else window.localStorage.removeItem(IDENTITY_KEY);
  } catch { /* The simulator still works when browser storage is unavailable. */ }
}

export default function SimuladorPage() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [ready, setReady] = useState(false);
  const formNameRef = useRef<HTMLInputElement>(null);
  const focusOnSwitch = useRef(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const fromLink = readIdentity({ name: url.searchParams.get('nome'), phone: url.searchParams.get('telefone') });
    if (url.searchParams.has('nome') || url.searchParams.has('telefone')) {
      url.searchParams.delete('nome');
      url.searchParams.delete('telefone');
      window.history.replaceState(window.history.state, '', url);
    }
    if (fromLink) {
      storeIdentity(fromLink);
      setIdentity(fromLink);
    } else {
      try {
        const saved = window.localStorage.getItem(IDENTITY_KEY);
        if (saved) setIdentity(readIdentity(JSON.parse(saved)));
      } catch { /* Ignore invalid or unavailable browser storage. */ }
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (identity || !focusOnSwitch.current) return;
    focusOnSwitch.current = false;
    formNameRef.current?.focus();
  }, [identity]);

  function identify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = readIdentity({ name: form.get('name'), phone: form.get('phone') });
    if (!next) return;
    storeIdentity(next);
    setIdentity(next);
  }

  function switchClient() {
    focusOnSwitch.current = true;
    storeIdentity(null);
    setIdentity(null);
  }

  return <main className="chat-product simulator-stage">
    <ChatViewport />
    <div className="simulator-caption"><a href="/" className="chat-link"><Icon name="back" /> Início</a><span>Simulador • Timothy</span></div>
    <section className="simulator-frame" aria-label="Simulador de mensagens">
      <header className="thread-header simulator-header">
        <a href="/" className="chat-icon-button simulator-back" aria-label="Início"><Icon name="back" /></a>
        <Avatar name="Timothy" />
        <div className="thread-who"><strong>Timothy</strong><small>{identity ? 'Conversa simulada' : 'Simulador de mensagens'}</small></div>
        <ThemeSwitch />
      </header>
      {!ready ? <p className="thread-note" role="status">Carregando simulador…</p> : identity
        ? <SimulatorConversation key={identity.phone} identity={identity} onSwitch={switchClient} />
        : <form className="simulator-identify" onSubmit={identify}>
          <div className="sim-hero-icon"><Icon name="chat" /></div>
          <h1>Inicie uma conversa</h1>
          <p>Você está no lado do cliente. Use um nome e um telefone fictícios para testar o atendimento.</p>
          <label htmlFor="name">Seu nome</label><input ref={formNameRef} id="name" name="name" placeholder="Cliente fictício" required />
          <label htmlFor="phone">Seu telefone</label><input id="phone" name="phone" inputMode="tel" type="tel" placeholder="+1 202 555 0123" required />
          <button type="submit" className="sim-start">Iniciar conversa</button>
        </form>}
    </section>
  </main>;
}

async function findContact(phone: string, signal: AbortSignal): Promise<number | null> {
  const response = await fetch(`/api/contacts?phone=${encodeURIComponent(phone)}`, { cache: 'no-store', signal });
  if (!response.ok) return null;
  const data = await response.json();
  return Number.isSafeInteger(data.contact?.id) ? data.contact.id : null;
}

// The conversation is mounted only for the current identity. Switching clears
// its history, draft and errors and unsubscribes from its event stream.
function SimulatorConversation({ identity, onSwitch }: { identity: Identity; onSwitch: () => void }) {
  const [contactId, setContactId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const chatRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void findContact(identity.phone, controller.signal).then((id) => {
      if (!controller.signal.aborted && id != null) setContactId((current) => current ?? id);
    }).catch(() => {});
    return () => controller.abort();
  }, [identity.phone]);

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

  function switchClient() {
    if (inFlight.current) return;
    if (draft && !window.confirm('Trocar de cliente e descartar a mensagem não enviada?')) return;
    onSwitch();
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim() || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError('');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    const { signal } = controller;
    try {
      const r = await fetch('/api/simulator/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: identity.name, phone: identity.phone, body: draft.trim() }),
        signal,
      });
      if (!r.ok) {
        setError('Não foi possível enviar. Seu texto foi mantido.');
        return;
      }
      const data = await r.json();
      setDraft('');
      const receivedId = data.received?.[0]?.contactId;
      if (Number.isSafeInteger(receivedId)) setContactId(receivedId);
      else if (contactId == null) {
        // WebhookGuru accepts the send before its callback creates the contact.
        for (let attempt = 0; attempt < 5; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          const id = await findContact(identity.phone, signal);
          if (id != null) {
            setContactId(id);
            break;
          }
        }
      }
    } catch { setError('Não foi possível confirmar o envio. Confira a conversa antes de tentar novamente.'); }
    finally {
      window.clearTimeout(timeout);
      inFlight.current = false;
      setSending(false);
    }
  }

  return <>
    <div className="sim-client-bar">
      <span>Cliente: <strong>{identity.name}</strong></span>
      <button type="button" className="sim-switch-client" onClick={switchClient} disabled={sending}><Icon name="switch" /> Trocar de cliente</button>
    </div>
    <div className="thread-history chat-wall" ref={chatRef} role="log" aria-label="Histórico da conversa" tabIndex={0}>
      <p className="thread-note">Conversa de demonstração. Use apenas dados fictícios.</p>
      {messages.map((m) => <div key={m.id} className={`chat-bubble ${m.direction === 'in' ? 'out' : 'in'}`}>
        {m.body}<time dateTime={m.createdAt}>{formatTime(m.createdAt)}{m.direction === 'in' && <span title="Mensagem registrada" aria-label="Mensagem registrada"><Icon name="check" /></span>}</time>
      </div>)}
    </div>
    {error && <p className="thread-error" role="alert">{error}</p>}
    <form className="thread-composer simulator-composer" onSubmit={send}>
      <input aria-label="Mensagem" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Mensagem" readOnly={sending} />
      <button type="submit" className="chat-send" aria-label="Enviar" title="Enviar" disabled={sending || !draft.trim()}><Icon name="send" /></button>
    </form>
  </>;
}
