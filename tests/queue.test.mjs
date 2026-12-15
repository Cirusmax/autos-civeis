import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import os from 'node:os';
import path from 'node:path';

const root=path.resolve(import.meta.dirname,'..');
const first={revision:0,type:'Decisão interlocutória',body:'Vistos. Indefiro a tutela de urgência à autora. Intimem-se.'};
const second={revision:0,type:'Despacho',body:'Vistos. Dê-se ciência da juntada às partes. Intimem-se.'};
const judicial=s=>s.events.filter(e=>e.meta.kind==='judicial');
const notices=s=>s.events.filter(e=>e.meta.kind==='intimation');

async function waitFor(check){
 const deadline=Date.now()+8000;
 do{
  const result=await check();
  if(result)return result;
  await delay(10);
 }while(Date.now()<deadline);
 assert.fail('Tempo excedido aguardando a fila da secretaria.');
}

// The mock holds the first analysis open until the test releases it. This
// verifies the protocol independently of CPU speed or the model's latency.
async function fixture(t){
 const dir=mkdtempSync(path.join(os.tmpdir(),'autos-fila-'));
 const gate=Promise.withResolvers();
 const lm={calls:[],active:0,peak:0,fail:false};
 const mock=http.createServer(async(req,res)=>{
  let text='';for await(const c of req)text+=c;
  const request=JSON.parse(text),data=JSON.parse(request.messages[1].content);
  const kind=request.response_format.json_schema.name;
  const body=data.pronunciamento;
  lm.calls.push({kind,body});
  lm.peak=Math.max(lm.peak,++lm.active);
  res.once('close',()=>lm.active--);
  if(lm.calls.length===1)await gate.promise;
  if(res.destroyed)return;
  if(lm.fail&&body===first.body){res.writeHead(503);res.end();return;}
  const evidenceId=data.trechosOriginais[0].id;
  const value=kind==='movimentos_do_ato'
   ?{movements:body===first.body?[{code:'liminar_denied',recipient:'Autora',evidenceId}]:[],diligences:[]}
   :{instructions:[{action:'notify',recipients:['Autora','Réu'],days:null,when:'now',evidenceId}],unhandled:[]};
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]}));
 });
 let child,port;
 async function start(){
  const allocator=http.createServer().listen(0,'127.0.0.1');
  await once(allocator,'listening');
  port=allocator.address().port;
  await new Promise(r=>allocator.close(r));
  child=spawn(process.execPath,['src/server.mjs'],{
   cwd:root,env:{...process.env,PORT:String(port),AUTOS_DATA_DIR:dir},stdio:['ignore','pipe','pipe']
  });
  let out='',err='';
  child.stdout.on('data',d=>out+=d);
  child.stderr.on('data',d=>err+=d);
  await waitFor(()=>{
   assert.equal(child.exitCode,null,err);
   return out.includes('Autos Cíveis:');
  });
 }
 async function stop(){
  if(!child||child.exitCode!==null||child.signalCode!==null)return;
  const closed=once(child,'exit');
  child.kill('SIGKILL');
  await closed;
 }
 t.after(async()=>{
  gate.resolve();
  await stop();
  mock.closeAllConnections();
  await new Promise(r=>mock.close(r));
  rmSync(dir,{recursive:true,force:true});
 });
 async function call(route,data,id='original',expected=200){
  const options={signal:AbortSignal.timeout(5000)};
  if(data!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const response=await fetch(`http://127.0.0.1:${port}/api/${route}?case=${id}`,options);
  const result=await response.json();
  assert.equal(response.status,expected,`${route} no processo ${id} — ${result.error||response.status}`);
  return result;
 }
 const state=id=>call('state',undefined,id);
 const idle=id=>waitFor(async()=>{const result=await state(id);return !result.busy&&result;});
 mock.listen(0,'127.0.0.1');await once(mock,'listening');
 await start();
 await call('settings',{baseUrl:`http://127.0.0.1:${mock.address().port}/v1`,model:'teste'});
 const {id}=await call('cases',{mode:'script',type:'consumer'});
 return {lm,id,call,state,idle,release:gate.resolve,start,stop};
}

