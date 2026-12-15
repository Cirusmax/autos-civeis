import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

test('API: geração isolada, espera de data, juntada única e retomada de certidão',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'autos-http-'));let child,mock,failCertificate=true;
 try{
  const allocator=http.createServer();await new Promise(r=>allocator.listen(0,'127.0.0.1',r));const port=allocator.address().port;await new Promise(r=>allocator.close(r));
  mock=http.createServer(async(req,res)=>{
   let text='';for await(const c of req)text+=c;
   const request=JSON.parse(text),data=JSON.parse(request.messages[1].content);
   const send=value=>{
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]}));
   };
   switch(request.response_format.json_schema.name){
    case 'leitura_historico_judicial':
     return send(Object.fromEntries(data.historicoJudicialIntegral.map(h=>[String(h.event),'lido'])));
    case 'conferencia_secretaria': {
     const findings=Object.fromEntries(data.documentosIntegraisOuPartes.map(p=>[p.partId,{
      quote:failCertificate?'Este trecho não existe em nenhum dos documentos fornecidos.':p.trechosPermitidos[0],
      observation:'O documento contém a narrativa identificada no trecho, sem comprovação externa de autenticidade.'
     }]));
     failCertificate=false;
     return send(findings);
    }
    case 'providencias_secretaria': {
     const evidenceId=data.trechosOriginais[0].id;
     const instructions=data.pronunciamento.includes('triagem')?[
      {action:'triage',recipients:[],days:null,when:'now',evidenceId},
      {action:'return',recipients:[],days:null,when:'after_previous',evidenceId}
     ]:[{action:'amend',recipients:['Autora'],days:15,when:'now',evidenceId}];
     return send({instructions,unhandled:[]});
    }
    case 'movimentos_do_ato':return send({movements:[],diligences:[]});
    default:return send({
     title:'Manifestação',body:data.autora?
      `${data.autora} propõe a ação em face de ${data.requerida}, requerendo apreciação dos pedidos definidos no dossiê e a citação da parte contrária.`:
      'A parte apresenta esclarecimentos em cumprimento à ordem judicial, preserva os pedidos originais e requer apreciação dos documentos já juntados.',
     annexes:[],acceptsProposal:null
    });
   }
  });
  await new Promise(r=>mock.listen(0,'127.0.0.1',r));
  child=spawn(process.execPath,['src/server.mjs'],{cwd:root,env:{...process.env,PORT:String(port),AUTOS_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('Servidor não iniciou')),10000);child.stdout.on('data',d=>{if(String(d).includes('Autos Cíveis:')){clearTimeout(timeout);resolve();}});child.once('exit',c=>{clearTimeout(timeout);reject(new Error('Servidor encerrou: '+c));});});
  const call=async(route,data,id='original')=>{
   const r=await fetch(`http://127.0.0.1:${port}/api/${route}?case=${id}`,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   return {status:r.status,data:await r.json()};
  };
  const idle=async id=>{
   const deadline=Date.now()+8000;
   do{
    const response=await call('state',undefined,id);
    assert.equal(response.status,200);
    if(!response.data.busy)return response.data;
    await delay(15);
   }while(Date.now()<deadline);
   assert.fail('A secretaria não terminou de processar os autos.');
  };
  await call('settings',{baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,model:'teste'});
  const original=(await call('state')).data;
  const created=await call('cases',{type:'consumer',mode:'lmstudio'});
  assert.equal(created.status,200);
  const id=created.data.id;
  assert.equal((await call('state')).data.events.length,original.events.length);
  const act=await call('publish',{type:'Despacho',action:'amend',body:'Vistos. Intime-se a autora para esclarecer o documento de compra em 15 dias.'},id);
  assert.equal(act.status,202);
  assert.equal(act.data.busy,true);
  let s=await idle(id);
  assert.equal(s.pending.actionId,'amend');
  assert.equal((await call('continue',{mode:'lmstudio'},id)).status,400);
  for(let i=0;!s.pending.jobs.some(j=>!j.done&&j.at<=s.clock)&&i<10;i++){
   const next=await call('advance',{next:true},id);
   assert.equal(next.status,200);
   s=next.data;
  }
  const active=await call('continue',{mode:'lmstudio'},id);
  assert.equal(active.status,202);
  assert.equal(active.data.busy,true);
  s=await idle(id);
  assert.equal(s.pending,null);
  const count=s.events.length;
  assert.equal((await call('continue',{mode:'lmstudio'},id)).status,400);
  assert.equal((await call('state',undefined,id)).data.events.length,count);
  assert.equal((await call('state')).data.events.length,original.events.length);
  assert.equal(s.facts.courtHeader.judge,'Thiago Aquino');
  assert.equal(s.settings.model,'teste');

  const signed=await call('publish',{type:'Despacho',action:'auto',body:'Vistos. Faça a secretaria a certidão de triagem e, após, voltem conclusos.'},id);
  assert.equal(signed.status,202);
  const judicialCount=signed.data.events.filter(e=>e.actor==='Usuário-juiz').length;
  const failed=await idle(id);
  assert.match(failed.pending.secretaryError,/literal/);
  assert.equal(failed.queue.find(row=>row.caseId===id).status,'failed');
  assert.equal(failed.canMinute,false);
  assert.equal(failed.pending.jobs[0].certificate,true);
  assert.equal(failed.events.some(e=>e.meta.kind==='certificate'),false);
  const retried=await call('retry',{},id);
  assert.equal(retried.status,202);
  const finished=await idle(id);
  assert.equal(finished.pending,null);
  assert.equal(finished.canMinute,true);
  assert.equal(finished.events[0].description,'Conclusos para Decisão');
  const certs=finished.events.filter(e=>e.meta.kind==='certificate');
  assert.equal(certs.length,1);
  assert.equal(certs[0].documents[0].code,'CERT1');
  assert.ok(certs[0].meta.review.checkedDocuments.length>=5);
  assert.equal(finished.events.filter(e=>e.actor==='Usuário-juiz').length,judicialCount);
  assert.equal((await call('state')).data.events.length,original.events.length);
 }finally{
  if(child&&child.exitCode===null&&child.signalCode===null){
   const exited=new Promise(r=>child.once('exit',r));
   child.kill();await exited;
  }
  if(mock){mock.closeAllConnections();await new Promise(r=>mock.close(r));}
  rmSync(dir,{recursive:true,force:true});
 }
});
