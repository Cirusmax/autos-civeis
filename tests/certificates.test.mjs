import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.mjs';
import {makeCase} from '../src/cases.mjs';
import {orderContext} from '../src/order-context.mjs';
import {possibleReactions} from '../src/procedure.mjs';
import {reviewBatches,validateReview,certificateDocument,certificateFacts,quoteCandidates} from '../src/certificates.mjs';
const triage='Vistos. Determino que a secretaria efetue a certidão de triagem. Após, concluso.';
const plan=()=>({status:'complete',model:'teste',movements:[],diligences:[],instructions:[{action:'triage',recipients:[],days:null,when:'now',evidence:'Determino que a secretaria efetue a certidão de triagem.'},{action:'return',recipients:[],days:null,when:'after_previous',evidence:'Após, concluso.'}],unhandled:[]});
function review(s){return reviewBatches(s.transcript()).flatMap(parts=>validateReview({findings:parts.map(p=>({partId:p.partId,quote:p.body.slice(0,80),observation:'Consta o conteúdo identificado neste trecho do documento, sujeito à apreciação do juízo.'}))},parts));}
test('certidão tem documento próprio e conclusão só depois da conferência integral',()=>{
 const s=new Store(':memory:',makeCase('consumer','triage'));s.publish({type:'Despacho',action:'auto',body:triage},plan());const p=s.raw().pending;
 assert.equal(p.jobs[0].role,'Secretaria');assert.equal(p.jobs[0].certificate,true);assert.equal(s.view().canMinute,false);assert.equal(s.view().events[0].meta.kind,'secretary-task');
 assert.throws(()=>s.completeDue(p.id,[{body:'Certifico sem conferência.'}],'Teste'),/certidão conferida/);assert.equal(s.raw().pending.id,p.id);
 const findings=review(s),r=certificateDocument({...p.action,judicialEvent:p.judicialEvent},s.facts,s.raw(),s.view().events,findings,'teste');
 s.completeDue(p.id,[r],'Teste');const e=s.view().events.find(e=>e.meta.kind==='certificate');assert.equal(e.documents[0].code,'CERT1');assert.equal(e.documents[0].author,'Mariana Tavares');assert.equal(e.meta.review.checkedDocuments.length,s.transcript().filter(d=>d.documentId&&d.id<e.id).length);assert.equal(s.view().events[0].description,'Conclusos para Decisão');assert.equal(s.view().canMinute,true);s.close();
});
test('cumpra-se lê ordem anterior, preserva assinatura e não duplica a certidão',()=>{
 const s=new Store(':memory:',makeCase('consumer','refs'));s.publish({type:'Despacho',action:'record',body:triage});const original=s.raw().lastJudicial.id;
 const body=`Vistos. Cumpra-se o evento ${original}. I.C.`;
 s.publish({type:'Despacho',action:'auto',body},{status:'complete',movements:[],diligences:[],instructions:[{action:'return',recipients:[],days:null,when:'now',evidence:`Cumpra-se o evento ${original}.`}],unhandled:[]});
 const latest=s.raw().lastJudicial.id;const meta=JSON.parse(s.db.prepare('SELECT meta FROM events WHERE id=?').get(latest).meta);s.db.prepare('UPDATE events SET meta=? WHERE id=?').run(JSON.stringify({...meta,secretaryPlanVersion:1}),latest);
 assert.equal(orderContext(body,s.transcript(),latest).sources[0].event,original);s.applyClassification(latest,plan());const p=s.raw().pending;assert.equal(p.actionId,'triage');s.completeDue(p.id,[certificateDocument({...p.action,judicialEvent:latest},s.facts,s.raw(),s.view().events,review(s),'teste')],'Teste');const count=s.view().events.length;s.applyClassification(latest,plan());assert.equal(s.view().events.length,count);assert.equal(s.raw().lastJudicial.body,body);assert.equal(s.view().events.filter(e=>e.meta.kind==='certificate').length,1);s.close();
});
test('histórico inclui todos os atos integrais, sem reativação de simples menção',()=>{
 const docs=[{id:3,actor:'Usuário-juiz',title:'Decisão interlocutória',body:'Indefiro a tutela.'},{id:5,actor:'Usuário-juiz',title:'Despacho',body:triage},{id:7,actor:'Usuário-juiz',title:'Sentença',body:'Julgo improcedente o pedido.'}];
 assert.equal(orderContext('Vistos. Relato o evento 5.',docs).sources.length,0);assert.equal(orderContext('Não cumpra o evento 5.',docs).sources.length,0);assert.equal(orderContext('Cumpra-se o evento 5.',docs).sources[0].body,triage);assert.deepEqual(orderContext('Vistos.',docs).history.map(d=>d.body),docs.map(d=>d.body));assert.throws(()=>orderContext('Cumpra-se o evento 99.',docs),/não foi localizado/);assert.throws(()=>orderContext('Cumpra-se o evento 5.',docs,4),/posterior/);
});
test('leitura documental não corta texto longo e rejeita trecho inventado ou documento omitido',()=>{
 const body='Documento para conferência integral. '.repeat(600);const docs=[{id:1,documentId:'long',code:'DOC1',title:'Contrato',body}];const batches=reviewBatches(docs,10000);assert.equal(batches.flat().map(p=>p.body).join(''),body);
 const parts=batches[0];assert.throws(()=>validateReview({findings:[]},parts),/todos/);assert.throws(()=>validateReview({findings:parts.map(p=>({partId:p.partId,quote:'Trecho que não existe nos autos.',observation:'Nenhum problema identificado no documento.'}))},parts),/literal/);
});
test('trechos permitidos preservam espaços especiais e marcação, sem fragmento final impossível de citar',()=>{
 const body='O preço é R$\u00a03.890,00. **INDEFIRO o pedido de tutela de urgência**.\n'.repeat(100).slice(0,6001);
 const parts=reviewBatches([{id:1,documentId:'doc',code:'DOC1',title:'Texto',body}]).flat();assert.equal(parts.map(p=>p.body).join(''),body);assert.ok(parts.every(p=>p.body.length>=12));
 for(const quote of quoteCandidates(body))assert.ok(body.includes(quote));assert.equal(reviewBatches([{documentId:'vazio',body:''}]).length,0);
});
test('trânsito em julgado é impedido sem sentença, com prazo em curso ou com recurso pendente',()=>{
 const state={clock:'2027-04-20T15:00:00Z',holidays:[],incidents:[],stage:'sentenced'};
 const sentence={id:5,meta:{kind:'judicial'},stamp:'2027-01-30T15:00:00Z',documents:[{title:'Sentença',source:'Ato escrito pelo usuário'}]};
 const notices=['Autora','Réu'].map((recipient,i)=>({id:6+i,stamp:'2027-02-01T15:00:00Z',meta:{kind:'intimation',ref:5,recipient,days:15,anchor:'2027-02-01T15:00:00Z',status:'FECHADO'},documents:[]}));
 const action={id:'certifyFinality'};assert.equal(certificateFacts(action,state,[]).allowed,false);assert.equal(certificateFacts(action,{...state,clock:'2027-02-03T15:00:00Z'},[sentence,...notices]).allowed,false);assert.equal(certificateFacts(action,{...state,appeal:{event:10}},[sentence,...notices]).allowed,false);assert.equal(certificateFacts(action,{...state,embargos:{event:10}},[sentence,...notices]).allowed,false);
 // O Carnaval mineiro exclui também 08, 09 e 10/02/2027. O 15º dia útil é 25/02.
 const valid=certificateFacts(action,state,[sentence,...notices]);assert.equal(valid.allowed,true);assert.equal(valid.date,'2027-02-26');assert.equal(certificateFacts(action,state,[sentence,notices[0]]).allowed,false);assert.deepEqual(possibleReactions({...state,finality:{date:valid.date}},{number:'TESTE'}),[]);
 const interrupted=[sentence,...notices.map(n=>({...n,meta:{...n.meta,status:'INTERROMPIDO'}}))];assert.equal(certificateFacts(action,state,interrupted).allowed,false);
});
