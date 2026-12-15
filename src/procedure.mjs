import {draw} from './cases.mjs';
import {court} from './court.mjs';
import {endOfDeadline} from './calendar.mjs';

export const appealGrounds=[
 {id:'none',label:'Sem classificação para agravo'},
 {id:'tutela',label:'Tutela provisória · art. 1.015, I'},
 {id:'merit',label:'Mérito parcial · art. 1.015, II'},
 {id:'arbitration',label:'Rejeição da convenção de arbitragem · art. 1.015, III'},
 {id:'fees',label:'Gratuidade indeferida / revogada · art. 1.015, V'},
 {id:'documents',label:'Exibição de documento ou coisa · art. 1.015, VI'},
 {id:'burden',label:'Redistribuição do ônus da prova · art. 1.015, XI'},
 {id:'urgency',label:'Urgência pela inutilidade da apelação · Tema 988/STJ'}
];
export const extraStages={defaulted:'Prazo de contestação encerrado sem resposta · conclusos',embargos:'Embargos de declaração · conclusos',embargosAnswered:'Embargos com manifestação da parte contrária',appealFiled:'Apelação interposta · contrarrazões',onAppeal:'Remetido ao Tribunal · aguardando julgamento',settlement:'Proposta de acordo juntada'};
const nonfinal=['initial','defense','defaulted','reply','evidence','instruction','ready','settlement'];
export const extraActions=[
 {id:'defaultEvidence',label:'Apreciar revelia e determinar especificação de provas',from:['defaulted'],to:'evidence',requiresType:'Decisão interlocutória',roles:['Autora'],doc:'Especificação de provas',basis:'CPC, arts. 344–345, 349 e 370',hint:'Aprecie os efeitos da ausência de contestação e a necessidade de prova. A revelia não implica procedência automática.'},
 {id:'defaultConclude',label:'Apreciar revelia e concluir para julgamento antecipado',from:['defaulted'],to:'ready',requiresType:'Decisão interlocutória',roles:[],doc:'',basis:'CPC, art. 355, II',hint:'Verifique e fundamente os requisitos do julgamento antecipado, inclusive as exceções aos efeitos da revelia.'},
 {id:'requests',label:'Ouvir partes sobre requerimentos / documentos',from:nonfinal,to:null,roles:['Autora','Réu'],doc:'Manifestação sobre requerimento',basis:'CPC, arts. 9º, 10 e 437',hint:'Indique concretamente a questão e o prazo. As partes responderão ao texto do ato.'},
 {id:'urgent',label:'Decidir tutela provisória e ouvir partes',from:nonfinal,to:null,requiresType:'Decisão interlocutória',roles:['Autora','Réu'],doc:'Manifestação sobre tutela provisória',basis:'CPC, arts. 294–300 e 1.015, I',hint:'A decisão é sua. Esta matéria permite reação por agravo de instrumento.'},
 {id:'reconventionReply',label:'Intimar autora para responder à reconvenção',from:['defense'],to:'defense',roles:['Autora'],doc:'Contestação à reconvenção',basis:'CPC, art. 343, § 1º',hint:'Prazo de 15 dias. Disponível somente se houver reconvenção juntada.'},
 {id:'answerEmbargos',label:'Ouvir embargado sobre possível modificação',from:['embargos'],to:'embargosAnswered',roles:[],doc:'Manifestação sobre embargos',basis:'CPC, art. 1.023, § 2º',hint:'Intimação da parte contrária em 5 dias, se o acolhimento puder modificar a decisão.'},
 {id:'resolveEmbargos',label:'Julgar embargos de declaração',from:['embargos','embargosAnswered'],to:null,roles:[],doc:'',basis:'CPC, arts. 1.022–1.026',hint:'Aprecie os vícios alegados. O prazo recursal será reiniciado após publicação do julgamento.'},
 {id:'appealAnswer',label:'Intimar apelado para contrarrazões',from:['appealFiled'],to:'onAppeal',roles:[],doc:'Contrarrazões de apelação',basis:'CPC, art. 1.010, §§ 1º e 3º',hint:'Prazo de 15 dias. Após as contrarrazões, os autos serão remetidos ao Tribunal.'},
 {id:'settlementAnswer',label:'Ouvir parte contrária sobre proposta de acordo',from:['settlement'],to:'settlement',roles:['Autora','Réu'],doc:'Manifestação sobre proposta de acordo',basis:'CPC, arts. 3º, § 3º, e 139, V',hint:'A proposta não extingue o processo. A concordância depende de manifestação expressa.'},
 {id:'homologate',label:'Homologar acordo por sentença',from:['settlement'],to:'sentenced',requiresType:'Sentença',roles:[],doc:'',basis:'CPC, art. 487, III, b',hint:'Disponível após aceitação da parte contrária. Confira poderes, objeto e condições antes de homologar.'},
 {id:'resume',label:'Prosseguir após tentativa de acordo',from:['settlement'],to:null,roles:[],doc:'',basis:'CPC, arts. 3º e 203',hint:'Retorna à etapa anterior à proposta de acordo.'}
];
export function possibleReactions(s,f){
 if(s.pending||s.analysisPending||s.finality||['onAppeal','appealFiled','embargos','embargosAnswered','settlement'].includes(s.stage))return [];
 const last=s.lastJudicial;const used=s.reactions||[];
 const unused=id=>!used.includes(`${id}:${last?.id||0}:${s.stage}`);
 const timely=days=>!last?.publication||new Date(s.clock)<=new Date(endOfDeadline(last.publication,days,s.holidays));
 const result=[];
 if(last&&['Sentença','Decisão interlocutória'].includes(last.type)&&unused('embargos')&&timely(5))result.push({id:'embargos',doc:'Embargos de declaração',label:'Embargos de declaração',roles:[draw(f.seed||f.number,'ed-role:'+s.revision,['Autora','Réu'])],days:5,basis:'CPC, arts. 1.022–1.023',ref:last.id});
 if(last?.type==='Decisão interlocutória'&&last.ground!=='none'&&last.ground&&unused('agravo')&&timely(15))result.push({id:'agravo',doc:'Agravo de instrumento',label:'Comunicação de agravo de instrumento',roles:[draw(f.seed||f.number,'ai-role:'+s.revision,['Autora','Réu'])],days:15,basis:'CPC, arts. 1.015–1.019; Tema 988/STJ',ref:last.id});
 if(s.stage==='sentenced'&&unused('appeal')&&timely(15))result.push({id:'appeal',doc:'Apelação',label:'Apelação',roles:[draw(f.seed||f.number,'appeal-role:'+s.revision,['Autora','Réu'])],days:15,basis:'CPC, arts. 1.003, § 5º, e 1.009–1.010',ref:last?.id});
 if(nonfinal.includes(s.stage)){
  if(unused('settlement'))result.push({id:'settlement',doc:'Proposta de acordo',label:'Proposta de acordo',roles:[s.stage==='initial'?'Autora':draw(f.seed||f.number,'agreement-role:'+s.revision,['Autora','Réu'])],days:10,basis:'CPC, art. 3º, § 3º'});
  if(unused('petition'))result.push({id:'petition',doc:'Petição de requerimento',label:'Requerimento da parte',roles:[s.stage==='initial'?'Autora':draw(f.seed||f.number,'petition-role:'+s.revision,['Autora','Réu'])],days:10,basis:'CPC, arts. 9º, 10, 369 e 435'});
 }
 return result;
}
export function chooseReaction(s,f){const list=possibleReactions(s,f);if(!list.length)throw new Error('Não há nova reação disponível nesta etapa.');return draw(f.seed||f.number,'reaction:'+s.revision,list);}
export function localResponse(action,role,order,f,variation={}){
 const name=role==='Autora'?f.claimant:f.defendant;
 const allegation=f.dispute?.allegation||'A autora sustenta que o réu avançou a parada obrigatória e causou a colisão de 05/11/2026.';
 const defense=f.dispute?.defense||'O réu atribui a colisão à velocidade do veículo da autora, sem medição, e impugna a necessidade e duração da locação.';
 const proof=f.dispute?.evidence||'Orçamento de R$ 12.450,00, recibo de guincho de R$ 1.200,00 e locação de R$ 4.800,00; não há comprovante de pagamento do conserto, perícia ou vídeo.';
 const matter=role==='Autora'?allegation:defense;
 const texts={
    defaultEvidence:`Mesmo diante da ausência de contestação, requer apreciação dos documentos e das provas necessárias. ${proof} ${f.dispute?.witness||'Indica Lúcia Prado, que não aferiu velocidade.'} Submete a suficiência do conjunto ao juízo, sem presumir procedência automática.`,
    amend:`Em cumprimento à determinação, esclarece os fatos e a composição do pedido: ${f.dispute?.claim||'danos materiais no total de R$ 18.450,00'}. ${proof} Se exigido documento não constante dos autos, informa que não o possui e requer apreciação da justificativa.`,
 cite:`CONTESTAÇÃO\n${defense}\nImpugna os pedidos nos limites da documentação disponível. Requer apreciação das preliminares que tiverem suporte nos autos, improcedência e, subsidiariamente, redução da parcela não demonstrada. ${variation.reconvention?'RECONVENÇÃO\nRequer restituição do adiantamento contratual de R$ 1.500,00, em razão das falhas de revisão indicadas no contrato e nas mensagens. Dá à reconvenção o valor de R$ 1.500,00.':'Não formula reconvenção.'} ${variation.focus||''}`,
 reply:`Impugna as alegações defensivas. ${allegation} ${proof} Reitera os pedidos da inicial e requer que os pontos controvertidos sejam examinados em contraditório.`,
 evidence:`Requer exame dos documentos já juntados e ${f.dispute?.witness||'oitiva de Lúcia Prado, que viu a aproximação dos veículos mas não mediu a velocidade'}. Justifica a prova pela controvérsia descrita: ${matter} Não afirma que já exista perícia, gravação ou conclusão técnica.`,
 instruction:`À vista do termo de audiência e dos documentos, reitera sua versão: ${matter} Requer julgamento conforme os pedidos de sua manifestação anterior. Não acrescenta conclusão pericial não produzida.`,
 embargos:`Aponta possível omissão no pronunciamento quanto à análise da prova documental e da distribuição do ônus probatório. Requer esclarecimento específico sobre os documentos e pedidos efetivamente constantes dos autos, sem alterar a causa de pedir. A existência do vício é submetida à apreciação do juízo.`,
 agravo:`AO TRIBUNAL DE JUSTIÇA DO ESTADO DE MINAS GERAIS\nInterpõe agravo de instrumento contra a decisão indicada, com fundamento no cabimento classificado no ato: ${order}. Sustenta prejuízo à sua pretensão: ${matter} Requer reforma do capítulo impugnado e apreciação de tutela recursal pelo relator, sem presumir concessão de efeito suspensivo. Comunica a interposição ao juízo de origem.`,
 appeal:`Interpõe APELAÇÃO contra a sentença identificada nos autos. Requer intimação da parte contrária para contrarrazões e remessa ao Tribunal. Nas razões, impugna os capítulos desfavoráveis à sua pretensão, à luz de sua posição processual: ${matter} Requer reforma nos limites do pedido original, sem inovar fatos ou provas.`,
 appealAnswer:`Apresenta contrarrazões ao recurso, impugnando as razões da parte recorrente e defendendo os capítulos da sentença que lhe foram favoráveis. ${matter} Requer a manutenção desses capítulos e a remessa dos autos ao Tribunal.`,
 reconventionReply:`Contesta a reconvenção, impugna a devolução integral do adiantamento de R$ 1.500,00 e sustenta a realização dos serviços descritos no contrato. Requer improcedência do pedido reconvencional e apreciação das mensagens de revisão em conjunto com os demais documentos.`,
 answerEmbargos:`Manifesta-se sobre os embargos apresentados, requerendo sua rejeição naquilo que representar mera rediscussão do mérito. Se reconhecido vício, pede que eventual integração se restrinja ao ponto efetivamente omitido, observado o contraditório.`,
 settlement:`Propõe composição pelo valor de ${(f.value*0.65).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}, em três parcelas mensais, mediante quitação dos pedidos da ação, condicionada à concordância expressa da outra parte e posterior homologação. A proposta não constitui reconhecimento de responsabilidade.`,
 settlementAnswer:`Em atenção à proposta, ${variation.agrees?'aceita o valor e as condições expressamente descritos na proposta de acordo, requerendo homologação pelo juízo':'não aceita as condições e requer prosseguimento, permanecendo disponível para negociação de valores e forma de pagamento'}.`,
 petition:`Requer ${f.dispute?.urgency&&role==='Autora'?'apreciação da tutela provisória expressamente requerida na inicial':'esclarecimento sobre os documentos e especificação das provas pertinentes à controvérsia'}. ${matter} Não junta documento novo inexistente nem atribui força pericial às declarações das partes.`,
 requests:`Em cumprimento à determinação, manifesta-se sobre os requerimentos e documentos. ${matter} ${proof} Pede que o juízo aprecie a pertinência da prova e decida o pedido após o contraditório.`,
 urgent:`Diante da decisão sobre tutela provisória, manifesta-se nos limites de sua posição: ${matter} Requer cumprimento do que tiver sido determinado, reservando a impugnação cabível sem pressupor efeito suspensivo.`
 };
 return {title:action.doc,body:`AO JUÍZO DA 1ª VARA CÍVEL DE VILA AURORA\nPROCESSO ${f.number}\n\n${name.toUpperCase()}, por seu advogado, apresenta ${action.doc.toUpperCase()}.\n\n${texts[action.id]||texts.requests}\n\n${variation.focus||''}\nTermos em que pede deferimento.\n${role==='Autora'?(f.courtHeader||court).claimantCounsel:(f.courtHeader||court).defendantCounsel}`,acceptsProposal:action.id==='settlementAnswer'?!!variation.agrees:null,annexes:[]};
}
