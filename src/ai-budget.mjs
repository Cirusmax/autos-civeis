import {countTokens} from 'gpt-tokenizer/encoding/o200k_base';

// The loaded model can use a different vocabulary. Budget the entire JSON
// envelope conservatively and divide the input again if the runtime rejects it.
export class ContextLimit extends Error {}
export class InvalidModelOutput extends Error {}
const tokenizerOptions={disallowedSpecial:new Set()};
export function tokenEstimate(text){
 if(typeof text!=='string')text=JSON.stringify(text);
 let count=0;
 for(let i=0;i<text.length;i+=4096)count+=countTokens(text.slice(i,i+4096),tokenizerOptions);
 return count;
}

export function budget(instructions,data,{schema,maxTokens=2600,minTokens=1200}={}){
 const messages=[{role:'system',content:instructions},{role:'user',content:JSON.stringify(data)}];
 const input=tokenEstimate(instructions)+tokenEstimate(messages[1].content)+tokenEstimate(schema||{});
 const available=8192-192-Math.ceil(input*1.12);
 return {messages,input,limit:Math.min(maxTokens,available),fits:available>=minTokens};
}

export async function infer(config,instructions,data,options){
 if(!config.model)throw new Error('Selecione um modelo carregado no LM Studio.');
 const {messages,input,limit,fits}=budget(instructions,data,options);
 if(!fits)throw new ContextLimit('O conteúdo excede a janela de contexto. A análise continua pendente.');
 const {name,schema}=options;
 const payload={model:config.model,messages,temperature:options.temperature??0.65,reasoning_effort:'none',
  chat_template_kwargs:{enable_thinking:false},max_tokens:limit,
  response_format:{type:'json_schema',json_schema:{name,strict:true,schema}}};
 await config.yieldTurn?.();
 const started=performance.now();
 let ok=false,inputTokens=input,output=0;
 try{
  const response=await fetch(options.url,{method:'POST',headers:{'Content-Type':'application/json',...(config.token?{Authorization:`Bearer ${config.token}`}:{})},
   body:JSON.stringify(payload),signal:AbortSignal.timeout(240000),redirect:'error'});
  if(!response.ok){
   const detail=await response.text();
   const tooLarge=/context|tokens? (limit|length)|too many tokens/i.test(detail);
   const message=`LM Studio respondeu HTTP ${response.status}. ${tooLarge?'A entrada excedeu a janela de contexto do modelo. ':''}Os dados já gravados permanecem salvos.`;
   if(tooLarge&&[400,413,422].includes(response.status))throw new ContextLimit(message);
   throw new Error(message);
  }
  const result=await response.json();
  const choice=result?.choices?.[0];
  const content=choice?.message?.content;
  inputTokens=result?.usage?.prompt_tokens??input;
  output=result?.usage?.completion_tokens??(typeof content==='string'?tokenEstimate(content):0);
  if(choice?.finish_reason==='length'){
   if(limit<(options.maxTokens||2600))throw new ContextLimit('O modelo atingiu o limite da janela de contexto. A tarefa permanece salva.');
   throw new InvalidModelOutput('O modelo atingiu o limite antes de concluir a resposta. Nada foi juntado.');
  }
  if(typeof content!=='string')throw new InvalidModelOutput('Resposta sem conteúdo. Verifique o modelo no LM Studio.');
  let value;
  try{value=JSON.parse(content.replace(/^\s*```(?:json)?\s*/,'').replace(/\s*```\s*$/,''));}
  catch{throw new InvalidModelOutput('O modelo não retornou JSON válido. Tente novamente.');}
  ok=true;
  return value;
 }finally{
  config.measure?.({name,ms:Math.round(performance.now()-started),ok,input:inputTokens,output});
 }
}

// Never divide a surrogate pair. Favor complete paragraphs and clauses so that
// an imperative and its negation stay in the same evidence fragment.
export function splitAt(text,max){
 const head=text.slice(0,max);
 let pos=Math.max(head.lastIndexOf('\n'),head.lastIndexOf('. '),head.lastIndexOf('; '))+1;
 if(pos<max*0.62)pos=head.lastIndexOf(' ')+1;
 if(pos<max*0.62)pos=max;
 if(/[\uD800-\uDBFF]/.test(text[pos-1]))pos--;
 const negation=text.slice(0,pos).match(/\b(?:n[aã]o|nunca|jamais|deixo de|sem|indefiro|revogo)\s*$/iu);
 if(negation&&negation.index>max/2)pos=negation.index;
 return pos;
}

// Retry only with a genuinely smaller source set, and only for context errors.
// If an irreducible input cannot be read, fail before executing any action.
export async function divideForContext(rows,read,splitSingle){
 try{return [await read(rows)];}
 catch(error){
  if(!(error instanceof ContextLimit))throw error;
  const smaller=rows.length===1?splitSingle?.(rows[0]):rows;
  if(!smaller||smaller.length<2)throw error;
  const middle=Math.ceil(smaller.length/2);
  const head=await divideForContext(smaller.slice(0,middle),read,splitSingle);
  const tail=await divideForContext(smaller.slice(middle),read,splitSingle);
  return [...head,...tail];
 }
}
