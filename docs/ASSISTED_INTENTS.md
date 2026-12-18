## Atualização v0.3.1: classificação pelo proxy Techify

Para novas configurações, o padrão é **Techify · Decisions**, com Decider Flash V1.2 pré-selecionado, mas a detecção continua desativada. Configurações salvas de Jev direto ou LLM JSON permanecem intactas, identificadas como legadas. Não há migração silenciosa de provedor nem envio de uma credencial ao outro.

Em Painel → Modelos e mídia → Ações por intenção (`/painel?aba=modelos-midia#intent-model`), selecione um dos cinco modelos confirmados do proxy Techify:
- `perplexity/pplx-decider-flash-v1.2` — Perplexity Decider Flash V1.2.
- `perplexity/pplx-decider-v1.2` — Perplexity Decider V1.2.
- `typesafe/jev-1.14` — TypeSafe Jev 1.14.
- `google/gemini-decision-1` — Google Gemini Decision 1.
- `openai/gpt-6-luna-decisions` — OpenAI GPT-6 Luna Decisions.

A credencial **Techify** existente nas Configurações do WhatsBot é reutilizada somente no proxy da instalação. Não precisa de segunda chave. Para esse provedor, o painel não permite alterar a URL; o destino vem de `LLM_API_BASE_URL` da instalação. Com o padrão `https://llm.techify.one/api/v1`, a classificação usa **POST `/api/alpha/decisions`**, nunca `/chat/completions`. São perguntas Choice/Noul estruturadas, não atendimento conversacional. Não são ativados extras de busca ou outras opções pagas.

`GET /api/intents/models` consulta o catálogo autenticado Techify com `output_modalities=decisions`. Só libera os IDs acima quando o catálogo também anuncia saída Decisions e endpoint compatível. A consulta GET não executa inferência. O cache é separado por credencial/destino, dura cinco minutos e não mantém disponibilidade vencida em caso de erro. Sem chave, rede, modelo ou contrato compatível, a interface explica o bloqueio; ativação e inferência falham fechadas, sem troca automática.

A listagem no catálogo confirma a presença anunciada, não uma inferência bem-sucedida em produção. Salvar a escolha não faz chamada paga. “Testar sem executar” chama o modelo salvo e pode consumir créditos; fica bloqueado enquanto houver seleção não salva. Depois de salvar, teste com um exemplo e revise os diagnósticos antes de ativar para contatos reais.

Preços só são exibidos quando retornados pelo catálogo, em USD/token. São metadados do catálogo, não promessa da cobrança final Techify; não há preço fixo inventado. A estimativa usa esses metadados quando válidos; se ausentes, a reserva conservadora de orçamento permanece estimativa, não cotação. Retenção/processamento de dados varia por fornecedor: revise os termos da Techify e do modelo escolhido antes de habilitar conversas sensíveis.

A API Alpha pode mudar. Resposta recusada, tipo inesperado, HTTP inválido e modelo removido não autorizam tarefa. IDs internos de opções são aliases neutros (`intent_0`, etc.), remapeados no backend: o sanitizador do proxy pode remover chaves como `cost`, e isso não pode apagar probabilidades de intenções com esses nomes.

