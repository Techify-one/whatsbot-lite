# Base oficial de ajuda do WhatsBot-Lite

Esta é a fonte principal para orientar quem usa o WhatsBot-Lite. Os links usam `{{base_url}}`, que é substituído automaticamente pelo domínio ou pelo endereço local aberto pela pessoa.

Ao responder:

- Dê uma orientação curta, em linguagem comum.
- Inclua somente o link mais específico para a ação solicitada.
- Não liste configurações que a pessoa não perguntou.
- Se esta base não cobrir a dúvida, consulte as referências do sistema antes de responder.
- Se a interface ou o comportamento encontrado nas referências divergir desta base, siga a versão atual do sistema e explique o caminho correto.

## Instalar no Android ou iPhone

Abra o [Whatsbot-lite]({{base_url}}/) pelo endereço HTTPS da sua instalação no navegador do celular. Ao entrar, o sistema oferece instalar o app (**Instalar agora**); se preferir, toque em **Agora não** e ele só volta a perguntar depois de 7 dias. Também é possível abrir a engrenagem no canto superior direito e escolher **Instalar no celular**. Se o app já estiver instalado, o aviso pede para abri-lo pelo ícone na tela inicial. Dentro do app instalado, e no computador, essa opção não aparece.

- **Android:** use o Chrome. Quando disponível, toque em **Instalar agora** e confirme no navegador. Também pode usar o menu do Chrome → **Instalar app** ou **Adicionar à tela inicial**.
- **iPhone/iPad:** abra no Safari, toque em **Compartilhar → Adicionar à Tela de Início**. Se houver a opção **Abrir como App da Web**, deixe ativada e toque em **Adicionar**.
- A opção **Fechar** sai do guia sem instalar. Cancelar o aviso do navegador mantém o painel funcionando normalmente.
- O endereço precisa ser acessível pelo celular e usar HTTPS válido. `localhost` no celular não abre o servidor do computador; HTTP com IP da rede local não oferece a instalação completa.
- O ícone abre o painel como aplicativo. É preciso internet e manter o servidor WhatsBot-Lite e a conexão WhatsApp funcionando. O bot não passa a rodar dentro do celular.
- Sem conexão, uma nova abertura mostra uma página genérica para tentar novamente. Conversas, mídias, credenciais e respostas da API não são guardadas no cache offline do PWA. O login existente continua usando o armazenamento do navegador e pode ser solicitado de novo ao instalar.
- Esta versão não adiciona notificações push com o aplicativo fechado. Para remover o ícone, use as opções do sistema do celular.

## Conversas e painel principal

### Filtrar conversas não lidas

Na [tela inicial de conversas]({{base_url}}/), clique no ícone de balão com um ponto, à direita do campo de pesquisa, para **mostrar só conversas não lidas**. Ao passar o mouse, aparece a dica do botão; quando ativo, ele fica destacado. O filtro inclui os indicadores de mensagens não lidas de clientes, da IA e de menções em grupos, e pode ser combinado com a pesquisa ou com a lista de arquivadas. Uma conversa que você abre com o filtro ligado **continua na lista mesmo depois de lida**, para você poder voltar nela e marcá-la como não lida de novo (botão direito sobre o contato → **Marcar como não lida**). Ela só sai da lista quando você desligar o filtro e ligá-lo outra vez; aí aparecem apenas as conversas que ainda estão não lidas. Clique novamente no ícone para mostrar todas. O filtro não apaga mensagens nem altera o histórico da conversa.

### Conversas do WhatsApp

Esta tela mostra as conversas, mensagens, contatos e o estado da conexão com o WhatsApp. É nela que a pessoa acompanha e responde os atendimentos.

O horário continua visível nas mensagens com mídia, sem precisar abrir o arquivo. Em fotos e figurinhas sem legenda, ele aparece sobre a imagem, no canto inferior direito; em áudios sem legenda, fica junto do reprodutor. Nas mensagens que você enviou, os indicadores de envio e leitura aparecem junto do horário. Não é preciso ativar nenhuma opção.

[Abrir conversas]({{base_url}}/)

### Ferramentas usadas pela IA na conversa

Quando a IA usa ferramentas durante o atendimento, elas aparecem na [conversa]({{base_url}}/) como botões pequenos, lado a lado, na ordem em que aconteceram e só com o nome da ferramenta. Clique em um botão para ver os detalhes daquela chamada, em um quadro logo abaixo; clicar em outro botão troca o conteúdo do quadro, e clicar no mesmo fecha. Nomes compridos aparecem cortados no botão e completos no detalhe. Esses botões aparecem só no painel: o cliente não os recebe.

### Contatos e localizações compartilhados

Nas [conversas do WhatsApp]({{base_url}}/), os contatos compartilhados aparecem em cartões com nome e telefone, em vez de um texto entre colchetes. Clique em **Conversar** para abrir o atendimento desse número. Se ele ainda não estiver cadastrado, aparece o mesmo aviso de segurança usado ao iniciar uma conversa nova; compartilhar um contato não cria um atendimento automaticamente. Números de outros países usam **Abrir no WhatsApp**. Quando a mensagem não traz telefone, o cartão informa isso e não oferece um botão de conversa. Cartões antigos que guardaram apenas os nomes de vários contatos continuam sem os telefones.

As localizações aparecem com um mapa, um marcador e o botão **Abrir no Google Maps**. O mapa usa o OpenStreetMap e precisa de conexão com esse serviço; mesmo se ele não carregar, o botão continua disponível. Quando há nome ou endereço do local, essas informações aparecem abaixo do mapa. Em **Localização ao vivo**, o painel mostra apenas a última posição recebida, sem acompanhar o deslocamento em tempo real. Mensagens antigas que não chegaram a ser recebidas pelo painel não são recuperadas automaticamente: peça para compartilhar a localização novamente.

### Selecionar todas as conversas de uma busca

Na [lista de conversas]({{base_url}}/), faça a busca desejada e aguarde o resultado. Abra o menu **⋮ → Selecionar conversas** e, no menu da seleção, escolha **Selecionar todas**. O contador inclui todas as conversas encontradas na busca atual, não apenas as que cabem na tela; uma busca com 1.000 resultados seleciona as 1.000 conversas.

Você pode desmarcar conversas individualmente antes de usar as ações em massa, como ativar ou desativar IA, fixar, marcar leitura, adicionar tags ou arquivar. **Limpar conversas selecionadas** desfaz a seleção. Ao mudar a busca ou alternar entre conversas e arquivadas, a seleção anterior é limpa para evitar ações sobre o resultado antigo. Enquanto a nova lista está carregando, aguarde antes de selecionar.

### Voltar para a lista de conversas

Em qualquer tela, clique na engrenagem no canto superior direito e escolha **Tela inicial**, o primeiro item do menu, para voltar à [lista de conversas]({{base_url}}/). Se houver uma conversa aberta, ela é fechada e a lista aparece de novo.

No app instalado no celular (WhatsBot na tela inicial do aparelho), o botão de voltar do celular e a setinha **←** no canto superior esquerdo fazem a mesma coisa: de dentro de uma conversa ou de uma tela como Configurações, Plugins ou Arquivos, voltam **uma vez** para a lista de conversas. Se o aplicativo foi aberto direto numa conversa (por exemplo, ao tocar numa notificação), voltar também leva à lista em vez de fechar o aplicativo. Com o painel de informações do contato aberto, voltar fecha só o painel. No app instalado, as mensagens também ocupam mais da largura da tela. No navegador comum nada disso muda.

### Ler mensagens antigas de uma conversa

Ao abrir uma conversa, o WhatsBot-Lite mostra primeiro as mensagens mais recentes, para que ela abra rápido mesmo quando o histórico tem milhares de mensagens. Nada é apagado: o histórico completo continua guardado.

- Para ver mensagens mais antigas, role a conversa para cima. O botão **Carregar mensagens anteriores** no topo faz o mesmo e mais mensagens aparecem sem você perder o lugar onde estava.
- Na [lista de conversas]({{base_url}}/), digite no campo de pesquisa para buscar sem diferenciar maiúsculas e acentos. Primeiro aparecem os **Contatos** encontrados pelo nome, nome do grupo, telefone ou tag. Abaixo, uma divisória com o título **Mensagens nas conversas** mostra os demais contatos que têm o texto pesquisado em alguma mensagem, com um trecho do resultado. Um contato não se repete nos dois grupos. Dentro de cada grupo, as conversas fixadas continuam primeiro, seguidas pelas mais recentes. A busca cobre todo o histórico, inclusive mensagens que ainda não apareceram na tela; ao clicar em um resultado do grupo de mensagens, a conversa abre direto na mensagem encontrada. Também funciona na lista de arquivadas e junto do filtro de não lidas.
- Dentro de um contato ou grupo aberto, clique na **lupinha** no cabeçalho, perto da engrenagem, para **Pesquisar nesta conversa**. A barra de pesquisa da lista lateral passa a buscar somente no histórico completo daquela conversa; o nome e a foto abaixo do campo indicam o contato pesquisado. Não abre uma caixa flutuante nem ocupa uma linha extra na conversa. Digite uma palavra ou frase, sem precisar se preocupar com maiúsculas e acentos, para encontrar também textos de transcrições e descrições. Os resultados substituem a lista de contatos e mostram trecho e data, dos mais recentes para os mais antigos. Clique em um resultado para ir à mensagem destacada e use **Mostrar mais** para ver outras ocorrências. No computador, os resultados ficam ao lado da conversa. No celular, tocar no resultado ou na seta de voltar mostra a conversa; tocar novamente na lupinha reabre a mesma pesquisa. No app instalado, o botão de voltar do celular também retorna da pesquisa à conversa. O **×** ao lado do contato pesquisado volta à busca geral e recupera o texto e os filtros que você usava antes.
- Se uma mensagem responde a outra bem antiga, clique na citação e a conversa vai até a mensagem original.
- Depois de saltar para uma mensagem antiga, aparece o botão **Ir para as mensagens mais recentes**. Ao enviar uma mensagem, a conversa volta sozinha ao final.
- Áudios e fotos de perfil só são baixados quando chegam perto da tela, então uma conversa longa não baixa tudo de uma vez.

