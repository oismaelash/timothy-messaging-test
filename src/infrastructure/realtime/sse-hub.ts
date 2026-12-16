/**
 * Adapter de tempo real: hub SSE em memória.
 * O CRM se inscreve sem filtro (recebe tudo); o simulador se inscreve com
 * o contactId da conversa. Uma instância por processo (guardada em
 * globalThis pela composition); em múltiplas instâncias serverless cada
 * uma tem seu hub — limitação documentada no README.
 */
import type { EventPublisher, OutboxEvent } from '@/application/ports';

interface Subscriber {
  contactId: number | null;
  send: (chunk: string) => void;
}

export class SseHub implements EventPublisher {
  private subscribers = new Set<Subscriber>();

  /** Registra o assinante e devolve a função de cancelamento. */
  subscribe(contactId: number | null, send: (chunk: string) => void): () => void {
    const sub: Subscriber = { contactId, send };
    this.subscribers.add(sub);
    return () => this.subscribers.delete(sub);
  }

  publish(event: OutboxEvent): void {
    const chunk = `data: ${JSON.stringify(event)}\n\n`;
    for (const sub of this.subscribers) {
      if (sub.contactId === null || sub.contactId === event.contactId) {
        try {
          sub.send(chunk);
        } catch {
          this.subscribers.delete(sub);
        }
      }
    }
  }

  get subscriberCount(): number {
    return this.subscribers.size;
  }
}
