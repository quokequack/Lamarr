# Regras do sistema Lamarr

Referência consolidada em 28/11/2026. O vocabulário está em [CONTEXT.md](../CONTEXT.md).
Este documento descreve o comportamento encontrado no código e identifica requisitos futuros.
“Implementado” indica código disponível; não comprova uma implantação operacional em nuvem.
A publicação depende do [plano de implantação](implantacao-api.md).

## Escopo e acesso

| ID    | Regra                                                                                                    | Situação e referência                                                                                                                    |
| ----- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| RN-01 | Um visitante pode preencher o questionário, gerar, regenerar, visualizar e baixar a trilha sem cadastro. | Fluxo implementado; geração real depende da API configurada. [Rotas](../src/router/Rotas.ts), [NovaTrilha](../src/views/NovaTrilha.vue). |
| RN-02 | `/`, `/login`, `/cadastro`, `/trilhas/nova` e `/trilhas/resultado/:trailId` são rotas públicas.          | Implementado. O resultado é procurado na sessão do navegador.                                                                            |
| RN-03 | `/trilhas` requer estado autenticado; visitantes são enviados a `/login?redirect=...`.                   | Guarda de frontend implementada em [router](../src/router/index.ts). Não substitui autorização no servidor.                              |
| RN-04 | Uma rota desconhecida mostra a página de resultado não encontrado e permite voltar ao site.              | Implementado.                                                                                                                            |
| RN-05 | Cadastro/login completos e recuperação de dados da conta devem permitir acesso posterior às trilhas.     | Implementado em `/api/auth/*`, com senha derivada por `scrypt`, captcha, cookie de sessão e restauração pelo endpoint de sessão.         |

## Questionário: objetivo e disponibilidade

A primeira etapa pede os campos abaixo. As regras locais estão em
[questionnaire.ts](../src/domain/questionnaire.ts), e os limites recebidos pela API em
[trailSchema.ts](../src/domain/trailSchema.ts). O schema do servidor é a barreira final.

| Campo                  | Regra atual                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nome                   | Obrigatório, sem aceitar apenas espaços.                                                                                                                                 |
| Email                  | Obrigatório e com formato válido. A UI usa validação simples; o servidor usa o schema de email. Informar email não autentica a pessoa.                                   |
| Assunto                | Obrigatório, sem aceitar apenas espaços.                                                                                                                                 |
| Nível atual            | Uma opção: `never`, `exposed`, `beginner`, `frequent` — nunca teve contato, viu algo, iniciante, estuda com frequência.                                                  |
| Resultado esperado     | Uma opção: `beginner`, `deepen`, `specialize`, `fun`, `undecided`.                                                                                                       |
| Prazo                  | Quantidade positiva a partir de 1 e unidade `days`, `weeks` ou `months`. O servidor exige inteiro de 1 a 365 unidades; o validador local não aplica todos esses limites. |
| Data inicial           | Data válida `YYYY-MM-DD`, sem estar no passado. A comparação de “hoje” usa a data UTC do processo.                                                                       |
| Dias por semana        | De 1 a 7. A API exige inteiro. Não são escolhidos dias específicos da semana.                                                                                            |
| Horas por dia          | De 0,5 a 12, inclusive; admite frações.                                                                                                                                  |
| Recursos disponíveis   | Pelo menos um: livros, celular, computador, tablet ou outro. A opção “outro” exige descrição na UI, enviada como `Outro: descrição`. A API aceita de 1 a 20 textos.      |
| Formato                | `practical`, `theoretical`, `balanced`: prática, teoria ou equilíbrio.                                                                                                   |
| Tentativas anteriores  | Resposta booleana obrigatória.                                                                                                                                           |
| Orçamento de materiais | `free`, `paid`, `both`: gratuitos, pagos ou ambos. Não representa cobrança pelo Lamarr.                                                                                  |

RN-06: campos de texto que usam o schema compartilhado têm de 1 a 4.000 caracteres após remover espaços nas pontas. A UI não aplica todos os tetos do servidor.

RN-07: o nível de destino é derivado na preparação do questionário:

| Resultado esperado           | Nível de destino               |
| ---------------------------- | ------------------------------ |
| Começar do zero (`beginner`) | Iniciante (`beginner`)         |
| Aprofundar (`deepen`)        | Intermediário (`intermediate`) |
| Especializar (`specialize`)  | Avançado (`advanced`)          |
| Diversão (`fun`)             | Iniciante (`beginner`)         |
| Indeciso (`undecided`)       | Iniciante (`beginner`)         |

