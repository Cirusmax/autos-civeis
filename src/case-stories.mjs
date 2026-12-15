import {court} from './court.mjs';
const courtOfficer=court.bailiff;
// Documents are text records. Only public documents are distributed. Other
// records have an identified source and can be produced only by that source.
export const money=value=>value.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}).replace(/[\u00a0\u202f]/g,' ');
export const doc=(code,title,author,...lines)=>({code,title,author,body:lines.join('\n')});
const record=(document,summary,outcome='positive')=>({document,summary,outcome});
const unavailable=summary=>({summary,outcome:'negative'});
const expertReport=(expert,object,method,result,limit)=>record(
 doc('LAUDO2','Laudo pericial sobre '+object,expert,'LAUDO PERICIAL','Objeto: '+object,'Responsável: '+expert,
  'Método: '+method,'Resultado do exame: '+result,'Limites da conclusão: '+limit,'Atribuição de responsabilidade não integra este exame.'),
 'Apresento o resultado do exame de '+object+' e os limites dos elementos analisados.');
const testimony=(witness,occupation,statement)=>record(
 doc('TEST2','Termo de depoimento de '+witness,witness,'TERMO DE DEPOIMENTO','Nome: '+witness,'Ocupação: '+occupation,
  'Indagação: o que presenciou pessoalmente?','Resposta: '+statement,'Encerramento: o relato acima foi lido e confirmado pela pessoa ouvida.'),
 'A pessoa indicada prestou o depoimento reproduzido em termo próprio.');

export function storyFor(type,c){
 const start=c.pick('days',[0,4,8,13,19,24]);
 const day=n=>c.br(start+n),ref=c.num('ref',6),protocol=c.num('protocol',6);
 const version=c.pick('version',[0,1,2]);
 const story={traffic,negative,contract,consumer}[type]({...c,day,ref,protocol,version});
 story.records.witness=testimony(c.witness,story.occupation,story.statement);
 return story;
}

