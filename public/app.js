let state, view='home', currentDocument, saveTimer, editorRevision;
let caseId=localStorage.getItem('autos-case')||'original';
let stateRequest=0, switching=false, saving=Promise.resolve(), editorLocked=false;
let preparingCase=false, distributionError='', movingClock=false, powerBusy=false;
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=d=>new Date(d).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
async function api(path,data,target=caseId){
  const r=await fetch('/api/'+path+(path.includes('?')?'&':'?')+'case='+encodeURIComponent(target),
    data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result=await r.json();
  if(!r.ok)throw new Error(result.error||'Falha na operação.');
  return result;
}
const currentJob=()=>state.queue?.find(job=>job.caseId===caseId);
const activeJob=()=>['running','queued'].includes(currentJob()?.status);
const jobNames={classify:'Análise do pronunciamento',certificate:'Elaboração de certidão',continue:'Juntada de manifestações',distribution:'Distribuição de processo'};
const priorityNames=['','Atos judiciais','Urgências e certidões','Manifestações','Distribuições'];
function priority(job){
  return priorityNames[job.priority]?'Prioridade '+job.priority+' · '+priorityNames[job.priority]:'';
}
function jobStatus(job){
  if(job.status==='failed')return 'Cumprimento pendente';
  if(job.status==='queued')return 'Na fila'+(job.position?' · posição '+job.position:'');
  const p=job.progress, total=p?.total??p?.totalParts, done=p?.done??p?.checkedParts;
  return 'Em andamento'+(total&&Number.isFinite(done)?' · '+done+' de '+total:'');
}
function queueRow(job){
  const failed=job.status==='failed';
  const process=job.kind==='distribution'?esc(job.subject||'Novo processo'):
    '<a href="#processo" data-open-case="'+esc(job.caseId)+'">'+esc(job.number)+'</a>';
  return `<tr><td>${process}${job.event?'<br>Evento '+esc(job.event):''}</td>
    <td>${esc(jobNames[job.kind]||'Cumprimento')}<br><small>${esc(priority(job))}</small></td>
    <td class="${failed?'queue-error':''}"><strong>${esc(jobStatus(job))}</strong>
    ${failed?'<br>'+esc(job.error)+'<br><button data-retry="'+esc(job.caseId)+'">Tentar novamente</button>':''}</td></tr>`;
}
function drawQueue(){
  const jobs=state.queue||[], failed=jobs.filter(j=>j.status==='failed').length+Number(!!distributionError);
  const count=jobs.length+Number(preparingCase||!!distributionError);
  const toggle=$('queue-toggle');
  toggle.hidden=!count;
  toggle.classList.toggle('needs-review',!!failed);
  const summary='Fila da secretaria · '+count+(failed?' · '+failed+(failed===1?' falha':' falhas'):'');
  if($('queue-summary').textContent!==summary)$('queue-summary').textContent=summary;
  if($('queue-dialog').open){
    const retry=document.activeElement?.dataset?.retry;
    const distribution=preparingCase?'<p>Distribuição de novo processo · Preparando a inicial e os documentos.</p>':
      distributionError?'<p class="queue-error">Distribuição pendente · '+esc(distributionError)+' <button data-new-case>Rever distribuição</button></p>':'';
    $('queue-list').innerHTML=distribution+(jobs.length?'<table><thead><tr><th>Processo</th><th>Providência</th><th>Situação</th></tr></thead><tbody>'+jobs.map(queueRow).join('')+'</tbody></table>':count?'':'<p>Não há tarefas na fila.</p>');
    if(retry)[...$('queue-list').querySelectorAll('[data-retry]')].find(b=>b.dataset.retry===retry)?.focus({preventScroll:true});
  }
}
$('queue-toggle').onclick=()=>{$('queue-error').hidden=true;$('queue-dialog').showModal();drawQueue();};
function acceptState(result,preserve=false,background=false){
  // A job in another case should not even replace the current screen's DOM.
  const unrelated=background&&view!=='home'&&!currentJob()&&!result.queue?.some(j=>j.caseId===caseId)
    &&state.revision===result.revision&&state.clock===result.clock&&state.busy===result.busy&&state.courtVersion===result.courtVersion;
  ++stateRequest;
  state=result;
  drawQueue();
  if($('settings').open)drawPerformance();
  if(!unrelated)render(preserve);
}
async function refresh(preserve=true,background=false){
  if(switching)return;
  const token=++stateRequest, requested=caseId;
  const result=await api('state');
  if(token===stateRequest&&requested===caseId)acceptState(result,preserve,background);
}
async function openCase(id){
  // Switch only when the new record has arrived. Until then actions belong to the visible case.
  if(switching||$('editor').open)return;
  const token=++stateRequest;
  switching=true;
  try{
    const result=await api('state',undefined,id);
    if(token!==stateRequest||$('editor').open)return;
    if($('queue-dialog').open)$('queue-dialog').close();
    caseId=id;
    localStorage.setItem('autos-case',id);
    view='case';
    acceptState(result);
    window.scrollTo(0,0);
  }finally{switching=false;}
}
async function submitJob(path,data,target=caseId){
  const result=await api(path,data,target);
  if(switching)return result;
  if(result.caseId===caseId&&result.cases)acceptState(result,true);
  else await refresh();
  return result;
}
// Only request a full record when the queue changes. Ignore delayed reads from another
// case or from an earlier version of the current screen.
let polling=false, pollTimer, offline=false;
async function pollQueue(){
  if(polling)return;
  const token=stateRequest;
  polling=true;
  try{
    if(!state||switching||document.hidden)return;
    const {queue,version,courtVersion}=await api('queue');
    if(token!==stateRequest)return;
    if(version!==state.queueVersion||courtVersion!==state.courtVersion){
      const old=state.queue||[];
      const changed=queue.filter(j=>j.status==='failed'&&!old.some(p=>p.caseId===j.caseId&&p.status==='failed'));
      // Progress alone should never rebuild the event table, filters or editor.
      const structure=items=>JSON.stringify(items.map(({progress,...entry})=>entry));
      if(courtVersion===state.courtVersion&&queue.length&&structure(queue)===structure(old)){
        state.queue=queue;
        state.queueVersion=version;
        drawQueue();
        if($('job-progress')&&currentJob())$('job-progress').textContent=jobStatus(currentJob());
        for(const cell of document.querySelectorAll('[data-queue-status]')){
          const job=queue.find(j=>j.caseId===cell.dataset.queueStatus);
          if(job)cell.textContent=jobStatus(job);
        }
      }else await refresh(true,true);
      if(changed.length&&!document.querySelector('dialog[open]')){
        notice('Pendência na secretaria · '+changed.map(j=>j.number||j.subject||'Novo processo').join(', ')+'. Consulte a fila para tentar novamente.',true);
      }
    }
    if(offline){offline=false;notice('Conexão com a secretaria restabelecida.');}
  }catch{
    if(!offline){offline=true;notice('Sem conexão com a fila da secretaria. A atualização será retomada automaticamente.',true);}
  }finally{
    polling=false;
    clearTimeout(pollTimer);
    pollTimer=setTimeout(pollQueue,state?.courtClock?.advancing||state?.queue?.some(j=>j.status!=='failed')?1200:5000);
  }
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollQueue();});
function notice(text,error=false){$('notice').textContent=text;$('notice').classList.toggle('error',error);$('notice').hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>$('notice').hidden=true,error?15000:5000);}
function protect(fn){
  return async(...args)=>{
    const dialog=document.querySelector('dialog[open]');
    try{await fn(...args);}
    catch(e){
      const area={editor:'save-state',settings:'connection-status',calendar:'calendar-status','queue-dialog':'queue-error','event-detail':'event-error'}[dialog?.id];
      if(dialog?.open&&area){
        $(area).hidden=false;
        $(area).textContent=e.message;
      }else notice(e.message,true);
    }
  };
}
function docs(){return state.events.flatMap(e=>e.documents.map(d=>({...d,event:e.id})));}
function workStatus(row){
  const job=state.queue?.find(j=>j.caseId===row.id);
  if(job)return '<span data-queue-status="'+esc(row.id)+'" class="'+(job.status==='failed'?'queue-error':'')+'">'+esc(jobStatus(job))+'</span>';
  if(row.due)return 'Manifestação disponível';
  if(row.pending)return 'Aguardando cumprimento';
  if(row.appealUntil)return 'Prazo até '+esc(new Date(row.appealUntil).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}));
  if(row.draft)return 'Minuta salva';
  return '—';
}
function workTable(filter='',query=''){
  const jobs=new Set((state.queue||[]).map(j=>j.caseId));
  const rows=state.cases.filter(r=>{
    if(filter==='ready'&&!r.canMinute||filter==='draft'&&!r.draft||filter==='secretary'&&!(r.pending||jobs.has(r.id)))return false;
    return [r.number,r.title,r.subject,r.stageLabel].join(' ').toLowerCase().includes(query.toLowerCase().trim());
  });
  return `<table><thead><tr><th>Nº do processo</th><th>Partes</th><th>Classe</th><th>Localizador</th><th>Secretaria</th><th>Ações</th></tr></thead>
    <tbody>${rows.map(r=>`<tr><td><a href="#processo" data-open-case="${esc(r.id)}">${esc(r.number)}</a></td>
      <td>${esc(r.title)}</td><td>${esc(r.class)}<br><small>${esc(r.subject)}</small></td><td>${esc(r.stageLabel)}</td>
      <td>${workStatus(r)}${r.nextAt&&!r.due?'<br><small>Próxima movimentação em '+esc(date(r.nextAt))+'</small>':''}</td>
      <td><button data-open-case="${esc(r.id)}" ${r.canMinute&&!jobs.has(r.id)?'data-edit-case':''}>
        ${r.canMinute&&!jobs.has(r.id)?r.draft?'Editar minuta':'Minutar':'Consultar'}</button></td></tr>`).join('')||'<tr><td colspan="6" class="empty">Nenhum processo neste filtro.</td></tr>'}</tbody></table>`;
}
function home(){
  const rows=state.cases;
  return `<h1>Painel do Magistrado</h1>
    <div class="page-tools"><span>Juiz de Direito: ${esc(state.facts.courtHeader.judge)}</span><button class="primary" data-new-case>Novo processo</button></div>
    ${courtPanel()}
    <div class="panel-grid"><section class="panel"><h2>Conclusos / Localizadores</h2>
      <div class="panel-body"><table><thead><tr><th>Tipo</th><th>Quantidade</th></tr></thead><tbody>
      <tr><td>Processos do gabinete</td><td>${rows.length}</td></tr>
      <tr><td>Conclusos para minutar</td><td>${rows.filter(r=>r.canMinute).length}</td></tr>
      <tr><td>Providências aguardando cumprimento</td><td>${rows.filter(r=>r.pending||state.queue?.some(j=>j.caseId===r.id)).length}</td></tr>
      <tr><td>Minutas em elaboração</td><td>${rows.filter(r=>r.draft).length}</td></tr>
      <tr><td>Remetidos ao Tribunal</td><td>${rows.filter(r=>r.stage==='onAppeal').length}</td></tr>
      </tbody></table></div></section>
      <section class="panel red"><h2>Processo em consulta</h2><div class="panel-body">
        <p>${esc(state.facts.number)} · ${esc(state.facts.title)}</p>
        <p>${esc(state.stageLabel)}</p><p>Data dos autos: ${esc(date(state.clock))}</p>
        <button data-go="case">Abrir processo</button>
      </div></section></div>
    <section class="panel green work-case"><h2>Área de trabalho</h2><div class="panel-body">
      <div class="work-filters">
        <select id="work-filter" aria-label="Filtrar processos"><option value="">Todos os processos</option><option value="ready">Conclusos para minutar</option><option value="draft">Minutas em elaboração</option><option value="secretary">Aguardando cumprimento</option></select>
        <input id="work-search" type="search" placeholder="Nº, parte ou assunto" aria-label="Pesquisar processos">
      </div><div id="work-table">${workTable()}</div>
    </div></section><p class="footnote">Ambiente de treinamento · Autos Cíveis</p>`;
}
function cover(){const f=state.facts;return `<div class="case-cover"><label>Nº do processo<strong>${esc(f.number)}</strong></label><label>Classe da ação<strong>${esc(f.class)}</strong></label><label>Competência<strong>Cível · procedimento comum</strong></label><label>Data de autuação<strong>${esc(date(f.createdAt||'2026-12-15T12:00:00Z'))}</strong></label><label>Situação<strong>${state.archived?'ARQUIVADO':state.finality?'TRÂNSITO EM JULGADO':state.stage==='sentenced'?'SENTENCIADO':'MOVIMENTO'}</strong></label><label class="wide">Órgão Julgador<strong>${esc(f.court)}</strong></label><label>Juiz(a)<strong>${esc(state.facts.courtHeader.judge.toUpperCase())}</strong></label><label>Valor da causa<strong>${money(f.value)}</strong></label><label>Localizador<strong>${state.archived?'Arquivado':state.finality?'Trânsito em julgado':esc(state.stageLabel)}</strong></label></div>`;}
function pending(){
  const p=state.pending;
  if(!p)return '';
  const remaining=p.jobs.filter(j=>!j.done), due=remaining.filter(j=>j.at<=state.clock);
  const secretary=due.length&&due.every(j=>j.certificate);
  const job=currentJob(), explicit=job?.status==='failed'&&job.kind!=='continue';
  const items=remaining.map(j=>esc(j.role)+' · '+esc(j.doc)+(j.days?' · prazo de '+j.days+' dias úteis':j.certificate?'':' · aguardando retorno da diligência'));
  return `<div class="pending-box"><p><strong>${esc(p.action.label)}</strong><br>${items.join('<br>')}</p>
    ${p.secretaryError&&!job?'<p role="alert"><b>Certidão pendente</b><br>'+esc(p.secretaryError)+'</p>':''}
    ${activeJob()||explicit?'':`<select id="run-mode" ${secretary?'hidden':''} aria-label="Origem das manifestações">
    <option value="lmstudio" ${state.settings.model?'selected':''}>LM Studio</option>
    <option value="script" ${!state.settings.model?'selected':''}>Acervo local</option></select>
    <button id="continue" class="primary" ${!due.length||state.busy||state.analysisPending?'disabled':''}>${due.length?(secretary?'Juntar certidão':'Juntar manifestações desta data'):'Aguardando passagem do tempo'}</button>`}
  </div>`;
}
function events(search=''){
  const rows=state.events.filter(e=>(e.description+' '+e.actorName+' '+e.user+' '+(e.meta?.superseded?'sem efeito ':'')+e.documents.map(d=>d.code+' '+d.title).join(' ')).toLowerCase().includes(search.toLowerCase()));
  return '<table class="events"><colgroup><col class="col-event"><col class="col-date"><col class="col-description"><col class="col-user"><col class="col-documents"></colgroup><thead><tr><th>Evento</th><th>Data/Hora</th><th>Descrição</th><th>Usuário</th><th>Documentos</th></tr></thead><tbody>'+rows.map(e=>{
    const m=e.meta||{},kind=m.kind||(e.id===1?'distribution':e.party?'petition':'registry');const party=m.recipient==='Réu'?'defendant':m.recipient==='Autora'?'claimant':e.party;
    const person=party==='claimant'?state.facts.claimant:party==='defendant'?state.facts.defendant:null;
    const ref=m.ref?(kind==='judicial-complement'?' - Complementar ao evento nº ':' - Refer. ao Evento: ')+'<a class="event-ref" href="#evento-'+m.ref+'" data-jump="'+m.ref+'">'+m.ref+'</a>':'';
    const recipient=person?'<div class="event-recipient"><b class="'+(party==='defendant'?'defendant':'claimant')+'">'+(party==='defendant'?'RÉU':'AUTOR')+'</b> - '+esc(person.toUpperCase())+'</div>':'';
    const deadline=kind==='intimation'?'<div class="event-deadline">'+(m.days?'Prazo: '+m.days+' dias ':'')+'Status: '+esc(m.status||'ABERTO')+(m.closedBy?' (<a class="event-ref" data-jump="'+m.closedBy+'" href="#evento-'+m.closedBy+'">'+m.closedBy+' - '+esc(m.closedLabel||'PETIÇÃO')+'</a>)':'')+'</div>'+(e.deadline?'<div>Data inicial da contagem do prazo: '+e.deadline.start.split('-').reverse().join('/')+' 00:00:00</div><div>Data final: '+e.deadline.end.split('-').reverse().join('/')+' 23:59:59</div>':''):'';
    const actorColor=e.party==='defendant'?'defendant':e.party==='claimant'?'claimant':'registry';
    const documents=e.documents.map(d=>'<a class="doc-link" href="/documento/'+esc(d.id)+'" target="_blank" rel="noopener" title="'+esc(d.title)+'">'+esc(d.code)+'</a>').join(' ');
    const tools=e.documents.length?'<div class="event-doc-tools"><a class="row-icon" href="/api/event/'+e.id+'/pdf?case='+encodeURIComponent(caseId)+'" download title="Baixar documentos deste evento" aria-label="Baixar documentos do evento '+e.id+'">⤓</a><button class="row-icon" data-copy="'+e.id+'" title="Copiar referência do evento" aria-label="Copiar referência do evento '+e.id+'">⧉</button></div>':'';
    return '<tr id="evento-'+e.id+'"><td class="event-number">'+e.id+'<button class="event-inspect" data-event="'+e.id+'" title="Detalhes do evento" aria-label="Detalhes do evento '+e.id+'">⌕</button></td><td class="event-clock">'+esc(date(e.stamp).replace(',',''))+'</td><td class="event-text '+(kind==='intimation'?'intimation':'')+'">'+(m.superseded?'<span class="superseded" title="'+esc(m.superseded)+'">Sem efeito</span> ':'')+'<span class="event-name '+(kind==='petition'?'highlight '+actorColor:kind==='distribution'?'claimant':'registry')+'">'+esc(e.description)+'</span>'+ref+recipient+deadline+'</td><td><a class="event-user '+actorColor+'" data-event="'+e.id+'" href="#evento-'+e.id+'" title="'+esc(e.actorName)+'">'+esc(e.user)+'</a></td><td class="event-documents">'+documents+tools+'</td></tr>';
  }).join('')+'</tbody></table>';
}
function casePage(search){return `<h1>Consulta Processual - Detalhes do Processo</h1><div class="page-tools"><span class="status-label">Juízo 100% Digital</span><div class="right"><a class="primary button-link" href="/api/export?case=${encodeURIComponent(caseId)}" download><button class="primary">Download dos autos (JSON)</button></a><button data-go="home">Voltar</button></div></div>${cover()}${clockPanel()}${classificationPanel()}<fieldset><legend>Lembretes</legend><span class="hint">${esc(state.stageLabel)} · ${esc(state.facts.subject)}.</span></fieldset><details><summary>Assuntos</summary><p>${esc(state.facts.subject)}</p></details><fieldset><legend>Partes e Representantes</legend><table class="parties"><thead><tr><th>AUTOR</th><th>RÉU</th></tr></thead><tbody><tr><td><span class="party-tag">${esc(state.facts.claimant.toUpperCase())}</span> &nbsp; ${esc(state.facts.claimantKind||'Pessoa Física')}<span class="lawyer">${esc(state.facts.courtHeader.claimantCounsel?.toUpperCase())}</span></td><td><span class="party-tag defendant">${esc(state.facts.defendant.toUpperCase())}</span> &nbsp; ${esc(state.facts.defendantKind||'Pessoa Física')}<span class="lawyer">${esc(state.facts.courtHeader.defendantCounsel?.toUpperCase())}</span></td></tr></tbody></table></fieldset><details><summary>Informações Adicionais</summary><p>Procedimento comum cível · Processo inteiramente simulado · Sem vínculo com tribunal · Sem prazo real. As alegações das partes dependem de sua apreciação. Não existe resultado predeterminado para sua sentença.</p></details><fieldset><legend>Minutas</legend><span>${state.draft.body?'Rascunho salvo · '+esc(state.draft.type):'Nenhuma minuta em elaboração.'}</span> &nbsp; <button data-go="editor" ${!state.canMinute||state.busy?'disabled':''}>▧ Nova / editar</button></fieldset><fieldset class="actions"><legend>Ações</legend><button data-go="editor" ${!state.canMinute||state.busy?'disabled':''}>Minutar</button><button data-go="docs">Documentos</button><button data-go="events">Eventos</button><button data-go="settings">Configurar LM Studio</button><button data-go="help">Orientações</button></fieldset>${pending()}<div class="event-toolbar"><span>${state.events.length} eventos</span><input id="event-search" placeholder="Pesquisar nos eventos" aria-label="Pesquisar nos eventos"></div><fieldset id="events-section"><legend>Eventos</legend><div id="events-table">${events(search)}</div></fieldset><p class="footnote"></p>`;}
function documentPage(){return `<h1>Documentos do Processo</h1><div class="page-tools"><span>${esc(state.facts.number)}</span><button data-go="case">Voltar ao processo</button></div><fieldset><legend>Peças e anexos</legend><div class="document-list">${docs().map(d=>`<button data-doc="${esc(d.id)}">▧ ${esc(d.code)} · ${esc(d.title)}<small>Evento ${d.event} · ${esc(d.author)}</small></button>`).join('')}</div></fieldset>`;}
function render(preserve=false){
  const search=preserve?$('event-search')?.value||'':'';
  const position=window.scrollY;
  const anchor=preserve&&[...document.querySelectorAll('.events tbody tr')].find(row=>{
    const rect=row.getBoundingClientRect();
    return rect.top<65&&rect.bottom>=48;
  });
  const top=anchor?anchor.getBoundingClientRect().top:0;
  const inputs=preserve?['event-search','run-mode','advance-days','work-filter','work-search','court-date'].map($).filter(Boolean):[];
  const focus=inputs.find(el=>el===document.activeElement);
  const opened=preserve?[...$('view').querySelectorAll('details[open]')].map(el=>el.querySelector('summary').textContent):[];
  $('view').innerHTML=view==='home'?home():view==='docs'?documentPage():casePage(search);
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('selected',b.dataset.nav===view));
  if($('event-search'))$('event-search').oninput=e=>$('events-table').innerHTML=events(e.target.value);
  if($('continue'))$('continue').onclick=protect(run);
  function filterWork(){ $('work-table').innerHTML=workTable($('work-filter').value,$('work-search').value); }
  if($('work-filter')){
    $('work-filter').onchange=filterWork;
    $('work-search').oninput=filterWork;
  }
  if(!preserve)return;
  for(const input of inputs)if($(input.id))$(input.id).value=input.value;
  if($('work-filter')&&($('work-filter').value||$('work-search').value))filterWork();
  for(const d of $('view').querySelectorAll('details'))if(opened.includes(d.querySelector('summary').textContent))d.open=true;
  if(focus&&$(focus.id)){
    $(focus.id).focus({preventScroll:true});
    if(focus.id==='event-search'||focus.id==='work-search')$(focus.id).setSelectionRange(focus.selectionStart,focus.selectionEnd);
  }
  const retained=anchor&&$(anchor.id);
  window.scrollTo(window.scrollX,retained?window.scrollY+retained.getBoundingClientRect().top-top:position);
}
function navigate(where){if(['editor','settings','help'].includes(where)){if(where==='editor')openEditor();else if(where==='settings')openSettings();else $('help').showModal();return;}view=where==='events'?'case':where;render();if(where==='events')$('events-section').scrollIntoView({behavior:'smooth'});else window.scrollTo(0,0);}
function openEditor(){if(!state||switching)return;if(state.busy||activeJob())return notice('A secretaria está trabalhando neste processo. Acompanhe a fila na barra superior.');if(state.analysisPending)return notice('O ato está salvo e aguarda classificação. Consulte a pendência na secretaria.',true);if(state.pending)return notice('Cumpra a providência pendente antes de lançar outro ato.',true);if(!state.canMinute)return notice(state.registryStatus||'Os autos não estão disponíveis para minuta.',true);if(!state.actions.length)return notice('Não há pronunciamento disponível nesta etapa. Consulte os andamentos das partes.',true);editorRevision=state.revision;$('download-draft').hidden=true;$('minute-type').value=state.draft.type;$('minute-action').value='auto';$('minute-text').value=state.draft.body;$('save-state').textContent='';$('appeal-ground').innerHTML=state.appealGrounds.map(g=>'<option value="'+g.id+'">'+esc(g.label)+'</option>').join('');$('appeal-ground').value=state.draft.ground||'none';$('ground-reason').value=state.draft.groundReason||'';actionHint();minuteHeader();$('editor').showModal();}
function actionHint(){
  const size=$('minute-text').value.length;
  $('action-hint').textContent=size>60000?'A minuta excede o limite de 60.000 caracteres. Reduza o texto para salvar ou assinar.':
   !state.settings?.model?'Sem modelo selecionado. O protocolo será salvo e a análise ficará pendente até configurar o LM Studio.':
   size>9000?'Minuta extensa. Se o contexto do modelo for insuficiente, a fila permitirá repetir a análise sem assinar novamente.':
   'Indique no texto os destinatários, as providências, os prazos e quando os autos devem voltar ao gabinete.';
}
const draft=()=>({revision:editorRevision,type:$('minute-type').value,action:'auto',body:$('minute-text').value,ground:$('minute-type').value==='Decisão interlocutória'?$('appeal-ground').value:'none',groundReason:$('ground-reason').value});
function saveDraft(){
  clearTimeout(saveTimer);
  const target=caseId, snapshot=draft();
  // Serialize autosaves so an older write cannot restore a draft after signing.
  const task=saving.then(()=>api('draft',snapshot,target));
  saving=task.catch(()=>{});
  return task.then(()=>{
    if(target===caseId&&editorRevision===snapshot.revision){
      state.draft=snapshot;
      $('download-draft').hidden=true;
      if(!editorLocked&&JSON.stringify(snapshot)===JSON.stringify(draft()))$('save-state').textContent='Minuta salva neste computador';
    }
  }).catch(error=>{
    $('save-state').textContent=error.message;
    $('download-draft').hidden=false;
    throw error;
  });
}
function lockEditor(locked){
  editorLocked=locked;
  $('minute-form').querySelectorAll('button,select,input,textarea').forEach(el=>el.disabled=locked);
}
async function closeEditor(){
  if(editorLocked)return;
  lockEditor(true);
  try{await saveDraft();$('editor').close();render(true);}
  finally{lockEditor(false);}
}
async function publish(){
  if(editorLocked)return;
  clearTimeout(saveTimer);
  lockEditor(true);
  $('save-state').textContent='Protocolando…';
  try{
    const act=draft();
    await saving;
    const result=await api('publish',act);
    $('editor').close();
    view='case';
    acceptState(result);
    window.scrollTo(0,0);
    const event=result.analysisPending?.event||result.lastJudicial?.id;
    notice('Ato assinado e protocolado'+(event?' no evento '+event:'')+'. A secretaria continuará em segundo plano.');
    pollQueue();
  }catch(error){
    $('save-state').textContent=error.message;
    $('download-draft').hidden=false;
    throw error;
  }finally{lockEditor(false);}
}
function drawPerformance(){
  const p=state.performance;
  $('performance').hidden=!p;
  if(!p)return;
  const count=n=>Number.isFinite(n)?n.toLocaleString('pt-BR'):'—';
  const memory=n=>Number.isFinite(n)?(n/1024).toLocaleString('pt-BR',{maximumFractionDigits:1})+' GB':'—';
  const loaded=p.loaded===true?'Carregado':p.loaded===false?'Descarregado':'Estado não informado';
  const action=p.loaded?'unload':'load';
  const busy=powerBusy?'disabled':'';
  const waiting=state.queue?.some(j=>j.status==='running'||j.status==='queued');
  const facts=[
    ['RAM livre',memory(p.ramFreeMB)],['VRAM livre',memory(p.vramFreeMB)],
    ['Contexto',Number.isFinite(p.context)?count(p.context)+' tokens':'—'],
    ['Chamadas',count(p.calls)],['Falhas',count(p.failures)],['Tempo de resposta',Number.isFinite(p.ms)?count(p.ms)+' ms':'—']
  ];
  $('performance-body').innerHTML=`
    <div class="model-name"><strong>${esc(p.model||'Modelo não informado')}</strong> · ${loaded}</div>
    <dl class="model-metrics">${facts.map(([name,value])=>'<div><dt>'+esc(name)+'</dt><dd>'+esc(value)+'</dd></div>').join('')}</dl>
    <strong>Gestão automática de memória · ${p.available===false?'Indisponível':p.managed?'Ativa':'Desativada'}</strong>
    <p class="hint">Com a gestão ativa, o Gemma instalado neste computador é carregado sob demanda e liberado após ${esc(p.idleMinutes||10)} minutos sem uso. Os demais modelos ficam sob seu controle.</p>
    <div class="model-actions">
      <button type="button" data-power="managed" ${busy||p.available===false?'disabled':''}>${p.managed?'Desativar':'Ativar'} gestão automática</button>
      ${p.managed&&typeof p.loaded==='boolean'?'<button type="button" data-power="'+action+'" '+(powerBusy||waiting?'disabled':'')+'>'+(p.loaded?'Liberar memória agora':'Carregar Gemma')+'</button>':''}
      <button type="button" data-power="refresh" ${busy}>Atualizar</button>
    </div>${waiting?'<small>Aguarde a conclusão da fila para carregar ou liberar o modelo.</small>':''}`;
}
async function managePower(action){
  if(powerBusy||!state.performance||!['load','unload','managed','refresh'].includes(action))return;
  powerBusy=true;
  $('power-status').textContent=action==='load'?'Carregando Gemma…':'Atualizando estado do modelo…';
  drawPerformance();
  try{
    if(action!=='refresh'){
      const body=action==='managed'?{managed:!state.performance.managed}:{[action]:true};
      await submitJob('power',body);
    }
    await refresh(true,true);
    $('power-status').textContent='Informações atualizadas.';
    if(['load','unload'].includes(action)&&state.performance?.loaded!==(action==='load')){
      $('power-status').textContent='Solicitação enviada. Aguarde a atualização do LM Studio.';
      setTimeout(()=>{if($('settings').open)protect(async()=>{await refresh(true,true);$('power-status').textContent='';})();},2500);
    }
  }catch(error){
    $('power-status').textContent=error.message;
  }finally{
    powerBusy=false;
    drawPerformance();
  }
}
function openSettings(){
  $('base-url').value=state.settings.baseUrl;
  $('model-id').value=state.settings.model;
  $('lm-token').value='';
  $('connection-status').textContent='';
  $('power-status').textContent='';
  drawPerformance();
  $('settings').showModal();
  protect(async()=>{
    await refresh(true,true);
    if(state.performance?.available&&state.performance.loaded===null)setTimeout(()=>{
      if($('settings').open)protect(async()=>refresh(true,true))();
    },1800);
  })();
}
async function saveSettings(){await api('settings',{baseUrl:$('base-url').value,model:$('model-id').value,...($('lm-token').value?{token:$('lm-token').value}:{})});state.settings={baseUrl:$('base-url').value,model:$('model-id').value};}
async function openDocument(id){
  const d=docs().find(doc=>doc.id===id);
  if(!d)throw new Error('Documento não localizado neste processo.');
  currentDocument=d;
  $('document-title').textContent='Evento '+d.event+' · '+d.code+' · '+d.title;
  $('document-source').textContent=d.author;
  $('document-paper').src='/documento/'+encodeURIComponent(id)+'#leitor';
  $('document-paper').hidden=false;
  $('pdf-frame').hidden=true;
  $('pdf-frame').src='about:blank';
  $('download-pdf').href='/api/document/'+encodeURIComponent(id)+'?format=pdf';
  $('reader').showModal();
}
async function run(e){
  const mode=$('run-mode').value, button=e.currentTarget;
  button.disabled=true;
  try{
    const result=await submitJob('continue',{mode});
    notice(result.busy?'Providências encaminhadas à fila da secretaria.':'Providências desta data juntadas aos eventos.');
    pollQueue();
  }finally{button.disabled=false;}
}
document.addEventListener('click',protect(async e=>{const close=e.target.closest('[data-close]');if(close){if(close.dataset.close==='editor')await closeEditor();else $(close.dataset.close).close();return;}const nav=e.target.closest('[data-nav],[data-go]');if(nav){e.preventDefault();navigate(nav.dataset.nav||nav.dataset.go);return;}const doc=e.target.closest('[data-doc]');if(doc)await openDocument(doc.dataset.doc);}));
$('toggle-menu').onclick=()=>document.body.classList.toggle('compact');
$('menu-search').oninput=e=>document.querySelectorAll('nav button').forEach(b=>b.hidden=!b.textContent.toLowerCase().includes(e.target.value.toLowerCase()));

