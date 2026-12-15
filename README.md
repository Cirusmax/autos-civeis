# Autos Cíveis

Gabinete cível local, inspirado na organização visual do eproc. Projeto independente para treinamento, sem vínculo com tribunal. O usuário escreve os pronunciamentos; partes, processos e documentos são inventados. Juiz do gabinete: **Thiago Aquino**.

## Executar

Requer Node.js 24+ e pnpm:

```sh
pnpm install
pnpm start
```

Abra **http://localhost:3070**. `Iniciar.ps1` também inicia o aplicativo. Ctrl+C encerra o servidor. Ele escuta apenas em 127.0.0.1. Não exige Docker, PostgreSQL, serviços pagos ou conta de tribunal.

## O que funciona

- Painel com vários processos independentes, capa, partes, representantes, localizadores e eventos em ordem decrescente.
- Caso original de acidente de trânsito preservado. Novos casos de trânsito, vício de produto, cobrança contratual e negativação contestada, com nomes, valores, versões, pedidos e anexos próprios.
- Distribuição de processo pelo acervo local ou redação da inicial pelo LM Studio sobre um dossiê fixo. Documentos textuais completos, HTML e PDF.
- Minutas persistidas, cabeçalho pré-definido e assinatura com Thiago Aquino. O corpo do ato escrito pelo usuário é preservado.
- Emenda, citação, conciliação, contestação, réplica, especificação de provas, instrução, julgamento antecipado fundamentado pelo usuário e sentença.
- Requerimentos espontâneos, tutela, propostas de acordo, resposta e homologação após aceitação expressa.
- Reconvenção nos casos contratuais que a comportem, com resposta própria de 15 dias antes do prosseguimento.
- Embargos de declaração, contraditório em 5 dias quando determinado e julgamento pelo usuário, com reinício do prazo recursal.
- Apelação após sentença, contrarrazões de 15 dias e remessa ao Tribunal.
- Comunicação de agravo de instrumento vinculado à decisão e identificação do cabimento, sem suspensão automática da origem.
- Calendário manual da Vara com avanço conjunto dos autos ativos e preservação dos processos arquivados.
- Sorteios persistidos por processo e revisão. Repetir uma geração após falha não sorteia outra estratégia. Há variação de argumentos, momento da resposta, reconvenção, acordo e ausência de resposta.

## Protocolo e fila da secretaria

Ao clicar em **Assinar e juntar aos autos**, o sistema salva o pronunciamento, seu número de evento e a tarefa da secretaria na mesma transação do SQLite. O editor fecha com a confirmação do protocolo. A análise começa em segundo plano. O servidor local deve continuar aberto. Outros processos permanecem disponíveis para consulta e minuta.

A **Fila da secretaria** mostra cada processo, a etapa, a posição de espera e erros. Uma tarefa de cada vez usa o LM Studio. A fila gravada nos autos volta a funcionar após reiniciar o servidor. Uma falha libera o próximo processo. Confira a configuração e use **Tentar novamente** para repetir a tarefa, mantendo o evento assinado. Uma providência fora do catálogo pode continuar pendente mesmo com o modelo funcionando.

A distribuição fica salva antes da redação da inicial. Cada nova tentativa preserva as partes, valores e documentos do caso. Atos assinados têm prioridade sobre as certidões, seguidos das manifestações e das distribuições. A fila pode ceder a vez entre consultas ao modelo.

## Casos e calendário da Vara

A primeira abertura da edição 0.4 completa o acervo de demonstração até quatro processos ativos, com até três novas distribuições. Os originais mantêm a numeração, os prazos e os documentos. A rotina roda uma única vez. Em um diretório de teste configurado por AUTOS_DATA_DIR, o acervo adicional é opcional e depende de AUTOS_OPEN_DOCKET=1.

1. No painel, abra o processo pelo número e consulte **INIC1** e seus anexos no primeiro evento.
2. Em **Minutar**, escreva as providências, indique os destinatários e assine. A secretaria interpreta a ordem em segundo plano.
3. Use **Próxima pendência judicial** para chegar à próxima conclusão ou à publicação de uma decisão. Um pedido de prova pode resultar em resposta, juntada, esclarecimento ou diligência frustrada.
4. Os comandos de um dia, cinco dias e data específica percorrem as ocorrências intermediárias. A secretaria enfileira manifestações vencidas. Os autos que aguardam uma resposta ficam na data da diligência até o cumprimento, enquanto os demais acompanham o calendário. Uma falha pode ser retomada pela fila.
5. Para solicitar uma reação das partes, use **Andamentos das partes** dentro do prazo, antes de avançar até uma data posterior ao vencimento. O julgamento dos recursos pelo Tribunal continua fora desta versão.

