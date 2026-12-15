import {court} from './court.mjs';

// Each support document states what it can establish. No laudo, payment or external
// record is invented to fill a missing item of proof.
export function attachmentPlan(action,role,f,clock){
 if(f.caseVersion){
  const defense=role==='Réu'&&['cite','serve','bailiffDefense'].includes(action.id);
  if(!defense&&!(role==='Autora'&&action.id==='reply'))return [];
  if(f.support?.role!==role||!f.support.attachments?.length)throw new Error('Os documentos da parte não estão disponíveis para esta peça.');
  const support=structuredClone(f.support.attachments);
  if(!defense)return support;
  const date=new Date(clock||f.createdAt).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
  return [{code:'PROC2',title:'Procuração da parte ré',author:f.defendant,body:[
   'INSTRUMENTO PARTICULAR DE MANDATO','Outorgante: '+f.defendantQualification,
   'Outorga a: '+f.courtHeader.defendantCounsel,'Processo: '+f.number,
   'Poderes gerais para atuar em juízo na ação proposta por '+f.claimant+', inclusive para apresentar defesa, requerer provas e interpor recursos. Qualquer acordo depende de autorização específica.',
   'Vila Aurora, '+date+'.',f.defendant
  ].join('\n')},...support];
 }
 if(!['cite','serve','bailiffDefense'].includes(action.id)||role!=='Réu')return [];
 const date=new Date(clock||'2026-12-15T12:00:00Z').toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
 const result=[{code:'PROC2',title:'Procuração da parte ré',author:f.defendant,body:`OUTORGANTE: ${f.defendantQualification||f.defendant}.\nOUTORGADO: ${court.defendantCounsel}.\nPoderes gerais para o foro na ação ${f.number}, proposta por ${f.claimant}. A procuração não representa concordância com os pedidos da parte autora.\nVila Aurora, ${date}.\n${f.defendant}`}];
 const type=f.type||'traffic';
 if(type==='traffic')result.push(
  {code:'DECL3',title:'Declaração do condutor réu',author:f.defendant,body:`PROCESSO ${f.number}\nDeclarante: ${f.defendant}.\n${f.dispute?.defense||'Admito a colisão de 05/11/2026, mas afirmo que o veículo da autora se aproximava em velocidade elevada. Não disponho de medição de velocidade ou gravação. Impugno a necessidade e a duração da locação de veículo.'}\nEsta declaração registra a versão pessoal do réu. Não é perícia, boletim policial ou comprovação técnica da dinâmica do acidente.\nVila Aurora, ${date}.\n${f.defendant}`},
  {code:'DEMONSTR4',title:'Demonstrativo de impugnação dos danos',author:court.defendantCounsel,body:f.dispute?`Valor pedido pela parte autora: ${f.value.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}.\n${f.dispute.evidence}\nA defesa impugna a relação entre o valor orçado e o dano indenizável. Este demonstrativo organiza os valores dos autos, sem representar orçamento concorrente ou prova de pagamento.`:'Orçamento de reparo: R$ 12.450,00; guincho: R$ 1.200,00; locação: 12 × R$ 400,00 = R$ 4.800,00. Total: R$ 18.450,00.\nA defesa impugna a necessidade e duração da locação. Não há comprovação de pagamento do reparo. Este demonstrativo apenas organiza os valores alegados; não constitui prova técnica ou orçamento concorrente.'});
 else if(type==='consumer')result.push(
  {code:'ATEND3',title:'Registro interno de atendimento nº 7421',author:f.defendant,body:`REGISTRO INTERNO DE ATENDIMENTO\nEmpresa: ${f.defendant}. Cliente: ${f.claimant}.\nProduto: refrigerador Polariza Frost 410. Pedido de compra nº 5820.\nVenda: 16/10/2026. Entrega: 19/10/2026. Reclamação de falta de refrigeração: 23/10/2026, protocolo 7421.\nA empresa registra alegação de instalação inadequada, sem laudo técnico comprobatório. Não há reparo concluído ou diagnóstico pericial registrado neste documento.\nExtrato apresentado com a defesa em ${date}. Sua origem é o cadastro interno da própria fornecedora.`},
  {code:'DECL4',title:'Declaração da fornecedora sobre a documentação técnica',author:f.defendant,body:`${f.defendant} declara, para os autos ${f.number}, que não apresenta laudo técnico de mau uso, ordem de reparo concluída ou comprovação de diagnóstico de instalação inadequada. A defesa pede avaliação técnica e sustenta sua versão, cuja comprovação depende da instrução.\nVila Aurora, ${date}.`});
 else if(type==='contract')result.push(
  {code:'CONTR3',title:'Cópia das condições contratuais nº 31',author:f.defendant,body:`CONTRATO DE PRESTAÇÃO DE SERVIÇOS Nº 31\nPrestador: ${f.claimant}. Contratante: ${f.defendant}.\nObjeto: criação de catálogo comercial de 24 páginas. Data de contratação: 02/09/2026. Adiantamento contratual: R$ 1.500,00. Saldo: ${f.value.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}, com vencimento em 15/10/2026.\nEsta reprodução organiza as condições já descritas no dossiê. Não é comprovante de quitação ou laudo de qualidade.`},
  {code:'MENS4',title:'Transcrição da solicitação de revisão de 04/10/2026',author:f.defendant,body:`TROCA DE MENSAGENS RELACIONADA AO CONTRATO Nº 31\n30/09/2026 — ${f.claimant}: comunicação de entrega eletrônica do catálogo contratado.\n04/10/2026 — ${f.defendant}: recebimento dos arquivos e apontamento de seis erros de revisão, com solicitação de correção.\nNão consta aceite definitivo. Esta transcrição reproduz o conteúdo disponível no dossiê, sem metadados técnicos ou autenticação pericial. Não comprova, por si só, inadimplemento integral.`});
 else result.push(
  {code:'COBR3',title:'Extrato interno de cobrança do contrato nº 8619',author:f.defendant,body:`EXTRATO INTERNO DE COBRANÇA\nEmpresa: ${f.defendant}. Pessoa indicada no cadastro: ${f.claimant}. Contrato nº 8619. Débito: R$ 1.250,00. Vencimento: 10/10/2026. Comunicação do apontamento: 18/11/2026. Contestação administrativa: protocolo 9112, de 20/11/2026.\nEste documento é registro unilateral de cobrança. Não contém contrato assinado, biometria ou registro técnico de autenticação da contratação.`},
  {code:'DECL4',title:'Declaração sobre os registros da contratação',author:f.defendant,body:`${f.defendant} informa que sustenta contratação eletrônica vinculada ao débito de R$ 1.250,00, mas os documentos apresentados não incluem instrumento assinado, biometria ou registro técnico de autenticação. A alegação de contratação é submetida ao contraditório.\nVila Aurora, ${date}.`});
 return result;
}
export function withAttachments(response,plan){
 if(!plan.length)return response;
 if(response.annexes?.length)throw new Error('A peça incluiu anexos fora do conjunto documental previsto. Nada foi juntado.');
 const body=response.body+'\n\nRELAÇÃO DE DOCUMENTOS ANEXADOS\n'+plan.map(d=>`${d.code} — ${d.title}`).join('\n');
 return {...response,body,annexes:plan};
}