A API valida as opções, mas ainda não recalcula essa correspondência ao receber uma chamada direta.

RN-08: a data final é a data inicial mais o prazo. Semanas equivalem a sete dias;
meses usam o calendário e ajustam o dia para o último dia válido do mês de destino.
Exemplo: 31 de janeiro + 1 mês termina no último dia de fevereiro.

RN-09: a carga estimada segue `(dias do período / 7) × dias de estudo por semana × horas por dia`,
arredondada para uma casa decimal. Exemplo: 4 semanas, 3 dias/semana e 2 horas/dia = 24 horas.
O servidor recalcula data final e carga, sem confiar nesses cálculos enviados pelo cliente.
O schema recebido ainda exige data final válida e carga positiva até 150.000 horas antes do recálculo.
O código usa datas locais em parte do cálculo e UTC na serialização; a equivalência entre fusos deve ser testada antes da publicação.

## Questionário: preferências

| Campo       | Regra atual na interface                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organização | Anotações simples, mapas mentais, flashcards, software de organização, listas ou outro. “Outro” exige descrição.                                              |
| Música      | Resposta sim/não obrigatória; “sim” exige tipo de música.                                                                                                     |
| Métodos     | Pelo menos um entre leitura, escuta, observação, prática, escrita ou outro. “Outro” exige descrição. A API limita o array a 6 itens, sem verificar unicidade. |
| Horário     | Manhã, tarde, noite ou madrugada (`morning`, `afternoon`, `evening`, `night`).                                                                                |
| Projeto     | Lógica/dados, criatividade, resultados práticos ou outro. “Outro” exige descrição.                                                                            |

RN-10: as descrições condicionais são obrigatórias quando a opção correspondente
está selecionada. O mapper omite descrições inativas e o schema normaliza textos
opcionais vazios para ausência; as dependências são verificadas também no servidor.
Os testes montam os dois formulários para validar o payload produzido pela UI.

## Revisão, rascunho e reinício

| ID    | Regra atual                                                                                                                                                |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RN-11 | As etapas são objetivos/disponibilidade, preferências e revisão. Não se avança por um formulário inválido. Mudar de etapa leva a tela ao topo e mantém o foco no título da etapa. |
| RN-12 | A revisão apresenta respostas, data final estimada e carga disponível; é possível voltar e editar.                                                         |
| RN-13 | Confirmar a revisão habilita o botão principal de geração. Alterar respostas invalida a confirmação. A API não recebe nem exige uma flag de confirmação.   |
| RN-14 | O rascunho sobrevive a recarregar a aba por meio de `sessionStorage`, na chave `lamarr:questionnaire-draft`. Não há sincronização entre dispositivos/abas. |
| RN-15 | “Recomeçar questionário” remove respostas e confirmação. Não remove os resultados já gerados.                                                              |
| RN-16 | Falha ao gravar no armazenamento do navegador não interrompe o uso em memória; nesse caso não se garante recuperação após reload.                          |

Referências: [store do questionário](../src/stores/questionnaire.ts) e
[revisão](../src/components/questionnaire/QuestionnaireReview.vue).

No cadastro, frontend e API compartilham o schema de
[validação de cadastro](../src/domain/registration.ts): email válido até 320 caracteres,
senha de 10 a 200 caracteres, confirmação igual e captcha obrigatório. A tela aponta
os campos inválidos antes de enviar e preserva o desafio quando a correção é local.
Enquanto o captcha está indisponível ou o cadastro está em andamento, o envio fica
bloqueado. Uma trilha inválida recebida pela API é informada sem descartar o resultado
ou as respostas da sessão.

## Geração real e qualidade da trilha

RN-17: a geração real acontece no servidor com OpenAI, atualmente `gpt-4o-mini`,
saída JSON estruturada, prompt `trail-v1.1.0`, schema `trail-schema-v1` e teto de 12.000 tokens de saída.
Nome e email em `learner` são removidos antes de enviar o questionário ao provedor.
Os demais campos livres continuam sendo conteúdo fornecido pela pessoa; não há anonimização geral desses textos.

RN-18: o prompt pede adequação ao objetivo, nível inicial, recursos e preferências,
progressão de dificuldade e materiais de fontes oficiais. A validação automática garante estrutura e
restrições quantitativas; não comprova correção pedagógica, autoria, preço real ou disponibilidade dos links.