$('minute-form').oninput=()=>{
  if(editorLocked)return;
  actionHint();
  clearTimeout(saveTimer);
  $('save-state').textContent='Alterações não salvas';
  saveTimer=setTimeout(protect(saveDraft),700);
};
$('save-draft').onclick=protect(saveDraft);
$('download-draft').onclick=()=>{
  if(editorLocked)return;
  clearTimeout(saveTimer);
  const act=draft(), link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([act.type+'\n\n'+act.body],{type:'text/plain;charset=utf-8'}));
  link.href=url;
  link.download='minuta-'+state.facts.number+'.txt';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  $('editor').close();
  protect(refresh)();
};
$('structure').onclick=()=>{if($('minute-text').value.trim())return $('save-state').textContent='A estrutura só é inserida quando a minuta está vazia.';$('minute-text').value=$('minute-type').value==='Sentença'?'Vistos.\n\nI — RELATÓRIO\n\n\nII — FUNDAMENTAÇÃO\n\n\nIII — DISPOSITIVO\n\n':'Vistos.\n\n\n\nIntimem-se.\n';$('minute-text').dispatchEvent(new Event('input',{bubbles:true}));};
$('minute-form').onsubmit=e=>{e.preventDefault();protect(publish)();};
$('settings-form').onsubmit=e=>{e.preventDefault();protect(async()=>{await saveSettings();$('settings').close();await refresh();notice('Configuração local salva.');})();};
$('test-connection').onclick=protect(async()=>{$('connection-status').textContent='Consultando LM Studio…';await saveSettings();try{const data=await api('models');$('model-options').innerHTML=data.models.map(m=>`<option value="${esc(m.id)}">`).join('');if(!$('model-id').value&&data.models.length)$('model-id').value=data.models[0].id;$('connection-status').textContent=data.models.length?`Conexão confirmada · ${data.models.length} modelo(s) encontrado(s). Salve o modelo selecionado.`:'Servidor acessível, mas nenhum modelo disponível.';}catch(e){$('connection-status').textContent='Sem conexão. Inicie o servidor no LM Studio e verifique o endereço e o token.';}});
$('show-text').onclick=()=>{$('document-paper').hidden=false;$('pdf-frame').hidden=true;};
$('show-pdf').onclick=()=>{$('document-paper').hidden=true;$('pdf-frame').hidden=false;$('pdf-frame').src=`/api/document/${currentDocument.id}?format=pdf`;};
$('editor').addEventListener('cancel',e=>{e.preventDefault();protect(closeEditor)();});
protect(async()=>{try{await refresh();}catch(e){if(caseId==='original')throw e;caseId='original';localStorage.setItem('autos-case',caseId);await refresh();}pollQueue();})();


