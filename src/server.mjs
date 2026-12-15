import http from 'node:http';
import { readFileSync,writeFileSync,existsSync,mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {Registry} from './registry.mjs';
import {ModelPower} from './model-power.mjs';
import {openDocket} from './docket.mjs';
import {Office,publicRecord} from './office.mjs';
import {makeDeepCase} from './deep-cases.mjs';
import {caseTypes} from './cases.mjs';
import {localBase,models} from './ai.mjs';
import {SecretaryQueue,dueTask} from './queue.mjs';
import { documentPdf,eventPdf } from './pdf.mjs';
import { documentPage } from './document-page.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=process.env.AUTOS_DATA_DIR||path.join(root,'data');mkdirSync(dir,{recursive:true});
const registry=new Registry(dir);
if(!process.env.AUTOS_DATA_DIR||process.env.AUTOS_OPEN_DOCKET==='1')openDocket(registry);
const configFile=path.join(dir,'config.local.json');
let config=existsSync(configFile)?JSON.parse(readFileSync(configFile,'utf8')):{baseUrl:'http://127.0.0.1:1234/v1',model:'',token:''};
const power=new ModelPower(()=>config);
const queue=new SecretaryQueue(registry,()=>config,power);
const office=new Office(registry,queue);
power.inUse=()=>!!queue.running||queue.waiting.length>0;
power.refresh();
setInterval(()=>power.refresh(),30000).unref();
const port=Number(process.env.PORT||3070);
const send=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
async function body(req){req.setEncoding('utf8');let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>1048576)throw new Error('Requisição muito grande.');}return text?JSON.parse(text):{};}
function snapshot(caseId){
 const view=publicRecord(registry.get(caseId)),busy=queue.has(caseId);
 const cases=registry.list();
 for(const c of cases)if(queue.has(c.id))c.canMinute=false;
 return {...view,canMinute:view.canMinute&&!busy,caseId,cases,caseTypes,busy,courtClock:office.view(cases),courtVersion:office.version,performance:power.info(),
  queue:queue.list(),queueVersion:queue.version,settings:{baseUrl:config.baseUrl,model:config.model,hasToken:!!config.token}};
}
function checkEditor(store,d){
 if(d.revision!==undefined&&d.revision!==store.raw().revision)throw new Error('Os autos foram atualizados em outra sessão. Confira o processo antes de assinar.');
 if(!store.view().canMinute)throw new Error('Aguarde o cumprimento e a conclusão pela secretaria.');
}
const server=http.createServer(async(req,res)=>{
  try{
    // Local-only server, strict Host and same-origin mutations.
    if(![`localhost:${port}`,`127.0.0.1:${port}`].includes(req.headers.host))return send(res,403,{error:'Host não permitido.'});
    if(req.method!=='GET'&&req.headers.origin&&![`http://localhost:${port}`,`http://127.0.0.1:${port}`].includes(req.headers.origin))return send(res,403,{error:'Origem não permitida.'});
    res.setHeader('X-Content-Type-Options','nosniff');
    const url=new URL(req.url,`http://localhost:${port}`);
    const caseId=url.searchParams.get('case')||'original';
    if(req.method==='GET'&&url.pathname==='/api/queue')return send(res,200,{version:queue.version,courtVersion:office.version,queue:queue.list()});
    if(req.method==='GET'&&url.pathname==='/api/court')return send(res,200,office.view());
    if(req.method==='POST'&&url.pathname==='/api/retry'&&caseId.startsWith('new-')){
      await body(req);queue.retry(caseId);return send(res,202,snapshot('original'));
    }
    const store=registry.get(caseId);
    // Read the request first, then check the lock. Two uploads may finish in any order.
    const input=req.method==='POST'?await body(req):{};
    if(req.method==='POST'&&url.pathname==='/api/court/advance'){
      office.advance(input);return send(res,200,snapshot(caseId));
    }
    if(req.method==='POST'&&url.pathname==='/api/power'){
      if(!power.eligible(config))throw new Error('A gestão requer o Gemma local na porta 1234.');
      if(typeof input.managed==='boolean'){
       config={...config,managed:input.managed};writeFileSync(configFile,JSON.stringify(config,null,2));
      }else if(input.load===true||input.unload===true){
       if(queue.running||queue.waiting.length)throw new Error('Aguarde a fila finalizar para alterar a memória.');
       await power.switch(input.load?'load':'unload');
      }else throw new Error('Comando de memória inválido.');
      office.touch();return send(res,200,snapshot(caseId));
    }
    if(req.method==='POST'&&queue.has(caseId)&&!['/api/settings','/api/cases'].includes(url.pathname))throw new Error('Este processo já está na fila da secretaria.');
    if(req.method==='GET'&&url.pathname==='/assets/brasao-mg.png'){
      res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'});return res.end(readFileSync(path.join(root,'public/assets/brasao-mg.png')));
    }
    if(req.method==='GET'&&/^\/fonts\/(roboto-(400|500|700)\.woff2|LICENSE-Roboto\.txt)$/.test(url.pathname)){
      res.writeHead(200,{'Content-Type':url.pathname.endsWith('.woff2')?'font/woff2':'text/plain; charset=utf-8','Cache-Control':'public, max-age=86400'});return res.end(readFileSync(path.join(root,'public',url.pathname.slice(1))));
    }
    if(req.method==='GET'&&url.pathname.startsWith('/documento/')){
      const owner=registry.ownerDocument(url.pathname.split('/')[2]);if(!owner)return send(res,404,{error:'Documento não encontrado.'});
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'self'; frame-ancestors 'self'"});return res.end(documentPage(owner.doc,owner.store.facts));
    }
    if(req.method==='GET'&&url.pathname==='/api/state')return send(res,200,snapshot(caseId));
    if(req.method==='GET'&&url.pathname==='/api/models')return send(res,200,{models:await models(config)});
    if(req.method==='GET'&&/^\/api\/event\/\d+\/pdf$/.test(url.pathname)){
      const event=store.view().events.find(e=>e.id===Number(url.pathname.split('/')[3]));
      if(!event?.documents.length)return send(res,404,{error:'Evento sem documentos.'});
      res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="evento-${event.id}.pdf"`});
      return res.end(Buffer.from(await eventPdf(event.documents.map(d=>store.document(d.id)),store.facts)));
    }
    if(req.method==='GET'&&url.pathname.startsWith('/api/document/')){
      const id=url.pathname.split('/')[3];const owner=registry.ownerDocument(id);const doc=owner?.doc;if(!doc)return send(res,404,{error:'Documento não encontrado.'});
      if(url.searchParams.get('format')==='pdf'){res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`inline; filename="${doc.code}.pdf"`});return res.end(Buffer.from(await documentPdf(doc,owner.store.facts)));}
      return send(res,200,doc);
    }
    if(req.method==='GET'&&url.pathname==='/api/export'){
      res.setHeader('Content-Disposition','attachment; filename="processo-ficticio.json"');return send(res,200,publicRecord(store));
    }
    if(req.method==='POST'&&url.pathname==='/api/draft'){
      checkEditor(store,input);store.draft(input);return send(res,200,{ok:true});
    }
    if(req.method==='POST'&&url.pathname==='/api/publish'){
      checkEditor(store,input);
      // The judicial document and the job commit together, before any LM call.
      store.publish({...input,action:'auto'},{status:'pending'},queue.task({kind:'classify'}));
      queue.accept(caseId,store.raw().backgroundJob);
      return send(res,202,snapshot(caseId));
    }
    if(req.method==='POST'&&url.pathname==='/api/retry'){
      queue.retry(caseId);return send(res,202,snapshot(caseId));
    }
    if(req.method==='POST'&&/^\/api\/classify\/\d+$/.test(url.pathname)){
      const id=Number(url.pathname.split('/')[3]);
      const doc=store.db.prepare('SELECT id FROM documents WHERE event_id=? AND source=?').get(id,'Ato escrito pelo usuário');
      if(!doc)throw new Error('Pronunciamento não encontrado.');
      const s=store.raw();
      if(s.analysisPending&&s.analysisPending.event!==id||s.backgroundJob?.status==='failed'&&s.backgroundJob?.event!==id)throw new Error('Resolva a pendência deste processo antes de reanalisar outro ato.');
      if(input.generic){
       if(s.analysisPending?.event!==id)throw new Error('A opção genérica só se aplica ao ato que aguarda classificação.');
       store.applyClassification(id,{manual:true,model:'Movimento genérico mantido pelo usuário',movements:[],diligences:[]});
       queue.write(caseId,null);office.reconcile();
       return send(res,200,snapshot(caseId));
      }
      queue.enqueue(caseId,{kind:'classify',event:id,reanalyze:true});
      return send(res,202,snapshot(caseId));
    }
    if(req.method==='POST'&&/^\/api\/attachments\/\d+$/.test(url.pathname)){store.completeAttachments(Number(url.pathname.split('/')[3]));office.touch();return send(res,200,publicRecord(store));}
    if(req.method==='POST'&&url.pathname==='/api/advance'){
      store.advance({days:input.days,next:input.next});
      queue.startCertificate(caseId);office.touch();
      return send(res,200,snapshot(caseId));
    }
    if(req.method==='POST'&&url.pathname==='/api/react'){store.prepareReaction();office.touch();return send(res,200,publicRecord(store));}
    if(req.method==='POST'&&url.pathname==='/api/calendar'){store.holidays(input.holidays);office.touch();return send(res,200,publicRecord(store));}
    if(req.method==='POST'&&url.pathname==='/api/cases'){
      if(!['script','lmstudio'].includes(input.mode))throw new Error('Selecione a origem das peças.');
      const fixture=makeDeepCase(input.type||'random',office.state.clock);
      if(input.mode==='script'){
       const id=registry.create(fixture);office.touch();return send(res,200,{id});
      }
      const result=await queue.distribute(fixture,input.mode,input.background===true);
      return send(res,result.queued?202:200,result);
    }
    if(req.method==='POST'&&url.pathname==='/api/settings'){
      const b=input;config={managed:config.managed,baseUrl:localBase(b.baseUrl),model:String(b.model||'').slice(0,200),token:b.token===undefined?config.token:String(b.token).slice(0,1000)};
      writeFileSync(configFile,JSON.stringify(config,null,2));return send(res,200,{ok:true});
    }
    if(req.method==='POST'&&url.pathname==='/api/continue'){
      if(!['script','lmstudio'].includes(input.mode))throw new Error('Selecione Acervo local ou LM Studio.');
      if(!store.raw().pending)throw new Error('Não existe andamento pendente.');
      const task=dueTask(store,input.mode);
      if(!task)throw new Error('Ainda não chegou a próxima manifestação. Avance o relógio do processo.');
      queue.enqueue(caseId,task);
      return send(res,202,snapshot(caseId));
    }
    if(req.method==='GET'&&['/','/app.js','/style.css','/eproc-reference.css','/document.css','/movements.css'].includes(url.pathname)){
      const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
      res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'"});return res.end(readFileSync(path.join(root,'public',name)));
    }
    send(res,404,{error:'Recurso não encontrado.'});
  }catch(e){if(!res.headersSent)send(res,400,{error:e.name==='TimeoutError'?'O LM Studio não respondeu a tempo. O ato judicial está salvo.':e.message});else res.end();}
});
server.listen(port,'127.0.0.1',()=>console.log(`Autos Cíveis: http://localhost:${port} | Ctrl+C encerra. Dados: ${dir}`));
function stop(){server.close(()=>{registry.close();process.exit(0);});setTimeout(()=>process.exit(0),1500).unref();}
process.on('SIGINT',stop);process.on('SIGTERM',stop);


