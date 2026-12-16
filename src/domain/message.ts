/** Domínio: mensagem trocada entre cliente (in) e atendente (out). */

export type MessageDirection = 'in' | 'out';

export interface Message {
  id: number;
  contactId: number;
  direction: MessageDirection;
  body: string;
  createdAt: string;
}
