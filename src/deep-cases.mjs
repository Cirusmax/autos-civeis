import {createHash,randomUUID} from 'node:crypto';
import {court} from './court.mjs';
import {draw} from './cases.mjs';
import {storyFor,money,doc} from './case-stories.mjs';

const firstNames=['Amanda','Roberto','Heitor','Elisa','Yasmin','Sabrina','Leonardo','Carlos','Clarice','Fábio','Marcela','Brenda','Gustavo','Vera','Isadora','Caio','Larissa','Raul','Marina','Davi','Bruno','Nádia','Maurício','Alice','Denise','José','Cecília','Gilberto','César','Milena'];
const surnames=['Bittencourt','Neri','Peixoto','Valim','Macedo','Albuquerque','Saraiva','Leal','Neves','Borges','Soares','Silveira','Mattos','Diniz','Resende','Queiroz','Esteves','Paiva','Batista','Rabelo','Lacerda','Naves','Torres','Menezes'];
const professions=['assistente de logística','analista de compras','representante comercial','dentista','designer','gerente de operações','docente','auxiliar de farmácia'];
const streets=['dos Coqueiros','do Pinhal','das Alamedas','das Magnólias','das Oficinas','do Livramento','dos Cravos','das Acácias','da Harmonia','dos Diamantes'];
const companies={
 negative:['Crédito Digital','Meios de Pagamento','Financeira','Cartões'],
 consumer:['Casa e Clima','Eletrodomésticos','Loja de Utilidades','Equipamentos para o Lar'],
 contract:['Móveis Planejados','Luminárias','Acabamentos','Decorações']
};
const patterns=['traffic','negative','contract','consumer'];
const counselProfiles=[
 'Prefere uma proposta concreta quando a prova de valor ainda está incompleta.',
 'Confronta as datas dos anexos antes de cogitar acordo. Pede exibição apenas do documento que falta.',
 'Escreve de forma concisa, identifica o ponto incontroverso e preserva a impugnação específica.',
 'Distingue registros de terceiros e declarações unilaterais. Evita pedir perícia se uma informação objetiva bastar.'
];

function civilDate(iso){
 const clock=new Date(iso);
 if(!Number.isFinite(clock.valueOf()))throw new Error('Informe uma data de autuação válida.');
 const day=/^\d{4}-\d\d-\d\d$/.test(iso)?iso:clock.toLocaleDateString('fr-CA',{timeZone:'America/Sao_Paulo'});
 if(new Date(day+'T12:00:00Z').toISOString().slice(0,10)!==day)throw new Error('Data de autuação inválida.');
 return day;
}

function makePeople(pick,num){
 const names=new Set();
 function person(key){
  for(let attempt=0;;attempt++){
   const k=key+':'+attempt;
   const a=pick(k+'.surname',surnames),b=pick(k+'.last',surnames.filter(n=>n!==a));
   const name=pick(k+'.first',firstNames)+' '+a+' '+b;
   if(!names.has(name)){names.add(name);return name;}
  }
 }
 function address(key){
  return 'Rua '+pick(key+'.street',streets)+', '+num(key+'.address',3)+', '+pick(key+'.area',['Vila Nova','Santa Clara','Alto do Sol','Parque Sul','Centro','Jardim das Flores'])+', Vila Aurora/MG';
 }
 return {person,address};
}

