# Ambiente de mensageria: simulador de WhatsApp + CRM

Teste prático para a vaga de Analista de Implementação (Timothy): um ambiente
simples de mensageria que simula o WhatsApp enviando mensagens para um CRM,
com front-end, back-end e banco de dados.

## O que está pronto

**Obrigatórios**
- **Simulador de WhatsApp** (`/simulador`): o cliente informa nome e telefone
  e envia mensagens em uma tela de chat com cara de WhatsApp.
- **Back-end como integração WhatsApp** (`/api/webhooks/whatsapp`): recebe
  mensagens no mesmo formato de webhook da WhatsApp Cloud API (Meta) e salva
  no banco. Inclui o GET de verificação (`hub.challenge`) que a Meta exige ao
  cadastrar a URL. Trocar o simulador pela API oficial é só apontar o webhook
  da Meta.
- **CRM** (`/crm`): lista os contatos que enviaram mensagem (com última
  mensagem, horário, status e não lidas) e, ao abrir um contato, mostra o
  histórico completo da conversa.

**Diferenciais**
- **Resposta pelo CRM**: o atendente responde na conversa e a resposta aparece
  no simulador do cliente.
- **Tempo real sem recarregar**: Server-Sent Events (`/api/events`) alimentado
  por uma outbox transacional — o evento grava no banco junto com a mensagem
  e o relay publica após o commit.
- **Status do contato**: `Novo`, `Em atendimento`, `Fechado`. Responder um
  contato novo move para "Em atendimento"; mensagem nova em contato fechado
  reabre a conversa.
- **IA**: botão "Sugerir com IA" no CRM sugere 3 respostas com base no
  histórico, via OpenRouter (DeepSeek V4.1 Flash por padrão), com fallback
  local quando a chave não está configurada ou a chamada falha.

## Como rodar

Requisito: Node.js 18.18+ (testado no 22).

```bash
npm install
npm run dev        # http://localhost:3000
```

Não precisa instalar banco: sem `DATABASE_URL`, o app sobe um Postgres
embutido (PGlite) e persiste em `./.data/pg` — os dados sobrevivem a reinício
(coberto por teste). Sem nenhuma variável de ambiente, tudo roda local e
inerte: envio direto (sem WebhookGuru) e sugestões locais (sem IA externa).
Veja `.env.example` para todos os nomes.

Para testar o fluxo de ponta a ponta:
1. Abra `http://localhost:3000/simulador` em uma aba, identifique-se e envie
   mensagens (é o "celular do cliente"). Dica: `?nome=&telefone=` na URL já
   abre a conversa identificada.
2. Abra `http://localhost:3000/crm` em outra aba (a tela do atendente): o
   contato aparece na lista; abra a conversa, responda, mude o status e use
   "Sugerir com IA".
3. A resposta aparece no simulador em tempo real, sem recarregar a página.

### Testes

```bash
npm test              # unit + integration
npm run test:unit     # use cases com mocks das ports (12 cenários)
npm run test:integration  # outbox (PGlite real), e2e e persistência
npm run build         # build de produção com checagem de tipos
```

- `tests/unit.test.ts`: use cases com mocks das ports — receber mensagem,
  responder pelo CRM, mudar status, sugestões (IA ok, IA falhando, sem
  chave) e o contrato do adapter OpenRouter com fetch mockado.
- `tests/outbox.test.ts`: integração com PGlite de verdade — mensagem e
  evento gravam na mesma transação, rollback não grava nada, relay publica
  e marca `published_at`.
- `tests/e2e.test.mjs`: fluxo completo via HTTP (8 cenários), contrato do
  webhook da Meta com mock local (handshake GET, payload real completo,
  evento só de `statuses`) e tempo real SSE de ponta a ponta.
- `tests/persistence.test.mjs`: escreve, reinicia o servidor no mesmo
  diretório de dados e confere que as mensagens continuam lá.

Nenhum teste chama Meta, OpenRouter ou WebhookGuru de verdade.

## Arquitetura (hexagonal)

Domínio e use cases no centro, sem depender de framework, banco ou HTTP.
Ports definem as interfaces de saída; adapters implementam nas bordas.

```
src/
  domain/                 regras puras: Contact (+transições de status), Message
  application/
    ports.ts              ContactRepository, MessageRepository, OutboxRepository,
                          UnitOfWork, EventPublisher, ReplySuggester
    use-cases/            um arquivo por caso de uso, testável com mocks:
                          receive-inbound-message, send-agent-reply,
                          change-contact-status, list-contacts,
                          get-conversation, suggest-replies
  infrastructure/         adapters:
    persistence/          Postgres (pg em produção | PGlite embutido local),
                          repositórios SQL, outbox (tabela + relay), UnitOfWork
    realtime/sse-hub.ts   hub SSE em memória (EventPublisher)
    ai/                   OpenRouter (ReplySuggester remoto) + fallback local
    web/webhook-parser.ts payload da WhatsApp Cloud API -> use cases
    composition.ts        composition root (singleton por processo)
    config.ts             nomes das env vars e defaults inertes
  app/                    Next.js: rotas HTTP = adapters de entrada finos,
                          páginas = simulador e CRM
tests/                    unit (mocks), outbox (integração), e2e, persistência
```

