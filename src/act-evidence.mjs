import {splitAt} from './ai-budget.mjs';
// The model chooses a source ID; only application code copies the signed text.
export function evidenceCatalog(sources,limit=1600){
 const entries=[];
 for(const source of sources){
  const body=source.body;if(typeof body!=='string')throw new Error('Texto de origem inválido.');
  for(let start=0;start<body.length;){
   const end=body.length-start<limit+20?body.length:start+splitAt(body.slice(start,start+limit),limit);
   const text=body.slice(start,end);entries.push({id:'T'+(entries.length+1),event:source.event??null,start,end,text});start=end;
  }
 }
 if(!entries.some(e=>e.text.trim()))throw new Error('O pronunciamento não contém texto para análise.');
 return entries;
}
export function splitEvidence(row){
 if(row.text.length<256)return null;
 const pos=splitAt(row.text,Math.floor(row.text.length/2));
 return [{...row,id:row.id+'a',text:row.text.slice(0,pos),end:row.start+pos},
  {...row,id:row.id+'b',text:row.text.slice(pos),start:row.start+pos}];
}
export function referencedSchema(schema,catalog){
 if(Array.isArray(schema))return schema.map(s=>referencedSchema(s,catalog));
 if(!schema||typeof schema!=='object')return schema;
 const copy=Object.fromEntries(Object.entries(schema).map(([k,v])=>[k,referencedSchema(v,catalog)]));
 if(copy.properties?.evidence){delete copy.properties.evidence;copy.properties.evidenceId={type:'string',enum:catalog.map(e=>e.id)};copy.required=copy.required.map(k=>k==='evidence'?'evidenceId':k);}
 return copy;
}
export function resolveEvidence(value,catalog){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('A IA não retornou uma classificação estruturada.');
 const result={};
 for(const[key,rows]of Object.entries(value)){
  if(!Array.isArray(rows))throw new Error('A IA não retornou listas válidas para a classificação.');
  result[key]=rows.map(row=>{const entry=catalog.find(e=>e.id===row?.evidenceId);if(!entry||Object.hasOwn(row,'evidence'))throw new Error('A IA indicou uma referência de texto inválida. Use somente os IDs de trechosOriginais.');const {evidenceId,...fields}=row;return {...fields,evidence:entry.text};});
 }
 return result;
}
