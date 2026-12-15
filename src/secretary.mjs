import {actions} from './scenario.mjs';
import {extraActions} from './procedure.mjs';
import {limitTriage} from './triage.mjs';

export const instructionCatalog={
 triage:'Elaborar ou renovar a certidão de triagem apenas por ordem judicial expressa',
 certify:'Certificar outra ocorrência ou cumprir conferência cartorária expressamente determinada, mediante documento próprio',
 certifyDeadline:'Certificar situação ou decurso de prazo, conforme registros de intimações e manifestações',
 certifyFinality:'Aguardar o fim dos prazos recursais e conferir impedimentos para certificar o trânsito em julgado, inclusive para baixa ou arquivamento posterior',
 amend:'Intimar a autora para emendar ou esclarecer a petição inicial',
 cite:'Citar e designar audiência de conciliação; ou designar conciliação inicial',
 serve:'Citação para contestar, sem designação de audiência no ato',
 reply:'Intimar autora/requerente para réplica à contestação',
 evidence:'Intimar para especificar provas ou apresentar rol de testemunhas',
 instruction:'Realizar instrução e abrir razões finais escritas',
 requests:'Intimar a parte indicada para cumprir determinação: pagar/recolher/comprovar custas, apresentar documentos, comprovar hipossuficiência, esclarecer ou se manifestar; admite tarefas combinadas na mesma intimação',
 notify:'Dar ciência do ato, sem exigir manifestação escrita',
 conclude:'Encerrar instrução e concluir especificamente para julgamento/sentença',
 return:'Retornar conclusos para apreciação/decisão, sem antecipar julgamento',
 reconventionReply:'Intimar autora para contestar a reconvenção',
 answerEmbargos:'Ouvir embargado sobre embargos de declaração',
 resolveEmbargos:'Julgamento dos embargos de declaração pelo juiz',
 appealAnswer:'Intimar apelado para contrarrazões de apelação',
 settlementAnswer:'Ouvir a parte contrária sobre proposta de acordo',
 homologate:'Sentença homologatória de acordo',
 sentence:'Sentença que decide ou extingue o processo',
 resume:'Prosseguir após tentativa de acordo',
 defaultEvidence:'Apreciar revelia e determinar provas',
 defaultConclude:'Apreciar revelia e concluir para julgamento antecipado'
};
export const instructionIds=Object.keys(instructionCatalog);
const genericRecord={id:'record',label:'Cumprimento do pronunciamento pela secretaria',roles:[],to:null,doc:'',basis:'CPC, art. 203',hint:'Providências identificadas no texto do ato.'};
export function planSecretary(classification,state,type,proofBody){
 if(classification?.status!=='complete'||classification.manual)return {actions:[],first:{...genericRecord},automatic:true};
 if(classification.unhandled?.length)throw new Error('A secretaria precisa revisar uma ordem antes de cumprir: '+classification.unhandled.map(x=>x.reason).join(' '));
 const steps=limitTriage(classification.instructions||[],proofBody);
 const planned=[];
 for(const step of steps){
  let a;
  if(['triage','certify','certifyDeadline','certifyFinality'].includes(step.action))a={...genericRecord,id:step.action,label:instructionCatalog[step.action],roles:['Secretaria'],doc:({triage:'Certidão de triagem',certify:'Certidão de cumprimento',certifyDeadline:'Certidão de decurso de prazo',certifyFinality:'Certidão de trânsito em julgado'})[step.action]};
  else if(step.action==='return')a={...genericRecord,id:'return',label:'Conclusos para Decisão'};
  else if(step.action==='notify')a={...genericRecord,id:'notify',label:'Intimar para ciência',recipients:step.recipients};
  else if(step.action==='serve')a={id:'serve',label:'Citar para contestação',roles:['Réu'],to:'defense',doc:'Contestação',days:15};
  else a=[...actions,...extraActions].find(a=>a.id===step.action);
  if(!a)throw new Error('A secretaria não reconheceu a providência '+step.action+'.');
  a={...a,roles:[...a.roles],evidence:step.evidence,when:step.when,automatic:true};
  if(a.id==='answerEmbargos'){if(!state.embargos)throw new Error('Não há embargos de declaração juntados para manifestação.');a.roles=[state.embargos.role==='Autora'?'Réu':'Autora'];}
  if(a.id==='appealAnswer'){if(!state.appeal)throw new Error('Não há apelação juntada para contrarrazões.');a.roles=[state.appeal.role==='Autora'?'Réu':'Autora'];}
  if(a.id==='settlementAnswer'){if(!state.settlement)throw new Error('Não há proposta de acordo juntada.');a.roles=[state.settlement.role==='Autora'?'Réu':'Autora'];}
  if(a.id==='resolveEmbargos'&&!state.embargos)throw new Error('Não há embargos pendentes de julgamento.');
  if(step.recipients.length&&a.roles.length&&!a.roles.includes('Secretaria'))a.roles=step.recipients;
  if(step.days!==null)a.days=step.days;
  if(['reply','amend','reconventionReply','appealAnswer','serve'].includes(a.id)&&a.days===undefined)a.days=15;
  if(a.id==='answerEmbargos'&&a.days===undefined)a.days=5;
  planned.push(a);
 }
 if(!planned.length&&type==='Sentença')planned.push({...actions.find(a=>a.id==='sentence'),automatic:true});
 const meaningful=planned;
 return {actions:meaningful,first:meaningful[0]||{...genericRecord},automatic:true,returnRequested:planned.some(a=>a.id==='return')};
}
