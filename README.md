# Ambiente de mensageria: simulador de WhatsApp + CRM

Teste prático para a vaga de Analista de Implementação (Timothy): um ambiente
simples de mensageria que simula o WhatsApp enviando mensagens para um CRM,
com front-end, back-end e banco de dados.

A [demo hospedada](https://timothy-messaging-test.vercel.app/) está publicada
a partir da branch `main` no commit `62fb8b8` (após o PR #3) e responde em `/`,
`/simulador` e `/crm` (HTTP 200). Em 18/12/2026 o fluxo simulador -> CRM ->
resposta em tempo real foi verificado nessa demo com identidade fictícia. O
deploy do Vercel confirma o build, não a limpeza do banco hospedado: o banco
da demo pode conter contatos sintéticos de verificações anteriores e não é
limpo por `docker compose down -v` (que atua só no volume local). Para testar
esta versão com dados fictícios do zero, use o ambiente local abaixo; o CRM da
demo é público e não tem autenticação, então não use dados reais ou sensíveis.

## O que está pronto

**Obrigatórios**
- **Simulador de WhatsApp** (`/simulador`): o cliente informa nome e telefone
  e envia mensagens em uma tela de chat com cara de WhatsApp.
- **Back-end como integração WhatsApp** (`/api/webhooks/whatsapp`): recebe
  mensagens de texto no envelope de webhook da WhatsApp Cloud API (Meta) e
  salva no banco. Inclui o GET de verificação (`hub.challenge`). Uma integração
  real exige as adaptações listadas em "Limitações conhecidas".
- **CRM** (`/crm`): lista os contatos que enviaram mensagem (com última
  mensagem, horário, status e não lidas) e, ao abrir um contato, mostra o
  histórico completo da conversa.

**Diferenciais**
- **Resposta pelo CRM**: o atendente responde na conversa e a resposta aparece
  no simulador do cliente.
- **Tempo real sem recarregar**: Server-Sent Events (`/api/events`) alimentado
  por uma outbox transacional: o evento é gravado junto com a mensagem. Com
  PostgreSQL compartilhado, cada stream lê da mesma outbox, mesmo quando o
  navegador e a escrita chegam a processos diferentes. No modo local com
  PGlite, o relay informa o hub do próprio processo.
- **Status do contato**: `Novo`, `Em atendimento`, `Fechado`. Responder um
  contato novo move para "Em atendimento"; mensagem nova em contato fechado
  reabre a conversa.
- **IA**: botão "Sugerir com IA" no CRM sugere 3 respostas com base no
  histórico, via OpenRouter (DeepSeek V4.1 Flash por padrão), com fallback
  local quando a chave não está configurada ou a chamada falha.

## Como rodar

### Docker Compose (um comando)

Com Docker Engine 28 ou mais recente (ou Docker Desktop atualizado) em
execução e Compose v2 instalado, rode na raiz do projeto:

```bash
docker compose up --build
```

Abra `http://localhost:3000` quando o servidor estiver pronto. A primeira
execução baixa a imagem Node e instala dependências. Depois do build, o app
escuta apenas no endereço de loopback da máquina. O Compose usa um banco
PGlite próprio no volume `timothy-data`, sem copiar arquivos de ambiente ou
usar WebhookGuru, OpenRouter ou banco hospedado. Não precisa de chaves.
Se a porta 3000 estiver ocupada, use `PORT=3123 docker compose up --build`
e abra `http://localhost:3123`.

`docker compose down` para o ambiente e mantém os dados locais. Se quiser
começar com o banco vazio, **somente se puder apagar todos os dados locais
criados por este Compose**, rode `docker compose down --volumes` antes do
próximo `up`. Isso remove o volume deste projeto, não toca no ambiente
hospedado e não limpa a identidade salva pelo navegador. Use **Trocar de cliente**
ou uma janela privada para começar com um navegador sem identidade.

### Alternativa sem Docker

Requisito: Node.js 18.18+ (testado no 22).

```bash
npm ci
npm run dev -- --hostname 127.0.0.1
```

Sem `DATABASE_URL`, o app usa PGlite em `./.data/pg`. Sem variáveis de
provedores, o envio é direto e as sugestões são locais. Para este teste, não
carregue arquivos de ambiente ou credenciais de um ambiente hospedado. Veja
`.env.example` para os nomes reconhecidos em outras configurações.

### Testar o fluxo

1. Abra `http://localhost:3000/simulador`, use uma identidade fictícia
   (por exemplo, Cliente Alfa, `+1 202 555 0123`) e envie uma mensagem.
2. Abra `http://localhost:3000/crm` em outra aba. Escolha o contato, responda
   e confira a resposta no simulador sem recarregar. Experimente mudar o
   status e usar **Sugerir com IA** para ver sugestões locais.
3. No simulador, clique em **Trocar de cliente** e informe outro telefone fictício
   (por exemplo, Cliente Beta, `+1 202 555 0142`). O histórico anterior sai da
   tela. Volte ao mesmo telefone de Alfa para reabrir sua conversa. A troca
   não exclui mensagens do banco. Se houver um rascunho, o simulador pede
   confirmação antes de descartá-lo; durante um envio, aguarde a conclusão.

O telefone identifica a conversa, então use o mesmo formato ao voltar a um
cliente. Links locais antigos com `?nome=&telefone=` ainda funcionam. O app
remove esses parâmetros da barra depois de ler o link; prefira a interface e
nunca coloque dados reais nesses links. Trocar cliente é um recurso de demo,
não um login ou controle de acesso.

### Interface

O simulador tem moldura no desktop e ocupa a tela no celular. No CRM, o desktop
mostra navegação, lista e conversa lado a lado. O nome no cabeçalho abre o painel
de dados do contato, com telefone, status e resumo da conversa; feche com o botão
ou com Esc. No celular, a lista e a conversa abrem separadas. Busque por nome ou telefone, filtre por não lidas ou status e use
o botão **IA** ao lado do campo de resposta para abrir as sugestões sem enviar
nada automaticamente. O botão de tema vale para os dois lados.

A interface foi inspirada na [referência visual de WhatsApp Web](https://github.com/jazimabbas/whatsapp-web-ui)
e na [descrição de design do WhatsApp pela Meta](https://www.meta.com/design-at-meta/blog/whatsapp-user-interface-update/).
Não há grupos, favoritos, chamadas ou anexos neste teste. O tique significa que
a mensagem está registrada nesta demo, não confirmação de leitura ou entrega
pela rede do WhatsApp.

No celular, campos de texto usam 16 px ou mais, sem limitação de zoom. Cabeçalho
e campo de resposta ficam fora da área que rola; a gaveta de IA tem rolagem
própria se necessário. A altura acompanha `100dvh` e o viewport visual quando
há suporte e o zoom está em 100%. O teclado em Safari físico ainda precisa de
validação.

### Testes

```bash
npm test              # unit + integration
npm run test:unit     # use cases com mocks das ports (12 cenários)
npm run test:integration  # outbox (PGlite real), e2e e persistência
npm run build         # build de produção com checagem de tipos
```

Os testes usam diretórios temporários próprios e não gravam contatos em
`./.data/pg`. Para recomeçar com o banco vazio no modo Node, use um diretório
local novo, por exemplo `PGLITE_DIR="$(mktemp -d)" npm run dev -- --hostname 127.0.0.1`.
Isso não apaga o banco anterior. Para volumes do Compose, siga o aviso de
reset acima. Não use esses procedimentos para limpeza de banco hospedado.

- `tests/unit.test.ts`: use cases com mocks das ports — receber mensagem,
  responder pelo CRM, mudar status, sugestões (IA ok, IA falhando, sem
  chave) e o contrato do adapter OpenRouter com fetch mockado.
- `tests/outbox.test.ts`: integração com PGlite de verdade — mensagem e
  evento gravam na mesma transação, rollback não grava nada, relay publica
  e marca `published_at`.
- `tests/e2e.test.mjs`: fluxo completo via HTTP, contrato do webhook com
  exemplos locais (handshake GET, evento de texto e evento de `statuses`),
  envelope emitido pelo simulador com relay local e tempo real SSE. O teste
  força modo local inerte (`OPENROUTER_API_KEY`, `WEBHOOKGURU_ENDPOINT` e
  `DATABASE_URL` vazios) para não depender do shell.
- `tests/persistence.test.mjs`: escreve, reinicia o servidor no mesmo
  diretório de dados e confere que as mensagens continuam lá.
- Total atual: 12 unitários + 8 de integração (3 outbox, 4 e2e, 1 persistência)
  = 20 testes. A integração roda os arquivos em sequência para dois `next dev`
  não disputarem o mesmo `.next`.

Validação opcional com dois processos locais e PostgreSQL descartável (sem
providores externos):

```bash
npm run build
TIMOTHY_TEST_PG_BIN=/caminho/do/postgresql/bin node --test tests/cross-instance-sse.test.mjs
```

Se a instalação do PostgreSQL estiver em outra pasta, use também
`TIMOTHY_TEST_PG_SHARE` para apontar para a pasta de dados estáticos do binário.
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
    realtime/             hub SSE do modo local e leitura da outbox compartilhada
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
simulador e a rota de webhook passam pelo mesmo parser; o sugeridor local
pode ser substituído pelo OpenRouter sem tocar no centro.

## Decisões técnicas

- **Next.js (App Router) + TypeScript, um único projeto**: front e back na
  mesma base; as rotas só traduzem HTTP para use cases.
- **Postgres** com dois drivers isolados em `infrastructure/persistence`:
  PGlite local (zero setup) e `pg` com `DATABASE_URL` (Neon) em produção.
- **Tempo real por SSE + outbox transacional**: cada mensagem grava o evento
  na mesma transação. Cada stream segue a outbox compartilhada por ID, com
  filtro por contato quando aplicável, sem Redis ou broker. Ao abrir ou retomar
  o SSE, simulador, lista e conversa do CRM consultam o banco para recuperar
  mensagens do intervalo. A interface não faz polling periódico do histórico.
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

### Exemplo de evento de texto do simulador

O simulador gera o envelope de uma [mensagem recebida da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/)
com telefone disponível. Exemplo com dados fictícios (IDs do simulador não
são emitidos pela Meta):

```json
{
  "object": "whatsapp_business_account",
  "entry": [{
    "id": "0",
    "changes": [{
      "field": "messages",
      "value": {
        "messaging_product": "whatsapp",
        "metadata": { "display_phone_number": "12025550100", "phone_number_id": "0" },
        "contacts": [{ "profile": { "name": "Cliente fictício" }, "wa_id": "12025550123", "user_id": "US.sim.980239b79aee5c45" }],
        "messages": [{
          "from": "12025550123",
          "from_user_id": "US.sim.980239b79aee5c45",
          "id": "wamid.sim.97a83658-d617-4e36-85db-4b78f0c6ca2b",
          "timestamp": "1797415200",
          "type": "text",
          "text": { "body": "Olá, mensagem de exemplo." }
        }]
      }
    }]
  }]
}
```

`timestamp` é o horário Unix em segundos, como string. No modo local, o
simulador entrega esse objeto diretamente ao mesmo parser da rota de webhook,
sem chamar um serviço externo. No modo de relay, envia o mesmo objeto ao
endpoint configurado. O parser do teste salva o texto pelo telefone informado;
não resolve usuários sem telefone por BSUID, nem usa o ID ou horário do evento
para deduplicar ou ordenar mensagens.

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
- Em PostgreSQL, cada stream consulta a outbox aproximadamente uma vez por
  segundo quando ocioso (cerca de 60 consultas por minuto por stream). A tela
  do CRM no desktop pode ter dois streams (lista e conversa). Custo e
  comportamento serverless não foram medidos; para carga maior, avaliar
  retenção da outbox e fan-out compartilhado.
- Conexões novas partem do último ID já gravado. Não há replay por
  `Last-Event-ID` nem garantia de entrega exatamente uma vez; a leitura na
  abertura/reconexão recupera o estado atual. No PGlite, SSE é de um processo.
- A escrita de eventos no PostgreSQL usa um advisory lock curto antes de
  alocar o ID. Todos os escritores devem usar o mesmo adapter, com cache da
  sequência em 1. O índice novo pode bloquear escritas enquanto é criado;
  planeje a aplicação da migração com o responsável pelo banco.
- Sem validação de assinatura do webhook: com a Meta de verdade, validar o
  `X-Hub-Signature-256` e usar `WHATSAPP_VERIFY_TOKEN` próprio.
- O simulador só envia texto; o webhook real também traz imagem, áudio etc.
