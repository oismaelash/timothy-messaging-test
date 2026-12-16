import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Timothy - Simulador WhatsApp + CRM',
  description: 'Ambiente de mensageria que simula o WhatsApp enviando mensagens para um CRM.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
