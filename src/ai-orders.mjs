import {splitEvidence} from './act-evidence.mjs';
import {divideForContext} from './ai-budget.mjs';
import {validateClassification} from './movements.mjs';

const fold=text=>text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/g,' ');
const opposed=/\b(?:nao|nunca|jamais|deixo de|indefiro|dispenso|revogo|suspendo|fica vedad[oa])\b/;
const anchors={
 letter:/\b(?:oficie|oficiem|oficiar|oficio|oficios)\b/,
 inspection:/\b(?:constatacao|constatar|vistoria|inspecao|averiguacao|averiguar)\b/,
 witness:/\b(?:ouca|oucam|ouvir|oitiva|depoimento|inquira|inquiricao|inquirir)\b/,
 expert:/\b(?:pericia|pericial|perit[oa]|exame tecnico)\b/,
 citation:/\b(?:mandado|oficial de justica)\b/,
 intimation:/\b(?:mandado|oficial de justica)\b/,
 reply:/\b(?:replica|contestacao|defesa|impugnacao)\b/,
 evidence:/\b(?:provas?|testemunhas?|rol)\b/,
 notify:/\b(?:intim\w*|ciencia|cientifi\w*|notific\w*)\b/,
 serve:/\b(?:citacao|cite|citar)\b/,
 certifyFinality:/\b(?:transit\w*|arquiv\w*|baixa)\b/
};
const positive=/\b(?:defiro|concedo|acolho)\b/;
const negative=/\b(?:indefiro|nego|denego|rejeito|nao (?:defiro|concedo|acolho)|deixo de (?:deferir|conceder))\b/;
const subjects={
 liminar:/\b(?:liminar|liminarmente|tutela|antecipacao dos efeitos|medida cautelar)\b/,
 fees:/\b(?:gratuidade|justica gratuita|assistencia (?:judiciaria|juridica) gratuita|ajg|beneficio da justica)\b/
};
// An evidenceId proves which text was read, not that it grants any relief.
// Reject generic urgency, cited requests and factual recitals as dispositions.
function groundedMovement(row){
 const text=fold(row.evidence);
 const [kind,result]=row.code.split('_');
 if(Object.hasOwn(subjects,kind)){
  return text.split(/[.;!?]/).some(clause=>{
   if(!subjects[kind].test(clause))return false;
   if(result==='revoked')return /\b(?:revogo|casso|torno sem efeito)\b/.test(clause);
   const decision=/\b(?:defiro|indefiro|concedo|nego|denego|acolho|rejeito|antecipo|deixo de (?:deferir|conceder)|fica (?:in)?deferid[ao]|fica concedid[ao])\b/.test(clause);
   return decision&&(result!=='partial'||/\b(?:parcial\w*|em parte)\b/.test(clause));
  });
 }
 if(kind==='dismissed')return /\b(?:extingo|julgo extint[ao]|declaro extint[ao]|indefiro a (?:peticao )?inicial|extincao sem resolucao)\b/.test(text);
 if(kind==='agreement')return /\bhomologo\b/.test(text)&&/\b(?:acordo|transacao|composicao|conciliacao)\b/.test(text);
 if(kind==='claim'){
  if(result==='denied')return /\b(?:julgo[^.;]{0,70}improcedente\w*|rejeito (?:os? )?pedido\w*)\b/.test(text);
  const verdict=/\b(?:julgo[^.;]{0,70}\bprocedente\w*|acolho (?:em parte |parcialmente )?(?:os? )?pedido\w*|condeno)\b/.test(text);
  return verdict&&(result!=='partial'||/\b(?:parcial\w*|em parte)\b/.test(text));
 }
 return true; // Unknown codes must still be rejected by validateClassification.
}

export function groundSecretarySteps(checked,proof){
 const body=fold(proof);
 const external=checked.diligences.some(d=>['letter','inspection','expert','witness'].includes(d.kind));
 const letterOnly=external&&checked.diligences.every(d=>d.kind==='letter')&&!checked.movements.length&&
  !/\b(?:intim\w*|cientifi\w*|notifi\w*|ciencia|publi\w*|cit[ae]\w*|certifi\w*|determino|concedo|indefiro|defiro|audiencia|revelia|partes?|autora?|reu|re|requerid[oa]|requerente)\b/.test(body);
 const after=/\b(?:apos|depois|em seguida|com a resposta)\b/.test(body);
 const back=/\b(?:conclusos?|retornem|voltem)\b/.test(body);
 const steps=[];
 for(const step of checked.instructions){
  if(['defaultEvidence','defaultConclude'].includes(step.action)&&!/\b(?:revelia|revel|sem contestacao|ausencia de contestacao)\b/.test(fold(step.evidence)))continue;
  if(external&&step.action==='instruction'&&!/\b(?:audiencia|alegacoes finais|razoes finais|memoriais)\b/.test(fold(step.evidence)))continue;
  if(letterOnly){
   if(step.action!=='return'||!back||steps.length)continue;
   steps.push({...step,recipients:[],days:null,when:after?'after_previous':step.when});
  }else steps.push(step);
 }
 return steps;
}

