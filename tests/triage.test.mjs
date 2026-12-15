import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyAct,generateCertificate} from '../src/ai.mjs';
import {makeCase} from '../src/cases.mjs';
import {instructionIds,planSecretary} from '../src/secretary.mjs';
import {Store} from '../src/store.mjs';
import {initialTriage,ordersTriage} from '../src/triage.mjs';

const actor='Usuário-juiz';
const triage='Determino que a secretaria efetue a certidão de triagem.';
const reply='Intime-se a parte autora para réplica à contestação.';
const step=(action,evidence)=>({action,evidence,days:null,when:'now',recipients:[]});
const plan=(...instructions)=>({status:'complete',movements:[],diligences:[],instructions,unhandled:[]});

test('a conferência inicial compara apenas a distribuição com o cadastro',()=>{
 const {facts,documents}=makeCase('consumer','triagem-inicial');
 const rows=documents.map(([code,title,,body])=>({code,title,body,documentId:code,id:1}));
 const cert=initialTriage(facts,[...rows,{id:5,title:'Custas',documentId:'custas',code:'GUIA1'}]);
 assert.equal(cert.code,'CERTRIAG1');
 for(const name of [facts.claimant,facts.defendant,facts.subject,'PROC2','tutela provisória'])assert.ok(cert.body.includes(name));
 assert.match(cert.body,/Não localizei comprovante de custas/);
 assert.doesNotMatch(cert.body,/GUIA1/);
 const incomplete=initialTriage(facts,[{...rows[0],body:'Texto incompleto da inicial.'}]);
 assert.match(incomplete.body,/Não localizei na inicial a grafia/);
 assert.match(incomplete.body,/Não localizei instrumento/);
});

test('triagem expressa admite renovação e distingue relatos, negativas e ordens às partes',()=>{
 for(const body of [triage,'À secretaria para nova triagem.','Faça-se a certidão de triagem.','Renove-se a conferência inicial.','Proceda-se à triagem da petição inicial.'])assert.equal(ordersTriage(body),true,body);
 for(const body of [reply,'Dispenso nova triagem.','Não expeça certidão de triagem.','A parte requereu que se faça nova triagem.','Certidão de triagem já realizada.','Intime-se a autora sobre a certidão de triagem.','Se necessário, repita-se a triagem.','Relato a ordem “Efetue a triagem”.','Determino manifestação quanto à certidão de triagem.','Determinei no evento 4 que se faça a triagem.','Diante da triagem, determino que se intime a autora.'])assert.equal(ordersTriage(body),false,body);
});

test('a secretaria ignora triagem inventada em qualquer fase e preserva o restante do ato',()=>{
 for(const stage of ['initial','defense','reply','sentenced']){
  const s=new Store(':memory:');
  try{
   s.save({...s.raw(),stage});
   const count=s.transcript().filter(d=>d.title==='Certidão de triagem').length;
   assert.equal(count,1);
   assert.equal(s.view().events.find(e=>e.id===2).documents[0].code,'CERTRIAG1');
   s.publish({body:reply,type:'Despacho',action:'auto'},plan(step('triage',reply),step('reply',reply)));
   assert.equal(s.raw().pending.actionId,'reply');
   assert.equal(s.raw().pending.jobs.length,1);
   assert.equal(s.transcript().filter(d=>d.title==='Certidão de triagem').length,count);
   assert.ok(!s.view().events.some(e=>e.meta.kind==='secretary-task'));
  }finally{s.close();}
 }
});

