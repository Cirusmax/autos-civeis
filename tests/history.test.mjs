import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyAct} from '../src/ai.mjs';

const config={baseUrl:'http://127.0.0.1:1234/v1',model:'teste'};
const current={type:'Despacho',body:'Vistos. Intime-se a parte ré para prestar esclarecimentos.'};
const facts={claimant:'Ana',defendant:'Lúcia'};
const prior=(id,body)=>({id,actor:'Usuário-juiz',title:'Despacho',body});
const analyze=(history=[])=>classifyAct(config,current,facts,{stage:'reply'},history,1000);
const response=content=>Response.json({choices:[{message:{content:typeof content==='string'?content:JSON.stringify(content)}}]});
const standard=name=>name==='movimentos_do_ato'?response({movements:[],diligences:[]}):response({instructions:[],unhandled:[]});
function simulate(t,handler){
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  const q=JSON.parse(options.body);
  const {name,schema}=q.response_format.json_schema;
  return handler(name,JSON.parse(q.messages[1].content),schema);
 });
}

test('histórico longo é lido em lotes com conferência por evento e texto integral preservado',async t=>{
 const history=[
  prior(1,'A'.repeat(8999)+'🚗'+'B'.repeat(12365)),
  prior(2,'Ordem anterior com caracteres acentuados e espaços. \n\t'.repeat(410)),
  ...Array.from({length:70},(_,i)=>prior(i+3,'Vistos. Dê-se ciência ao autor.\n'))
 ];
 const batches=[];
 simulate(t,(name,data,schema)=>{
  if(name!=='leitura_historico_judicial'){
   assert.deepEqual(data.trechosOriginais.map(x=>x.text),[current.body]);
   assert.equal(data.historicoJudicialIntegral,undefined);
   return standard(name);
  }
  const batch=data.historicoJudicialIntegral;
  assert.ok(batch.length>0&&batch.length<=24);
  assert.ok(batch.map(row=>row.body).join('').length<=9000);
  assert.ok(batch.every(row=>row.body.isWellFormed()));
  const ids=batch.map(row=>String(row.event));
  assert.equal(new Set(ids).size,ids.length);
  assert.deepEqual(schema.required,ids);
  batches.push(batch);
  return response(Object.fromEntries(ids.map(id=>[id,'lido'])));
 });
 const result=await analyze(history);
 assert.deepEqual(result.historyReviewedEvents,history.map(h=>h.id));
 for(const h of history){
  const parts=batches.flat().filter(p=>p.event===h.id);
  assert.equal(parts.map(p=>p.body).join(''),h.body);
 }
});

test('uma parte sem recibo impede a classificação do ato, mesmo com recibo anterior do mesmo evento',async t=>{
 let calls=0;
 simulate(t,name=>{
  assert.equal(name,'leitura_historico_judicial');
  calls++;
  return response(calls===1?{35:'lido'}:{});
 });
 await assert.rejects(analyze([prior(35,'Texto original. '.repeat(1300))]),/histórico judicial.*35/);
 assert.equal(calls,2);
});

test('falhas de rede, tempo de resposta, HTTP ou modelo ausente não repetem a análise',async t=>{
 let calls=0,failure;
 simulate(t,()=>{calls++;return failure();});
 for(const [fn,expectation] of [
  [()=>{throw new TypeError('fetch failed');},/fetch failed/],
  [()=>{throw new DOMException('Tempo excedido','TimeoutError');},/Tempo excedido/],
  [()=>new Response('context limit',{status:413}),/HTTP 413.*janela/],
  [()=>new Response('',{status:503}),/HTTP 503/]
 ]){
  calls=0;
  failure=fn;
  await assert.rejects(analyze(),expectation);
  assert.equal(calls,1);
 }
 calls=0;
 await assert.rejects(classifyAct({...config,model:''},current,facts),/Selecione um modelo/);
 await assert.rejects(classifyAct(config,{...current,body:'x'.repeat(60001)},facts),/60.000 caracteres/);
 assert.equal(calls,0);
});

test('pronunciamento longo chega na íntegra ao classificador e ao planejamento sem duplicação',async t=>{
 const body='Fundamentação e alegações. '.repeat(660)+'Intime-se a autora para apresentar réplica.';
 let passes=0;
 simulate(t,(name,data)=>{
  assert.equal(data.trechosOriginais.map(e=>e.text).join(''),body);
  assert.ok(data.pronunciamento.length<250);
  passes++;
  return standard(name);
 });
 await classifyAct(config,{...current,body},facts);
 assert.equal(passes,2);
});

test('JSON malformado ou conteúdo inválido ainda recebem uma correção automática',async t=>{
 let attempts=0,first;
 simulate(t,(name,data)=>{
  if(name!=='providencias_secretaria')return standard(name);
  attempts++;
  if(attempts===1)return first();
  assert.ok(data.correcaoNecessaria);
  return standard(name);
 });
 for(const malformed of [()=>new Response('{'),()=>response('{'),()=>response({instructions:[{action:'notify',evidenceId:'T999'}],unhandled:[]})]){
  attempts=0;
  first=malformed;
  const result=await analyze();
  assert.deepEqual(result.instructions,[]);
  assert.equal(attempts,2);
 }
});