| ID    | Regra de aceitação automática do resultado                                                                                                                                               |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RN-19 | Título e resumo preenchidos; 1 a 12 módulos.                                                                                                                                             |
| RN-20 | Cada módulo tem identificação, título, descrição e nível válido; contém de 1 a 50 atividades.                                                                                            |
| RN-21 | Cada atividade tem identificação, título, descrição, duração positiva em minutos/horas, data válida, `completed=false` e 1 a 10 materiais.                                               |
| RN-22 | Cada material gerado tem identificação, título, tipo, autor, URL HTTP/HTTPS e indicador de gratuidade. Tipos: livro, vídeo, artigo, podcast, arquivo ou outro.                           |
| RN-23 | Todas as atividades ficam entre a data inicial e a final, inclusive.                                                                                                                     |
| RN-24 | A soma por data não ultrapassa horas/dia + 0,01 hora de tolerância; a soma total não ultrapassa carga estimada + 0,1 hora. Não é obrigatório preencher toda a carga disponível.          |
| RN-25 | Cada bloco de sete dias, contado desde a data inicial, tem no máximo a quantidade de datas distintas de estudo declarada. Não se trata de semana civil nem de janela deslizante.         |
| RN-26 | Níveis dos módulos não podem regredir; o último módulo precisa alcançar o nível de destino. Não há validação automática adicional do nível do primeiro módulo em relação ao nível atual. |
| RN-27 | Com orçamento `free`, todos os materiais precisam declarar `isFree=true`. `paid` e `both` não impõem exclusividade automática de materiais pagos.                                        |
| RN-28 | Recusa, resposta interrompida, JSON/schema inválido ou violação de regra impedem a entrega como trilha pronta. Não há reparo automático nem segunda chamada automática ao provedor.      |

Referências: [provedor](../server/generation.ts), [schema](../src/domain/trailSchema.ts)
e [regras de validação](../src/domain/trailValidation.ts). IDs são obrigatórios, mas sua unicidade interna ainda não é validada.

## Cotas, duplicidade e versões

| ID    | Regra atual                                                                                                                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RN-29 | A API exige JSON e origem correspondente a APP_ORIGIN quando configurada; chamadas cross-site são rejeitadas. Authorization recebe 401, pois autenticação de contas ainda não foi implementada.                                                               |
| RN-30 | Visitantes compartilham 5 tentativas por IP/dia UTC. Há também teto global padrão de 100 tentativas/dia, configurável por GLOBAL_DAILY_GENERATION_LIMIT. Trocar sessão não zera cotas. O limite de conta autenticada está previsto para implementação futura. |
| RN-31 | Só uma reserva admitida consome tentativa. Rejeições antes da reserva, duplicatas e resultados recuperados não consomem nova tentativa. Falhas após reservar consomem a tentativa.                                                                            |
| RN-32 | A identidade de visitante é armazenada como SHA-256 de ip:...; a cota global tem identidade interna própria. Hash é pseudonimização, não anonimato.                                                                                                           |
| RN-33 | Identidade + dia UTC + `requestId` identificam um pedido. Mesmo ID com mesma entrada e resultado pronto retorna o resultado salvo. Mesmo ID com entrada diferente, ou sem resultado pronto, retorna 409.                                                      |
| RN-34 | O UUID é persistido na sessão antes do envio. Retentativas com as mesmas respostas reutilizam o pedido, inclusive após reload; um resultado local pronto é reaproveitado sem HTTP. Respostas diferentes ou regeneração explícita a partir de outra trilha criam um pedido próprio. |
| RN-35 | Reserva usa transação com lock global antes do lock da identidade; as duas cotas incrementam apenas quando admitida nova tentativa. IA é chamada após commit. O deadline da reserva é 3s após obter conexão; lock 1s e statement 2,5s.                        |
| RN-36 | O backend atribui `generationVersion = tentativas admitidas naquele dia`; falhas deixam lacunas e a contagem reinicia diariamente. O número enviado pelo cliente é ignorado. Isso ainda não é uma versão permanente por objetivo/trilha.                      |

Controle de origem não autentica pessoas nem impede clientes automatizados de forjar o header. O teto global limita tentativas admitidas, não o valor exato de gastos. O IP vem da conexão; X-Forwarded-For é ignorado por padrão e só é usado com TRUST_PROXY_HOPS explicitamente configurado e uma rede de proxies confiáveis.
Detalhes HTTP estão em [contrato da API](api-geracao.md).

## Regeneração, estados e recuperação

RN-37: primeira geração e regeneração usam o mesmo workflow. Enquanto houver uma
operação em andamento no mesmo store, uma duplicata local é rejeitada. Na revisão,
o botão de gerar permanece visível, desabilitado e com indicador de carregamento.
Edição, confirmação e reinício também ficam bloqueados até a operação terminar.
HTTP 409 informa que o pedido já foi enviado; a retentativa consulta esse mesmo pedido,
sem criar outro UUID ou uma nova chamada ao provedor dentro da janela de idempotência.

