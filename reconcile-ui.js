"use strict";
(() => {
  const demoA="date,campaign,spend,leads,orders,conversions,revenue\n2026-01-01,Demo Search,100,8,3,10,400\n2026-01-02,Demo Search,120,6,2,9,300\n2026-01-01,Demo Display,60,2,1,3,100\n2026-01-03,Demo Search,90,4,1,5,200\n2026-01-03,Demo Search,90,4,1,5,200\n";
  const demoB="дата;кампания;расход;лиды;заказы;выручка\n01.01.2026;Demo Search;100,00;7;2;380,50\n02.01.2026;Demo Search;125,00;6;2;300,00\n03.01.2026;Demo Search;90,00;4;1;200,00\n04.01.2026;Demo Search;80,00;3;1;150,00\n";
  const $=id=>document.getElementById(id);
  const create=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
  const labels={date:"Дата",campaign:"Кампания",spend:"Расход",leads:"Лиды",orders:"Заказы",conversions:"Конверсии",revenue:"Выручка"};
  const reasons={missing_column:"Поле отсутствует в одном источнике",unconfirmed_definition:"Сопоставимость не подтверждена",excluded_rows:"Есть исключённые строки",empty:"Нет данных",unmatched_or_ambiguous:"Отсутствующие / неоднозначные ключи",incomplete_values:"Пропуски или некорректные значения"};
  const tips={row_width:"Число полей не соответствует заголовку",possible_key:"В строке неправильной длины прочитан возможный ключ; сравнение заблокировано",invalid_date:"Неверная календарная дата",invalid_campaign:"Пустое, слишком длинное или управляющие символы в имени",possible_summary:"Предположительно итоговая строка, исключена",missing_metric:"Пустое значение, не ноль",invalid_metric:"Некорректное число, знак, точность или дробный счётчик",duplicate_key:"Повтор даты и кампании; значения стороны не суммируются",empty_report:"Заголовок без записей"};
  const statusLabels={matched:"Валидная пара A/B",left_only:"Только A",right_only:"Только B",ambiguous:"Неоднозначный ключ"};
  const slots={a:{version:0,text:null},b:{version:0,text:null}};
  const checkboxes=[...document.querySelectorAll("[name=metric]")];
  let current=null, filtered=[],offset=0;
  function state(t,error=false){$("status").textContent=t;$("status").className=error?"error":"";}
  function clear(){current=null;filtered=[];offset=0;$("report2").hidden=true;}
  function resetConfirm(){$("scope").checked=false;for(const c of checkboxes)c.checked=false;}
  function setting(s){const sep=$(s+"sep").value;return {delimiter:sep==="tab"?"\t":sep||null,decimal_mark:$(s+"mark").value};}
  function card(parent,label,value){const box=create("div");box.append(create("small",label),create("strong",String(value)));parent.append(box);}
  function cells(parent,values){const row=create("tr");for(const v of values)row.append(create("td",v??"—"));parent.append(row);}
  function show(){
    clear();
    if(slots.a.text===null||slots.b.text===null){state("Необходимы два прочитанных CSV.",true);return;}
    try{
      const r=MarketingReconciliation.reconcile(slots.a.text,slots.b.text,{a:setting("a"),b:setting("b"),scope_confirmed:$("scope").checked,compare:checkboxes.filter(c=>c.checked).map(c=>c.value)});
      const stats=$("keyStats"),source=$("sources2"),issue=$("sourceIssues"),totals=$("totals2"),thead=$("rowHead");
      for(const n of [stats,source,issue,totals,thead])n.replaceChildren();
      card(stats,"Ключей",r.rows.length);card(stats,"Пары A/B",r.statuses.matched);card(stats,"Только A / B",r.statuses.left_only+" / "+r.statuses.right_only);card(stats,"Неоднозначные ключи",r.statuses.ambiguous);
      for(const [side,s] of Object.entries(r.sources)){
        const upper=side.toUpperCase();
        cells(source,[upper,s.rows,s.min_date?s.min_date+" – "+s.max_date:"—",s.excluded_rows,s.duplicate_rows,s.issue_count]);
        for(const item of s.issues)cells(issue,[upper,item.line,labels[item.field]||"Запись",tips[item.code]||item.code]);
      }
      $("mappingNote").textContent=Object.entries(r.sources).map(([side,s])=>side.toUpperCase()+": "+Object.entries(s.columns).map(([key,h])=>labels[key]+" ← "+h).join(" · ")).join("\n");
      const allIssues=r.sources.a.issue_count+r.sources.b.issue_count,shown=r.sources.a.issues.length+r.sources.b.issues.length;
      $("sourceNote").textContent="Замечания: "+shown+" из "+allIssues+". Даты показывают фактические границы валидных ключей, но не доказывают полноту периода.";
      for(const [m,t] of Object.entries(r.totals))cells(totals,[labels[m],t.a,t.b,t.delta,t.compared_keys,t.reason?reasons[t.reason]:"Готово по подтверждённым условиям"]);
      const hr=create("tr");for(const n of ["Дата","Кампания","Статус / A:B",...r.metrics.map(m=>labels[m]+" · A / B / Δ")])hr.append(create("th",n));thead.append(hr);
      current=r;$("statusFilter").value="";$("query").value="";filter();$("report2").hidden=false;state("Проверка завершена.");
    }catch(e){state("Не удалось сверить: "+(typeof MarketingPresentation!=="undefined"?MarketingPresentation.explainError(e.message):e.message),true);}
  }
  function displayKey(value) {
    return value.replace(/^ +| +$| {2,}|[\u00ad\u00a0\u1680\u180e\u2000-\u200f\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]/gu, part=>Array.from(part,c=>c===" "?"␠":"[U+"+c.codePointAt(0).toString(16).toUpperCase().padStart(4,"0")+"]").join(""));
  }
  function render(){
    if(!current)return;
    const body=$("rowBody");body.replaceChildren();
    for(const row of filtered.slice(offset,offset+100)){
      const tr=create("tr"),stat=create("td"),badge=create("span",statusLabels[row.status]);badge.className="statuspill "+row.status;stat.append(badge,create("div",row.a_count+":"+row.b_count));if(row.a_uncertain||row.b_uncertain)stat.append(create("div","Возможных: "+row.a_uncertain+":"+row.b_uncertain));
      tr.append(create("td",row.date),create("td",displayKey(row.campaign)),stat);
      for(const metric of current.metrics){
        const v=row.values[metric],td=create("td","A  "+(v.a??"—")+"\nB  "+(v.b??"—")+"\nΔ  "+(v.delta??"—"));
        td.className="nums";tr.append(td);
      }
      body.append(tr);
    }
    $("prev").disabled=offset===0;$("next").disabled=offset+100>=filtered.length;
    $("pageInfo").textContent=filtered.length?(offset+1)+"–"+Math.min(filtered.length,offset+100)+" из "+filtered.length:"Нет подходящих ключей";
  }
  function filter(){
    if(!current)return;
    const status=$("statusFilter").value,q=$("query").value.toLowerCase();
    filtered=current.rows.filter(row=>{
      if(q&&!row.campaign.toLowerCase().includes(q)&&!row.date.includes(q))return false;
      if(status==="diff")return Object.values(row.values).some(v=>v.delta!==null&&v.delta!=="0");
      if(status==="unavailable")return Object.values(row.values).some(v=>v.delta===null);
      return !status||row.status===status;
    });offset=0;render();
  }
  $("prev").addEventListener("click",()=>{offset=Math.max(0,offset-100);render();});
  $("next").addEventListener("click",()=>{if(offset+100<filtered.length)offset+=100;render();});
  $("statusFilter").addEventListener("change",filter);$("query").addEventListener("input",filter);
  $("run").addEventListener("click",show);
  $("scope").addEventListener("change",()=>{clear();state("Условия изменены. Нажмите «Сверить отчёты».");});
  for(const c of checkboxes)c.addEventListener("change",()=>{clear();state("Условия изменены. Нажмите «Сверить отчёты».");});
  for(const side of ["a","b"]){
    const fileInput=$(side+"file");
    fileInput.addEventListener("change",async()=>{
      const slot=slots[side],id=++slot.version, file=fileInput.files[0];slot.text=null;clear();resetConfirm();state("Источники изменены. Перепроверьте условия.");
      if(!file){$(side+"name").textContent="Файл не выбран";return;}
      if(file.size>MarketingAudit.LIMIT){$(side+"name").textContent="Файл больше 4 МиБ";return;}
      $(side+"name").textContent="Читаю файл локально…";
      try{
        const buf=await file.arrayBuffer();if(id!==slot.version)return;
        slot.text=new TextDecoder("utf-8",{fatal:true}).decode(buf);$(side+"name").textContent=file.name;
      }catch{if(id===slot.version)$(side+"name").textContent="Ошибка чтения. Нужен UTF-8";}
    });
    for(const suffix of ["sep","mark"])$(side+suffix).addEventListener("change",()=>{clear();resetConfirm();state("Формат изменён. Подтвердите условия заново.");});
  }
  $("demo2").addEventListener("click",()=>{
    clear();slots.a.version++;slots.b.version++;
    $("afile").value="";$("bfile").value="";
    slots.a.text=demoA;slots.b.text=demoB;
    $("aname").textContent="Демо A: рекламная статистика";$("bname").textContent="Демо B: CRM";
    $("asep").value=",";$("bsep").value=";";$("amark").value=".";$("bmark").value=",";
    $("scope").checked=true;
    for(const c of checkboxes)c.checked=c.value!=="conversions";
    show();
  });
  $("save2").addEventListener("click",()=>{
    if(!current)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:"application/json"}));
    const a=create("a");a.href=url;a.download="marketing-reconciliation.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
})();
