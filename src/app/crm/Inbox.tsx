'use client';

import { useEffect, useState } from 'react';
import { formatTime } from '@/lib/format';
import { STATUS_LABEL, type ContactStatus } from '@/domain/contact';
import { Avatar, ChatViewport, Icon, ThemeSwitch } from '../chat/ui';

interface ContactSummary {
  id: number;
  name: string;
  phone: string;
  status: ContactStatus;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}
const filters = [
  ['all', 'Todas'], ['unread', 'Não lidas'], ['novo', 'Novas'], ['em_atendimento', 'Em atendimento'], ['fechado', 'Fechadas'],
] as const;
type Filter = (typeof filters)[number][0];

export default function Inbox({ activeId, children }: { activeId?: number; children?: React.ReactNode }) {
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    let pending = false;
    async function load() {
      if (controller.signal.aborted) return;
      if (busy) { pending = true; return; }
      busy = true;
      try {
        const r = await fetch('/api/contacts', { cache: 'no-store', signal: controller.signal });
        if (!r.ok || controller.signal.aborted) return;
        const data = await r.json();
        if (!controller.signal.aborted) { setContacts(data.contacts ?? []); setLoaded(true); }
      } catch { /* Refresh on the next event or reconnection. */ }
      finally { busy = false; if (pending) { pending = false; void load(); } }
    }
    void load();
    const source = new EventSource('/api/events');
    source.onopen = load;
    source.onmessage = load;
    window.addEventListener('timothy:contacts-changed', load);
    return () => { window.removeEventListener('timothy:contacts-changed', load); source.close(); controller.abort(); };
  }, []);

  const q = search.trim().toLocaleLowerCase('pt-BR');
  const visible = contacts.filter((c) => (!q || `${c.name} ${c.phone}`.toLocaleLowerCase('pt-BR').includes(q)) &&
    (filter === 'all' || (filter === 'unread' ? c.unreadCount > 0 : c.status === filter)));

  return <main className={`chat-product inbox-shell ${activeId !== undefined ? 'has-thread' : 'no-thread'}`}>
    <ChatViewport />
    <nav className="inbox-rail" aria-label="Navegação Timothy">
      <a className="chat-icon-button rail-selected" href="/crm" aria-label="Conversas" title="Conversas"><Icon name="chat" /></a>
      <a className="chat-icon-button" href="/simulador" aria-label="Simulador" title="Simulador"><Icon name="phone" /></a>
      <a className="chat-icon-button" href="/" aria-label="Início" title="Início"><Icon name="home" /></a>
      <div className="rail-spacer" />
      <ThemeSwitch defaultDark />
    </nav>
    <aside className="inbox-list" aria-label="Lista de conversas">
      <div className="inbox-top">
        <div className="inbox-heading"><span className="chat-kicker">Timothy CRM</span><h1>Conversas</h1></div>
        <label className="inbox-search"><Icon name="search" /><input type="search" aria-label="Buscar por nome ou telefone" placeholder="Buscar conversa" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <div className="inbox-filters" aria-label="Filtrar conversas">{filters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
      </div>
      <div className="inbox-contacts">
        {visible.length === 0 && <p className="inbox-notice">{!loaded ? 'Carregando conversas…' : contacts.length ? 'Nenhuma conversa neste filtro.' : 'Nenhum contato ainda. Envie uma mensagem pelo simulador.'}</p>}
        {visible.map((c) => <a key={c.id} className={`inbox-contact${c.id === activeId ? ' current' : ''}`} href={`/crm/${c.id}`} aria-current={c.id === activeId ? 'page' : undefined}>
          <Avatar name={c.name} />
          <div className="inbox-contact-text"><div><strong>{c.name}</strong>{c.lastMessageAt && <time>{formatTime(c.lastMessageAt)}</time>}</div>
            <div><span>{c.lastMessage ?? c.phone}</span>{c.unreadCount > 0 && <b className="chat-unread" aria-label={`${c.unreadCount} não lidas`}>{c.unreadCount}</b>}</div>
            <small>{STATUS_LABEL[c.status]}</small>
          </div>
        </a>)}
      </div>
    </aside>
    {children ?? <section className="inbox-empty" aria-label="Nenhuma conversa aberta"><div className="inbox-empty-icon"><Icon name="chat" /></div><h2>Atendimento Timothy</h2><p>Escolha uma conversa para ver as mensagens e responder.</p><span>Ambiente de demonstração. Use somente dados fictícios.</span></section>}
  </main>;
}