Nas novas distribuições, uma história fixa por processo determina registros, versões e depoimentos. Só os documentos efetivamente juntados aparecem no leitor e nas exportações. Uma gravação, quando existente e disponível, é representada por um extrato escrito. A origem dos fatos fica no SQLite local e não é acessível pelo painel nem após o arquivamento. Quem tiver acesso aos bancos no disco poderá inspecioná-los. Os processos antigos mantêm o dossiê com que foram distribuídos.

O calendário desconta fins de semana, feriados nacionais fixos, 8 de dezembro, segunda a quarta de Carnaval, Semana Santa a partir de quarta e a suspensão de 20/12 a 20/01. Feriados municipais e suspensões extraordinárias exigem cadastro em **Calendário / feriados**. Não há sincronização com o tribunal. A janela de cada intimação é preservada depois do encerramento. A simulação usa uma contagem simplificada para os atos comuns e não contempla todas as modalidades especiais.

A ausência de resposta gera o evento de decurso. Cabe ao juiz apreciar suas consequências. Após sentença, inclusive extinção sem exame de mérito, a aplicação aguarda a publicação, a contagem em dias úteis e o encerramento dos prazos das partes. Não há recurso obrigatório. Para pedir uma reação, use **Andamentos das partes** enquanto houver prazo. A secretaria somente certifica o trânsito após verificar os registros e a inexistência de recursos pendentes. A baixa automática exige ordem expressa de arquivamento.

## LM Studio

Em **Integração LM Studio**, a gestão automática do Gemma 4 26B A4B QAT usa a instalação local do comando lms e o endereço de loopback na porta 1234. A primeira requisição pode levar mais tempo para carregar o modelo. O perfil gerenciado inicia com 8.192 tokens, uma previsão simultânea e liberação após dez minutos ocioso. A opção **Liberar memória agora** descarrega a instância ociosa. O botão de desativar a gestão interrompe novas ações automáticas do aplicativo. O temporizador de uma instância já carregada permanece até que ela saia da memória. As medições de chamadas, falhas e tempo de resposta são da sessão atual do servidor.

Para outros modelos ou configurações, use o carregamento manual e inicie o servidor na aba Developer ou execute

```sh
lms server start --port 1234
```

Em **Integração LM Studio**, use `http://127.0.0.1:1234/v1`, teste a conexão e salve o identificador do modelo carregado. Token é opcional, conforme configuração do LM Studio. O aplicativo aceita somente API HTTP de loopback, sem redirecionamento para outros servidores.

Usa `/v1/models` e `/v1/chat/completions`, com JSON Schema. Cada pedido informa parte, peça, ordem integral, data atual, variação permitida, dossiê estável e trechos recentes dos autos. O modelo escreve manifestações e iniciais, sem decidir no lugar do usuário. As reações são limitadas por regras de etapa e cabimento antes da chamada.

A resposta passa por validação de formato, tamanho e papel. JSON incompleto ou inválido não é juntado. No mesmo lote, as respostas só são incorporadas após a geração integral. O ato e a pauta permanecem salvos quando há falha. A geração tem limite de 240 segundos e 2.600 tokens de saída; peças devem ser concisas. Modelos variam em velocidade e aderência ao esquema.

A minuta aceita até 60.000 caracteres. A leitura integral de cada novo ato é identificada por processo, evento, versão, modelo e hash do texto. Ordens anteriores incorporadas expressamente voltam à análise. Os lotes usam estimativa BPE com margem, divisão adicional em caso de estouro da janela e referências ao original. Um trecho impossível de processar fica pendente. A interface mantém a opção de tentar novamente.

## Alcance e limites

O agravo é apresentado ao Tribunal; nos autos de origem aparece sua comunicação e referência, sem resultado recursal inventado. Ainda não há tramitação completa dos autos próprios do agravo, contraminuta, decisão de relator, acórdão ou retorno do julgamento. A apelação termina na remessa ao Tribunal. Recursos especial/extraordinário, agravo interno, cumprimento de sentença, liquidação, execução, incidentes complexos, terceiros, perícia interativa e Juizado Especial não são executados nesta versão. Veja [RITO-CIVEL.md](RITO-CIVEL.md) para o mapa de cobertura e fontes.

