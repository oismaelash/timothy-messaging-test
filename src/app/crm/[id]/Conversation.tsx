'use client';

/**
 * Conversa do CRM: histórico com o contato, resposta do atendente,
 * mudança de status e sugestões de resposta com IA.
 * Atualiza em tempo real via SSE e marca a conversa como lida.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime } from '@/lib/format';
import { CONTACT_STATUSES, STATUS_LABEL, type ContactStatus } from '@/domain/contact';
import { Avatar, Icon } from '../../chat/ui';

interface Contact { id: number; name: string; phone: string; status: ContactStatus }
interface Message { id: number; direction: 'in' | 'out'; body: string; createdAt: string }

export default function Conversation({ contactId }: { contactId: number }) {
  const [contact, setContact] = useState<Contact | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [suggestions, setSuggestions] = useState<{ source: string; suggestions: string[] } | null>(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const refreshVersion = useRef(0);
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const detailsDismiss = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (detailsOpen) detailsDismiss.current?.focus();
  }, [detailsOpen]);

  function closeDetails() {
    setDetailsOpen(false);
    requestAnimationFrame(() => detailsTrigger.current?.focus());
  }

  // as=agent: a leitura pelo atendente marca a conversa como vista.
  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    try {
      const r = await fetch(`/api/contacts/${contactId}?as=agent`, { cache: 'no-store' });
      if (version !== refreshVersion.current) return;
      if (!r.ok) { if (r.status === 404 || r.status === 400) setNotFound(true); return; }
      const data: { contact: Contact; messages: Message[] } = await r.json();
      if (version !== refreshVersion.current) return;
      setNotFound(false);
      setContact(data.contact);
      setMessages((current) => current.length === data.messages.length &&
        current.every((message, index) => message.id === data.messages[index].id) ? current : data.messages);
      window.dispatchEvent(new Event('timothy:contacts-changed'));
    } catch { /* próximo evento tenta de novo */ }
  }, [contactId]);

  useEffect(() => {
    refresh();
    const source = new EventSource(`/api/events?contactId=${contactId}`);
    source.onopen = () => refresh();
    source.onmessage = () => refresh();
    return () => { refreshVersion.current++; source.close(); };
  }, [refresh, contactId]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [messages]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      const r = await fetch(`/api/contacts/${contactId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body: draft.trim() }),
      });
      if (r.ok) {
        setDraft('');
        setSuggestions(null);
        setSuggestionsOpen(false);
        await refresh();
      } else { setError('Não foi possível enviar. Seu texto foi mantido.'); }
    } catch { setError('Não foi possível enviar. Seu texto foi mantido.'); } finally {
      setSending(false);
    }
  }

  async function changeStatus(status: string) {
    setError('');
    try {
      const r = await fetch(`/api/contacts/${contactId}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status }),
      });
      if (!r.ok) throw new Error('status');
      await refresh();
    } catch { setError('Não foi possível alterar o status.'); }
  }

  async function toggleSuggestions() {
    if (suggestionsOpen) { setSuggestionsOpen(false); return; }
    setError('');
    setSuggestionsOpen(true);
    setLoadingSuggestions(true);
    try {
      const r = await fetch(`/api/contacts/${contactId}/suggestions`);
      if (!r.ok) throw new Error('suggestions');
      setSuggestions(await r.json());
    } catch { setSuggestions(null); setError('Não foi possível carregar sugestões.'); }
    finally { setLoadingSuggestions(false); }
  }

  if (!contact) return <section className="inbox-empty thread-loading"><a href="/crm" className="chat-link">Voltar às conversas</a><p>{notFound ? 'Conversa não encontrada.' : 'Carregando conversa…'}</p></section>;

  const lastMessage = messages.at(-1);
  const date = lastMessage ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(lastMessage.createdAt)) : null;

  return <div className={`thread-layout${detailsOpen ? ' details-open' : ''}`} onKeyDown={(event) => { if (event.key === 'Escape' && detailsOpen) closeDetails(); }}>
  <section className="thread" aria-label={`Conversa com ${contact.name}`}>
    <header className="thread-header">
      <a className="chat-icon-button thread-back" href="/crm" aria-label="Voltar às conversas"><Icon name="back" /></a>
      <button type="button" ref={detailsTrigger} className="thread-identity" onClick={() => detailsOpen ? closeDetails() : setDetailsOpen(true)}
        aria-label={`Ver dados de ${contact.name}`} aria-expanded={detailsOpen} aria-controls={detailsOpen ? 'timothy-contact-details' : undefined}>
        <Avatar name={contact.name} />
        <span className="thread-who"><strong>{contact.name}</strong><small>{contact.phone}</small></span>
      </button>
      <label className={`thread-status status-${contact.status}`}><span className="sr-only">Status do atendimento</span>
        <select value={contact.status} onChange={(event) => void changeStatus(event.target.value)}>
          {CONTACT_STATUSES.map((status) => <option value={status} key={status}>{STATUS_LABEL[status]}</option>)}
        </select><Icon name="chevron" />
      </label>
    </header>
    <div className="thread-history chat-wall" ref={chatRef} role="log" aria-label="Histórico da conversa" tabIndex={0}>
      <p className="thread-note">Conversa de demonstração</p>
      {messages.map((m) => <div key={m.id} className={`chat-bubble ${m.direction === 'out' ? 'out' : 'in'}`}>
        {m.body}<time dateTime={m.createdAt}>{formatTime(m.createdAt)}{m.direction === 'out' && <span title="Mensagem registrada" aria-label="Mensagem registrada"><Icon name="check" /></span>}</time>
      </div>)}
    </div>
    {suggestionsOpen && <section className="thread-suggestions" id="timothy-suggestions" aria-label="Sugestões de resposta">
      <div className="suggestion-title"><Icon name="spark" /><div><strong>Sugestões de resposta</strong><small>{suggestions?.source === 'ai' ? 'Geradas por IA' : suggestions ? 'Respostas padrão' : ''}</small></div><button type="button" className="chat-icon-button" onClick={() => setSuggestionsOpen(false)} aria-label="Fechar sugestões"><Icon name="close" /></button></div>
      {loadingSuggestions ? <p role="status">Gerando sugestões…</p> : suggestions?.suggestions.map((suggestion, i) => <button type="button" key={i} className="suggestion-option" onClick={() => { setDraft(suggestion); setSuggestionsOpen(false); inputRef.current?.focus(); }}>{suggestion}</button>)}
    </section>}
    {error && <p className="thread-error" role="alert">{error}</p>}
    <form className="thread-composer" onSubmit={send}>
      <button type="button" className="chat-icon-button assistant-trigger" onClick={toggleSuggestions} aria-label="Sugerir com IA" title="Sugerir com IA" aria-expanded={suggestionsOpen} aria-controls={suggestionsOpen ? 'timothy-suggestions' : undefined}><Icon name="spark" /><span>IA</span></button>
      <input ref={inputRef} aria-label="Resposta do atendente" placeholder="Escreva uma resposta" value={draft} onChange={(e) => setDraft(e.target.value)} />
      <button type="submit" className="chat-send" aria-label="Enviar" title="Enviar" disabled={sending || !draft.trim()}><Icon name="send" /></button>
    </form>
  </section>
  {detailsOpen && <aside className="contact-details" id="timothy-contact-details" aria-labelledby="timothy-details-title">
    <div className="details-heading"><button className="chat-icon-button" type="button" ref={detailsDismiss} onClick={closeDetails} aria-label="Fechar dados do contato"><Icon name="close" /></button><h2 id="timothy-details-title">Dados do contato</h2></div>
    <div className="details-body">
      <div className="details-profile"><Avatar name={contact.name} /><h3>{contact.name}</h3><p>{contact.phone}</p></div>
      <dl className="details-facts">
        <div><dt>Telefone</dt><dd>{contact.phone}</dd></div>
        <div><dt>Status do atendimento</dt><dd><span className="details-status">{STATUS_LABEL[contact.status]}</span></dd></div>
        <div><dt>Última mensagem</dt><dd>{lastMessage && date ? <time dateTime={lastMessage.createdAt}>{date}</time> : 'Nenhuma mensagem'}</dd></div>
        <div><dt>Mensagens na conversa</dt><dd>{messages.length}</dd></div>
      </dl>
      <p className="details-demo">Ambiente de demonstração. Use somente dados fictícios.</p>
    </div>
  </aside>}
  </div>;
}
