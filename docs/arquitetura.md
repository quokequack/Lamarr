# Arquitetura do Lamarr

Consulte o [plano de implantação](implantacao-api.md), as [regras do sistema](regras-do-sistema.md) e o [contrato HTTP](api-geracao.md) para limites, pendências e critérios de publicação.

## Backend e persistência

O backend é um servidor HTTP nativo do Node.js 22, com PostgreSQL para persistência operacional:

- `server/start.ts` lê a configuração, inicia o processo e trata seu encerramento;
- `server/http.ts` atende a API e os arquivos estáticos do build Vue em `dist/`;
- `server/index.ts` valida o pedido de geração e coordena reserva, provedor e gravação;
- `server/generation.ts` chama a OpenAI exclusivamente no servidor, sem expor a chave no navegador;
- `server/generationRepository.ts` implementa cotas, idempotência e resultados em PostgreSQL.
- `server/authRepository.ts` implementa usuários, sessões, recuperação de senha e trilhas salvas;
- `server/auth.ts` expõe autenticação, captcha e operações autorizadas da biblioteca.

Frontend e API compartilham uma origem na implantação: o próprio Node entrega `dist/` e atende `/api/generate-trail` e `/api/health`. No desenvolvimento, Vite usa a porta 5173 e encaminha `/api` ao backend na porta 3001. A adoção de PostgreSQL também substitui a referência a MongoDB no backlog #10; qualquer mudança de banco exige uma decisão arquitetural explícita.

O processo exige `DATABASE_URL` e `OPENAI_API_KEY`. Em produção exige também `APP_ORIGIN`, que deve corresponder à origem pública do site. As credenciais pertencem ao ambiente privado do servidor. Nenhum segredo de IA ou de banco pertence a `src/` ou a uma variável `VITE_*`.

## Identidade e proteção do acesso

A primeira experiência da API atende visitantes. Há cota de cinco tentativas por IP/dia UTC e teto global diário configurável, inicialmente 100 admissões. As reservas são transacionais no banco, incluindo o teto global compartilhado entre instâncias que usam o mesmo PostgreSQL.

O servidor valida a origem das chamadas de conta e geração e rejeita chamadas de outra origem. Sessões são tokens aleatórios em cookie `HttpOnly`, armazenados somente como hash em `auth_sessions`, com expiração de 30 dias. Senhas usam `scrypt` com salt; nenhum valor de senha é registrado em logs ou em tabelas de aplicação.

`TRUST_PROXY_HOPS=0` usa o endereço da conexão direta. Só se deve confiar em headers de encaminhamento depois de configurar um proxy conhecido e impedir acesso direto que contorne esse proxy. A exposição HTTPS, a topologia do proxy e os limites da infraestrutura precisam ser validados na implantação.

O cadastro e login restauram a sessão pelo endpoint `/api/auth/session`. Toda operação de trilha exige uma sessão válida e filtra por `owner_id`; uma trilha de outro usuário retorna como inexistente. O cadastro pode salvar atomicamente a trilha pendente, e o login a salva em uma operação idempotente separada. Em produção, `PASSWORD_RESET_DELIVERY_URL` é um webhook privado obrigatório que recebe o link de recuperação; o token nunca volta na resposta ao solicitante.

## Módulos

```text
src/
├── domain/       contratos e validação compartilhados com o servidor
├── stores/       estado de questionário, sessão e trilhas com Pinia
├── router/       rotas públicas e guarda da área de conta
├── services/     cliente HTTP, workflow de geração e exportação PDF
├── components/   apresentação e formulários
└── views/        páginas públicas e área de conta
server/
├── http.ts                    transporte HTTP e arquivos estáticos
├── index.ts                   operação de geração
├── generation.ts              adapter do provedor de IA
├── generationRepository.ts    admissão e resultados
├── auth.ts                    autenticação e biblioteca autorizada
├── authRepository.ts          contas, sessões, senha e trilhas salvas
├── database.ts                pool PostgreSQL
├── migrations/                schema do banco
└── cleanup.ts                 comando de remoção de registros vencidos
```

As views usam stores para estado e services para operações. Primeira geração e regeneração compartilham `src/services/trailGenerationWorkflow.ts`. Os contratos e as regras de validação em `domain` são compartilhados com o backend.

## Estados de geração

Uma geração pode estar `idle`, `generating`, `ready` ou `error`. O store guarda o estado da operação separado dos resultados prontos. Falhas preservam o questionário e a trilha anterior; uma regeneração bem-sucedida adiciona um resultado com outro ID.

O resultado do visitante continua no armazenamento da sessão até ser associado à conta. A biblioteca permanente fica em `saved_trails` com o questionário de origem e os metadados de geração opcionais; a API nunca expõe esse conteúdo sem verificar o titular.

## PostgreSQL e operação

`server/database.ts` cria um pool de até cinco conexões por processo usando `DATABASE_URL`. Há timeout de conexão, consultas e locks. O dimensionamento total depende da quantidade de processos ou containers; não existe escalabilidade automática configurada pelo código.

As migrações `001_generation.sql` e `002_accounts.sql` criam cotas, operações de geração, contas, sessões, tokens de recuperação e trilhas salvas. As consultas usam parâmetros, e a biblioteca usa `owner_id` em todas as operações de leitura e exclusão. O comando de migração aplica todos os arquivos SQL em ordem.

Os registros possuem expiração, mas sua remoção física depende de um agendamento externo para `npm run db:cleanup` ou para o entrypoint compilado de limpeza no container. Excluir cotas vencidas remove os pedidos associados por cascade. Não existe migração automática de dados de outro banco.

O Dockerfile prepara um runtime Node 22 com o backend compilado e o frontend. O Compose oferece PostgreSQL 15, aplicação e um serviço de migração manual. O volume do banco preserva dados entre reinícios; backup e recuperação precisam ser planejados conforme o ambiente de implantação.

Os testes de transações e migração já foram exercitados em PostgreSQL 18.6 local. O CI inclui PostgreSQL 15 e smoke de container; esses checks não equivalem a uma implantação hospedada. O build e a execução da imagem ainda precisam ser confirmados num ambiente com Docker disponível.
