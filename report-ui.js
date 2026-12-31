"use strict";
(() => {
  const demo = "date,campaign,impressions,clicks,spend,conversions,revenue\n2026-01-01,Demo Search,1000,100,500,10,2000\n2026-01-02,Demo Search,2000,100,300,5,1000\n2026-01-03,Demo Display,500,0,100,0,0\n";
  const $ = id => document.getElementById(id);
  const el = (tag, text) => {const node=document.createElement(tag); if(text!=null)node.textContent=text; return node;};
  const labels = {date:"Дата",campaign:"Кампания",impressions:"Показы", clicks:"Клики",spend:"Расход",conversions:"Конверсии",revenue:"Выручка"};
  const tips={views_alias:"Колонка views принята за показы. Для видеопросмотров CTR по этому полю не является CTR показов.",date:"Проверьте календарную дату: ГГГГ-ММ-ДД или ДД.ММ.ГГГГ.",missing_campaign:"Не заполнена кампания.",row_width:"Число полей отличается от заголовка.",duplicate_row:"Полное совпадение полей. Запись сохранена; проверьте, не задвоена ли сумма.",missing_metric:"Значение отсутствует. Это не ноль.",invalid_metric:"Проверьте формат, знак и диапазон числа.",clicks_gt_impressions:"Кликов больше, чем показов. Сверьте определения и период.",conversions_gt_clicks:"Конверсий больше, чем кликов. Проверьте модель атрибуции.",spend_without_clicks:"Есть расход без кликов. При оплате за показы это допустимо.",empty_report:"Есть заголовок, но нет строк данных.",possible_summary:"Похоже на итоговую строку. Отделите её от детализации; итоги скрыты."};
  let current=null, input=null, version=0;
  function state(text,error=false){$("status").textContent=text;$("status").className=error?"error":"";}
  function clear(){current=null;$("report").hidden=true;}
  function card(parent,label,value){const box=el("div");box.append(el("small",label),el("strong",value));parent.append(box);}
  function show(text,name){
    clear();
    try {
      const sep=$("sep").value;
      const {report:r,mix}=MarketingAudit.audit(text,sep==="tab"?"\t":sep||null,$("mark").value,true);
      $("source").textContent=name;
      const stats=$("stats"),kpis=$("kpis"),metrics=$("metrics"),issues=$("issues");
      for(const n of [stats,kpis,metrics,issues])n.replaceChildren();
      card(stats,"Строк данных",String(r.rows));card(stats,"Точных повторов",String(r.duplicate_rows));card(stats,"Замечаний",String(r.issue_count));
      const titles={CTR_pct:"CTR, %",CPC:"Цена клика",CPA:"Цена конверсии",CVR_pct:"Конверсия, %",ROAS:"ROAS, ×"};
      for(const [key,v] of Object.entries(r.kpis))card(kpis,titles[key],v??"—");
      for(const [key,v] of Object.entries(r.totals)){
        const row=el("tr"),cell=el("td"),good=r.rows-r.malformed_rows-(r.missing[key]||0)-(r.invalid[key]||0);
        const bar=el("progress");bar.max=r.rows||1;bar.value=good;bar.setAttribute("aria-label",labels[key]+": корректные записи "+good+" из "+r.rows);
        cell.append(bar,el("span",good+" / "+r.rows));const title=el("td",labels[key]);title.append(el("small",r.columns[key]));row.append(title,el("td",v??"—"),cell);metrics.append(row);
      }
      $("caption").textContent=r.issue_count?("Показано "+r.issues.length+" из "+r.issue_count+". Номер относится к последней физической строке записи в CSV."):"По доступным полям замечаний нет. Это не проверка первичных данных.";
      for(const item of r.issues){const tr=el("tr");tr.append(el("td",String(item.line)),el("td",labels[item.field]||"Запись"),el("td",tips[item.code]||item.detail));issues.append(tr);}
      $("mixPanel").hidden=!mix.length;$("mix").replaceChildren();
      for(const entry of mix){
        const tr=el("tr"),td=el("td"),bar=el("progress");
        bar.max=100;bar.value=entry.share;bar.setAttribute("aria-label","Доля расхода: "+entry.share+"%");
        td.append(bar,el("span",entry.share+"%"));tr.append(el("td",entry.name||"(без названия)"),el("td",entry.amount),td);$("mix").append(tr);
      }
      current=r;$("report").hidden=false;state("Проверка завершена.");
    }catch(e){state("Не удалось построить отчёт: "+(typeof MarketingPresentation!=="undefined"?MarketingPresentation.explainError(e.message):e.message),true);}
  }
  $("demo").addEventListener("click",()=>{version++;$("file").value="";$("sep").value="";$("mark").value=".";input=[demo,"Демонстрационный отчёт"];show(...input);});
  $("file").addEventListener("change",async()=>{
    const id=++version,file=$("file").files[0];input=null;clear();
    if(!file){state("Файл не выбран.");return;}
    if(file.size>MarketingAudit.LIMIT){state("Файл больше 4 МиБ. Разделите выгрузку до проверки.",true);return;}
    state("Читаю файл локально…");
    try{const bytes=await file.arrayBuffer();if(id!==version)return;
      const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);input=[text,file.name];show(...input);
    }catch{if(id===version)state("Файл не прочитан. Проверьте кодировку UTF-8.",true);}
  });
  for(const id of ["sep","mark"])$(id).addEventListener("change",()=>{if(input)show(...input);});
  $("save").addEventListener("click",()=>{
    if(!current)return;
    const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:"application/json"}));
    const link=el("a");link.href=url;link.download="marketing-audit.json";document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
})();
