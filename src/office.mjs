import {randomUUID} from 'node:crypto';
import {day,plusDays,validateHolidays} from './calendar.mjs';
import {dueTask} from './queue.mjs';

const latest=dates=>dates.filter(Boolean).sort().at(-1);
const earliest=dates=>dates.filter(Boolean).sort()[0];
const maxSteps=500;

// The office clock is a high-water mark. A record waiting for an actual filing
// stays at its own milestone, and catches up only after the filing commits.
export class Office{
 constructor(registry,queue){
  this.registry=registry;this.queue=queue;this.version=randomUUID();
  const active=this.active();
  const saved=registry.read('calendar');
  const current=latest(active.map(([,s])=>s.raw().clock))||latest(registry.list().map(r=>r.clock));
  this.state=saved||{clock:current,run:null,message:''};
  this.state.clock=latest([current,this.state.clock]);
  queue.onSettled=id=>{
   if(id.startsWith('new-')&&!this.state.run){
    const store=registry.stores.get(id.slice(4));
    if(store&&store.raw().clock<this.state.clock)this.align(id.slice(4),store,this.state.clock);
   }
   this.reconcile();
  };
  if(!saved&&active.some(([,s])=>day(s.raw().clock)<day(current)))
   this.state.run={mode:'date',target:current};
  this.save();
  if(this.state.run)this.reconcile();
 }
 active(){return [...this.registry.stores].filter(([,s])=>!s.raw().archived);}
 save(){this.registry.put('calendar',this.state);this.version=randomUUID();}
 touch(){
  this.state.clock=latest([this.state.clock,...this.active().map(([,s])=>s.raw().clock)]);
  this.save();
 }
 view(rows=this.registry.list()){
  const open=rows.filter(r=>!r.archived);
  const blocked=open.filter(r=>this.queue.items.has(r.id));
  const nextAt=earliest(open.filter(r=>!this.queue.items.has(r.id)).map(r=>r.nextAt))||null;
  return {clock:this.state.clock,nextAt,waiting:open.filter(r=>r.canMinute&&!this.queue.has(r.id)).length,
   advancing:!!this.state.run&&this.state.run.mode==='next',blocked:blocked.length,
   message:this.state.message||'O avanço da data vale para todos os processos ativos da Vara.'};
 }
 advance(input){
  if(this.state.run?.mode==='next')throw new Error('Aguarde a próxima conclusão da secretaria.');
  this.touch();
  const {days,date,next}=input;
  const clock=this.state.clock;
  if([days,date,next].filter(v=>v!==undefined).length!==1)throw new Error('Selecione uma forma de avanço.');
  let target;
  if(days!==undefined&&[1,5].includes(days))target=plusDays(clock,days);
  else if(typeof date==='string'){
   validateHolidays([date]);
   target=date+'T15:00:00.000Z';
   if(day(clock)>=date)throw new Error('Escolha uma data posterior à data da Vara.');
  }else if(next!==true)throw new Error('Escolha um, cinco dias ou uma data posterior.');
  if(!this.active().length)throw new Error('Não há processos ativos na Vara.');
  this.state.run={mode:next?'next':'date',target:target||clock,seen:{},steps:0};
  for(const [id,store] of this.active())this.state.run.seen[id]=store.raw().revision;
  this.state.message='';
  this.save();
  this.reconcile();
 }
 // Perform each intervening event in chronological order, including publication,
 // defense, appeal, expiration and certification. Never move the clock backwards.
 align(id,store,to){
  for(let i=0;i<maxSteps;i++){
   const s=store.raw();
   if(s.archived)return true;
   if(this.queue.items.has(id)||s.analysisPending)return false;
   const task=dueTask(store);
   if(task){this.queue.enqueue(id,task);return false;}
   const next=store.nextAt();
   const stop=next&&next<=to?next:to;
   if(stop<s.clock||(stop===s.clock&&next!==s.clock))return true;
   store.advance({until:stop});
   if((!next||next>to)&&!store.dueJobs().length)return true;
  }
  throw new Error('Muitas ocorrências na mesma data. Confira os próximos prazos.');
 }
 reconcile(){
  const run=this.state.run;
  if(!run){this.touch();return;}
  try{
   for(let step=0;step<maxSteps;step++){
    const active=this.active();
    const before=active.map(([id,store])=>({id,store,last:store.raw().lastJudicial,from:store.raw().clock}));
    const waiting=[];
    this.state.clock=latest([this.state.clock,run.target]);
    this.save();
    for(const [id,store] of active)if(!this.align(id,store,run.target))waiting.push(id);
    const anyRunning=waiting.some(id=>this.queue.has(id));
    const ready=active.some(([id,s])=>s.canMinute()&&s.raw().revision>run.seen?.[id]);
    const publication=before.some(({last,from,store})=>last&&last.type!=='Despacho'&&last.publication>from&&last.publication<=store.raw().clock);
    if(run.mode==='date'||ready||publication){
     if(run.mode==='next')run.mode='date';
     this.state.message=publication?'Publicação registrada. Confira a oportunidade de manifestação das partes.':
      ready?'Há nova conclusão no gabinete.':waiting.length?'Os autos pendentes acompanham a data da Vara após o cumprimento pela secretaria.':'Data da Vara atualizada.';
     if(!waiting.length)this.state.run=null;
     break;
    }
    if(anyRunning){this.state.message='Aguardando a secretaria para localizar a próxima pendência.';break;}
    if(active.some(([,s])=>s.raw().archived)){
     run.mode='date';if(!waiting.length)this.state.run=null;
     this.state.message='Encerramento registrado. Confira os demais prazos da Vara.';break;
    }
    const next=earliest(active.filter(([id])=>!waiting.includes(id)).map(([,s])=>s.nextAt()));
    if(!next||++run.steps>maxSteps){
     this.state.message=waiting.length?'Há providências pendentes. Confira a fila da secretaria.':'Não há outras movimentações agendadas. Confira os processos conclusos.';
     if(waiting.length)run.mode='date';else this.state.run=null;
     break;
    }
    run.target=latest([next,this.state.clock]);
   }
  }catch(error){
   this.state.run=null;this.state.message='Avanço interrompido. '+error.message;
   throw error;
  }finally{this.touch();}
 }
}

// No seed, planned outcome, undisclosed role, prompt, or internal analysis cache
// may go to the reader, JSON download or browser state, even after archiving.
export function publicRecord(store){
 const view=store.view();
 const {seed,narrative,dispute,...facts}=view.facts;
 view.facts=facts;
 if(view.pending){
  const {variation,...pending}=view.pending;
  pending.jobs=pending.jobs.map(({id,role,at,notice,days,doc,done,certificate,action,anchor})=>
   ({id,role,at,notice,days,doc,done,certificate,action,anchor}));
  view.pending=pending;
 }
 return view;
}
