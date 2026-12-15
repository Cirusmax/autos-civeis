import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.mjs';
import {makeDeepCase,roleFacts} from '../src/deep-cases.mjs';
import {attachmentPlan,withAttachments} from '../src/attachments.mjs';
import {diligenceResponse,prepareDiligence} from '../src/diligences.mjs';
import {classificationSchema,validateClassification} from '../src/movements.mjs';
import {money} from '../src/case-stories.mjs';

const now='2028-01-02T02:50:00.000Z';
const types=['traffic','contract','negative','consumer'];
function request(c,kind,target,order='Oficie-se para prestar informações.'){
 const job={at:'2028-02-11T15:00:00Z',notice:7,order,diligence:{kind,target,evidence:order,recipient:null}};
 const prepared=prepareDiligence(job,c.facts,c.privateData);
 return {prepared,answer:diligenceResponse(prepared,c.facts,c.privateData)};
}
test('distribuições reproduzíveis, autuação pelo dia civil local e diversidade em 100 processos',()=>{
 const cases=Array.from({length:100},(_,i)=>makeDeepCase('random',now,'lote-'+i));
 assert.equal(new Set(cases.map(c=>c.facts.number)).size,100);
 assert.ok(new Set(cases.map(c=>c.facts.claimant)).size>90);
 assert.deepEqual(new Set(cases.map(c=>c.facts.type)),new Set(types));
 for(const t of types){
  const c=makeDeepCase(t,now,'recebido');
  assert.deepEqual(makeDeepCase(t,now,'recebido'),c);
  const f=c.facts;
  assert.equal(f.createdAt,now);
  assert.match(f.number,/^SIM-2028-/);
  assert.equal(f.claimantKind,'Pessoa Física');
  assert.equal(f.defendantKind,t==='traffic'?'Pessoa Física':'Pessoa Jurídica');
  const initial=c.documents[0][3];
  for(const token of [f.claimant,f.defendant,f.courtHeader.claimantCounsel,money(f.value),'01/01/2028'])assert.ok(initial.includes(token),token);
  assert.ok(c.documents.length>=6);
  assert.equal(new Set(c.documents.map(d=>d[0])).size,c.documents.length);
  assert.ok(c.documents.every(d=>d.length===4&&d.every(Boolean)&&d[3].length>=100));
  assert.ok(c.documents.some(d=>d[3].includes(' | ')));
  assert.equal(new Set(c.privateData.characters.map(p=>p.name)).size,7);
  assert.notEqual(f.courtHeader.claimantCounsel,f.courtHeader.defendantCounsel);
 }
});

test('o dossiê não expõe prova futura, defesa, estratégia alheia nem história privada',()=>{
 for(const t of types){
  const c=makeDeepCase(t,now,'sigilo');
  const {facts:f,privateData:p}=c;
  const pub=JSON.stringify([f,c.documents]);
  const claimant=roleFacts(f,p,'Autora'),respondent=roleFacts(f,p,'Réu');
  assert.equal(f.seed,undefined);
  assert.equal(f.dispute.defense,undefined);
  for(const side of ['Autora','Réu']){
   const own=p.roles[side],other=p.roles[side==='Autora'?'Réu':'Autora'];
   const view=side==='Autora'?claimant:respondent;
   assert.ok(view.narrative.includes(own.strategy));
   assert.equal(JSON.stringify(view).includes(other.strategy),false);
   for(const item of [p.truth.summary,p.expert.name,p.witness.testimony,p.characters.find(c=>c.role==='Testemunha').knowledge,other.attachments[0].body]){
    assert.equal(pub.includes(item),false);
    assert.equal(JSON.stringify(view).includes(item),false);
   }
  }
  assert.equal(JSON.stringify(claimant).includes(p.roles.Réu.version),false);
  const defense=attachmentPlan({id:'serve'},'Réu',respondent,now);
  assert.equal(defense.length,3);
  assert.ok(defense[0].body.includes(f.courtHeader.defendantCounsel));
  assert.ok(defense[0].body.includes(f.defendant));
  const filed=withAttachments({body:'Contestação'},defense);
  assert.ok(filed.annexes.every(doc=>filed.body.includes(doc.code)&&doc.body.length>100));
  assert.throws(()=>attachmentPlan({id:'cite'},'Réu',claimant,now),/documentos/);
  assert.equal(attachmentPlan({id:'reply'},'Autora',claimant,now).length,1);
  defense[1].body='mutação externa';
  assert.notEqual(p.roles.Réu.attachments[0].body,defense[1].body);
 }
});

