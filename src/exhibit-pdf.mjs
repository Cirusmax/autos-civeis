import {StandardFonts,rgb} from 'pdf-lib';
import {identification} from './exhibits.mjs';

const color=(r,g,b)=>rgb(r/255,g/255,b/255);
const normal=color(33,43,54),muted=color(82,99,112),rule=color(212,222,229),white=rgb(1,1,1);

// Keep a narrow column, a long account identifier or an extensive transcript
// readable across pages without silently dropping the end of a cell.
export function wrap(value,face,size,width){
  const lines=[];
  let line='';
  const fits=text=>face.widthOfTextAtSize(text,size)<=width;
  for(const token of value.split(/\s+/)){
    if(!token)continue;
    if(line&&token.length<140&&fits(line+' '+token)){line+=' '+token;continue;}
    if(line)lines.push(line);
    line='';
    if(token.length<140&&fits(token)){line=token;continue;}
    for(const char of token){
      if(line&&!fits(line+char)){lines.push(line);line='';}
      line+=char;
    }
  }
  lines.push(line);
  return lines;
}

export async function drawExhibit(pdf,doc,facts,template,options){
  const {clean}=options;
  const sans=await pdf.embedFont(StandardFonts.Helvetica);
  const heavy=await pdf.embedFont(StandardFonts.HelveticaBold);
  const {kind,formal}=template;
  const body=formal?options.font:sans, bold=formal?options.bold:heavy;
  const green=['account','receipt','chat'].includes(kind);
  const ink=green?color(11,91,80):formal?color(35,45,56):color(35,70,102);
  const tint=green?color(231,245,239):formal?color(244,245,246):color(236,243,249);
  const left=48,width=499,bottom=52;
  let {page,y}=options;
  const rect=(x,top,w,h,fill)=>page.drawRectangle({x,y:top-h,width:w,height:h,color:fill});
  const text=(str,x,top,size,face=sans,fill=normal)=>page.drawText(str,{x,y:top-size,font:face,size,color:fill});
  function start(first=false){
    page=pdf.addPage([595,842]);
    y=794;
    if(!first){
      text(clean(facts.number+'   /   '+doc.code+'   /   '+doc.title).slice(0,80),left,y,8,sans,muted);
      y-=19;rect(left,y,width,1,rule);y-=14;
    }
  }
  function reserve(height){if(y-height<bottom)start();}
  function paragraph(str,size,face,fill=normal,center=false){
    for(const line of wrap(clean(str),face,size,width)){
      reserve(size+5);
      text(line,left+(center?(width-face.widthOfTextAtSize(line,size))/2:0),y,size,face,fill);
      y-=size+5;
    }
  }
  if(!page){
    start(true);
    rect(left,y,width,4,ink);y-=17;
    paragraph(doc.author.toLocaleUpperCase('pt-BR'),10,heavy,ink,formal);
    y-=6;
    paragraph(template.heading,16,bold,ink,formal);
    if(template.heading.toLocaleLowerCase('pt-BR')!==doc.title.toLocaleLowerCase('pt-BR'))paragraph(doc.title,10,sans,muted,formal);
    y-=9;rect(left,y,width,1,ink);y-=17;
  }
  if(kind==='pleading')for(const line of identification(facts))paragraph(line,10,body);
  function cells(values,weights,mode,total=false){
    const columns=values.map((value,index)=>{
      const w=width*weights[index], label=mode==='field'&&index===0;
      const face=mode==='head'||total||label?heavy:sans;
      const fill=mode==='head'?white:label||total?ink:normal;
      const bg=mode==='head'?ink:label||total?tint:white;
      const right=index===values.length-1&&mode!=='field'&&['account','receipt','estimate'].includes(kind);
      return {w,face,fill,bg,right,lines:wrap(clean(value),face,10,w-16)};
    });
    const count=Math.max(...columns.map(col=>col.lines.length));
    let offset=0;
    while(offset<count){
      reserve(25);
      const n=Math.min(count-offset,Math.floor((y-bottom-11)/14));
      const h=n*14+11;
      let x=left;
      for(const col of columns){
        rect(x,y,col.w,h,col.bg);
        col.lines.slice(offset,offset+n).forEach((line,index)=>{
          const px=col.right?col.w-8-col.face.widthOfTextAtSize(line,10):8;
          text(line,x+px,y-5-index*14,10,col.face,col.fill);
        });
        x+=col.w;
      }
      y-=h;rect(left,y,width,.55,rule);offset+=n;
    }
  }
  function table(rows){
    const head=rows[0];
    const weights=head.length!==3?head.map(()=>1/head.length):
      /^data/i.test(head[0])?[.21,.52,.27]:/^hora/i.test(head[0])?[.18,.38,.44]:
      /^item/i.test(head[0])?[.49,.25,.26]:[.34,.33,.33];
    y-=10;reserve(50);
    cells(head,weights,'head');
    for(const row of rows.slice(1)){
      if(y-bottom<25){start();cells(head,weights,'head');}
      cells(row,weights,'row',/^total/i.test(row[0]));
    }
    y-=10;
  }
  function message(part){
    const w=width*.78,x=left+(part.right?width-w:0);
    const label=wrap(clean(part.speaker+'   /   '+part.date),heavy,9,w-22);
    const lines=wrap(clean(part.text),sans,11,w-22);
    const heading=label.length*13+13;
    if(heading>250){
      paragraph(part.speaker+'   /   '+part.date,10,heavy,ink);
      paragraph(part.text,11,sans);
      return;
    }
    let offset=0;
    while(offset<lines.length){
      reserve(heading+22);
      const n=Math.min(lines.length-offset,Math.floor((y-bottom-heading-5)/15));
      const h=heading+5+15*n;
      rect(x,y,w,h,part.right?tint:color(243,246,247));
      rect(x,y,2,h,part.right?ink:rule);
      label.forEach((line,i)=>text(line,x+11,y-7-i*13,9,heavy,ink));
      lines.slice(offset,offset+n).forEach((line,i)=>text(line,x+11,y-heading-i*15,11));
      offset+=n;y-=h+10;
    }
  }
  for(const part of template.parts){
    switch(part.type){
      case 'table':table(part.rows);break;
      case 'field':cells([part.label,part.text],[.3,.7],'field',part.total);break;
      case 'message':y-=4;message(part);break;
      case 'section':y-=11;reserve(40);paragraph(part.text,11,bold,ink);break;
      case 'text':y-=9;paragraph(part.text,formal?12:11,body);break;
    }
  }
}