As audiências produzem termos textuais a partir do dossiê. Não há audiência audiovisual, OCR, upload de arquivos externos, fotografia gerada de acidente ou assinatura digital válida. A primeira audiência de conciliação do fluxo básico termina sem acordo; propostas posteriores podem variar. O relógio é virtual, controlado pelo usuário e próprio de cada processo, sem sincronismo com o tempo real.

## Dados e publicação do código

- `data/autos.sqlite`: processo original, com migração de apresentação e agendamento da pendência antiga.
- `data/cases/<uuid>.sqlite`: novos processos, isolados do original.
- `data/config.local.json`: endereço, modelo e eventual token, apenas no computador.
- `AUTOS_DATA_DIR` e `PORT`: permitem diretório e porta separados para testes.
- Exportação JSON contém somente autos do processo selecionado, sem token ou configurações.

`data/`, `node_modules/`, `.env` e logs são ignorados pelo Git. Não inclua capturas de processos reais, dados de clientes ou credenciais no repositório público. O código independente está sob MIT; fontes e elementos visuais têm atribuições próprias em [VISUAL.md](VISUAL.md).

## Verificação

```sh
pnpm test
```

Testes cobrem persistência, atos preservados, isolamento de processos, cabeçalhos e PDFs, validação da IA com servidor de teste, elegibilidade recursal, embargos/apelação, reconvenção, calendário, eventos anteriores à contestação, ausência de resposta e idempotência.

## Movimentações lidas do pronunciamento

Ao assinar, o LM Studio classifica o texto do juiz, sem reescrevê-lo. Uma decisão que indefere tutela e concede gratuidade gera o movimento principal **Não Concedida a Medida Liminar**, com DEC1, e o complementar **Concedida a gratuidade da justiça**, referindo o mesmo evento. Os resultados suportados incluem concessão, negativa, concessão parcial e revogação de liminar/gratuidade, além de resultados de sentença.

Cada classificação registra o trecho literal que a fundamenta, consultável nos detalhes do evento. A validação rejeita códigos desconhecidos, trechos ausentes e resultados contraditórios para a mesma matéria e parte. O modelo é instruído a distinguir decisão atual, relato de pedido, decisão anterior e apreciação adiada. Isso reduz erros, mas continua exigindo conferência humana.

Se houver falha, consulte a fila e use **Tentar novamente**. A revisão de atos antigos nos detalhes do evento preserva o texto original e não repete automaticamente as ordens anteriores.

## Mandados, ofícios e secretaria

Ordens expressas de citação, intimação ou constatação por oficial de justiça geram **Expedição de mandado**, documento MAND, recebimento pelo oficial e posterior juntada da certidão. Oficiar um destinatário gera ofício e sua resposta, sem atribuir a tarefa falsamente ao oficial de justiça. Tudo ocorre exclusivamente dentro do ambiente local de treinamento: nenhum expediente é transmitido para pessoas ou órgãos reais.

O resultado da diligência é sorteado e persistido, podendo ser positivo ou negativo. O texto da certidão é preenchido por modelo documental local sobre esse resultado; não é prova externa nem julgamento pela IA. A falta de endereço cadastrado impede resultado positivo de uma diligência pessoal. Mandados e certidões têm documentos próprios e referências à ordem e à expedição.

A citação negativa retorna conclusa, sem iniciar contestação. A positiva pode abrir a resposta a partir da juntada; se a providência original previa conciliação, mantém esse caminho antes da defesa. Os demais retornos ficam conclusos para apreciação. Mantida a liberação de minutas após cumprimento e conclusão pela secretaria; não foi removido o fluxo de conclusão confirmado pelo usuário.

## Documentos da defesa

A contestação é preparada junto com três anexos completos e identificados por código: procuração e dois documentos de suporte apropriados ao assunto. Podem ser declaração do condutor e demonstrativo dos danos; registro de atendimento e declaração da fornecedora; condições contratuais e mensagens de revisão; ou extrato de cobrança e declaração dos registros da contratação.

Esses documentos derivam de fatos permitidos no dossiê. Declaração unilateral não se transforma em perícia, extrato de cobrança não comprova assinatura, orçamento não vira pagamento e ausência de laudo continua expressa. O pedido à IA contém os documentos preparados; a resposta confirma os códigos citados. Anexos inesperados ou códigos indisponíveis impedem a juntada do lote. A relação documental é acrescentada ao texto e cada anexo tem leitura integral e PDF próprios.

Uma defesa antiga sem suporte pode receber **Juntada de documentos à contestação**, com petição de juntada, anexos e referência ao evento anterior, preservando o corpo original. A complementação é idempotente.

