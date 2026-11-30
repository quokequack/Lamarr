# Contrato da API de geração

Estado do código em 28/11/2026. Implementação: [server/index.ts](../server/index.ts).
O endpoint ainda precisa de validação hospedada. Regras de produto:
[regras-do-sistema.md](regras-do-sistema.md). Procedimento de publicação:
[implantacao-api.md](implantacao-api.md).

## Transporte e controle de origem

`POST /api/generate-trail`, na mesma origem do frontend. O servidor Node.js serve
os arquivos compilados e a API. No desenvolvimento, Vite faz proxy de `/api` para
`http://127.0.0.1:3001`.

Enviar `Content-Type: application/json` e `Origin` igual a `APP_ORIGIN` quando essa
variável estiver configurada. Chamadas cross-site são rejeitadas. `Authorization`
é rejeitado com 401 nesta rota: a geração não usa bearer token como identidade. As
contas usam cookie de sessão nas rotas `/api/auth/*` e `/api/trails`; a geração atual
continua usando cota de visitante por IP da conexão ou cadeia de proxy confiável.
Não são necessários SDK web nem tokens de plataforma para gerar trilhas.

O transporte limita o corpo a 32.000 bytes, inclusive recebimento em chunks. A API
também valida tamanho antes de interpretar o questionário. O `requestId` vai no JSON,
sem header adicional de idempotência. Não há CORS aberto a outras origens.
O controle de origem protege o navegador contra chamadas entre sites, mas um cliente
HTTP automatizado pode fornecer esse header; as cotas no banco também são obrigatórias.

## Corpo da requisição

| Campo           | Contrato                                                                   |
| --------------- | -------------------------------------------------------------------------- |
| `requestId`     | UUID válido, obrigatório. Reutilizar ao buscar o mesmo pedido idempotente. |
| `promptVersion` | Exatamente `trail-v1.1.0`.                                                 |
| `schemaVersion` | Exatamente `trail-schema-v1`.                                              |
| `input`         | Questionário validado pelo schema compartilhado.                           |

O cliente atual também envia `generationVersion`; esse campo não é usado pelo
servidor. Campos extras não substituem os valores definidos no backend.
`availability.endDate` e `totalStudyHours` precisam ser estruturalmente válidos,
mas são recalculados antes da reserva.

Exemplo ilustrativo, sem token, segredo ou dados de usuário real. As datas precisam
ser futuras na execução. Os campos opcionais não usados são omitidos:

```json
{
  "requestId": "6cdfdd91-5746-4c66-b55b-780081d2b0d0",
  "promptVersion": "trail-v1.1.0",
  "schemaVersion": "trail-schema-v1",
  "input": {
    "learner": { "name": "Pessoa de teste", "email": "teste@example.com" },
    "objective": { "topic": "TypeScript", "outcome": "deepen", "targetLevel": "intermediate" },
    "currentLevel": "beginner",
    "expectedOutcome": "deepen",
    "duration": { "amount": 4, "unit": "weeks" },
    "availability": {
      "startDate": "2099-01-01",
      "endDate": "2099-01-29",
      "studyDaysPerWeek": 3,
      "dailyStudyHours": 2,
      "totalStudyHours": 24
    },
    "availableResources": ["computer"],
    "previousAttempts": true,
    "learningPreferences": {
      "format": "balanced",
      "budget": "free",
      "organizationMethod": "lists",
      "listensToMusic": false,
      "methods": ["practice", "reading"],
      "preferredPeriod": "evening",
      "projectPreference": "logic-and-data"
    }
  }
}
```

O schema completo está em [trailSchema.ts](../src/domain/trailSchema.ts).
Os campos condicionais são `organizationOther`, `musicType`, `methodOther` e
`projectOther`. Strings opcionais vazias são normalizadas para ausência. As dependências condicionais de organização, música, método e projeto são validadas também no servidor.

## Resposta de sucesso

HTTP **200**, tanto em nova geração concluída quanto em recuperação idempotente:

```ts
{
  trail: LearningTrail,
  metrics: {
    durationMs: number,
    provider: 'server',
    promptVersion: 'trail-v1.1.0',
    inputTokens: number,
    outputTokens: number
  }
}
```

`LearningTrail` está em [learning.ts](../src/domain/learning.ts); a estrutura entregue
precisa passar também pelo schema de saída e pelas regras quantitativas.
A API atribui UUID, datas de criação/atualização, objetivo, disponibilidade,
preferências e `status='ready'`; o modelo fornece título, resumo e módulos.

