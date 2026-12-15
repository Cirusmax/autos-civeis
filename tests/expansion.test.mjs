import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.mjs';
import {Registry} from '../src/registry.mjs';
import {makeCase} from '../src/cases.mjs';
import {possibleReactions,localResponse} from '../src/procedure.mjs';
import {deadlineWindow,workingDate,businessDate} from '../src/calendar.mjs';
import {documentPage} from '../src/document-page.mjs';
import {documentPdf} from '../src/pdf.mjs';
import {PDFDocument} from 'pdf-lib';
const order='Vistos. Intimem-se as partes para manifestação sobre os documentos e pontos controvertidos, no prazo legal.';
function drain(s){let limit=0;while(s.raw().pending){assert.ok(limit++<25,'agenda deve terminar');s.advance({next:true});const p=s.raw().pending,due=s.dueJobs();if(due.length)s.completeDue(p.id,due.filter(j=>!j.absent).map(j=>localResponse({...p.action,doc:j.doc},j.role,p.order,s.facts,p.variation)),'Teste');}}
function publish(s,action,type='Despacho'){s.publish({action,type,body:order});drain(s);}
function onlyReaction(s,id){const v=s.raw();s.save({...v,reactions:[...v.reactions,...possibleReactions(v,s.facts).filter(a=>a.id!==id).map(a=>`${a.id}:${v.lastJudicial?.id||0}:${v.stage}`)]});s.prepareReaction();assert.equal(s.raw().pending.actionId,id);}
test('relógio não junta peças antes da data; citação e audiência antecedem contestação',()=>{
 const s=new Store(':memory:');s.publish({type:'Despacho',action:'cite',body:order});const p=s.raw().pending;
 assert.throws(()=>s.completeDue(p.id,[],'Teste'),/Aguarde/);assert.equal(s.raw().pending.id,p.id);
 drain(s);const rows=s.view().events.slice().reverse();const citation=rows.find(e=>e.description==='Confirmada a citação eletrônica');const hearing=rows.find(e=>e.description.startsWith('Audiência de Conciliação realizada'));const answer=rows.find(e=>e.description==='CONTESTAÇÃO'||e.description==='Decorrido prazo sem manifestação');
 assert.ok(citation.stamp<hearing.stamp);assert.ok(hearing.stamp<answer.stamp);assert.equal(s.raw().stage,'defense');s.close();
});
test('feriados cadastrados alteram vencimento e calendário fica protegido com prazo aberto',()=>{
 assert.equal(workingDate('2027-11-20T15:00:00Z'),false);assert.equal(workingDate('2027-04-21T15:00:00Z'),false);
 assert.deepEqual(deadlineWindow('2027-01-22T12:00:00Z',2,['2027-01-25']),{start:'2027-01-26',end:'2027-01-27'});
 const s=new Store(':memory:');s.holidays(['2027-01-25']);assert.throws(()=>s.holidays(['2027-02-31']),/válidas/);s.publish({type:'Despacho',action:'amend',body:order});assert.throws(()=>s.holidays([]),/preservar/);s.close();
});
test('novos processos preservam identidades, cabeçalho, PDFs e isolamento após reabertura',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'autos-cases-'));let registry;
 try{registry=new Registry(dir);const fixture=makeCase('consumer','isolation','SIM-2026-000002');const id=registry.create(fixture);const a=registry.get(id),b=registry.get();a.draft({type:'Despacho',action:'amend',body:order});assert.equal(b.raw().draft.body,'');const d=a.document(a.view().events.at(-1).documents[0].id);const html=documentPage(d,a.facts);assert.ok(html.includes(fixture.facts.defendant.toUpperCase()));assert.ok(!html.includes('MARCOS AVELAR'));const pdf=await PDFDocument.load(await documentPdf(d,a.facts));assert.ok(pdf.getTitle().includes(fixture.facts.number));registry.close();registry=new Registry(dir);assert.equal(registry.get(id).raw().draft.body,order);assert.equal(registry.list().length,2);
 }finally{registry?.close();rmSync(dir,{recursive:true,force:true});}
});
test('sorteio é estável e cabimento bloqueia agravo de despacho ou decisão não classificada',()=>{
 assert.deepEqual(makeCase('random','same','N'),makeCase('random','same','N'));
 const s=new Store(':memory:');s.publish({type:'Despacho',action:'record',body:order});assert.ok(!possibleReactions(s.raw(),s.facts).some(a=>a.id==='agravo'));
 assert.throws(()=>s.publish({type:'Decisão interlocutória',action:'record',body:order,ground:'urgency'}),/Explique/);
 s.publish({type:'Decisão interlocutória',action:'record',body:order,ground:'tutela'});assert.ok(possibleReactions(s.raw(),s.facts).some(a=>a.id==='agravo'));s.close();
});
test('agravo comunica recurso vinculado sem suspender nem alterar a fase de origem',()=>{
 const s=new Store(':memory:',makeCase('consumer','agravo','SIM-AI'));s.publish({type:'Decisão interlocutória',action:'record',body:order,ground:'tutela'});onlyReaction(s,'agravo');drain(s);assert.equal(s.raw().stage,'initial');assert.equal(s.raw().incidents.length,1);assert.equal(s.raw().incidents[0].suspended,false);assert.equal(s.view().events.filter(e=>e.actor==='Usuário-juiz').length,1);s.close();
});
test('embargos dependem de julgamento humano e reiniciam prazo; apelação tem contrarrazões e remessa',()=>{
 const s=new Store(':memory:');for(const id of ['cite','reply','evidence','conclude'])publish(s,id);publish(s,'sentence','Sentença');onlyReaction(s,'embargos');drain(s);assert.equal(s.raw().stage,'embargos');assert.equal(s.raw().embargos.type,'Sentença');assert.ok(s.view().events.some(e=>e.meta.status==='INTERROMPIDO'));
 assert.throws(()=>s.publish({type:'Despacho',action:'resolveEmbargos',body:order}),/mesmo tipo/);publish(s,'answerEmbargos');assert.equal(s.raw().stage,'embargosAnswered');publish(s,'resolveEmbargos','Sentença');assert.equal(s.raw().stage,'sentenced');assert.ok(possibleReactions(s.raw(),s.facts).some(a=>a.id==='appeal'));
 onlyReaction(s,'appeal');drain(s);assert.equal(s.raw().stage,'appealFiled');publish(s,'appealAnswer');assert.equal(s.raw().stage,'onAppeal');assert.ok(s.view().events.some(e=>e.description.startsWith('Remetidos os autos')));s.close();
});
test('prazos expirados não são reabertos por sorteio e manifestações simultâneas são concluídas uma vez',()=>{
 const s=new Store(':memory:');for(const id of ['cite','reply','evidence','conclude'])publish(s,id);publish(s,'sentence','Sentença');s.advance({days:150});assert.equal(possibleReactions(s.raw(),s.facts).length,0);assert.ok(s.view().events.some(e=>e.description==='Decorrido prazo sem manifestação'));assert.throws(()=>s.prepareReaction(),/Não há/);s.close();
});
test('ausência de manifestação fecha prazo sem produzir petição ou consequência judicial automática',()=>{
 let s;for(let i=0;i<100;i++){const probe=new Store(':memory:',makeCase('traffic','absence'+i));probe.publish({type:'Despacho',action:'amend',body:order});if(probe.raw().pending.jobs[0].absent){s=probe;break;}probe.close();}
 assert.ok(s);drain(s);assert.ok(s.view().events.some(e=>e.description==='Decorrido prazo sem manifestação'));assert.equal(s.view().events.filter(e=>e.meta.kind==='petition').length,0);assert.equal(s.raw().stage,'initial');s.close();
});
test('ausência de contestação não é exibida como defesa juntada e exige apreciação humana',()=>{
 let s;for(let i=0;i<100;i++){const probe=new Store(':memory:',makeCase('traffic','default'+i));probe.publish({type:'Despacho',action:'cite',body:order});if(probe.raw().pending.jobs[0].absent){s=probe;break;}probe.close();}
 assert.ok(s);drain(s);assert.equal(s.raw().stage,'defaulted');assert.ok(!s.options().some(a=>a.id==='reply'));publish(s,'defaultConclude','Decisão interlocutória');assert.equal(s.raw().stage,'ready');s.close();
});
test('reconvenção exige resposta própria antes de réplica e não altera os pedidos da ação principal',()=>{
 let s;for(let i=0;i<100;i++){const probe=new Store(':memory:',makeCase('contract','reconv'+i));publish(probe,'cite');if(probe.raw().reconvention){s=probe;break;}probe.close();}
 assert.ok(s);assert.ok(!s.view().actions.some(a=>a.id==='reply'));assert.throws(()=>s.publish({type:'Despacho',action:'reply',body:order}),/incompatível/);const value=s.facts.value;publish(s,'reconventionReply');assert.equal(s.facts.value,value);assert.ok(s.view().actions.some(a=>a.id==='reply'));s.close();
});
test('acordo depende de aceitação e sentença humana; razões finais têm prazos sucessivos',()=>{
 const s=new Store(':memory:');onlyReaction(s,'settlement');drain(s);assert.equal(s.raw().stage,'settlement');assert.ok(!s.options().some(a=>a.id==='homologate'));
 s.publish({type:'Despacho',action:'settlementAnswer',body:order});let state=s.raw();state.pending.variation.agrees=true;s.save(state);drain(s);assert.ok(s.options().some(a=>a.id==='homologate'));publish(s,'homologate','Sentença');assert.equal(s.raw().stage,'sentenced');s.close();
 const p=new Store(':memory:');for(const a of ['cite','reply','evidence'])publish(p,a);p.publish({type:'Decisão interlocutória',action:'instruction',body:order});const jobs=p.raw().pending.jobs;assert.ok(jobs[1].anchor>jobs[0].anchor);assert.equal(jobs[0].days,15);assert.equal(jobs[1].days,15);p.close();
});