function letterhead(type){const h=state.header;const title=['Despacho','Decisão interlocutória'].includes(type)?'DESPACHO/DECISÃO':type.toUpperCase();return '<div class="court-letterhead"><img class="court-emblem" src="/assets/brasao-mg.png" alt="Brasão de Minas Gerais"><strong>'+esc(h.power)+'<br>'+esc(h.institution)+'<br>'+esc(h.unit)+'</strong><div class="court-address">'+esc(h.address)+'</div></div><section class="court-identification"><b>'+esc(h.process)+'</b><div>AUTOR: '+esc(h.claimant.toUpperCase())+'</div><div>RÉU: '+esc(h.defendant.toUpperCase())+'</div></section><h1 class="court-act-title">'+esc(title)+'</h1>';}
function minuteHeader(){$('appeal-fields').hidden=$('minute-type').value!=='Decisão interlocutória';if(state)$('minute-header').innerHTML=letterhead($('minute-type').value);}
$('minute-type').addEventListener('change',minuteHeader);

document.addEventListener('click',protect(async e=>{
  const copy=e.target.closest('[data-copy]');if(copy){const ev=state.events.find(x=>x.id===Number(copy.dataset.copy));await navigator.clipboard.writeText(state.facts.number+' - Evento '+ev.id+' - '+ev.description);notice('Referência copiada.');return;}
  const jump=e.target.closest('[data-jump]');if(jump){e.preventDefault();const row=$('evento-'+jump.dataset.jump);if(row){row.scrollIntoView({behavior:'smooth',block:'center'});row.classList.add('event-target');setTimeout(()=>row.classList.remove('event-target'),1800);}return;}
  const details=e.target.closest('[data-event]');
  if(details){
    e.preventDefault();
    const ev=state.events.find(x=>x.id===Number(details.dataset.event));
    $('event-error').hidden=true;
    $('event-detail-body').innerHTML=eventDetails(ev);
    $('event-detail').showModal();
  }
}));

