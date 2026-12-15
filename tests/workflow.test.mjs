import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Store } from '../src/store.mjs';
import { actions,scriptedResponse } from '../src/scenario.mjs';
import { localBase,validateResponse,generate } from '../src/ai.mjs';
import { documentPdf } from '../src/pdf.mjs';

const order='Vistos. Determino o cumprimento da providência indicada, com ciência às partes e observância do contraditório.';
test('atos e anexos persistem após reabertura; tokens não integram os autos',()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'autos-test-'));const file=path.join(dir,'test.sqlite');
  try{let s=new Store(file);assert.equal(s.view().events.at(-1).documents.length,7);s.draft({type:'Despacho',action:'amend',body:order});s.publish({type:'Despacho',action:'amend',body:order});s.close();s=new Store(file);assert.equal(s.raw().pending.actionId,'amend');assert.equal(s.transcript().filter(d=>d.actor==='Usuário-juiz')[0].body,order);assert.equal('settings' in s.view(),false);s.close();}finally{rmSync(dir,{recursive:true,force:true});}
});
test('rejeita sentença prematura sem juntar evento parcial',()=>{
  const s=new Store(':memory:');const before=s.view().events.length;assert.throws(()=>s.publish({type:'Sentença',action:'sentence',body:order}),/incompatível/);assert.equal(s.view().events.length,before);assert.equal(s.raw().stage,'initial');s.close();
});
test('fluxo cível completo: manifestações distintas, ato preservado e cumprimento idempotente',()=>{
  const s=new Store(':memory:');
  for(const id of ['cite','reply','evidence','instruction','conclude','sentence']){
    const action=actions.find(a=>a.id===id);const type=id==='sentence'?'Sentença':id==='instruction'?'Decisão interlocutória':'Despacho';
    s.publish({type,action:id,body:order});
    if(action.roles.length){const pending=s.raw().pending;assert.throws(()=>s.publish({type:'Despacho',action:'record',body:order}),/pendente/);const responses=action.roles.map(role=>scriptedResponse(action,role,order));s.complete(pending.id,action,responses,'Roteiro fictício');const count=s.view().events.length;assert.throws(()=>s.complete(pending.id,action,responses,'Roteiro fictício'),/processado/);assert.equal(s.view().events.length,count);}
  }
  assert.equal(s.raw().stage,'sentenced');assert.equal(s.view().actions.length,0);assert.equal(s.transcript().filter(d=>d.actor==='Usuário-juiz'&&d.body===order).length,6);s.close();
});
test('JSON do modelo inválido não altera o processo pendente',()=>{
  const s=new Store(':memory:');s.publish({type:'Despacho',action:'cite',body:order});const action=actions.find(a=>a.id==='cite');const count=s.view().events.length;
  assert.throws(()=>validateResponse({title:'Sentença',body:'x'.repeat(100),annexes:[]},action),/juiz/);
  assert.throws(()=>validateResponse({title:'Contestação',body:'x'.repeat(100),annexes:[{title:'Anexo'}]},action),/Anexos/);
  assert.equal(s.view().events.length,count);assert.equal(s.raw().stage,'initial');assert.ok(s.raw().pending);s.close();
});
test('URLs da IA limitadas ao computador local',()=>{
  assert.equal(localBase('http://127.0.0.1:1234/v1/'),'http://127.0.0.1:1234/v1');
  for(const url of ['https://example.com','http://example.com','http://127.0.0.1.evil.test','http://user:secret@localhost:1234/v1'])assert.throws(()=>localBase(url));
});
test('integração de IA envia ato, contexto e papel ao endpoint compatível',async()=>{
  let request;const mock=http.createServer(async(req,res)=>{let text='';for await(const c of req)text+=c;request=JSON.parse(text);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({title:'Contestação',body:'O réu contesta a pretensão, impugna a duração da locação e requer a produção de prova testemunhal. Manifestação inteiramente fictícia.',annexes:[]})}}]}));});
  await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));
  try{const action=actions.find(a=>a.id==='cite');const result=await generate({baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,model:'modelo-teste'},action,'Réu',order,[]);assert.equal(result.title,'Contestação');assert.ok(request.messages[0].content.includes('APENAS a manifestação de Réu'));assert.ok(request.messages[1].content.includes(order));assert.equal(request.model,'modelo-teste');}finally{await new Promise(resolve=>mock.close(resolve));}
});
test('todas as peças iniciais geram PDFs válidos com múltiplas páginas quando necessário',async()=>{
  const s=new Store(':memory:');const ids=s.view().events.flatMap(e=>e.documents.map(d=>d.id));for(const id of ids){const pdf=await documentPdf(s.document(id));assert.equal(Buffer.from(pdf).subarray(0,4).toString(),'%PDF');}s.close();
});
