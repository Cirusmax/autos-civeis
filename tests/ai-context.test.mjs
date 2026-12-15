import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyAct,generate,generateCertificate,generateInitial} from '../src/ai.mjs';
import {tokenEstimate} from '../src/ai-budget.mjs';
import {makeCase} from '../src/cases.mjs';

const facts=makeCase('consumer','leitura','SIM-A').facts;
const current='Vistos. Intime-se a autora para réplica à contestação.';
const doc=(id,body)=>({id,title:'Despacho',actor:'Usuário-juiz',documentId:'D'+id,code:'DESP1',body});
const sign=(config,body,history=[],id=7,file=facts)=>classifyAct(config,{type:'Despacho',body},file,{stage:'defense'},history,id);
const step=(action,id)=>({action,recipients:['Autora'],days:null,when:'now',evidenceId:id});
const standard=(name,data)=>name==='leitura_historico_judicial'?Object.fromEntries(data.historicoJudicialIntegral.map(row=>[row.event,'lido'])):
 name==='movimentos_do_ato'?{movements:[],diligences:[]}:{instructions:[],unhandled:[]};

function stub(t,handler=standard){
 const calls=[],metrics=[],cache=new Map();
 let yields=0;
 const config={baseUrl:'http://127.0.0.1:1234/v1',model:'local',reviewCache:cache,
  yieldTurn:async()=>{yields++;},measure:s=>metrics.push(s)};
 t.mock.method(globalThis,'fetch',async(_,options)=>{
  const q=JSON.parse(options.body),{name,schema}=q.response_format.json_schema;
  const data=JSON.parse(q.messages[1].content),prompt=q.messages[0].content;
  assert.equal(yields,calls.length+1);
  assert.ok(tokenEstimate(prompt)+tokenEstimate(q.messages[1].content)+tokenEstimate(schema)+q.max_tokens<=8192);
  calls.push({name,data,prompt});
  const value=handler(name,data,prompt,calls);
  if(value instanceof Response)return value;
  return Response.json({usage:{prompt_tokens:210,completion_tokens:31},choices:[{message:{content:JSON.stringify(value)}}]});
 });
 return {calls,config,metrics,cache};
}

test('leituras são isoladas por processo, evento, versão, modelo e hash. O ato incorporado sempre é relido',async t=>{
 const {config,cache,calls,metrics}=stub(t);
 const history=[doc(3,current)];
 await sign(config,current,[],3);
 const result=await sign(config,current,history);
 assert.deepEqual(result.historyCachedEvents,[3]);
 assert.equal(calls.length,4);
 assert.equal(cache.size,2);
 const reopened={...config,reviewCache:new Map(JSON.parse(JSON.stringify([...cache])))};
 assert.deepEqual((await sign(reopened,current,history)).historyCachedEvents,[3]);
 const incorporated=await sign(config,'Vistos. Cumpra-se integralmente o evento 3.',history);
 assert.deepEqual(incorporated.orderSources,[3]);
 assert.deepEqual(incorporated.historyCachedEvents,[]);
 assert.equal(calls.at(-3).name,'leitura_historico_judicial');
 for(const [settings,row,file] of [
  [config,doc(3,current+' Após, conclusos.'),facts],
  [{...config,model:'outro'},history[0],facts],
  [config,history[0],{...facts,number:'SIM-B'}],
  [config,doc(4,current),facts]
 ])assert.deepEqual((await sign(settings,current,[row],7,file)).historyCachedEvents,[]);
 for(const value of cache.values())value.version=-1;
 assert.deepEqual((await sign(config,current,history)).historyCachedEvents,[]);
 assert.equal(metrics.length,calls.length);
 assert.ok(metrics.every(m=>m.ok&&m.input===210&&m.output===31&&m.ms>=0));
});

