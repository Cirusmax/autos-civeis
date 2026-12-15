export const day=stamp=>new Date(stamp).toISOString().slice(0,10);
export const nationalHolidays=['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'];
const courtDays=new Map();
// Gregorian Easter. LC/MG 59, art. 313 §5 and TJMG Resolution 458/2004, art. 1.
function courtHolidays(year){
 if(!courtDays.has(year)){
  const a=year%19,b=Math.floor(year/100),c=year%100;
  const h=(19*a+b-Math.floor(b/4)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30;
  const l=(32+2*(b%4)+2*Math.floor(c/4)-h-c%4)%7;
  const n=h+l-7*Math.floor((a+11*h+22*l)/451)+114;
  const easter=Date.UTC(year,Math.floor(n/31)-1,n%31+1);
  courtDays.set(year,new Set([year+'-12-08',...[-48,-47,-46,-4,-3,-2].map(offset=>day(easter+offset*86400000))]));
 }
 return courtDays.get(year);
}
export function workingDate(stamp,holidays=[],legacy=false){
 const d=new Date(stamp),date=day(d);
 return ![0,6].includes(d.getUTCDay())&&!(d.getUTCMonth()===11&&d.getUTCDate()>=20)
  &&!(d.getUTCMonth()===0&&d.getUTCDate()<=20)&&!nationalHolidays.includes(date.slice(5))
  &&!holidays.includes(date)&&(legacy||!courtHolidays(d.getUTCFullYear()).has(date));
}
export function plusDays(stamp,days){const d=new Date(stamp);d.setUTCDate(d.getUTCDate()+days);return d.toISOString();}
export function businessDate(stamp,days,holidays=[],legacy=false){let d=new Date(stamp);d.setUTCHours(15,0,0,0);for(let n=0;n<days;n++){do{d=new Date(plusDays(d,1));}while(!workingDate(d,holidays,legacy));}return d.toISOString();}
export function deadlineWindow(stamp,days,holidays=[],legacy=false){return {start:day(businessDate(stamp,1,holidays,legacy)),end:day(businessDate(stamp,days,holidays,legacy))};}
export function endOfDeadline(stamp,days,holidays=[]){return deadlineWindow(stamp,days,holidays).end+'T23:59:59-03:00';}
export function validateHolidays(values){if(!Array.isArray(values)||values.length>1000||values.some(v=>typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||day(v)!==v))throw new Error('Informe feriados como datas válidas AAAA-MM-DD.');return [...new Set(values)].sort();}
