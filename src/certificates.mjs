import {endOfDeadline,plusDays} from './calendar.mjs';

export const certificateTitles={triage:'Certidão de triagem',certify:'Certidão de cumprimento',certifyDeadline:'Certidão de decurso de prazo',certifyFinality:'Certidão de trânsito em julgado'};
export function quoteCandidates(body){
 const result=[];for(let start=0;start<body.length;){let end=Math.min(start+170,body.length);if(end<body.length){const space=body.lastIndexOf(' ',end);if(space>start+80)end=space;}const quote=body.slice(start,end).trim();if(quote.length>=12)result.push(quote);start=end;}
 return [...new Set(result)];
}
export function reviewBatches(transcript,limit=16000){
 const parts=[];
 for(const d of transcript.filter(d=>d.documentId&&d.body?.trim().length>=12))for(let start=0;start<d.body.length;){const end=d.body.length-start<=6012?d.body.length:start+6000;parts.push({partId:d.documentId+':'+start,documentId:d.documentId,event:d.id,code:d.code,title:d.title,start,body:d.body.slice(start,end)});start=end;}
 const batches=[];let batch=[],size=0;for(const part of parts){if((size+part.body.length>limit||batch.length>=6)&&batch.length){batches.push(batch);batch=[];size=0;}batch.push(part);size+=part.body.length;}if(batch.length)batches.push(batch);return batches;
}
export function validateReview(value,parts){
 if(!Array.isArray(value?.findings)||value.findings.length!==parts.length)throw new Error('A certidão não conferiu todos os documentos do lote. Nenhuma certidão foi juntada.');
 const seen=new Set();return value.findings.map(f=>{const part=parts.find(p=>p.partId===f.partId);if(!part||seen.has(f.partId)||typeof f.quote!=='string'||f.quote.length<12||f.quote.length>600||!part.body.includes(f.quote)||typeof f.observation!=='string'||f.observation.trim().length<15||f.observation.length>1100)throw new Error('A conferência documental não trouxe referência literal válida. Nenhuma certidão foi juntada.');seen.add(f.partId);return {...f,event:part.event,code:part.code,title:part.title,documentId:part.documentId};});
}
export function certificateFacts(action,state,events){
 const notices=events.filter(e=>e.meta.kind==='intimation'&&e.meta.days&&!e.meta.superseded).map(e=>({
  event:e.id,ref:e.meta.ref,recipient:e.meta.recipient,status:e.meta.status,days:e.meta.days,
  end:e.meta.window?.end?e.meta.window.end+'T23:59:59-03:00':endOfDeadline(e.meta.anchor||e.stamp,e.meta.days,state.holidays),
  closedBy:e.meta.closedBy,recursal:e.meta.recursal??(!e.meta.orderEvidence&&e.meta.days===15)
 }));
 if(action.id==='certifyFinality'){
  const sentence=events.filter(e=>e.documents.some(d=>d.title==='Sentença'&&d.source==='Ato escrito pelo usuário')).sort((a,b)=>b.id-a.id)[0];
  const reasons=[];
  if(!sentence)reasons.push('Não há sentença registrada nos autos.');
  if(state.embargos||events.some(e=>e.id>(sentence?.id||Infinity)&&e.description==='EMBARGOS DE DECLARAÇÃO'&&!events.some(x=>x.id>e.id&&x.documents.some(d=>d.source==='Ato escrito pelo usuário'))))reasons.push('Há embargos de declaração pendentes de solução ou de conferência.');
  if(state.appeal||['appealFiled','onAppeal'].includes(state.stage))reasons.push('Há apelação sem retorno de julgamento definitivo registrado.');
  if(state.incidents?.some(i=>!['Encerrado','Baixado'].includes(i.status)))reasons.push('Há recurso vinculado sem baixa definitiva registrada.');
  const finalNotices=sentence?notices.filter(n=>n.ref===sentence.id&&n.recursal&&n.days>=15):[];
  for(const role of ['Autora','Réu'])if(!finalNotices.some(n=>n.recipient===role))reasons.push('Não foi localizada intimação da sentença para '+role+'.');
  const interrupted=finalNotices.some(n=>n.status==='INTERROMPIDO');if(interrupted)reasons.push('O prazo recursal da sentença foi interrompido; é necessário conferir sua reabertura após os embargos.');
  if(finalNotices.some(n=>new Date(n.end)>=new Date(state.clock)))reasons.push('O prazo recursal ainda não terminou para todas as partes.');
  if(finalNotices.some(n=>n.status!=='FECHADO'))reasons.push('Ainda falta o registro de encerramento dos prazos recursais.');
  if(notices.some(n=>n.status==='ABERTO'&&!finalNotices.includes(n)))reasons.push('Existe outro prazo em aberto.');
  if(state.pending?.reaction)reasons.push('Há manifestação recursal em preparação.');
  if(state.calendarEvents?.some(m=>!m.done&&finalNotices.some(n=>n.event===m.ref)))reasons.push('A publicação da sentença ainda não foi concluída.');
  const terminal=finalNotices.map(n=>n.end).sort().at(-1);
  return {allowed:!reasons.length,reasons,sentence:sentence?.id,until:terminal||null,date:!reasons.length&&terminal?plusDays(terminal.slice(0,10)+'T12:00:00Z',1).slice(0,10):null,notices};
 }
 if(action.id==='certifyDeadline')return {notices,expired:notices.filter(n=>new Date(n.end)<new Date(state.clock)),open:notices.filter(n=>new Date(n.end)>=new Date(state.clock)&&n.status==='ABERTO')};
 return {notices};
}
export function certificateDocument(action,facts,state,events,findings,source){
 const checked=certificateFacts(action,state,events);
 const title=action.id==='certifyFinality'&&!checked.allowed?'Certidão de verificação de trânsito em julgado':
  action.id==='certifyDeadline'&&!checked.expired.length?'Certidão de situação dos prazos':certificateTitles[action.id];
 const lines=[];
 const date=new Date(state.clock).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
 if(action.id==='certifyFinality'||action.id==='certifyDeadline'){
  const finality=action.id==='certifyFinality';
  const notices=finality?checked.notices.filter(n=>n.ref===checked.sentence&&n.recursal):checked.notices;
  lines.push(`Em ${date}, conferi os registros de ${finality?'intimação da sentença e de recursos':'prazos processuais'}.`);
  lines.push(notices.map(n=>{
   const end=n.end.slice(0,10).split('-').reverse().join('/');
   const closure=n.closedBy?' pelo evento '+n.closedBy:'';
   return `Evento ${n.event} — ${n.recipient}, prazo de ${n.days} dias úteis, termo final em ${end}. Situação registrada em ${date} — ${n.status}${closure}.`;
  }).join('\n')||'Não foram localizados prazos com termo final registrado.');
  if(finality)lines.push(checked.allowed?
   `Certifico o trânsito em julgado da sentença do evento ${checked.sentence}, ocorrido em ${checked.date.split('-').reverse().join('/')}, após o término dos prazos recursais registrados, sem recurso pendente nos autos.`:
   'Não foi possível certificar o trânsito em julgado. '+checked.reasons.join(' '));
 }else{
  lines.push(`Certifico que, em ${date}, conferi os autos de ${facts.claimant} em face de ${facts.defendant} em cumprimento à determinação do evento ${action.judicialEvent}.`,`Objeto da conferência — ${action.evidence}`);
 }
 if(action.id==='triage'){
  const docs=events.flatMap(e=>e.documents.map(d=>({...d,event:e.id}))),located=filter=>docs.filter(filter).map(d=>`evento ${d.event}, ${d.code}`).join('; ');
  const proc=located(d=>/^PROC\d/.test(d.code)||/procuração/i.test(d.title)),identity=located(d=>/^(RG|CPF|IDENT)\d/.test(d.code)||/^(documento de identidade|carteira de identidade)/i.test(d.title)),address=located(d=>/^COMPEND\d/.test(d.code)||/comprovante de (residência|endereço)/i.test(d.title)),costs=located(d=>/custas|taxa judiciária/i.test(d.title));
  const feeOrders=events.filter(e=>/^fees_/.test(e.meta.movementCode||'')).map(e=>`evento ${e.id}: ${e.description}`).join('; ');
  lines.push(`Conferência formal de triagem:\n• Cadastro: ${facts.class}; autor ${facts.claimant}; ré ${facts.defendant}; valor atribuído R$ ${Number(facts.value).toLocaleString('pt-BR',{minimumFractionDigits:2})}.\n• Instrumentos de mandato localizados: ${proc||'não localizados por código/título'}. A extensão dos poderes não é presumida.\n• Documentos de identificação: ${identity||'não localizados como documentos próprios por código/título'}.\n• Comprovantes de endereço: ${address||'não localizados como documentos próprios por código/título'}.\n• Custas: ${costs||'não localizado documento próprio por título'}.\n• Pronunciamentos classificados sobre gratuidade: ${feeOrders||'não localizado movimento específico'}.\nA indicação de documento não localizado é restrita ao índice e deve ser lida com as observações de conteúdo abaixo. Eventual necessidade de regularização será apreciada pelo juízo, sem exigência automática pela secretaria.`);
  const inventory=[...docs].sort((a,b)=>a.event-b.event).map(d=>`Evento ${d.event}, ${d.code} — ${d.title}`);
  const report=findings.map(f=>`Evento ${f.event}, ${f.code} — ${f.title}\n${f.observation}\nTrecho conferido — “${f.quote}”`).join('\n\n');
  lines.push('Documentos conferidos\n'+inventory.join('\n'),'Conferência do conteúdo\n'+report,
   'A conferência se limita aos registros e documentos dos autos. A autenticidade externa e a suficiência da prova dependem de apreciação própria.');
 }else if(action.id==='certify'){
  const relevant=findings.filter(f=>f.relevant===true);
  lines.push(relevant.map(f=>`Evento ${f.event}, ${f.code} — ${f.observation}\nTrecho conferido — “${f.quote}”`).join('\n\n')||'Os registros examinados não permitiram confirmar o fato solicitado. Submeto a questão à apreciação do juízo.');
 }
 return {title,code:'CERT1',body:lines.join('\n\n'),annexes:[],certificate:{action:action.id,checkedDocuments:[...new Set(findings.map(f=>f.documentId))],findings,finality:action.id==='certifyFinality'?checked:null,source}};
}
