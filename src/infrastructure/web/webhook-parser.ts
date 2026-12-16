/**
 * Adapter de entrada: traduz o payload do webhook da WhatsApp Cloud API
 * (Meta) em chamadas de use case. Compartilhado pela rota do webhook e
 * pelo caminho local do simulador, para que os dois passem pelo MESMO
 * código — trocar o simulador pela Meta de verdade não muda o parser.
 */
import type { App } from '../composition';

export interface WaWebhookPayload {
  object?: string;
  entry?: {
    id?: string;
    changes?: {
      field?: string;
      value?: {
        messaging_product?: string;
        metadata?: { display_phone_number?: string; phone_number_id?: string };
        contacts?: { profile?: { name?: string }; wa_id?: string; user_id?: string }[];
        messages?: {
          from?: string;
          from_user_id?: string;
          id?: string;
          timestamp?: string;
          type?: string;
          text?: { body?: string };
        }[];
        statuses?: unknown[]; // confirmações de entrega/leitura; fora do escopo
      };
    }[];
  }[];
}

export async function processWebhookPayload(
  app: App,
  payload: WaWebhookPayload
): Promise<{ contactId: number; messageId: number }[]> {
  const received = [];
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const name = change.value?.contacts?.[0]?.profile?.name?.trim() || 'Cliente';
      for (const message of change.value?.messages ?? []) {
        // O webhook real também traz outros tipos (imagem, áudio...); aqui só texto.
        if (message.type !== 'text' || !message.from || !message.text?.body?.trim()) continue;
        const result = await app.useCases.receiveInboundMessage({
          name,
          phone: message.from,
          body: message.text.body.trim(),
        });
        received.push({ contactId: result.contact.id, messageId: result.message.id });
      }
    }
  }
  return received;
}