test('câmeras têm seis retornos estáveis, silêncio certificado pela secretaria e esclarecimento do período',()=>{
 const scenarios=new Map();
 for(let i=0;i<100&&scenarios.size<6;i++){
  const c=makeDeepCase('traffic',now,'camera-'+i);
  scenarios.set(c.privateData.evidence.camera.archive,c);
 }
 const expected={available:'positive',inconclusive:'partial',erased:'negative',clarify:'partial',outage:'negative',silent:'silent'};
 assert.equal(scenarios.size,6);
 for(const [archive,c] of scenarios){
  const {issuer,when,time}=c.privateData.evidence.camera;
  const ask=order=>request(c,'letter',issuer,order);
  const query='Oficie-se ao estabelecimento para apresentar imagens das câmeras.';
  const {prepared,answer}=ask(query);
  assert.equal(prepared.outcome,expected[archive]);
  assert.deepEqual(ask(query).answer,answer);
  assert.equal(answer.annexes.length,['available','inconclusive'].includes(archive)?1:0);
  assert.equal(JSON.stringify(prepared).includes('IMAG2'),false);
  if(archive==='silent'){
   assert.equal(answer.author,c.facts.courtHeader.clerk);
   assert.match(answer.title,/ausência de resposta/);
  }
  if(archive==='erased')assert.match(answer.body,/sobrescrito/);
  const clarified=ask(query+' Data de '+when+', às '+time+'.');
  if(archive==='clarify'){
   assert.match(answer.body,/horário/);
   assert.equal(clarified.prepared.outcome,'positive');
   assert.ok(clarified.answer.annexes[0].body.includes(time));
  }else assert.equal(clarified.prepared.outcome,expected[archive]);
  assert.deepEqual(ask(query+' Referência 11/08/2070, às 03:00.').answer.annexes,[]);
 }
});

test('ofícios produzem só o registro pertinente, oitiva e perícia respeitam a pessoa e a fonte',()=>{
 for(const [type,target,code] of [['traffic','Prefeitura','REG2'],['negative','Setor de auditoria','REG2'],['consumer','Assistência técnica','HIST2'],['contract','Plataforma de arquivos','HIST2']]){
  const c=makeDeepCase(type,now,'prova');
  const {answer}=request(c,'letter',target);
  assert.deepEqual(answer.annexes.map(d=>d.code),[code]);
  assert.equal(request(c,'letter','Destino indefinido').prepared.outcome,'negative');
  assert.equal(request(c,'witness','Outra Pessoa').answer.annexes.length,0);
  const statement=request(c,'witness',c.privateData.witness.name);
  assert.equal(statement.answer.code,'TEST1');
  assert.equal(statement.answer.author,c.privateData.witness.name);
  assert.ok(statement.answer.body.includes(c.privateData.characters.find(p=>p.role==='Testemunha').knowledge));
  assert.equal(request(c,'intimation',c.privateData.witness.name).answer.annexes.length,0);
  const expert=request(c,'expert','Perito');
  assert.equal(expert.answer.code,'LAUDO1');
  assert.equal(expert.answer.author,c.privateData.expert.name);
  assert.equal(request(c,'letter','Perito judicial','Oficie-se ao perito para esclarecimentos técnicos.').answer.body,expert.answer.body);
  assert.notEqual(request(c,'letter','Perito judicial','Oficie-se ao perito para informar os honorários.').answer.code,'LAUDO1');
  assert.notEqual(request(c,'inspection','Endereço da parte autora','Faça-se constatação, sem realizar exame técnico.').answer.code,'LAUDO1');
  assert.notEqual(request(c,'inspection','Endereço da parte autora').answer.code,'LAUDO1');
 }
});

test('a prova protegida só aparece na data de juntada e o despacho fica preservado',()=>{
 const c=makeDeepCase('contract',now,'ato');
 const s=new Store(':memory:',c);
 try{
  const body='Vistos. Determino perícia técnica sobre as edições do catálogo da ação.';
  const entry={kind:'expert',target:'Perito judicial',recipient:null,evidence:body};
  for(const kind of ['witness','expert'])assert.ok(classificationSchema.properties.diligences.items.properties.kind.enum.includes(kind));
  const analysis=validateClassification({movements:[],diligences:[entry],instructions:[],unhandled:[]},body);
  s.publish({type:'Decisão interlocutória',body,action:'auto'},{...analysis,status:'complete'});
  const before=s.view(),p=s.raw().pending;
  assert.equal(JSON.stringify(before).includes(c.privateData.expert.name),false);
  assert.deepEqual(s.privateData(),c.privateData);
  assert.equal(s.dueJobs().length,0);
  for(let i=0;i<12&&!s.dueJobs().length;i++)s.advance({next:true});
  const response=diligenceResponse(s.dueJobs()[0],s.facts,s.privateData());
  s.completeDue(p.id,[response],'Secretaria');
  const report=s.transcript().filter(d=>d.code==='LAUDO1');
  assert.equal(report.length,1);
  assert.ok(report[0].body.includes(c.privateData.expert.name));
  assert.equal(s.raw().lastJudicial.body,body);
  assert.equal(s.view().events.filter(e=>e.meta.initialTriage).length,1);
 }finally{s.close();}
});
