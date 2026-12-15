import {certificateFacts} from './certificates.mjs';
import {ordersTriage} from './triage.mjs';
import {endOfDeadline} from './calendar.mjs';

// A contingent order to archive is not an instruction to close the case now.
export function archiveOrdered(order){
 const text=order.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/["“][^"”]*["”]/g,' ');
 return text.split(/[.;!?]/).some(line=>{
  const clause=line.replace(/\b(?:caso |se )?nao (?:haja|houver|havendo|seja interposto) recurso\b/g,'');
  if(/\b(nao|deixo de|sem baixa|vedad[oa]|suspendo|requer|requereu|pediu|pleiteou|solicitou|determinado|determinou|indeferido|indefiro|dispenso|revogo|desarquivamento)\b/.test(clause))return false;
  return /\b(arquivem?-se|arquivem? (?:o feito|os autos|o processo)|proceda-se (?:a|ao|com)[^.;]{0,50}arquivamento|determino [^.;]{0,50}arquivamento|de-se baixa|baixem-se|baixe-se)\b/.test(clause);
 });
}

export function waitForAppeals(store,context,postponed=[]){
 const s=store.raw();
 const {sentence,until}=certificateFacts({id:'certifyFinality'},s,store.view().events);
 if(!sentence)throw new Error('Não há sentença nos autos para abrir prazo recursal.');
 const publication=s.lastJudicial?.type==='Sentença'?s.lastJudicial.publication:null;
 const wait={sentence,until,publication,embargosUntil:publication?endOfDeadline(publication,5,s.holidays):null,reason:'Aguardando publicação e decurso dos prazos recursais.',context,postponed,
  archive:archiveOrdered(context.order)||!!s.finalityWait?.archive};
 store.save({...s,finalityWait:wait});
}

// Recheck from the event ledger on each change of clock, including after an
// appeal. There is no live job, task event or negative certificate while waiting.
export function checkFinality(store){
 const s=store.raw(),wait=s.finalityWait;
 if(!wait||s.finality||s.analysisPending||s.pending?.actionId==='certifyFinality')return;
 const facts=certificateFacts({id:'certifyFinality'},s,store.view().events);
 if(s.pending||!facts.allowed||wait.sentence!==facts.sentence||s.stage!=='sentenced'){
  const reason=s.embargos?'Prazo recursal interrompido pelos embargos de declaração.':
   s.appeal?'Apelação em andamento. Aguardando julgamento definitivo.':
   s.pending?'Aguardando a manifestação ou diligência em curso.':
   s.calendarEvents.some(m=>!m.done&&facts.notices.some(n=>n.ref===wait.sentence&&n.event===m.ref))?'Aguardando publicação da sentença no DJEN.':
   facts.reasons[0]||'Aguardando conferência da secretaria.';
  store.save({...s,finalityWait:{...wait,reason,until:s.appeal||s.embargos?null:facts.until}});
  return;
 }
 const {context,postponed}=wait;
 const deadline=postponed.find(a=>a.id==='certifyDeadline');
 if(deadline){
  // A separate certificate of expiration, when ordered, comes before finality.
  store.save({...s,finalityWait:{...wait,postponed:postponed.filter(a=>a.id!=='certifyDeadline')}});
  store.scheduleCertificate(deadline,context);
  return;
 }
 const finalAction={id:'certifyFinality',roles:['Secretaria'],doc:'Certidão de trânsito em julgado',
  label:'Certificar o trânsito em julgado',evidence:'Decurso dos prazos recursais da sentença do evento '+facts.sentence+'.'};
 store.scheduleCertificate(finalAction,context);
 const current=store.raw();
 store.save({...current,finalityWait:null,pending:{...current.pending,archive:wait.archive,followUps:postponed}});
}

// Older versions sent some cases for certification at signature. Only annotate
// the resulting premature chain. Keep every document, timestamp and event ID.
export function restoreAppealWindow(store){
 const s=store.raw(),last=s.lastJudicial;
 if(s.stage!=='sentenced'||s.finalityWait||s.finality||s.pending||s.analysisPending||last?.type!=='Sentença')return;
 const events=store.view().events;
 const sentence=events.find(e=>e.id===last.id);
 if(!sentence||sentence.meta.secretaryPlanVersion!==2)return;
 if(!events.some(e=>e.meta.kind==='intimation'&&e.meta.recursal&&e.meta.ref===last.id&&e.meta.status==='ABERTO'))return;
 const early=new Set();
 for(const e of events.slice().reverse()){
  if(e.id<=last.id)continue;
  const {kind,ref,review,judicialRef}=e.meta;
  if(kind==='certificate'&&judicialRef===last.id&&(
   review?.action==='certifyFinality'&&review.finality?.allowed===false||
   review?.action==='triage'&&!ordersTriage(last.body)&&!sentence.meta.classification?.orderSources?.length
  )){
   early.add(e.id);
   if(events.some(x=>x.id===ref&&x.meta.kind==='secretary-task'&&x.meta.ref===last.id))early.add(ref);
  }
  if(kind==='conclusion'&&early.has(ref))early.add(e.id);
 }
 for(const e of events.filter(e=>early.has(e.id))){
  const meta={...e.meta,superseded:'Movimentação automática indevida durante o prazo recursal da sentença do evento '+last.id+'.'};
  store.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify(meta),e.id);
 }
 waitForAppeals(store,{order:last.body,type:last.type,judicialEvent:last.id});
 checkFinality(store);
}
