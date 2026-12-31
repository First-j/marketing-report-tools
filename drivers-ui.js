"use strict";
(() => {
  const $=id=>document.getElementById(id);
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const keys=["start","end","impressions","clicks","conversions","spend","revenue"];
  const demo={a:["2026-04-01","2026-04-07","100000","3000","120","18000","36000"],b:["2026-04-08","2026-04-14","120000","3000","150","19500","43500"]};
  const val=s=>s===null?"—":s.replace(".",",");
  const signed=s=>s===null?"—":(s==="0"||s.startsWith("-")?"":"+")+val(s);
  let report=null;
  function clear(){report=null;$("drivers-results").hidden=true;$("drivers-content").replaceChildren();}
  function payload(){const read=side=>Object.fromEntries(keys.map(k=>[k,$(side+"-"+k).value]));return {a:read("a"),b:read("b"),confirmed:$("drivers-scope").checked,revenueLinked:$("drivers-link").checked};}
  function draw(){clear();try{
    report=MarketingDrivers.analyze(payload());const target=$("drivers-content");
    target.append(el("p",report.periods[0].start+" … "+report.periods[0].end+"  /  "+report.periods[1].start+" … "+report.periods[1].end+" · по "+report.days+" дн."));
    for(const w of report.warnings){const n=el("p",w);n.className="driver-note";target.append(n);}
    for(const c of report.results){
      const box=el("section");box.className="panel";const top=el("div");top.className="driver-top";top.append(el("h3",c.label));const label=el("span","Δ "+signed(c.delta));label.className="driver-change";top.append(label);box.append(top);
      box.append(el("p","A: "+val(c.a)+" · B: "+val(c.b)+" · Относительное изменение: "+(c.pct===null?"не определено":signed(c.pct)+"%")));
      if(c.reason)box.append(el("p",c.reason));
      else{
        const wrap=el("div");wrap.className="driver-table";const t=el("table"),thead=el("thead"),rh=el("tr");for(const h of ["Фактор","A","B","Вклад в изменение"])rh.append(el("th",h));thead.append(rh);t.append(thead);const body=el("tbody");
        for(const d of c.drivers){const tr=el("tr");tr.append(el("td",d.name),el("td",val(d.a)+(d.percent?"%":"")),el("td",val(d.b)+(d.percent?"%":"")));const v=el("td",signed(d.effect));v.className=d.effect.startsWith("-")?"driver-neg":"driver-pos";tr.append(v);body.append(tr);}t.append(body);wrap.append(t);box.append(wrap);
      }target.append(box);
    }
    $("drivers-results").hidden=false;$("drivers-status").textContent="Сравнение готово. Результаты ниже.";
  }catch(e){clear();$("drivers-status").textContent="Проверка: "+e.message;}}
  $("drivers-demo").addEventListener("click",()=>{for(const side of ["a","b"])keys.forEach((k,i)=>$(side+"-"+k).value=demo[side][i]);$("drivers-scope").checked=$("drivers-link").checked=true;draw();$("drivers-results").scrollIntoView({block:"start"});});
  $("drivers-run").addEventListener("click",()=>{draw();if(report)$("drivers-results").scrollIntoView({block:"start"});});
  document.querySelectorAll("input").forEach(n=>n.addEventListener("input",()=>{clear();if(n.id!=="drivers-scope"&&n.id!=="drivers-link"){$("drivers-scope").checked=false;$("drivers-link").checked=false;}$("drivers-status").textContent="Данные изменились. Проверьте условия и пересчитайте результат.";}));
  $("drivers-save").addEventListener("click",()=>{if(!report)return;const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=el("a");a.href=u;a.download="performance-drivers.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);});
})();