test('todos os lotes do ato chegam ao modelo e o último preserva a negativa e a providência',async t=>{
 const body='Discussão da responsabilidade e da aquisição. '.repeat(1200)+'\nNão defiro a liminar. '+current;
 const {calls,config}=stub(t,(name,data)=>{
  const last=data.trechosOriginais.find(e=>e.text.includes('Não defiro'));
  if(!last)return standard(name,data);
  if(name==='movimentos_do_ato')return {movements:[{code:'liminar_denied',recipient:'Autora',evidenceId:last.id}],diligences:[]};
  return {instructions:[step('reply',last.id)],unhandled:[]};
 });
 const result=await sign(config,body);
 assert.equal(result.movements[0].code,'liminar_denied');
 assert.equal(result.instructions[0].action,'reply');
 for(const name of ['movimentos_do_ato','providencias_secretaria']){
  const batches=calls.filter(c=>c.name===name);
  assert.ok(batches.length>1);
  assert.equal(batches.flatMap(c=>c.data.trechosOriginais).map(p=>p.text).join(''),body);
 }
});

test('rejeição real de contexto reduz o lote antes da nova tentativa',async t=>{
 const body='Vistos. A autora apresentou fundamentos. '.repeat(110);
 const {calls,config,metrics}=stub(t,(name,data)=>data.trechosOriginais.length>1?
  new Response('context length exceeded',{status:400}):standard(name,data));
 await sign(config,body);
 assert.ok(metrics.some(m=>!m.ok));
 assert.equal(calls.filter(c=>c.name==='movimentos_do_ato'&&c.data.trechosOriginais.length===1).map(c=>c.data.trechosOriginais[0].text).join(''),body);
});

test('recorte negado não autoriza expedição nem concessão da liminar',async t=>{
 let denied=true;
 const {config,cache}=stub(t,(name,data)=>name==='movimentos_do_ato'?
  denied?{movements:[],diligences:[{kind:'letter',target:'Banco',recipient:null,evidenceId:'T1'}]}:
  {movements:[{code:'liminar_granted',recipient:'Autora',evidenceId:'T1'}],diligences:[]}:standard(name,data));
 await assert.rejects(sign(config,'Não se expeça ofício ao banco.'),/negada/);
 denied=false;
 await assert.rejects(sign(config,'Vistos. Indefiro a tutela de urgência.'),/negação/);
 assert.equal(cache.size,0);
});

test('ofício, constatação, oitiva e perícia preservam o destinatário e não geram audiência automática',async t=>{
 let kind,target;
 const {config}=stub(t,(name,data)=>name==='movimentos_do_ato'?
  {movements:[],diligences:[{kind,target,recipient:null,evidenceId:'T1'}]}:standard(name,data));
 for(const [code,to,body] of [
  ['letter','Banco Horizonte','Indefiro a liminar e oficie-se ao Banco Horizonte.'],
  ['inspection','Rua Sul','Expeça-se mandado de constatação para a Rua Sul.'],
  ['witness','Leonor Prado','Ouça-se a testemunha Leonor Prado sobre a entrega.'],
  ['expert','Ivo Sampaio','Defiro perícia técnica. Nomeio perito Ivo Sampaio.']
 ]){
  kind=code;target=to;
  const result=await sign(config,body);
  assert.deepEqual(result.diligences,[{kind,target,recipient:null,evidence:body}]);
  assert.deepEqual(result.instructions,[]);
 }
});

test('ofício sobre câmeras seguido de conclusão não decide liminar, gratuidade, revelia ou intimações inexistentes',async t=>{
 const body='Vistos. Oficie-se ao estabelecimento comercial situado nas proximidades do cruzamento para que encaminhe os registros das câmeras de segurança referentes ao acidente narrado na inicial. Após a resposta, voltem conclusos.';
 const {config}=stub(t,(name,data)=>name==='movimentos_do_ato'?{
  movements:['liminar_granted','fees_denied'].map(code=>({code,recipient:'Autora',evidenceId:'T1'})),
  diligences:[{kind:'letter',recipient:'Autora',target:'estabelecimento comercial situado nas proximidades do cruzamento',evidenceId:'T1'}]
 }:{instructions:['notify','return','defaultEvidence'].map(id=>step(id,'T1')),unhandled:[]});
 const result=await sign(config,body);
 assert.deepEqual(result.movements,[]);
 assert.equal(result.diligences[0].kind,'letter');
 assert.deepEqual(result.instructions,[{action:'return',recipients:[],days:null,when:'after_previous',evidence:body}]);
 const mixed=await sign(config,body+' Concedo a tutela de urgência. Indefiro o pedido de justiça gratuita. Intime-se a autora.');
 assert.deepEqual(mixed.movements.map(m=>m.code),['liminar_granted','fees_denied']);
 assert.deepEqual(mixed.instructions.map(m=>m.action),['notify','return']);
 const request=await sign(config,'A autora pediu tutela de urgência e gratuidade. Aguardo a comprovação da renda. '+body);
 assert.deepEqual(request.movements,[]);
});

