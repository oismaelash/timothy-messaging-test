/**
 * Adapter de IA: sugestões via OpenRouter (API compatível com OpenAI Chat
 * Completions). Modelo padrão: DeepSeek V4.1 Flash, slug verificado no
 * catálogo oficial do OpenRouter em dez/2026.
 */
import type { ReplySuggester } from '@/application/ports';

export function createOpenRouterSuggester(deps: {
  apiKey: string;
  model: string;
  baseUrl: string;
}): ReplySuggester {
  return {
    async suggest({ contactName, history }) {
      const transcript = history
        .slice(-10)
        .map((m) => `${m.direction === 'in' ? 'Cliente' : 'Atendente'}: ${m.body}`)
        .join('\n');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(`${deps.baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${deps.apiKey}` },
          signal: controller.signal,
          body: JSON.stringify({
            model: deps.model,
            temperature: 0.7,
            messages: [
              {
                role: 'system',
                content:
                  'Você sugere 3 respostas curtas e profissionais em português para um atendente de CRM. ' +
                  'Responda APENAS as 3 sugestões, uma por linha, sem numeração.',
              },
              {
                role: 'user',
                content: `Cliente: ${contactName}\n\nConversa:\n${transcript || '(sem mensagens ainda)'}`,
              },
            ],
          }),
        });
        if (!response.ok) {
          throw new Error(`OpenRouter respondeu ${response.status}`);
        }
        const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
        const content = data.choices?.[0]?.message?.content ?? '';
        return content
          .split('\n')
          .map((line) => line.replace(/^\s*[-*\d.]+\s*/, '').trim())
          .filter(Boolean)
          .slice(0, 3);
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
