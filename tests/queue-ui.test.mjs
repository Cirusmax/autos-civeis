import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {setImmediate as tick} from 'node:timers/promises';
import {Store} from '../src/store.mjs';

const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const job={caseId:'original',number:'SIM-A',event:3,status:'queued',kind:'classify',position:1};

// Exercise the actual browser controller with in-memory cases and no timers, network or LM.
async function screen(distribution){
  const store=new Store(':memory:');
  const initial=store.view();
  store.close();
  const records={original:{...initial,caseId:'original'},second:{...initial,caseId:'second',revision:8}};
  const queue={queue:[],version:'0'}, requests=[], controls={};
  for(const [,id] of html.matchAll(/ id="([^"]+)"/g)){
    controls[id]={id,classList:{toggle(){}},querySelectorAll:()=>[],addEventListener(){},
      showModal(){this.open=true;},close(){this.open=false;}};
  }
  const clicks=[];
  const document={getElementById:id=>controls[id],querySelectorAll:()=>[],
    querySelector:q=>q==='dialog[open]'&&Object.values(controls).find(c=>c.open),
    addEventListener:(type,fn)=>{if(type==='click')clicks.push(fn);}};
  const clickClose=close=>Promise.all(clicks.map(onClick=>onClick({
    target:{closest:q=>q==='[data-close]'&&{dataset:{close}}}
  })));
  const window={scrollTo(){},scrollY:0,scrollX:0};
  const localStorage={getItem(){},setItem(){}};
  const fetch=async (url,options)=>{
    const [path,id]=url.split('?case=');
    requests.push({path,id,data:options.body&&JSON.parse(options.body)});
    if(path==='/api/cases')return {ok:true,json:()=>distribution};
    if(path==='/api/queue')return {ok:true,json:()=>structuredClone(queue)};
    if(path==='/api/publish'){
      queue.queue=[job];
      queue.version='1';
      records[id]={...records[id],busy:true,analysisPending:{event:3,error:'erro antigo'}};
    }
    const data={...records[id],cases:[],settings:{},queue:queue.queue,queueVersion:queue.version};
    return {ok:true,json:()=>structuredClone(data)};
  };
  const ui=runInNewContext(app+'\n;({openEditor,openCase,saveDraft,publish,pollQueue,acceptState,classificationPanel,distributeCase,eventDetails,advanceCourt,managePower,drawPerformance})',
    {document,window,localStorage,fetch,clearTimeout(){},setTimeout(){}});
  await tick();
  return {ui,controls,requests,records,queue,clickClose};
}

test('protocolo fecha a minuta uma vez, após o rascunho e antes da classificação',async()=>{
  const {ui,controls,requests}=await screen();
  ui.openEditor();
  controls['minute-text'].value='Vistos. Intime-se a parte autora para apresentar o contrato.';
  await Promise.all([ui.saveDraft(),ui.publish(),ui.publish()]);
  assert.deepEqual(requests.filter(r=>r.data).map(r=>r.path),['/api/draft','/api/publish']);
  assert.equal(controls.editor.open,false);
  assert.match(controls.notice.textContent,/protocolado no evento 3/);
  assert.match(controls.view.innerHTML,/Na fila · posição 1/);
  assert.doesNotMatch(controls.view.innerHTML,/erro antigo|Tentar novamente/);
});

test('falha em outro processo aparece na fila sem trocar ou sobrescrever a minuta aberta',async()=>{
  const {ui,controls,requests,queue}=await screen();
  await ui.openCase('second');
  ui.openEditor();
  controls['minute-text'].value='Intime-se o réu para que forneça o contrato.';
  queue.queue=[{...job,status:'failed',error:'LM <indisponível>'}];
  queue.version='2';
  await ui.pollQueue();
  assert.equal(controls.editor.open,true);
  assert.equal(controls['minute-text'].value,'Intime-se o réu para que forneça o contrato.');
  assert.match(controls['queue-summary'].textContent,/1 falha/);
  assert.doesNotMatch(ui.classificationPanel(),/indisponível/);
  await ui.saveDraft();
  assert.equal(requests.at(-1).id,'second');
  assert.equal(requests.at(-1).data.revision,8);
  controls.editor.close();
  controls['queue-toggle'].onclick();
  assert.match(controls['queue-list'].innerHTML,/LM &lt;indisponível&gt;/);
  assert.match(controls['queue-list'].innerHTML,/data-retry="original"/);
});

test('a publicação e o prazo recursal são distinguíveis dos eventos sem efeito',async()=>{
  const {ui,records,controls}=await screen();
  await ui.openCase('original');
  const record=records.original;
  record.events[0].meta.superseded='Movimentação antecipada.';
  record.finalityWait={sentence:3,reason:'Aguardando publicação.',until:'2027-04-08T23:59:59-03:00'};
  ui.acceptState(record);
  assert.match(controls.view.innerHTML,/Aguardando publicação/);
  assert.match(controls.view.innerHTML,/08\/04\/2027/);
  assert.match(controls.view.innerHTML,/Sem efeito/);
  ui.acceptState({...record,archived:true,finality:{sentence:3}});
  assert.match(controls.view.innerHTML,/ARQUIVADO/);
  assert.doesNotMatch(controls.view.innerHTML,/Aguardando publicação/);
});

