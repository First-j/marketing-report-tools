/* Enhance horizontally scrollable tables without changing calculations. */
"use strict";
const MarketingPresentation = Object.freeze({
  explainError(message){
    const s=String(message);
    const side=/^([AB]): /.exec(s);
    const key=side?s.slice(3):s;
    const map={
      "Too many columns (limit 128)":"Слишком много столбцов (не более 128).",
      "CSV field exceeds limit":"Слишком длинное поле CSV.",
      "Unclosed quoted field":"Поле в кавычках не закрыто.",
      "File exceeds 4 MiB":"Файл превышает 4 МиБ.",
      "CSV is empty":"CSV-файл пуст.",
      "NUL byte in input; use UTF-8 CSV":"В файле есть нулевой байт. Нужен CSV в UTF-8.",
      "Empty CSV or NUL":"CSV-файл пуст или содержит нулевой байт. Нужен CSV в UTF-8.",
      "Unknown decimal mark":"Неизвестный десятичный разделитель.",
      "Ambiguous separator; choose one explicitly":"Разделитель неоднозначен; выберите его вручную.",
      "Cannot detect unique separator; choose explicitly":"Не удалось определить разделитель; выберите его вручную.",
      "Unsupported delimiter":"Разделитель не поддерживается.",
      "Missing or blank header":"Отсутствует заголовок или имя столбца.",
      "No recognized metrics; use canonical English headers":"Не распознано ни одного показателя. Проверьте заголовки CSV.",
      "Input exceeds 25,000 records or 300,000 cells":"Слишком много данных (до 25 000 записей и 300 000 ячеек).",
      "Need date, campaign and at least one recognized metric":"Нужны дата, кампания и хотя бы один распознаваемый показатель.",
      "Unknown metric confirmation":"Не распознан подтверждённый показатель."
    };
    const translated=map[key]||key.replace(/^Ambiguous columns (?:for |: )?/, "Неоднозначные столбцы: ").replace(/^Unexpected character after quote, line /,"Лишний символ после кавычки, строка ");
    return (side?side[1]+": ":"")+translated;
  }
});
(() => {
  const wrappers = new Map();
  let next=0, scheduled=false;
  const find = () => document.querySelectorAll(".scroll, .driver-table");
  function prepare(node) {
    if (wrappers.has(node)) return wrappers.get(node);
    const hint=document.createElement("p");
    hint.id="suite-scroll-hint-"+(++next);
    hint.className="scroll-hint";
    hint.textContent="↔ Таблица прокручивается по горизонтали. С клавиатуры: фокус на таблице, затем ← / →.";
    hint.hidden=true;
    node.before(hint);
    const config={
      hint,
      tab:node.getAttribute("tabindex"),
      role:node.getAttribute("role"),
      label:node.getAttribute("aria-label"),
      describedby:node.getAttribute("aria-describedby"),
    };
    wrappers.set(node,config);
    observer.observe(node);
    return config;
  }
  function restore(node,name,original){
    if(original===null)node.removeAttribute(name);
    else node.setAttribute(name,original);
  }
  function update(){
    scheduled=false;
    for(const [node,config] of wrappers){
      if(!node.isConnected){observer.unobserve(node);config.hint.remove();wrappers.delete(node);}
    }
    for(const node of find()) {
      const c=prepare(node);
      // clientWidth is zero inside hidden result panels. Do not expose inactive
      // table regions to keyboard navigation or assistive technology.
      const overflowing=node.clientWidth>0 && node.scrollWidth>node.clientWidth+1;
      if(node.dataset.overflow===String(overflowing))continue;
      node.dataset.overflow=String(overflowing);
      c.hint.hidden=!overflowing;
      if(overflowing){
        node.setAttribute("tabindex","0");
        node.setAttribute("role",c.role||"region");
        const heading=node.closest(".panel")?.querySelector("h2,h3");
        node.setAttribute("aria-label",c.label||("Таблица: "+(heading?.textContent?.trim()||"результаты")));
        node.setAttribute("aria-describedby",[c.describedby,c.hint.id].filter(Boolean).join(" "));
      }else{
        restore(node,"tabindex",c.tab);restore(node,"role",c.role);
        restore(node,"aria-label",c.label);restore(node,"aria-describedby",c.describedby);
      }
    }
  }
  function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(update);}}
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):{observe(){},unobserve(){}};
  // All tool scripts update visible tables by replacing rows or by toggling
  // the hidden attribute. Observe those limited mutations, never our ARIA or
  // data attributes, so we don't create a self-triggering loop.
  const mutations=new MutationObserver(schedule);
  mutations.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden"]});
  window.addEventListener("resize",schedule);
  // An explicit successful demo/calculation should make the result visible,
  // particularly when input forms occupy several mobile screens. Never jump
  // on the initial budget demo, field edits, or failed calculations.
  function jump(selector){
      const panel=document.querySelector(selector);
      if(!panel||panel.hidden||!panel.getClientRects().length)return;
      const target=panel.querySelector(".sectionhead h2,h2,h3")||panel;
      const y=target.getBoundingClientRect().top;
      if(y<0||y>window.innerHeight-80){
        if(!target.hasAttribute("tabindex"))target.setAttribute("tabindex","-1");
        target.focus({preventScroll:true});
        panel.scrollIntoView({block:"start"});
      }
  }
  const actions=[
    {result:"#report",buttons:["demo"]},
    {result:"#report2",buttons:["demo2","run"]},
    {result:"#result",buttons:["demo","gap-demo"]},
    {result:"#experiment-result",buttons:["example-clean","example-srm","analyze"]}
  ];
  document.addEventListener("click",e=>{
    const button=e.target.closest?.("button");
    if(!button)return;
    const action=actions.find(a=>a.buttons.includes(button.id)&&document.querySelector(a.result));
    if(action)jump(action.result);
  });
  document.addEventListener("submit",e=>{if(e.target.id==="budget-form")jump("#result");});
  schedule();
})();