O atalho de busca do navegador (Ctrl+F) só encontra o que já está carregado na tela. Para procurar em todo o histórico, use a busca do WhatsBot-Lite.

[Abrir conversas]({{base_url}}/)

### Atualizar o nome de um grupo

Mude o nome nas informações do grupo no **WhatsApp do celular**. Com o WhatsApp conectado, o novo nome aparece na [lista de conversas]({{base_url}}/) e no topo do grupo aberto. Em algumas instalações, a atualização pode levar cerca de um minuto. Se ainda aparecer o nome antigo, abra a conversa do grupo para consultar o WhatsApp novamente. Não é preciso mandar uma mensagem nem recriar a conversa: o histórico, as tags e as configurações do grupo são mantidos.

### Abrir a conversa de quem falou em um grupo

Dentro de um grupo, o nome de quem enviou cada mensagem aparece acima do texto. Quando o nome está em azul e fica sublinhado ao passar o mouse, clique nele para falar com essa pessoa em particular:

- Se a pessoa já é um contato, a conversa dela abre na hora.
- Se ainda não é, o WhatsBot-Lite mostra o aviso sobre os riscos de iniciar uma conversa por aqui. Confirme para criar o contato e abrir a conversa, ou peça para receber o link no seu próprio WhatsApp e começar pelo aplicativo oficial.

O nome só vira clicável para números do Brasil e depois que a lista de participantes do grupo terminar de carregar. Clicar não cria nenhum contato por si só.

[Abrir conversas]({{base_url}}/)

### Abas de configuração do painel

O painel separa as configurações em três abas:

- **Agente** reúne ativação da IA, instruções, contexto e comportamento das respostas. [Abrir aba Agente]({{base_url}}/painel?aba=agente)
- **Modelos e mídia** reúne chave de API, modelos, leitura de áudios, imagens e documentos e o download automático de arquivos. [Abrir aba Modelos e mídia]({{base_url}}/painel?aba=modelos-midia)
- **Sistema** reúne acesso, atualizações, importar e exportar pacotes, importar o histórico do WhatsApp, banco de dados e o motor do WhatsApp. [Abrir aba Sistema]({{base_url}}/painel?aba=sistema)

Cada opção abaixo tem um link direto. Ao abrir esse link, o WhatsBot-Lite seleciona a aba certa e leva a pessoa até a configuração.

### Ativar ou interromper respostas automáticas

Em **Painel → Agente → Automação**, marque ou desmarque **Ativar agente de IA para responder mensagens** e clique em **Salvar Configurações**. Quando estiver desmarcado, o agente não responde automaticamente, mesmo que a IA esteja ativa na conversa ou que **IA ativada por padrão para novos contatos** esteja marcada. As mensagens continuam chegando e sendo guardadas normalmente.

Para o agente responder, a ativação geral e a IA da conversa precisam estar ligadas. Se você desligar uma delas enquanto uma resposta está sendo preparada, ela não será enviada; se uma resposta dividida já começou, somente as partes ainda não enviadas serão interrompidas. Mensagens já entregues não são apagadas. A **detecção de intenções** tem ativação própria, em **Modelos e mídia → Ações por intenção**, e é independente desse interruptor do agente.

