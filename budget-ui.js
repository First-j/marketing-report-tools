/* DOM-only adapter; no HTML interpretation, persistence or network access. */
"use strict";
(() => {
  const $=id=>document.getElementById(id);
  const fields=Array.from({length:7},(_,i)=>$("w"+i));
  const demo="date,spend,status\n2027-02-01,1250,final\n2027-02-02,1150,final\n2027-02-03,1210,final\n2027-02-04,1250,final\n2027-02-05,1140,final\n2027-02-06,500,final\n2027-02-07,300,final\n";
  const states={over_budget:"Бюджет превышен",incomplete:"В данных есть пробелы",at_limit:"Бюджет исчерпан",ahead_of_plan:"Расход идёт быстрее плана",behind_plan:"Расход ниже плана",on_plan:"Расход совпадает с планом"};
  const labels={missing:"Нет данных",partial:"Неполный",final:"Закрыт",future:"Впереди"};
  const text=(id,v)=>{$(id).textContent=v;};
  const fmt=v=>v===null?"—":v.split(".")[0].replace(/\B(?=(\d{3})+(?!\d))/g," ")+","+v.slice(-2);
  let readTicket=0,pending=false,source="blank",demoSettings=false;
  const touched=new Set();
  function describeSource(){
    const labels={demo:"Синтетический пример — не реальные данные.",demoEdited:"Редакция синтетического примера. Проверьте, что все строки заменены своими.",blank:"Добавьте собственные данные.",loading:"Чтение нового файла; старый CSV очищен.",failed:"Файл не загружен; старый CSV очищен.",file:"CSV из выбранного файла.",manual:"CSV введён вручную."};
    return labels[source]+(demoSettings&&source!=="demo"?" Параметры бюджета и периода взяты из примера или его редакции — проверьте их.":"");
  }
  function sync(){
    $("daily").disabled=pending;
    $("calculate").disabled=pending||!$("daily").value.trim();
    text("source-note",describeSource());
  }
  function invalidate(message="Условия изменились. Нажмите «Рассчитать»."){
    $("result").hidden=true;$("status").className="";text("status",message);
    sync();
  }
  function error(e){$("result").hidden=true;$("status").className="error";text("status",e.message);}
  function metric(label,value){
    const div=document.createElement("div"),sm=document.createElement("small"),b=document.createElement("strong");
    sm.textContent=label;b.textContent=value;div.append(sm,b);return div;
  }
  function render(){
    const r=BudgetPacing.calculate({start:$("start").value,end:$("end").value,asOf:$("asof").value,
      budget:$("budget").value,weights:fields.map(e=>e.value===""?NaN:Number(e.value)),csv:$("daily").value});
    const title=!r.left&&r.complete&&r.state==="behind_plan"?"Период закрыт с остатком":states[r.state];
    text("finding",title);$("finding").className=r.state==="over_budget"?"danger":"";
    let advice;
    if(r.state==="over_budget") advice=(r.complete?"Превышение: ":"Даже по имеющимся строкам превышение не меньше ")+fmt(r.excessAtLeast)+" ₽. Проверьте лимиты на площадке.";
    else if(!r.complete)advice="Пока нельзя назвать точный остаток. Добавьте пропущенные даты и закройте неполные дни.";
    else if(!r.left)advice="Период завершён. Это итоговый расход, а не сценарий.";
    else if(r.state==="at_limit")advice="На оставшиеся дни в этом бюджете денег нет.";
    else if(r.unallocated!=="0.00")advice="На все будущие дни задан нулевой вес. Остаток не распределён; измените веса, если размещение продолжится.";
    else advice="План на остаток периода пересчитан. В календаре ниже указаны дневные лимиты; они уже учитывают веса дней недели.";
    text("instruction",advice);
    const m=[["План на срез, ₽",fmt(r.planned)],[r.complete?"Факт, ₽":"Известный расход ≥, ₽",fmt(r.known)],
      ["Факт минус план, ₽",fmt(r.delta)],["Остаток, ₽",fmt(r.remaining)],["Средний доступный расход в день, ₽",fmt(r.requiredMean)],
      ["Полных дней",String(r.elapsed-r.partial-r.missing)+" из "+r.elapsed]];
    $("metrics").replaceChildren(...m.map(([k,v])=>metric(k,v)));
    const flags=[];if(r.missing)flags.push("Без строки: "+r.missing+" дн.");if(r.partial)flags.push("Неполных: "+r.partial+" дн.");
    if(r.offPlan)flags.push("Расход в дни с нулевым весом: "+r.offPlan+" дн.");flags.push("Дней после среза: "+r.left+".");
    text("flags",flags.join(" "));
    text("scenarios",!r.complete?"Сценарии скрыты: расход неизвестен хотя бы за один день.":!r.left?"Сценарий не нужен: после даты среза дней не осталось.":
      "Если средний дневной расход не изменится, итог за период составит "+fmt(r.scenario)+" ₽. "+
      (r.scenario7===null?"Сценарий по последним 7 дням появится после 7 закрытых дней.":"По темпу последних 7 дней итог составит "+fmt(r.scenario7)+" ₽."));
    const fragment=document.createDocumentFragment();
    for(const row of r.rows){
      const tr=document.createElement("tr");tr.dataset.status=row.status;
      for(const v of [row.date,labels[row.status],fmt(row.plan),fmt(row.actual),fmt(row.cap)]){
        const td=document.createElement("td");td.textContent=v;tr.append(td);}
      fragment.append(tr);
    }
    $("calendar").replaceChildren(fragment);text("caption","Все "+r.days+" дн. периода. Прочерк означает «неизвестно» или «не применяется», не ноль.");
    text("result-source",describeSource());
    $("result").hidden=false;$("status").className="";text("status","Расчёт готов на "+$("asof").value+".");
  }
  function run(){
    if(pending||!$("daily").value.trim())return;
    try{render();}catch(e){error(e);}
  }
  function resetInput(){
    readTicket++;pending=false;source="blank";demoSettings=false;touched.clear();
    $("budget-form").reset();
    invalidate("Введите бюджет, даты и собственные данные.");
  }
  function loadDemo(gaps){
    readTicket++;pending=false;source="demo";demoSettings=true;touched.clear();
    $("file").value="";$("budget").value="12000";$("start").value="2027-02-01";$("end").value="2027-02-14";$("asof").value="2027-02-07";
    fields.forEach((e,i)=>e.value=i<5?"2":"1");
    $("daily").value=gaps?demo.replace("2027-02-03,1210,final\n","").replace("2027-02-07,300,final","2027-02-07,300,partial"):demo;
    sync();run();
  }
  $("budget-form").addEventListener("submit",e=>{e.preventDefault();run();});
  $("budget-form").addEventListener("input",e=>{
    if(e.target===$("file"))return;
    if(e.target===$("daily")){
      if(pending)return;
      source=source==="demo"||source==="demoEdited"?"demoEdited":"manual";
    }else if(["budget","start","end","asof"].includes(e.target.id)){
      touched.add(e.target.id);if(touched.size===4)demoSettings=false;
    }
    invalidate(pending?"Читаю CSV…":undefined);
  });
  $("file").addEventListener("change",async ()=>{
    const f=$("file").files[0];if(!f)return;
    const ticket=++readTicket;pending=true;source="loading";$("daily").value="";
    invalidate("Читаю CSV…");
    try{
      if(f.size>BudgetPacing.LIMIT)throw Error("Файл больше 256 КиБ.");
      const bytes=await f.arrayBuffer();if(readTicket!==ticket)return;
      let data;
      try{data=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{throw Error("Не удалось прочитать UTF-8. Сохраните файл в UTF-8.");}
      if(!data.trim())throw Error("Файл пуст.");
      $("daily").value=data;source="file";
      text("status","Файл загружен в поле CSV. Проверьте период и нажмите «Рассчитать».");
    }catch(e){
      if(readTicket===ticket){source="failed";error(e);}
    }finally{
      if(readTicket===ticket){pending=false;$("file").value="";sync();}
    }
  });
  $("clear-input").addEventListener("click",resetInput);
  $("demo").addEventListener("click",()=>loadDemo(false));$("gap-demo").addEventListener("click",()=>loadDemo(true));
  loadDemo(false);
})();