function eventDetails(ev){
  const meta=ev.meta;
  const field=(label,text)=>text?'<dt>'+esc(label)+'</dt><dd>'+esc(text)+'</dd>':'';
  const plan=meta.secretaryPlan||[];
  const linked=state.events.filter(e=>e.meta.ref===ev.id&&e.meta.superseded);
  const job=currentJob();
  const acting=job?.event===ev.id&&activeJob();
  const order=plan.map(action=>{
    const recipients=action.recipients?.length?action.recipients:action.roles;
    const name=action.id==='certifyFinality'?'Certificar o trânsito somente após o encerramento dos prazos e recursos':action.doc||action.label;
    const timing=action.when==='after_previous'&&action.id!=='certifyFinality'?'Após a providência anterior':'';
    return [timing,name,recipients?.join(' e '),action.days?action.days+' dias úteis':''].filter(Boolean).join(' · ');
  });
  const excerpts=[...new Set([meta.evidence,...plan.map(a=>a.evidence)].filter(Boolean))];
  const retry=!state.busy&&!meta.superseded&&ev.documents.some(d=>d.source==='Ato escrito pelo usuário')
    &&(meta.classification?.status!=='complete'||meta.classification?.manual);
  return '<dl>'+field('Evento',ev.id+' - '+ev.description)+field('Data e hora',date(ev.stamp))
    +field('Usuário',ev.actorName+' ('+ev.user+')')+field('Origem do registro',ev.source)
    +field('Sem efeito',meta.superseded)
    +field('Cumprimento',acting?jobStatus(job):meta.classification?.manual?'Movimento genérico mantido pelo usuário. As ordens não foram executadas automaticamente.':'')
    +field('Pendência registrada',!acting&&meta.classification?.error)
    +field('Retificação',linked.length?'O plano original contém providências sem efeito. Confira as marcações no histórico dos eventos.':'')
    +(order.length?'<dt>'+(linked.length?'Plano original':'Plano da secretaria')+'</dt><dd>'+order.map(esc).join('<br>')+'</dd>':'')
    +field('Conferência documental',meta.review?.checkedDocuments?.length?meta.review.checkedDocuments.length+' documentos conferidos integralmente.':'')
    +'</dl>'
    +(excerpts.length?'<details><summary>Trechos do pronunciamento</summary>'+excerpts.map(text=>'<p>'+esc(text)+'</p>').join('')+'</details>':'')
    +(retry?'<button class="primary" data-classify="'+ev.id+'">Classificar movimentações deste ato</button>':'')
    +(!state.busy&&!state.finality&&ev.description==='CONTESTAÇÃO'&&ev.documents.length<4?'<button data-complete-attachments="'+ev.id+'">Juntar documentos complementares da defesa</button>':'');
}

