# Implantação da API Node.js e PostgreSQL

Estado de implementação: 28/11/2026. A aplicação usa Node.js 22 com HTTP nativo,
PostgreSQL e OpenAI apenas no servidor. O frontend compilado é servido pela mesma
API; o banco é o único serviço de persistência. Não há dependência de plataforma
proprietária de autenticação ou hospedagem.

## Arquitetura de execução

```mermaid
flowchart LR
  U[Navegador] --> T[HTTPS / proxy confiável]
  T --> N[Node.js: frontend e API]
  N --> P[PostgreSQL]
  N --> O[OpenAI]
  N --> L[Logs JSON]
  J[Agendador externo autenticado] --> C[CLI de retenção]
  C --> P
```

Em desenvolvimento, Vite na porta 5173 encaminha `/api` ao Node na porta 3001.
Em produção, uma imagem contém frontend e backend da mesma revisão. HTTPS e o
encaminhamento externo são configurados no serviço de hospedagem escolhido.

A primeira entrega pública inclui visitantes e a biblioteca autenticada. A API não
aceita um header de autenticação como identidade de conta: todas as gerações atuais
estão sujeitas ao limite de visitante por IP, enquanto `/api/auth/*` e `/api/trails`
usam sessão HTTP-only.

## Situação dos itens do plano

| Item                             | Implementação local                                                                                                                                               | Validação ainda necessária                                                      |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| P0-01 — contrato dos formulários | O mapper omite descrições inativas; o schema normaliza vazios e exige descrições condicionais. Teste monta os dois formulários e valida o payload.                | Confirmar o fluxo no domínio publicado.                                         |
| P0-02 — timeouts                 | Provedor 40s, transporte HTTP 55s e cliente 60s. Pool com conexão até 5s, query 3s, statement 2,5s e lock 1s; reserva com deadline de 3s depois de obter conexão. | Medir latência real e confirmar que proxy/hospedagem têm prazo maior que 55s.   |
| P0-03 — CI                       | Node22, gate, build sem demo, testes PostgreSQL15 e E2E com demo explícita. Testes de banco não entram na coleta do Playwright.                                   | Executar o workflow remoto após revisão.                                        |
| P0-04 — banco                    | Driver PostgreSQL, migração repetível, testes de concorrência, rollback e expiração.                                                                              | Testar conexão/TLS e migração no banco de homologação escolhido.                |
| P0-05 — runtime                  | Startup valida ambiente; origem explícita em produção, limite global, confiança de proxy explícita e encerramento gracioso.                                       | Configurar domínio, HTTPS, rede e capacidade da hospedagem.                     |
| P0-06 — publicação coordenada    | Dockerfile compila frontend/backend juntos, runtime sem devDependencies e usuário sem privilégios. Compose e smoke de container no CI.                            | Build/execução da imagem no executor com Docker e ensaio de rollback hospedado. |
| P0-07 — IA real                  | Adapter estruturado com cancelamento, validação e logs de consumo por requestId.                                                                                  | Chave real, acesso ao modelo, geração paga controlada e revisão pedagógica.     |
| P0-08 — operação                 | Logs JSON com etapa, status, duração e consumo; cotas PostgreSQL por IP e global; CLI de expiração.                                                               | Configurar coleta de logs, alertas, orçamento e execução diária da CLI.         |

Implementação local não significa implantação concluída. Os testes com provedor
simulado não comprovam credenciais, qualidade de conteúdo ou latência da IA real.

## Ambientes e parâmetros

Separar homologação e produção por banco, credencial de IA, domínio e revisão da
imagem. A suíte de banco usa uma instância dedicada de testes.

