"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {analyze} = require("../drivers-core.js");
const day1={start:"2024-02-28",end:"2024-02-29"},day2={start:"2024-03-01",end:"2024-03-02"};
const base={impressions:"100000",clicks:"3000",conversions:"120",spend:"18000",revenue:"36000"};
const after={impressions:"120000",clicks:"3000",conversions:"150",spend:"19500",revenue:"43500"};
const go=(a={},b={},extra={})=>analyze({a:{...day1,...base,...a},b:{...day2,...after,...b},confirmed:true,revenueLinked:true,...extra});
const idx=(r,key)=>r.results.find(v=>v.metric===key);
const frac=s=>s.split("/").map(BigInt);
const plus=([a,b],[c,d])=>[a*d+b*c,b*d];
const eq=([a,b],[c,d])=>assert.equal(a*d,b*c);
const fixed=s=>{const z=s.replace("-","").split(".");return (s.startsWith("-")?-1n:1n)*(BigInt(z[0])*1000000n+BigInt((z[1]||"").padEnd(6,"0")));};
function verify(r){for(const line of r.results){if(line.reason)continue;const expected=fixed(line.delta);eq(line.drivers.map(d=>frac(d.exact)).reduce(plus,[0n,1n]),[expected,1000000n]);assert.equal(line.drivers.reduce((s,d)=>s+fixed(d.effect),0n),expected);}}
test("synthetic report, leap days, all exact and displayed totals",()=>{const r=go();assert.equal(r.days,2);assert.deepEqual(r.results.map(x=>x.delta),["30","1500","7500"]);verify(r);assert.deepEqual(idx(r,"spend").drivers.map(d=>d.effect),["0","1500"]);assert.equal(idx(r,"conversions").pct,"25");});
test("two-factor signed interaction uses midpoint, not replacement order",()=>{const r=go({clicks:"2",spend:"12"},{clicks:"4",spend:"32"});assert.deepEqual(idx(r,"spend").drivers.map(d=>d.exact),["14/1","6/1"]);verify(r);});
test("three-factor weighted closed-form oracle independent of permutation algorithm",()=>{const r=go({impressions:"100",clicks:"20",conversions:"4"},{impressions:"200",clicks:"80",conversions:"24"});const f=idx(r,"conversions").drivers;
// For the changed factor take endpoint products with weights 1/3 each and cross-products with weights 1/6 each.
eq(frac(f[0].exact),[23n,3n]);eq(frac(f[1].exact),[23n,3n]);eq(frac(f[2].exact),[14n,3n]);verify(r);});
test("constant factors are null players; constant results can hide opposing effects",()=>{const same=go(base,base);assert.ok(same.results.every(row=>row.drivers.every(d=>d.exact==="0/1")));const r=go({clicks:"3",spend:"9"},{clicks:"9",spend:"9"});assert.deepEqual(idx(r,"spend").drivers.map(d=>d.effect),["12","-12"]);verify(r);});
test("zero inputs preserve observed deltas and do not invent undefined rates",()=>{const r=go({impressions:"0",clicks:"0",conversions:"0",spend:"0",revenue:"0"});assert.deepEqual(r.results.map(x=>x.drivers.length),[0,0,0]);assert.equal(idx(r,"conversions").delta,"150");assert.equal(idx(r,"conversions").pct,null);const nonzero=go({conversions:"0",spend:"0",revenue:"0"});assert.deepEqual(nonzero.results.map(x=>x.drivers.length),[3,2,0]);verify(nonzero);});
test("absent results, absent factors and revenue not attributable are distinct",()=>{const r=go({revenue:"",spend:"",impressions:""});assert.equal(idx(r,"revenue").delta,null);assert.equal(idx(r,"conversions").delta,"30");assert.ok(idx(r,"conversions").reason);assert.equal(idx(go({}, {}, {revenueLinked:false}),"revenue").drivers.length,0);assert.throws(()=>go({spend:"",conversions:"",revenue:""}),/общий результат/);});
test("integer and decimal parsing, size limits, negative and malformed input",()=>{for(const x of ["-1","Infinity","1e8","12 34","1.2345678","9999999999999999","3xyz",true,2])assert.throws(()=>go({spend:x}));assert.throws(()=>go({impressions:"1.5"}));verify(go({impressions:"999999999999999",spend:"0,000001",conversions:"0.01"},{spend:"999 999 999 999 999,999999",conversions:"0.02"}));});
test("periods and provenance gate enforce comparable inputs",()=>{assert.throws(()=>go({start:"2023-02-29"}));assert.throws(()=>go({start:"2024-02-29"}),/равной/);assert.throws(()=>go({}, {start:"2024-02-29"}),/пересечения/);assert.throws(()=>go({}, {}, {confirmed:false}),/сопоставимость/);});
test("positive downstream counts with a zero denominator withhold only affected identities",()=>{const r=go({clicks:"0",conversions:"5",spend:"7"});assert.ok(r.warnings.length);assert.deepEqual(r.results.map(x=>x.drivers.length),[0,0,2]);verify(r);});
test("seeded property check: 180 signed comparisons, exact reversal and reported closure",()=>{let seed=117;function rng(n){seed=(seed*48271)%2147483647;return 1+seed%n;}function p(){const impressions=rng(1200),clicks=rng(impressions),conversions=rng(clicks);return {impressions:String(impressions),clicks:String(clicks),conversions:String(conversions),spend:rng(100000)+"."+String(rng(97)),revenue:rng(100000)+"."+String(rng(97))};}for(let i=0;i<180;i++){const a=p(),b=p(),r=go(a,b),rev=go(b,a);verify(r);verify(rev);for(const row of r.results)row.drivers.forEach((d,j)=>{const [u,v]=frac(idx(rev,row.metric).drivers[j].exact);eq(frac(d.exact),[-u,v]);});}});
