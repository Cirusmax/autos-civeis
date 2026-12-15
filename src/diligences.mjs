import {court} from './court.mjs';
export const bailiffAction={id:'bailiff',label:'Cumprimento de mandados e ofícios',roles:['Oficial de Justiça'],doc:'Certidão de cumprimento de mandado',to:null};
export const bailiffDefense={id:'bailiffDefense',label:'Contestação após citação por oficial de justiça',roles:['Réu'],doc:'Contestação',to:'defense',days:15};
export function mandateDocument(d,f,order,ref,i=0){
 const [prefix,title]=({
  letter:['OFIC','Ofício'],witness:['OITIVA','Requisição de oitiva de testemunha'],expert:['PERIC','Requisição de exame pericial'],
  citation:['MAND','Mandado de citação'],intimation:['MAND','Mandado de intimação'],inspection:['MAND','Mandado de constatação']
 })[d.kind];
 const location=d.recipient==='Réu'?f.defendantQualification:d.recipient==='Autora'?f.claimantQualification:null;
 return {code:prefix+(i+1),title,author:court.clerk,body:[
  title.toLocaleUpperCase('pt-BR'),'Processo: '+f.number,'Autora: '+f.claimant,'Réu: '+f.defendant,
  'Destinatário: '+targetName(d,f),...(location?['Qualificação: '+location]:[]),
  'Referência: pronunciamento do evento '+ref+'.','',
  'CUMPRA-SE A SEGUINTE DETERMINAÇÃO, NOS SEUS EXATOS LIMITES',order,'',court.clerk,'Secretaria da '+court.unit
 ].join('\n')};
}
export function targetName(d,f){
 return d.target||(d.recipient==='Autora'?f.claimant:d.recipient==='Réu'?f.defendant:d.recipient==='Ambas'?f.claimant+' e '+f.defendant:'destinatário indicado na ordem');
}
const plain=text=>String(text||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();

// Determine the source using the named recipient first. Repeating an inquiry
// reads the same record. Never put an unfiled document or finding into jobs.
function requestedSource(job,f,story){
 const d=job.diligence,target=plain(d.target),text=plain(d.evidence||job.order);
 const order=target?text.split(/[.;!?\n]/).find(line=>line.includes(target))||text:text;
 if(['citation','intimation'].includes(d.kind))return 'service';
 if(d.kind==='expert')return 'expert';
 const named=plain(story.witness.name);
 const knownWitness=target.includes(named)||named.includes(target)&&target.length>3;
 if(d.kind==='witness')return !target||knownWitness||/^(a )?testemunha(s)?( indicada(s)?| arrolada(s)?)?( na inicial)?$/.test(target)?'witness':'unknown';
 // A reference to an existing report is not a request to produce a new one.
 const technical=/esclarecimentos tecnicos|(?:realiz|efetu|produz|elabor|apresent)\w*[^.;!?]{0,50}\b(?:exame tecnico|pericia|laudo pericial)\b/.test(order)
  &&!/(?:indefiro|dispenso|sem|nao)[^.;!?]{0,60}(?:pericia|exame tecnico|laudo|esclarecimentos)/.test(order);
 if(/\b(perito|perita|pericia|instituto de pericias)\b/.test(target)&&technical)return 'expert';
 if(knownWitness&&/\b(depoimento|oitiva|ouvir|declaracao)\b/.test(order))return 'witness';
 const topics=text=>{
  if(/camera|filmagem|imagens|gravacao|video|monitoramento/.test(text))return 'camera';
  if(/boletim de ocorrencia|policia|delegacia|plantao de transito/.test(text))return 'police';
  if(/pagamento|banco\b|bancari|extrato bancario|cooperativa|liquidacao|transferencia/.test(text))return 'bank';
  if(f.type==='traffic'&&/oficina|funilaria|orcamento|mecanica/.test(text))return 'garage';
  if(f.type==='negative'&&/autenticacao|auditoria|biometri|adesao|ip\b|contratacao|dispositivo/.test(text))return 'audit';
  if(f.type==='traffic'&&/prefeitura|sinalizacao|placa de parada|mobilidade|transito/.test(text))return 'records';
  if(f.type==='contract'&&/plataforma|servidor|hospedagem|acesso|compartilhamento|versoes|arquivo/.test(text))return 'records';
  if(f.type==='consumer'&&/assistencia|ordem de servico|atendimento|garantia|instalacao/.test(text))return 'records';
  if(f.type==='negative'&&/cadastro|credito|negativacao|apontamento|protecao|serasa|spc\b/.test(text))return 'records';
 };
 if(d.kind==='inspection'){
  if(technical)return 'expert';
  return 'inspection';
 }
 const match=/camera|filmagem|imagens|gravacao|video/.test(order)?'camera':target===plain(f.defendant)?topics(order.replace(target,'')):topics(target);
 if(match)return match;
 for(const [key,entry] of Object.entries(story.evidence)){
  if(['witness','expert','inspection'].includes(key))continue;
  const issuer=plain(entry.issuer||entry.document?.author);
  if(issuer&&issuer!==plain(f.defendant)&&target.includes(issuer))return key;
 }
 if(technical)return 'expert';
 if(/\b(oitiva|ouvir|depoimento)\b/.test(order)&&order.includes(named))return 'witness';
 return topics(order)||'unknown';
}

function selectedRecord(key,story,job){
 const record=story.evidence[key];
 if(!record||key!=='camera'||record.outcome==='silent')return record;
 const order=plain(job.order||job.diligence.evidence);
 const dates=[...order.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)].map(([,d,m,y])=>d.padStart(2,'0')+'/'+m.padStart(2,'0')+'/'+y);
 const minutes=stamp=>Number(stamp.slice(0,2))*60+Number(stamp.slice(3));
 const times=[...order.matchAll(/\b([01]?\d|2[0-3])\s*(?::|h)([0-5]\d)?\b/g)].map(([,h,m])=>Number(h)*60+Number(m||0));
 const at=minutes(record.time);
 if(dates.length&&!dates.includes(record.when)||times.length>=2&&(at<Math.min(...times)||at>Math.max(...times))||times.length===1&&Math.abs(at-times[0])>60){
  return {outcome:'negative',summary:'Não foi localizado trecho do fato descrito no intervalo indicado. Solicita-se conferência do dia e do horário.'};
 }
 return record.afterClarification&&dates.length&&times.length?record.afterClarification:record;
}