[Abrir respostas automáticas]({{base_url}}/painel?aba=agente#auto-reply)

### Escolher se novos contatos começam com IA

Em **Painel → Agente → Automação**, altere **IA ativada por padrão para novos contatos** e salve. Essa opção define somente como começam as conversas novas; não liga o agente geral nem altera contatos existentes. Por exemplo: com essa opção marcada e **Ativar agente de IA para responder mensagens** desmarcada, o contato novo começa com IA ativa, mas o agente não responde até você ligar a ativação geral. Cada conversa também pode ter sua IA desligada individualmente.

[Abrir IA para novos contatos]({{base_url}}/painel?aba=agente#default-ai)

### Respostas em grupos

Em **Painel → Agente → Automação**, escolha se a IA responde sempre, somente quando for mencionada ou nunca. A opção vale para grupos que estejam com a IA ativada.

[Abrir respostas em grupos]({{base_url}}/painel?aba=agente#groups)

### Religar a IA automaticamente na conversa

A IA fica desligada em uma conversa quando ela transfere o atendimento para uma pessoa, quando alguém a desliga na própria conversa ou quando novos contatos começam com a IA desligada. Em **Painel → Agente → Automação**, marque **Religar a IA automaticamente na conversa** para ela voltar sozinha. Por padrão essa opção vem desligada.

Passos comuns:

1. Marque **Religar a IA automaticamente na conversa**.
2. Em **Quando religar**, escolha uma das formas:
   - **Minutos sem mensagens**, **Horas sem mensagens** ou **Dias sem mensagens**: informe o tempo. A contagem começa na última mensagem do cliente ou do atendente. Se a IA foi desligada depois dessa mensagem, a contagem começa nesse momento. As respostas da própria IA não contam.
   - **Dias da semana e horário**: marque os dias e escolha a hora. Nesses dias, nesse horário, a IA volta nas conversas em que está desligada. O horário vale no fuso do navegador de quem salvou.
3. Em **Dono da última mensagem**, escolha **Cliente**, **Usuário/atendente** ou **Cliente ou atendente (qualquer um)**. A IA só volta nas conversas cuja última mensagem foi enviada por quem você escolheu. Esse filtro vale nas duas formas.
4. Clique em salvar.

Condições importantes:

- Ao religar uma conversa que foi transferida, a etiqueta **transferido_atendente** é removida.
- **Religar IA em grupos e mensagens arquivadas** vem desmarcado: grupos e conversas arquivadas continuam como estão. Se marcar, eles também são religados, mas nos grupos a IA ainda segue a opção **Resposta da IA em grupos**.
- A opção **Ativar agente de IA para responder mensagens** precisa estar ativa, senão o agente não responde mesmo com a IA da conversa religada.
- O contato usado para pedir a chave de acesso nunca é religado.

[Abrir religar a IA automaticamente]({{base_url}}/painel?aba=agente#ai-reactivation)

## IA, modelos e instruções

### Alterar as instruções, o prompt ou a personalidade do agente

Em **Painel → Agente → Comportamento da IA**, edite **Instruções** e salve. Esse texto define como a IA deve falar e agir nas conversas.

[Abrir instruções do agente]({{base_url}}/painel?aba=agente#prompt)

### Alterar a chave de API

Em **Painel → Modelos e mídia → API e Modelos**, altere a chave usada pelo serviço de IA e salve.

[Abrir chave de API]({{base_url}}/painel?aba=modelos-midia#api-key)

### Alterar o modelo de IA

Em **Painel → Modelos e mídia → API e Modelos**, escolha o modelo principal. Ele será usado nas respostas das conversas e no Chat.

[Abrir modelo de IA]({{base_url}}/painel?aba=modelos-midia#model)

### Alterar o modelo de melhoria

Em **Painel → Modelos e mídia → API e Modelos**, escolha o modelo usado para analisar respostas marcadas como incorretas. Se ficar vazio, o WhatsBot-Lite usa o modelo principal.

[Abrir modelo de melhoria]({{base_url}}/painel?aba=modelos-midia#improvement-model)

### Alterar quantas mensagens entram no contexto

Em **Painel → Agente → Comportamento**, altere **Mensagens de contexto**. Um número maior dá mais histórico à IA, mas pode aumentar o uso de tokens.

[Abrir mensagens de contexto]({{base_url}}/painel?aba=agente#context)

### Agrupar mensagens enviadas em sequência

Em **Painel → Agente → Comportamento**, altere o tempo de **Agrupamento de mensagens**. Durante esse intervalo, mensagens seguidas da mesma pessoa são reunidas antes da resposta.

[Abrir agrupamento de mensagens]({{base_url}}/painel?aba=agente#batch)

### Dividir uma resposta em várias mensagens

Em **Painel → Agente → Comportamento**, ative ou desative **Dividir respostas** e ajuste o intervalo entre as partes.

[Abrir divisão das respostas]({{base_url}}/painel?aba=agente#split-messages)

## Áudios, imagens e documentos

### Baixar um documento na conversa

Em [Conversas]({{base_url}}/contacts), abra a conversa e clique no nome do documento para baixá-lo com o nome original enviado, em vez do código interno do arquivo. Isso também vale para documentos antigos quando o nome ficou registrado na mensagem. Se o documento aparecer como não baixado, use primeiro **Baixar** no balão para recuperá-lo do WhatsApp; a recuperação depende de ele ainda estar disponível. Quando o WhatsApp não informou um nome, é usado o nome disponível do arquivo.

### Enviar vários arquivos de uma vez

Em [Conversas]({{base_url}}/contacts), abra a conversa e clique no clipe. Em **Documento** (qualquer tipo de arquivo, como áudio, vídeo, PDF ou planilha) ou em **Imagem**, você pode escolher quantos arquivos quiser de uma vez. Também dá para **arrastar os arquivos do computador e soltá-los sobre a conversa**: eles são anexados do mesmo jeito.

Antes de enviar, os arquivos aparecem numa lista. Use o **×** para tirar um deles, o **+** para adicionar mais e **Cancelar** para desistir. A legenda, se você escrever uma, vai só no primeiro arquivo. Ao clicar em **Enviar**, eles saem um após o outro. Se algum falhar, ele volta para a lista para você tentar de novo, sem reenviar os que já foram. Arrastar não funciona enquanto você grava um áudio ou em grupos em que você não pode enviar mensagens. Arquivos soltos que são fotos seguem como imagem; os demais seguem como documento.

### Parar ou configurar a leitura de documentos

Em **Painel → Modelos e mídia → API e Modelos**, desative **Ler documento** para o WhatsBot-Lite deixar de extrair o conteúdo de PDFs e outros documentos recebidos.

[Abrir leitura de documentos]({{base_url}}/painel?aba=modelos-midia#document-transcription)

### Parar ou configurar a descrição de imagens

Em **Painel → Modelos e mídia → API e Modelos**, desative **Descrever imagem** para a IA deixar de analisar automaticamente as imagens recebidas.

[Abrir descrição de imagens]({{base_url}}/painel?aba=modelos-midia#image-transcription)

### Configurar a transcrição de áudios recebidos

Em **Painel → Modelos e mídia → API e Modelos**, escolha o modo de **Transcrição de áudio**, onde ela aparece e, quando disponível, o texto colocado antes da transcrição.

[Abrir transcrição de áudio]({{base_url}}/painel?aba=modelos-midia#audio-transcription)

### Escolher quais arquivos recebidos o WhatsBot guarda

Em **Painel → Modelos e mídia → Download automático de mídia**, há uma tabela com áudios, fotos e figurinhas, vídeos e documentos. Para cada tipo, marque se o arquivo deve ser guardado nas **conversas individuais** e nos **grupos**, e clique em **Salvar configurações** no fim do painel. O padrão guarda só os áudios; fotos, figurinhas, vídeos e documentos não são guardados, o que poupa muito espaço, principalmente em grupos movimentados.

O que não for guardado continua aparecendo na conversa como “Foto não baixada” (ou Vídeo, Documento...), e a IA ainda descreve a imagem, lê o documento ou transcreve o áudio antes de o arquivo ser descartado, então o texto fica guardado. Esse texto aparece num cartão roxo **Transcrição privada**, que só você vê (o cliente nunca recebe): ele vem recolhido, numa linha só, e basta tocar nele para abrir ou fechar. Quem quiser ver o arquivo depois pode clicar em **Baixar** no balão: o WhatsBot tenta buscá-lo de novo no WhatsApp. Isso só funciona se o WhatsApp ainda tiver o arquivo; mensagens com mais de algumas semanas costumam não estar mais disponíveis, e o aviso aparece no próprio balão. Se você definiu um limite de espaço em **Arquivos** e ele foi atingido, o WhatsBot também deixa de guardar os arquivos novos e o **Baixar** mostra o aviso **Download bloqueado** até você apagar algumas mídias em [Arquivos]({{base_url}}/arquivos).

[Abrir download automático de mídia]({{base_url}}/painel?aba=modelos-midia#download-midia)

### Gravar áudio dentro do Chat

No Chat, use o botão de microfone ao lado do campo de mensagem. É possível cancelar a gravação ou parar; ao parar, o áudio é transcrito e a transcrição é enviada como mensagem.

[Abrir Chat]({{base_url}}/chat)

## Atendimento e avisos

### Aviso de transferência para uma pessoa

Em **Painel → Agente → Comportamento**, configure o alerta mostrado quando a ferramenta de transferência para atendimento humano for usada.

[Abrir alerta de transferência]({{base_url}}/painel?aba=agente#transfer-alert)

### Aviso de saldo baixo

O saldo consultado pelo painel e pelo alerta usa a mesma conta Techify aberta pelo menu de saldo/recarga, quando a instalação tem o acesso à conta provisionado. Se a consulta falhar, isso não significa saldo zero; tente novamente ou confira o saldo na página da conta.

Em **Painel → Agente → Comportamento**, ative ou desative o aviso de saldo baixo e defina o valor que dispara o alerta.

[Abrir aviso de saldo baixo]({{base_url}}/painel?aba=agente#low-balance)

### Marcar conversas como lidas ou não lidas

Em **Painel → Agente → Comportamento**, use **Marcar conversas** para marcar todas como lidas ou todas como não lidas. Para mudar somente uma conversa, clique com o botão direito sobre o contato na lista.

[Abrir estado de leitura]({{base_url}}/painel?aba=agente#mark-conversations)

### Esconder nomes e números dos contatos (gravar vídeo ou compartilhar a tela)

Em **Painel → Agente → Privacidade na tela**, escolha separadamente como aparecem:

- **Nomes dos contatos**: nome completo (padrão), só o primeiro nome ou ocultar o nome.
- **Números dos contatos**: número completo (padrão), só os 4 últimos dígitos ou ocultar o número.

Clique em **Salvar Configurações**. A escolha vale para a lista de conversas, o topo da conversa aberta, os dados do contato, os nomes de quem escreve em grupos e a pesquisa. Ao digitar um número na pesquisa, ele aparece como pontinhos. Se nome e número estiverem ocultos, a conversa aparece como "Contato oculto". Nada é apagado: só muda o que aparece na tela, e a pesquisa continua achando os contatos normalmente. Para voltar ao normal, escolha de novo as opções "Mostrar".

[Abrir privacidade na tela]({{base_url}}/painel?aba=agente#privacy)

## Custos e diagnóstico

### Ver tokens, cache e valores gastos

A página **Custos** mostra o consumo e os valores estimados das chamadas de IA. No Chat, o resumo de tokens, cache, custo da resposta e total da conversa aparece quando a execução termina.

O valor aparece como **Custo estimado** porque é calculado pelo preço listado de cada modelo; o valor realmente cobrado pelo provedor pode ser um pouco diferente. O cartão **Cache da entrada** mostra quanto do texto enviado à IA foi reaproveitado de chamadas anteriores, o que sai mais barato, e a **Economia estimada** que isso gerou. A tabela por contato tem a coluna **Cache**. Períodos anteriores a esse recurso não têm dado de cache e aparecem com "—"; eles não entram na porcentagem.

[Abrir custos de IA]({{base_url}}/costs)

### Ver o que ocupa espaço e apagar arquivos

A página **Arquivos** (menu da engrenagem → **Arquivos**) mostra quanto espaço o WhatsBot está usando e lista os arquivos recebidos e os que você enviou pelo painel. Nela é possível ordenar por mais recentes, mais antigos, mais pesados ou por tipo, filtrar por nome, texto, conversa, período e tipo (veja **Filtrar a lista** abaixo), ver um arquivo antes de decidir e apagar um ou vários de uma vez. Todos os arquivos ficam na mesma lista, inclusive os que você recuperou com o botão **Baixar** da conversa; a coluna **Conversa** diz de quem veio cada um. Se aparecer alguma pasta (de arquivos baixados em versões antigas), é só clicar nela para abrir. Antes de apagar, a tela mostra quantos MB serão liberados. Apagar não pode ser desfeito, mas as conversas continuam: a mensagem passa a mostrar “removido para liberar espaço”, com o botão **Baixar** para tentar buscar o arquivo de novo no WhatsApp (só funciona se ele ainda estiver lá).

**Nome dos arquivos.** Quando o arquivo chega como **documento** (no WhatsApp, o clipe → Documento), a lista mostra o nome que a pessoa deu a ele, por exemplo `Teste.mp4` ou `Contrato.pdf`, e o botão **Baixar** salva o arquivo com esse mesmo nome. O mesmo vale para o que você envia pelo painel: aparece e baixa com o nome do arquivo que você escolheu. Já **fotos, vídeos e áudios enviados pela galeria ou gravados na hora** chegam do WhatsApp sem nome nenhum, então a lista mostra um código (por exemplo `1792159285-ec185065-….jpg`); para saber de quem é e quando chegou, use as colunas **Conversa** e **Data e hora**. Se você quiser que um vídeo ou uma foto chegue com o nome original, peça para a pessoa enviar como **Documento**. Documentos que chegaram antes desta melhoria também aparecem com o nome certo. A opção **Por nome** ordena pelos nomes mostrados.

**Filtrar a lista.** Acima da lista há campos para achar arquivos específicos. Eles funcionam juntos (por exemplo, fotos de um grupo dos últimos 30 dias) e valem tanto para **Recebidos** quanto para **Enviados por você**:

- **Buscar por nome ou texto**: procura pelo nome do arquivo e também pelo texto da mensagem que o trouxe. Isso inclui a legenda de uma foto, a **transcrição** de um áudio (a fala convertida em texto) e a **descrição** que a IA escreveu de uma imagem. Assim dá para achar um áudio sem nome procurando uma palavra que a pessoa disse. Letras maiúsculas, minúsculas e acentos não importam (“construcao” acha “construção”). Quando o arquivo aparece pelo texto, a linha mostra “na mensagem:” com o trecho encontrado. Só há texto para buscar se a transcrição de áudio, a descrição de imagens ou a leitura de documentos estavam ligadas quando o arquivo chegou; sem isso, o arquivo só é achado pelo nome ou pela legenda.
- **Conversa (nome, número ou grupo)**: mostra só os arquivos de um contato ou grupo. Ao digitar, aparece uma lista com a **foto, o nome e o número** de cada contato encontrado, para você não confundir dois clientes com o mesmo nome. Pode digitar parte do nome, o número do jeito que você escreve (por exemplo `(11) 99999-0001`, com ou sem o 55 e com ou sem o 9 extra) ou o nome do grupo. Clique no contato (ou use as setas do teclado e **Enter**) para ver só os arquivos **daquela** conversa; o campo passa a mostrar a foto, o nome e o número escolhidos, e o **×** ao lado remove o filtro para você escolher outra. Se você apenas digitar o nome e não escolher ninguém na lista, a tela mostra os arquivos de todos os contatos que combinam com o texto, inclusive os que têm o mesmo nome. Grupos aparecem na lista como “Grupo”, sem número. Se aparecer “Nenhuma conversa encontrada”, confira o nome ou o número digitado.
- **De** e **Até**: escolhem o período. O dia escolhido em **Até** entra inteiro. Os botões **Hoje**, **Últimos 7 dias** e **Últimos 30 dias** preenchem as datas com um clique. A data considerada é a que aparece na coluna **Data e hora**.
- **Tipo de conversa**: só conversas individuais ou só grupos. Grupos costumam juntar muita mídia que ninguém precisa guardar.
- **Tipo de arquivo**: fotos, vídeos, áudios ou documentos.

Enquanto houver filtro, a lista aparece sem pastas e o rodapé mostra quantos arquivos e quantos MB o filtro encontrou, o que ajuda a saber quanto espaço você liberaria. O botão **Limpar filtros** volta ao normal. Os filtros continuam ao trocar entre **Recebidos** e **Enviados por você**. Arquivos que nenhuma conversa usa (**Sem conversa**) não aparecem quando você filtra por conversa ou por tipo de conversa, porque não pertencem a nenhuma. Se nada combinar com os filtros, a tela avisa e oferece **Limpar filtros**.

**Selecionar tudo o que o filtro encontrou.** A lista mostra 100 arquivos por vez (o botão **Mostrar mais** carrega os próximos), mas quando há filtro a caixinha do topo da tabela, ao lado de **Nome**, seleciona **todos** os arquivos que o filtro encontrou, sejam 300 ou 3.000, mesmo os que ainda não apareceram na lista. O resumo acima da lista diz quantos arquivos e quantos MB estão selecionados e avisa quando parte deles ainda está fora da tela. Em seguida, **Apagar selecionados** mostra a confirmação com o total que será liberado. Sem filtro, a caixinha continua selecionando apenas o que está na lista. Desmarcar a caixinha ou mudar qualquer filtro limpa a seleção.

Para ver um arquivo, clique no nome dele na lista: ele abre numa janela, sem precisar baixar. Fotos (inclusive as enviadas como documento, como `.jfif`), vídeos, áudios, PDFs e arquivos de texto (`.txt`, `.csv`, `.json`, `.log` e parecidos) aparecem ali mesmo. Em PDFs há também **Abrir em nova aba**, e todo arquivo aberto tem o botão **Baixar**. Para fechar, use **Fechar**, a tecla Esc ou clique fora da janela. Arquivos de Word, Excel, zip e fotos de iPhone (`.heic`) nem sempre abrem no navegador: nesses casos a janela avisa e oferece o botão **Baixar** para abrir no computador. Páginas da web (`.html`) e imagens `.svg` não são exibidas por segurança e só podem ser baixadas.

Cada arquivo mostra a coluna **Data e hora** (no celular, a data e a hora aparecem junto do tamanho), com o dia e o horário em que ele foi salvo no WhatsBot, no fuso do seu navegador. Em uma pasta, vale o horário do arquivo mais recente dela.

A coluna **Conversa** (no celular, o nome logo abaixo do arquivo) mostra de qual contato ou grupo o arquivo veio. Esse nome é um link: ao clicar, o WhatsBot abre a conversa já na mensagem que trouxe o arquivo, que fica destacada por alguns segundos, mesmo que seja uma mensagem muito antiga. Para voltar à lista de arquivos, use o botão voltar do navegador. Se o arquivo não tem nenhuma mensagem ligada a ele, a coluna mostra “Sem conversa”, sem link.

A tela só mostra o que é seguro apagar. Conversas, contatos, configurações, a conexão com o WhatsApp e os plugins nunca aparecem nem são mexidos; eles entram apenas no total como “Sistema e dados do app”. A opção **Só arquivos sem conversa** lista arquivos que nenhuma mensagem usa mais.

Se você quiser acompanhar o espaço, use **Definir um limite de espaço** (em GB) para ver a barra de uso; sem limite, a tela mostra só o total. Quando o limite é definido pela hospedagem, o campo fica bloqueado e a tela avisa.

**O que acontece quando o limite é atingido.** O limite também vale na prática: quando o espaço usado chega ao limite (a barra fica vermelha), o WhatsBot **para de guardar** fotos, vídeos, áudios e documentos que chegam, mesmo os que estão marcados para serem guardados em **Download automático de mídia**. A mensagem continua aparecendo normalmente na conversa, como “Foto não baixada” (ou Vídeo, Áudio, Documento...), e a IA ainda descreve ou transcreve o conteúdo antes de o arquivo ser descartado, então nada do texto se perde. Se você clicar em **Baixar** nesse balão, aparece o aviso **Download bloqueado**: o download da mídia foi bloqueado pelo limite de armazenamento definido em Arquivos. O botão **Ir para Arquivos** do aviso leva direto para esta tela; apague algumas mídias para liberar espaço e depois clique em **Baixar** de novo. Não é preciso mexer em mais nada: assim que sobrar espaço abaixo do limite, os próximos arquivos voltam a ser guardados e o **Baixar** volta a funcionar. Mensagens que já tinham o arquivo guardado continuam abrindo normalmente. Quem não definiu limite nunca vê esse bloqueio. Para dar mais espaço sem apagar nada, aumente o limite em **Mudar limite de espaço** (quando ele não for definido pela hospedagem).

**Aviso de espaço quase no limite.** Antes de o limite ser atingido, o WhatsBot avisa. Quando o espaço usado chega a **90% do limite**, aparece em qualquer tela o aviso **Seu espaço de arquivos está quase no limite**, dizendo quanto você já usou (por exemplo, “9,5 GB dos 10 GB do limite de espaço (95%)”). Ele tem dois botões: **Ir para Arquivos**, que leva direto para [Arquivos]({{base_url}}/arquivos), e **Agora não**, que fecha o aviso. Sem mais nada, o aviso volta na próxima vez que você abrir ou atualizar a página; para não vê-lo por 24 horas, marque **Não mostrar nas próximas 24h** antes de fechar. Nada é bloqueado nem apagado nessa fase: o bloqueio de mídia nova só começa quando o limite é atingido (100%). Para evitar o bloqueio, apague em Arquivos o que você não precisa mais, principalmente vídeos e documentos grandes, ou aumente o limite em **Mudar limite de espaço** (quando ele não for definido pela hospedagem). Se você definir o limite pela própria tela Arquivos e já estiver perto dele, o aviso passa a valer na hora. Quem não definiu limite nunca vê esse aviso, e na própria tela Arquivos ele não abre, porque a barra de uso já mostra o quanto falta.

[Abrir arquivos]({{base_url}}/arquivos)

### Testar o atendimento como se fosse um cliente (Sandbox)

A tela **Sandbox** (menu da engrenagem → **Sandbox**) é o celular de um cliente de mentira. Tudo o que você escreve ali chega ao WhatsBot-Lite exatamente como uma mensagem de WhatsApp de verdade, então valem as mesmas regras: se a IA estiver desligada no sistema ou naquela conversa, ela **não** responde; o agrupamento de mensagens, o "digitando...", os plugins e o download de arquivos funcionam do mesmo jeito.

Passos comuns:

1. Abra o Sandbox, escreva o **Número do cliente** (por exemplo `5511999999999`) e um **Nome**, e escolha se a **IA da conversa** começa ligada ou desligada (caixa ao lado do nome) e clique em **Usar este número**. Para mudar depois, use **Configurações → IA desta conversa ligada**.
2. Escreva mensagens, envie fotos, vídeos, documentos e áudios gravados, responda a uma mensagem, reaja ou apague uma mensagem sua, como no WhatsApp.
3. A conversa aparece na lista do painel com a etiqueta **SANDBOX**. O que você responder ali (manualmente ou pela IA) aparece no Sandbox, e não é enviado para o WhatsApp. Mensagens privadas, transcrições e anotações internas ficam só no painel, porque um cliente de verdade não as vê.
4. No topo do Sandbox, **Configurações** mostra as duas chaves que decidem se a IA responde:
   - **IA ligada no Sandbox**: liga a IA **só para os números simulados no Sandbox**. Os clientes reais do WhatsApp continuam seguindo **Responder automaticamente** do painel, então dá para testar com a IA desligada para todo mundo. Passe o mouse no **?** para ver o aviso. Se **Responder automaticamente** já estiver ligado no painel, essa chave aparece marcada e travada, porque a IA já responde todos.
   - **IA desta conversa ligada**: o mesmo botão de IA da conversa no painel, só para este número.

   **Mais configurações** abre o painel.
5. **Limpar conversa** abre uma janela com três opções: **Limpar somente no Sandbox** (esvazia só a tela de teste e mantém o histórico no WhatsBot), **Limpar no Sandbox e no WhatsBot** (apaga as mensagens nos dois lugares e mantém o contato) e **Limpar nos dois e apagar o contato** (apaga tudo de uma vez; o contato é criado do zero quando você mandar a próxima mensagem). **Parar de simular** faz o número voltar a ser um número comum: as próximas respostas para ele vão para o WhatsApp de verdade.

Se o número escolhido já tiver uma conversa real, o Sandbox avisa antes de começar, porque enquanto ele estiver sendo simulado as respostas para esse número não vão para o WhatsApp.

[Abrir o Sandbox]({{base_url}}/sandbox)

### Ver o que aconteceu durante uma resposta

A página **Execuções** mostra as execuções e permite abrir os detalhes usados para diagnosticar um atendimento.

[Abrir execuções]({{base_url}}/executions)

### Ativar ou desativar ferramentas da IA

A página **Ferramentas** lista as ações disponíveis para a IA e permite controlar quais podem ser usadas.

[Abrir ferramentas]({{base_url}}/tools)

### Alterar quantas execuções ficam guardadas

Em **Painel → Sistema → Avançado**, altere **Execuções salvas**.

[Abrir limite de execuções]({{base_url}}/painel?aba=sistema#max-executions)

## Chat e projetos de plugin

### Usar a ajuda do sistema

Abra o **Chat** e use o projeto **WhatsBot-Lite — Ajuda do sistema** para perguntar como usar ou configurar o WhatsBot-Lite. Cada conversa possui seu próprio link.

[Abrir Chat]({{base_url}}/chat)

### Usar o Chat no celular

No celular, toque no botão de menu no alto do Chat para abrir os projetos e as conversas. Depois de escolher uma conversa, o menu fecha para deixar a tela livre. Os arquivos de um projeto abrem em tela cheia, e os controles de modelo, áudio e envio ficam organizados abaixo da mensagem. Para mudar a ordem dos projetos pelo celular, use as setas para cima e para baixo.

[Abrir Chat no celular]({{base_url}}/chat)

### Criar ou alterar um plugin

A ajuda do sistema não cria plugins. No **Chat**, clique no botão **+** no topo da barra lateral esquerda, crie um projeto e descreva com suas palavras o que o plugin deve fazer. Se houver poucos detalhes, o criador fará perguntas curtas antes de começar. O formato completo dos plugins já é carregado pelo criador; depois de entender o pedido, ele trabalha diretamente nos arquivos e executa a validação, sem pesquisar o código do WhatsBot-Lite. É possível abrir outra página ou fechar o navegador durante a criação: o trabalho continua no servidor e o andamento reaparece ao voltar. Quando terminar, a conversa mostra **Sim, instalar**. Essa oferta continua disponível ao reabrir a conversa. Também é possível escrever “instale por favor” para autorizar a instalação direta pelo WhatsBot-Lite.

[Abrir criador de plugins]({{base_url}}/chat)

### Instalar, configurar ou consultar plugins

A página **Plugins** lista os plugins instalados em cartões. Em cada cartão, a chave liga ou desliga o plugin e o botão **Configurar** abre as opções dele; o menu **⋯** traz **Exportar**, **Atualizar** (envia um novo arquivo .zip mantendo os dados) e **Deletar**. No topo, **Importar (.zip)** instala um plugin e **Loja de Plugins** abre o catálogo. As opções exatas dependem de cada plugin.

Para encontrar um plugin, digite no campo **Pesquisar plugins**, acima dos cartões. A pesquisa filtra na hora por nome, descrição, identificador, autor, versão e dependências, sem diferenciar maiúsculas ou acentos. Você pode combinar palavras, como “lembretes contato”; todas precisam aparecer nas informações do plugin. A contagem mostra quantos plugins correspondem à pesquisa. Se nenhum for encontrado, tente outros termos ou clique em **Limpar pesquisa** para voltar a ver todos. A pesquisa não ativa, desativa nem altera plugins. No computador, a página aproveita a largura disponível com dois cartões por linha; no celular, os cartões ficam em uma coluna.

[Abrir plugins]({{base_url}}/plugins)

### Organizar projetos e conversas do Chat

No Chat, projetos podem ser renomeados, removidos da lista e arrastados para mudar de posição. Remover um projeto é uma exclusão lógica e não apaga os arquivos nem o plugin. Conversas podem ser renomeadas ou apagadas separadamente, e um projeto aberto pode ser recolhido sem abrir outro.

[Abrir Chat]({{base_url}}/chat)

## Segurança, dados e atualizações

### Criar, trocar ou remover a senha do painel

Em **Painel → Sistema → Avançado**, use **Senha do painel**. Sem uma senha configurada, qualquer pessoa que alcançar o endereço do WhatsBot-Lite poderá abrir o painel.

[Abrir senha do painel]({{base_url}}/painel?aba=sistema#password)

### Levar as configurações e as conversas para outra instalação (importar e exportar)

Em **Painel → Sistema → Importar / Exportar**, gere um pacote (.zip) com o que quiser levar e importe-o em outra instalação do WhatsBot-Lite. Serve para trocar de computador, mudar para um servidor ou fazer uma cópia. O pacote só é lido pelo WhatsBot-Lite (não vale para o WhatsBot Pro nem para outros programas).

Antes de tudo, defina a **senha do painel**: o pacote leva conversas e a chave de API, então a tela só libera importar e exportar com senha.

Para **exportar**:

1. Marque o que levar: **Configurações do sistema**, **Tags**, **Contatos e conversas** (contatos, observações e todo o histórico de mensagens), **Agentes de IA** (agentes, prompts, variáveis, ajustes de ferramentas e ferramentas com código) e/ou **Plugins** (você escolhe quais: código, configuração e dados).
2. Se marcar conversas, escolha se leva os **arquivos de mídia** (deixa o pacote bem maior; dá para limitar por período) e as **fotos de perfil** (normalmente desnecessário, o WhatsBot baixa de novo sozinho).
3. Para levar a chave de API, marque **Incluir segredos** e crie uma senha do pacote (mínimo de 12 caracteres, diferente da senha do painel). Guarde essa senha: sem ela não há como recuperar a chave.
4. Clique em **Gerar pacote**, espere terminar e clique em **Baixar pacote**. O pacote fica disponível por 24 horas.

Para **importar**:

1. Em **Importar**, escolha o arquivo .zip (informe a senha do pacote se ele tiver segredos) e clique em **Enviar e verificar**.
2. Veja a **prévia**: ela mostra quantos itens seriam criados, alterados ou deixados como estão, sem gravar nada. Em **Se já existir neste servidor**, escolha o que fazer com o que já existe aqui: só adicionar o que falta, completar o que existe ou substituir pelo do pacote. Mensagens nunca são alteradas nem duplicadas. Use **Recalcular prévia** depois de mudar uma opção.
3. Clique em **Confirmar importação**, leia o resumo do que será substituído, marque **Revisei e quero iniciar** e confirme. Não há como desfazer.

Sobre **Agentes de IA**: as ferramentas com código são programas em Python. Ao importar, elas chegam **desligadas** e nada roda; o popup lista cada uma e pede a marcação **Entendo que o pacote traz código e quero importá-lo desligado**. Leia o código na tela de ferramentas antes de ligar uma: ligada, ela roda com acesso total ao servidor a cada reinício. Importar agentes não liga o motor de IA. Variáveis cujo nome indica segredo (como `token` ou `senha`) só vão com **Incluir segredos**. As credenciais do modelo não existem no Lite e não viajam.

Sobre **Plugins**: um plugin é código que passa a rodar neste servidor, então ele chega **desligado**, o popup lista cada um e a mesma marcação **Entendo que o pacote traz código e quero importá-lo desligado** vale para eles. Um plugin já instalado só é trocado se você escolher **Substituir pelo do pacote** e a versão do pacote for maior (nunca rebaixa), e ele também fica desligado. Os dados do plugin só entram depois que ele for ativado, porque a tabela só existe depois disso: a importação termina a primeira etapa e fica em **Esperando o plugin ser ativado**. No popup de confirmação você pode marcar **Ativar os plugins do pacote**: então, se o servidor se religar sozinho (iniciador do WhatsBot-Lite, serviço ou Docker), a tela reinicia o servidor e continua a importação sozinha. Sem isso, ative o plugin na aba Plugins, espere o servidor reiniciar e clique em **Continuar importação**. Credenciais de plugin (campos com nome de `token`, `senha`, `chave de API`…) só vão com **Incluir segredos**, e arquivos que o plugin guarda em disco não viajam.

Detalhes importantes: as conversas importadas entram sem notificação (não aparecem como não lidas e a IA não responde a elas). A senha do painel, a identidade da instalação, o estado do WhatsApp e o proxy não são levados; depois de importar em outro servidor, conecte o WhatsApp lá pelo QR. Se o servidor reiniciar no meio de uma importação, ela fica **Interrompida** e dá para **Continuar** de onde parou sem duplicar nada. Se algum registro der erro, use **Ver erros** na prévia ou em **Operações recentes**.

[Abrir importar e exportar]({{base_url}}/painel?aba=sistema#import-export)

### Configurar ou migrar o banco de dados

Em **Painel → Sistema → Banco de dados**, consulte o banco em uso ou informe uma conexão PostgreSQL e execute a migração disponível na tela.

[Abrir banco de dados]({{base_url}}/painel?aba=sistema#database)

### Atualizar o WhatsBot-Lite

Quando uma nova versão estiver disponível, o WhatsBot-Lite mostra um aviso ao abrir ou atualizar a página. Nele é possível atualizar agora, ignorar somente aquela versão ou nunca receber avisos. Se uma versão for ignorada, a próxima volta a ser avisada. Para reativar ou desligar os avisos, abra **Painel → Sistema → Avançado → Atualizar WhatsBot-Lite**. Quando uma atualização é aplicada, o WhatsBot-Lite reinicia automaticamente para carregar a nova versão. No WhatsBot Cloud o botão é o mesmo: a atualização é feita pelo servidor, o WhatsBot-Lite fica indisponível por alguns segundos e a página recarrega sozinha quando termina.

[Abrir atualizações]({{base_url}}/painel?aba=sistema#update)

### Ativar ou desativar os avisos de novas versões

Em **Painel → Sistema → Avançado → Atualizar WhatsBot-Lite**, altere **Avisar quando houver uma nova versão** e salve. A verificação manual continua disponível mesmo com os avisos desligados.

[Abrir avisos de atualização]({{base_url}}/painel?aba=sistema#update-notifications)

### Configurar ou atualizar o motor do WhatsApp

Em **Painel → Sistema → GOWA**, consulte a versão, atualização e opções de conexão do motor responsável pelo WhatsApp. A versão instalada também aparece ao lado do status de conexão no topo do Painel. Se o WhatsBot-Lite não conseguir descobrir qual versão está instalada, ele mostra **não identificada** em vez de um número.

A mesma tela mostra **Recomendada nesta versão** para você comparar com a versão instalada. Depois que você atualiza o WhatsBot-Lite, ele pode abrir sozinho um aviso **Motor do WhatsApp recomendado** se o motor instalado for mais antigo. Nunca é obrigatório: clique em **Atualizar agora** para instalar (a instalação confere a integridade e volta à versão anterior sozinha se algo falhar) ou em **Agora não** para continuar como está. O aviso não volta para a mesma versão, só quando uma atualização do WhatsBot-Lite recomendar outra. Se você escolheu **Agora não** e mudou de ideia, use **Instalar a recomendada** na mesma tela do GOWA. Para voltar à versão anterior, use o botão **Reverter** ali também.

[Abrir versão e atualização do GOWA]({{base_url}}/painel?aba=sistema#gowa-version)

**Requisito mínimo de processador.** No **Linux** (incluindo Docker e Coolify), o motor do WhatsApp a partir da versão 9.8 funciona também em **processadores antigos** (sem AVX2): o WhatsBot-Lite percebe sozinho e, na primeira vez, faz um download extra automático de cerca de 17 MB da versão oficial que roda nesses processadores. Não é preciso instalar nada nem configurar nada. Se nem isso for possível (por exemplo, sem internet), a atualização não é instalada: aparece o aviso **Ambiente incompatível com a versão do GOWA** e a versão atual continua funcionando. O painel então deixa de oferecer atualizações do GOWA e mostra um botão **Baixar a última versão compatível (9.7.0)**. Quem trocou para um computador mais novo, ou quando a internet voltar, usa **Testar de novo** no aviso para voltar a receber atualizações. No **Windows** e no **Mac** não há requisito extra hoje, mas isso pode mudar conforme a forma como cada versão do motor é publicada; processadores antigos nesses sistemas não foram testados.


### Importar conversas anteriores do WhatsApp

Traz para o WhatsBot-Lite as conversas que já existiam no WhatsApp antes da conexão. É opcional e só acontece quando você pede: nada é importado sozinho ao reconectar.

- **Na primeira configuração:** na tela do QR Code, marque **Quero importar conversas anteriores** antes de ler o código. Depois de conectar, o formulário aparece. Você pode iniciar a importação e tocar em **Continuar configuração** sem esperar ela terminar. Sem marcar a caixa, a configuração segue como sempre.
- **A qualquer momento:** em **Painel → Sistema → Importar histórico do WhatsApp**, com o WhatsApp já conectado. Não é preciso desconectar, ler outro QR Code, ter saldo nem configurar a IA. O botão **Iniciar importação** é separado de **Salvar configurações**.

Como usar:

1. Confira a conta conectada mostrada na tela.
2. Em **Importar a partir de**, escolha o dia inicial. A importação vai da meia-noite desse dia até agora, em conversas individuais, grupos e arquivadas. Não aceita data futura.
3. Em **Tentar baixar também**, marque o que quiser, em qualquer combinação: **Áudios e mensagens de voz**, **Imagens** e **Documentos e outros arquivos** (PDF, Word, planilhas, apresentações, ZIP e qualquer outro formato enviado como arquivo). Sem nenhuma marcada, a importação é **Só mensagens**: traz textos, legendas, horários e quem escreveu, e as mídias aparecem como balões sem o arquivo. Vídeos e figurinhas não são baixados. Uma foto enviada "como documento" conta como documento.
4. Toque em **Iniciar importação**.

O que saber:

- As conversas arquivadas também entram. Uma conversa nova vai para **Arquivados** se o WhatsApp informar esse estado na hora da importação. Quando essa informação não chega, a conversa pode aparecer na caixa de entrada. Para conversas que já existem no WhatsBot-Lite, a importação mantém a organização atual.
- Se atingir o limite de armazenamento, o sistema mantém as mensagens e para de baixar anexos. Libere espaço em [Arquivos]({{base_url}}/arquivos) e repita a importação para buscar os arquivos que faltaram.
- O WhatsApp pode não fornecer todo o período nem alguns arquivos antigos. Áudios, imagens e documentos podem ocupar bastante espaço em disco (veja em [Arquivos]({{base_url}}/arquivos)).
- A importação não envia respostas, não marca nada como lido e não usa a IA nem créditos. As mensagens importadas podem servir de contexto para as próximas respostas da IA.
- O objetivo é trazer as mensagens anteriores às que já estão no WhatsBot-Lite. Lacunas no meio de conversas antigas podem continuar.
- A tela mostra a etapa atual e números reais (conversas examinadas, mensagens adicionadas, arquivos baixados e indisponíveis). Não existe porcentagem, porque não dá para saber quanto histórico o celular ainda guarda.
- Pode fechar a página: a importação continua e o andamento aparece de novo ao voltar. Para parar, use **Cancelar importação**. O que já foi importado continua nas conversas.
- Pode repetir quantas vezes quiser. Mensagens não são duplicadas e só os arquivos que faltam são buscados: por exemplo, importe só mensagens hoje e repita amanhã marcando **Imagens** para trazer apenas as fotos. Desmarcar uma opção nunca apaga arquivos.
- Se o WhatsBot-Lite reiniciar ou a conta mudar durante a importação, ela aparece como **interrompida**: basta iniciar de novo.
- Para tentar recuperar um arquivo recebido que ficou sem download, use **Baixar** no balão com a mesma conta conectada. Para envios seus, repita a importação com o tipo selecionado. A importação não restaura arquivos que você removeu em **Arquivos**.
- Para salvar um documento importado, toque no nome dele na conversa. Em [Arquivos]({{base_url}}/arquivos), os PDFs reconhecidos têm prévia. Word, planilhas, ZIP e formatos sem prévia ficam disponíveis para download. A opção de anexos não muda o download automático das próximas mensagens.
- Se o painel avisar que este WhatsBot-Lite já tinha conversas de antes, é porque as mensagens importadas vão para a mesma base dessas conversas. Se outro número já esteve conectado aqui, as conversas dos dois ficam juntas; marque a confirmação só se estiver de acordo.
- Se o painel avisar que a importação está bloqueada, este WhatsBot-Lite já recebeu histórico de outro número. Para não misturar conversas de contas diferentes, não é possível importar o histórico de outra conta na mesma instalação.
- Se aparecer que a versão do motor do WhatsApp não consegue pedir mensagens antigas ao celular, só o que a conexão já recebeu é importado. Veja [versão do GOWA]({{base_url}}/painel?aba=sistema#gowa-version).

[Abrir importação de histórico]({{base_url}}/painel?aba=sistema#historico-whatsapp)

### Configurar o proxy da conexão do WhatsApp

Em **Painel → Sistema → GOWA**, abra **Proxy da conexão do WhatsApp**. É possível informar IP e porta ou uma URL de proxy, testar a conexão e salvar. Ao salvar, o motor do WhatsApp reinicia e se reconecta.

[Abrir proxy do WhatsApp]({{base_url}}/painel?aba=sistema#gowa-proxy)

### Ativar ou desativar a verificação automática do GOWA

Em **Painel → Sistema → GOWA**, altere **Verificar atualizações do GOWA diariamente**. Essa opção usa o botão geral **Salvar configurações** no fim do painel.

[Abrir verificação automática do GOWA]({{base_url}}/painel?aba=sistema#gowa-auto-update)

## Telas dos plugins

As telas criadas por plugins aparecem no menu da engrenagem e usam a largura disponível do painel. Elas se
adaptam ao celular e ao tema claro ou escuro. A forma de organizar os dados muda conforme a finalidade de
cada plugin; listas, agendas, formulários e relatórios podem ter estruturas diferentes.

## Quando esta base não tiver a resposta

Pesquise nesta ordem:

1. A interface e as rotas atuais do WhatsBot-Lite.
2. A documentação e o código diretamente relacionados à dúvida.
3. O manifesto e o código dos plugins instalados, quando a dúvida envolver um plugin.
4. A estrutura e as migrations do banco, quando forem necessárias para confirmar o comportamento.

Não leia nem revele registros de conversas, contatos, credenciais ou outros dados privados. Depois da pesquisa, traduza a descoberta para passos simples e inclua o link direto disponível.

### Origem das atualizações

O repositório WhatsBot foi renomeado para WhatsBot-Lite. O atualizador consulta
diretamente a última release estável de `Techify-one/whatsbot-lite`, não a branch
main. Depois que uma nova release é publicada, ela pode levar até cinco minutos
para aparecer devido ao cache da consulta. Abra [Atualizar WhatsBot-Lite]({{base_url}}/painel?aba=sistema#update).

## Atendimento por intenções

Abra a engrenagem → **Intenções** para configurar a classificação silenciosa e tarefas temporárias: [Abrir Intenções]({{base_url}}/intents).

Para comparar o novo layout, abra engrenagem → **Intenções (novo padrão)**: [Abrir a nova tela]({{base_url}}/intents/padrao). O link **Versão atual** volta ao layout original. As duas telas usam as mesmas intenções e tarefas: o que for salvo ou excluído em uma também muda na outra.

Na nova tela, use a busca, **Situação**, **Tipo de ação** e **Filtros**. A busca, os filtros, a ordem e a página acompanham o endereço copiado. **Colunas** guarda suas preferências neste navegador; também é possível clicar com o botão direito no título da coluna para movê-la, ocultá-la ou ajustar a largura. Clique numa linha para editar, ou use **⋯** para ativar, desativar ou excluir. Excluir não tem restauração.

**Nova intenção** e a edição abrem uma página com **Salvar** no topo: [Criar intenção]({{base_url}}/intents/padrao/novo/edit). Use **Salvar** ou **Ctrl+S**; antes de sair com mudanças não salvas, a página pede confirmação. Na seção **Arquivos para enviar**, use **Adicionar** e **Anexar arquivos**. Para ajustar como a tarefa termina, abra **Encerramento → Personalizar**. A descrição abaixo sobre o editor em janela vale apenas para a versão atual.

Na navegação da nova tela, abra [Teste de classificação]({{base_url}}/intents/padrao?vista=test) para testar sem executar, [Tarefas e aprovações]({{base_url}}/intents/padrao?vista=tasks) para abrir uma tarefa e revisar a operação antes de aprovar, ou [Decisões]({{base_url}}/intents/padrao?vista=decisions) para consultar as últimas classificações.

A **detecção de intenções** tem seu próprio interruptor, separado de **Ativar agente de IA para responder mensagens**, na aba Agente. O antigo seletor de modos foi removido: somente os checkboxes atuais controlam a ativação. Com a detecção ligada, o sistema trata somente intenções cadastradas e volta ao silêncio ao concluir a tarefa. Desligar a detecção não muda a preferência do agente geral; ela volta a valer conforme seu checkbox. Enquanto a detecção está ligada, não há atendimento geral como alternativa: sem intenção correspondente e sem tarefa em andamento, a mensagem é guardada, mas não recebe resposta. Um **“oi”** sozinho, por exemplo, não inicia atendimento quando não corresponde a uma intenção cadastrada. Falha no classificador ou confiança insuficiente também mantêm o silêncio, sem chamar o agente geral.

No **Painel → Modelos e mídia**, depois da transcrição de áudio e antes de Download automático de mídia, fica o bloco **Ações por intenção**: [Configurar detecção de intenções]({{base_url}}/painel?aba=modelos-midia#intent-model). Marque **Ativar detecção de intenções** e escolha o **Modelo de decisão**. O link **Gerenciar intenções**, no cabeçalho desse bloco, abre a lista. Use o botão geral **Salvar configurações**, no fim do Painel, para aplicar tudo; não há salvamento separado. A integração é sempre Techify e usa a chave de API já cadastrada acima, sem outra chave. **Avançado** reúne contexto, tempo limite, chamadas por minuto, limite diário e atualização do catálogo. Para ativar a detecção são necessários chave Techify válida e modelo disponível. **A senha do painel é opcional e não impede ativar intenções**; ela continua recomendada para proteger o acesso, especialmente quando o painel está acessível pela rede. Se o salvamento for recusado, a opção não foi aplicada e volta ao estado anterior ao atualizar a página; confira a mensagem de erro. Salve a chave e atualize o catálogo caso os modelos apareçam indisponíveis.

A página abre diretamente com o título **Intenções**, a busca, o botão **Nova intenção** e a tabela, sem blocos de introdução. A tabela tem cabeçalho verde suave, marcadores de tipo de ação e linhas alternadas nos temas claro e escuro. Use **Buscar intenção** para filtrar nome, descrição, texto ou ferramenta. Clique no cabeçalho para ordenar; arraste um cabeçalho para mudar a posição da coluna, arraste sua borda para ajustar a largura ou dê dois cliques na borda para ajustar ao conteúdo. O botão **Colunas** mostra somente as caixas para exibir ou ocultar cada coluna, sem setas ou outros botões. A posição das colunas é alterada somente arrastando os cabeçalhos. A coluna Intenção permanece visível e os botões de ação ficam fixos à direita. Colunas extras incluem início da tarefa, conversas autorizadas, prazo e prioridade. O layout fica salvo neste navegador, e a ordenação fica no endereço da página. A lista usa toda a largura disponível.

Cada intenção salva tem nome e identificador próprios. Ao clicar no nome ou em **Editar**, o endereço passa a incluir o ID, como `/intents?intent=agendar_reuniao`. Copie esse endereço para compartilhar a referência: abrir ou atualizar o link leva diretamente ao editor da mesma intenção. Voltar/avançar do navegador acompanha a abertura do editor; fechar remove o ID do endereço. Uma intenção nova usa `/intents?intent=new` até ser salva; depois o endereço recebe seu ID definitivo e o editor continua aberto. Rascunhos não salvos não são compartilhados pelo link. Se a intenção foi excluída, aparece um aviso de que não foi encontrada.

Na lista em tabela, clique em **Nova intenção** ou **Editar**: abre um pop-up amplo com os campos em uma única sequência vertical, também no computador. Comece pelo **Nome na lista** (opcional) e descreva **O que a pessoa pede?** em **Quando reconhecer**. Em **Como responder**, escolha:
- **Instruções:** escreva o que o agente deve fazer. Esse conteúdo entra no prompt da tarefa e não é enviado literalmente. O agente pode conversar para obter os dados necessários e volta ao silêncio ao concluir. Para um teste de agendamento, peça explicitamente horários fictícios; isso não cria uma reserva real.
- **Ferramenta:** selecione explicitamente uma ou mais ferramentas para concluir o pedido.
- **Plugin:** escolha um plugin ativo com ferramentas. Somente as ferramentas disponíveis desse plugin no momento de salvar serão autorizadas; instalar/ativar um plugin depois não amplia tarefas em andamento.

**Arquivos para enviar:** logo abaixo das instruções, em **Como responder**, clique em **Anexar arquivos** para guardar até 10 arquivos nessa intenção: fotos, vídeos, áudios, PDFs e outros documentos (até 50 MB cada). Cada arquivo ganha um nome, que você pode trocar no próprio campo; dois arquivos não podem ter o mesmo nome. Nas instruções, digite **@** para citar um arquivo: abre uma lista com os arquivos anexados, que vai filtrando enquanto você digita (sem diferença de acento nem maiúscula). Use as setas para escolher e **Enter** ou **Tab** para inserir; **Esc** fecha só a lista. Também dá para clicar no arquivo. O nome citado fica destacado no texto, por exemplo: “Se pedirem o cardápio, envie @Cardápio. Se pedirem o contrato, envie @Contrato”. O botão **Citar com @**, ao lado de cada arquivo, insere a citação onde o cursor estava. Ao renomear um arquivo, as citações dele nas instruções são atualizadas sozinhas. Uma palavra com @ que não corresponde a nenhum arquivo anexado aparece em um aviso abaixo das instruções e não envia nada; um e-mail como contato@empresa.com não conta como citação. A IA só envia os arquivos que as instruções mandam para a situação: você pode anexar 10 e apenas um ser enviado. O arquivo chega ao contato logo depois da mensagem de texto e aparece na conversa como enviado pela IA. Instruções antigas com o formato [arquivo: Nome] continuam valendo; nesse formato, citar um nome que não está anexado faz o salvamento ser recusado com o nome que falta. Fotos JPG e PNG chegam como foto e vídeos MP4, MKV e AVI chegam como vídeo; outros formatos de imagem e vídeo (como WEBP ou MOV) chegam como documento. Use o ícone de abrir para conferir um arquivo e o de lixeira para removê-lo; arquivos removidos ou de intenções excluídas são apagados ao salvar. Os arquivos ficam guardados à parte, não aparecem na tela **Arquivos** e não entram no Importar/Exportar. A IA nunca vê o conteúdo dos arquivos, só o nome e o tipo, então descreva nas instruções o que cada um contém se isso importar.

O cabeçalho e o rodapé do editor permanecem visíveis enquanto os campos rolam. No rodapé ficam **Intenção ativa**, **Cancelar** e **Salvar intenção**. **Cancelar** ou o botão × fecham sem salvar; Escape também fecha quando não há salvamento em andamento.

**Permissões e início** fica sempre visível: escolha quem pode usar e quando iniciar. Ao criar uma intenção, **Todos os contatos individuais** e **Iniciar automaticamente** já vêm selecionados; grupos não são incluídos e **Intenção ativa** já vem marcada. A intenção só passa a valer depois de salvar; você pode desativá-la antes de salvar. Editar uma intenção preserva as permissões e a política que já estavam salvas. Salvar sem mudanças ou alterar apenas instruções não cancela uma tarefa em andamento: ela termina com as instruções que recebeu ao iniciar. Desativar a intenção ou retirar sua autorização interrompe a tarefa. Operações que alteram dados continuam exigindo aprovação dos detalhes.

**Encerramento** também fica aberto, antes de Avançado: preencha **Quando a tarefa está concluída?** e **Quando cancelar ou passar para uma pessoa?** se precisar orientar esses casos. Esses textos são opcionais: sem personalização, valem a conclusão do pedido e as regras padrão de cancelamento, transferência e expiração. Só **Opções avançadas** começa recolhido, agrupando prazo, confiança, exemplos, dados para concluir a tarefa e permissão para grupos. Nome e identificador são gerados a partir da descrição se você não informar nome. Instalar um plugin não habilita suas intenções sozinho.

**IA e intenções:** a IA de cada conversa tem só dois estados: ligada (selo verde **IA**) ou desligada (selo vermelho **IA OFF**). Você muda isso com o botão direito na conversa → Ativar IA / Desativar IA. Com a IA da conversa ligada (e a IA geral ligada), ela responde sempre; com ela desligada, não responde nunca. O botão verde no topo da lista é a chave geral: **IA Ativada** ou **IA Desativada** para todas as conversas. A detecção de intenções tem seu próprio liga/desliga e funciona mesmo com a IA geral desligada: quando reconhece uma intenção autorizada numa conversa com a IA desligada, liga a IA dessa conversa, executa a tarefa e, ao terminar (concluída, cancelada, expirada ou transferida), desliga de novo sozinha. Se a IA da conversa já estava ligada por você, ela continua ligada no fim. O chat registra uma nota interna quando a IA é ligada e quando é desligada automaticamente; as notas não são enviadas pelo WhatsApp e continuam no histórico. Enquanto a tarefa aguarda dados, como e-mail ou horário, as próximas mensagens continuam a mesma tarefa. Uma mensagem realmente enviada por você pode transferir o atendimento para humano; a sincronização da própria resposta do bot não conta como intervenção sua.

**Encerramento automático:** a tarefa volta ao silêncio ao concluir o objetivo; com ferramenta/plugin, a IA pede apenas os dados que faltarem e sinaliza a conclusão ao obter o resultado. Sem comprovação da integração, transfere para uma pessoa em vez de afirmar sucesso. A tarefa também para por cancelamento ou intervenção humana. Se você definir uma duração maior que zero, ela também para por prazo vencido; zero (padrão de novas intenções) significa sem vencimento. Isso não liga nem desliga o botão permanente da IA do contato: no modo assistido a autorização é por tarefa. Uma nova solicitação pode iniciar outra tarefa.

**Teste de classificação** não envia mensagens nem executa ferramentas, mas consulta a API configurada e pode consumir crédito. Em **Tarefas e histórico**, consulte decisões, pause, cancele ou transfira para uma pessoa. As mudanças de estado ficam registradas com data/hora, estado anterior e novo, origem interna e motivo quando disponível, para investigar cancelamentos e encerramentos. O registro é salvo junto com a mudança, sem credenciais nem texto privado no diagnóstico. Antes de **Aprovar**, revise o nome da ferramenta, a conversa e todos os parâmetros exibidos. Operações de escrita precisam de aprovação específica mesmo quando a tarefa tem início automático. Se você responder manualmente, a tarefa transfere o atendimento para você.

Para agendar reuniões, instale/configure um plugin real de calendário e associe as ferramentas de disponibilidade e criação. Sem integração, o sistema não pode consultar horários nem criar eventos e não deve afirmar que agendou. Nenhum calendário nativo é instalado automaticamente por esta funcionalidade.

Em Intenções, “Últimas decisões silenciosas” mostra classificações/abstenções e falhas recentes sem texto privado das mensagens. Resultado externo incerto mantém a conversa bloqueada; verifique na integração antes de confirmar reconciliação e cancelar/transferir.

### Classificadores Techify Decisions (v0.3.1)
Em Painel → Modelos e mídia → Ações por intenção → Modelo de decisão, Techify Decisions reutiliza a credencial Techify das Configurações. Selecione Decider Flash V1.2, Decider V1.2, Jev1.14, Gemini Decision1 ou GPT-6 Luna Decisions quando disponível no catálogo autenticado. Não pede outra chave. Usa API Decisions pelo proxy, não chat/completions. Salve antes de testar; teste pode consumir crédito. Configurações legadas permanecem intactas. Falha ou indisponibilidade não troca modelo automaticamente.

### Grupos e ajustes avançados das intenções
Por padrão nenhum grupo é enviado ao classificador, mesmo com “Todos os contatos individuais”. Em **Opções avançadas**, marque **Permitir em grupos autorizados** e selecione cada grupo. A lista é consultada no WhatsApp conectado ao abrir essa opção; **Atualizar grupos** consulta novamente. Use **Buscar grupo** para filtrar pelo nome ou identificador; os grupos marcados continuam selecionados mesmo fora do filtro. Falha de conexão mostra um aviso e não apaga a seleção. Somente grupos explicitamente selecionados podem usar aquela intenção. Intenções antigas sem uma lista explícita não autorizam grupos automaticamente.

Os botões **?** explicam campos avançados ao passar o mouse, focar pelo teclado ou tocar:
- **Duração máxima (segundos; 0 = sem limite)**: zero permite aguardar a resposta do contato sem prazo máximo, inclusive após reiniciar o sistema. Um valor positivo limita o tempo desde a abertura, incluindo esperas por contato/aprovação; não é intervalo de detecção. Intenções existentes conservam a duração já salva até você alterá-la.
- **Confiança mínima**: segurança mínima para aceitar a classificação; por exemplo, 0,85 corresponde a 85%. Valores maiores tornam a detecção mais seletiva. Abaixo do limite, ou com classificação ambígua, nada é executado e nenhuma aprovação é solicitada.
- **Dados para concluir a tarefa**: dados que a IA deve obter para executar o pedido, por exemplo data, horário, fuso e participantes de uma reunião. Não são palavras para reconhecer a intenção nem uma validação automática de campos.

As aprovações não são enviadas ao WhatsApp privado: ficam em **Intenções → Tarefas, aprovações e histórico**. Abra a tarefa, revise e clique em **Aprovar**. Os campos curtos podem dividir a linha no computador; textos longos continuam usando a largura inteira. A prioridade não aparece mais no cadastro.

O cadastro não exibe classificação incerta, capacidades necessárias ou parâmetros JSON. A IA preenche os argumentos das ferramentas selecionadas a partir do pedido e dos dados obtidos na conversa. Restrições técnicas antigas permanecem preservadas internamente; não é preciso programar para cadastrar uma intenção. Aprovações de operações que alteram dados ou escolhidas em “Ao reconhecer o pedido” são separadas da detecção: classificação abaixo da confiança mínima ou ambígua nunca cria uma aprovação.

Pedidos de informações também podem acionar intenções: uma descrição em tópicos (por exemplo, dados que podem ser solicitados) não precisa indicar uma ferramenta ou ação externa. A classificação considera o pedido mais recente; concluir uma tarefa anterior não impede reconhecer outro pedido na mesma conversa.
