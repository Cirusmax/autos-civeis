import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {Store} from '../src/store.mjs';
import {documentPage} from '../src/document-page.mjs';
import {documentPdf,eventPdf} from '../src/pdf.mjs';
import {facts,initialDocuments,actions,scriptedResponse} from '../src/scenario.mjs';
import {court} from '../src/court.mjs';
import {deadlineWindow} from '../src/calendar.mjs';

test('cabeçalho institucional pré-definido, corpo preservado e título coerente em HTML/PDF',async()=>{
  const store=new Store(':memory:');const body='Vistos. Intime-se a autora para esclarecer a composição do valor pedido, no prazo de 15 dias.';
  store.publish({type:'Despacho',action:'amend',body});const event=store.view().events.find(e=>e.actor==='Usuário-juiz');const doc=store.document(event.documents[0].id);
  assert.equal(doc.body,body);const html=documentPage(doc,facts);assert.ok(html.includes(court.institution));assert.ok(html.includes(court.unit));assert.ok(html.includes(facts.claimant.toUpperCase()));assert.ok(html.includes('DESPACHO/DECISÃO'));assert.ok(html.includes(body));
  const pdf=await PDFDocument.load(await documentPdf(doc));assert.equal(pdf.getTitle(),'DESPACHO/DECISÃO - '+facts.number);assert.equal(pdf.getSubject(),court.unit);assert.equal(pdf.getAuthor(),court.judge);store.close();
});
test('intimações referenciam ato e manifestação e mantêm histórico de fechamento',()=>{
  const s=new Store(':memory:');const action=actions.find(a=>a.id==='amend');const order='Vistos. Intime-se a autora para apresentar esclarecimentos em 15 dias.';s.publish({type:'Despacho',action:'amend',body:order});const pending=s.raw().pending;const before=s.view().events.find(e=>e.meta.kind==='intimation');assert.equal(before.meta.ref,pending.judicialEvent);assert.equal(before.meta.status,'ABERTO');
  s.complete(pending.id,action,[scriptedResponse(action,'Autora',order)],'Roteiro fictício');const notice=s.view().events.find(e=>e.id===before.id);const response=s.view().events.find(e=>e.id===notice.meta.closedBy);assert.equal(notice.meta.status,'FECHADO');assert.equal(response.meta.ref,notice.id);assert.equal(response.meta.kind,'petition');assert.equal(response.user,court.claimantUser);s.close();
});
test('peças de exemplo usam dados concretos; pacote de evento contém todos os PDFs',async()=>{
  for(const [,title,,body]of initialDocuments)assert.equal(/fictíci|simulad|motor de simulação|roteiro/i.test(title+' '+body),false);
  const s=new Store(':memory:');const initial=s.view().events.at(-1);const pdf=await PDFDocument.load(await eventPdf(initial.documents.map(d=>s.document(d.id))));assert.ok(pdf.getPageCount()>=7);s.close();
});
test('peças escapam marcação inserida no corpo ou título',()=>{
  const html=documentPage({id:'abc',event_id:1,code:'DESP1',title:'Despacho',author:'Thiago',body:'<script>alert(1)</script>'},facts);assert.ok(html.includes('&lt;script&gt;'));assert.equal(html.includes('<script>'),false);
});
test('calendário de treinamento evita fins de semana e suspensão de 20/12 a 20/01',()=>{
  assert.deepEqual(deadlineWindow('2026-12-15T12:00:00Z',5),{start:'2026-12-16',end:'2027-01-22'});
  assert.deepEqual(deadlineWindow('2027-01-22T12:00:00Z',1),{start:'2027-01-25',end:'2027-01-25'});
});
