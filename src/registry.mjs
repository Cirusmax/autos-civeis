import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {mkdirSync,existsSync} from 'node:fs';
import {readdirSync} from 'node:fs';
import {Store} from './store.mjs';
import {randomUUID} from 'node:crypto';
export class Registry{
 constructor(dir){this.dir=dir;this.stores=new Map([['original',new Store(path.join(dir,'autos.sqlite'))]]);mkdirSync(path.join(dir,'cases'),{recursive:true});
  this.ledger=new DatabaseSync(path.join(dir,'vara.sqlite'));
  this.ledger.exec(`CREATE TABLE IF NOT EXISTS office(key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS intake(id TEXT PRIMARY KEY,job TEXT NOT NULL);`);
  for(const name of readdirSync(path.join(dir,'cases'))){if(/^[a-f0-9-]{36}\.sqlite$/.test(name))this.stores.set(name.slice(0,-7),new Store(path.join(dir,'cases',name)));}
 }
 read(key){return JSON.parse(this.ledger.prepare('SELECT value FROM office WHERE key=?').get(key)?.value||'null');}
 put(key,value){this.ledger.prepare('INSERT OR REPLACE INTO office VALUES(?,?)').run(key,JSON.stringify(value));}
 intake(){return this.ledger.prepare('SELECT * FROM intake').all().map(({id,job})=>[id,JSON.parse(job)]);}
 recordIntake(id,job){
  if(job)this.ledger.prepare('INSERT OR REPLACE INTO intake VALUES(?,?)').run(id,JSON.stringify(job));
  else this.ledger.prepare('DELETE FROM intake WHERE id=?').run(id);
 }
 get(id='original'){const s=this.stores.get(id);if(!s)throw new Error('Processo não encontrado.');return s;}
 list(){return [...this.stores.entries()].map(([id,s])=>{
  // The panel needs a count, not every event, document and deadline in every case.
  const v=s.raw();
  return {id,canMinute:s.canMinute(v),archived:!!v.archived,nextAt:v.archived?null:s.nextAt(),number:v.facts.number,title:v.facts.title,class:v.facts.class,subject:v.facts.subject,stage:v.stage,
   stageLabel:s.stageLabel(v),pending:!!(v.pending||v.analysisPending||v.noticeWait),draft:!!v.draft.body,clock:v.clock,
   due:!!v.pending?.jobs.some(j=>!j.done&&j.at<=v.clock),appealUntil:v.finalityWait?.until,
   events:s.db.prepare('SELECT count(*) AS count FROM events').get().count};
 });}
 create(fixture,id=randomUUID()){if(!/^[a-f0-9-]{36}$/.test(id))throw new Error('Identificador inválido.');const file=path.join(this.dir,'cases',id+'.sqlite');if(existsSync(file))throw new Error('Identificador já usado.');this.stores.set(id,new Store(file,fixture));return id;}
 ownerDocument(id){for(const [caseId,store]of this.stores){const doc=store.document(id);if(doc)return {caseId,store,doc};}return null;}
 close(){this.ledger.close();for(const s of this.stores.values())s.close();}
}