function verifyResult(row){
 const subject=subjects[row.code.split('_')[0]];
 if(!subject)return;
 const clauses=fold(row.evidence).split(/[.;!?]|,? (?:mas|porem|e) (?=(?:nao )?(?:concedo|defiro|indefiro|nego|acolho|rejeito))/).filter(c=>subject.test(c));
 const grants=clauses.some(c=>positive.test(c)&&!negative.test(c));
 const denies=clauses.some(c=>negative.test(c)&&!/nao (?:indefiro|nego|rejeito)/.test(c));
 if(denies&&!grants&&/_(?:granted|partial)$/.test(row.code)||grants&&!denies&&row.code.endsWith('_denied')){
  throw new Error('O resultado diverge da afirmação ou negação do dispositivo. Confira '+row.code+'.');
 }
}

// Validate against the full clause, even if the model points to a fragment
// starting immediately after a negation.
function verifyOrder(step,proof){
 const id=step.kind||step.action,anchor=anchors[id];
 if(!anchor)return;
 const at=proof.indexOf(step.evidence);
 const preceding=at>0?proof.slice(Math.max(0,at-140),at):'';
 const clauses=fold(preceding+step.evidence).split(/[.;!?\n]|,? (?:mas|porem|e) (?=(?:nao )?(?:determino|defiro|expeca|intime|oficie|de-se|cite|ouca|proceda|realize|nomeio|certifique))/).filter(c=>anchor.test(c));
 if(!clauses.length){
  if(step.kind)throw new Error('Não foi localizada ordem de diligência com esse objeto. Revise '+id+'.');
  return;
 }
 const blocked=clauses.every(c=>{
  const location=c.search(anchor);
  const before=c.slice(0,location).replace(/,\s*[^,]+,\s*/g,' ').split(',').at(-1);
  return opposed.test(before)&&!/(?:nao havendo|nao sendo|nao tendo|se nao)/.test(before);
 });
 if(blocked)throw new Error('O trecho contém ordem negada ou suspensa. Remova '+id+' se não houver determinação positiva.');
}

export async function classifyInBatches(classify,config,prompt,data,schema,catalog,name,sources,proof){
 const outcomes=name==='movimentos_do_ato';
 const groups=await divideForContext(catalog,async batch=>{
  const partial=batch.length!==catalog.length||batch[0].id!==catalog[0].id;
  const fields={...data};
  if(partial){
   const first=batch[0],last=batch.at(-1);
   const bodyFor=item=>sources.find(s=>s.event===item.event).body;
   fields.pronunciamento='Lote de leitura integral. Extraia apenas determinações explícitas nestes trechos. Não deduza comandos da fase, do relatório nem de outras partes do documento.';
   fields.contextoAnterior=bodyFor(first).slice(Math.max(0,first.start-160),first.start);
   fields.contextoPosterior=bodyFor(last).slice(last.end,last.end+160);
   if(fields.ordensIncorporadas)fields.ordensIncorporadas=fields.ordensIncorporadas.map(({event,type})=>({event,type}));
  }
  return classify(config,prompt,fields,schema,batch,name,value=>{
   for(const key of schema.required)if(!Array.isArray(value[key]))throw new Error('Lista ausente na classificação: '+key+'.');
   if(outcomes)value.movements=value.movements.filter(groundedMovement);
   const checked=validateClassification(outcomes?value:{movements:[],diligences:[],...value},proof);
   for(const m of checked.movements)verifyResult(m);
   for(const step of [...checked.diligences,...(checked.instructions||[])])verifyOrder(step,proof);
  });
 },splitEvidence);
 const combined={};
 for(const key of schema.required){
  const rows=groups.flatMap(group=>group[key]);
  combined[key]=[...new Map(rows.map(row=>[JSON.stringify(row),row])).values()];
 }
 return combined;
}