| Variável                         | Uso                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                   | Conexão PostgreSQL privada no servidor; TLS com verificação de certificado para banco remoto.                                   |
| `OPENAI_API_KEY`                 | Chave privada do provedor, somente no ambiente do backend.                                                                      |
| `APP_ORIGIN`                     | Origem HTTP/HTTPS exata, sem caminho ou credenciais; obrigatória em produção. Ex.: `https://seu-dominio`.                       |
| `PORT` / `HOST`                  | Padrões 3001 e `0.0.0.0`; desenvolvimento pode restringir HOST a loopback.                                                      |
| `GLOBAL_DAILY_GENERATION_LIMIT`  | Inteiro entre 1 e 100.000, padrão 100 tentativas/dia UTC para toda a instalação que compartilha o banco.                        |
| `TRUST_PROXY_HOPS`               | 0 por padrão; ignora `X-Forwarded-For`. Aumentar somente para a cadeia conhecida de proxies e impedir acesso direto ao backend. |
| `VITE_TRAIL_GENERATION_ENDPOINT` | Público; `/api/generate-trail` na mesma origem.                                                                                 |
| `VITE_TRAIL_DEMO`                | `false` em produção; `true` só nos testes sintéticos, com endpoint vazio.                                                       |
| `TEST_DATABASE_URL`              | Conexão privada com banco dedicado de testes, nunca produção.                                                                   |

`server/.env.example` descreve as variáveis privadas sem valores reais.
`server/.env.local` é ignorado pelo Git e pelas regras de upload da imagem.
Injetar segredos pelo mecanismo seguro da hospedagem; não gravar valores na imagem,
no bundle, nos exemplos ou em artefatos de evidência.

## Desenvolvimento e verificações

1. Copiar `.env.example` para `.env.local` e `server/.env.example` para `server/.env.local`.
2. Preencher conexão de desenvolvimento, chave de IA e `APP_ORIGIN=http://localhost:5173`.
3. Aplicar a migração e iniciar a API; iniciar o Vite em outro terminal:

```bash
npm ci
npm run db:migrate
npm run dev:api
```

```bash
npm run dev
```

A API precisa estar em execução para a geração real. Para demo sem provedor,
habilitar `VITE_TRAIL_DEMO=true` e esvaziar o endpoint no ambiente de desenvolvimento.
O watch do comando `dev:api` observa o JavaScript compilado; após alterar TypeScript
do backend é necessário recompilar/reiniciar o comando.

Antes de publicar:

```bash
scripts/quality.sh
npm run test:database
npm run build
```

`test:database` exige `TEST_DATABASE_URL`. Os testes HTTP do gate abrem sockets
locais; um sandbox que proíba listeners precisa autorizar sua execução.
E2E sintético deve executar com `VITE_TRAIL_DEMO=true` e endpoint vazio.

## Container e migração

O Compose fornecido é uma base local: porta do banco e da API vinculadas a loopback,
banco com volume persistente e credenciais descartáveis de desenvolvimento.
Não reutilizar a senha de exemplo num serviço exposto.

```bash
docker compose up -d postgres
docker compose run --rm migrate
docker compose up -d --build app
```

A migração é explícita, não ocorre automaticamente em todo processo da API.
No container, executar `node lib/server/migrate.js`; o comando npm de migração
local inclui compilação e pressupõe ferramentas de desenvolvimento.

A imagem inclui `dist/`, `lib/` e as migrações; não inclui arquivos de ambiente nem
chaves privadas. O CI executa `scripts/verify-container.sh`: build, migração, health
e abertura do frontend, sem chamada de geração paga.

## Sequência de homologação e produção

1. Registrar provedor de hospedagem, região, domínio, PostgreSQL, capacidade e responsável.
2. Provisionar banco e usuário de backend; habilitar TLS e manter o banco fora da rede pública quando possível.
3. Configurar segredos e `APP_ORIGIN`; definir proxies confiáveis e teto global diário.
4. Construir imagem da revisão aprovada e identificá-la por digest/tag imutável.
5. Aplicar a migração uma vez no banco do ambiente. Não usar o banco de testes nesse passo.
6. Subir uma instância da API e validar `/api/health`, que consulta o banco sem chamar IA.
7. Configurar HTTPS e rota ao container; revisar a origem e a identidade do cliente atrás do proxy.
8. Executar a matriz de aceite abaixo e medir latência e consumo reais.
9. Promover a mesma revisão a produção, com configuração e credenciais próprias.
10. Monitorar o smoke inicial; manter a versão anterior disponível para recuperação.

