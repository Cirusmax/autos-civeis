import {randomUUID} from 'node:crypto';
import {classifyAct,generate,generateCertificate,generateInitial} from './ai.mjs';
import {localResponse} from './procedure.mjs';
import {attachmentPlan,withAttachments} from './attachments.mjs';
import {diligenceResponse} from './diligences.mjs';

function message(error){
 const text=String(error?.message||error);
 if(/fetch failed|ECONNREFUSED|ECONNRESET|socket closed/i.test(text))return 'Não foi possível acessar o LM Studio. Verifique o servidor local e o modelo carregado e tente novamente.';
 if(/timed out|timeout/i.test(text))return 'O LM Studio excedeu o tempo de resposta. A tarefa ficou salva para nova tentativa.';
 return text.slice(0,1600);
}

export function dueTask(store,mode='lmstudio'){
 const {pending}=store.raw(),due=store.dueJobs();
 if(!due.length)return null;
 return {kind:due.every(j=>j.certificate)?'certificate':'continue',event:pending.judicialEvent,
  pendingId:pending.id,ids:due.map(j=>j.id),mode,urgent:due.some(j=>j.diligence||j.certificate||(j.action||pending.action).id==='urgent')};
}

// One persisted item per case. No token, prompt or document copy is kept here.
// Every result is committed by Store in one transaction. The task id and event
// guards below also cover a crash between a commit and removing its queue item.
export class SecretaryQueue {
 constructor(registry,settings,power){
  this.power=power;this.resumes=new Map();this.clients=new Map();this.skips=new Map();
  this.registry=registry;
  this.settings=settings;
  this.version=randomUUID();
  this.items=new Map();
  this.waiting=[];
  this.running=null;
  this.sequence=Date.now();
  for(const [id,store] of registry.stores){
   const s=store.raw();
   let job=s.backgroundJob;
   if(!job&&s.analysisPending){
    job=this.task({kind:'classify',event:s.analysisPending.event});
    if(s.analysisPending.error)job={...job,status:'failed',error:s.analysisPending.error};
   }
   if(!job){
    const due=dueTask(store);
    if(due?.kind==='certificate')job=this.task(due);
    if(job&&s.pending.secretaryError)job={...job,status:'failed',error:s.pending.secretaryError};
   }
   if(!job)continue;
   this.sequence=Math.max(this.sequence,job.seq);
   this.items.set(id,job);
   if(job.status!=='failed')this.waiting.push(id);
  }
  for(const [id,job] of registry.intake()){
   if(registry.stores.has(job.caseId)){registry.recordIntake(id,null);continue;}
   this.sequence=Math.max(this.sequence,job.seq);
   this.items.set(id,job);
   if(job.status!=='failed')this.waiting.push(id);
  }
  this.sort();
  for(const id of this.waiting)this.write(id,{...this.items.get(id),status:'queued',progress:undefined});
  this.wake();
 }
 task(fields){return {...fields,seq:++this.sequence,status:'queued',error:undefined,progress:undefined};}
 has(id){return this.items.has(id)&&this.items.get(id).status!=='failed';}
 priority(job){
  return job.kind==='classify'?1:job.kind==='certificate'||job.urgent?2:job.kind==='distribution'?4:3;
 }
 sort(){
  const rank=id=>(this.skips.get(id)||0)>=6?0:this.priority(this.items.get(id));
  this.waiting.sort((a,b)=>rank(a)-rank(b)||this.items.get(a).seq-this.items.get(b).seq);
 }
 list(){
  return [...this.items].map(([caseId,job])=>{
   const {event,kind,status,error,progress}=job;
   return {caseId,number:job.fixture?.facts.number||this.registry.get(caseId).facts.number,
    subject:job.fixture?.facts.subject,event,kind,status,error,progress,priority:this.priority(job),
    position:status==='queued'?this.waiting.indexOf(caseId)+1:0};
  }).sort((a,b)=>Number(a.status==='failed')-Number(b.status==='failed')||a.position-b.position);
 }
 write(id,job){
  if(id.startsWith('new-'))this.registry.recordIntake(id,job);
  else{
   const store=this.registry.get(id);
   store.save({...store.raw(),backgroundJob:job||undefined});
  }
  if(job)this.items.set(id,job);else this.items.delete(id);
  this.version=randomUUID();
 }
 enqueue(id,fields){
  if(this.has(id))throw new Error('Este processo já está na fila.');
  const job=this.task(fields);
  if(job.kind==='distribution'){this.write(id,job);this.accept(id,job);return;}
  const store=this.registry.get(id),s=store.raw();
  if(job.kind==='classify'&&s.analysisPending?.event===job.event)s.analysisPending.error=null;
  if(s.pending){s.pending.secretaryError=null;s.pending.reviewProgress=null;}
  store.save({...s,backgroundJob:job});
  this.accept(id,job);
 }
 accept(id,job){
  this.items.set(id,job);
  this.version=randomUUID();
  this.waiting.push(id);
  this.sort();
  this.wake();
 }
 retry(id){
  const job=this.items.get(id);
  if(job?.status!=='failed')throw new Error('Não há tarefa com falha neste processo.');
  this.enqueue(id,job);
 }
 startCertificate(id){
  const due=dueTask(this.registry.get(id));
  if(due?.kind==='certificate'&&!this.has(id))this.enqueue(id,due);
 }
 // Persist the private dossier before generation. A retry always uses the same people and facts.
 distribute(fixture,mode,background){
  const caseId=randomUUID(), id='new-'+caseId;
  this.enqueue(id,{kind:'distribution',fixture,caseId,mode});
  if(background)return {queued:true,taskId:id};
  return new Promise((resolve,reject)=>this.clients.set(id,{resolve,reject}));
 }
 wake(){
  if(this.running||!this.waiting.length)return;
  const id=this.waiting.shift();
  this.running=id;this.skips.delete(id);
  for(const other of this.waiting)this.skips.set(other,(this.skips.get(other)||0)+1);
  setImmediate(()=>{
   const resume=this.resumes.get(id);
   if(resume){this.resumes.delete(id);resume();return;}
   this.process(id).catch(e=>console.error('Falha na fila da secretaria:',message(e))).finally(()=>{
    this.running=null;
    try{this.onSettled?.(id);}catch(e){console.error('Calendário da Vara:',message(e));}
    this.wake();
   });
  });
 }
 // Yield only between model requests. Paused promises keep their local progress.
 // On restart only committed results survive and event guards prevent duplicate filings.
 async pause(id){
  const current=this.items.get(id),next=this.waiting[0];
  if(!next)return;
  const waiting=this.items.get(next);
  if(this.priority(waiting)>this.priority(current)&&(this.skips.get(next)||0)<6)return;
  this.write(id,{...current,status:'queued',seq:++this.sequence});
  this.waiting.push(id);this.sort();
  this.running=null;
  await new Promise(resolve=>{this.resumes.set(id,resolve);this.wake();});
  this.write(id,{...this.items.get(id),status:'running'});
 }
 async process(id){
  const job={...this.items.get(id),status:'running'};
  const store=job.kind==='distribution'?null:this.registry.get(id);
  let turns=0;
  const settings={...this.settings(),reviewCache:store?.reviewCache,measure:this.power?.measure,
   yieldTurn:async()=>{
    turns++;
    if(turns>1&&this.waiting.length){
     const later=this.items.get(this.waiting[0]);
     if(turns>2||this.priority(later)<this.priority(job))await this.pause(id);
    }
    await this.power?.prepare(settings);
   }};
  this.write(id,job);
  try{
   if(job.kind==='distribution'){
    const data=job.fixture;
    if(!this.registry.stores.has(job.caseId)){
     const fixture=job.mode==='lmstudio'?await generateInitial(settings,data):data;
     this.registry.create(fixture,job.caseId);
    }
    this.write(id,null);
    this.clients.get(id)?.resolve({id:job.caseId});
    this.clients.delete(id);return;
   }
   if(job.kind==='classify'){
    const event=store.view().events.find(e=>e.id===job.event);
    const doc=event?.documents.find(d=>d.source==='Ato escrito pelo usuário');
    if(!doc)throw new Error('Pronunciamento não encontrado.');
    if(store.raw().analysisPending?.event===job.event||event.meta.classification?.status!=='complete'||event.meta.classification?.manual||job.reanalyze){
     const signed=store.document(doc.id);
     const result=await classifyAct(settings,{type:signed.title,body:signed.body},store.facts,store.raw(),store.transcript(),job.event);
     store.applyClassification(job.event,result);
     const pending=store.raw().analysisPending;
     if(pending?.event===job.event)throw new Error(pending.error||'Providência pendente de revisão.');
    }
   }else if(store.raw().pending?.id===job.pendingId&&store.dueJobs().some(j=>job.ids.includes(j.id))){
    await fulfill(store,job,settings,progress=>{
     const s=store.raw();
     store.save({...s,pending:{...s.pending,reviewProgress:progress}});
     this.write(id,{...this.items.get(id),progress:{done:progress.checkedParts,total:progress.totalParts}});
    });
   }
   this.write(id,null);
   this.startCertificate(id);
  }catch(e){
   const error=message(e);
   if(job.kind==='distribution'){
    this.clients.get(id)?.reject(new Error(error));this.clients.delete(id);
   }else if(job.kind==='classify')store.classificationFailed(job.event,error);
   else if(job.kind==='certificate'){
    const s=store.raw();
    if(s.pending?.id===job.pendingId)store.save({...s,pending:{...s.pending,secretaryError:error}});
   }
   this.write(id,{...job,status:'failed',error});
  }
 }
}

