/* One budget envelope, one daily series. All money is held in hundredths. */
"use strict";
const BudgetPacing = (() => {
  const shared = typeof module !== "undefined" && module.exports ? require("./audit-core.js") : MarketingAudit;
  const { records, dateOK, strip } = shared.helpers;
  const DAY = 86400000, LIMIT = 256 * 1024, MAX_DAYS = 366;
  const fail = reason => { throw new Error(reason); };
  function day(s) {
    if (typeof s !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s) || !dateOK(s)) fail("Нужна существующая дата в формате ГГГГ-ММ-ДД.");
    return Date.parse(s+"T00:00:00Z") / DAY;
  }
  function iso(d) { return new Date(d*DAY).toISOString().slice(0,10); }
  function cents(s) {
    if(typeof s !== "string") fail("Введите неотрицательную сумму.");
    s=strip(s);
    if(!/^[0-9]{1,15}([.,][0-9]{1,2})?$/.test(s)) fail("Сумма: до 15 целых и 2 дробных знаков, без разделителей тысяч.");
    const [a,b=""]=s.split(/[.,]/);
    return BigInt(a)*100n+BigInt(b.padEnd(2,"0"));
  }
  function money(v) {if(v===null) return null; const n=v<0n?-v:v; return (v<0n?"-":"")+(n/100n)+"."+String(n%100n).padStart(2,"0");}
  function roundPos(a,b) {return (2n*a+b)/(2n*b);}
  const names={date:"date","дата":"date",spend:"spend","расход":"spend",status:"status","статус":"status"};
  function columns(row){
    if(!row || row.length!==3) return null;
    const keys=row.map(h=>names[strip(h).toLowerCase()]);
    return ["date","spend","status"].every(k=>keys.includes(k)) ? keys : null;
  }
  function daily(text,start,close) {
    if(typeof text!=="string" || text.length>LIMIT || new TextEncoder().encode(text).length>LIMIT) fail("CSV больше 256 КиБ.");
    text=text.replace(/^\uFEFF/,""); if(text.includes("\0")) fail("Нужен CSV в кодировке UTF-8.");
    let iter=null,keys;
    for(const sep of [",",";","\t","|"]) {
      let it=records(text,sep), h;
      try { h=columns(it.next().value?.[1]); } catch { continue; }
      if(h){ if(iter) fail("Неоднозначный разделитель."); iter=it; keys=h; }
    }
    if(!iter) fail("Заголовок CSV: date,spend,status. Ровно три поля, без строк итогов.");
    const result=new Map();
    for(const [line,row] of iter){
      if(!row.length)continue;
      try {
        if(row.length!==3)fail("Число ячеек отличается от заголовка.");
        const d=day(strip(row[keys.indexOf("date")])); 
        if(d<start||d>close)fail("Дата вне периода от старта до среза.");
        if(result.has(d))fail("Повтор даты: нужен один итог на день, без пересекающихся строк.");
        const s=strip(row[keys.indexOf("status")]).toLowerCase();
        if(!["final","partial","полный","неполный"].includes(s))fail("Статус должен быть final или partial.");
        result.set(d,{v:cents(row[keys.indexOf("spend")]),complete:s==="final"||s==="полный"});
      } catch(e){fail("Строка "+line+": "+e.message);}
    }
    return result;
  }
  function calculate({start,end,asOf,budget,weights,csv}) {
    const a=day(start), z=day(end), c=day(asOf), N=z-a+1;
    if(N<1||N>MAX_DAYS)fail("Длина периода должна быть от 1 до 366 календарных дней.");
    if(c<a||c>z)fail("Дата среза должна попадать в выбранный период.");
    if(!Array.isArray(weights)||weights.length!==7||!weights.every(x=>Number.isInteger(x)&&x>=0&&x<=100))fail("Введите 7 целых весов от 0 до 100 (Пн–Вс).");
    const B=cents(budget), raw=daily(csv,a,c), elapsed=c-a+1, left=z-c;
    const ws=Array.from({length:N},(_,i)=>BigInt(weights[(new Date((a+i)*DAY).getUTCDay()+6)%7]));
    const W=ws.reduce((s,v)=>s+v,0n);
    if(W===0n)fail("За выбранный период нет ни одного дня с ненулевым весом.");
    const W0=ws.slice(0,elapsed).reduce((s,v)=>s+v,0n), W1=W-W0;
    let known=0n,missing=0,partial=0,offPlan=0;
    for(let i=0;i<elapsed;i++){
      const item=raw.get(i+a); if(!item){missing++;continue;}
      if(!item.complete)partial++; known+=item.v;
      if(item.v>0n && ws[i]===0n)offPlan++;
    }
    const complete=!missing&&!partial, actual=complete?known:null, rem=complete?B-known:null;
    const plan=B*W0/W;
    const sev=known>B?"over_budget":!complete?"incomplete":rem===0n?"at_limit":known>plan?"ahead_of_plan":known<plan?"behind_plan":"on_plan";
    // Integer prefix differences conserve the exact budget including the final cent.
    let cum=0n, prev=0n, fw=0n, fr=0n;
    const rows=ws.map((w,i)=>{
      cum+=w; const target=B*cum/W, allocation=target-prev;prev=target;
      const item=raw.get(i+a);let replan=null;
      if(i>=elapsed && complete && (rem<=0n||W1>0n)){
        fw+=w; const newCap=rem>0n?rem*fw/W1:0n;replan=newCap-fr;fr=newCap;
      }
      return {date:iso(a+i),weight:Number(w),plan:money(allocation),cumulativePlan:money(target),
        actual:item?money(item.v):null,status:i>=elapsed?"future":!item?"missing":item.complete?"final":"partial",cap:money(replan)};
    });
    const scenario7=complete&&elapsed>=7&&left>0 ? known+roundPos(Array.from({length:7},(_,i)=>raw.get(c-i).v).reduce((s,v)=>s+v,0n)*BigInt(left),7n):null;
    const scenario=complete&&left>0?known+roundPos(known*BigInt(left),BigInt(elapsed)):null;
    return {days:N,elapsed,left,missing,partial,complete,offPlan,state:sev,budget:money(B),known:money(known),actual:money(actual),
      planned:money(plan),delta:money(complete?known-plan:null),remaining:money(rem),excessAtLeast:money(known>B?known-B:0n),
      requiredMean:money(complete&&left ? roundPos(rem>0n?rem:0n,BigInt(left)):null),
      scenario:money(scenario),scenario7:money(scenario7),unallocated:money(!complete?null:rem>0n&&W1===0n?rem:0n), rows};
  }
  return Object.freeze({calculate,LIMIT});
})();
if(typeof module!=="undefined"&&module.exports) module.exports=BudgetPacing;