function traffic({pick,num,day,ref,protocol,version:v,claimant:a,defendant:b,witness,expert,contact}){
 const when=day(41),time=pick('time',['08:24','11:16','15:27','17:46','18:12']);
 const major=pick('major',['Avenida das Palmeiras','Avenida do Contorno','Avenida das Lagoas','Avenida dos Sabiás']);
 const minor=pick('minor',['Rua Pioneira','Rua Violeta','Rua dos Jacarandás','Rua Olinda']);
 const vehicle=pick('vehicle',['Fiat Argo','Renault Sandero','Hyundai HB20','Peugeot 208']);
 const other=pick('other',['Volkswagen Polo','Jeep Renegade','Nissan Kicks','Chevrolet Onix']);
 const shop=pick('shop',['Mercado Andorinha','Empório Sete Colinas','Padaria Estrada Real']);
 const garage=pick('garage',['Oficina Ipê','Funilaria Bela Vista','Oficina da Ponte']);
 const parts=num('parts',4),labor=pick('labor',[1340,2100,2880]),tow=pick('tow',[260,320,440]);
 const total=parts+labor,value=total+tow;
 const signal=['a placa de parada estava visível','a placa de parada estava encoberta por folhagem','a placa de parada estava visível'][v];
 const statement=[
  'Vi o carro que vinha pela transversal passar direto pela faixa de retenção. Consegui ver os faróis do outro, mas não medi a velocidade.',
  'O caminhão de entregas me tapou a visão da esquina. Ouvi uma freada e vi os carros só depois do choque. Havia galhos junto da placa.',
  'Vi o carro da transversal parar antes da faixa e sair devagar. O que vinha pela avenida apareceu por trás de um ônibus. Não sei dizer a velocidade.'
 ][v];
 const footage=record(doc('IMAG2','Extrato de imagens da câmera externa',shop,'REGISTRO DE IMAGENS DO CRUZAMENTO','Origem: '+shop+' • câmera da entrada','Data: '+when,'Referência: '+protocol,
   'Hora | Imagem | Observação',
   time+':08 | '+other+' junto à faixa | '+['Rodas em movimento','Rodas em movimento','Imóvel por dois segundos'][v],
   time+':11 | '+other+' inicia travessia | '+['Sem imobilização visível','Folhagem encobre a placa','Ônibus encobre parte da avenida'][v],
   time+':13 | Contato lateral | Região dianteira direita do '+vehicle,
   '\nExtrato descritivo de três quadros preservados a pedido do gerente. O equipamento não registra a velocidade.'),
   'Localizamos os quadros preservados da câmera da entrada, com vista parcial da avenida.');
 const archive=pick('camera',['available','inconclusive','erased','clarify','outage','silent']);
 const camera={archive,issuer:shop,when,time,...({
  available:footage,
  inconclusive:record(doc('IMAG2','Extrato de imagens da câmera externa',shop,'REGISTRO DE IMAGENS DO CRUZAMENTO','Origem: '+shop,'Data: '+when,'Referência: '+protocol,
   'Hora | Imagem | Observação',time+':08 | Passeio | Veículos fora do enquadramento',time+':16 | Veículos parados | Placas ilegíveis',
   '\nA câmera não registra a faixa de retenção nem o ponto de contato.'),
   'A gravação preservada mostra apenas o passeio. Não foi possível identificar a dinâmica da colisão.','partial'),
  erased:unavailable('O arquivo de '+when+' foi sobrescrito em '+day(26)+', depois do período de retenção de 15 dias. Não houve preservação de cópia.'),
  clarify:{summary:'Para localizar o trecho, solicitamos que o juízo especifique a data e a faixa de horário do acidente.',outcome:'partial',afterClarification:footage},
  outage:unavailable('O gravador da loja contabilizou perda de energia no intervalo solicitado. Não há quadros recuperáveis do cruzamento.'),
  silent:{outcome:'silent'}
 })[archive]};
 const prior=pick('old',['riscos na porta traseira esquerda','avaria no retrovisor esquerdo']);
 const event=`Em ${when}, às ${time}, o ${vehicle} de ${a}, em circulação pela ${major}, colidiu com o ${other} de ${b}, que vinha pela ${minor}. Não houve feridos.`;
 return {
  subject:'Responsabilidade civil · Acidente de trânsito',action:'Ação de indenização por danos materiais',value,event,urgency:false,
  allegation:`Segundo ${a}, o outro veículo ingressou no cruzamento sem aguardar a passagem de quem seguia pela avenida. O impacto atingiu o conjunto óptico e a lateral dianteira direita do ${vehicle}. Foi necessário remover o veículo de guincho.`,
  evidence:`O registro de ocorrência nº ${ref} reúne os relatos prestados depois da colisão. A ${garage} orçou o reparo em ${money(total)}. O transporte custou ${money(tow)}, conforme recibo. O orçamento não foi apresentado como pagamento do reparo.`,
  reason:'Sustenta que a perda patrimonial corresponde à restauração do veículo e ao custo de removê-lo. A dinâmica do ingresso na avenida é controvertida.',
  claim:`Requer condenação ao ressarcimento de ${money(value)}, soma do reparo e do guincho, com atualização e juros.`,
  occupation:'comerciante',topic:'o ingresso dos veículos no cruzamento',statement,
  proofRequest:`Requer, se necessário, ofício ao estabelecimento ${shop} para informar se há imagens e à Prefeitura para esclarecer a sinalização da via.`,
  truth:{summary:['Travessia sem pausa na linha de retenção.','O galho ocultava a placa e a testemunha tinha a visão obstruída.','Parada na faixa seguida de travessia com visibilidade prejudicada pelo ônibus.'][v],preexisting:prior},
  authorStrategy:'Demonstre o ponto de impacto e separe a despesa efetiva de remoção do custo estimado do reparo. Evite afirmar a existência de vídeo sem resposta do comércio.',
  defense:`Aceito que os veículos se tocaram, mas contesto ter ingressado de uma vez na avenida. Recordo ter reduzido antes da esquina. O ${vehicle} surgiu quando eu já havia iniciado a travessia. Não tenho medição de velocidade. Peço que se esclareça a extensão das avarias anteriores.`,
  defenseStrategy:'Confronte o orçamento com o registro de danos contemporâneo e peça a verificação da sinalização na data do fato.',
  initial:[
   doc('BO4','Registro de ocorrência de trânsito','Plantão de Trânsito de Vila Aurora','REGISTRO DE OCORRÊNCIA DE TRÂNSITO','Registro: '+ref,'Fato: '+when+' às '+time,'Local: '+major+' com '+minor,'Veículo A: '+vehicle+' • '+a,'Veículo B: '+other+' • '+b,
    'Descrição: as partes compareceram ao plantão depois da remoção. Houve contato entre a lateral dianteira direita do veículo A e a esquerda do veículo B. A parte A relata avanço da transversal. A parte B diverge da descrição. Não houve atendimento médico.',
    'Pessoa indicada no local: '+witness+'.','Observação: nenhum agente presenciou a colisão. Não houve levantamento pericial neste registro.'),
   doc('ORC5','Orçamento de reparo nº '+protocol,garage,'ORÇAMENTO DE FUNILARIA E MECÂNICA','Emissão: '+day(39),'Cliente: '+a,'Veículo: '+vehicle,'Oficina: '+garage,
    'Item | Quantidade | Valor','Farol e para-lama direitos | 1 conjunto | '+money(parts),'Montagem e pintura | 1 serviço | '+money(labor),'Total | | '+money(total),'\nResponsável pelo orçamento: '+contact+'. Serviço sujeito à aprovação do cliente.'),
   doc('REC6','Recibo de remoção','Guinchos Via Sol','RECIBO DE TRANSPORTE','Data: '+when,'Contratante: '+a,'Origem: '+major+' com '+minor,'Destino: '+garage,'Valor recebido: '+money(tow),'Recebemos a quantia acima pela remoção do '+vehicle+' em plataforma.'),
   doc('CRO7','Croqui descritivo do cruzamento',a,'CROQUI DA PARTE AUTORA','Local: '+major+' com '+minor,'Referência: '+shop+' na esquina nordeste.',
    'Via | Sentido declarado | Veículo',major+' | Sul para norte | '+vehicle,minor+' | Leste para oeste | '+other,'\nPonto indicado de contato: primeira faixa da avenida. Desenho descritivo, sem escala nem medição.')
  ],
  defenseDocs:[
   doc('DECL3','Declaração sobre a dinâmica da colisão',b,'DECLARAÇÃO SOBRE A COLISÃO','Declarante: '+b,'Data do fato: '+when,'Veículo: '+other,'Ao entrar na avenida olhei para os dois lados. Vi o outro veículo apenas quando já atravessava. Não consigo estimar a distância que nos separava antes do contato.'),
   doc('REG4','Ficha de vistoria do veículo da parte ré','Centro Automotivo Vila Nova','FICHA DE ENTRADA','Data: '+day(40),'Cliente: '+b,'Veículo: '+other,'Constatação visual: amassamento da lateral esquerda, junto à porta dianteira. Não foi avaliada a velocidade nem o automóvel de terceiro.')
  ],
  reply:[doc('MENS2','Conversas com a oficina sobre os itens orçados',a,'MENSAGENS COM A OFICINA','Interlocução: '+garage,
    '['+day(38)+' 10:35] '+a+': O orçamento inclui as marcas do lado esquerdo?','['+day(38)+' 10:42] '+contact+': Não. Só as peças do lado dianteiro direito e a pintura da área do impacto.')],
  specialty:'Engenharia mecânica e reconstrução de acidentes',
  records:{
   camera,
   records:record(doc('REG2','Ficha de manutenção da sinalização','Mobilidade de Vila Aurora','FICHA DE SINALIZAÇÃO VIÁRIA','Local: '+minor+' com '+major,'Data da vistoria: '+when,'Posição: aproximação da transversal.',
    'Registro do fiscal: '+signal+'. '+(v===1?'Foi solicitada poda no local.':'A retenção horizontal estava conservada.')),
    'O setor de mobilidade localizou o registro de vistoria da sinalização no dia do acidente.'),
   inspection:record(doc('REL2','Relato da constatação no cruzamento',courtOfficer,'TERMO DE CONSTATAÇÃO','Local: '+minor+' com '+major,'Ponto de referência: '+shop,
    'Observei a presença de placa de parada na via transversal e uma câmera externa voltada para o passeio. A situação observada na visita não estabelece o ângulo de gravação ou a visibilidade na data do acidente.'),'A inspeção se limitou às características visíveis do cruzamento no dia da visita.'),
   garage:record(doc('HIST2','Histórico de ingresso na oficina',garage,'FICHA DE RECEPÇÃO','Entrada: '+when,'Veículo: '+vehicle,'Responsável: '+contact,'Estado declarado na recepção: '+prior+' antes do acidente.',
    'Serviço solicitado: estimativa de reparo dianteiro direito. Não foram incluídas as marcas do lado esquerdo.'),'A oficina localizou a ficha de recepção do veículo e a descrição das avarias.'),
   expert:expertReport(expert,'a compatibilidade das avarias','Confronto dos pontos de contato do registro nº '+ref+' com os itens de reparo.',
    'A deformação descrita na lateral dianteira direita é compatível com os itens do orçamento. As avarias no lado esquerdo ficam fora da área orçada.',
    'Não há medições de frenagem nem dados suficientes para aferir a velocidade ou afirmar que um veículo parou.'),
   police:record(doc('REG2','Extrato do atendimento de trânsito','Plantão de Trânsito de Vila Aurora','EXTRATO DE ATENDIMENTO','Ocorrência: '+ref,'Data do fato: '+when,'Natureza: colisão sem lesões.',
    'A equipe registrou relatos das partes após a remoção. Não há gravação de viatura ou laudo de dinâmica vinculado à ocorrência.'),'O plantão confirmou a origem e os limites do registro da ocorrência.')
  }
 };
}