function courtPanel(extra=''){
  const c=state.courtClock;
  if(!c)return '';
  const disabled=c.advancing||movingClock?'disabled':'';
  const today=new Date(c.clock).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
  return `<fieldset class="clock-panel court-clock"><legend>Calendário da Vara</legend>
    <div class="court-summary">
      <strong>${esc(date(c.clock))}</strong>
      <span>Conclusos para minutar · <b>${esc(c.waiting)}</b></span>
      <span>Aguardando a secretaria · <b>${esc(c.blocked)}</b></span>
      ${c.nextAt?'<span>Próxima movimentação na Vara em '+esc(date(c.nextAt))+'</span>':''}
    </div>
    <div class="clock-actions">
      <button data-court="1" ${disabled}>Avançar 1 dia</button><button data-court="5" ${disabled}>Avançar 5 dias</button>
      <span class="court-picker"><input id="court-date" type="date" aria-label="Data de destino na Vara" min="${today}" ${disabled}>
      <button data-court="date" ${disabled}>Avançar até a data</button></span>
      <button data-court="next" class="primary" ${disabled}>Próxima pendência judicial</button>
    </div>
    <div class="hint court-note" role="status">${esc(c.message||(c.advancing?'Atualizando os processos da Vara…':'O avanço da data vale para todos os processos desta Vara.'))}</div>
    ${extra}
  </fieldset>`;
}
async function advanceCourt(action){
  if(!state.courtClock||movingClock||state.courtClock.advancing)return;
  const input=$('court-date');
  if(action==='date'&&(!input.value||!input.reportValidity())){
    input.focus();
    return notice('Escolha uma data posterior à data atual da Vara.',true);
  }
  const body=action==='next'?{next:true}:action==='date'?{date:input.value}:{days:Number(action)};
  movingClock=true;
  document.querySelectorAll('[data-court]').forEach(button=>button.disabled=true);
  try{
    await submitJob('court/advance',body);
    if(action==='date'&&$('court-date'))$('court-date').value='';
    pollQueue();
  }finally{
    movingClock=false;
    document.querySelectorAll('[data-court],#court-date').forEach(button=>button.disabled=!!state.courtClock?.advancing);
  }
}
function clockPanel(){
  const waiting=state.busy||activeJob()||state.analysisPending;
  const due=state.pending?.jobs.some(job=>!job.done&&job.at<=state.clock);
  const disabled=waiting||due||state.archived;
  const next=waiting?'Aguardando a secretaria.':due?'Providência disponível nesta data.':state.nextAt?'Próxima movimentação em '+date(state.nextAt):'Nenhuma movimentação agendada.';
  if(state.courtClock)return courtPanel(`<div class="clock-actions local-actions">
    <strong>Nestes autos</strong> <span>${esc(next)}</span>
    <button data-calendar ${waiting?'disabled':''}>Calendário / feriados</button>
    <button data-react ${!state.reactionAvailable||waiting?'disabled':''}>Andamentos das partes</button>
    </div>${deadlineInfo()}`);
  return `<fieldset class="clock-panel"><legend>Data e prazos do processo</legend>
    <strong>${esc(date(state.clock))}</strong><span class="clock-note">${esc(next)}</span>
    <div class="clock-actions">
      <select id="advance-days" aria-label="Dias para avançar"><option value="1">1 dia</option><option value="5">5 dias</option><option value="15">15 dias</option><option value="30">30 dias</option></select>
      <button data-advance="days" ${disabled?'disabled':''}>Avançar dias</button>
      <button data-advance="next" ${!state.nextAt||disabled?'disabled':''}>Ir à próxima movimentação</button>
      <button data-calendar ${waiting?'disabled':''}>Calendário / feriados</button>
      <button data-react ${!state.reactionAvailable||waiting?'disabled':''}>Andamentos das partes</button>
    </div>${deadlineInfo()}
  </fieldset>`;
}
function deadlineInfo(){
  return `${finalityPanel()}
    ${state.defaultedDefendant?'<p class="hint">Prazo de contestação decorrido sem resposta. Aprecie os efeitos da revelia e as exceções legais antes de julgar.</p>':''}
    ${state.incidents.length?'<details><summary>Recursos vinculados</summary>'+state.incidents.map(i=>'<p>'+esc(i.id)+' · '+esc(i.status)+' · decisão do evento '+i.ref+'</p>').join('')+'</details>':''}
    `;
}
document.addEventListener('click',protect(async e=>{
 const open=e.target.closest('[data-open-case]');
 if(open){
   e.preventDefault();
   await openCase(open.dataset.openCase);
   if(open.hasAttribute('data-edit-case')&&caseId===open.dataset.openCase)openEditor();
   return;
 }
 const power=e.target.closest('[data-power]');
 if(power){await managePower(power.dataset.power);return;}
 const court=e.target.closest('[data-court]');
 if(court){await advanceCourt(court.dataset.court);return;}
 if(e.target.closest('[data-new-case]')){
   if(preparingCase){$('queue-toggle').click();return;}
   if($('queue-dialog').open)$('queue-dialog').close();
   if(!distributionError){
     $('new-case-type').innerHTML='<option value="random">Sortear assunto</option>'+state.caseTypes.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.label)+'</option>').join('');
     $('new-case-mode').value=state.settings.model?'lmstudio':'script';
   }
   $('new-case').showModal();
   return;
 }
 const adv=e.target.closest('[data-advance]');
 if(adv){
   adv.disabled=true;
   try{
     const result=await submitJob('advance',adv.dataset.advance==='next'?{next:true}:{days:Number($('advance-days').value)});
     if(result.busy)pollQueue();
   }finally{adv.disabled=false;}
   return;
 }
 if(e.target.closest('[data-react]')){await api('react',{});await refresh();notice('Nova movimentação agendada. Avance a data para acompanhar a manifestação.');return;}
 if(e.target.closest('[data-calendar]')){
   const locked=state.pending||state.analysisPending||state.finalityWait||state.events.some(e=>e.meta.kind==='intimation'&&e.meta.status==='ABERTO');
   $('holiday-dates').value=state.holidays.join('\n');
   $('holiday-dates').readOnly=!!locked;
   $('calendar-form').querySelector('[type="submit"]').disabled=!!locked;
   $('calendar-status').hidden=!locked;
   $('calendar-status').textContent=locked?'Consulta disponível. Aguarde o encerramento dos prazos e das providências para alterar o calendário.':'';
   $('calendar').showModal();
 }
}));
$('new-case-form').onsubmit=e=>{
  e.preventDefault();
  protect(distributeCase)();
};
async function distributeCase(){
  if(preparingCase)return;
  preparingCase=true;
  distributionError='';
  drawQueue();
  $('continue-working').hidden=false;
  const controls=['new-case-type','new-case-mode','create-case'].map($);
  controls.forEach(control=>control.disabled=true);
  $('create-status').classList.toggle('queue-error',false);
  $('create-status').textContent='Preparando a inicial e os documentos. Você pode voltar ao gabinete. O processo aparecerá no painel quando estiver pronto.';
  let result;
  try{
    result=await api('cases',{background:true,type:$('new-case-type').value,mode:$('new-case-mode').value});
  }catch(error){
    distributionError=error.message;
    $('create-status').textContent=distributionError;
    $('create-status').classList.toggle('queue-error',true);
    if(!$('new-case').open)notice('Distribuição pendente. Consulte a fila da secretaria.',true);
    return;
  }finally{
    preparingCase=false;
    drawQueue();
    controls.forEach(control=>control.disabled=false);
    $('continue-working').hidden=true;
  }
  $('create-status').textContent='';
  if(result.queued){
    if($('new-case').open)$('new-case').close();
    await refresh(true,true);
    notice('Distribuição encaminhada à secretaria. Acompanhe a fila na barra superior.');
    pollQueue();
    return;
  }
  if($('new-case').open){
    $('new-case').close();
    await openCase(result.id);
  }else await refresh(true,true);
  notice('Processo distribuído com inicial e documentos.');
}
$('calendar-form').onsubmit=e=>{e.preventDefault();protect(async()=>{await api('calendar',{holidays:$('holiday-dates').value.split(/\s+/).filter(Boolean)});$('calendar').close();await refresh();notice('Calendário salvo para este processo.');})();};

