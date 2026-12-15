import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {PDFDocument} from 'pdf-lib';
import {facts} from '../src/scenario.mjs';
import {court} from '../src/court.mjs';
import {documentPdf} from '../src/pdf.mjs';
import {documentPage} from '../src/document-page.mjs';
import {exhibit} from '../src/exhibits.mjs';

const doc=(code,title,body)=>({id:'abc',author:'Clara Ribeiro',event_id:4,code,title,body});
async function readPdf(d){
  const pdf=await PDFDocument.load(await documentPdf(d,facts));
  const pages=pdf.getPages().map(page=>{
    const stream=inflateSync(page.node.Contents().lookup(0).getContents()).toString();
    return [...stream.matchAll(/<([A-F0-9]+)> Tj/g)].map(m=>Buffer.from(m[1],'hex').toString('latin1')).join(' ');
  });
  return {pdf,text:pages.join(' ')};
}

test('anexos têm modelos próprios, sem atribuir ao Judiciário a emissão de provas particulares',async()=>{
  for(const [code,kind] of [['EXTR4','account'],['BO4','incident'],['CONTR4','contract'],['ORC5','estimate'],['LAUDO2','report'],['REC6','receipt'],['COMPEND3','service']]){
    const d=doc(code,'Documento de prova','IDENTIFICAÇÃO\nRegistro: 713-AB\nApresentado em 05/04/2027.');
    assert.equal(exhibit(d).kind,kind);
    const html=documentPage(d,facts);
    assert.doesNotMatch(html,/court-emblem/);
    assert.ok(html.includes(d.body));
    const {pdf,text}=await readPdf(d);
    assert.equal(pdf.getAuthor(),d.author);
    assert.match(text,/713-AB/);
    assert.match(text,/05\/04\/2027/);
  }
});

test('conversas preservam autoria, hora e texto e escapam a marcação do remetente',async()=>{
  const d=doc('MENS5','Mensagens','SOLICITAÇÃO DE REVISÃO\n[12/10/2026 10:35] Empresa <A>: Envio pendente.\n[12/10/2026 11:01] Maria: Recebi a sua mensagem.');
  const html=documentPage(d,facts);
  assert.match(html,/class="message reply"/);
  assert.match(html,/Empresa &lt;A&gt;/);
  assert.doesNotMatch(html,/Empresa <A>/);
  const {text}=await readPdf(d);
  assert.match(text,/10:35.*Envio pendente.*Maria.*11:01.*Recebi a sua mensagem/);
});

test('extrato extenso preserva colunas, códigos longos e a última transação ao paginar',async()=>{
  const entries=Array.from({length:88},(_,index)=>'12/02/2027 | Transação '+index+' | R$ 200,00');
  const d=doc('EXTR4','Extrato','EXTRATO\nData | Histórico | Valor\n'+entries.join('\n')+'\nIdentificador: '+'X'.repeat(800)+'\nConferido até a última linha.');
  const html=documentPage(d,facts);
  assert.match(html,/<th scope="col">Histórico<\/th>/);
  assert.match(html,/<td>Transação 87<\/td>/);
  const {pdf,text}=await readPdf(d);
  assert.ok(pdf.getPageCount()>=3);
  assert.match(text,/Transação 87/);
  assert.ok(text.replaceAll(' ','').includes('X'.repeat(800)));
  assert.match(text,/Conferido até a última linha/);
});

test('o ofício expedido mantém o cabeçalho do juízo e a resposta identifica o destinatário',async()=>{
  const letter=doc('OFIC1','Ofício','OFÍCIO\nDestinatário: Oficina Horizonte\nInforme a data de entrada do veículo.');
  const answer=doc('CERT1','Resposta ao ofício','RESPOSTA AO OFÍCIO\nData da diligência: 02/03/2027.');
  assert.match(documentPage(letter,facts),/court-emblem/);
  for(const code of ['PERIC1','OITIVA1'])assert.equal(exhibit({...letter,code}).kind,'court');
  assert.doesNotMatch(documentPage(answer,facts),/court-emblem/);
  const {text}=await readPdf(letter);
  assert.ok(text.includes(court.institution));
  assert.ok(text.includes('Oficina Horizonte'));
});
