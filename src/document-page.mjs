import { headerHtml,escapeHtml as esc,court } from './court.mjs';
import {exhibit,exhibitHtml,identification} from './exhibits.mjs';
export function documentPage(doc,facts){
  const author=doc.author==='Usuário-juiz'?court.judge:doc.author;
  const template=exhibit(doc);
  const official=!template||template.kind==='court';
  const title=official?headerHtml(facts,doc.title):
    `<header><div class="origin">${esc(author)}</div><h1>${esc(template.heading)}</h1>${template.heading.toLocaleLowerCase('pt-BR')!==doc.title.toLocaleLowerCase('pt-BR')?'<div class="caption">'+esc(doc.title)+'</div>':''}</header>`;
  const parties=template?.kind==='pleading'?'<section class="court-identification">'+identification(facts).map(line=>'<div>'+esc(line)+'</div>').join('')+'</section>':'';
  const content=template?exhibitHtml(template):doc.body.split(/\n\n+/).map(p=>`<p>${esc(p)}</p>`).join('');
  const signature=!template?`<div class="document-signature">${esc(author)}${['Despacho','Decisão interlocutória','Sentença'].includes(doc.title)?'<br>Juiz de Direito':''}</div>`:'';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${esc(doc.event_id)} - ${esc(doc.code)}</title><link rel="stylesheet" href="/document.css"></head>
    <body><article id="leitor" class="${template?'exhibit '+template.kind+(template.formal?' formal':''):''}">
    ${title}${parties}<div class="${template?'exhibit-body':'document-content'}">${content}</div>${signature}
    <footer>Documento ${esc(doc.code)}, evento ${esc(doc.event_id)} · ${esc(facts.number)} · Ambiente de treinamento</footer>
    ${template?'<details><summary>Texto integral</summary><pre>'+esc(doc.body)+'</pre></details>':''}</article>
    <div class="toolbar"><a href="/api/document/${encodeURIComponent(doc.id)}?format=pdf" target="_blank" rel="noopener">Abrir / salvar PDF</a></div></body></html>`;
}
