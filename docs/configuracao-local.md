# Configuração local

Para publicar, siga o [plano de implantação da API](implantacao-api.md). O comportamento atual está em [regras do sistema](regras-do-sistema.md), e as requisições estão documentadas no [contrato da API](api-geracao.md).

## Requisitos

- Node.js 22 e npm;
- PostgreSQL com banco e usuário próprios para a aplicação;
- chave OpenAI para geração real;
- Docker e Compose apenas para executar a opção de container.

O CI usa PostgreSQL 15. Migração e transações também foram exercitadas localmente em PostgreSQL 18.6. A execução da imagem não foi comprovada neste ambiente porque o Docker estava indisponível.

## Preparar configuração e banco

```bash
npm ci
cp server/.env.example server/.env.local
```

Edite `server/.env.local`, ignorado pelo Git, com a conexão de banco e a chave do provedor. Os comandos do backend leem esse arquivo automaticamente. Não coloque valores privados na configuração do frontend.

| Variável                        | Uso                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                  | Obrigatória no backend; URL PostgreSQL com as credenciais da aplicação. Use TLS e verificação do certificado na conexão remota.                              |
| `OPENAI_API_KEY`                | Obrigatória para iniciar a API; chave privada usada apenas no servidor.                                                                                      |
| `APP_ORIGIN`                    | Origem exata do frontend. Em desenvolvimento, o exemplo usa `http://localhost:5173`. Obrigatória em produção; não pode conter caminho, query ou credenciais. |
| `GLOBAL_DAILY_GENERATION_LIMIT` | Teto global diário de admissões, padrão 100; exige inteiro positivo. É um limite de quantidade, não um orçamento monetário.                                  |
| `PORT`                          | Porta do backend, padrão 3001.                                                                                                                               |
| `HOST`                          | Interface de escuta. O exemplo local usa `127.0.0.1`; o container usa `0.0.0.0`.                                                                             |
| `TRUST_PROXY_HOPS`              | Padrão 0. Só aumentar com proxy conhecido e sem acesso externo que o contorne.                                                                               |
| `AUTH_SECRET`                   | Segredo privado opcional para assinar desafios captcha. Defina um valor aleatório e estável em produção.                                                     |
| `PASSWORD_RESET_DELIVERY_URL`   | Webhook privado que entrega o link de recuperação; obrigatório em produção e opcional em desenvolvimento.                                                     |
| `PASSWORD_RESET_DELIVERY_SECRET`| Token privado opcional enviado como bearer ao webhook de recuperação.                                                                                         |

A configuração pública do frontend está em `.env.example`; copie para `.env.local` apenas se precisar alterá-la. Variáveis `VITE_*` são incorporadas ao bundle e podem ser lidas por qualquer visitante.

| Variável pública                 | Valor usual                   |
| -------------------------------- | ----------------------------- |
| `VITE_APP_NAME`                  | `Lamarr`.                     |
| `VITE_TRAIL_GENERATION_ENDPOINT` | `/api/generate-trail`.        |
| `VITE_TRAIL_DEMO`                | `false` para usar a API real. |

Com o PostgreSQL acessível, aplique o schema:

```bash
npm run db:migrate
```

O comando compila o servidor e aplica todas as migrações numa transação. Pode ser repetido sem apagar registros. A segunda migração cria contas, sessões e biblioteca permanente; ela não importa dados de outro banco.

## Desenvolvimento com API real

No primeiro terminal:

```bash
npm run dev:api
```

No segundo:

```bash
npm run dev
```

Abra `http://localhost:5173`. Vite encaminha `/api` a `http://127.0.0.1:3001`. A API exige que a origem de geração corresponda a `APP_ORIGIN`; `localhost` e `127.0.0.1` são origens diferentes. Se abrir o frontend com outro host/porta, atualize essa configuração.

`dev:api` compila o backend uma vez e inicia Node em watch sobre os arquivos compilados. Após alterar código TypeScript do servidor, reexecute o comando ou rode `npm run build:server` em outro terminal para atualizar `lib/`.

A rota `GET /api/health` consulta o banco e retorna 200 quando ele responde. Health não verifica schema, credencial OpenAI, saldo, modelo ou qualidade de uma trilha. A prova de geração real exige completar o fluxo e obter um resultado do provedor.

A geração de visitantes mantém cinco tentativas por IP/dia UTC e teto global de 100 admissões/dia por padrão. Cadastro, login, recuperação, logout e biblioteca usam cookie de sessão HTTP-only; requisições com `Authorization` continuam rejeitadas pela rota de geração porque não há bearer token confiável.

## Execução com Docker Compose

