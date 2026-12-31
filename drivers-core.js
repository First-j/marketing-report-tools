/* Exact rational arithmetic and symmetric product decomposition. No dependencies. */
"use strict";
const MarketingDrivers = (() => {
  const abs = x => x < 0n ? -x : x;
  function gcd(a,b){ a=abs(a); b=abs(b); while(b) [a,b]=[b,a%b]; return a || 1n; }
  function rat(n,d=1n){if(d===0n) throw Error("Деление на ноль"); if(d<0n){n=-n; d=-d;} const g=gcd(n,d);return [n/g,d/g];}
  const add=(a,b)=>rat(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
  const sub=(a,b)=>rat(a[0]*b[1]-b[0]*a[1],a[1]*b[1]);
  const mul=(a,b)=>rat(a[0]*b[0],a[1]*b[1]);
  const div=(a,b)=>b[0]===0n?null:rat(a[0]*b[1],a[1]*b[0]);
  const exact=a=>a[0]+"/"+a[1];
  const scale=1000000n, zero=rat(0n);
  function micros(n){const v=abs(n);return (n<0n?"-":"")+String(v/scale)+(v%scale?"."+String(v%scale).padStart(6,"0").replace(/0+$/,""):"");}
  function fmt(a){if(a===null)return null; const n=abs(a[0])*scale;return micros((a[0]<0n?-1n:1n)*((2n*n+a[1])/(2n*a[1])));}
  const fields={impressions:"Показы",clicks:"Клики",conversions:"Конверсии",spend:"Расход",revenue:"Выручка"};
  function number(s,k){
    if(s==null || (typeof s==="string"&&!s.trim()))return null;
    if(typeof s!=="string"||s.length>36) throw Error(fields[k]+": требуется строка с неотрицательным числом");
    const m=/^\+?(\d{1,15}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,4})(?:[.,](\d{1,6}))?$/.exec(s.trim());
    if(!m)throw Error(fields[k]+": введите число, до 15 целых и 6 дробных знаков");
    const f=m[2]||"",v=rat(BigInt(m[1].replace(/[ \u00a0\u202f]/g,"")+f),10n**BigInt(f.length));
    if((k==="clicks"||k==="impressions")&&v[1]!==1n)throw Error(fields[k]+": ожидается целое число");
    return v;
  }
  function day(s){if(typeof s!=="string"||!/^\d{4}-\d\d-\d\d$/.test(s)||s.startsWith("0000"))throw Error("Проверьте даты обоих периодов");
    const t=Date.parse(s+"T00:00:00Z");if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==s)throw Error("Некорректная дата периода");return t/86400000;}
  function period(p){const start=day(p.start),end=day(p.end); if(end<start)throw Error("Конец периода раньше начала");
    const v={};for(const k of Object.keys(fields))v[k]=number(p[k],k);
    return {start,end,days:end-start+1,v};}
  const perms2=[[0,1],[1,0]],perms3=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  function decompose(old,next,delta){
    const n=old.length, permutations=n===2?perms2:perms3;
    const effects=old.map(()=>zero);
    for(const seq of permutations){const now=old.slice();for(const i of seq){let step=sub(next[i],now[i]);
      for(let j=0;j<n;j++)if(j!==i)step=mul(step,now[j]);effects[i]=add(effects[i],step);now[i]=next[i];}}
    const e=effects.map(v=>div(v,rat(BigInt(permutations.length))));
    if(sub(e.reduce(add,zero),delta)[0]!==0n)throw Error("Нарушено тождество суммы вкладов");
    // Round to a common micro-unit while preserving the displayed sum, also for negatives.
    const parts=e.map(([num,den],i)=>{const z=num*scale, floor=z>=0n?z/den:-((-z+den-1n)/den);return {i,floor,rem:z-floor*den,den};});
    const units=delta[0]*scale/delta[1]-parts.reduce((s,p)=>s+p.floor,0n);
    const order=parts.slice().sort((a,b)=>{const d=b.rem*a.den-a.rem*b.den;return d>0n?1:d<0n?-1:a.i-b.i;});
    for(let k=0;k<Number(units);k++)order[k].floor++;
    return parts.map((p,i)=>({effect:micros(p.floor),exact:exact(e[i])}));
  }
  const rate=(x,y)=>x===null||y===null?null:div(x,y);
  const specs=[
    {key:"conversions",names:["Показы","CTR","CVR"],percent:[false,true,true],values:v=>[v.impressions,rate(v.clicks,v.impressions),rate(v.conversions,v.clicks)]},
    {key:"spend",names:["Клики","Цена клика"],percent:[false,false],values:v=>[v.clicks,rate(v.spend,v.clicks)]},
    {key:"revenue",names:["Конверсии","Выручка на конверсию"],percent:[false,false],values:v=>[v.conversions,rate(v.revenue,v.conversions)]}
  ];
  function analyze(input){
    if(!input||!input.a||!input.b)throw Error("Нужны два периода");
    const a=period(input.a),b=period(input.b);
    if(a.end>=b.start)throw Error("Период B должен быть после A, без пересечения");
    if(a.days!==b.days)throw Error("Для сравнения абсолютных итогов нужны периоды равной продолжительности");
    if(!["conversions","spend","revenue"].some(k=>a.v[k]!==null&&b.v[k]!==null))throw Error("Для обоих периодов введите хотя бы один общий результат: конверсии, расход или выручка");
    if(input.confirmed!==true)throw Error("Сначала подтвердите сопоставимость двух периодов");
    const results=specs.map(s=>{
      const x=a.v[s.key],y=b.v[s.key],change=x===null||y===null?null:sub(y,x);
      const r={metric:s.key,label:fields[s.key],a:fmt(x),b:fmt(y),delta:fmt(change),pct:change===null||!x[0]?null:fmt(mul(div(change,x),rat(100n))),drivers:[],reason:null};
      if(change===null){r.reason="Нет результата в одном или обоих периодах.";return r;}
      if(s.key==="revenue"&&input.revenueLinked!==true){r.reason="Не подтверждено, что выручка относится к этим конверсиям.";return r;}
      const f=s.values(a.v),g=s.values(b.v);if([...f,...g].some(v=>v===null)){r.reason="Нет одного из факторов или его знаменатель равен нулю. Разложение не определено.";return r;}
      const eff=decompose(f,g,change);
      r.drivers=s.names.map((name,i)=>({name,a:fmt(mul(f[i],rat(s.percent[i]?100n:1n))),b:fmt(mul(g[i],rat(s.percent[i]?100n:1n))),percent:s.percent[i],...eff[i]}));
      return r;
    });
    const warnings=[];
    for(const [name,p] of [["A",a],["B",b]]){if(p.v.clicks&&p.v.impressions&&sub(p.v.clicks,p.v.impressions)[0]>0n)warnings.push(name+": кликов больше, чем показов. Сверьте определения метрик.");
      if(p.v.conversions&&p.v.clicks&&sub(p.v.conversions,p.v.clicks)[0]>0n)warnings.push(name+": конверсий больше, чем кликов; возможны повторные действия или иная атрибуция.");}
    return {periods:[{start:input.a.start,end:input.a.end},{start:input.b.start,end:input.b.end}],days:a.days,results,warnings};
  }
  return Object.freeze({analyze});
})();
if(typeof module!=="undefined"&&module.exports)module.exports=MarketingDrivers;
