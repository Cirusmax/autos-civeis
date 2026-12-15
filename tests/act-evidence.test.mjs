import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {evidenceCatalog,referencedSchema,resolveEvidence} from '../src/act-evidence.mjs';
import {classificationSchema} from '../src/movements.mjs';
import {classifyAct} from '../src/ai.mjs';
const exact='Vistos.\nIntime-se a parte requerente para realizar o pagamento das custas, apresentar documentos de hipossuficiencia.\nI.C.';
const history=[{id:18,actor:'Usuário-juiz',title:'Despacho',body:'Determino que a secretaria efetue a certidão de triagem. Após, concluso.'}];
async function withModel(fn,handler){
 const server=http.createServer(async(req,res)=>{let text='';for await(const c of req)text+=c;const q=JSON.parse(text),data=JSON.parse(q.messages[1].content);const answer=handler(q,data);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:typeof answer==='string'?answer:JSON.stringify(answer)}}]}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));try{await fn({baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'teste'});}finally{await new Promise(r=>server.close(r));}
}
const base={movements:[],diligences:[]},step=(action,id='T1',recipients=['Autora'])=>({action,recipients,days:null,when:'now',evidenceId:id});
test('texto original com acentos, erros de digitação, quebras e negações é recuperado por ID',()=>{
 const body=exact+'\n\n**NÃO concedo a gratuidade nesta oportunidade.**';const catalog=evidenceCatalog([{body}]);const got=resolveEvidence({instructions:[step('requests')]},catalog);assert.equal(got.instructions[0].evidence,body);assert.ok(!Object.hasOwn(got.instructions[0],'evidenceId'));assert.throws(()=>resolveEvidence({instructions:[{...step('requests'),evidence:'hipossuficiência'}]},catalog),/referência/);assert.throws(()=>resolveEvidence({instructions:[step('requests','T99')]},catalog),/referência/);
});
test('esquema compartilhado exige IDs em movimentos, mandados, providências e pendências',()=>{
 const original=JSON.stringify(classificationSchema),catalog=evidenceCatalog([{body:exact}]);const schema=referencedSchema(classificationSchema,catalog);for(const key of ['movements','diligences','instructions','unhandled']){assert.deepEqual(schema.properties[key].items.properties.evidenceId.enum,['T1']);assert.ok(!schema.properties[key].items.properties.evidence);assert.ok(schema.properties[key].items.required.includes('evidenceId'));}assert.equal(JSON.stringify(classificationSchema),original);
});
test('pronunciamento longo mantém todos os caracteres e inclui a ordem final',()=>{
 const body=('Fundamentação do pronunciamento. '.repeat(350))+'\nNão concedo a medida liminar.\nI.C.';const entries=evidenceCatalog([{body}]);assert.equal(entries.map(e=>e.text).join(''),body);assert.ok(entries.every(e=>e.text.length<=1800));assert.ok(entries.at(-1).text.includes('Não concedo'));assert.equal(evidenceCatalog([{body:'x'.repeat(1600)+'I.C.'}]).length,1);
});
test('histórico é lido separadamente e a ordem antiga não entra no planejador de custas',async()=>{
 let historyRead=false;
 await withModel(async config=>{const r=await classifyAct(config,{type:'Despacho',body:exact},{claimant:'André',defendant:'Casa Nítida'},{stage:'reply'},history,25);assert.equal(r.instructions[0].action,'requests');assert.equal(r.instructions[0].evidence,exact);assert.deepEqual(r.historyReviewedEvents,[18]);assert.ok(historyRead);},(q,data)=>{
  const name=q.response_format.json_schema.name;if(name==='leitura_historico_judicial'){historyRead=true;assert.equal(data.historicoJudicialIntegral[0].body,history[0].body);return {'18':'lido'};}
  assert.equal(data.historicoJudicialIntegral,undefined);assert.deepEqual(data.trechosOriginais.map(t=>t.text),[exact]);return name==='movimentos_do_ato'?base:{instructions:[step('requests')],unhandled:[]};
 });
});
test('referência inválida da IA é corrigida automaticamente sem aceitar citação inventada',async()=>{
 let tries=0;await withModel(async config=>{const r=await classifyAct(config,{type:'Despacho',body:exact},{claimant:'André',defendant:'Casa'},{stage:'reply'});assert.equal(r.instructions[0].evidence,exact);assert.equal(tries,2);},(q,data)=>{
  if(q.response_format.json_schema.name==='movimentos_do_ato')return base;tries++;if(tries===1)return {instructions:[step('requests','T99')],unhandled:[]};assert.ok(data.correcaoNecessaria);return {instructions:[step('requests')],unhandled:[]};
 });
});
test('JSON incompleto recebe nova tentativa; falha repetida permanece explícita',async()=>{
 let tries=0;await withModel(async config=>{const r=await classifyAct(config,{type:'Despacho',body:exact},{claimant:'André',defendant:'Casa'});assert.equal(r.instructions[0].action,'requests');assert.equal(tries,2);},q=>{if(q.response_format.json_schema.name==='movimentos_do_ato'){tries++;return tries===1?'{"movements":':base;}return {instructions:[step('requests')],unhandled:[]};});
 await withModel(async config=>{await assert.rejects(classifyAct(config,{type:'Despacho',body:exact},{claimant:'André',defendant:'Casa'}),/após uma nova tentativa/);},()=>'{');
});
test('mesmo protocolo cobre despacho, decisão, sentença, mandado, ordem incorporada e tarefa indisponível',async()=>{
 const cases=[
  {type:'Despacho',body:exact,outcome:base,plan:{instructions:[step('requests')],unhandled:[]}},
  {type:'Decisão interlocutória',body:'Vistos. Não concedo a medida liminar. Concedo a gratuidade da justiça.',outcome:{movements:[{code:'liminar_denied',recipient:'Autora',evidenceId:'T1'},{code:'fees_granted',recipient:'Autora',evidenceId:'T1'}],diligences:[]},plan:{instructions:[],unhandled:[]}},
  {type:'Sentença',body:'Julgo parcialmente procedente o pedido. Intimem-se.',outcome:{movements:[{code:'claim_partial',recipient:null,evidenceId:'T1'}],diligences:[]},plan:{instructions:[step('notify','T1',['Autora','Réu'])],unhandled:[]}},
  {type:'Despacho',body:'Expeça-se mandado de citação por oficial de justiça ao réu.',outcome:{movements:[],diligences:[{kind:'citation',recipient:'Réu',target:'Réu',evidenceId:'T1'}]},plan:{instructions:[],unhandled:[]}},
  {type:'Despacho',body:'Vistos. Cumpra-se o evento 18. I.C.',outcome:base,plan:{instructions:[step('triage','T2',[])],unhandled:[]}},
  {type:'Despacho',body:'Vistos. Expeça-se carta rogatória ao exterior.',outcome:base,plan:{instructions:[],unhandled:[{evidenceId:'T1',reason:'Rotina ainda indisponível.'}]}}
 ];let current;
 await withModel(async config=>{for(const c of cases){current=c;const r=await classifyAct(config,c,{claimant:'André',defendant:'Casa'},{stage:'reply'},history,25);for(const list of [r.movements,r.diligences,r.instructions,r.unhandled])for(const row of list)assert.ok([c.body,history[0].body].some(text=>text.includes(row.evidence)));}},q=>{const name=q.response_format.json_schema.name;return name==='leitura_historico_judicial'?{'18':'lido'}:name==='movimentos_do_ato'?current.outcome:current.plan;});
});
