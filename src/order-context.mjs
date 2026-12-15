// Only an express incorporation reactivates an earlier order. History alone is not a new command.
export function orderContext(body,transcript=[],currentEvent=Infinity){
 const judicial=transcript.filter(d=>d.actor==='Usuário-juiz'&&d.body&&['Despacho','Decisão interlocutória','Sentença'].includes(d.title)&&d.id<currentEvent);
 const sources=[],visiting=new Set();
 function visit(text,parent){
  for(const line of text.split(/[\n;]+/)){
   if(!/(?:cumpra|cumpram|cumprimento|observe|reit[eé]r)/i.test(line)||/\b(?:não|revogo|revogada|suspendo)\b/i.test(line))continue;
   for(const m of line.matchAll(/eventos?\s*(?:n[ºo°.]?\s*)?(\d+)/gi)){
    const id=Number(m[1]);if(id>=parent||visiting.has(id))throw new Error('Referência circular ou posterior na ordem de cumprimento do evento '+id+'.');
    if(sources.some(s=>s.event===id))continue;
    const doc=judicial.find(d=>d.id===id);if(!doc)throw new Error('A ordem remete ao evento '+id+', mas não foi localizado pronunciamento judicial nesse evento.');
    if(sources.length>=8)throw new Error('A ordem incorpora mais de oito pronunciamentos. Revise as referências antes do cumprimento.');
    visiting.add(id);sources.push({event:id,type:doc.title,body:doc.body});visit(doc.body,id);visiting.delete(id);
   }
  }
 }
 visit(body,currentEvent);
 return {sources,proofBody:[body,...sources.map(s=>s.body)].join('\n\n'),history:judicial.map(d=>({event:d.id,type:d.title,body:d.body}))};
}