test('a certidão confere todas as partes do anexo por lote e recupera a referência numérica',async t=>{
 const source=doc(1,'Prova da entrega do produto e divergência do endereço. '.repeat(580)+'TERMO FINAL');
 const {calls,config}=stub(t,(name,data)=>{
  assert.equal(name,'conferencia_secretaria');
  return Object.fromEntries(data.documentosIntegraisOuPartes.map(p=>[p.partId,{quote:'1',observation:'Há menção a um endereço de entrega.',relevant:true}]));
 });
 const result=await generateCertificate(config,{id:'certify',judicialEvent:5,evidence:'Certifique-se a identificação do endereço.'},[source],facts,{clock:'2027-03-01',holidays:[]},[]);
 assert.ok(calls.length>1);
 assert.equal(calls.flatMap(c=>c.data.documentosIntegraisOuPartes).map(p=>p.body).join(''),source.body);
 assert.deepEqual(result.certificate.checkedDocuments,[source.documentId]);
 assert.ok(result.certificate.findings.every(f=>source.body.includes(f.quote)));
});

test('manifestação lê ordem extensa e busca fonte antiga por evento, com nomes e fatos da parte correta',async t=>{
 const own={...facts,courtHeader:{...facts.courtHeader,claimantCounsel:'Titular A',defendantCounsel:'Titular B'},narrative:'Apenas a versão desta parte.',privateData:{truth:'VALOR SIGILOSO'}};
 const device='DISPOSITIVO\nNão há ordem de emitir certidão. '+'Apenas para esta parte. '.repeat(66)+'Intime-se para impugnar a guia do evento 4.';
 const body='Fundamentação sobre a matéria civil. '.repeat(1500)+'\n'+device;
 const history=[{id:4,body:'A guia identifica a destinação do valor pago.',title:'Guia',code:'GUIA1',actor:'Autora'},doc(6,body)];
 const {calls,config}=stub(t,(name,data)=>{
  if(name==='selecao_de_fontes')return {relevantes:[]};
  const text=data.autora?data.autora+' em face de '+data.requerida:'A parte ré';
  return {title:'Petição',body:text+' apresenta suas considerações sobre os documentos de pagamento e demais fatos.',annexes:[],acceptsProposal:null};
 });
 await generate(config,{id:'requests',label:'Impugnar guia',doc:'Manifestação'},'Réu',body,history,own);
 const piece=calls.at(-1);
 assert.ok(piece.prompt.includes('Titular A')&&piece.prompt.includes('Titular B'));
 assert.ok(piece.data.ordem.at(-1).text.includes('evento 4'));
 assert.ok(piece.data.ordem.map(s=>s.text).join('').endsWith(device));
 assert.equal(piece.data.autos.find(s=>s.event===4).body,history[0].body);
 assert.equal(calls.filter(c=>c.name==='selecao_de_fontes').flatMap(c=>c.data.trechosOriginais).map(r=>r.text).join(''),body);
 await generateInitial(config,{facts:own,documents:[]});
 assert.ok(calls.at(-1).prompt.includes('Titular A'));
 assert.doesNotMatch(JSON.stringify(calls),/VALOR SIGILOSO|Camila Nogueira|Rafael Mendes/);
});
