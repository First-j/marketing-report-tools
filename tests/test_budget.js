"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { calculate:C } = require("../budget-core.js");
const fs=require("node:fs"),path=require("node:path");
const csv=fs.readFileSync(path.join(__dirname,"../examples/budget-demo.csv"),"utf8");
const baseline={budget:"12000",start:"2027-02-01",end:"2027-02-14",asOf:"2027-02-07",weights:[2,2,2,2,2,1,1],csv};
const calc=p=>C({...baseline,...p}), h="date,spend,status\n";
const cents=n=>BigInt(n.replace(".","")),sum=(arr,k)=>arr.reduce((s,r)=>s+cents(r[k]),0n);
test("weighted fortnight: spend ahead of plan, not over budget",()=>{
 const r=calc({});assert.deepEqual([r.known,r.planned,r.delta,r.remaining,r.requiredMean,r.scenario,r.scenario7,r.state],
 ["6800.00","6000.00","800.00","5200.00","742.86","13600.00","13600.00","ahead_of_plan"]);
 assert.equal(sum(r.rows,"plan"),1200000n);assert.equal(sum(r.rows.slice(7),"cap"),520000n);
});
test("partial plus missing: no fictitious balance, caps or projections",()=>{
 const r=calc({csv:csv.replace("2027-02-03,1210,final\n","").replace("300,final","100,partial")});
 assert.equal(r.state,"incomplete");assert.equal(r.known,"5390.00");assert.equal(r.missing,1);assert.equal(r.partial,1);
 for(const k of ["actual","delta","remaining","requiredMean","scenario","scenario7","unallocated"])assert.equal(r[k],null,k);
 assert.ok(r.rows.every(x=>x.cap===null));assert.equal(r.rows[6].status,"partial");assert.equal(r.rows[2].status,"missing");
});
test("known overspend is reported even when input incomplete",()=>{
 const r=calc({budget:"500",csv:h+"2027-02-01,520,partial"});assert.equal(r.state,"over_budget");assert.equal(r.excessAtLeast,"20.00");assert.equal(r.remaining,null);
});
test("complete overspend: signed remaining, future caps zero",()=>{
 const r=calc({budget:"6500"});assert.equal(r.remaining,"-300.00");assert.equal(r.requiredMean,"0.00");assert.ok(r.rows.slice(7).every(x=>x.cap==="0.00"));
});
test("zero budget, zero closed day, empty ledger are distinct",()=>{
 const A={asOf:baseline.start,budget:"0"};const z=calc({...A,csv:h+"2027-02-01,0,final"});assert.equal(z.state,"at_limit");assert.equal(z.actual,"0.00");assert.equal(z.requiredMean,"0.00");
 assert.equal(calc({...A,csv:h+"2027-02-01,0.01,final"}).excessAtLeast,"0.01");assert.equal(calc({...A,csv:h}).state,"incomplete");
});
test("seasonal/changed pace: all-history and trailing-seven scenarios differ",()=>{
 const r=calc({asOf:"2027-02-08",csv:csv+"2027-02-08,0,final"});assert.equal(r.scenario,"11900.00");assert.equal(r.scenario7,"11557.14");
});
test("last day closes with no forecasts; single-day plan",()=>{
 const r=calc({end:baseline.start,asOf:baseline.start,csv:h+"2027-02-01,0,final"}); assert.equal(r.rows[0].plan,"12000.00");assert.equal(r.left,0);
 for(const k of ["requiredMean","scenario","scenario7"])assert.equal(r[k],null);assert.equal(r.remaining,"12000.00");
});
test("zero future weights keep positive residual unallocated; count off-plan expense",()=>{
 const r=calc({end:"2027-02-07",asOf:"2027-02-06",weights:[1,1,1,1,1,0,0],csv:csv.replace("2027-02-07,300,final\n","")});
 assert.equal(r.unallocated,"5500.00");assert.equal(r.rows.at(-1).cap,null);assert.equal(r.offPlan,1);
});
test("leap February, DST and year-crossing are UTC calendar days",()=>{
 for(const [a,z,n] of [["2024-02-28","2024-03-01",3],["2025-03-08","2025-03-10",3],["2026-12-31","2027-01-02",3],["0001-01-01","0001-01-02",2]]){
  const r=calc({start:a,end:z,asOf:a,csv:h+a+",0,final"});assert.equal(r.days,n);assert.equal(r.rows.at(-1).date,z);
 }
});
test("strict date/cutoff/row ranges reject silently misleading input",()=>{
 for(const d of ["1900-02-29","0000-01-01","2025-02-29","2027-02-02T09:00:00Z","01.02.2027"])assert.throws(()=>calc({start:d}));
 for(const o of [{asOf:"2027-01-31"},{asOf:"2027-02-15"},{end:"2028-03-01"},{end:"2027-01-01"},{csv:csv+"2027-02-08,1,final"},{csv:csv+"2026-12-01,1,final"}])assert.throws(()=>calc(o));
});
test("invalid amounts, duplicates, headers, weights, statuses and malformed CSV fail closed",()=>{
 for(const n of ["", "NaN", "Infinity", "-0.01", "1e3", "1.001", "1 000","1000000000000000"])assert.throws(()=>calc({budget:n}));
 for(const v of [csv+"2027-02-01,12,final",h+"2027-02-01,-1,final",h+"2027-02-01,,final",h+"2027-02-01,0,yes",h+"2027-02-01,1,final,extra","date,spend,spend\n","date,spend,status,campaign\n",h+'2027-02-01,"3,final',h+"\0",h+"x".repeat(262144)])assert.throws(()=>calc({csv:v}));
 for(const w of [[],[0,0,0,0,0,0,0],[1,1,1,0,1,1,-1],[1,1,1,1,1,1,101],[1,1,1,1,1,1,0.5]])assert.throws(()=>calc({weights:w}));
});
test("BOM, localized/reordered headers, delimiter alternatives and comma decimals",()=>{
 for(const v of ["\uFEFFСтатус;Расход;Дата\r\nполный;1,45;2027-02-01","spend,date,status\n\"1,45\",2027-02-01,final","date|status|spend\n2027-02-01|final|1.45","date\tspend\tstatus\n2027-02-01\t1.45\tfinal"]){
 assert.equal(calc({asOf:baseline.start,csv:v}).actual,"1.45");}
});
test("large cent values stay exact above JS safe integer",()=>{
 const n="999999999999999.99";const r=calc({budget:n,asOf:baseline.start,csv:h+"2027-02-01,999999999999999.98,final"});
 assert.equal(sum(r.rows,"plan"),99999999999999999n);assert.equal(r.remaining,"0.01");assert.equal(sum(r.rows.slice(1),"cap"),1n);
});
test("integer-cent allocation conserves both budgets across 120 calendars",()=>{
 for(let i=1;i<=120;i++){const n=(i*17)%28+2, cut=(i*11)%(n-1)+1;const date=k=>new Date(Date.UTC(2027,0,k)).toISOString().slice(0,10);
  const weights=Array.from({length:7},(_,j)=>1+(i*(j+3))%5);let v=h;
  for(let k=1;k<=cut;k++)v+=date(k)+",0.01,final\n";
  const r=calc({budget:"96."+String(i%100).padStart(2,"0"),start:date(1),end:date(n),asOf:date(cut),weights,csv:v});
  assert.equal(sum(r.rows,"plan"),cents(r.budget));assert.equal(sum(r.rows.slice(cut),"cap"),cents(r.remaining));
  assert.equal(r.rows.at(-1).cumulativePlan,r.budget);
 }
});
