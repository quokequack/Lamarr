<div align="center">
  <img src="./public/imgs/hedy.png" alt="Ilustração do Lamarr" />
</div>

# Lamarr

Trilhas de aprendizado personalizadas para quem quer aprender com o tempo que tem.

O Lamarr transforma um objetivo de estudo em uma sequência de módulos, atividades e materiais. A primeira experiência coleta o que a pessoa quer aprender, seu nível, sua rotina e suas preferências; a trilha é gerada e pode ser acompanhada ao longo do tempo.

## Base técnica

- Vue 3, TypeScript, Vite e Vue Router;
- Vuetify com tema baseado na identidade visual existente;
- Pinia para questionário, sessão e trilhas;
- Vitest e Playwright para testes;
- ESLint, Prettier e CI via GitHub Actions.

O backend usa HTTP nativo do Node.js 22 e PostgreSQL. O processo entrega a API e o build Vue na mesma origem; a OpenAI é chamada somente pelo servidor. A decisão e os limites do frontend estão documentados em [`docs/arquitetura.md`](docs/arquitetura.md). MongoDB (#10) não deve ser implementado sem uma nova decisão arquitetural.

## Desenvolvimento

```bash
npm ci
# Prepare server/.env.local e aplique o schema conforme a configuração local.
npm run dev:api
```

Em outro terminal, execute `npm run dev` e abra `http://localhost:5173`. Vite encaminha `/api` ao backend na porta 3001. Para executar tudo em containers, siga a opção Docker Compose em [`docs/configuracao-local.md`](docs/configuracao-local.md).

Para validar uma mudança, use `scripts/quality.sh` ou os comandos descritos em [`docs/configuracao-local.md`](docs/configuracao-local.md).

## Segurança de configuração

O frontend aceita apenas configuração pública com prefixo `VITE_`. Nenhuma chave privada de IA, token de backend ou credencial de banco pode ser incluída no bundle. Chamadas a provedores de IA passam exclusivamente pelo backend Node. A API exige `DATABASE_URL`, `OPENAI_API_KEY` e, em produção, `APP_ORIGIN`. Contas, sessões e biblioteca permanente usam as tabelas da segunda migração PostgreSQL.

## Documentação do sistema

- [Plano de implantação da API](docs/implantacao-api.md): correções prévias, homologação, configuração, aceite, operação e rollback.
- [Regras do sistema](docs/regras-do-sistema.md): regras atuais, limites e funcionalidades ainda previstas.
- [Contrato da API de geração](docs/api-geracao.md): origem, entrada, saída, erros e idempotência.
- [Vocabulário do domínio](CONTEXT.md): termos usados nas regras e no código.
- [Configuração local](docs/configuracao-local.md) e [arquitetura](docs/arquitetura.md).

## Documentação do produto

Requisitos, personas, jornadas, casos de uso e histórias estão em [`docs/modelagens`](docs/modelagens). Os contratos TypeScript compartilhados ficam em [`src/domain/learning.ts`](src/domain/learning.ts).
