import {instructionIds} from './secretary.mjs';
const diligenceKinds=['citation','intimation','inspection','letter','expert','witness'];
export const movementCatalog={
 liminar_granted:{label:'Concedida a Medida Liminar',family:'liminar',ground:'tutela'},
 liminar_denied:{label:'Não Concedida a Medida Liminar',family:'liminar',ground:'tutela'},
 liminar_partial:{label:'Concedida em parte a Medida Liminar',family:'liminar',ground:'tutela'},
 liminar_revoked:{label:'Revogada a Medida Liminar',family:'liminar',ground:'tutela'},
 fees_granted:{label:'Concedida a gratuidade da justiça',family:'fees'},
 fees_denied:{label:'Gratuidade da justiça não concedida',family:'fees',ground:'fees'},
 fees_partial:{label:'Concedida em parte a gratuidade da justiça',family:'fees'},
 fees_revoked:{label:'Revogada a gratuidade da justiça',family:'fees',ground:'fees'},
 claim_granted:{label:'Julgado procedente o pedido',family:'judgment'},
 claim_partial:{label:'Julgado procedente em parte o pedido',family:'judgment'},
 claim_denied:{label:'Julgado improcedente o pedido',family:'judgment'},
 dismissed:{label:'Extinto o processo sem resolução do mérito',family:'judgment'},
 agreement:{label:'Homologada a transação',family:'judgment'}
};
const parties=['Autora','Réu','Ambas',null];
export const classificationSchema={type:'object',additionalProperties:false,properties:{movements:{type:'array',maxItems:12,items:{type:'object',additionalProperties:false,properties:{code:{type:'string',enum:Object.keys(movementCatalog)},recipient:{enum:parties},evidence:{type:'string'}},required:['code','recipient','evidence']}},diligences:{type:'array',maxItems:3,items:{type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:diligenceKinds},recipient:{enum:parties},target:{type:'string'},evidence:{type:'string'}},required:['kind','recipient','target','evidence']}}},required:['movements','diligences']};
const normalized=s=>s.normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR');
classificationSchema.properties.instructions={type:'array',maxItems:8,items:{type:'object',additionalProperties:false,properties:{action:{type:'string',enum:instructionIds},recipients:{type:'array',maxItems:2,uniqueItems:true,items:{type:'string',enum:['Autora','Réu']}},days:{type:['integer','null'],minimum:1,maximum:90},when:{type:'string',enum:['now','after_previous']},evidence:{type:'string'}},required:['action','recipients','days','when','evidence']}};
classificationSchema.properties.unhandled={type:'array',maxItems:4,items:{type:'object',additionalProperties:false,properties:{evidence:{type:'string'},reason:{type:'string'}},required:['evidence','reason']}};
classificationSchema.required.push('instructions','unhandled');
export function validateClassification(value,body){
 if(!value||!Array.isArray(value.movements)||value.movements.length>12||!Array.isArray(value.diligences)||value.diligences.length>3)throw new Error('Classificação inválida: a IA não retornou movimentos e diligências válidos.');
 const whole=normalized(body),seen=new Set(),movements=[];
 const proof=e=>{if(typeof e!=='string'||e.trim().length<8||e.length>1800||!whole.includes(normalized(e)))throw new Error('A classificação citou um trecho que não está no pronunciamento.');return e.trim();};
 for(const m of value.movements){if(!movementCatalog[m.code]||!parties.includes(m.recipient))throw new Error('Movimentação não reconhecida.');const evidence=proof(m.evidence);const key=m.code+':'+m.recipient;if(seen.has(key))continue;seen.add(key);
  const family=movementCatalog[m.code].family;
  if(movements.some(x=>movementCatalog[x.code].family===family&&x.code!==m.code&&(x.recipient===m.recipient||!x.recipient||!m.recipient||x.recipient==='Ambas'||m.recipient==='Ambas')))throw new Error('A IA retornou resultados contraditórios para a mesma matéria e parte.');
  movements.push({code:m.code,recipient:m.recipient,evidence});
 }
 const diligences=value.diligences.map(d=>{if(!diligenceKinds.includes(d.kind)||!parties.includes(d.recipient)||typeof d.target!=='string'||d.target.length>250)throw new Error('Diligência não reconhecida.');return {kind:d.kind,recipient:d.recipient,target:d.target.trim(),evidence:proof(d.evidence)};});
 const unique=diligences.filter((d,i,a)=>a.findIndex(x=>x.kind===d.kind&&x.recipient===d.recipient&&x.target===d.target)===i);
 if(value.instructions!==undefined&&(!Array.isArray(value.instructions)||value.instructions.length>8)||value.unhandled!==undefined&&(!Array.isArray(value.unhandled)||value.unhandled.length>4))throw new Error('Plano de cumprimento inválido.');
 const instructions=(value.instructions||[]).map(step=>{
  if(!instructionIds.includes(step.action)||!Array.isArray(step.recipients)||step.recipients.some(r=>!['Autora','Réu'].includes(r))||step.recipients.length>2||!['now','after_previous'].includes(step.when)||step.days!==null&&(!Number.isInteger(step.days)||step.days<1||step.days>90))throw new Error('Providência de secretaria inválida.');
  return {action:step.action,recipients:[...new Set(step.recipients)],days:step.days,when:step.when,evidence:proof(step.evidence)};
 });
 const unhandled=(value.unhandled||[]).map(x=>{if(typeof x.reason!=='string'||!x.reason.trim()||x.reason.length>800)throw new Error('Pendência da secretaria inválida.');return {reason:x.reason,evidence:proof(x.evidence)};});
 return {movements,diligences:unique,...(value.instructions!==undefined?{instructions,unhandled}:{})};
}
export function primaryMovement(analysis,type){const list=analysis?.movements||[];const priority=type==='Sentença'?['judgment','liminar','fees']:['liminar','fees','judgment'];for(const family of priority){const item=list.find(m=>movementCatalog[m.code].family===family);if(item)return item;}return null;}