Por que hexagonal neste escopo: o avaliador vai ler o código, e o desenho
deixa as decisões óbvias — cada use case tem responsabilidade única e é
testável sem subir servidor nem banco (os unitários rodam com mocks das
ports). Os adapters são trocáveis: banco embutido vira Neon por env var, o
simulador vira a Meta apontando o webhook, o suggestor local vira OpenRouter
por env var, sem tocar no centro.

## Decisões técnicas

- **Next.js (App Router) + TypeScript, um único projeto**: front e back na
  mesma base; as rotas só traduzem HTTP para use cases.
- **Postgres** com dois drivers isolados em `infrastructure/persistence`:
  PGlite local (zero setup) e `pg` com `DATABASE_URL` (Neon) em produção.
- **Tempo real por SSE + outbox transacional**: cada mensagem grava seu
  evento na mesma transação; um relay drena a outbox e publica no hub SSE
  após o commit. Sem Redis ou broker — o volume do teste não justifica.
- **WebhookGuru na frente (opcional)**: com `WEBHOOKGURU_ENDPOINT`
  configurado, o simulador posta lá e o WebhookGuru entrega no webhook
  público; vazio, o envio é direto ao mesmo parser do webhook (modo local).
- **IA com fallback**: `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` (padrão
  `deepseek/deepseek-v4.1-flash`, slug verificado no catálogo oficial do
  OpenRouter em dez/2026). Sem chave ou com falha, sugestões locais.

## API

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/webhooks/whatsapp` | Verificação do webhook (`hub.challenge`) |
| POST | `/api/webhooks/whatsapp` | Recebe mensagens (webhook WhatsApp Cloud API) |
| POST | `/api/simulator/send` | Envio do simulador (WebhookGuru ou direto local) |
| GET | `/api/events?contactId=` | Stream SSE dos eventos da outbox |
| GET | `/api/contacts` | Lista contatos com última mensagem, status e não lidas |
| GET | `/api/contacts?phone=` | Busca contato por telefone (usado pelo simulador) |
| GET | `/api/contacts/:id?as=agent` | Contato + histórico; `as=agent` marca como lido |
| PATCH | `/api/contacts/:id` | Muda status (`novo`, `em_atendimento`, `fechado`) |
| POST | `/api/contacts/:id/messages` | Resposta do atendente (`{ "body": "..." }`) |
| GET | `/api/contacts/:id/suggestions` | 3 sugestões (`source`: `ai` ou `fallback`) |

## Decisões de modelagem

- **Contato identificado pelo telefone** (chave única), como no WhatsApp;
  o nome vem do perfil informado na mensagem.
- **Transições de status no domínio** (`domain/contact.ts`): responder um
  contato `novo` move para `em_atendimento`; mensagem nova em contato
  `fechado` reabre para `em_atendimento`; mudança manual sempre permitida.
- **Não lidas**: `last_seen_at` no contato; abrir a conversa como atendente
  marca como lida. O simulador lê sem marcar.

## Demo na nuvem: proteção de acesso

O CRM não tem autenticação (fora do escopo do teste). Se o app for publicado
para demonstração, **publique apenas com dados sintéticos** ou proteja o
acesso — opções naturais: proteção por senha do Vercel (Deployment
Protection), um login simples no `/crm`, ou restrição por IP. Não publique
com dados reais de clientes sem resolver autenticação antes.

## Limitações conhecidas (próximos passos naturais)

- Sem autenticação no CRM: ver seção acima.
- O hub SSE é em memória (uma instância por processo): com múltiplas
  instâncias serverless, cada uma tem seu hub — o relay da outbox viraria um
  worker com lock (ex.: `SELECT ... FOR UPDATE SKIP LOCKED`) e o fan-out
  iria para um broker. O caminho já está isolado atrás das ports.
- O relay drena a outbox inline após cada escrita; sob carga, um worker
  dedicado com polling na tabela assumiria.
- Sem validação de assinatura do webhook: com a Meta de verdade, validar o
  `X-Hub-Signature-256` e usar `WHATSAPP_VERIFY_TOKEN` próprio.
- O simulador só envia texto; o webhook real também traz imagem, áudio etc.
