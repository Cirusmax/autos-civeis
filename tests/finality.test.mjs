import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.mjs';
import {generateCertificate} from '../src/ai.mjs';
import {possibleReactions} from '../src/procedure.mjs';
import {workingDate,deadlineWindow} from '../src/calendar.mjs';
import {archiveOrdered,restoreAppealWindow} from '../src/finality.mjs';

const order='Vistos. Julgo extinto o processo sem resolução do mérito. Após o trânsito em julgado, proceda-se à baixa e ao arquivamento dos autos. Publique-se. Registre-se. Intime-se.';
const step=(action,when='now',days=null)=>({action,when,recipients:[],days});
function sign(s,type,body,steps){
 s.publish({type,body,action:'auto'},{status:'pending'});
 const event=s.raw().analysisPending.event;
 s.applyClassification(event,{movements:[],diligences:[],instructions:steps.map(a=>({...a,evidence:body})),unhandled:[]});
 return event;
}
function fresh(t){
 const s=new Store(':memory:');
 t.after(()=>s.close());
 s.save({...s.raw(),clock:'2027-03-24T15:00:00.000Z',stage:'reply'});
 return s;
}
function reaction(s,id){
 const state=s.raw();
 s.save({...state,reactions:[...state.reactions,...possibleReactions(state,s.facts).filter(a=>a.id!==id).map(a=>a.id+':'+state.lastJudicial.id+':'+state.stage)]});
 s.prepareReaction();
 const p=s.raw().pending;
 assert.equal(p.actionId,id);
 for(let i=0;i<8&&!s.dueJobs().length;i++)s.advance({next:true});
 s.completeDue(p.id,[{body:'Petição com fundamentos da parte e pedido de apreciação judicial.'}],'Teste');
}
async function completeCertificate(s){
 const state=s.raw(),p=state.pending;
 const cert=await generateCertificate({}, {...p.action,judicialEvent:p.judicialEvent},s.transcript(),s.facts,state,s.view().events);
 s.completeDue(p.id,[cert],'Teste');
 return cert;
}
test('calendário exclui Carnaval, Semana Santa e Dia da Justiça de MG',()=>{
 for(const date of ['2027-02-08','2027-02-09','2027-02-10','2027-03-24','2027-03-25','2027-03-26','2027-12-08','2026-04-01','2026-04-03'])assert.equal(workingDate(date),false,date);
 assert.equal(workingDate('2027-03-29'),true);
 assert.deepEqual(deadlineWindow('2027-03-30',15),{start:'2027-03-31',end:'2027-04-20'});
});
test('extinção: assinatura, DJEN, dias úteis, decurso de ambas as partes, certidão e baixa',async t=>{
 const s=fresh(t);
 const id=sign(s,'Sentença',order,[step('sentence'),step('notify'),step('certifyFinality','after_previous'),step('triage','after_previous')]);
 const view=s.view();
 assert.equal(view.events[0].meta.kind,'intimation');
 assert.equal(view.stage,'sentenced');
 assert.equal(view.pending,null);
 assert.equal(view.canMinute,false);
 assert.equal(view.reactionAvailable,true);
 assert.equal(view.finalityWait.sentence,id);
 assert.equal(view.finalityWait.until,'2027-04-20T23:59:59-03:00');
 assert.equal(view.events.filter(e=>e.meta.kind==='intimation').length,2);
 assert.equal(view.events.filter(e=>e.meta.kind==='secretary-task').length,0);
 assert.throws(()=>s.holidays([]),/preservar/);
 assert.throws(()=>s.scheduleCertificate({id:'certifyFinality'},{}),/prazos/);
 assert.equal(s.advance({next:true}).events[0].description,'Disponibilizado no DJEN');
 assert.equal(s.advance({next:true}).events[0].description,'Publicado no DJEN');
 s.advance({days:21});
 assert.equal(s.raw().clock.slice(0,10),'2027-04-20');
 assert.equal(s.raw().pending,null);
 assert.deepEqual(possibleReactions(s.raw(),s.facts).map(a=>a.id),['appeal']);
 s.advance({days:180});
 assert.equal(s.raw().clock.slice(0,10),'2027-04-22');
 assert.equal(s.view().events.filter(e=>e.description==='Decorrido prazo sem manifestação').length,2);
 assert.equal(s.raw().pending.actionId,'certifyFinality');
 const cert=await completeCertificate(s);
 assert.equal(cert.certificate.finality.allowed,true);
 assert.ok(s.raw().archived);
 assert.equal(s.view().events[0].meta.ref,s.raw().finality.event);
 assert.equal(s.view().events.filter(e=>e.meta.review?.action==='triage').length,0);
 assert.equal(s.view().events.filter(e=>e.meta.review?.action==='certifyFinality').length,1);
 assert.equal(s.view().nextAt,null);
 assert.equal(s.view().reactionAvailable,false);
});
test('intimação duplicada, trânsito imediato e omissão de sentence não alteram o rito',async t=>{
 const s=fresh(t);
 sign(s,'Sentença','Vistos. Julgo improcedente o pedido. Intimem-se.',[step('certifyFinality'),step('notify'),step('notify')]);
 assert.equal(s.raw().stage,'sentenced');
 assert.equal(s.view().events.filter(e=>e.meta.kind==='intimation').length,2);
 assert.equal(s.dueJobs().length,0);
 s.advance({days:50});
 await completeCertificate(s);
 assert.ok(s.raw().finality);
 assert.ok(!s.raw().archived);
});
test('embargos interrompem a janela. O julgamento reabre prazo cheio e a apelação impede o trânsito',t=>{
 const s=fresh(t);
 const id=sign(s,'Sentença',order,[step('sentence')]);
 reaction(s,'embargos');
 assert.ok(s.raw().embargos);
 const prior=s.view().events.filter(e=>e.meta.kind==='intimation'&&e.meta.ref===id);
 assert.ok(prior.some(e=>e.meta.status==='INTERROMPIDO'));
 assert.ok(prior.every(e=>e.meta.days===15&&e.meta.recursal));
 s.advance({days:50});
 assert.equal(s.raw().pending,null);
 assert.ok(s.view().canMinute);
 const next=sign(s,'Sentença','Vistos. Conheço dos embargos e os rejeito. Intimem-se.',[step('resolveEmbargos'),step('notify')]);
 assert.equal(s.raw().finalityWait.sentence,next);
 assert.equal(s.raw().finalityWait.archive,true);
 assert.equal(s.view().events.filter(e=>e.meta.ref===next&&e.meta.days===15).length,2);
 reaction(s,'appeal');
 assert.equal(s.raw().stage,'appealFiled');
 assert.equal(s.view().canMinute,true);
 s.advance({days:90});
 assert.ok(!s.raw().finality);
 assert.equal(s.raw().pending,null);
 assert.match(s.raw().finalityWait.reason,/Apelação/);
});
test('recurso vinculado e falta de encerramento real impedem certificação positiva',t=>{
 const s=fresh(t);
 sign(s,'Sentença',order,[step('sentence')]);
 s.save({...s.raw(),incidents:[{status:'Pendência no Tribunal'}]});
 s.advance({days:180});
 assert.match(s.raw().finalityWait.reason,/recurso vinculado/);
 assert.ok(!s.raw().pending);
 assert.ok(!s.raw().finality);
});
test('uma determinação de intimação simples e posterior certidão espera o prazo, mesmo sem peça a produzir',async t=>{
 const s=fresh(t);
 sign(s,'Despacho','Intime-se a autora por cinco dias. Após o prazo, certifique-se o decurso.',[step('notify','now',5),step('certifyDeadline','after_previous')]);
 assert.equal(s.view().canMinute,false);
 assert.ok(s.raw().noticeWait);
 assert.ok(!s.raw().pending);
 s.advance({next:true});s.advance({next:true});
 assert.ok(!s.dueJobs().length);
 s.advance({next:true});
 assert.equal(s.raw().pending.actionId,'certifyDeadline');
 await completeCertificate(s);
 assert.equal(s.view().canMinute,true);
});
test('recuperação da janela antiga preserva horários, atos e documentos e assinala só a remessa equivocada',t=>{
 const s=fresh(t);
 const id=sign(s,'Sentença',order,[step('sentence')]);
 const old=s.view().events.find(e=>e.id===id);
 s.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify({...old.meta,secretaryPlanVersion:2}),id);
 const task=s.addEvent('Remetidos à secretaria','Secretaria','Teste',[],{kind:'secretary-task',ref:id});
 const cert=s.addEvent('Juntada de certidão','Secretaria','Teste',[{title:'Certidão de triagem',body:'Certidão preservada.'}],{kind:'certificate',review:{action:'triage'},judicialRef:id,ref:task});
 s.addEvent('Conclusos para Decisão','Secretaria','Teste',[],{kind:'conclusion',ref:cert});
 s.save({...s.raw(),finalityWait:null});
 const clock=s.raw().clock,docs=s.transcript();
 restoreAppealWindow(s);
 restoreAppealWindow(s);
 assert.equal(s.view().events.filter(e=>e.meta.superseded).length,3);
 assert.equal(s.raw().clock,clock);
 assert.deepEqual(s.transcript(),docs);
 assert.equal(s.raw().finalityWait.sentence,id);
});
test('certidão de decurso expressa é juntada antes do trânsito, uma vez e sem antecipar a baixa',async t=>{
 const s=fresh(t);
 sign(s,'Sentença',order,[step('sentence'),step('certifyDeadline','after_previous'),step('certifyFinality','after_previous')]);
 assert.equal(s.raw().pending,null);
 s.advance({days:90});
 assert.equal(s.raw().pending.actionId,'certifyDeadline');
 await completeCertificate(s);
 assert.equal(s.raw().pending.actionId,'certifyFinality');
 assert.ok(!s.raw().archived);
 await completeCertificate(s);
 assert.ok(s.raw().archived);
 assert.deepEqual(s.view().events.filter(e=>e.meta.review).map(e=>e.meta.review.action),['certifyFinality','certifyDeadline']);
});
test('menção, citação e negativa não determinam arquivamento',()=>{
 for(const text of ['A autora requer o arquivamento.','Não arquivem-se os autos.','A parte pediu para arquivar.','Consta do ato anterior “Arquivem-se os autos”.'])assert.equal(archiveOrdered(text),false,text);
 assert.equal(archiveOrdered(order),true);
});
