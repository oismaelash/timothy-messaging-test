'use client';

import { useEffect, useState } from 'react';

const paths = {
  chat: 'M20 11.5a8 8 0 0 1-8 8c-1.2 0-2.4-.3-3.4-.8L4 20l1.3-4.5A8 8 0 1 1 20 11.5Z M8 10h8M8 14h5',
  home: 'm3 11 9-7 9 7M5 10v10h5v-6h4v6h5V10',
  phone: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 14h2',
  back: 'M20 12H4m6-6-6 6 6 6',
  search: 'M16 16l4 4M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  moon: 'M20 15a8 8 0 0 1-11-11 8 8 0 1 0 11 11Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  send: 'm3 4 18 8-18 8 3-8-3-8Zm3 8h15',
  spark: 'M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3Z',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm5 12 4 4 9-10',
  chevron: 'm7 10 5 5 5-5',
  switch: 'M4 7h16m0 0-4-4m4 4-4 4M20 17H4m0 0 4 4m-4-4 4-4',
} as const;

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

export function Avatar({ name, className = '' }: { name: string; className?: string }) {
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => Array.from(p)[0]).join('').toUpperCase();
  const tone = (name.codePointAt(0) ?? 0) % 4;
  return <span className={`chat-avatar avatar-${tone} ${className}`} aria-hidden="true">{initials || '?'}</span>;
}

export function ThemeSwitch({ defaultDark = false }: { defaultDark?: boolean }) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem('timothy:theme');
    const next = saved ? saved === 'dark' : defaultDark || matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.chatTheme = next ? 'dark' : 'light';
    setDark(next);
    const sync = () => setDark(document.documentElement.dataset.chatTheme === 'dark');
    window.addEventListener('timothy:theme-change', sync);
    return () => window.removeEventListener('timothy:theme-change', sync);
  }, [defaultDark]);
  return <button className="chat-icon-button" type="button" aria-label="Tema escuro" aria-pressed={dark} title="Alternar tema"
    onClick={() => { const next = !dark; localStorage.setItem('timothy:theme', next ? 'dark' : 'light'); document.documentElement.dataset.chatTheme = next ? 'dark' : 'light'; window.dispatchEvent(new Event('timothy:theme-change')); }}>
    <Icon name={dark ? 'sun' : 'moon'} />
  </button>;
}

export function ChatViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function update() {
      // Safari may resize the visual viewport for its keyboard without changing 100dvh.
      // Ignore zoom-driven resize: zoom must keep behaving like ordinary browser zoom.
      if (viewport && Math.abs(viewport.scale - 1) < 0.01) {
        document.documentElement.style.setProperty('--chat-vh', `${viewport.height}px`);
      }
    }
    update();
    viewport.addEventListener('resize', update);
    return () => {
      viewport.removeEventListener('resize', update);
      document.documentElement.style.removeProperty('--chat-vh');
    };
  }, []);
  return null;
}
