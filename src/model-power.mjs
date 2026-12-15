import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync} from 'node:fs';
import {freemem,homedir} from 'node:os';
import path from 'node:path';

const exec=promisify(execFile);
const gemma='google/gemma-4-26b-a4b-qat';
const cli=path.join(homedir(),'.lmstudio','bin',process.platform==='win32'?'lms.exe':'lms');
const invoke=async args=>(await exec(cli,args,{windowsHide:true,timeout:args[0]==='load'?180000:20000,maxBuffer:2**21})).stdout;

// Only manage the configured, explicitly supported instance on this computer.
// The small HTTP server remains available. LM Studio's native idle timer also
// accounts for requests from other apps and works after the browser is closed.
export class ModelPower{
 constructor(read,run=invoke){
  this.read=read;this.run=run;
  this.sample={loaded:null,vramFreeMB:null,ms:null,calls:0,failures:0,context:8192};
  this.supported=run!==invoke||existsSync(cli);
  this.lastCheck=0;
 }
 eligible(c){
  return this.supported&&c.model===gemma&&/^http:\/\/(?:127\.0\.0\.1|localhost):1234\/v1\/?$/.test(c.baseUrl);
 }
 info(){
  const c=this.read();
  return {...this.sample,model:c.model,ramFreeMB:Math.round(freemem()/1048576),idleMinutes:10,
   managed:this.eligible(c)&&c.managed!==false,available:this.eligible(c),
   context:this.eligible(c)?this.sample.context:null,loaded:this.eligible(c)?this.sample.loaded:null};
 }
 measure=({name,ms,ok,input,output})=>{
  this.sample.calls++;
  if(!ok)this.sample.failures++;
  Object.assign(this.sample,{phase:name,ms:Math.round(ms),input,output});
  this.sampleGpu();
 };
 async sampleGpu(){
  if(this.run!==invoke||Date.now()-(this.gpuAt||0)<10000)return;
  this.gpuAt=Date.now();
  try{
   const {stdout}=await exec('nvidia-smi',['--query-gpu=memory.free','--format=csv,noheader,nounits'],{windowsHide:true,timeout:4500});
   this.sample.vramFreeMB=parseInt(stdout)||null;
  }catch{this.sample.vramFreeMB=null;}
 }
 async status(){
  const models=JSON.parse(await this.run(['ps','--json']));
  const model=models.find(m=>m.identifier===gemma&&m.modelKey===gemma);
  this.sample.loaded=!!model;
  this.sample.context=model?.contextLength||8192;
  this.lastCheck=Date.now();
  return {model,models};
 }
 async refresh(){
  this.sampleGpu();
  if(!this.eligible(this.read())||this.current||this.checking||Date.now()-this.lastCheck<25000)return;
  this.checking=true;
  try{
   const {model}=await this.status();
   // An instance opened manually can be loaded without a native idle timer.
   if(this.info().managed&&model&&model.ttlMs==null&&model.status==='idle'&&!model.queued&&
      model.lastUsedTime&&Date.now()-model.lastUsedTime>600000&&!this.current&&!this.inUse?.())await this.switch('unload');
  }catch{this.sample.loaded=null;}finally{this.checking=false;}
 }
 async prepare(c){
  if(!this.eligible(c)||c.managed===false)return;
  if(this.current)await this.current;
  if(this.sample.loaded&&Date.now()-this.lastCheck<15000)return;
  return this.switch('load');
 }
 async switch(operation){
  if(!this.eligible(this.read()))throw new Error('Gestão automática disponível para o Gemma local na porta 1234.');
  if(this.current)throw new Error('O modelo está sendo carregado ou liberado. Aguarde a conclusão.');
  try{
   this.current=this.change(operation);
   return await this.current;
  }catch(err){
   this.lastCheck=0;
   if(err.code||err instanceof SyntaxError)throw new Error('Não foi possível gerenciar o Gemma pelo LM Studio. Verifique a memória e a instalação local.');
   throw err;
  }finally{this.current=null;this.gpuAt=0;this.sampleGpu();}
 }
 async change(operation){
  const {model,models}=await this.status();
  if(operation==='unload'){
   if(!model)return;
   if(model.status!=='idle'||model.queued||this.inUse?.())throw new Error('O Gemma está ocupado em outra tarefa.');
   await this.run(['unload',gemma]);
   this.sample.loaded=false;this.lastCheck=0;
   return;
  }
  const server=JSON.parse(await this.run(['server','status','--json']));
  if(server.running&&server.port!==1234)throw new Error('O LM Studio está escutando em outra porta. Confira as configurações.');
  if(!server.running)await this.run(['server','start','--bind','127.0.0.1','--port','1234']);
  if(!model){
   if(models.some(m=>m.type==='llm'))throw new Error('Há outro modelo carregado. Libere memória no LM Studio para carregar o Gemma.');
   await this.run(['load',gemma,'--context-length','8192','--parallel','1','--ttl','600','--yes']);
   this.sample.loaded=true;this.sample.context=8192;this.lastCheck=Date.now();
  }
 }
}