## Gabinete → secretaria por leitura do ato

O seletor de providência foi retirado da minuta. Ao assinar, o texto é enviado ao LM Studio para identificar resultados da decisão e o plano de cumprimento: destinatários, peças esperadas, prazo e dependências. Um despacho determinando réplica à parte requerente cria a intimação da autora e o prazo, mesmo que uma interface antiga tenha enviado a opção Apenas juntar o ato.

A secretaria executa os caminhos disponíveis: emenda, citação, conciliação, réplica, especificação de provas, manifestações/documentos, ciência, instrução, resposta à reconvenção, embargos, contrarrazões, acordo, conclusão e sentença, além de mandados e ofícios. Os trechos literais da ordem ficam registrados no plano do evento. A IA interpreta o que o juiz escreveu; não escreve novo ato judicial para justificar uma etapa.

Ordens independentes podem abrir intimações com destinatários e prazos próprios. Ordens expressamente dependentes aguardam a resposta anterior. Se essa resposta não vier, ou uma diligência prévia falhar, o processo retorna concluso e as ordens dependentes ficam para apreciação do juiz. Uma ordem não suportada ou ambígua aparece como pendência de revisão, em vez de desaparecer num movimento genérico. O catálogo é limitado aos caminhos implementados, não a todos os incidentes do CPC.

A retomada de um último despacho que ficou sem cumprimento preserva texto, documento e assinatura, cria somente os atos da secretaria e evita duplicá-los numa nova tentativa. Atos históricos anteriores a outro pronunciamento não têm suas ordens reexecutadas automaticamente.

## Certidões da secretaria e ordens por referência

A leitura do ato recebe o histórico integral dos despachos, decisões e sentenças, sem substituir seus textos. A ordem atual dirige o cumprimento. “Cumpra-se o evento 18” resolve o pronunciamento indicado e suas referências expressas; menções históricas não reativam ordens. Referência ausente, posterior ou circular interrompe o cumprimento com uma pendência visível.

Na distribuição de novos autos a conferência cadastral inicial é juntada como **CERTRIAG1** na primeira conclusão. Nenhum processo antigo recebe uma triagem retroativa. A triagem posterior requer ordem judicial expressa no ato ou em ordem incorporada. A secretaria usa o conteúdo dos documentos em lotes para atender a uma ordem de revisão ou conferência. A certidão específica relata apenas os achados pertinentes. Não há consulta a cadastros externos.

As certidões de decurso e de trânsito são elaboradas pelos registros do processo e pelo relógio, sem uma nova análise dos anexos. Embargos de declaração interrompem a contagem e o julgamento exige nova publicação. Apelação pendente e recurso vinculado sem baixa impedem a certificação. O sistema indica como **Sem efeito** a sequência automática prematura reconhecida em autos da versão anterior, mantendo todos os documentos e horários. Veja as fontes em [RITO-CIVEL.md](RITO-CIVEL.md).

A conclusão subsequente aguarda a certidão. Se a IA falhar, a tarefa e o erro permanecem no processo, com opção de retomar; não é necessário assinar outro despacho. A interface deixou de oferecer o movimento genérico como alternativa ao cumprimento de uma ordem. Operações ainda indisponíveis continuam explicitamente pendentes: uma certidão não finge executar penhora, transferência, pesquisa externa ou qualquer ato não realizado.

## Classificação por referências ao texto assinado

Movimentos, diligências, providências e pendências compartilham um protocolo de referências: o aplicativo divide o ato e as ordens expressamente incorporadas em trechos identificados, e a IA escolhe um ID. O texto usado na classificação é recuperado pelo aplicativo, preservando acentos, grafia original, marcação e negações. A IA não redigita a citação. Os validadores de origem, tipo, limites e contradições continuam ativos.

A leitura integral dos atos históricos ocorre em uma etapa separada, cujo resultado não contém ordens executáveis. O planejador recebe apenas a ordem atual, os atos expressamente incorporados e o contexto processual necessário. Isso evita que um despacho anterior de triagem seja convertido em cumprimento de um novo despacho de custas. Intimações mistas para custas e documentos de hipossuficiência são tratadas como cumprimento pela parte intimada, sem presumir concessão ou indeferimento de gratuidade.

Respostas estruturadas inválidas recebem uma tentativa automática de correção. Se ela também falhar, a pendência registra o motivo atualizado sem alterar o ato ou inventar andamentos. Isso elimina a dependência de cópia textual pela IA; não equivale a uma garantia de interpretação jurídica infalível ou de disponibilidade permanente do modelo.
