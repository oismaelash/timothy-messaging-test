/**
 * Configuração por variável de ambiente. Só NOMES e defaults inertes aqui;
 * valores secretos nunca entram no código.
 *
 * Sem nada configurado, o app roda 100% local: Postgres embutido, envio
 * direto do simulador ao back-end e sugestões locais (sem IA externa).
 */
export const config = {
  /** Postgres de produção (ex.: Neon). Vazio = PGlite embutido em disco. */
  databaseUrl: process.env.DATABASE_URL ?? '',
  /** Diretório do Postgres embutido (desenvolvimento/teste). */
  pgliteDir: process.env.PGLITE_DIR ?? './.data/pg',
  /** Token do handshake GET do webhook (o mesmo cadastrado no painel da Meta). */
  whatsappVerifyToken: process.env.WHATSAPP_VERIFY_TOKEN ?? 'timothy-verify-token',
  openRouter: {
    /** Chave do OpenRouter. Vazia = sugestões locais de fallback. */
    apiKey: process.env.OPENROUTER_API_KEY ?? '',
    /** Slug verificado no catálogo oficial do OpenRouter (dez/2026). */
    model: process.env.OPENROUTER_MODEL ?? 'deepseek/deepseek-v4.1-flash',
    baseUrl: 'https://openrouter.ai/api/v1',
  },
  /**
   * Ingestão via WebhookGuru na frente do webhook. Vazio = o simulador
   * envia direto ao back-end (modo local, sem chamada externa).
   * Valor do ambiente de demo documentado no README.
   */
  webhookGuruEndpoint: process.env.WEBHOOKGURU_ENDPOINT ?? '',
} as const;
