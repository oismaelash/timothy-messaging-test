/**
 * Domínio: contato do CRM e suas regras de status.
 * Nada aqui conhece HTTP, banco ou framework.
 */

export const CONTACT_STATUSES = ['novo', 'em_atendimento', 'fechado'] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const STATUS_LABEL: Record<ContactStatus, string> = {
  novo: 'Novo',
  em_atendimento: 'Em atendimento',
  fechado: 'Fechado',
};

export interface Contact {
  id: number;
  name: string;
  phone: string;
  status: ContactStatus;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Mensagem nova em conversa fechada reabre o atendimento; nos demais estados, mantém. */
export function statusAfterInbound(current: ContactStatus): ContactStatus {
  return current === 'fechado' ? 'em_atendimento' : current;
}

/** Responder um contato novo inicia o atendimento automaticamente. */
export function statusAfterAgentReply(current: ContactStatus): ContactStatus {
  return current === 'novo' ? 'em_atendimento' : current;
}

export function isValidStatus(value: string): value is ContactStatus {
  return (CONTACT_STATUSES as readonly string[]).includes(value);
}