function classificationPanel(){
  const job=currentJob(), p=state.analysisPending;
  if(job){
    const failed=job.status==='failed';
    return `<div class="pending-box ${failed?'queue-error':'queue-active'}" role="${failed?'alert':'status'}">
      <p><b>${esc(jobNames[job.kind]||'Secretaria')}${job.event?' · Evento '+esc(job.event):''}</b>
      <br><span id="job-progress">${esc(jobStatus(job))}</span>${failed?' · '+esc(job.error):''}</p>
      ${failed?'<button class="primary" data-retry="'+esc(caseId)+'">Tentar novamente</button>':''}
    </div>`;
  }
  if(p)return '<div class="pending-box" role="alert"><p><b>Ato assinado · cumprimento pendente na secretaria</b><br>'+esc(p.error)+'</p><button data-classify="'+p.event+'" class="primary">Reanalisar ordem e cumprir</button></div>';
  if(state.deferredOrders?.reason)return '<p class="registry-status">'+esc(state.deferredOrders.reason)+'</p>';
  return state.registryStatus===state.stageLabel?'':'<p class="registry-status">'+esc(state.registryStatus)+'</p>';
}
function finalityPanel(){
  const wait=state.finalityWait;
  if(!wait||state.finality)return '';
  const day=value=>new Date(value).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
  const deadlines=wait.until&&wait.embargosUntil?
    '<br>Publicação no DJEN'+(wait.publication>state.clock?' prevista':'')+' em '+esc(day(wait.publication))+
    ' · Embargos até '+esc(day(wait.embargosUntil))+' · Apelação até '+esc(day(wait.until)):
    wait.until?' Término previsto do prazo em '+esc(date(wait.until))+'.':'';
  return `<p class="finality-wait"><strong>Sentença${wait.sentence?' · Evento '+esc(wait.sentence):''}</strong> · ${esc(wait.reason||'Aguardando o encerramento dos prazos recursais.')}
    ${deadlines}${state.reactionAvailable&&wait.publication<=state.clock?'<br>Para simular um recurso, use <b>Andamentos das partes</b> antes de avançar até o fim do prazo.':''}</p>`;
}
document.addEventListener('click',protect(async e=>{
 const retry=e.target.closest('[data-retry]'), classify=e.target.closest('[data-classify]');
 if(retry||classify){
   const button=retry||classify;
   button.disabled=true;
   const target=retry?retry.dataset.retry:caseId;
   $('queue-error').hidden=true;
   try{
     await submitJob(retry?'retry':'classify/'+classify.dataset.classify,{},target);
     if($('event-detail').open)$('event-detail').close();
     notice('Providência encaminhada à fila da secretaria.');
     pollQueue();
   }catch(error){
     if(!$('queue-dialog').open)throw error;
     $('queue-error').textContent=error.message;
     $('queue-error').hidden=false;
   }finally{button.disabled=false;}
   return;
 }
 const attach=e.target.closest('[data-complete-attachments]');if(attach){attach.disabled=true;try{await api('attachments/'+attach.dataset.completeAttachments,{});if($('event-detail').open)$('event-detail').close();await refresh();notice('Documentos complementares juntados à contestação.');}finally{attach.disabled=false;}}
}));
