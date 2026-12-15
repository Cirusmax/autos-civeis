export const court = {
  power: 'Poder Judiciário',
  institution: 'Tribunal de Justiça do Estado de Minas Gerais',
  unit: '1ª Vara Cível da Comarca de Vila Aurora',
  address: 'Rua da Justiça, 120 - Centro - Vila Aurora/MG',
  judge: 'Thiago Aquino',
  judgeUser: 'mag0001',
  clerk: 'Mariana Tavares',
  clerkUser: 'sec0001',
  bailiff: 'Carlos Henrique Andrade',
  bailiffUser: 'oj0001',
  claimantCounsel: 'Camila Nogueira',
  claimantUser: 'adv0001',
  defendantCounsel: 'Rafael Mendes',
  defendantUser: 'adv0002'
};
export function actTitle(type){return ['Despacho','Decisão interlocutória'].includes(type)?'DESPACHO/DECISÃO':type.toUpperCase();}
export function headerData(facts,type){return {power:court.power,institution:court.institution,unit:court.unit,address:court.address,process:`${facts.class.toUpperCase()} Nº ${facts.number}/MG`,claimant:facts.claimant,defendant:facts.defendant,title:actTitle(type)};}
export const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function headerHtml(facts,type){const h=headerData(facts,type);return `<div class="court-letterhead"><img class="court-emblem" src="/assets/brasao-mg.png" alt="Brasão de Minas Gerais"><strong>${escapeHtml(h.power)}<br>${escapeHtml(h.institution)}<br>${escapeHtml(h.unit)}</strong><div class="court-address">${escapeHtml(h.address)}</div></div><section class="court-identification"><b>${escapeHtml(h.process)}</b><div>AUTOR: ${escapeHtml(h.claimant.toUpperCase())}</div><div>RÉU: ${escapeHtml(h.defendant.toUpperCase())}</div></section><h1 class="court-act-title">${escapeHtml(h.title)}</h1>`;}
