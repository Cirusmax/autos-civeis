import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.mjs';
import {makeCase} from '../src/cases.mjs';
import {validateClassification} from '../src/movements.mjs';
import {diligenceResponse} from '../src/diligences.mjs';
import {attachmentPlan,withAttachments} from '../src/attachments.mjs';
import {localResponse} from '../src/procedure.mjs';
const body='Vistos. Indefiro a tutela de urgência à autora. Defiro à autora os benefícios da gratuidade da justiça. Intimem-se.';
const classification={status:'complete',model:'modelo-teste',movements:[{code:'liminar_denied',recipient:'Autora',evidence:'Indefiro a tutela de urgência à autora.'},{code:'fees_granted',recipient:'Autora',evidence:'Defiro à autora os benefícios da gratuidade da justiça.'}],diligences:[]};
function drainOne(s){let n=0;while(!s.dueJobs().length){assert.ok(n++<12);s.advance({next:true});}const p=s.raw().pending;s.completeDue(p.id,s.dueJobs().filter(j=>!j.absent).map(j=>j.diligence?diligenceResponse(j,s.facts):withAttachments(localResponse({...p.action,id:p.action.id==='bailiffDefense'?'cite':p.action.id},j.role,p.order,s.facts,p.variation),attachmentPlan(p.action,j.role,s.facts,s.raw().clock))),'Acervo local');}
test('uma decisão gera movimento principal e complementar no mesmo instante, sem alterar o texto',()=>{
 const s=new Store(':memory:');s.publish({type:'Decisão interlocutória',action:'record',body},classification);
 const main=s.view().events.find(e=>e.meta.kind==='judicial'),extra=s.view().events.find(e=>e.meta.kind==='judicial-complement');assert.equal(main.description,'Não Concedida a Medida Liminar');assert.equal(extra.description,'Concedida a gratuidade da justiça');assert.equal(extra.meta.ref,main.id);assert.equal(extra.stamp,main.stamp);assert.equal(extra.documents.length,0);assert.equal(s.document(main.documents[0].id).body,body);assert.equal(s.raw().lastJudicial.ground,'tutela');s.close();
});
test('rejeita classificação sem trecho literal e resultados contraditórios da mesma matéria',()=>{
 assert.throws(()=>validateClassification({...classification,movements:[{...classification.movements[0],evidence:'Concedo liminar e gratuidade.'}]},body),/trecho/);
 assert.throws(()=>validateClassification({...classification,movements:[classification.movements[0],{code:'liminar_granted',recipient:'Autora',evidence:classification.movements[0].evidence}]},body),/contraditórios/);
 const result=validateClassification({movements:[],diligences:[]},'Antes de apreciar a tutela, intime-se a parte.');assert.equal(result.movements.length,0);
});
test('falha de IA preserva o ato, impede inventar cumprimento e permite retry sem duplicar decisão',()=>{
 const s=new Store(':memory:');s.publish({type:'Decisão interlocutória',action:'record',body},{status:'pending',error:'Sem conexão'});const id=s.raw().analysisPending.event;assert.equal(s.raw().pending,null);assert.equal(s.view().canMinute,false);assert.equal(s.document(s.view().events.find(e=>e.id===id).documents[0].id).body,body);
 s.applyClassification(id,classification);const count=s.view().events.length;s.applyClassification(id,classification);assert.equal(s.view().events.length,count);assert.equal(s.raw().analysisPending,null);s.close();
});
test('ato longo ou IA indisponível pode manter movimento genérico por escolha expressa, sem perder o documento',()=>{
 const s=new Store(':memory:');s.publish({type:'Decisão interlocutória',action:'record',body},{status:'pending',error:'Limite de contexto'});const id=s.raw().analysisPending.event;assert.throws(()=>s.advance({days:1}),/Classifique/);s.applyClassification(id,{status:'complete',manual:true,model:'Genérico',movements:[],diligences:[]});assert.equal(s.raw().analysisPending,null);assert.equal(s.view().events.find(e=>e.id===id).description,'Decisão Interlocutória');s.applyClassification(id,classification);assert.equal(s.view().events.find(e=>e.id===id).description,'Não Concedida a Medida Liminar');s.close();
});
test('classificar ato antigo não repete diligência ou substitui uma pendência atual',()=>{
 const s=new Store(':memory:',makeCase('traffic','historical'));const order='Expeça-se mandado de intimação do réu, por oficial de justiça.';s.publish({type:'Despacho',action:'record',body:order});const id=s.raw().lastJudicial.id;s.publish({type:'Despacho',action:'amend',body:'Vistos. Intime-se a autora para esclarecer os documentos em 15 dias.'});const pending=s.raw().pending.id;
 s.applyClassification(id,{status:'complete',model:'teste',movements:[],diligences:[{kind:'intimation',recipient:'Réu',target:s.facts.defendant,evidence:order}]});assert.equal(s.raw().pending.id,pending);assert.ok(!s.view().events.some(e=>e.description==='Expedição de mandado'));s.close();
});
test('mandado: expedição, recebimento, certidão e conclusão referenciam a ordem, sem antecipar retorno',()=>{
 const s=new Store(':memory:',makeCase('traffic','mandado'));const order='Expeça-se mandado de intimação do réu por oficial de justiça.';
 s.publish({type:'Despacho',action:'record',body:order},{status:'complete',model:'teste',movements:[],diligences:[{kind:'intimation',recipient:'Réu',target:s.facts.defendant,evidence:order}]});
 const p=s.raw().pending;assert.equal(p.actionId,'bailiff');assert.equal(s.view().canMinute,false);const expedition=s.view().events.find(e=>e.description==='Expedição de mandado');assert.equal(expedition.meta.ref,s.raw().lastJudicial.id);assert.ok(s.document(expedition.documents[0].id).body.includes(order));assert.throws(()=>s.completeDue(p.id,[],'Teste'),/Aguarde/);drainOne(s);
 const result=s.view().events.find(e=>e.meta.purpose==='intimation'&&e.documents.some(d=>d.code==='CERT1'));assert.ok(result);assert.equal(result.meta.ref,expedition.id);assert.equal(result.user,'oj0001');assert.ok(s.view().events.some(e=>e.meta.kind==='conclusion'));assert.equal(s.view().canMinute,true);s.close();
});
test('mandado negativo não abre contestação; citação positiva abre prazo a partir da juntada',()=>{
 for(const outcome of ['negative','positive']){const s=new Store(':memory:',makeCase('traffic','citation'));const order='Cite-se o réu por mandado, a ser cumprido por oficial de justiça, para contestar em 15 dias.';
  s.publish({type:'Despacho',action:'record',body:order},{status:'complete',model:'teste',movements:[],diligences:[{kind:'citation',recipient:'Réu',target:s.facts.defendant,evidence:order}]});const v=s.raw();v.pending.jobs[0].outcome=outcome;s.save(v);drainOne(s);
  if(outcome==='negative'){assert.equal(s.raw().pending,null);assert.equal(s.raw().stage,'initial');assert.equal(s.view().canMinute,true);}else{assert.equal(s.raw().pending.actionId,'bailiffDefense');assert.ok(!s.view().events.some(e=>e.description==='Expedida/certificada a citação eletrônica'));assert.equal(s.raw().pending.jobs[0].days,15);assert.ok(s.raw().pending.jobs[0].anchor<=s.raw().clock);}
  s.close();}
});
test('ofício usa destinatário próprio, sem encaminhar falsamente ao oficial de justiça',()=>{
 const s=new Store(':memory:',makeCase('consumer','oficio'));const order='Oficie-se à Oficina Ipê para prestar informações sobre o orçamento.';s.publish({type:'Despacho',action:'record',body:order},{status:'complete',model:'teste',movements:[],diligences:[{kind:'letter',recipient:null,target:'Oficina Ipê',evidence:order}]});assert.equal(s.raw().pending.jobs[0].role,'Destinatário do ofício');drainOne(s);assert.ok(s.view().events.some(e=>e.description==='Juntada de resposta ao ofício'));s.close();
});
test('contestação tem procuração e documentos completos do caso; anexos inesperados bloqueiam o lote',()=>{
 for(const type of ['traffic','consumer','contract','negative']){const f=makeCase(type,'annex-'+type).facts;const plan=attachmentPlan({id:'cite'},'Réu',f,'2027-02-10T15:00:00Z');assert.equal(plan.length,3);for(const d of plan){assert.ok(d.body.length>100);assert.ok(d.code);assert.ok(d.author);}const r=withAttachments({body:'Defesa completa da parte ré.',annexes:[]},plan);assert.equal(r.annexes.length,3);for(const d of plan)assert.ok(r.body.includes(d.code));assert.throws(()=>withAttachments({body:'Defesa.',annexes:[{title:'Laudo não previsto',body:'x'}]},plan),/fora do conjunto/);}
});
test('complementação de defesa já juntada preserva o corpo anterior e é idempotente',()=>{
 const s=new Store(':memory:',makeCase('consumer','old-defense'));const oldBody='Contestação anterior preservada integralmente, sem anexos de suporte.';const id=s.addEvent('CONTESTAÇÃO','Réu','LM Studio',[{title:'Contestação',body:oldBody}],{kind:'petition'});const doc=s.document(s.view().events.find(e=>e.id===id).documents[0].id);s.completeAttachments(id);const count=s.view().events.length;s.completeAttachments(id);assert.equal(s.view().events.length,count);assert.equal(s.document(doc.id).body,oldBody);const joined=s.view().events.find(e=>e.meta.kind==='annex-completion');assert.equal(joined.meta.ref,id);assert.equal(joined.documents.length,4);s.close();
});