export function makeDeepCase(type='random',isoClock='2026-12-15T12:00:00.000Z',seed=randomUUID(),number){
 const pick=(k,values)=>draw(seed,k,values);
 const digest=k=>createHash('sha256').update(String(seed)+'|'+k).digest();
 const num=(k,n=5)=>10**(n-1)+digest(k).readUInt32BE(0)%(9*10**(n-1));
 if(type==='random')type=pick('type',patterns);
 if(!patterns.includes(type))throw new Error('Tipo de processo desconhecido.');
 const date=civilDate(isoClock),base=Date.parse(date+'T12:00:00Z');
 const br=days=>new Date(base-days*86400000).toLocaleDateString('pt-BR',{timeZone:'UTC'});
 number??='SIM-'+date.slice(0,4)+'-'+digest('case').toString('hex').slice(0,8).toUpperCase();
 const {person,address}=makePeople(pick,num);
 const claimant=person('claimant'),isPerson=type==='traffic';
 const brand=pick('brand',['Monte','Vale','Campo','Lago','Vento','Pinhal','Horizonte','Recanto'])+' '+pick('brandTail',['Claro','Alto','Belo','Forte','Sereno','Azul','Novo','Verde']);
 const defendant=isPerson?person('defendant'):brand+' '+pick('sector',companies[type])+' Ltda.';
 const claimantAddress=address('claimant'),defendantAddress=address('defendant');
 const occupation=type==='contract'?'designer editorial':pick('occupation',professions);
 const claimantQualification=claimant+', de nacionalidade brasileira, '+occupation+', com residência na '+claimantAddress;
 const defendantQualification=defendant+(isPerson?', de nacionalidade brasileira, '+pick('work',professions)+', com residência na ':', pessoa jurídica de direito privado com sede na ')+defendantAddress;
 const courtHeader={...court,claimantCounsel:person('claimantCounsel'),defendantCounsel:person('defendantCounsel'),claimantUser:'adv'+num('claimantUser',6),defendantUser:'adv'+num('defendantUser',6)};
 if(courtHeader.claimantUser===courtHeader.defendantUser)courtHeader.defendantUser+='B';
 const witness=person('witness'),expert=person('expert'),contact=person('contact');
 const story=storyFor(type,{pick,num,br,claimant,defendant,contact,witness,expert});
 const {subject,event,allegation,claim,evidence,urgency,value}=story;
 const dispute={subject,event,allegation,claim,evidence,urgency,proofRequest:story.proofRequest,witness:`oitiva de ${witness}, ${story.occupation}, sobre ${story.topic}.`};
 const facts={
  caseVersion:1,number,title:claimant+' x '+defendant,type,claimant,defendant,claimantQualification,defendantQualification,
  claimantKind:'Pessoa Física',defendantKind:isPerson?'Pessoa Física':'Pessoa Jurídica',
  class:'Procedimento Comum Cível',court:'Juízo da 1ª Vara Cível de Vila Aurora',courtHeader,subject,value,dispute,
  createdAt:/^\d{4}-\d\d-\d\d$/.test(isoClock)?new Date(base).toISOString():new Date(isoClock).toISOString(),
  narrative:[claimantQualification,defendantQualification,event,allegation,evidence,claim,dispute.witness,dispute.proofRequest].join('\n')
 };
 const distribution=[
  doc('INIC1','Petição inicial',courtHeader.claimantCounsel,
   'AO JUÍZO DA 1ª VARA CÍVEL DA COMARCA DE VILA AURORA',
   '\n'+claimantQualification+', por intermédio de '+courtHeader.claimantCounsel+', conforme mandato anexo, propõe a presente ação em face de '+defendantQualification+'.',
   '\n'+story.action.toLocaleUpperCase('pt-BR'),'\nI — DOS FATOS',event,allegation,
   '\nII — DOS DOCUMENTOS E DA CONTROVÉRSIA',evidence,story.reason,
   '\nIII — DOS PEDIDOS','Pede a citação da parte ré. '+claim,
   'Tem interesse em audiência de conciliação. Para a instrução, requer '+dispute.witness+' '+story.proofRequest,
   'Dá à causa o valor de '+money(value)+'.','\nVila Aurora, '+br(0)+'.',courtHeader.claimantCounsel),
  doc('PROC2','Procuração para o foro',claimant,'INSTRUMENTO PARTICULAR DE MANDATO','Outorgante: '+claimantQualification,'Outorga a: '+courtHeader.claimantCounsel,
   'Objeto: representação na demanda em face de '+defendant+'.','Confiro poderes gerais para o foro, inclusive para requerer provas, acompanhar audiências e interpor recursos. Qualquer transação depende de minha prévia aprovação.','Vila Aurora, '+br(3)+'.',claimant),
  doc('COMPEND3','Comprovante de endereço', 'Serviço de Água de Vila Aurora','SERVIÇO DE ÁGUA DE VILA AURORA','Unidade consumidora: '+num('water',7),'Titular: '+claimant,'Endereço de fornecimento: '+claimantAddress,'Emissão: '+br(14),'Medição do período: '+pick('waterUsage',[8,13,17,21])+' m³','Documento emitido para consulta do endereço da unidade consumidora.'),
  ...story.initial
 ];
 const counselA={name:courtHeader.claimantCounsel,role:'Patrocínio da parte autora',style:pick('styleA',counselProfiles)};
 const counselB={name:courtHeader.defendantCounsel,role:'Patrocínio da parte ré',style:pick('styleB',counselProfiles.filter(v=>v!==counselA.style))};
 const privateData={
  version:1,seed,truth:story.truth,reconvention:!!story.reconvention,
  witness:{name:witness,occupation:story.occupation,topic:story.topic,testimony:`${witness}, ${story.occupation}, declarou: “${story.statement}”`},
  expert:{name:expert,specialty:story.specialty},
  characters:[
   {name:claimant,role:'Autora',occupation,goal:claim},
   {name:defendant,role:'Réu',goal:story.defenseStrategy},
   counselA,counselB,
   {name:witness,role:'Testemunha',occupation:story.occupation,knowledge:story.statement},
   {name:expert,role:'Perito judicial',occupation:story.specialty},
   {name:contact,role:({traffic:'Responsável pelo orçamento',consumer:'Atendimento da loja',contract:'Representante da contratante',negative:'Atendimento da credora'})[type]}
  ],
  roles:{
   Autora:{name:claimant,version:allegation,strategy:story.authorStrategy,counsel:counselA,attachments:story.reply},
   Réu:{name:defendant,version:story.defense,strategy:story.defenseStrategy,counsel:counselB,attachments:story.defenseDocs}
  },
  evidence:story.records
 };
 return {facts,documents:distribution.map(d=>[d.code,d.title,d.author,d.body]),privateData,source:'Distribuição eletrônica'};
}

// Build a narrow view for a single litigant. Never add the investigative
// archive, another party's instructions, or the witness's testimony by spread.
export function roleFacts(facts,privateData,role){
 const view=structuredClone(facts);
 if(!facts.caseVersion||!['Autora','Réu'].includes(role))return view;
 const side=privateData?.roles?.[role];
 if(!side)throw new Error('O dossiê da parte não está disponível para esta manifestação.');
 view.dispute={...view.dispute};
 if(role==='Réu'){
  view.dispute.defense=side.version;
  view.dispute.reconvention=!!privateData.reconvention;
 }
 view.support={role,attachments:structuredClone(side.attachments)};
 view.narrative=[facts.narrative,'Parte representada: '+side.name,'Versão da parte: '+side.version,
  'Objetivo para orientar a redação, sem reproduzir estas instruções: '+side.strategy,
  'Patrocínio: '+side.counsel.name+'. '+side.counsel.style,
  'Não alegue a juntada de prova que ainda não consta do processo ou dos anexos desta peça.'].join('\n');
 return view;
}