export function prepareDiligence(job,f,privateData){
 if(!privateData)return job;
 const key=requestedSource(job,f,privateData);
 if(key==='service')return job;
 const outcome=selectedRecord(key,privateData,job)?.outcome||'negative';
 const info=key==='expert'?{doc:'Laudo pericial',role:'Perito judicial'}:
  key==='witness'?{doc:'Termo de depoimento',role:'Testemunha'}:{};
 return {...job,...info,outcome};
}

export function diligenceResponse(job,f,privateData){
 if(!privateData)return legacyResponse(job,f);
 const key=requestedSource(job,f,privateData);
 if(key==='service')return legacyResponse(job,f);
 const record=selectedRecord(key,privateData,job);
 const date=new Date(job.at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
 const reference=['Processo: '+f.number,'Expediente: evento '+job.notice,'Data: '+date].join('\n');
 if(record?.outcome==='silent')return {
  title:'Certidão de ausência de resposta',author:court.clerk,code:'CERT1',annexes:[],
  body:['CERTIDÃO DE AUSÊNCIA DE RESPOSTA',reference,'Destinatário: '+targetName(job.diligence,f),
   'Certifico que, até esta data, não foi recebida resposta ao ofício indicado. A ausência de resposta não permite concluir se existem imagens disponíveis.',
   'Vila Aurora, '+date+'.',court.clerk].join('\n')
 };
 const annex=record?.document;
 if(annex&&['expert','witness'].includes(key)){
  return {...annex,code:key==='expert'?'LAUDO1':'TEST1',body:annex.body+'\n\n'+reference+'\n'+annex.author,annexes:[]};
 }
 const letter=job.diligence.kind==='letter';
 const author=letter?targetName(job.diligence,f):court.bailiff;
 const title=letter?'Resposta ao ofício':'Certidão de constatação';
 const summary=record?.summary||'Não foi localizado registro correspondente ao objeto do expediente. A pesquisa não permite confirmar o fato solicitado.';
 return {code:letter?'RESP1':'CERT1',title,author,body:[
  title.toLocaleUpperCase('pt-BR'),reference,'Destinatário: '+targetName(job.diligence,f),'',summary,
  annex?'Anexo: '+annex.code+' — '+annex.title+'.':'Diligência sem documento complementar.',
  '',author
 ].join('\n'),annexes:annex?[structuredClone(annex)]:[]};
}

function legacyResponse(job,f){
 const d=job.diligence,target=targetName(d,f),date=new Date(job.at).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}),letter=d.kind==='letter';
 const result=job.outcome==='positive'?(d.kind==='citation'?`Localizei ${target} no endereço indicado no mandado e efetivei a citação, com entrega da contrafé e ciência do conteúdo da ordem.`:d.kind==='intimation'?`Localizei ${target} e dei ciência pessoal do teor da determinação, mediante entrega de cópia.`:letter?`O destinatário ${target} recebeu o ofício e informa o recebimento da solicitação. Não encaminha documento técnico adicional nem comprovação de fato que não conste do dossiê.`:`Compareci ao local indicado para a constatação determinada. A diligência foi realizada nos limites da ordem, sem medição técnica ou perícia. Este termo não estabelece responsabilidade ou conclusão técnica sobre a controvérsia.`):`Não foi possível ${letter?'obter resposta útil do destinatário do ofício':'localizar o destinatário no endereço indicado e concluir a diligência'}. Devolvo o expediente com resultado negativo, para apreciação e novas determinações do juízo. Não houve ${d.kind==='citation'?'citação pessoal':d.kind==='intimation'?'intimação pessoal':'cumprimento integral da ordem'}.`;
 return {title:letter?'Resposta ao ofício':'Certidão do oficial de justiça',body:`${letter?'RESPOSTA AO OFÍCIO':'CERTIDÃO'}\nProcesso ${f.number}\nReferência ao expediente do evento ${job.notice}.\nData da diligência: ${date}.\nDestinatário: ${target}.\n\n${result}\n\nVila Aurora, ${date}.\n${letter?target:court.bailiff}\n${letter?'Destinatário do ofício':'Oficial de Justiça'}`,annexes:[]};
}