RN-38: a regeneração usa o questionário atualmente disponível na sessão. Se as respostas
forem editadas depois de uma geração, ela usará as respostas editadas; não existe snapshot
imutável do questionário associado a cada resultado. Sem entrada válida não se regenera.

RN-39: cada nova geração bem-sucedida adiciona um resultado ao histórico da sessão.
Repetir uma operação concluída reaproveita o resultado sem duplicá-lo no histórico.
“Gerar novamente” identifica a operação pela trilha de origem, permitindo criar uma
nova versão sem repetir a regeneração dessa mesma origem após falha ou reload.
O resultado anterior é preservado. Na falha, continuam disponíveis as respostas e a trilha anterior.

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> generating: gerar
  generating --> ready: resultado válido e salvo
  generating --> error: falha
  ready --> generating: gerar novamente
  error --> generating: tentar novamente
```

RN-40: cliente dispara cancelamento após 60s; transporte HTTP limita operação a 55s;
o provedor tem prazo de 40s e recebe o sinal de cancelamento do transporte.
Cancelar uma chamada não garante interromper cobrança já iniciada pelo provedor.
Pool tem até cinco conexões por processo, espera de conexão até 5s, query até 3s,
statement até 2,5s, lock até 1s e descarte de conexão quando uma reserva expira.

RN-41: a UI mostra progresso e permite nova tentativa após erro. HTTP 429 recebe mensagem de
limite diário; cancelamento recebe mensagem de demora. Outros erros são normalmente apresentados
como indisponibilidade, preservando o questionário. Falhas de integração não são sucesso sintético.

## Resultado, PDF e continuidade para cadastro

| ID    | Regra atual                                                                                                                                                                                                                                                                      |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RN-42 | Resultado mostra título, resumo, período, carga, versão, módulos, atividades, materiais e duração de geração. Visitantes dependem do resultado na sessão; usuários autenticados também podem abrir uma trilha salva, que é consultada pelo identificador do registro no backend. |
| RN-43 | Resultados e últimas métricas do visitante são espelhados em `lamarr:generated-trails` no `sessionStorage`. O histórico permanente é recuperado por `/api/trails` e `/api/trails/:id` após restauração da sessão; uma URL não autenticada não expõe esse conteúdo.               |
| RN-44 | O PDF é gerado no navegador, sem conta. Inclui título, resumo, objetivo, período, carga, módulos, atividades, datas, durações e títulos/URLs dos materiais.                                                                                                                      |
| RN-45 | PDF usa texto selecionável, múltiplas páginas, 52 linhas por página, até 88 caracteres por linha e quebra de URLs longas. O formato atual remove acentos e substitui caracteres fora de ASCII; não preserva tipografia Unicode nem adiciona links clicáveis como anotações PDF.  |
| RN-46 | Autores, todos os campos de preferência e metadados de consumo não fazem parte da exportação atual.                                                                                                                                                                              |
| RN-47 | “Criar uma conta” registra a trilha pendente e abre `/cadastro?trailId=...`. O cadastro recebe a trilha, cria a conta e salva o resultado na mesma transação.                                                                                                                    |
| RN-48 | Login existente salva a trilha pendente em operação idempotente; cadastro e login usam sessão HTTP-only e todas as operações permanentes verificam o titular no backend.                                                                                                         |

Referências: [resultado](../src/views/ResultadoTrilha.vue), [PDF](../src/services/trailPdf.ts),
[store de trilhas](../src/stores/trails.ts) e [cadastro](../src/views/Cadastro.vue).

## Persistência, privacidade e operação

RN-49: PostgreSQL guarda tabelas compartilhadas `generation_quotas` e `generation_requests`, sem
`tenant_id`, e a biblioteca `saved_trails` com `owner_id`. O navegador não acessa o banco. O
resultado JSONB da geração é um registro operacional para idempotência; a biblioteca permanente
fica no registro autorizado de `saved_trails`.

RN-50: a cota é segregada por dia UTC. `expires_at` é calculado como dia da reserva + 2 dias
à meia-noite; não são necessariamente 48 horas após cada pedido. A remoção física depende de
uma limpeza diária externa, ainda não agendada no código. Apagar cotas vencidas remove pedidos por cascade.

RN-51: `/api/trails` lista com paginação previsível por `created_at DESC, id DESC`, `/api/trails/:id` consulta e exclui com `DELETE`. Todas as operações exigem sessão e filtram por `owner_id`; não há consulta pública nem atualização de trilhas.
A migração de contas registra o questionário de origem e metadados de geração como JSONB opcional, sem incluir senha ou token.

RN-52: `OPENAI_API_KEY` e `DATABASE_URL` ficam no servidor/armazenamento de segredos.
O frontend contém somente endpoint e configuração pública. Nenhuma senha ou chave privada deve usar `VITE_`.

RN-53: logs JSON correlacionam requestId, etapa, status e duração; consumo do
provedor usa o mesmo identificador, inclusive antes da validação do resultado.
Questionário e segredos não são registrados. Métricas agregadas de p95, custo e
alertas dependem de configuração da infraestrutura. A CLI `db:cleanup` remove
cotas expiradas; seu agendamento externo ainda precisa ser configurado.

RN-54: o modo sintético exige desenvolvimento e `VITE_TRAIL_DEMO=true`, com endpoint ausente.
Nunca é habilitado como fallback de produção. Ele não mede a qualidade nem o tempo de resposta da IA.

RN-55: conformidade LGPD, política de retenção aprovada, atendimento a exclusão de dados,
recuperação de conta e rotinas de backup precisam de implementação/validação próprias.
O código atual não comprova esses requisitos de produto.

## Cobertura de todos os requisitos funcionais originais

A numeração corresponde a [requisitos.md](modelagens/requisitos.md). As descrições antigas
são intenções do produto; não devem ser interpretadas como funcionalidades já implantadas.

| Requisito               | Situação atual                                                              | Regra para a evolução                                                                       |
| ----------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1. Gerar trilhas        | Código disponível, integração hospedada pendente.                           | Atender RN-06 a RN-41 e publicar conforme plano.                                            |
| 2. Armazenar trilhas    | Biblioteca permanente em PostgreSQL, com cópia temporária de sessão.        | `saved_trails` tem propriedade por usuário e metadados de origem.                           |
| 3. Cadastro             | Cadastro com captcha e preservação transacional da trilha pendente.         | Email único e senha derivada com salt.                                                      |
| 4. Login                | Login, logout, restauração de sessão e recuperação de senha.                | Sessão HTTP-only e autorização no backend.                                                  |
| 5. Histórico            | Dashboard consulta a biblioteca autenticada.                                | Paginação e ordenação por criação + UUID.                                                   |
| 6. PDF                  | Implementado com as limitações RN-44 a RN-46.                               | Validar legibilidade com conteúdo real; evolução Unicode pendente.                          |
| 7. Excluir trilhas      | Implementado no dashboard com confirmação.                                  | Exigir titular autenticado; exclusão em cascata com a conta.                                |
| 8. Feedback             | Não implementado.                                                           | Receber feedback ligado ao resultado; política de acesso/anonimato ainda não definida.      |
| 9. Ajustes por feedback | Não implementado.                                                           | Definir se gera nova versão ou edita a existente e como cobra cota.                         |
| 10. Envio por email     | Não implementado.                                                           | Definir destinatário verificado, consentimento, provedor e prevenção de abuso.              |
| 11. Editar trilha       | Não implementado; regenerar é outra operação.                               | Exigir titular; definir invariantes, conflito e histórico de alterações.                    |
| 12. Materiais           | Estrutura e exibição implementadas.                                         | Validar qualidade e procedência em amostra real; links não são verificados automaticamente. |
| 13. Níveis escalonados  | Não regressão e nível final validados.                                      | Validar coerência pedagógica e nível inicial com dados reais.                               |
| 14. Dashboard           | Página protegida, estados de carregamento/vazio/erro, paginação e exclusão. | Progresso persistente continua fora desta etapa.                                            |

## Requisitos de qualidade e limites das promessas

Acessibilidade, navegação por teclado, responsividade e feedback visual estão contemplados em
componentes e testes existentes, mas compatibilidade completa com todos os navegadores continua
sendo um objetivo de validação. Interface em português; internacionalização está prevista, sem catálogo i18n.

Carregamento inicial abaixo de 2 segundos, geração abaixo de 5 segundos e disponibilidade contínua
são metas de produto. Não há medições reais nem SLO que permitam prometê-las hoje.
Antes da publicação, medir separadamente cliente, API, provedor e banco, incluindo inicialização a frio.

## Fontes e manutenção

Os arquivos ligados acima são a evidência do comportamento implementado. Alterações em uma regra
precisam atualizar esta referência, o contrato HTTP quando aplicável e os testes na interface pública afetada.
Pendências de integração e operação ficam no [plano de implantação](implantacao-api.md).