test('detalhes de um plano retificado identificam a correção e agrupam os trechos repetidos',async()=>{
  const {ui,records}=await screen();
  const record=records.original;
  const [linked,act]=record.events;
  const evidence='Intime-se <réu>.';
  linked.meta={...linked.meta,ref:act.id,superseded:'Movimentação antecipada.'};
  act.meta={...act.meta,evidence,secretaryPlan:[
    {id:'notify',label:'Intimar',recipients:['Réu'],evidence},
    {id:'certifyFinality',roles:['Secretaria'],evidence}
  ]};
  await ui.openCase('original');
  const content=ui.eventDetails(act);
  assert.match(content,/Plano original/);
  assert.match(content,/somente após o encerramento dos prazos e recursos/);
  assert.equal(content.split('Intime-se &lt;réu&gt;.').length,2);
  assert.doesNotMatch(content,/<réu>/);
  assert.match(ui.eventDetails(linked),/Movimentação antecipada/);
});

test('uma distribuição iniciada em segundo plano não desvia o magistrado de outra minuta',async()=>{
  const waiting=Promise.withResolvers();
  const {ui,controls,requests}=await screen(waiting.promise);
  controls['new-case'].showModal();
  const creating=ui.distributeCase();
  assert.equal(controls['continue-working'].hidden,false);
  controls['new-case'].close();
  await ui.openCase('second');
  ui.openEditor();
  controls['minute-text'].value='Intime-se a autora para apresentar réplica.';
  waiting.resolve({id:'original'});
  await creating;
  assert.equal(controls.editor.open,true);
  assert.equal(controls['queue-toggle'].hidden,true);
  assert.equal(controls['minute-text'].value,'Intime-se a autora para apresentar réplica.');
  await ui.saveDraft();
  assert.equal(requests.at(-1).id,'second');
});

test('mudanças em outra fila não interrompem o diálogo atual nem impedem seu fechamento',async()=>{
  const {ui,controls,clickClose,queue}=await screen();
  await ui.openCase('second');
  for(const id of ['reader','settings','calendar','event-detail','help','editor']){
    if(id==='editor')ui.openEditor();
    else controls[id].showModal();
    queue.queue=[{...job,status:'running',kind:'certificate',progress:{done:1,total:4}}];
    queue.version=id;
    await ui.pollQueue();
    assert.equal(controls[id].open,true);
    await clickClose(id);
    assert.equal(controls[id].open,false);
  }
});

test('calendário da Vara é comum ao painel e ao processo e preserva minutas entre atualizações',async()=>{
  const {ui,controls,records,queue,requests}=await screen();
  const c={clock:'2027-02-03T18:00:00Z',waiting:1,blocked:0,advancing:false,nextAt:null};
  records.original.courtClock=c;
  records.original.courtVersion=queue.courtVersion='vara-1';
  ui.acceptState({...records.original,cases:[]});
  assert.match(controls.view.innerHTML,/Calendário da Vara/);
  await ui.openCase('original');
  assert.match(controls.view.innerHTML,/Avançar 5 dias/);
  assert.match(controls.view.innerHTML,/Andamentos das partes/);
  assert.doesNotMatch(controls.view.innerHTML,/data-advance=/);
  controls['court-date']={value:'2027-02-20',reportValidity:()=>true};
  for(const action of ['1','5','date','next'])await ui.advanceCourt(action);
  assert.deepEqual(requests.filter(r=>r.path==='/api/court/advance').map(r=>r.data),
    [{days:1},{days:5},{date:'2027-02-20'},{next:true}]);
  await tick(); // Let the post-advance queue read settle before the next server update.
  ui.openEditor();
  controls['minute-text'].value='Manter este rascunho.';
  c.message='Prazo atualizado.';
  records.original.courtVersion=queue.courtVersion='vara-2';
  await ui.pollQueue();
  assert.match(controls.view.innerHTML,/Prazo atualizado/);
  assert.equal(controls['minute-text'].value,'Manter este rascunho.');
  assert.equal(controls.editor.open,true);
});

test('fila de distribuição priorizada permite repetir sem abrir um processo incompleto',async()=>{
  const {ui,controls,queue}=await screen();
  queue.version='2';
  queue.queue=[{caseId:'new-abc',subject:'Extrato <bancário>',kind:'distribution',priority:4,status:'failed',error:'Indisponível'}];
  await ui.pollQueue();
  controls['queue-toggle'].onclick();
  assert.match(controls['queue-list'].innerHTML,/Prioridade 4/);
  assert.match(controls['queue-list'].innerHTML,/data-retry="new-abc"/);
  assert.doesNotMatch(controls['queue-list'].innerHTML,/data-open-case|<bancário>/);
});

test('gestão do Gemma indica carga e solicita apenas uma operação por botão',async()=>{
  const {ui,controls,records,requests}=await screen();
  const perf={managed:false,loaded:false,model:'Gemma',ramFreeMB:8192,idleMinutes:10,available:true};
  records.original.performance=perf;
  controls.settings.showModal();
  await ui.openCase('original');
  const body=controls['performance-body'];
  assert.match(body.innerHTML,/8 GB/);
  assert.doesNotMatch(body.innerHTML,/data-power="load"/);
  await ui.managePower('managed');
  perf.managed=true;
  await ui.openCase('original');
  assert.match(body.innerHTML,/data-power="load"/);
  await ui.managePower('load');
  perf.loaded=true;
  await ui.openCase('original');
  assert.match(body.innerHTML,/Liberar memória agora/);
  await ui.managePower('unload');
  assert.deepEqual(requests.filter(r=>r.path==='/api/power').map(r=>r.data),
    [{managed:true},{load:true},{unload:true}]);
});