Fontes oficiais: [contrato Decisions](https://openrouter.ai/docs/api/api-reference/alphadecisions/submit-a-decisions-request), [guia](https://openrouter.ai/docs/guides/features/decisions), [catálogo filtrado](https://openrouter.ai/api/v1/models?output_modalities=decisions). O código do proxy Techify foi inspecionado no repositório `Techify-one/llm-proxy`: encaminha o caminho/corpo, valida credencial Techify e substitui pela credencial upstream internamente. Isso não equivale a uma verificação de inferência no deployment. Não foi feita chamada paga nesta implementação.

---

# Modo assistido por intenções

## Decisão arquitetural

A implementação é **híbrida**: o core controla eventos, classificação, permissões, persistência, concorrência e ciclo de vida; plugins oferecem ferramentas e declarações de intenções. A tela administrativa também permite intenções personalizadas sem mudar código.

Alternativas avaliadas:

| Opção | Vantagem | Motivo da decisão |
| --- | --- | --- |
| Tudo no core | Controle uniforme | Exigiria alterar o core para cada integração; não adotada. |
| Tudo em plugin | Distribuição independente | Observação de mensagens, prioridade humana e exclusão mútua não podem depender de cada integração; não adotada. |
| Híbrida | Política central com integrações extensíveis | Adotada, reaproveitando handler, ferramentas, runner AGNO, painel, banco e migrações existentes. |

O classificador nunca recebe ferramentas executáveis. O executor reutiliza o provedor de IA configurado como planejador JSON, sem acesso nativo a ferramentas; um broker valida a allowlist e os parâmetros fixos antes de chamar executores de plugins. A arquitetura existente é por instalação/banco: não se deve compartilhar o mesmo banco entre tenants independentes. O isolamento de tarefas é por conversa dentro dessa instalação.

Arquivos centrais: `agent/intent_classifier.py`, `intent_config.py`, `intent_schema.py`, `intent_runtime.py`, `db/repositories/intent_repo.py`, `server/routes/intents.py`, `web/static/js/components/IntentsManager.js`. As tabelas são adicionadas por migração Alembic; não é necessário converter históricos existentes.

## Pesquisa e escolha do classificador

A referência **Jev da TypeSafe AI** foi confirmada em documentação oficial: [introdução](https://docs.typesafe.ai/introduction), [Choice](https://docs.typesafe.ai/primitives/choice), [confiança](https://docs.typesafe.ai/confidence). Não é um agente conversacional. A API `POST https://api.typesafe.ai/v1/systemone` usa Bearer token, modelo Jev e perguntas estruturadas. A integração usa `Choice` para escolher uma intenção e `Noul` para abstenção, combinando limiar individual e margem entre categorias. O executor continua separado.

| Alternativa | Avaliação |
| --- | --- |
| Jev | Classificação especializada com probabilidades e saída estruturada; adaptador padrão na v0.3.0, agora opção legada direta. O preço oficial consultado de US$0,042/milhão de tokens de entrada e saída gratuita serve apenas como estimativa, não garantia contratual. |
| LLM pequeno com JSON Schema | Flexível para contexto e português informal; adaptador alternativo compatível com Chat Completions. Custo, latência e qualidade variam por modelo. |
| Classificador local treinado / regras | Privacidade e custo marginal favoráveis; exigiria corpus rotulado PT-BR, manutenção de treinamento e avaliação que este projeto não possui. Não adotado como padrão. |

Não foi executado benchmark próprio de precisão em português, negação ou mensagens informais. Probabilidade/confiança do provedor não é garantia de acerto. A janela inclui mensagens do contato e do proprietário para reduzir pendências já resolvidas. Use testes representativos antes de habilitar, mantendo escopos restritos e aprovação humana. Não há fallback pago silencioso. A interface `Classifier.classify` permite trocar o adaptador sem mudar o orquestrador.

## Configuração e ativação

1. Atualize a instalação preservando o diretório de dados e fazendo backup antes da migração.
2. Abra engrenagem → **Intenções** (`/intents`) para cadastrar pedidos e suas ações. Escolha texto, ferramentas ou plugin, critérios, permissões e política de início.
3. Em **Painel → Modelos e mídia → Ações por intenção** (`/painel?aba=modelos-midia#intent-model`), escolha o modelo Techify Decisions e marque **Ativar detecção de intenções**. Configure antes a chave Techify e a IA executora. Senha do painel é opcional para intenções, mas recomendada para proteger o acesso. Salve pelo botão geral do Painel.
4. As opções avançadas incluem janela (10–50), timeout, taxa e orçamento estimado. Configurações de provedores legados podem continuar armazenadas, mas o painel usa Techify; não exponha nem reutilize credenciais entre provedores.
5. Teste classificação com uma conversa autorizada. A simulação não envia mensagens nem chama ferramentas, mas usa a API do classificador e pode custar crédito.
6. Os controles atuais são independentes: `intent_classifier.enabled` autoriza detecção e tarefas; `auto_reply` + a IA do contato autorizam o agente geral. Com os dois ligados para a conversa, o agente geral responde e a detecção nem classifica (`_intent_mode` em `server/routes/webhook.py`). A detecção cuida da conversa quando o agente geral ficaria em silêncio (global desligado ou IA do contato desligada) ou enquanto uma tarefa está respondendo. Para usar apenas intenções, ligue a detecção e mantenha o agente geral desligado.

Não há mais seletor de modos. `intent_mode` não é lido nem gravado pelo core e valores antigos no banco não têm efeito; eles não são migrados para uma autorização implícita. A função `detection_enabled(settings)` verifica exclusivamente `intent_classifier.enabled is True`. Ativação/desativação ocorre sem reinício. Credenciais de classificador legado continuam cifradas, somente escrita, sem retorno ao navegador.

Políticas de início: automática, confirmação do contato, aprovação do proprietário ou não executar. Por segurança, **operações de escrita exigem aprovação específica**, mesmo após início automático. O painel exibe ferramenta e argumentos exatos antes da aprovação. Leia destinatários, datas e efeitos antes de confirmar.

## Fluxo e prioridade humana

Mensagens elegíveis são classificadas fora do recebimento normal. Sem intenção elegível/confiança suficiente, silêncio. Um “oi” sem correspondência e sem tarefa ativa é apenas salvo: não cria tarefa, não envia resposta e não chama o agente geral. Falha no classificador também não dispara fallback. Esse contrato é coberto pelo webhook offline em `tests/test_auto_reply_gate.py`; ele não representa uma garantia de precisão semântica do fornecedor. Tarefa ativa recebe as respostas subsequentes, sem criar novo agente para cada resposta. Estados persistidos incluem `detected`, `validating`, `executing`, `waiting_owner`, `waiting_contact`, `paused`, `completed`, `cancelled`, `expired`, `transferred`, `failed`.

A IA da conversa tem só dois estados. Quando uma tarefa passa a responder (`executing`/`waiting_contact`) com a IA do contato desligada, `intent_repo._sync_contact_ai` liga `contacts.ai_enabled` na mesma transação e marca `ai_restore` no payload da tarefa; ao sair desses estados, desliga de novo **só** se foi a tarefa que ligou (IA ligada pelo dono continua ligada). A listagem e o detalhe de contatos ainda expõem `intent_ai_active`, `intent_ai_name`, `intent_ai_task_id`, `intent_ai_status`, também enviados pelo WS `contact_ai_toggled`; a lista e o cabeçalho mostram o selo comum **IA** / **IA OFF** (o antigo relógio "IA temporária" saiu). Notas internas `system_notice` registram a ativação e o encerramento, sem unread, sem contexto do modelo e sem WhatsApp. Respostas subsequentes (e-mail, opção) retomam a mesma tarefa. O eco de uma mensagem do próprio bot, identificado pelo ID persistido, não conta como intervenção humana, mesmo após repetição ou reinício.

Há lock local por conversa, unicidade persistida de tarefa ativa e deduplicação de eventos/operações. Conclusão libera a conversa para novas intenções. Resposta manual do proprietário transfere a tarefa para humano. Cancelamento, desativação e revogação de ferramentas impedem novas chamadas. Pausa não executa novas ações; aprovação retoma uma tarefa pausada dentro das mesmas permissões. Estados e resultados incertos após falha/reinício devem ser tratados conservadoramente, nunca repetindo escrita às cegas.

O agente é limitado ao objetivo cadastrado e a rodadas limitadas de planejamento. Ações sensíveis não ganham autorização a partir de texto recebido do contato. A aprovação de início não é aprovação genérica de todos os efeitos futuros.

## Exemplo: agendar reunião

Não há plugin nativo de calendário incluído por esta feature. Instale e configure uma integração real antes de habilitar `agendar_reuniao`. Defina `required_capabilities` como `calendar.availability` e `calendar.create`. Associe ferramenta de disponibilidade e de criação, com calendário fixado nos parâmetros quando possível.

Teste em contato autorizado: “Podemos marcar uma reunião amanhã?”. O executor deve consultar disponibilidade real, pedir/confirmar data, fuso e participantes, oferecer opções e interpretar a resposta no contexto. A criação fica pendente de aprovação específica no painel. Só confirme ao contato após resultado real da integração, incluindo link se fornecido. Sem integração, credenciais ou horário, a tarefa deve apontar configuração pendente/erro ou transferir para humano, nunca simular sucesso.

Teste também horário indisponível, alteração, cancelamento, resposta vaga, falha de API e intervenção manual. Simulação de classificação não é teste ponta a ponta de agendamento.

## Extensão por plugins

Veja `agent/PLUGIN_CREATOR.md`, seção “Intenções assistidas: contrato versão 1”. `plugin.yaml` pode declarar `intents` e metadados `intent_tools`. IDs usam prefixo do plugin. O registro inicial é sempre desabilitado. Ferramentas de outro plugin não podem ser declaradas por esse contrato; o administrador pode escolher ferramentas instaladas para sua intenção personalizada. Configurações administrativas persistem sem reinstalar plugins.

Metadados `effect: read|write` e `capability` identificam o tipo e capacidade. Ferramentas sem metadados são tratadas como escrita. Não marque efeitos mutáveis como leitura. O plugin é código confiável da instalação, não uma sandbox para software malicioso.

## Segurança e operação

- Proteja painel, banco e diretório de dados; a autorização segue a fronteira da instalação existente, não cria autenticação multi-tenant nova.
- Faça backup conjunto da configuração criptografada e da chave local `storages/intent.key` no diretório de dados (ou caminho configurado por `WHATSBOT_INTENT_KEY_FILE`). Sem essa chave, credenciais existentes não são recuperáveis. Não incluir chave, segredos ou backups em Git/releases. Restrinja acesso ao backup; cifre-o no armazenamento operacional.
- Contexto enviado ao classificador é limitado por janela e tamanho; não é resumo permanente. Provedores recebem esse texto: avalie retenção contratual, base legal e LGPD antes de habilitar conversas sensíveis.
- Auditoria registra decisões e resultados técnicos sem credenciais; contexto e resultados necessários à retomada continuam sendo dados privados no banco. Defina retenção/backup adequados à operação.
- Limites de taxa, timeout e circuito de falhas reduzem chamadas em erro. O orçamento é estimativo, não trava financeira garantida: preços variam e limite do provedor deve ser configurado também. O custo da IA executora é separado.
- Não existe garantia de exactly-once em serviços externos. Integrações devem implementar idempotência própria e reconciliação de resultado incerto; não repetir operações de escrita após timeout sem verificar o destino.

## Arquivos anexados à intenção

O editor permite anexar até 10 arquivos por intenção (`agent/intent_attachments.py`). Cada um tem um nome único na intenção (comparação sem acento nem maiúscula). As instruções citam o arquivo por `@Nome` (o nome pode ter espaços). O campo de instruções é o `MentionTextarea.js`: `@` no começo da linha ou depois de um caractere que não seja letra/número abre a lista (`mentionQuery`/`filterAttachments` em `intentsLogic.js`, testados em `tests/intents-logic.test.cjs`); a menção é reconhecida pelo nome anexado mais longo que casa (`scanMentions`), então `contato@x.com` e `@Menus` com um arquivo `Menu` não viram citação. Renomear um anexo reescreve as menções dele (`renameMentions`). `@palavra` sem arquivo é só um aviso no editor, porque pode ser um perfil citado de propósito. O formato antigo `[arquivo: nome]` continua aceito, e o backend recusa salvar quando uma citação com colchetes não corresponde a um anexo.

- **Armazenamento**: `storages/intent_files/<uuid><ext>` (ou `WHATSBOT_INTENT_FILES_DIR`). Fica fora de `statics/`, então não é servido pelo `/statics` aberto, não aparece na tela Arquivos e não é apagado por ela. Extensões ativas (`.html`, `.svg`, `.js`...) são gravadas como `.bin`. A definição guarda só `{id, name, kind, file_name, size}`; `kind` e `size` são recalculados do arquivo a cada salvamento.
- **Limpeza**: ao salvar ou excluir, os arquivos que a definição anterior tinha e que nenhuma intenção usa são apagados na hora (tarefas em andamento também deixam de oferecê-los); uploads de um editor aberto e não salvo são apagados depois de 24 h.
- **Executor**: o planner recebe `attachments: [{name, type}]` (sem id nem caminho) e pode responder `{"reply", "files": [nomes], "status"}`. O runtime resolve os nomes contra o snapshot da tarefa **e** a definição atual (arquivo removido deixa de ser oferecido). Nome desconhecido não envia nada: vira observação `files_not_available` com os nomes válidos, e o planner tenta de novo dentro do limite de rodadas. Cada arquivo é uma operação idempotente própria (`file:<hash>`), com as mesmas regras de resultado incerto do texto. O contexto da tarefa registra `[Arquivos enviados: ...]` para a IA não reenviar.
- **Envio** (`_send_intent_file` em `server/routes/webhook.py`): copia o arquivo para `statics/operator/` (é essa cópia que a conversa mostra e que o GOWA recebe), revalida a tarefa e a permissão de envio em grupo imediatamente antes, e chama `send_image` (JPG/PNG até 16 MB), `send_video` (MP4/MKV/AVI), `send_audio` ou `send_file` (o resto, com o nome original). Se o GOWA recusar a foto, o vídeo ou o áudio (erro HTTP da API, por exemplo formato ou falta do ffmpeg para a miniatura do vídeo), o mesmo arquivo vai uma vez como documento; erro de rede não tenta de novo. Passa pelo `gowa_client`, então o Sandbox recebe o arquivo como um cliente. Salva a mensagem `assistant` com `media_type`/`media_path`/`media_name`, emite `new_message` e `message.sent` (`source: "ai"`).
- **Fora do escopo**: o classificador nunca vê anexos; o conteúdo do arquivo não é lido pela IA; anexos não viajam no Importar/Exportar (a tabela `intents` também não).

## API administrativa

Todas seguem autenticação do painel e envelope `{ok, data}` ou erro:

- `GET /api/intents`, `POST /api/intents`
- `PUT /api/intents/{id}`, `DELETE /api/intents/{id}`
- `GET /api/intents/tools`
- `GET /api/intents/settings`, `PUT /api/intents/settings`: campo `enabled` booleano; não retorna seletor `mode` e rejeita esse parâmetro com HTTP 400. O painel atual salva pelo `PUT /api/config` com `intent_detection_enabled`.
- `POST /api/intents/test` com `{text, phone}`
- `POST /api/intents/files` (multipart `file`, até 50 MB): guarda um anexo e devolve `{id, name, kind, file_name, size}`; ele só passa a pertencer a uma intenção quando entra no `attachments` de um `POST`/`PUT`
- `GET /api/intents/files/{id}` (`?download=true`): serve o anexo ao editor com o mesmo `Content-Type` decidido por `file_manager.preview_mime` e `nosniff`
- `GET /api/intents/tasks` e `GET /api/intents/decisions` (últimas 200 decisões silenciosas)
- `POST /api/intents/tasks/{id}/{action}`: `pause`, `cancel`, `transfer`, `approve`

`api_key` é somente escrita; `clear_api_key: true` remove. Não envie segredos em URLs. A validação de escopos, ferramentas e argumentos é backend, não apenas formulário.

## Validação e limites conhecidos

Os testes automatizados usam provedores/integrações simulados para validar contratos sem enviar mensagens ou criar eventos reais. Resultados e comandos efetivamente executados devem constar na release; este documento não afirma integração real testada. Nenhuma precisão PT-BR foi medida com corpus rotulado. Não há integração de calendário pronta, renovação de credenciais de calendário ou garantia de entrega exactly-once incluída. O executor padrão é a IA da instalação; a presença de `agent_id` no contrato não representa seleção de agentes independentes nesta interface.

### Resultado externo incerto

Timeout não interrompe uma requisição que já chegou ao serviço externo. A tarefa conserva o bloqueio da conversa, inclusive após reinício, edição da intenção ou desativação do modo. A aprovação fica indisponível. Verifique a operação na integração e só então use Cancelar/Transferir confirmando a reconciliação. A API exige `reconciled: true` para liberar uma tarefa nesse estado. Nunca aprove novamente para tentar descobrir se uma operação ocorreu.

### Condições do fornecedor verificadas

A [política da TypeSafe](https://help.typesafe.ai/articles/5974925716) informa processamento nos EUA, sem treinamento sobre entradas/saídas. Retenção padrão não tem prazo fixo; Zero Data Retention é gratuito, mas requer ativação e confirmação na conta. [Preço oficial](https://help.typesafe.ai/articles/5187202169-how-much-does-jev-cost): US$0,042 por milhão de tokens de entrada, saída grátis, sem créditos gratuitos de teste. O fabricante trata contexto longo como experimental e [recomenda avaliações próprias](https://typesafe.ai/blog/jev-1-14). Esses termos não substituem avaliação de LGPD/retenção para a instalação.
