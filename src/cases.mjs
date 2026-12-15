import {createHash,randomUUID} from 'node:crypto';
import {court} from './court.mjs';

export const caseTypes=[{id:'traffic',label:'Indenização por acidente de trânsito'},{id:'consumer',label:'Produto com defeito e restituição do preço'},{id:'contract',label:'Cobrança por prestação de serviços'},{id:'negative',label:'Negativação contestada e danos morais'}];
export function draw(seed,key,choices){const n=createHash('sha256').update(String(seed)+':'+key).digest().readUInt32BE(0);return choices[n%choices.length];}
const brl=n=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export function makeCase(type='random',seed=randomUUID(),number='SIM-2026-'+randomUUID().slice(0,8).toUpperCase()){
  if(type==='random')type=draw(seed,'type',caseTypes.map(t=>t.id));
  if(!caseTypes.some(t=>t.id===type))throw new Error('Tipo de processo desconhecido.');
  const claimant=draw(seed,'claimant',['Beatriz Sampaio','Eduardo Valença','Clara Monteiro','Daniel Vasconcelos','Laura Pimentel','André Figueira']);
  const defendant=type==='traffic'?draw(seed,'defendant',['Paulo Seabra','Renato Ferraz','Bruno Amaral','Lucas Viana']):type==='negative'?draw(seed,'defendant',['Credifolha Serviços Digitais Ltda.','Conecta Serra Serviços Ltda.']):type==='consumer'?draw(seed,'defendant',['Casa Nítida Eletrodomésticos Ltda.','Comercial Serra Clara Ltda.']):draw(seed,'defendant',['Estúdio Horizonte Ltda.','Projetos Vale Sereno Ltda.']);
  const value=draw(seed,'value',type==='traffic'?[9600,14200,21750]:type==='consumer'?[2450,3890,5600]:[6800,12500,18900]);
  const dispute=type==='traffic'?{
    subject:'Responsabilidade civil · Acidente de trânsito',
    event:'Colisão de veículos em 09/11/2026, às 17h40, no cruzamento da Rua dos Jacarandás com a Avenida das Palmeiras, Vila Aurora.',
    allegation:`${claimant} afirma que ${defendant} avançou a parada obrigatória e atingiu seu Renault Sandero Expression, ano 2019. O outro veículo era um Hyundai HB20 Comfort, ano 2020. Não houve lesão corporal.`,
    defense:'A parte ré admite a colisão, mas atribui a causa à velocidade do veículo da parte autora, sem medição objetiva; impugna a extensão do reparo e requer prova oral.',
    claim:`Condenação ao pagamento de ${brl(value)} por danos materiais, correspondentes ao orçamento de reparo. Sem pedido de danos morais.`,
    evidence:`Orçamento nº 218 da Oficina Ipê de 12/11/2026: peças ${brl(value*.6)}; funilaria e pintura ${brl(value*.4)}; total ${brl(value)}. Orçamento não comprova pagamento. Relato unilateral do condutor. Croqui descritivo sem escala.`,
    witness:'Sofia Brandão viu a aproximação e o impacto, mas não mediu velocidade.',
    annexTitle:'Orçamento de reparo e relato da colisão',
    urgency:false, reconvention:false
  }:type==='consumer'?{
    subject:'Direito do consumidor · Vício de produto',
    event:'Compra de refrigerador Polariza Frost 410 em 16/10/2026, com entrega em 19/10/2026 e reclamação de falta de refrigeração em 23/10/2026.',
    allegation:`${claimant} afirma ter pago ${brl(value)}, protocolado atendimento nº 7421 em 23/10/2026 e disponibilizado o produto para avaliação. Sustenta que o defeito persiste após mais de 30 dias.`,
    defense:'A fornecedora admite a venda, mas alega instalação inadequada; não dispõe de laudo técnico que confirme mau uso. Contesta a restituição imediata e pede avaliação técnica.',
    claim:`Restituição do preço de ${brl(value)}, mediante devolução do produto. Pedido de inversão do ônus da prova e de tutela provisória para substituição temporária. Sem danos morais.`,
    evidence:`Pedido de compra nº 5820: refrigerador Polariza Frost 410; preço ${brl(value)}; pagamento por transferência em 16/10/2026. Protocolo nº 7421: reclamação de falta de refrigeração. Não há ordem de reparo concluída nem laudo de mau uso.`,
    witness:'Não há testemunha presencial com conhecimento técnico; o defeito poderá demandar prova técnica, a ser determinada pelo juízo.',
    annexTitle:'Pedido de compra e protocolo de atendimento',
    urgency:true, reconvention:false
  }:type==='negative'?{
    subject:'Direito do consumidor · Inscrição em cadastro de crédito',
    event:'Comunicação de anotação de débito recebida em 18/11/2026, relativa ao contrato nº 8619 e vencimento de 10/10/2026.',
    allegation:`${claimant} nega ter celebrado o contrato atribuído por ${defendant}, contesta o débito de R$ 1.250,00 e afirma ter solicitado a comprovação da contratação por meio do protocolo nº 9112 em 20/11/2026, sem obter cópia do instrumento.`,
    defense:'A fornecedora afirma existir contratação eletrônica, mas o dossiê contém apenas registro interno de cobrança e não inclui contrato assinado, biometria ou registro técnico de autenticação. Sustenta a regularidade da cobrança e impugna a existência e o valor dos danos morais.',
    claim:`Declaração de inexistência do débito de R$ 1.250,00, exclusão da anotação, tutela provisória para retirada do apontamento e indenização moral de ${brl(value-1250)}. Valor da causa ${brl(value)}, soma dos pedidos econômicos.`,
    evidence:'Comunicado do Cadastro Horizonte de 18/11/2026: apontamento de R$ 1.250,00, contrato nº 8619, vencimento 10/10/2026, solicitado pela empresa ré. Protocolo de contestação nº 9112 de 20/11/2026. Não há contrato assinado ou prova de autenticação no dossiê. Não existe informação sobre outras inscrições anteriores.',
    witness:'Não há testemunha indicada. A controvérsia envolve a origem da contratação e os documentos que devem ser exibidos pela fornecedora.',
    annexTitle:'Comunicado de apontamento e protocolo de contestação',
    urgency:true,reconvention:false
  }:{
    subject:'Direito contratual · Cobrança de serviços',
    event:'Contrato de criação de catálogo comercial firmado em 02/09/2026; entrega eletrônica declarada em 30/09/2026; vencimento do saldo em 15/10/2026.',
    allegation:`${claimant} afirma ter entregue o catálogo de 24 páginas contratado por ${defendant}, que não pagou o saldo. A parte contratante recebeu os arquivos e apontou falhas de revisão em mensagem de 04/10/2026.`,
    defense:'A contratante invoca execução defeituosa e exceção de contrato não cumprido. Pretende abatimento; poderá reconvir pela restituição de adiantamento de R$ 1.500,00, previsto no contrato.',
    claim:`Cobrança do saldo contratual de ${brl(value)}, com correção e juros a serem apreciados pelo juízo.`,
    evidence:`Contrato nº 31: catálogo de 24 páginas; adiantamento R$ 1.500,00; saldo ${brl(value)} devido em 15/10/2026. Mensagem de entrega de 30/09/2026 e resposta de 04/10/2026 apontando 6 erros de revisão. Não há laudo de qualidade ou aceite definitivo.`,
    witness:'Patrícia Lemos acompanhou a entrega dos arquivos e as solicitações de revisão; não periciou o catálogo.',
    annexTitle:'Contrato e mensagens de entrega e revisão',
    urgency:false, reconvention:true
  };
  const f={number,title:`${claimant} x ${defendant}`,claimant,defendant,value,class:'Procedimento Comum Cível',court:'Juízo da 1ª Vara Cível de Vila Aurora',courtHeader:court,defendantKind:type==='traffic'?'Pessoa Física':'Pessoa Jurídica',type,seed,dispute,subject:dispute.subject,createdAt:'2026-12-15T12:00:00.000Z'};
  const feminine=['Beatriz','Clara','Laura'].some(n=>claimant.startsWith(n));
  f.claimantQualification=`${claimant}, de nacionalidade brasileira, ${feminine?'solteira':'solteiro'}, analista de projetos, residente na Rua dos Cedros, ${draw(seed,'address',[84,126,218,340])}, bairro Jardim Aurora, Vila Aurora/MG`;
  f.defendantQualification=type==='traffic'?`${defendant}, brasileiro, casado, comerciante, residente na Rua das Magnólias, ${draw(seed,'def-address',[72,155,290])}, bairro Centro, Vila Aurora/MG`:`${defendant}, pessoa jurídica de direito privado, com sede na Avenida Serra Clara, ${draw(seed,'def-address',[410,620,850])}, bairro Centro, Vila Aurora/MG`;
  f.narrative=`Qualificação autora: ${f.claimantQualification}\nQualificação ré: ${f.defendantQualification}\n`+Object.entries(dispute).filter(([,v])=>typeof v==='string').map(([k,v])=>`${k}: ${v}`).join('\n');
  return {facts:f,documents:caseDocuments(f)};
}
export function caseDocuments(f){const d=f.dispute;return [
  ['INIC1','Petição inicial',court.claimantCounsel,`AO JUÍZO DA 1ª VARA CÍVEL DE VILA AURORA\nPROCESSO ${f.number}\n\n${f.claimantQualification}, por sua advogada Camila Nogueira, propõe ação em face de ${f.defendantQualification}.\n\nDOS FATOS\n${d.event}\n${d.allegation}\n\nDOS PEDIDOS\n${d.claim}\nRequer citação, audiência de conciliação, produção de prova documental e demais provas pertinentes. Manifesta interesse em autocomposição. Dá à causa o valor de ${brl(f.value)}.\n\nVila Aurora, 15 de dezembro de 2026.\nCamila Nogueira`],
  ['PROC2','Procuração',f.claimant,`${f.claimant} constitui Camila Nogueira para representação em juízo na demanda em face de ${f.defendant}. Poderes gerais para o foro. Vila Aurora, 14 de dezembro de 2026.`],
  ['DOC3',d.annexTitle,f.claimant,d.evidence],
  ['DECL4','Declaração sobre documentos e testemunhas',f.claimant,`${d.event}\n${d.allegation}\n${d.witness}\nNão há perícia judicial realizada, gravação ou documento adicional além dos relacionados na inicial.`]
];}