O Compose usa credenciais locais descartáveis para o PostgreSQL de desenvolvimento. Não reutilize essas credenciais em um ambiente público. Ele recebe variáveis do processo ou de um arquivo indicado em `--env-file`; não carrega automaticamente `server/.env.local`.

Crie um arquivo privado `compose.env.local`, ignorado pelo Git, com `OPENAI_API_KEY` e eventuais ajustes de `APP_ORIGIN`, `APP_PORT` e `DATABASE_URL`. Não inclua esse arquivo no controle de versão. Para o banco do próprio Compose, a conexão usa o host `postgres`, não `127.0.0.1` de dentro do container. Os valores padrão da conexão já correspondem ao serviço local.

Execute:

```bash
docker compose --env-file compose.env.local up -d postgres
docker compose --env-file compose.env.local run --rm migrate
docker compose --env-file compose.env.local up -d --build app
```

Abra `http://localhost:3001`, ou a porta configurada em `APP_PORT`. A aplicação entrega o build Vue e a API na mesma origem. As portas publicadas pelo Compose ficam em loopback por padrão. O PostgreSQL usa volume persistente; não remova esse volume se precisar manter os dados.

A migração é manual. O serviço `migrate` executa `node lib/server/migrate.js`, pois a imagem de runtime não inclui o compilador TypeScript. Se uma migração falhar, não trate health 200 como confirmação de que o schema ficou pronto.

## Build e execução sem container

```bash
npm run build
NODE_ENV=production npm start
```

Antes de iniciar, ajuste `APP_ORIGIN` para a origem pública real do site. O backend serve `dist/` e `/api` na porta configurada. A publicação HTTPS e a topologia de proxy devem seguir o plano de implantação; `TRUST_PROXY_HOPS=0` é a opção para tráfego direto.

O modo de demonstração não está disponível no build de produção. Para uma demonstração sintética somente em desenvolvimento:

```bash
VITE_TRAIL_DEMO=true VITE_TRAIL_GENERATION_ENDPOINT= npm run dev
```

Esse modo não chama o banco nem o provedor e não serve como evidência de funcionamento da IA real.

## Verificação

O gate unificado é:

```bash
scripts/quality.sh
```

Também estão disponíveis:

```bash
npm run format:check
npm run lint
npm run typecheck
npm run build
npm run test:unit
```

Para os testes de navegador em modo sintético, sem chave privada:

```bash
VITE_TRAIL_DEMO=true VITE_TRAIL_GENERATION_ENDPOINT= npm run test:e2e
```

Com `TEST_DATABASE_URL` apontando para um banco PostgreSQL dedicado, execute:

```bash
npm run test:database
```

A suíte aplica a migração, cria identidades aleatórias e remove seus próprios registros. Ela testa concorrência, cotas, replay, JSONB e rollback. Não use a conexão de produção.

O CI também executa `scripts/verify-container.sh` em Linux com PostgreSQL de teste. Esse script constrói a imagem, aplica a migração e verifica health e frontend. Ele usa uma chave placeholder somente para iniciar o processo; não solicita geração de IA.

## Retenção e limpeza

As cotas mudam de janela no início do dia UTC. A expiração física usa `expires_at` calculado para o dia da reserva + dois dias, e depende de executar periodicamente:

```bash
npm run db:cleanup
```

No container em execução:

```bash
docker compose --env-file compose.env.local exec app node lib/server/cleanup.js
```

Agende externamente uma execução diária com a conexão privada do banco. A limpeza apaga cotas vencidas e pedidos associados por cascade. O código não instala cron nem serviço de agendamento automaticamente.

## Diagnóstico de indisponibilidade

- Confirme que o backend está iniciado; `npm run dev` sozinho sobe apenas Vite.
- Verifique `DATABASE_URL`, conectividade, permissões e migração do banco.
- Verifique a disponibilidade de `OPENAI_API_KEY` apenas no servidor e se a conta permite usar o modelo configurado.
- Compare a origem aberta no navegador com `APP_ORIGIN`; origem diferente recebe 403 na geração.
- Verifique se a cota por IP ou o teto global diário foi atingido; nesse caso a API responde 429.
- Mantenha `TRUST_PROXY_HOPS=0` sem proxy confiável; um proxy mal configurado pode concentrar todas as tentativas no mesmo IP.

Não publique credenciais ou corpos com dados pessoais ao investigar logs. Testes com provedor simulado não confirmam a chave, o saldo ou a latência da chamada real. O smoke de geração não substitui o fluxo de cadastro e biblioteca, que exige exercitar as rotas de conta com um banco migrado.
