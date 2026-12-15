import {makeDeepCase} from './deep-cases.mjs';

// One-time intake for this office. Existing cases belong to the user. They
// count toward capacity, and a future archive never triggers a replacement.
export function openDocket(registry){
 const marker='first-docket-v1';
 let plan=registry.read(marker);
 if(plan?.complete)return [];
 if(!plan){
  const active=registry.list().filter(row=>!row.archived);
  const clock=(active.length?active:registry.list()).map(row=>row.clock).sort().at(-1);
  const topics=['traffic','negative','contract'].slice(0,Math.max(0,4-active.length));
  const rows=topics.map(type=>({type,seed:crypto.randomUUID(),id:crypto.randomUUID()}));
  plan={clock,rows};registry.put(marker,plan);
 }
 const created=[];
 for(const {type,seed,id}of plan.rows){
  if(registry.stores.has(id))continue;
  const fixture=makeDeepCase(type,plan.clock,seed);
  registry.create(fixture,id);created.push(id);
 }
 registry.put(marker,{complete:true,ids:plan.rows.map(row=>row.id)});
 return created;
}
