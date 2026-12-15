import {escapeHtml as esc} from './court.mjs';

// Both formats use the original text. Presentation never fills in missing
// numbers, transactions, signatures or factual findings.
const kinds={
 EXTR:'account',COBR:'account',DEMONSTR:'account',REC:'receipt',NOTA:'receipt',ORC:'estimate',
 BO:'incident',BOP:'incident',REL:'statement',TEST:'statement',DECL:'statement',MENS:'chat',
 COMPEND:'service',CAD:'service',REG:'record',PROT:'record',ATEND:'record',HIST:'record',
 CONTR:'contract',LOC:'contract',PROC:'contract',LAUDO:'report',IMAG:'report',CRO:'report',
 OFIC:'court',MAND:'court',OITIVA:'court',PERIC:'court',RESP:'letter',
 INIC:'pleading',CONT:'pleading',REPLICA:'pleading',PET:'pleading',APELACAO:'pleading',
 AGRAVO:'pleading',CONTRAZ:'pleading',EMBDECL:'pleading',EMENDAINIC:'pleading'
};
export const formalKinds=new Set(['statement','contract','pleading','letter','court']);
export const identification=facts=>['Processo nº '+facts.number,'AUTOR: '+facts.claimant.toUpperCase(),'RÉU: '+facts.defendant.toUpperCase()];
const uppercase=line=>line.length<=110&&/\p{L}/u.test(line)&&line===line.toLocaleUpperCase('pt-BR')&&!line.includes(':');
export function exhibit(doc){
  if(doc.source==='Ato escrito pelo usuário'||['Despacho','Decisão interlocutória','Sentença'].includes(doc.title))return null;
  const prefix=String(doc.code).replace(/\d+$/,'').toUpperCase();
  const kind=/^Resposta ao ofício/i.test(doc.title)?'letter':kinds[prefix];
  if(!kind)return null;
  const lines=doc.body.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const heading=kind!=='pleading'&&lines.length&&uppercase(lines[0])?lines.shift():doc.title;
  const parts=[];
  let firstSpeaker;
  for(const line of lines){
    const row=line.includes(' | ')?line.split(/\s*\|\s*/):[];
    if(row.length>=2&&row.length<=6){
      const last=parts.at(-1);
      if(last?.type==='table'&&last.rows[0].length===row.length)last.rows.push(row);
      else parts.push({type:'table',rows:[row]});
      continue;
    }
    const message=kind==='chat'&&line.match(/^(?:\[([^\]]+)\]|(\d\d\/\d\d\/\d{4})\s+[—-])\s+([^:]+):\s*(.+)$/);
    if(message){
      firstSpeaker??=message[3];
      parts.push({type:'message',date:message[1]||message[2],speaker:message[3],text:message[4],right:message[3]!==firstSpeaker});
      continue;
    }
    const field=line.match(/^([\p{L}][^:]{0,50}):\s+(.+)$/u);
    if(field&&kind!=='pleading')parts.push({type:'field',label:field[1],text:field[2],total:/^(total|valor recebido|saldo final)/i.test(field[1])});
    else parts.push({type:uppercase(line)?'section':'text',text:line});
  }
  return {kind,heading,parts,formal:formalKinds.has(kind)};
}

export function exhibitHtml(template){
  return template.parts.map(part=>{
    if(part.type==='field')return `<div class="field${part.total?' total':''}"><b>${esc(part.label)}</b><span>${esc(part.text)}</span></div>`;
    if(part.type==='table'){
      const [headers,...rows]=part.rows;
      return `<div class="grid"><table><thead><tr>${headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')}</tr></thead>
        <tbody>${rows.map(row=>'<tr'+(/^total/i.test(row[0])?' class="total"':'')+'>'+row.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
    }
    if(part.type==='message')return `<div class="message${part.right?' reply':''}"><div><strong>${esc(part.speaker)}</strong><span>${esc(part.date)}</span></div>${esc(part.text)}</div>`;
    return part.type==='section'?'<h2>'+esc(part.text)+'</h2>':'<p>'+esc(part.text)+'</p>';
  }).join('');
}
