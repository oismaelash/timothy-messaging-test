/** Adapter de IA local: sugestões fixas com o nome do cliente. */
import type { ReplySuggester } from '@/application/ports';

const TEMPLATES = [
  'Oi, {name}! Aqui é da Timothy, tudo bem? Como posso ajudar?',
  'Obrigado pela mensagem, {name}! Vou verificar e já te retorno.',
  '{name}, posso te ajudar com mais alguma coisa?',
];

export function createFallbackSuggester(): ReplySuggester {
  return {
    async suggest({ contactName }) {
      return TEMPLATES.map((t) => t.replace('{name}', contactName));
    },
  };
}