function consumer({pick,num,day,ref,protocol,version:v,claimant:a,defendant:b,witness,expert,contact}){
 const value=num('price',4)+1200;
 const product=pick('appliance',[
  ['refrigerador Boreal 410','refrigeração insuficiente','temperatura acima da selecionada','falha de fábrica no sensor interno'],
  ['lavadora Brisa 12 kg','interrupção do ciclo','paradas durante o programa normal','defeito de fabricação na placa de controle'],
  ['forno elétrico Estação 60','aquecimento irregular','variações de temperatura durante o uso','defeito de origem no termostato']
 ]);
 const [item,defect,observed,issue]=product;
 const serial=num('serial',7),price=money(value),purchased=day(72),delivered=day(69),complaint=day(65);
 const center=pick('service',['Assistência Técnica Primavera','Central Técnica do Vale','Oficina Doméstica Serra Azul']);
 const result=['O exame identificou '+issue+'. O sintoma persistiu em bancada.','O aparelho funcionou em bancada. A alimentação no imóvel apresentou oscilações simultâneas ao sintoma.','O sintoma foi intermitente e não se reproduziu no período de avaliação. Não foi possível determinar sua origem.'][v];
 const visit=['Aguardando componente, sem data de fornecimento.','Recomendada avaliação da instalação elétrica, sem intervenção no equipamento.','Visita cancelada pelo posto técnico por indisponibilidade de agenda.'][v];
 return {
  subject:'Direito do consumidor · Vício de produto',action:'Ação de restituição do preço com pedido de tutela de urgência',urgency:true,value,
  event:`Em ${purchased}, ${a} adquiriu de ${b} um ${item}, número de série ${serial}, por ${price}. O produto foi entregue em ${delivered}. Em ${complaint}, abriu o atendimento nº ${protocol} pela ocorrência de ${defect}.`,
  allegation:'Relata '+observed+' desde os primeiros usos. Afirma ter seguido as orientações disponíveis no manual e aguardado o atendimento indicado pela loja. Passado mais de um mês, o produto permanece no imóvel e o problema persiste.',
  evidence:'A nota de venda indica preço e número de série. A conversa com o atendimento e o comprovante de abertura do chamado documentam a reclamação. Não foi entregue comprovante de reparo concluído.',
  reason:'A parte autora relata dificuldades para manter a rotina doméstica e falta de recursos para adquirir outro aparelho enquanto aguarda solução do chamado.',
  claim:'Requer substituição provisória em tutela de urgência. Ao final, pede restituição de '+price+' mediante devolução do aparelho, com atualização e juros. Pede inversão do ônus da prova.',
  occupation:'responsável pelo recebimento na portaria',topic:'o recebimento da mercadoria e as visitas registradas no prédio',
  proofRequest:'Pede ofício à '+center+' para obter o histórico da ordem de serviço e, se preciso, exame do aparelho.',
  statement:'Recebi a caixa na portaria e acompanhei a entrega na unidade. A embalagem não tinha rasgos. O aparelho não foi ligado enquanto estive lá. A portaria não registra todos os prestadores que entram pela garagem.',
  truth:{summary:result,service:visit},
  authorStrategy:'Distinguir a entrega do produto em embalagem íntegra do funcionamento posterior. Peça documentos do atendimento e ofereça devolução contra restituição.',
  defense:'A fornecedora reconhece a venda e o chamado. Sustenta que era necessário verificar as condições de instalação e que o produto não passou por exame conclusivo no atendimento da loja. Impugna a restituição imediata e oferece nova avaliação.',
  defenseStrategy:'Demonstrar as tentativas de encaminhamento e pedir avaliação antes de atribuir a origem do problema à fabricação ou ao uso.',
  initial:[
   doc('NOTA4','Nota de venda nº '+ref,b,'NOTA DE VENDA','Pedido: '+ref,'Data: '+purchased,'Cliente: '+a,'Fornecedor: '+b,'Número de série: '+serial,
    'Produto | Quantidade | Valor',item+' | 1 | '+price,'Total | | '+price,'\nForma de pagamento: transferência. Situação no caixa: recebido.'),
   doc('MENS5','Conversas sobre a falha do aparelho',a,'MENSAGENS DO ATENDIMENTO','Atendimento: '+protocol,
    '['+complaint+' 08:17] '+a+': Desde que chegou tenho notado '+observed+'. Como peço a troca?',
    '['+complaint+' 08:34] '+contact+': Antes da troca preciso abrir um chamado técnico. Me confirme o número de série.',
    '['+complaint+' 08:38] '+a+': É '+serial+'.','['+day(18)+' 09:12] '+a+': Continuo com o problema. Ainda não recebi data para a solução.'),
   doc('PROT6','Comprovante de abertura de chamado',b,'SOLICITAÇÃO DE ASSISTÊNCIA','Protocolo: '+protocol,'Abertura: '+complaint,'Descrição: '+defect,'Posto indicado: '+center,'Próxima etapa: contato com o cliente para avaliação.')
  ],
  defenseDocs:[
   doc('ATEND3','Registro interno de atendimento nº '+protocol,b,'ACOMPANHAMENTO DO ATENDIMENTO','Pedido: '+ref,'Série: '+serial,'Cliente: '+a,
    'Data | Canal | Registro',complaint+' | Aplicativo | '+defect,day(64)+' | Interno | Encaminhado ao posto técnico',day(26)+' | Retorno | Aguardando posição do posto',
    '\nAnotação da equipe: conferir instalação antes de concluir sobre a causa.'),
   doc('REC4','Canhoto de entrega do pedido nº '+ref,b,'RECIBO DE ENTREGA','Pedido: '+ref,'Entrega: '+delivered,'Recebimento na portaria: '+witness,'Ressalvas: embalagem sem avarias externas. Não foi realizado teste funcional.')
  ],
  reply:[doc('PROT2','Consulta ao chamado após o encaminhamento',a,'CONSULTA DO CLIENTE','Emissão: '+day(9),'Protocolo: '+protocol,'Situação no portal: em acompanhamento.','Não há data de encerramento ou indicação de peça substituída.')],
  specialty:'Engenharia elétrica e equipamentos domésticos',
  records:{
   records:record(doc('HIST2','Histórico da ordem de serviço',center,'SERVIÇO AUTORIZADO','Chamado: '+protocol,'Equipamento: '+item,'Série: '+serial,
    'Data | Registro | Situação',day(64)+' | Recebimento | Aberta',day(56)+' | Equipe de campo | '+visit,'\nNão consta comprovante de conclusão do reparo.'),'Localizamos o atendimento vinculado à série informada.'),
   bank:record(doc('EXTR2','Extrato do pagamento do pedido','Cooperativa Local Aurora','COMPROVANTE DE TRANSFERÊNCIA','Pagador: '+a,'Beneficiário: '+b,'Pedido: '+ref,'Data | Situação | Valor',purchased+' | Transferência liquidada | '+price,'\nPesquisa limitada à transferência informada.'),'O pagamento foi localizado na data da compra.'),
   expert:expertReport(expert,'o funcionamento do equipamento','Inspeção do '+item+', série '+serial+', e comparação das condições do imóvel e da bancada.',result,'O ensaio descreve as condições observadas e não data o início de uma falha intermitente.'),
   inspection:record(doc('REL2','Termo de constatação do equipamento',courtOfficer,'CONSTATAÇÃO NO IMÓVEL','Produto: '+item,'Série visível: '+serial,'Verificação: o aparelho permanece no endereço da parte autora, sem dano exterior aparente. Não foi realizado ensaio de funcionamento.'),'Foi identificado no endereço um aparelho com a série indicada na nota de venda.')
  }
 };
}


