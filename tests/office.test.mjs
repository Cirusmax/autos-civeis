import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {Office,publicRecord} from '../src/office.mjs';
import {Registry} from '../src/registry.mjs';
import {SecretaryQueue} from '../src/queue.mjs';
import {ModelPower} from '../src/model-power.mjs';
import {openDocket} from '../src/docket.mjs';
import {makeDeepCase} from '../src/deep-cases.mjs';

function harness(t){
 const dir=mkdtempSync(join(tmpdir(),'vara-clock-'));
 const h={};
 h.boot=()=>{
  h.registry?.close();
  h.registry=new Registry(dir);
  h.queue=new SecretaryQueue(h.registry,()=>({model:'',baseUrl:'http://127.0.0.1:1234/v1'}));
  h.office=new Office(h.registry,h.queue);
  h.store=h.registry.get();
 };
 h.boot();
 t.after(()=>{h.registry.close();rmSync(dir,{recursive:true,force:true});});
 return h;
}
async function drain(q){
 for(let n=0;n<250&&(q.running||q.waiting.length);n++)await wait(4);
 assert.equal(q.running,null);
}
function order(store){
 const text='Oficie-se ao comércio para apresentação das imagens das câmeras. Após a resposta, voltem conclusos.';
 store.publish({action:'auto',type:'Despacho',body:text},{status:'complete',model:'teste',movements:[],unhandled:[],
  instructions:[{action:'return',recipients:[],days:null,when:'after_previous',evidence:text}],
  diligences:[{kind:'letter',recipient:null,target:'Comércio do cruzamento',evidence:text}]});
}
test('o acervo inicial completa quatro ativos uma só vez, conserva arquivo, rascunho e fatos',t=>{
 const h=harness(t);
 h.store.draft({body:'Estudo do boletim',type:'Despacho'});
 const archived=h.registry.get(h.registry.create(makeDeepCase('consumer','2027-04-18')));
 archived.save({...archived.raw(),archived:true});
 const id=archived.facts.number,clock=archived.raw().clock;
 const ids=openDocket(h.registry);
 assert.equal(ids.length,3);
 const truths=ids.map(i=>h.registry.get(i).privateData());
 assert.deepEqual(ids.map(i=>h.registry.get(i).facts.type),['traffic','negative','contract']);
 h.boot();
 assert.deepEqual(openDocket(h.registry),[]);
 assert.deepEqual(ids.map(i=>h.registry.get(i).privateData()),truths);
 assert.equal(h.store.raw().draft.body,'Estudo do boletim');
 h.office.advance({days:5});
 for(const row of h.registry.list()){
  if(row.number===id)assert.equal(row.clock,clock);
  else assert.equal(row.clock.slice(0,10),'2026-12-20');
 }
 assert.equal(h.office.view().waiting,4);
 assert.throws(()=>h.office.advance({date:'2026-12-19'}));
 assert.throws(()=>h.office.advance({date:'2027-02-31'}));
});
test('a próxima pendência aguarda o ofício, mantém segredo e junta a resposta uma única vez',async t=>{
 const h=harness(t);
 const id=h.registry.create(makeDeepCase('traffic',h.office.state.clock));
 const s=h.registry.get(id);
 order(s);
 const data=publicRecord(s);
 assert.equal(data.pending.jobs[0].outcome,undefined);
 assert.equal(data.pending.variation,undefined);
 assert.equal(data.facts.dispute,undefined);
 assert.ok(!JSON.stringify(data).includes(s.privateData().seed));
 assert.equal(data.events.filter(e=>e.meta.kind==='mandate').length,1);
 h.office.advance({next:true});
 await drain(h.queue);
 assert.deepEqual(h.queue.list(),[]);
 assert.equal(h.office.view().advancing,false);
 assert.equal(s.raw().pending,null);
 assert.equal(s.view().events[0].meta.kind,'conclusion');
 assert.equal(s.view().events.filter(e=>e.meta.purpose==='letter'&&e.meta.kind==='registry').length,1);
 const before=s.view().events;
 h.boot();
 h.office.advance({next:true});
 assert.deepEqual(h.registry.get(id).view().events,before);
 assert.equal(h.store.raw().clock.slice(0,10),h.office.state.clock.slice(0,10));
});
test('falha de IA bloqueia apenas o processo pendente, sem pular prazo ou esquecer o destino após reinício',async t=>{
 const h=harness(t);
 const id=h.registry.create(makeDeepCase('contract',h.office.state.clock));
 const other=h.registry.get(id);
 const s=h.store;
 s.publish({type:'Despacho',action:'amend',body:'Intime-se a autora para emendar a inicial em quinze dias.'});
 const p=s.raw();p.pending.jobs[0].absent=false;s.save(p);
 h.office.advance({date:'2027-04-01'});
 await drain(h.queue);
 assert.equal(h.queue.list()[0].status,'failed');
 assert.ok(s.raw().clock<other.raw().clock);
 assert.equal(other.raw().clock.slice(0,10),'2027-04-01');
 h.boot();
 assert.equal(h.queue.list()[0].status,'failed');
 const old=h.queue.items.get('original');
 h.queue.enqueue('original',{...old,mode:'script'});
 await drain(h.queue);
 assert.equal(h.store.raw().clock.slice(0,10),'2027-04-01');
 assert.equal(h.store.raw().pending,null);
 assert.deepEqual(h.queue.list(),[]);
});
test('fila prioriza atos, preserva distribuição em caso de falha',async t=>{
 const h=harness(t);
 const q=h.queue;
 const a=h.registry.create(makeDeepCase('traffic',h.office.state.clock));
 const b=h.registry.create(makeDeepCase('contract',h.office.state.clock));
 const fixture=makeDeepCase('negative',h.office.state.clock);
 const {taskId}=q.distribute(fixture,'lmstudio',true);
 const second=q.distribute(makeDeepCase('negative',h.office.state.clock),'lmstudio',true);
 q.enqueue(a,{kind:'continue',pendingId:'gone',ids:[]});
 q.enqueue(b,{kind:'classify',event:999});
 assert.deepEqual(q.waiting,[b,a,second.taskId]);
 assert.ok(!JSON.stringify(q.list()).includes(fixture.privateData.seed));
 await drain(q);
 assert.equal(q.items.get(taskId).status,'failed');
 h.boot();
 const job=h.queue.items.get(taskId);
 const caseId=job.caseId;
 assert.deepEqual(job.fixture.privateData,fixture.privateData);
 h.queue.enqueue(taskId,{...job,mode:'script'});
 await drain(h.queue);
 assert.deepEqual(h.registry.get(caseId).privateData(),fixture.privateData);
 assert.ok(!h.queue.items.has(taskId));
});
test('liga somente o Gemma local sob demanda com limite de dez minutos e protege o modelo em uso',async()=>{
 const c={baseUrl:'http://127.0.0.1:1234/v1',model:'google/gemma-4-26b-a4b-qat'};
 const calls=[];let occupied=false,loaded=false;
 const p=new ModelPower(()=>c,async args=>{
  calls.push(args);
  if(args[0]==='ps')return JSON.stringify(loaded?[{modelKey:c.model,identifier:c.model,status:occupied?'running':'idle',contextLength:8192}]:[]);
  if(args[0]==='server')return '{"running":true,"port":1234}';
  if(args[0]==='load')loaded=true;
  if(args[0]==='unload')loaded=false;
 });
 await p.prepare(c);await p.prepare(c);
 const loads=calls.filter(a=>a[0]==='load');
 assert.equal(loads.length,1);
 assert.ok(loads[0].join(' ').includes('--parallel 1 --ttl 600'));
 occupied=true;await assert.rejects(p.switch('unload'),/ocupado/);
 occupied=false;await p.switch('unload');assert.equal(loaded,false);
 c.managed=false;await p.prepare(c);assert.equal(loaded,false);
 c.model='outro';await assert.rejects(p.switch('load'),/Gemma/);
});
