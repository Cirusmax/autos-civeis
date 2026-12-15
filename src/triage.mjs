import {court} from './court.mjs';

const normalized=text=>String(text??'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/\s+/g,' ').trim();

// Portaria Conjunta TJMG 1.720/2025, art. 26. Called only at distribution.
// Report what can actually be compared in this file, without deciding regularity.
export function initialTriage(facts,transcript){
 const docs=transcript.filter(d=>d.id===1&&d.documentId);
 const initial=docs.find(d=>d.code==='INIC1');
 const text=normalized(initial?.body);
 const value=Number(facts.value).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
 const registration=[facts.claimant,facts.defendant,court.claimantCounsel];
 const missing=registration.filter(name=>!text.includes(normalized(name)));
 const mandate=docs.find(d=>/^PROC\d/.test(d.code)||/procuracao/.test(normalized(d.title)));
 const costs=docs.filter(d=>/custas|taxa judiciaria/.test(normalized(d.title)));
 const lines=[
  `Certifico que conferi os dados da distribuição do evento 1. Consta do cadastro a classe ${facts.class}, com o assunto ${facts.subject} e valor da causa de R$ ${value}.`,
  `A demanda foi cadastrada em nome de ${facts.claimant}, com representação indicada de ${court.claimantCounsel}, em face de ${facts.defendant}.`,
  !initial?'A petição inicial não foi localizada sob o código INIC1.':
   [missing.length?'Não localizei na inicial a grafia cadastrada de '+missing.join(', ')+'.':'Os nomes das partes e da procuradora constam da inicial.',
    text.match(/\d+(?:\.\d{3})*,\d{2}/g)?.includes(value)?'A inicial menciona o valor cadastrado.':'Não localizei a expressão numérica exata do valor cadastrado na inicial.'].join(' '),
  mandate?`O instrumento de mandato está indexado em ${mandate.code}. A conferência de índice não abrange a validade dos poderes.`:'Não localizei instrumento de mandato pelo título ou código dos anexos.',
  costs.length?'Documentos relativos a custas identificados pelo título em '+costs.map(d=>d.code).join(', ')+'. O recolhimento depende de conferência.':'Não localizei comprovante de custas ou taxa judiciária pelo título dos anexos.',
  ...(facts.dispute?.urgency?['O cadastro indica pedido de tutela provisória, pendente de apreciação.']:[]),
  'Documentos do evento 1\n'+docs.map(d=>d.code+' — '+d.title).join('\n'),
  'A conferência se limita aos dados e documentos deste processo. A existência de feitos anteriores e eventual prevenção dependem de consulta específica.'
 ];
 return {code:'CERTRIAG1',title:'Certidão de triagem',author:court.clerk,body:lines.join('\n\n')};
}

// A proceeding may stay in "initial" across several acts. None of those acts is
// the distribution itself. A new triage needs an affirmative order even there.
const triageSubject=/\b(?:triagem|conferencia inicial|conferencia da peticao inicial)\b/g;
const command=/\b(?:determino|ordeno|defiro|faca|refaca|providencie|promova|expeca|elabore|lavre|emita|realize|renove|repita|efetue|proceda|certifique|junte|encaminh(?:e|o|em)|remet(?:a|o|am)|devolvam?|retorne|reiter[eo]|corrija|retifique|complemente|seja (?:elaborada|expedida|feita|realizada|emitida|juntada|lavrada)|(?:a secretaria|a serventia|ao cartorio)[,:]? (?:para|devera))\b/;
const excluded=/\b(?:nao|sem necessidade|dispenso|dispensada|desnecessaria|indefiro|deixo de|revogo|suspendo|caso|se necessario|se for|se entender|se houver|se precisar|solicitou|requereu|requer|pediu|alega|foi determinada|determinei|determinou|anteriormente|ja cumprida|ja realizada|ja juntada|ja existe|se existe|se ha)\b/;
const reference=/\b(?:sobre|conforme|segundo|constante|nos termos|em face|diante|de acordo|ciencia|quanto|com base|a respeito|acerca|a data|existencia|apontad[oa]s?|indicad[oa]s?)\b[^,]*$/;
export function ordersTriage(text){
 return normalized(text).replace(/["“][^"”]*["”]/g,' ').split(/[.;!?]/).some(clause=>{
  for(const target of clause.matchAll(triageSubject)){
   const before=clause.slice(0,target.index);
   const after=clause.slice(target.index+target[0].length);
   if(excluded.test(before)||reference.test(before)||/^ (?:ja |anteriormente )/.test(after))continue;
   if(command.test(before)||/^\s*(?:a secretaria|a serventia|ao cartorio)\s*[:,]/.test(before))return true;
  }
  return false;
 });
}

// Shared by model output and the store. No executable triage may originate in
// a party submission, a historical mention, a negation, or another instruction.
export function limitTriage(steps,proofBody){
 let accepted=false;
 return steps.filter(step=>{
  if(step.action!=='triage')return true;
  if(accepted||!ordersTriage(proofBody??step.evidence))return false;
  // The evidence may be the incorporation itself (T1) rather than the text
  // from the incorporated event (T2). The full source set was checked above.
  const incorporation=/\b(?:cumpra|cumpram|cumprimento|observe|reitere|reitero)\b[^.;!?]*\beventos?\b/.test(normalized(step.evidence));
  if(!ordersTriage(step.evidence)&&!incorporation)return false;
  accepted=true;
  return true;
 });
}