function contract({pick,num,day,ref,protocol,version:v,claimant:a,defendant:b,witness,expert,contact}){
 const project=pick('project',['catálogo da coleção de inverno','guia de montagem para lojistas','mostruário para representantes']);
 const value=num('value',4)+2800,pages=pick('pages',[24,32,48,60]);
 const balance=money(value),total=money(value+1500);
 const signed=day(104),delivered=day(65),review=day(61),due=day(45),edition=day(56);
 const defect=pick('defect',['seis referências de acabamento trocadas','quatro produtos com medidas divergentes','cinco legendas atribuídas ao modelo errado']);
 const audit=[
  'A planilha original do cliente já contém as divergências. A segunda edição incorporou a planilha retificada.',
  'A primeira edição diverge da planilha original. A segunda corrigiu as legendas, mas duas fichas continuam com medidas trocadas.',
  'O material inicial tinha divergências. Foram corrigidas na segunda edição, baixada pelo cliente no dia seguinte ao envio.'
 ][v];
 const revision=v===1?'O servidor recusou a atualização por limite de espaço.':'O arquivo atualizado foi disponibilizado na pasta compartilhada.';
 const seen=v===0?'Nenhum acesso externo à revisão aparece no período.':v===1?'Apenas a primeira edição ficou disponível para consulta.':'Usuário da contratante baixou a revisão em '+day(55)+'.';
 const platform=pick('host',['Hospeda Sul','Pasta Azul','Servidores Canastra']);
 return {
  subject:'Direito contratual · Cobrança de serviços',action:'Ação de cobrança de serviços editoriais',value,urgency:false,reconvention:true,
  event:`Em ${signed}, ${a} assumiu a criação do ${project} de ${b}, com ${pages} páginas. O preço foi de ${total}. Houve adiantamento de R$ 1.500,00. A parcela final de ${balance} venceu em ${due}.`,
  allegation:`A parte autora afirma ter disponibilizado o projeto em ${delivered} pelo serviço ${platform}. Depois da solicitação de revisão de ${review}, comunicou nova remessa em ${edition}. Alega que não recebeu a parcela final, apesar da cobrança posterior.`,
  evidence:'O contrato define escopo, revisão e vencimento. As mensagens demonstram comunicação de entrega e de ajustes. O recibo de envio inicial identifica o arquivo disponibilizado.',
  reason:'Sustenta que os ajustes estavam incluídos no trabalho contratado e que enviou a versão revista antes da data de vencimento. Afirma que a contratante deixou de apontar defeitos específicos após a segunda remessa.',
  claim:`Requer o pagamento do saldo de ${balance}, com juros e atualização a partir do vencimento, abatido o adiantamento já recebido.`,
  occupation:'assistente de produção',topic:'o acompanhamento das remessas',
  proofRequest:'Requer que a plataforma informe datas, versões disponíveis e acessos caso se negue o recebimento.',
  statement:[
   'A equipe comercial me encaminhou uma tabela substitutiva alguns dias depois da primeira entrega. Vi o envio da tabela, mas não participei da aprovação final.',
   'Tentei baixar a revisão. A pasta ainda exibia o arquivo da semana anterior. Enviei uma captura da tela à coordenação. Não vi a tela de quem fez o envio.',
   'Usei a versão revista na reunião comercial da manhã seguinte. Não tinha poderes para aceitar o serviço em nome da contratante.'
  ][v],
  truth:{summary:audit,transmission:revision+' '+seen},
  authorStrategy:'Distinguir remessa, recebimento e aprovação. Destacar que a revisão estava prevista e pedir a comparação com a planilha de origem.',
  defense:`O apontamento da equipe em ${review} foi o seguinte: ${defect}. A comunicação de nova remessa não equivale a aceite. A empresa sustenta que os arquivos não poderiam ser usados sem revisão e pede abatimento ou restituição, conforme a prova da utilidade do serviço.`,
  defenseStrategy:'Documentar quais erros afetam o uso da edição entregue. Evitar alegar pagamento integral ou impossibilidade técnica sem prova.',
  initial:[
   doc('CONTR4','Contrato de prestação de serviços nº '+ref,a,'CONTRATO DE PRESTAÇÃO DE SERVIÇOS','Data: '+signed,'Prestador: '+a,'Contratante: '+b,'Objeto: '+project+', '+pages+' páginas.',
    'Cláusula 1 — A contratante fornece a planilha de produtos. Cabe ao prestador diagramar o material e conferir a correspondência com a planilha.',
    'Cláusula 2 — O preço inclui uma rodada de revisão. O arquivo será disponibilizado até '+delivered+'.',
    'Parcela | Data | Valor','Adiantamento | '+signed+' | R$ 1.500,00','Saldo | '+due+' | '+balance,'Total | | '+total,
    '\nAceite registrado na via das partes. Representante da contratante: '+contact+'.'),
   doc('MENS5','Conversas sobre a revisão do projeto',a,'CONVERSAS SOBRE A ENTREGA','Projeto: '+project,
    '['+delivered+' 16:08] '+a+': Compartilhei o PDF com a equipe. Confere se chegou?',
    '['+review+' 09:30] '+contact+': Abrimos, mas encontrei '+defect+'. Vou mandar a lista.',
    '['+edition+' 14:18] '+a+': Acabei de enviar a revisão. Me avisem se a pasta não atualizar.'),
   doc('PROT6','Recibo de compartilhamento da primeira edição',platform,'RECIBO DE COMPARTILHAMENTO','Pasta: '+protocol,'Envio: '+delivered+' às 16:02','Remetente: '+a,'Equipe convidada: '+b,'Arquivo: catalogo-'+ref+'-v1.pdf','O registro atesta disponibilização da primeira edição. Não confirma aceite.')
  ],
  defenseDocs:[
   doc('REL3','Relatório de conferência da primeira edição',b,'CONFERÊNCIA EDITORIAL','Responsável: '+contact,'Revisão: '+review,'Projeto: '+ref,
    'Bloco | Ocorrência | Encaminhamento','Fichas comerciais | '+defect+' | Revisar com a planilha','Paginação | '+pages+' páginas | Sem ressalva',
    '\nNão houve validação da edição posterior neste relatório.'),
   doc('REC4','Recibo de adiantamento contratual',a,'RECIBO DO ADIANTAMENTO','Data: '+signed,'Contratante: '+b,'Destinatário: '+a,'Contrato: '+ref,'Valor: R$ 1.500,00','Recebi o adiantamento previsto para início do projeto. Este recibo não quita o saldo contratual.')
  ],
  reply:[doc('REG2','Índice local do arquivo de revisão',a,'ÍNDICE DE EXPORTAÇÃO','Projeto: '+ref,'Arquivo: catalogo-'+ref+'-v2.pdf','Exportado em: '+edition+' às 14:04','Páginas: '+pages,'Origem: estação de trabalho do prestador. A exportação local não certifica o recebimento pela contratante.')],
  specialty:'Produção editorial e análise de arquivos',
  records:{
   records:record(doc('HIST2','Histórico da pasta de entrega',platform,'HISTÓRICO DE COMPARTILHAMENTO','Pasta: '+protocol,'Contrato: '+ref,'Data | Movimento | Resultado',
    delivered+' | Primeira edição | Disponível',edition+' | Revisão | '+revision,day(55)+' | Acesso externo | '+seen,'\nO sistema registra transferências. Não há função de aprovação comercial.'),'Foram localizados os registros de compartilhamento e acesso da pasta indicada.'),
   bank:record(doc('EXTR2','Extrato dos repasses identificados','Cooperativa Regional Aurora','REPASSES IDENTIFICADOS','Beneficiário: '+a,'Remetente: '+b,'Data | Referência | Valor',signed+' | Adiantamento '+ref+' | R$ 1.500,00','\nNão localizamos outra transferência com essa referência no período. A pesquisa não abrange outros meios de pagamento.'),'A busca por referência contratual localizou um crédito.'),
   expert:expertReport(expert,'a conformidade das versões do projeto','Confronto das duas edições arquivadas com as planilhas de produtos e a lista de revisão de '+review+'.',audit,'A verificação material do arquivo não substitui o aceite comercial.'),
   inspection:unavailable('Uma inspeção presencial não recupera o histórico de transmissão dos arquivos eletrônicos.')
  }
 };
}


