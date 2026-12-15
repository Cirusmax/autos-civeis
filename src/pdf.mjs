import { PDFDocument,StandardFonts,rgb } from 'pdf-lib';
import { facts as defaultFacts } from './scenario.mjs';
import { headerData,court } from './court.mjs';
import {readFileSync} from 'node:fs';
import {exhibit} from './exhibits.mjs';
import {drawExhibit,wrap} from './exhibit-pdf.mjs';
export async function documentPdf(doc,facts=defaultFacts){
  const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.TimesRoman);const bold=await pdf.embedFont(StandardFonts.TimesRomanBold);const h=headerData(facts,doc.title);
  pdf.setTitle(`${h.title} - ${facts.number}`);pdf.setAuthor(doc.author);pdf.setSubject(h.unit);
  const template=exhibit(doc);
  const official=!template||template.kind==='court';
  const emblem=official?await pdf.embedPng(readFileSync(new URL('../public/assets/brasao-mg.png',import.meta.url))):null;
  const clean=s=>String(s).normalize('NFC').replace(/\r\n?/g,'\n').replace(/[^\x20-\x7e\xa0-\xff\n•–—“”‘’…]/gu,'-');
  const margin=48,width=595,height=842;let page,y;
  const center=(text,size,face)=>{const value=clean(text);const fitted=Math.min(size,(width-2*margin)*size/Math.max(1,face.widthOfTextAtSize(value,size)));page.drawText(value,{x:(width-face.widthOfTextAtSize(value,fitted))/2,y,size:fitted,font:face});y-=size+4;};
  function next(first=false){page=pdf.addPage([width,height]);y=height-48;if(first){page.drawImage(emblem,{x:(width-50)/2,y:y-50,width:50,height:50});y-=68;center(h.power,13,bold);center(h.institution,13,bold);center(h.unit,13,bold);y-=5;center(h.address,8,font);y-=28;
      page.drawText(clean(h.process),{x:margin,y,size:10,font:bold});y-=22;
      for(const text of [`AUTOR: ${h.claimant.toUpperCase()}`,`RÉU: ${h.defendant.toUpperCase()}`]){page.drawText(clean(text),{x:margin,y,size:10,font});y-=16;}y-=22;center(h.title,16,bold);y-=16;
    }else{page.drawText(clean(`${facts.number} - ${doc.title}`),{x:margin,y,size:9,font});y-=28;}}
  if(official)next(true);
  if(template){
    await drawExhibit(pdf,doc,facts,template,{font,bold,page,y,clean});
  }else{
    for(const paragraph of clean(doc.body).split('\n')){
      for(const line of wrap(paragraph,font,12,width-2*margin)){
        if(y<60)next();
        page.drawText(line,{x:margin,y,size:12,font});
        y-=16;
      }
      y-=2;
    }
    y-=12;if(y<90)next();const author=doc.author==='Usuário-juiz'?court.judge:doc.author;center(author,11,bold);
    if(['Despacho','Decisão interlocutória','Sentença'].includes(doc.title))center('Juiz de Direito',10,font);
  }
  for(const [i,p] of pdf.getPages().entries())p.drawText(`Ambiente de treinamento | ${doc.event_id} - ${doc.code} | ${i+1}/${pdf.getPageCount()}`,{x:margin,y:24,size:8,font,color:rgb(.45,.45,.45)});
  return pdf.save();
}
export async function eventPdf(documents,facts=defaultFacts){
  const bundle=await PDFDocument.create();
  for(const doc of documents){const source=await PDFDocument.load(await documentPdf(doc,facts));const pages=await bundle.copyPages(source,source.getPageIndices());for(const page of pages)bundle.addPage(page);}
  return bundle.save();
}
