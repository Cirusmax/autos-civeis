import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {facts,initialDocuments,stages,availableActions,resolveAction} from './scenario.mjs';
import {court,headerData} from './court.mjs';
import {businessDate,plusDays,deadlineWindow,validateHolidays} from './calendar.mjs';
import {draw} from './cases.mjs';
import {extraActions,extraStages,appealGrounds,possibleReactions,chooseReaction} from './procedure.mjs';
import {movementCatalog,primaryMovement,validateClassification} from './movements.mjs';
import {roleFacts} from './deep-cases.mjs';
import {bailiffAction,bailiffDefense,mandateDocument,targetName,prepareDiligence} from './diligences.mjs';
import {attachmentPlan} from './attachments.mjs';
import {planSecretary} from './secretary.mjs';
import {orderContext} from './order-context.mjs';
import {initialTriage} from './triage.mjs';
import {certificateFacts} from './certificates.mjs';
import {checkFinality,restoreAppealWindow,waitForAppeals} from './finality.mjs';

const other=role=>role==='Autora'?'Réu':'Autora';
export class Store {
 constructor(file,fixture){
  this.db=new DatabaseSync(file);
  this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
   CREATE TABLE IF NOT EXISTS history(key TEXT PRIMARY KEY,value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS readings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,description TEXT NOT NULL,actor TEXT NOT NULL,stamp TEXT NOT NULL,source TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,event_id INTEGER REFERENCES events(id),code TEXT NOT NULL,title TEXT NOT NULL,author TEXT NOT NULL,body TEXT NOT NULL,source TEXT NOT NULL);`);
  this.db.exec('CREATE INDEX IF NOT EXISTS event_documents ON documents(event_id)');
  this.reviewCache={
   get:key=>JSON.parse(this.db.prepare('SELECT value FROM readings WHERE key=?').get(key)?.value??'null'),
   set:(key,value)=>this.db.prepare('INSERT OR REPLACE INTO readings VALUES(?,?)').run(key,JSON.stringify(value))
  };
  if(!this.db.prepare('PRAGMA table_info(events)').all().some(c=>c.name==='meta'))this.db.exec("ALTER TABLE events ADD COLUMN meta TEXT NOT NULL DEFAULT '{}'");
  if(!this.db.prepare('SELECT 1 FROM state').get())this.transaction(()=>{
   if(fixture?.privateData){
    const {characters,...story}=fixture.privateData;
    this.db.prepare('INSERT INTO history VALUES(?,?)').run('story',JSON.stringify(story));
    if(characters)this.db.prepare('INSERT INTO history VALUES(?,?)').run('characters',JSON.stringify(characters));
   }
   this.save({facts:fixture?.facts||facts,stage:'initial',pending:null,clock:fixture?.facts.createdAt||'2026-12-15T12:00:00.000Z',draft:{type:'Despacho',action:'cite',body:''},revision:0,presentationVersion:2,calendarVersion:2,holidays:[],reactions:[],incidents:[]});
   this.addEvent('Distribuído por sorteio (VLA 1ª V.CV)','Advogada da autora',fixture?.source||'Acervo local',(fixture?.documents||initialDocuments).map(([code,title,author,body])=>({code,title,author,body})),{kind:'distribution'});
   this.addEvent('Conclusos para Despacho','Secretaria','Secretaria',[initialTriage(this.facts,this.transcript())],{kind:'registry',initialTriage:true});
  });
  this.transaction(()=>{
   const s=this.raw();
   if(s.presentationVersion!==2){
    for(const [code,title,author,body]of initialDocuments)this.db.prepare("UPDATE documents SET title=?,author=?,body=? WHERE event_id=1 AND code=? AND source='Roteiro fictício'").run(title,author,body,code);
    this.db.prepare("UPDATE events SET description='Distribuído por sorteio (VLA 1ª V.CV)' WHERE id=1 AND source='Roteiro fictício'").run();
    this.db.prepare("UPDATE events SET description='Conclusos para Despacho' WHERE description='Conclusos para análise da petição inicial'").run();
   }
   this.db.prepare("UPDATE documents SET author=? WHERE author='Thiago' AND source='Ato escrito pelo usuário'").run(court.judge);
   const f={...(s.facts||facts),courtHeader:{...court,...s.facts?.courtHeader}};
   this.save({...s,facts:f,presentationVersion:2,holidays:s.holidays||[],reactions:s.reactions||[],incidents:s.incidents||[],calendarEvents:s.calendarEvents||[]});
   // Attach timing to a legacy pending round, without changing its act, draft or id.
   if(s.pending&&!s.pending.jobs){const a=availableActions(s.stage).find(a=>a.id===s.pending.actionId);if(a)this.schedule(a,s.pending);}
   if(s.calendarVersion!==2)this.updateCalendar();
   restoreAppealWindow(this);
  });
 }
 raw(){return JSON.parse(this.db.prepare('SELECT json FROM state WHERE id=1').get().json);}
 updateCalendar(){
  const s=this.raw(),last=s.lastJudicial,dates=s.calendarEvents;
  const rows=this.db.prepare("SELECT id,stamp,meta FROM events WHERE json_extract(meta,'$.kind')='intimation'").all();
  for(const row of rows){
   const m=JSON.parse(row.meta);
   if(!m.days)continue;
   // Never alter a publication that actually occurred, or reopen a closed term.
   const upcoming=dates.filter(d=>d.ref===row.id&&!d.done);
   const revise=m.status==='ABERTO'&&m.recursal&&last?.id===m.ref&&last.type==='Sentença'
    &&upcoming.length===2&&upcoming.every(d=>d.at>s.clock);
   if(revise){
    last.publication=m.anchor=businessDate(last.stamp,2,s.holidays);
    for(const d of upcoming)d.at=d.description==='Publicado no DJEN'?m.anchor:businessDate(last.stamp,1,s.holidays);
   }
   m.window=deadlineWindow(m.anchor||row.stamp,m.days,s.holidays,!revise);
   this.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify(m),row.id);
  }
  this.save({...s,calendarVersion:2});
 }
 get facts(){const f=this.raw().facts;return {...f,courtHeader:{...court,...f.courtHeader}};}
 privateData(){
  const parts=Object.fromEntries(this.db.prepare('SELECT * FROM history').all().map(row=>[row.key,JSON.parse(row.value)]));
  return parts.story?{...parts.story,...(parts.characters?{characters:parts.characters}:{})}:null;
 }
 factsFor(role){
  const data=this.privateData(),f=this.facts;
  if(data)return roleFacts(f,data,role);
  if(role==='Réu')return f;
  if(!f.dispute)return {...f,narrative:this.transcript().filter(d=>d.id===1).map(d=>d.body).join('\n').slice(0,2400)};
  const {defense,reconvention,...dispute}=f.dispute;
  return {...f,dispute,narrative:[f.claimantQualification,f.defendantQualification,...Object.values(dispute).filter(v=>typeof v==='string')].join('\n')};
 }
 save(value){this.db.prepare('INSERT OR REPLACE INTO state VALUES(1,?)').run(JSON.stringify(value));}
 transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const v=fn();this.db.exec('COMMIT');return v;}catch(e){this.db.exec('ROLLBACK');throw e;}}
 addEvent(description,actor,source,docs=[],meta={}){
  const s=this.raw();const {at,advanceDays,...details}=meta;
  const stamp=at||new Date(new Date(s.clock).getTime()+(advanceDays||0)*86400000+1000).toISOString();
  if(details.kind==='intimation'&&details.days)details.window=deadlineWindow(details.anchor||stamp,details.days,s.holidays);
  const id=Number(this.db.prepare('INSERT INTO events(description,actor,stamp,source,meta) VALUES(?,?,?,?,?)').run(description,actor,stamp,source,JSON.stringify(details)).lastInsertRowid);
  for(const [i,d]of docs.entries()){
   const prefix=({'Contestação':'CONT','Réplica':'REPLICA','Emenda à petição inicial':'EMENDAINIC','Sentença':'SENT','Despacho':'DESP','Decisão interlocutória':'DEC','Embargos de declaração':'EMBDECL','Apelação':'APELACAO','Agravo de instrumento':'AGRAVO','Contrarrazões de apelação':'CONTRAZ'})[d.title]||'PET';
   this.db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?,?)').run(randomUUID(),id,d.code||`${prefix}${i+1}`,d.title,d.author||actor,d.body,source);
  }
  if(stamp>s.clock)this.save({...s,clock:stamp});return id;
 }
 options(){const s=this.raw();let list=[...availableActions(s.stage),...extraActions.filter(a=>a.from.includes(s.stage))];
  if(!s.reconvention)list=list.filter(a=>a.id!=='reconventionReply');
  if(!s.settlement?.accepted)list=list.filter(a=>a.id!=='homologate');
  if(s.reconvention&&!s.reconventionAnswered)list=list.filter(a=>!['reply','conclude'].includes(a.id));
  return list;
 }
 stageLabel(s=this.raw()){
  if(s.archived)return 'Arquivado definitivamente';
  if(s.finality)return 'Trânsito em julgado';
  if(s.stage==='sentenced'&&s.finalityWait)return 'Sentença · prazo recursal';
  return extraStages[s.stage]||stages[s.stage];
 }
 canMinute(s=this.raw()){
  return !s.archived&&!s.pending&&!s.analysisPending&&!s.noticeWait&&!s.finality&&this.options().length>0;
 }
 view(){const s=this.raw(),f=this.facts;const {backgroundJob,...visible}=s;
  const court=f.courtHeader;
  const registryStatus=s.analysisPending?'Aguardando classificação do pronunciamento':s.pending?'Aguardando cumprimento pela secretaria':s.noticeWait?'Aguardando publicação ou encerramento da intimação':s.finality||s.stage==='sentenced'||s.stage==='onAppeal'?this.stageLabel(s):'Autos disponíveis no gabinete';
  return {...visible,canMinute:this.canMinute(s),registryStatus,facts:f,header:headerData(f,'Despacho'),stageLabel:this.stageLabel(s),actions:this.options(),appealGrounds,reactionAvailable:!s.analysisPending&&possibleReactions(s,f).length>0,nextAt:this.nextAt(),events:this.db.prepare('SELECT * FROM events ORDER BY id DESC').all().map(e=>{
   const meta=JSON.parse(e.meta);const party=e.actor==='Autora'||e.actor==='Advogada da autora'?'claimant':e.actor==='Réu'?'defendant':null;
   return {...e,meta,party,deadline:meta.kind==='intimation'&&meta.days?meta.window||deadlineWindow(meta.anchor||e.stamp,meta.days,s.holidays):null,user:meta.user||(e.actor==='Oficial de Justiça'?court.bailiffUser:e.actor==='Usuário-juiz'?court.judgeUser:e.actor==='Secretaria'?court.clerkUser:party==='claimant'?court.claimantUser:party==='defendant'?court.defendantUser:e.actor),actorName:e.actor==='Oficial de Justiça'?court.bailiff:e.actor==='Usuário-juiz'?court.judge:e.actor==='Secretaria'?court.clerk:party==='claimant'?court.claimantCounsel:party==='defendant'?court.defendantCounsel:e.actor,documents:this.db.prepare('SELECT id,code,title,author,source FROM documents WHERE event_id=?').all(e.id)};
  })};}
 document(id){return this.db.prepare('SELECT * FROM documents WHERE id=?').get(id);}
 transcript(){return this.db.prepare('SELECT e.id,e.description,e.actor,d.id AS documentId,d.code,d.title,d.body FROM events e LEFT JOIN documents d ON d.event_id=e.id ORDER BY e.id').all();}
 draft(d){if(!['Despacho','Decisão interlocutória','Sentença'].includes(d.type)||typeof d.body!=='string'||d.body.length>60000)throw new Error('Minuta inválida.');this.save({...this.raw(),draft:{type:d.type,action:d.action,body:d.body,ground:d.ground||'none',groundReason:d.groundReason||''}});}
 publish(d,classification,backgroundJob){return this.transaction(()=>{
  const s=this.raw();if(s.archived||s.finality)throw new Error('Processo encerrado.');if(s.pending)throw new Error('Conclua a movimentação pendente antes de lançar outro ato.');
  if(s.analysisPending)throw new Error('Conclua a classificação do pronunciamento pendente.');
  if(typeof d.body!=='string'||d.body.trim().length<20)throw new Error('Escreva um pronunciamento com pelo menos 20 caracteres.');
  if(d.body.length>60000)throw new Error('A minuta excede o limite de 60.000 caracteres.');
  if(!['Despacho','Decisão interlocutória','Sentença'].includes(d.type))throw new Error('Tipo de ato inválido.');
  const automatic=d.action==='auto'||Array.isArray(classification?.instructions);let plan;
  const proofBody=classification?.status==='complete'?orderContext(d.body,this.transcript()).proofBody:d.body;
  if(classification?.status==='complete')classification={...classification,...validateClassification(classification,proofBody)};
  if(automatic){try{plan=planSecretary(classification,s,d.type,proofBody);}catch(e){classification={...classification,status:'pending',error:e.message};plan=planSecretary(classification,s,d.type);}}
  let a=automatic?plan.first:this.options().find(a=>a.id===d.action);if(!a)throw new Error('Providência incompatível com a etapa atual.');a={...a,roles:[...a.roles]};
  if(!automatic&&!extraActions.some(x=>x.id===a.id))resolveAction(s.stage,a.id,d.type);
  if(!automatic&&a.requiresType&&a.requiresType!==d.type)throw new Error('Use '+a.requiresType+' para esta providência.');
  if(!automatic&&d.type==='Sentença'&&!['sentence','resolveEmbargos','homologate'].includes(a.id))throw new Error('Selecione uma providência compatível com Sentença.');
  if(a.id==='resolveEmbargos'&&d.type!==s.embargos?.type)throw new Error('Use o mesmo tipo do pronunciamento embargado: '+s.embargos?.type+'.');
  if(a.id==='answerEmbargos')a.roles=[other(s.embargos.role)];
  if(a.id==='appealAnswer')a.roles=[other(s.appeal.role)];
  if(a.id==='settlementAnswer')a.roles=[other(s.settlement.role)];
  const detectedGround=(classification?.movements||[]).map(m=>movementCatalog[m.code].ground).find(Boolean);
  const ground=a.id==='urgent'?'tutela':d.ground&&d.ground!=='none'?d.ground:d.type==='Decisão interlocutória'?detectedGround||'none':'none';
  if(!appealGrounds.some(g=>g.id===ground))throw new Error('Classificação de agravo inválida.');
  if(ground!=='none'&&d.type!=='Decisão interlocutória')throw new Error('A classificação de agravo exige decisão interlocutória.');
  if(ground==='urgency'&&String(d.groundReason||'').trim().length<25)throw new Error('Explique a urgência e a inutilidade de aguardar apelação para o Tema 988.');
  const judicialEvent=this.addEvent(d.type==='Despacho'?'Proferido despacho de mero expediente':d.type==='Sentença'?'Proferida sentença':'Decisão Interlocutória','Usuário-juiz','Ato escrito pelo usuário',[{title:d.type,body:d.body,author:court.judge,code:d.type==='Sentença'?'SENT1':d.type==='Despacho'?'DESP1':'DEC1'}],{kind:'judicial',ground,groundReason:String(d.groundReason||'').slice(0,2000),classification:classification||{status:'not_requested'},requestedAction:a.id,selectedAction:d.action||'auto',...(automatic&&classification?.status==='complete'?{secretaryPlanVersion:2,secretaryPlan:plan.actions}:{})});
  const publication=businessDate(this.raw().clock,2,s.holidays);
  const lastJudicial={id:judicialEvent,type:d.type,ground,reason:d.groundReason||'',body:d.body,stamp:this.raw().clock,publication};
  let stage=a.to||s.stage,extra={};
  if(a.id==='resolveEmbargos'){stage=s.embargos.returnStage;extra={embargos:null};lastJudicial.ground=s.embargos.ground||'none';}
  if(a.id==='resume')stage=s.beforeSettlement||'reply';
  this.save({...this.raw(),...extra,lastJudicial,deferredOrders:null,stage:a.roles.length?s.stage:stage,draft:{type:'Despacho',action:'record',body:''},revision:s.revision+1});
  if(classification?.status==='pending'){
   this.save({...this.raw(),embargos:s.embargos,stage:s.stage,analysisPending:{event:judicialEvent,type:d.type,action:a,automatic,previousStage:s.stage,error:classification.error},...(backgroundJob?{backgroundJob:{...backgroundJob,event:judicialEvent}}:{})});return this.view();
  }
  if(classification?.status==='complete')this.classifiedEvents(judicialEvent,classification,d.type);
  if(automatic){this.dispatchSecretary(plan.actions,{order:d.body,type:d.type,judicialEvent},classification.diligences||[]);return this.view();}
  if(classification?.diligences?.length)this.scheduleDiligences(classification.diligences,{id:randomUUID(),order:d.body,type:d.type,judicialEvent,requestedAction:a.id});
  else if(a.roles.length)this.schedule(a,{id:randomUUID(),actionId:a.id,order:d.body,type:d.type,judicialEvent,notices:[]});
  else if(['Sentença','Decisão interlocutória'].includes(d.type)){
   const calendarEvents=[...this.raw().calendarEvents];
   for(const role of ['Autora','Réu']){
    const notice=this.addEvent('Expedida/certificada a intimação eletrônica','Secretaria','Secretaria',[],{kind:'intimation',ref:judicialEvent,recipient:role,status:'ABERTO',days:15,anchor:publication,recursal:true});
    calendarEvents.push({at:businessDate(lastJudicial.stamp,1,s.holidays),description:'Disponibilizado no DJEN',ref:notice,recipient:role},{at:publication,description:'Publicado no DJEN',ref:notice,recipient:role});
   }this.save({...this.raw(),calendarEvents});
  }
  return this.view();
 });}
 classifiedEvents(eventId,classification,type){
  const event=this.db.prepare('SELECT * FROM events WHERE id=?').get(eventId);const meta=JSON.parse(event.meta);const main=primaryMovement(classification,type);
  this.db.prepare('UPDATE events SET description=?,meta=? WHERE id=?').run(main?movementCatalog[main.code].label:event.description,JSON.stringify({...meta,classification,recipient:main?.recipient||undefined,movementCode:main?.code,evidence:main?.evidence}),eventId);
  for(const m of classification.movements){if(m===main)continue;const exists=this.db.prepare("SELECT 1 FROM events WHERE json_extract(meta,'$.kind')='judicial-complement' AND json_extract(meta,'$.ref')=? AND json_extract(meta,'$.movementCode')=? AND json_extract(meta,'$.recipient') IS ?").get(eventId,m.code,m.recipient);if(exists)continue;this.addEvent(movementCatalog[m.code].label,'Usuário-juiz',`Classificação LM Studio · ${classification.model}`,[],{kind:'judicial-complement',ref:eventId,recipient:m.recipient,movementCode:m.code,evidence:m.evidence,at:classification.historical?this.raw().clock:event.stamp});}
 }
 classificationFailed(eventId,error){return this.transaction(()=>{
  const s=this.raw();if(s.analysisPending?.event!==eventId)return;
  const event=this.db.prepare('SELECT meta FROM events WHERE id=?').get(eventId),meta=JSON.parse(event.meta);
  this.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify({...meta,classification:{...meta.classification,status:'pending',error}}),eventId);
  this.save({...s,analysisPending:{...s.analysisPending,error}});
 });}
 applyClassification(eventId,classification){return this.transaction(()=>{
  const s=this.raw(),pending=s.analysisPending;
  const doc=this.db.prepare('SELECT * FROM documents WHERE event_id=? AND source=?').get(eventId,'Ato escrito pelo usuário');
  if(!doc)throw new Error('Pronunciamento não encontrado.');
  const event=this.db.prepare('SELECT meta FROM events WHERE id=?').get(eventId);const meta=JSON.parse(event.meta);
  const latest=this.db.prepare("SELECT MAX(event_id) AS id FROM documents WHERE source='Ato escrito pelo usuário'").get().id;
  const context=orderContext(doc.body,this.transcript(),eventId);
  const resumeLatest=eventId===latest&&!s.pending&&!s.analysisPending&&(!meta.secretaryPlanVersion||meta.secretaryPlanVersion===1&&context.sources.length>0)&&Array.isArray(classification.instructions);
  if(meta.classification?.status==='complete'&&!meta.classification.manual&&!resumeLatest&&pending?.event!==eventId)return this.view();
  classification={...classification,status:'complete',historical:pending?.event!==eventId,...validateClassification(classification,context.proofBody)};
  this.classifiedEvents(eventId,classification,doc.title);
  if((pending?.event===eventId&&pending.automatic||resumeLatest)&&Array.isArray(classification.instructions)){
   let plan;try{plan=planSecretary(classification,s,doc.title,context.proofBody);}catch(e){this.save({...this.raw(),analysisPending:{event:eventId,type:doc.title,automatic:true,action:{id:'record',roles:[],to:null},previousStage:s.stage,error:e.message}});return this.view();}
   const ground=doc.title==='Decisão interlocutória'&&(!meta.ground||meta.ground==='none')?classification.movements.map(m=>movementCatalog[m.code].ground).find(Boolean)||'none':meta.ground;
   const updated=JSON.parse(this.db.prepare('SELECT meta FROM events WHERE id=?').get(eventId).meta);
   this.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify({...updated,ground,requestedAction:plan.first.id,secretaryPlanVersion:3,secretaryPlan:plan.actions}),eventId);
   this.save({...this.raw(),analysisPending:null,lastJudicial:{...s.lastJudicial,ground}});this.dispatchSecretary(plan.actions,{order:doc.body,type:doc.title,judicialEvent:eventId},classification.diligences);return this.view();
  }
  if(pending?.event!==eventId)return this.view();
  const ground=classification.movements.map(m=>movementCatalog[m.code].ground).find(Boolean)||s.lastJudicial.ground;
  const resolvedStage=pending.action.id==='resolveEmbargos'?s.embargos.returnStage:pending.action.id==='resume'?s.beforeSettlement:pending.action.to||s.stage;
  this.save({...this.raw(),analysisPending:null,...(pending.action.id==='resolveEmbargos'?{embargos:null}:{}),lastJudicial:{...s.lastJudicial,ground},stage:pending.action.roles.length?s.stage:resolvedStage});
  const p={id:randomUUID(),order:doc.body,type:doc.title,judicialEvent:eventId,actionId:pending.action.id,notices:[]};
  if(classification.diligences.length)this.scheduleDiligences(classification.diligences,{...p,requestedAction:pending.action.id});
  else if(pending.action.roles.length)this.schedule(pending.action,p);
  else {
   if(['Decisão interlocutória','Sentença'].includes(doc.title)){
    const last=this.raw().lastJudicial,calendarEvents=[...this.raw().calendarEvents];
    for(const role of ['Autora','Réu']){const notice=this.addEvent('Expedida/certificada a intimação eletrônica','Secretaria','Secretaria',[],{kind:'intimation',ref:eventId,recipient:role,status:'ABERTO',days:15,anchor:last.publication,recursal:true});calendarEvents.push({at:businessDate(last.stamp,1,s.holidays),description:'Disponibilizado no DJEN',ref:notice,recipient:role},{at:last.publication,description:'Publicado no DJEN',ref:notice,recipient:role});}
    this.save({...this.raw(),calendarEvents});
   }
   this.addEvent('Conclusos para Decisão','Secretaria','Secretaria',[],{kind:'conclusion',ref:eventId});
  }
  return this.view();
 });}
 notifyAct(context,recipients=['Autora','Réu'],explicitDays=null){
  const s=this.raw(),publication=businessDate(s.clock,2,s.holidays),calendarEvents=[...s.calendarEvents];
  for(const role of new Set(recipients)){
   const recursal=['Decisão interlocutória','Sentença'].includes(context.type);
   const days=recursal?15:explicitDays;
   if(this.db.prepare("SELECT 1 FROM events WHERE json_extract(meta,'$.kind')='intimation' AND json_extract(meta,'$.ref')=? AND json_extract(meta,'$.recipient')=? AND json_extract(meta,'$.recursal')=?").get(context.judicialEvent,role,Number(recursal)))continue;
   const notice=this.addEvent('Expedida/certificada a intimação eletrônica','Secretaria','Secretaria',[],{kind:'intimation',ref:context.judicialEvent,recipient:role,status:days?'ABERTO':'AGUARDANDO PUBLICAÇÃO',days,anchor:publication,recursal});
   calendarEvents.push({at:businessDate(s.clock,1,s.holidays),description:'Disponibilizado no DJEN',ref:notice,recipient:role},{at:publication,description:'Publicado no DJEN',ref:notice,recipient:role,closeNotice:!days});
  }
  this.save({...this.raw(),calendarEvents});
 }
 checkNoticeWait(){
  const s=this.raw(),wait=s.noticeWait;
  if(!wait||s.pending||s.analysisPending)return;
  const notices=this.view().events.filter(e=>e.meta.kind==='intimation'&&e.meta.ref===wait.context.judicialEvent);
  if(!notices.length||notices.some(e=>e.meta.status!=='FECHADO'))return;
  this.save({...s,noticeWait:null});
  if(s.appeal||s.embargos||notices.some(e=>e.meta.closedLabel&&!['Decorrido prazo','PUBLICADO NO DJEN'].includes(e.meta.closedLabel))){
   this.save({...this.raw(),deferredOrders:{...wait,reason:'Houve manifestação. As providências dependentes aguardam o juízo.'}});
   return;
  }
  this.dispatchSecretary(wait.actions,{...wait.context,followUp:true});
 }
 dispatchSecretary(frames,context,diligences=[]){
  // Sentence notices start the appeal window. A model's "after_previous" or
  // even "now" must never turn service into immediate finality.
  const stateBefore=this.raw();
  if(context.type==='Sentença'&&!context.followUp){
   if(stateBefore.embargos&&!frames.some(a=>a.id==='resolveEmbargos'))throw new Error('Ainda há embargos pendentes de julgamento. Confira a determinação de julgamento dos embargos.');
   if(stateBefore.embargos&&stateBefore.embargos.type!=='Sentença')throw new Error('Use o mesmo tipo do pronunciamento embargado.');
   if(stateBefore.appeal)throw new Error('Há uma apelação em andamento. Confira a providência recursal.');
   this.save({...stateBefore,stage:'sentenced',embargos:null});
   this.notifyAct(context);
   const deferred=frames.filter(a=>a.id==='certifyDeadline'||a.id==='return'&&a.when==='after_previous');
   waitForAppeals(this,context,deferred);
   frames=frames.filter(a=>!['sentence','homologate','notify','certifyFinality','certifyDeadline','resolveEmbargos','return','conclude'].includes(a.id));
   if(!frames.length&&!diligences.length){checkFinality(this);return;}
  }else if(frames.some(a=>a.id==='certifyFinality')){
   waitForAppeals(this,context);
   frames=frames.filter(a=>a.id!=='certifyFinality');
   if(!frames.length&&!diligences.length){checkFinality(this);return;}
  }
  const boundary=frames.findIndex((a,i)=>(i>0||diligences.length>0)&&a.when==='after_previous');const wave=boundary<0?frames:frames.slice(0,boundary),followUps=boundary<0?[]:frames.slice(boundary);const rounds=[];let notified=false;
  if(diligences.length){this.scheduleDiligences(diligences,{...context,id:randomUUID(),requestedAction:wave.find(a=>a.id==='cite')?.id||'record'});rounds.push(this.raw().pending);}
  for(const action of wave){
   if(['triage','certify','certifyDeadline','certifyFinality'].includes(action.id)){this.scheduleCertificate(action,context);rounds.push(this.raw().pending);continue;}
   if(action.id==='notify'){this.notifyAct(context,action.recipients?.length?action.recipients:['Autora','Réu'],action.days);notified=true;continue;}
   if(action.roles.length){this.schedule(action,{...context,id:randomUUID(),actionId:action.id,notices:[]});rounds.push(this.raw().pending);continue;}
   const state=this.raw();const to=action.id==='resolveEmbargos'?state.embargos?.returnStage:action.id==='resume'?state.beforeSettlement:action.to;
   if(to)this.save({...state,stage:to,...(action.id==='resolveEmbargos'?{embargos:null}:{})});
   if(['conclude','return'].includes(action.id))this.addEvent(action.id==='conclude'?'Conclusos para Julgamento':'Conclusos para Decisão','Secretaria','Secretaria',[],{kind:'conclusion',ref:context.judicialEvent});
  }
  if(rounds.length===1)this.save({...this.raw(),pending:{...rounds[0],followUps}});
  else if(rounds.length>1){
   const order=['initial','defense','defaulted','reply','evidence','instruction','ready','sentenced','embargosAnswered','onAppeal'];const stages=rounds.map(r=>r.action.to).filter(x=>order.includes(x));const to=stages.sort((a,b)=>order.indexOf(b)-order.indexOf(a))[0]||this.raw().stage;
   this.save({...this.raw(),pending:{...context,id:randomUUID(),actionId:'secretaryBatch',action:{id:'secretaryBatch',label:'Cumprimento das determinações pela secretaria',roles:[],to},jobs:rounds.flatMap(r=>r.jobs.map(j=>({...j,action:r.action,variation:r.variation}))),notices:rounds.flatMap(r=>r.notices),milestones:rounds.flatMap(r=>r.milestones),groups:rounds.map(r=>r.action),variation:{},followUps}});
  }else if(followUps.length&&notified)this.save({...this.raw(),noticeWait:{context,actions:followUps}});
  else if(followUps.length)this.dispatchSecretary(followUps,{...context,followUp:true});
  else if(!notified&&!context.followUp&&context.type==='Decisão interlocutória')this.notifyAct(context);
 }
 scheduleCertificate(action,context){
  if(action.id==='certifyFinality'&&!certificateFacts(action,this.raw(),this.view().events).allowed)throw new Error('Ainda não se encerraram os prazos e recursos da sentença.');
  const notice=this.addEvent('Remetidos os autos à secretaria para '+action.doc.toLocaleLowerCase('pt-BR'),'Secretaria','Secretaria',[],{kind:'secretary-task',ref:context.judicialEvent,status:'PENDENTE',orderEvidence:action.evidence});
  this.save({...this.raw(),pending:{...context,id:randomUUID(),actionId:action.id,action:{...action,to:this.raw().stage},notices:[{id:notice,role:'Secretaria'}],jobs:[{id:randomUUID(),role:'Secretaria',doc:action.doc,at:this.raw().clock,notice,certificate:true,days:null,done:false}],milestones:[],variation:{}}});
 }
 completeAttachments(eventId){return this.transaction(()=>{
  const court=this.facts.courtHeader;
  const event=this.db.prepare('SELECT * FROM events WHERE id=?').get(eventId);if(!event||event.actor!=='Réu')throw new Error('Contestação não encontrada.');
  const main=this.db.prepare("SELECT * FROM documents WHERE event_id=? AND title='Contestação'").get(eventId);if(!main)throw new Error('O evento não contém uma contestação.');
  if(this.db.prepare("SELECT 1 FROM events WHERE json_extract(meta,'$.kind')='annex-completion' AND json_extract(meta,'$.ref')=?").get(eventId))return this.view();
  const plan=attachmentPlan({id:'cite'},'Réu',this.factsFor('Réu'),this.raw().clock);
  const codes=new Set(this.db.prepare('SELECT code FROM documents WHERE event_id=?').all(eventId).map(d=>d.code));const missing=plan.filter(d=>!codes.has(d.code));if(!missing.length)return this.view();
  const body=`${this.facts.defendant}, por ${court.defendantCounsel}, apresenta os documentos complementares à contestação do evento ${eventId}:\n\n${missing.map(d=>d.code+' — '+d.title).join('\n')}\n\nRequer a juntada e ciência à parte contrária. Os documentos não substituem prova técnica ou comprovantes inexistentes.\n${court.defendantCounsel}`;
  const newEvent=this.addEvent('Juntada de documentos à contestação','Réu','Complementação documental',[{code:'PET1',title:'Petição de juntada de documentos',author:court.defendantCounsel,body},...missing],{kind:'annex-completion',ref:eventId,recipient:'Réu'});
  if(!this.raw().pending)this.addEvent('Conclusos para Decisão','Secretaria','Secretaria',[],{kind:'conclusion',ref:newEvent});
  return this.view();
 });}
 scheduleDiligences(diligences,pending){
  const s=this.raw(),jobs=[],milestones=[];
  for(const [i,original]of diligences.entries()){
   const external=['expert','witness','letter'].includes(original.kind)&&original.target&&
    ![s.facts.claimant,s.facts.defendant].includes(original.target);
   const d=external?{...original,recipient:null}:original;
   const examining=d.kind==='expert'||d.kind==='witness';
   const letter=d.kind==='letter',role=letter?'Destinatário do ofício':'Oficial de Justiça';
   const notice=this.addEvent(examining?(d.kind==='expert'?'Expedição de requisição de exame pericial':'Requisição de oitiva de testemunha'):letter?'Expedição de ofício':'Expedição de mandado','Secretaria','Secretaria',[mandateDocument(d,this.facts,pending.order,pending.judicialEvent,i)],{kind:'mandate',ref:pending.judicialEvent,recipient:d.recipient,target:targetName(d,this.facts),status:'ABERTO',purpose:d.kind});
   milestones.push({at:businessDate(s.clock,2,s.holidays),description:examining?'Recebida a requisição de produção de prova':letter?'Ofício encaminhado ao destinatário':'Recebido o mandado para cumprimento pelo oficial de justiça',ref:notice,recipient:d.recipient,user:letter||examining?court.clerkUser:court.bailiffUser});
   const at=businessDate(s.clock,draw(this.facts.seed||this.facts.number,'diligence-date:'+s.revision+':'+i,[4,7,10]),s.holidays);
   const address=d.recipient==='Réu'?this.facts.defendantQualification:d.recipient==='Autora'?this.facts.claimantQualification:null;
   const hasAddress=!!address||/\b(rua|avenida|travessa|alameda|praça)\b/i.test(d.target+' '+pending.order);
   const outcome=!letter&&!hasAddress?'negative':draw(this.facts.seed||this.facts.number,'diligence-result:'+s.revision+':'+i,['positive','positive','positive','negative']);
   const job={id:randomUUID(),role,doc:letter?'Resposta ao ofício':'Certidão do oficial de justiça',at,notice,absent:false,days:null,done:false,diligence:d,outcome};
   const prepared=s.facts.caseVersion?prepareDiligence({...job,order:pending.order},this.facts,this.privateData()):job;
   jobs.push(prepared);
  }
  this.save({...this.raw(),pending:{...pending,actionId:'bailiff',action:{...bailiffAction,to:s.stage},notices:jobs.map(j=>({id:j.notice,role:j.role})),jobs,milestones,variation:{}}});
 }
 schedule(action,pending){
  const s=this.raw(),holidays=s.holidays||[],milestones=[],jobs=[];const notices=pending.notices||[];
  const seed=this.facts.seed||this.facts.number;
  for(const [i,role]of action.roles.entries()){
   let anchor=businessDate(s.clock,2,holidays),days=action.days||15;
   const mentioned=pending.order?.match(/\b(\d{1,2})\s*dias/i);
   if(mentioned&&!action.days&&!action.automatic)days=Math.min(90,Math.max(1,Number(mentioned[1])));
   if(!action.automatic&&(action.id==='amend'||action.id==='reconventionReply'||action.id==='appealAnswer'))days=15;
   if(action.id==='answerEmbargos'&&!action.automatic)days=5;
   if(pending.reaction){anchor=pending.ref?(s.lastJudicial?.publication||anchor):s.clock;}
   else if(action.id==='bailiffDefense'){anchor=pending.servedAt;}
   else if(action.id==='serve'){anchor=businessDate(s.clock,3,holidays);milestones.push({at:anchor,description:'Confirmada a citação eletrônica',recipient:role});}
   else if(action.id==='cite'){
    const citation=pending.servedAt||businessDate(s.clock,3,holidays);const hearing=businessDate(plusDays(citation,35),1,holidays);anchor=hearing;
    if(!pending.servedAt)milestones.push({at:citation,description:'Confirmada a citação eletrônica',recipient:role});
    milestones.push({at:hearing,description:'Audiência de Conciliação realizada - Conciliação Infrutífera',hearing:'conciliation',recipient:role});
   }else if(action.id==='instruction'){
    anchor=businessDate(plusDays(s.clock,20),1,holidays);
    if(i===0)milestones.push({at:anchor,description:'Audiência de Instrução e Julgamento realizada',hearing:'instruction'});
    if(i>0)anchor=businessDate(anchor,action.days||15,holidays);
    days=action.days||15;
   }else{
    milestones.push({at:businessDate(s.clock,1,holidays),description:'Disponibilizado no DJEN',recipient:role});
    milestones.push({at:anchor,description:'Publicado no DJEN',recipient:role});
   }
   let notice=notices.find(n=>n.role===role)?.id;
   if(pending.reaction&&pending.ref)notice=this.db.prepare("SELECT id FROM events WHERE json_extract(meta,'$.ref')=? AND json_extract(meta,'$.recipient')=? AND json_extract(meta,'$.kind')='intimation' AND json_extract(meta,'$.recursal')=1 AND json_extract(meta,'$.status')='ABERTO' ORDER BY id DESC LIMIT 1").get(pending.ref,role)?.id;
   const meta={kind:'intimation',ref:pending.judicialEvent||pending.ref||s.lastJudicial?.id,recipient:role,status:'ABERTO',days,anchor,orderEvidence:action.evidence};
   if(notice&&pending.reaction){ /* A five-day ED does not shorten the original 15-day notice. */ }
   else if(notice)this.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify(meta),notice);
   else notice=this.addEvent(action.id==='bailiffDefense'?'Aberto prazo para contestação após juntada do mandado':pending.reaction&&!pending.ref?'Aguardando manifestação espontânea da parte':['cite','serve'].includes(action.id)&&!pending.servedAt?'Expedida/certificada a citação eletrônica':'Expedida/certificada a intimação eletrônica','Secretaria','Secretaria',[],{...meta,...(pending.reaction&&!pending.ref?{kind:'registry'}:{})});
   if(!notices.some(n=>n.id===notice))notices.push({id:notice,role});
   const absent=action.allowDefault!==false&&['cite','serve','bailiffDefense','evidence','requests','amend'].includes(action.id)&&draw(seed,`absence:${s.revision}:${action.id}:${role}`,[false,false,false,false,false,false,true]);
   const offset=draw(seed,`when:${s.revision}:${role}`,[Math.max(1,Math.floor(days*.3)),Math.max(1,Math.floor(days*.6)),days]);
   let at=absent?businessDate(deadlineWindow(anchor,days,holidays).end+'T15:00:00Z',1,holidays):businessDate(anchor,offset,holidays);
   if(at<s.clock)at=s.clock;
   jobs.push({id:randomUUID(),role,doc:action.doc,at,notice,absent,days,anchor,done:false});
   for(const m of milestones)if(m.recipient===role&&!m.ref)m.ref=notice;
  }
  const variation={reconvention:['cite','serve'].includes(action.id)&&!!(this.privateData()?.reconvention??this.facts.dispute?.reconvention)&&draw(seed,'reconvention:'+s.revision,[true,false]),focus:draw(seed,'focus:'+s.revision,['Requer apreciação individual dos documentos e dos pontos controvertidos.','Impugna a extensão econômica do pedido e requer contraditório sobre sua quantificação.','Requer que o juízo delimite os fatos controvertidos antes do julgamento.']),agrees:draw(seed,'agrees:'+s.revision,[true,false])};
  this.save({...this.raw(),pending:{...pending,action:{...action,to:action.to||s.stage},notices,jobs,milestones,variation}});
 }
 nextAt(){
  const s=this.raw(),p=s.pending,protectedNotices=new Set(p?.notices.map(n=>n.id)||[]);
  const expiry=this.db.prepare("SELECT id,meta FROM events WHERE json_extract(meta,'$.kind')='intimation' AND json_extract(meta,'$.status')='ABERTO'").all()
   .filter(e=>!protectedNotices.has(e.id)).map(e=>JSON.parse(e.meta)).filter(m=>m.days)
   .map(m=>businessDate((m.window||deadlineWindow(m.anchor||s.clock,m.days,s.holidays)).end+'T15:00:00Z',1,s.holidays));
  const dates=[...expiry,...[...s.calendarEvents,...(p?.milestones||[]),...(p?.jobs||[])].filter(m=>!m.done).map(m=>m.at)].sort();
  return dates.length?(dates[0]<s.clock?s.clock:dates[0]):null;
 }
 advance({days,next,until}={}){return this.transaction(()=>{
  const s=this.raw();if(!next&&!until&&(!Number.isInteger(days)||days<1||days>365))throw new Error('Avance de 1 a 365 dias por vez.');
  if(s.archived)throw new Error('O processo está arquivado.');
  if(s.analysisPending)throw new Error('Classifique o pronunciamento salvo antes de avançar os próximos andamentos.');
  const target=until||(next?this.nextAt():plusDays(s.clock,days));if(!target)throw new Error('Não há movimentação agendada.');
  const due=(s.pending?.jobs||[]).filter(j=>!j.done).map(j=>j.at).sort()[0];
  let stop=due&&due<target?due:target;
  // Stop a long jump on the first business day after the last appeal deadline.
  if(s.finalityWait?.until&&!s.pending&&!s.appeal&&!s.embargos){
   const end=businessDate(s.finalityWait.until.slice(0,10)+'T15:00:00Z',1,s.holidays);
   if(end>s.clock&&end<stop)stop=end;
  }
  if(stop<s.clock)return this.view();
  const p=s.pending,court=this.facts.courtHeader;
  const calendarEvents=s.calendarEvents||[];
  for(const m of [...calendarEvents,...(p?.milestones||[])].filter(m=>!m.done&&m.at<=stop).sort((a,b)=>a.at.localeCompare(b.at))){
   let documents=[];
   if(m.hearing==='conciliation')documents=[{code:'ATAAUDIENCIA1',title:'Termo de audiência de conciliação',author:court.clerk,body:`Presentes ${this.facts.claimant}, por ${court.claimantCounsel}, e ${this.facts.defendant}, por ${court.defendantCounsel}. Conduzida a audiência por ${court.judge}. Nesta audiência não houve acordo. O prazo para contestação tem como marco esta audiência. Permanecem possíveis novas propostas de composição.`}];
   if(m.hearing==='instruction')documents=[{code:'ATAAUDIENCIA1',title:'Termo de audiência de instrução',author:court.clerk,body:`Aberta a audiência por ${court.judge}. ${this.privateData()?.witness?.testimony||this.facts.dispute?.witness||'Lúcia Prado relatou ter visto a aproximação e o impacto, sem aferir velocidade.'} O termo registra apenas o conteúdo da declaração e não equivale a laudo pericial. Encerrada a prova oral, foi dada oportunidade de manifestação às partes.`}];
   const registryId=this.addEvent(m.description,m.user===court.bailiffUser?'Oficial de Justiça':'Secretaria','Secretaria',documents,{kind:'registry',ref:m.ref,recipient:m.recipient,user:m.user,at:m.at});m.done=true;
   if(m.closeNotice&&m.ref){const note=this.db.prepare('SELECT meta FROM events WHERE id=?').get(m.ref);if(note){const old=JSON.parse(note.meta);this.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify({...old,status:'FECHADO',closedBy:registryId,closedLabel:'PUBLICADO NO DJEN'}),m.ref);}}
  }
  const protectedNotices=new Set(p?.notices.map(n=>n.id)||[]);
  for(const e of this.db.prepare("SELECT id,meta FROM events WHERE json_extract(meta,'$.kind')='intimation' AND json_extract(meta,'$.status')='ABERTO'").all()){
   const m=JSON.parse(e.meta);
   if(protectedNotices.has(e.id)||!m.days)continue;
   const closeAt=businessDate((m.window||deadlineWindow(m.anchor||s.clock,m.days,s.holidays)).end+'T15:00:00Z',1,s.holidays);
   if(closeAt<=stop){
    const closedBy=this.addEvent('Decorrido prazo sem manifestação','Secretaria','Secretaria',[],{kind:'registry',ref:e.id,recipient:m.recipient,at:closeAt});
    this.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify({...m,status:'FECHADO',closedBy,closedLabel:'Decorrido prazo'}),e.id);
   }
  }
  this.save({...this.raw(),clock:stop,pending:p,calendarEvents});this.checkNoticeWait();checkFinality(this);return this.view();
 });}
 dueJobs(){const s=this.raw();return (s.pending?.jobs||[]).filter(j=>!j.done&&j.at<=s.clock);}
 prepareReaction(){return this.transaction(()=>{
  const s=this.raw(),a=chooseReaction(s,this.facts);
  // A reaction is tied to the current judicial act and cannot be rerolled to obtain another result.
  this.save({...s,reactions:[...s.reactions,`${a.id}:${s.lastJudicial?.id||0}:${s.stage}`]});
  this.schedule({...a,to:s.stage,allowDefault:false},{id:randomUUID(),actionId:a.id,order:s.lastJudicial?`${s.lastJudicial.body}\nCabimento classificado: ${s.lastJudicial.ground}. ${s.lastJudicial.reason||''}`:'Manifestação espontânea da parte sobre o processo.',reaction:true,ref:a.ref,judicialEvent:a.ref,notices:[]});
  checkFinality(this);return this.view();
 });}
 completeDue(id,responses,source){return this.transaction(()=>{
  const court=this.facts.courtHeader,s=this.raw(),p=s.pending;if(p?.id!==id)throw new Error('Este andamento já foi processado ou está desatualizado.');
  const due=p.jobs.filter(j=>!j.done&&j.at<=s.clock);if(!due.length)throw new Error('Aguarde a data prevista ou avance o relógio do processo.');
  const required=due.filter(j=>!j.absent);if(responses.length!==required.length)throw new Error('Quantidade de manifestações incompatível com a pauta.');
  let n=0;
  for(const job of due){
   if(job.diligence&&job.outcome==='silent'){job.doc='Certidão de ausência de resposta';job.role='Secretaria';}
   const jobAction=job.action||p.action,jobVariation=job.variation||p.variation;
   const jobMeta={kind:job.certificate?'certificate':job.absent||job.diligence?'registry':'petition',ref:job.notice,recipient:job.diligence?job.diligence.recipient:job.role};let event;
   if(job.absent)event=this.addEvent('Decorrido prazo sem manifestação', 'Secretaria','Secretaria',[],jobMeta);
   else{
    const r=responses[n++];job.acceptsProposal=r.acceptsProposal;
    if(job.certificate&&(!r.certificate||r.certificate.action!==jobAction.id))throw new Error('A secretaria não retornou certidão conferida. Nada foi juntado.');
    if(jobAction.id==='certifyFinality'){
     const verified=certificateFacts(jobAction,s,this.view().events);
     if(!verified.allowed||!r.certificate?.finality?.allowed||r.certificate.finality.date!==verified.date||r.certificate.finality.sentence!==verified.sentence)throw new Error('O trânsito não pôde ser confirmado pelos prazos e recursos dos autos.');
    }
    const description=job.diligence&&job.outcome==='silent'?'Decorrido prazo sem resposta ao ofício':job.diligence&&job.role==='Perito judicial'?'Juntada de laudo pericial':job.diligence&&job.role==='Testemunha'?'Juntada de termo de depoimento':job.certificate?(r.certificate.finality&&!r.certificate.finality.allowed?'Juntada de certidão — trânsito em julgado não verificado':'Juntada de '+job.doc.toLocaleLowerCase('pt-BR')):job.diligence?(job.diligence.kind==='letter'?'Juntada de resposta ao ofício':job.outcome==='positive'?'Juntada de mandado cumprido':job.outcome==='partial'?'Juntada de mandado cumprido em parte':'Juntada de mandado não cumprido'):p.action.id==='agravo'?'Juntada de comunicação de interposição de agravo de instrumento':job.doc.toUpperCase();
    const author=job.certificate?court.clerk:job.diligence?(job.role==='Oficial de Justiça'?court.bailiff:targetName(job.diligence,this.facts)):job.role==='Autora'?court.claimantCounsel:court.defendantCounsel;
    event=this.addEvent(description,job.role,job.diligence?'Secretaria · cumprimento de expedientes':source,[{title:job.certificate||job.diligence?r.title:job.doc,code:job.diligence?r.code||'CERT1':job.certificate?'CERT1':undefined,body:r.body,author:job.diligence&&r.author||author},...(r.annexes||[])],{...jobMeta,...(job.certificate?{judicialRef:p.judicialEvent,review:r.certificate}:{}),...(job.diligence?{outcome:job.outcome,purpose:job.diligence.kind}:{})});
    if(job.certificate&&jobAction.id==='certifyFinality'){
     this.save({...this.raw(),finality:{event,date:r.certificate.finality.date,sentence:r.certificate.finality.sentence}});
     if(p.archive&&!p.followUps?.length){
      const archived=this.addEvent('Baixa definitiva e arquivamento dos autos','Secretaria','Secretaria',[],{kind:'registry',ref:event});
      this.save({...this.raw(),archived});
     }
    }
   }
   const notice=JSON.parse(this.db.prepare('SELECT meta FROM events WHERE id=?').get(job.notice).meta);
   this.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify({...notice,status:'FECHADO',closedBy:event,closedLabel:job.absent?'Decorrido prazo':job.doc.toUpperCase()}),job.notice);job.done=true;
   if(['cite','serve','bailiffDefense'].includes(jobAction.id)&&!job.absent&&jobVariation.reconvention)this.save({...this.raw(),reconvention:{event,role:'Réu'},reconventionAnswered:false});
   if(['cite','serve','bailiffDefense'].includes(jobAction.id)&&job.absent)this.save({...this.raw(),defaultedDefendant:true});
   if(p.action.id==='embargos'){
    this.save({...this.raw(),embargos:{event,role:job.role,ref:p.ref,type:s.lastJudicial.type,ground:s.lastJudicial.ground,returnStage:s.stage}});
    for(const prior of this.db.prepare("SELECT id,meta FROM events WHERE json_extract(meta,'$.ref')=? AND json_extract(meta,'$.kind')='intimation' AND json_extract(meta,'$.status')='ABERTO'").all(p.ref)){
     const priorMeta=JSON.parse(prior.meta);this.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify({...priorMeta,status:'INTERROMPIDO',interruptedBy:event}),prior.id);
    }
   }
   if(p.action.id==='appeal')this.save({...this.raw(),appeal:{event,role:job.role,ref:p.ref}});
   if(p.action.id==='agravo')this.save({...this.raw(),incidents:[...this.raw().incidents,{id:'AI-'+this.facts.number+'-'+event,event,ref:p.ref,role:job.role,status:'Interposto no Tribunal · sem suspensão automática',suspended:false}]});
  }
  const finished=p.jobs.every(j=>j.done);let stage=s.stage;
  if(finished){
   stage=p.action.to||stage;
   if(p.jobs.some(j=>['cite','serve','bailiffDefense'].includes((j.action||p.action).id)&&j.absent))stage='defaulted';
   if(p.action.id==='embargos')stage='embargos';
   if(p.action.id==='appeal')stage='appealFiled';
   if(p.action.id==='settlement'){stage='settlement';this.save({...this.raw(),beforeSettlement:s.stage,settlement:{role:p.jobs[0].role,accepted:false}});}
   if((p.groups||[p.action]).some(a=>a.id==='settlementAnswer'))this.save({...this.raw(),settlement:{...s.settlement,accepted:p.jobs.filter(j=>(j.action||p.action).id==='settlementAnswer').every(j=>j.acceptsProposal===true)}});
   if((p.groups||[p.action]).some(a=>a.id==='reconventionReply'))this.save({...this.raw(),reconventionAnswered:true});
   if((p.groups||[p.action]).some(a=>a.id==='appealAnswer'))this.addEvent('Remetidos os autos ao Tribunal para julgamento da apelação','Secretaria','Secretaria',[],{kind:'registry',ref:s.appeal.event});
   else if(this.raw().finality||s.finalityWait&&stage==='sentenced'){ /* No conclusion just because a time limit was checked. */ }
   else if((!p.followUps?.length||p.jobs.some(j=>j.absent||j.diligence&&j.outcome!=='positive'))&&!(p.action.id==='bailiff'&&p.jobs.every(j=>j.outcome==='positive')&&p.jobs.some(j=>j.diligence.kind==='citation'&&j.diligence.recipient==='Réu')&&stage==='initial'))this.addEvent(stage==='embargos'?'Conclusos para julgamento dos embargos de declaração':'Conclusos para '+(stage==='ready'?'Julgamento':'Decisão'),'Secretaria','Secretaria',[],{kind:'conclusion',ref:this.db.prepare('SELECT MAX(id) AS id FROM events').get().id});
  }
  this.save({...this.raw(),stage,pending:finished?null:p,revision:s.revision+1});
  if(finished&&p.followUps?.length){
   if(p.jobs.some(j=>j.absent||j.diligence&&j.outcome!=='positive'))this.save({...this.raw(),deferredOrders:{judicialEvent:p.judicialEvent,reason:'A providência anterior não foi integralmente cumprida; depende de apreciação do juiz.',actions:p.followUps}});
   else this.dispatchSecretary(p.followUps,{order:p.order,type:p.type,judicialEvent:p.judicialEvent,followUp:true});
  }
  else if(finished&&p.action.id==='bailiff'&&p.jobs.every(j=>j.outcome==='positive')&&p.jobs.some(j=>j.diligence.kind==='citation'&&j.diligence.recipient==='Réu')&&stage==='initial'){
   const action=p.requestedAction==='cite'?availableActions('initial').find(a=>a.id==='cite'):bailiffDefense;
   this.schedule(action,{id:randomUUID(),actionId:action.id,order:p.order,type:p.type,judicialEvent:p.judicialEvent,servedAt:this.raw().clock,notices:[]});
  }
  if(finished&&p.reaction&&this.raw().noticeWait){
   const current=this.raw();
   this.save({...current,noticeWait:null,deferredOrders:{...current.noticeWait,reason:'A parte se manifestou. As providências dependentes aguardam o juízo.'}});
  }
  checkFinality(this);return this.view();
 });}
 // Compatibility helper for local consumers. The HTTP API always requires explicit clock advancement.
 complete(id,action,responses,source){if(this.raw().pending?.id!==id)throw new Error('Este andamento já foi processado ou está desatualizado.');let n=0;while(this.raw().pending?.id===id){this.advance({next:true});const due=this.dueJobs();if(due.length)this.completeDue(id,due.filter(j=>!j.absent).map(j=>responses[action.roles.indexOf(j.role)]||responses[n++]),source);}return this.view();}
 holidays(values){const s=this.raw();if(s.pending||s.analysisPending||s.finalityWait||this.db.prepare("SELECT 1 FROM events WHERE json_extract(meta,'$.kind')='intimation' AND json_extract(meta,'$.status')='ABERTO'").get())throw new Error('Altere o calendário entre providências para preservar os prazos já abertos.');this.save({...s,holidays:validateHolidays(values)});return this.view();}
 close(){this.db.close();}
}