function negative({pick,num,day,br,ref,protocol,version:v,claimant:a,defendant:b,witness,expert,contact}){
 const amount=num('debt',4),moral=pick('moral',[4000,5500,7200,8500]),value=amount+moral;
 const debit=money(amount),register=pick('register',['Cadastro Horizonte','Rede Consulta Sul','Base Comercial Mineira']);
 const product=pick('product',['cartão de loja','cartão digital','crediário de compras']);
 const dates=[day(102),day(57),day(29),day(27)];
 const [activated,due,entry,complaint]=dates;
 const account=num('account',4);
 const findings=[
  'O telefone utilizado na validação tinha final diferente do informado no cadastro de atendimento. Não há confronto biométrico arquivado.',
  'A mesma parcela foi importada duas vezes por dois identificadores diferentes. Há uma baixa vinculada à primeira entrada.',
  'A ativação partiu do mesmo dispositivo posteriormente utilizado para abrir a reclamação. Não foi preservada a identificação de quem o utilizava.'
 ][v];
 return {
  subject:'Direito do consumidor · Inscrição em cadastro de crédito',action:'Ação declaratória de inexistência de débito com reparação por danos morais',urgency:true,value,
  event:`Em ${entry}, ${a} consultou o ${register} após uma recusa de crédito na compra de móveis. Havia uma anotação de ${debit}, lançada por ${b} com vencimento em ${due}, referente à operação nº ${ref}.`,
  allegation:`A parte autora não reconhece a dívida. Em ${complaint}, pediu cópia do contrato e a suspensão da anotação. A resposta ao protocolo ${protocol} apontou adesão digital a um ${product}, sem disponibilizar instrumento individualizado.`,
  evidence:'O extrato identifica a origem e o montante do apontamento. As mensagens de atendimento registram o pedido de cópia e a resposta da empresa. A proposta na loja não foi aprovada.',
  reason:'A restrição continuava visível na consulta mais recente e a proposta comercial tem validade limitada. A parte autora afirma não ter acesso aos registros de adesão guardados pela empresa.',
  claim:`Em tutela de urgência, pede a suspensão do registro discutido. Ao final, pede declaração de inexistência da dívida de ${debit}, exclusão definitiva da anotação e ${money(moral)} por danos morais.`,
  occupation:'atendente de vendas',topic:'a recusa de crédito na loja',
  proofRequest:'Requer exibição dos registros de adesão e dos lançamentos da operação, com eventual exame técnico.',
  statement:'Encaminhei a proposta pelo terminal da loja. O retorno foi “não aprovada”. Vi uma tela de consulta durante a venda, mas o terminal não explicou o motivo da recusa.',
  truth:{summary:['A operação foi iniciada por terceiro com dados de correspondência desatualizados.','A parcela paga foi duplicada na migração do sistema.','A adesão foi feita pela própria parte autora em promoção da loja.'][v],audit:findings},
  authorStrategy:'Pedir identificação da operação e explicação da cobrança. Não atribuir uma causa exclusiva à recusa sem o registro da loja.',
  defense:`O setor de cobrança localizou a proposta digital nº ${ref} de ${activated} e o lançamento de ${debit}. A empresa atribui a operação ao titular do cadastro e sustenta que a restrição foi regular. Impugna o nexo entre essa anotação e a recusa da loja.`,
  defenseStrategy:'Distinguir a ficha simplificada dos registros de autenticação. Não afirmar assinatura manuscrita ou biometria sem documento.',
  initial:[
   doc('EXTR4','Extrato de consulta ao cadastro de crédito',register,'CONSULTA INDIVIDUAL DE RESTRIÇÕES','Emissão: '+day(5),'Titular: '+a,'Credor: '+b,
    'Operação | Vencimento | Valor | Situação',ref+' | '+due+' | '+debit+' | Ativa','\nConsulta filtrada pelo credor indicado. Não abrange outras empresas.'),
   doc('MENS5','Conversas com o atendimento da credora',a,'HISTÓRICO DE ATENDIMENTO','Protocolo: '+protocol,'Empresa: '+b,
    '['+complaint+' 13:15] '+a+': Não reconheço essa cobrança. Podem enviar a contratação e suspender a anotação?',
    '['+complaint+' 13:29] '+contact+': Localizei uma proposta digital de '+product+'. Vou pedir a cópia ao setor responsável.',
    '['+day(18)+' 15:04] '+a+': Por enquanto só recebi o número do contrato. A anotação continua.'),
   doc('PROT6','Resultado de análise da proposta de compra','Mobiliário Alameda','CONSULTA DE PROPOSTA','Solicitante: '+a,'Atendimento: '+witness,'Data: '+entry,'Validade da cotação: '+br(-7),'Resultado: financiamento não aprovado.','A central não informa o fundamento detalhado no terminal de venda.')
  ],
  defenseDocs:[
   doc('COBR3','Extrato de cobrança nº '+ref,b,'CONTROLE DE COBRANÇA','Cliente: '+a,'Produto: '+product,'Identificador: '+ref,
    'Data | Histórico | Valor',due+' | Vencimento da parcela | '+debit,entry+' | Registro confirmado | '+debit,'\nO valor do apontamento reproduz o da parcela, sem nova cobrança.'),
   doc('CAD4','Ficha de proposta digital',b,'PROPOSTA DE ADESÃO','Inclusão: '+activated,'Origem: canal eletrônico','Nome informado: '+a,'Conta final: '+account,'Indicador de aceite: confirmado no aplicativo.','Extrato do sistema comercial. Os detalhes de validação ficam no arquivo de auditoria.')
  ],
  reply:[doc('PROT2','Protocolo de reiteração da solicitação',a,'ACOMPANHAMENTO DO PROTOCOLO','Origem: '+b,'Referência: '+protocol,'Data da última consulta: '+day(4),'Solicitação: cópia integral da adesão, ainda não disponibilizada no canal de atendimento.')],
  specialty:'Auditoria de registros digitais',
  records:{
   records:record(doc('HIST2','Histórico de inclusão da restrição',register,'HISTÓRICO DA ANOTAÇÃO','Titular: '+a,'Origem: '+b,'Operação: '+ref,'Data | Evento | Valor',day(39)+' | Aviso encaminhado | '+debit,
    day(32)+' | Inclusão no cadastro | '+debit,'\nNão há confirmação de leitura do aviso. O arquivo não contém a proposta de contratação.'),'Localizamos o histórico relativo à operação indicada.'),
   bank:record(doc('EXTR2','Extrato de conciliação da parcela',b,'CONCILIAÇÃO DE RECEBIMENTOS','Operação: '+ref,'Conta final: '+account,'Data | Movimento | Valor',
    due+' | Parcela lançada | '+debit,v===1?day(56)+' | Liquidação com referência legada | '+debit:day(56)+' | Baixa não localizada | R$ 0,00',
    '\nPesquisa limitada ao lote de cobrança informado.'),'A pesquisa identificou o lote de cobrança e os respectivos registros de pagamento.'),
   audit:record(doc('REG2','Registro de auditoria da proposta',b,'REGISTRO DE AUDITORIA','Operação: '+ref,'Canal: aplicativo','Adesão registrada em: '+activated,'Observação de auditoria: '+findings),'O setor de controle interno disponibilizou o extrato de auditoria da operação.'),
   expert:expertReport(expert,'a consistência da operação digital','Correlação do registro de adesão e das referências de faturamento da operação nº '+ref+'.',findings,'Compartilhar número ou dispositivo não permite identificar, isoladamente, a pessoa que realizou um ato.'),
   inspection:unavailable('O endereço indicado não permite conferir a origem de um lançamento eletrônico por simples inspeção visual.')
  }
 };
}