test('protocolo e consulta imediatos, minutas independentes, FIFO e bloqueio só nos autos ocupados',async t=>{
 const {lm,id,call,state,idle,release}=await fixture(t);
 const before=await state();
 const signed=await call('publish',first,'original',202);
 const [event]=judicial(signed);
 assert.equal(signed.analysisPending.event,event.id);
 assert.equal(event.meta.classification.status,'pending');
 assert.equal(signed.draft.body,'');
 assert.equal(signed.canMinute,false);
 assert.equal(signed.busy,true);
 assert.equal((await call('document/'+event.documents[0].id)).body,first.body);
 await waitFor(()=>lm.active===1);
 const running=await state();
 assert.equal(running.queue[0].status,'running');
 assert.equal(running.events.length,before.events.length+1);
 assert.deepEqual(notices(running),[]);
 for(const [route,data] of [['draft',first],['publish',first],['advance',{days:5}],['react',{}],['classify/'+event.id,{}],['retry',{}]]){
  const blocked=await call(route,data,'original',400);
  assert.match(blocked.error,/fila/);
 }
 await call('draft',second,id);
 assert.equal((await state(id)).draft.body,second.body);
 const queued=await call('publish',second,id,202);
 assert.equal(queued.draft.body,'');
 const snapshot=await call('queue');
 assert.deepEqual(snapshot.queue.map(j=>[j.caseId,j.status,j.position]),[['original','running',0],[id,'queued',1]]);
 assert.notEqual(snapshot.version,running.queueVersion);
 assert.equal(lm.calls.length,1);
 await call('publish',second,id,400);
 release();
 const a=await idle(),b=await idle(id);
 assert.equal(lm.peak,1);
 assert.deepEqual(lm.calls.map(c=>c.body),[first.body,first.body,second.body,second.body]);
 assert.equal(a.lastJudicial.ground,'tutela');
 assert.equal(a.lastJudicial.body,first.body);
 assert.equal(b.lastJudicial.body,second.body);
 for(const s of [a,b]){
  assert.equal(judicial(s).length,1);
  assert.equal(judicial(s)[0].meta.classification.status,'complete');
  assert.equal(notices(s).length,2);
  assert.equal(s.analysisPending,null);
 }
 assert.deepEqual((await call('queue')).queue,[]);
 // A delayed autosave or a second tab must not put a signed text back in the editor.
 for(const route of ['draft','publish']){
  const stale=await call(route,first,'original',400);
  assert.match(stale.error,/atualizados/);
 }
 assert.equal((await state()).draft.body,'');
 assert.equal(judicial(await state()).length,1);
});

test('falha no primeiro processo libera o segundo e nova tentativa preserva a assinatura',async t=>{
 const {lm,id,call,idle,release,stop,start}=await fixture(t);
 lm.fail=true;
 const signed=await call('publish',first,'original',202);
 await call('publish',second,id,202);
 release();
 const finished=await idle(id);
 assert.equal(judicial(finished)[0].meta.classification.status,'complete');
 assert.equal(notices(finished).length,2);
 const failed=await idle();
 assert.equal(failed.queue.length,1);
 assert.equal(failed.queue[0].caseId,'original');
 assert.equal(failed.queue[0].status,'failed');
 assert.match(failed.queue[0].error,/503/);
 assert.equal(failed.analysisPending.error,failed.queue[0].error);
 assert.equal(failed.canMinute,false);
 assert.equal(notices(failed).length,0);
 assert.equal(lm.peak,1);
 const attempts=lm.calls.length;
 await stop();
 await start();
 assert.deepEqual((await idle()).queue,failed.queue);
 assert.equal(lm.calls.length,attempts);
 lm.fail=false;
 await call('retry',{},'original',202);
 const fixed=await idle();
 assert.equal(fixed.analysisPending,null);
 assert.deepEqual(fixed.queue,[]);
 assert.deepEqual(judicial(fixed).map(e=>e.documents),judicial(signed).map(e=>e.documents));
 assert.equal(notices(fixed).length,2);
 await call('retry',{},'original',400);
 assert.deepEqual((await idle(id)).events,finished.events);
});

test('reinício durante leitura recupera o ato ativo e o enfileirado em ordem de protocolo',async t=>{
 const {lm,id,call,idle,release,stop,start}=await fixture(t);
 // Reverse registry iteration order to check persistence of submission order.
 const a=await call('publish',first,id,202);
 await waitFor(()=>lm.active===1);
 const b=await call('publish',second,'original',202);
 assert.equal(lm.calls.length,1);
 await stop();
 await waitFor(()=>lm.active===0);
 release();
 await start();
 const resumedA=await idle(id),resumedB=await idle();
 assert.deepEqual(lm.calls.map(c=>c.body),[first.body,first.body,first.body,second.body,second.body]);
 for(const [before,after] of [[a,resumedA],[b,resumedB]]){
  assert.equal(after.revision,before.revision);
  assert.deepEqual(judicial(after).map(e=>[e.id,e.documents]),judicial(before).map(e=>[e.id,e.documents]));
  assert.equal(judicial(after)[0].meta.classification.status,'complete');
  assert.equal(notices(after).length,2);
  assert.equal(after.analysisPending,null);
 }
 assert.deepEqual((await call('queue')).queue,[]);
});