test('certidão de cumprimento limita o relato aos documentos que respondem à ordem',async t=>{
 const checked=[];
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  const q=JSON.parse(options.body);
  const parts=JSON.parse(q.messages[1].content).documentosIntegraisOuPartes;
  const observations=parts.map(p=>{
   checked.push(p.code);
   return [p.partId,{quote:p.trechosPermitidos[0],relevant:p.code==='GUIA1',observation:'A guia identifica o número do recolhimento.'}];
  });
  return Response.json({choices:[{message:{content:JSON.stringify(Object.fromEntries(observations))}}]});
 });
 const s=new Store(':memory:');
 try{
  s.addEvent('Guia de recolhimento','Autora','Teste',[{code:'GUIA1',title:'Guia de custas',body:'Guia de custas número 111-222 em favor do tribunal.'}]);
  const action={id:'certify',judicialEvent:4,evidence:'Certifique-se sobre a juntada da guia de custas.'};
  const result=await generateCertificate({baseUrl:'http://127.0.0.1:1234/v1',model:'teste'},action,s.transcript(),s.facts,s.raw(),s.view().events);
  assert.ok(checked.includes('CERTRIAG1')&&checked.includes('INIC1'));
  assert.match(result.body,/GUIA1/);
  assert.doesNotMatch(result.body,/CERTRIAG1|INIC1|Documentos conferidos|triagem/i);
 }finally{s.close();}
});

test('o plano não aceita recorte de negativa, nem duplica tarefa ou delega a parte',()=>{
 const denied=planSecretary(plan(step('triage','expeça certidão de triagem')),{},'Despacho','Não expeça certidão de triagem.');
 assert.deepEqual(denied.actions,[]);
 const order={...step('triage',triage),recipients:['Réu']};
 const result=planSecretary(plan(order,order),{stage:'reply'},'Despacho',triage);
 assert.equal(result.actions.length,1);
 assert.deepEqual(result.actions[0].roles,['Secretaria']);
});

test('esquema de IA exclui triagem sem ordem e preserva incorporação judicial expressa',async t=>{
 const schemas=[];
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  const q=JSON.parse(options.body),{name,schema}=q.response_format.json_schema;
  const data=JSON.parse(q.messages[1].content);
  let answer={movements:[],diligences:[]};
  if(name==='leitura_historico_judicial')answer={3:'lido'};
  if(name==='providencias_secretaria'){
   schemas.push(schema.properties.instructions.items.properties.action.enum);
   const evidenceId=data.trechosOriginais.at(-1).id;
   answer={instructions:[{action:'triage',evidenceId,days:null,when:'now',recipients:[]}],unhandled:[]};
  }
  return Response.json({choices:[{message:{content:JSON.stringify(answer)}}]});
 });
 const analyze=body=>classifyAct({baseUrl:'http://127.0.0.1:1234/v1',model:'teste'},{body,type:'Despacho'},{claimant:'Ana',defendant:'Bia'},{stage:'reply'},[{id:3,actor,title:'Despacho',body:triage}],7);
 assert.deepEqual((await analyze(reply)).instructions,[]);
 assert.equal((await analyze('Vistos. Cumpra-se o evento 3.')).instructions[0].evidence,triage);
 assert.deepEqual((await analyze('Vistos. Não cumpra o evento 3.')).instructions,[]);
 assert.deepEqual(schemas.map(ids=>ids.includes('triage')),[false,true,false]);
 assert.ok(instructionIds.includes('triage'));
});

test('certidões de prazo e trânsito usam somente os registros e não reproduzem a triagem',async()=>{
 const state={clock:'2027-05-01T15:00:00Z',stage:'sentenced',holidays:[]};
 const docs=[{id:1,documentId:'anexo',code:'DOC1',body:'Trecho do anexo de compra que não deve integrar a certidão.'}];
 const sentence={id:3,meta:{kind:'judicial'},documents:[{title:'Sentença',source:'Ato escrito pelo usuário'}]};
 const notices=['Autora','Réu'].map((recipient,i)=>({id:4+i,stamp:'2027-02-01T15:00:00Z',meta:{ref:3,recipient,kind:'intimation',days:15,status:'FECHADO',recursal:true},documents:[]}));
 for(const id of ['certifyDeadline','certifyFinality']){
  const result=await generateCertificate({},{id,judicialEvent:3},docs,{},state,[sentence,...notices]);
  assert.match(result.body,/Evento 4/);
  assert.match(result.body,/Evento 5/);
  assert.doesNotMatch(result.body,/Documentos conferidos|Trecho do anexo|triagem|undefined/i);
  assert.deepEqual(result.certificate.checkedDocuments,[]);
  if(id==='certifyFinality')assert.match(result.body,/Certifico o trânsito em julgado/);
 }
});
