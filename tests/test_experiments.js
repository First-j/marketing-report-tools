'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {analyze,plan}=require('../experiments-core.js');
const base={nA:2500,xA:250,nB:2500,xB:350,planA:50,threshold:1,independent:true,fixed:true,complete:true};
const run=o=>analyze({...base,...o});
const near=(v,w,e=2e-14)=>assert.ok(Math.abs(v-w)<e, v+' != '+w);
test('reference: independent Wilson (SciPy) and Newcombe method 10',()=>{
  const r=run({nA:1100,xA:99,nB:1200,xB:138});
  near(r.a.lo,.07448414871481222);near(r.a.hi,.10836951854672962);near(r.b.lo,.09816549603152686);near(r.b.hi,.13429157443257905);
  near(r.d,.025);near(r.lo,.00008334421510018675);near(r.hi,.049756948220485514);near(r.relative,.025/.09);
});
test('signal, practical uncertainty vs uncertainty of direction and negative effect',()=>{
  assert.equal(run({}).status,'above_practical');assert.equal(run({threshold:5}).status,'uncertain_practical');
  assert.equal(run({xB:250}).status,'uncertain_direction');
  assert.equal(run({xA:350,xB:250}).status,'below_practical');
});
test('symmetric swapping of arm labels',()=>{
  const r=run({}),s=run({xA:350,xB:250});near(s.d,-r.d);near(s.lo,-r.hi);near(s.hi,-r.lo);
});
test('sparse and boundary intervals are finite; zero baseline has no relative difference',()=>{
  for(const [xA,xB,lo,hi] of [[0,1,-.18942835274958883,.4041500267952385],[10,0,-1,-.6075093504305242]]) {
    const r=run({nA:10,nB:10,xA,xB});near(r.lo,lo);near(r.hi,hi);assert.equal(r.status,'blocked');
    if(xA===0)assert.equal(r.relative,null);
  }
  for(const x of [0,100]) {const r=run({nA:100,nB:100,xA:x,xB:x});assert.equal(r.status,'blocked');assert.ok(r.lo<0&&r.hi>0);}
});
test('endpoints and physical bounds over a small integer lattice',()=>{
  for(let na=1;na<=12;na++)for(let nb=1;nb<=12;nb++)for(let x=0;x<=na;x++)for(let y=0;y<=nb;y++){
    const r=run({nA:na,xA:x,nB:nb,xB:y});
    assert.ok(-1<=r.lo && r.lo<=r.d && r.d<=r.hi && r.hi<=1);
    assert.ok(0<=r.a.lo && r.a.lo<=r.a.p && r.a.p<=r.a.hi && r.a.hi<=1);
  }
});
test('SRM compares assignment to declared ratio, rejects sparse or unknown plan',()=>{
  const o={nA:3500,xA:490,nB:1500,xB:270};
  const r=run(o);assert.equal(r.srm.status,'alert');near(r.srm.chi2,800);assert.equal(r.status,'blocked');
  assert.equal(run({...o,planA:70}).srm.status,'not_flagged');assert.equal(run({...o,planA:'70,0'}).srm.chi2,0);
  for(const planA of [null,undefined,'']) assert.equal(run({planA}).srm.status,'unknown');
  assert.equal(run({nA:1,xA:1,nB:1,xB:0}).srm.status,'sparse');
  assert.equal(run({nA:504,nB:496,xA:80,xB:72}).srm.status,'not_flagged');
  // n=1000, 552:448 -> 10.816, just below the 0.001 cutoff; 553:447 -> 11.236.
  assert.equal(run({nA:552,nB:448,xA:80,xB:72}).srm.status,'not_flagged');
  assert.equal(run({nA:553,nB:447,xA:80,xB:72}).srm.status,'alert');
});
test('all protocol declarations are mandatory booleans',()=>{
  for(const key of ['independent','fixed','complete'])for(const value of [false,undefined,'true',1])assert.equal(run({[key]:value}).status,'blocked');
});
test('strict validation: numbers, percent, cross-field bounds and upper limit',()=>{
  for(const x of [0,-1,'-1','1e2','2.1',true,null,'','  ','0x30',NaN,Infinity,1e9+1])assert.throws(()=>run({nA:x}));
  for(const x of [-1,NaN,null,'1.0',2501])assert.throws(()=>run({xA:x}));
  for(const x of ['1 2','0.0','100',Infinity,[],0,99.1])assert.throws(()=>run({planA:x}));
  for(const x of [undefined,null,NaN,'-1','Infinity','1e2',101])assert.throws(()=>run({threshold:x}));
  assert.throws(()=>analyze(null));assert.equal(run({nA:'2500',threshold:'0,75'}).threshold,.0075);
});
test('maximum counts remain finite and non-degenerate near all failures and all successes',()=>{
  const n=1e9;
  const r=run({nA:n,xA:0,nB:n,xB:0});near(r.hi,3.841458805937319e-9,1e-20);
  const s=run({nA:n,xA:n-1,nB:n,xB:n});assert.ok(s.lo<0 && s.hi>0);
});
test('prospective equal allocation: known reference values; increasing power, symmetric targets',()=>{
  assert.equal(plan(10,12).n,3841);assert.equal(plan(10,12).total,7682);assert.equal(plan(12,10).n,3841);
  assert.equal(plan(10,12,90).n,5142);assert.ok(plan(10,11).n>3841);
  for(const p of [[0,1],[100,95],[5,5],[50,50.000001],[1,95],[10,12,50],[10,12,'80']])assert.throws(()=>plan(...p));
});

test('UI regression: every manual data/plan edit revokes protocol confirmations, never inherit demo assertions',()=>{
  // Minimal DOM port for the no-build UI; an actual offline Chromium smoke is also possible.
  const fs=require('node:fs'),vm=require('node:vm'), path=require('node:path');
  class El {
    constructor(){this.value='';this.checked=false;this.hidden=false;this.listeners={};}
    addEventListener(event,fn){this.listeners[event]=fn;}
    fire(event){this.listeners[event]();}
    append(){} replaceChildren(){}
  }
  const elements=new Map(), el=id=>{if(!elements.has(id))elements.set(id,new El());return elements.get(id);};
  const doc={getElementById:el,createElement:()=>new El()};
  const source=fs.readFileSync(path.join(__dirname,'../experiments-ui.js'),'utf8');
  vm.runInNewContext(source,{document:doc,ExperimentLab:{analyze,plan},Intl});
  el('example-clean').fire('click');
  assert.equal(el('verdict').textContent,'Рост выше заданного порога');
  for(const field of ['na','xa','nb','xb','allocation','threshold']){
    for(const id of ['independent','fixed','complete'])el(id).checked=true;
    el(field).fire('input');
    assert.equal(el('experiment-result').hidden,true);
    for(const id of ['independent','fixed','complete'])assert.equal(el(id).checked,false);
    el('analyze').fire('click');
    assert.equal(el('verdict').textContent,'Вывод заблокирован');
  }
  el('independent').checked=true;el('independent').fire('input');assert.equal(el('independent').checked,true);
});