async function fulfill(store,task,config,progress){
 const state=store.raw(),p=state.pending,due=store.dueJobs();
 if(!due.every(j=>task.ids.includes(j.id)))throw new Error('A pauta de manifestações mudou. Confira a data dos autos.');
 const responses=[];
 for(const job of due.filter(j=>!j.absent)){
  const action=job.action||p.action,variation=job.variation||p.variation;
  if(job.certificate){
   responses.push(await generateCertificate(config,{...action,judicialEvent:p.judicialEvent,order:p.order},
    store.transcript(),store.facts,state,store.view().events,progress));
   continue;
  }
  if(job.diligence){
   const f=store.facts;
   responses.push(diligenceResponse(job,f,store.privateData()));
   continue;
  }
  const facts=store.factsFor(job.role);
  const plan=attachmentPlan(action,job.role,facts,state.clock);
  const response=task.mode==='script'
   ?localResponse({...action,id:['bailiffDefense','serve'].includes(action.id)?'cite':action.id,doc:job.doc},job.role,p.order,facts,variation)
   :await generate(config,{...action,doc:job.doc},job.role,p.order,store.transcript(),facts,variation,state.clock,plan);
  responses.push(withAttachments(response,plan));
 }
 const source=due.every(j=>j.diligence||j.absent)?'Secretaria · cumprimento de expedientes':due.every(j=>j.certificate&&['certifyDeadline','certifyFinality'].includes((j.action||p.action).id))
  ?'Secretaria · registros de prazos e recursos':task.kind==='certificate'?'Secretaria · LM Studio · '+config.model
  :task.mode==='script'?'Acervo local':'LM Studio · '+config.model;
 store.completeDue(task.pendingId,responses,source);
}