`durationMs` do resultado começa antes da reserva e termina antes da gravação final. O evento generation.completed mede também a gravação final.
Não representa toda a latência HTTP. O cliente registra outra duração, incluindo
preparação e rede, e recebe os contadores de tokens. A resposta recuperada mantém
as métricas da geração original. Consumo não é calculado a partir do tamanho do texto.

## Erros retornados

| HTTP | Corpo `error`                                    | Interpretação                                                         |
| ---- | ------------------------------------------------ | --------------------------------------------------------------------- |
| 400  | `invalid`, `invalid-json`, `past-date` ou `path` | Schema, JSON, data ou URL inválida.                                   |
| 401  | `unsupported-auth`                               | Authorization enviado à rota de geração; a identidade de conta usa cookie nas rotas próprias. |
| 403  | `origin`                                         | Origem ausente/incorreta ou requisição cross-site.                    |
| 405  | `method`                                         | Método não aceito pela rota.                                          |
| 409  | `limit-or-duplicate`                             | Mesmo requestId com entrada diferente ou pedido sem resultado pronto. |
| 413  | `size`                                           | Corpo acima de 32 KB.                                                 |
| 415  | `content-type`                                   | POST sem Content-Type JSON.                                           |
| 429  | `limit-or-duplicate`                             | Limite diário por IP ou global atingido.                              |
| 500  | `internal`                                       | Falha inesperada de transporte/arquivos, sem detalhes privados.       |
| 503  | `unavailable` ou `timeout`                       | Banco, provedor ou prazo da operação indisponível.                    |

HTTP 409/429 compartilham o corpo, mas têm consequências diferentes. A API não envia
Retry-After nem detalhes pessoais de validação. O frontend persiste o UUID antes do envio
e o reutiliza em retentativas com as mesmas respostas, inclusive após recarregar a aba.
HTTP 409 tem mensagem própria e não provoca retentativa automática. Um resultado já
disponível na sessão é reutilizado sem HTTP; regeneração explícita a partir de uma
trilha ou respostas diferentes criam outra operação, sujeita à cota e chamada de IA.
O prazo do transporte é 55s, provedor 40s, cliente 60s. O proxy de produção precisa
permitir que a API conclua seu tratamento antes de cortar a conexão.

## Idempotência e falhas parciais

A chave efetiva é hash da identidade por IP + dia UTC + requestId. O limite atual é 5 tentativas/IP/dia e há um teto global padrão de 100, configurável por `GLOBAL_DAILY_GENERATION_LIMIT`. Ambas as cotas são admitidas atomicamente; replay e rejeições não incrementam contadores. O fingerprint
considera a entrada normalizada pelo schema, após recálculo de disponibilidade.
A comparação atual depende de serialização JSON; não trata arrays reordenados como equivalentes.

- Mesma chave e fingerprint com resultado pronto: 200, sem chamar IA de novo.
- Mesma chave em andamento ou sem resultado após falha: 409.
- Mesma chave com outro fingerprint: 409.
- Novo UUID: nova tentativa sujeita à cota, mesmo com conteúdo igual.
- No dia UTC seguinte a chave pertence a outra janela; não recupera a operação do dia anterior.

A proteção persistida do frontend depende de `sessionStorage` disponível e vale para
a mesma sessão da aba. A garantia do backend continua limitada à identidade por IP
e ao dia UTC: trocar de IP ou repetir após a virada da janela pode admitir uma nova
chamada. Falhas definitivas depois da reserva não são reenviadas à IA com o mesmo UUID.

Não há fila, polling por GET, execução assíncrona ou recuperação automática de
operações presas. Se a IA responder e a gravação no PostgreSQL falhar, há possível consumo
sem resultado recuperável. Se o navegador abortar, o backend pode continuar e salvar.
O resultado operacional não tem endpoint público para listar/buscar pelo ID da trilha. Uma trilha salva na conta pode ser consultada em `/api/trails/:id` após autenticação.

## Superfície publicada

`GET /api/health` consulta o banco sem chamar IA. Retorna 200 `{ "status": "ready" }`
ou 503 `{ "status": "unavailable" }`. Não recebe credenciais do navegador nem comprova
a validade da chave de IA ou a presença de todas as migrações.

O servidor também serve o frontend compilado, com fallback de navegação SPA fora
de `/api`. Rotas desconhecidas de API e arquivos estáticos inexistentes retornam 404.
As APIs de cadastro, login, captcha, recuperação, biblioteca e exclusão estão documentadas no código de `server/auth.ts`. Edição, envio por email da trilha e feedback continuam fora deste escopo.
O smoke funcional exige uma trilha real válida; health sozinho não cumpre esse aceite.