Não há deploy hospedado confirmado nem destino escolhido registrado neste momento.

## Critérios de aceite

| Cenário                                                                      | Resultado obrigatório                                                                                                  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Formulários reais, opcionais preenchidos e não usados                        | API aceita entrada válida, rejeita dependências condicionais incompletas e entrega trilha válida.                      |
| Origem incorreta, ausente com APP_ORIGIN configurada ou navegação cross-site | 403 antes de reservar/chamar IA. Header de origem é prevenção de chamada entre sites; não autentica um bot ou usuário. |
| Content-Type, JSON ou tamanho inválido                                       | 415, 400 ou 413 antes do provedor.                                                                                     |
| Header Authorization arbitrário                                              | 401; não concede cota de conta.                                                                                        |
| Limites por IP e global                                                      | 429 sem chamada adicional ao provedor; transação mantém os limites sob concorrência.                                   |
| Pedido duplicado                                                             | Uma reserva; 409 em andamento; 200 com mesmo resultado após concluir, sem novo consumo de tentativa.                   |
| Falha de banco/provedor ou timeout                                           | Erro recuperável; respostas e resultado anterior preservados; etapa e duração identificáveis nos logs.                 |
| Cancelamento                                                                 | Sinal chega ao provedor; não prometer cancelamento de cobrança já iniciada.                                            |
| Resultado/PDF                                                                | Conteúdo real completo, sem perda da versão anterior; todas as páginas do PDF legíveis e texto selecionável.           |
| Cadastro                                                                     | Conta criada com captcha; a trilha pendente é salva na mesma transação.                                               |
| Retenção                                                                     | CLI remove cotas vencidas e pedidos por cascade; dados atuais permanecem.                                              |

Um health 200 prova conectividade básica do PostgreSQL, não prova migração, geração,
validade da chave ou qualidade pedagógica. O aceite funcional exige uma geração real.

## Logs, alertas e limpeza

A API emite eventos JSON de admissão, conclusão e falha com `requestId`, etapa,
status e duração; o provedor correlaciona tokens com o mesmo pedido. Não registrar
questionário, chave ou URL de banco. A infraestrutura deve capturar stdout/stderr.
O controle de origem não substitui uma proteção de borda contra tráfego volumétrico.

Configurar alertas de falha de conexão, 5xx, tempo próximo do deadline e consumo.
Definir orçamento de IA no provedor e o teto global de tentativas no servidor.
O limite diário conta tentativas admitidas, inclusive as que falham depois da reserva;
não é um limite exato de custo. A meta abaixo de cinco segundos depende de medição.

Agendar diariamente, com credencial de banco protegida:

```bash
npm run db:cleanup
```

No container, usar `node lib/server/cleanup.js`. A CLI executa exclusão de cotas
vencidas; a foreign key remove pedidos associados. O agendamento externo não é criado
pelo código e deve ter logs/alerta de falha. Definir política de retenção e backup
para cotas e sessões expiradas; a biblioteca permanece associada ao titular até exclusão explícita.

## Rollback e limites de validação

Guardar a revisão/digest da imagem saudável. Em falha, direcionar o tráfego para a
imagem anterior completa, preservando compatibilidade com a migração aditiva.
Não executar `DROP TABLE` como rollback. Na primeira publicação sem versão saudável,
interromper a liberação e apresentar indisponibilidade; não usar resultado sintético
para simular geração real.

Rotação de segredo exige reiniciar instâncias consumidoras e repetir smoke.
O pool tem no máximo cinco conexões por processo; multiplicar pelo número de réplicas
com margem para migrações, testes e substituição de instâncias.

Docker não estava disponível na máquina de implementação. Verificações locais em
PostgreSQL e HTTP não substituem o smoke do container no CI nem a implantação remota.
Fontes técnicas: [Node HTTP](https://nodejs.org/api/http.html),
[pool PostgreSQL](https://node-postgres.com/apis/pool) e
[timeouts PostgreSQL](https://node-postgres.com/apis/client).
