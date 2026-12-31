/* All output is inserted as text, never as HTML. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id), api=globalThis.ExperimentLab;
  const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:4}), countFmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0});
  function num(v) {
    if(v!==0 && Math.abs(v)<0.0001) return v.toExponential(2).replace('.',',');
    return fmt.format(v===0?0:v);
  }
  const asPercent=v=>num(v*100)+' %', asPoints=v=>num(v*100)+' п. п.';
  const set=(id,v)=>{$(id).textContent=v;};
  const verdicts={
    blocked:['Вывод заблокирован','Цифры ниже описывают наблюдения. Прежде чем принимать решение, проверьте:'],
    above_practical:['Рост выше заданного порога','Весь интервал для B − A выше минимально полезного эффекта. Проверьте стоимость внедрения и побочные метрики.'],
    below_practical:['Снижение больше заданного порога','Весь интервал для B − A ниже отрицательного практического порога. Проверьте побочные метрики.'],
    uncertain_direction:['Направление разницы не установлено','Интервал включает ноль. Это не означает, что варианты равны.'],
    uncertain_practical:['Практический эффект не подтверждён','Интервал не включает ноль, но не лежит целиком за заданным практическим порогом.']
  };
  function draw(){
    $('experiment-result').hidden=true;set('exp-error','');
    try {
      const r=api.analyze({nA:$('na').value,xA:$('xa').value,nB:$('nb').value,xB:$('xb').value,planA:$('allocation').value,threshold:$('threshold').value,independent:$('independent').checked,fixed:$('fixed').checked,complete:$('complete').checked});
      const [title,description]=verdicts[r.status]; set('verdict',title);set('interpret',description);
      $('reasons').replaceChildren(...r.reasons.map(reason=>{const li=document.createElement('li');li.textContent=reason;return li;}));
      set('difference',asPoints(r.d));set('relative',r.relative===null?'Не определено: база 0 %':asPercent(r.relative));
      const rows=[['Конверсия A',asPercent(r.a.p),asPercent(r.a.lo)+' … '+asPercent(r.a.hi)],['Конверсия B',asPercent(r.b.p),asPercent(r.b.lo)+' … '+asPercent(r.b.hi)],['Разница B − A',asPoints(r.d),asPoints(r.lo)+' … '+asPoints(r.hi)]];
      $('intervals').replaceChildren(...rows.map(row=>{const tr=document.createElement('tr');for(const value of row){const td=document.createElement('td');td.textContent=value;tr.append(td);}return tr;}));
      const s=r.srm;
      const srmt={unknown:'Плановая доля A не указана. Проверка невозможна.',sparse:'Ожидаемая численность меньше 5: проверка χ² неприменима.',alert:'Обнаружен сигнал несоответствия плану.',not_flagged:'На заданном уровне сигнал несоответствия не обнаружен.'};
      const expected=s.expectedA!==undefined?' Плановые численности: A '+num(s.expectedA)+', B '+num(s.expectedB)+'.':'';
      set('srm',srmt[s.status]+expected+(s.chi2===null?'':' χ² = '+num(s.chi2)+'; порог 10,828.'));
      $('experiment-result').hidden=false;
    } catch(e) {set('exp-error',e.message);}
  }
  let synthetic=false;
  const analysisFields=['na','xa','nb','xb','allocation','threshold','independent','fixed','complete'];
  for(const id of analysisFields) $(id).addEventListener('input',()=>{
    if(!['independent','fixed','complete'].includes(id)) {
      for(const check of ['independent','fixed','complete']) $(check).checked=false;
      set('scenario',synthetic?'Пример изменён. Подтвердите условия своего эксперимента.':'Данные изменены. Подтвердите условия перед интерпретацией.');
      synthetic=false;
    }
    $('experiment-result').hidden=true;set('exp-error','');
  });
  $('analyze').addEventListener('click',draw);
  function example(srm) {
    for(const [id,v] of Object.entries(srm?{na:3500,xa:490,nb:1500,xb:270}:{na:2500,xa:250,nb:2500,xb:350})) $(id).value=v;
    $('allocation').value='50';$('threshold').value='1';
    for(const id of ['independent','fixed','complete']) $(id).checked=true;
    synthetic=true;
    set('scenario','Синтетический пример. Подтверждения ниже относятся только к этому примеру.');
    draw();
  }
  $('example-clean').addEventListener('click',()=>example(false));$('example-srm').addEventListener('click',()=>example(true));
  for(const id of ['baseline','target','power']) $(id).addEventListener('input',()=>set('plan-result',''));
  $('plan').addEventListener('click',()=>{
    try {const p=api.plan($('baseline').value,$('target').value,Number($('power').value));
      $('plan-result').className='';set('plan-result','Ориентир: '+countFmt.format(p.n)+' участников на группу, '+countFmt.format(p.total)+' всего. Мощность '+p.power+' %. Это расчёт до старта, не обещание обнаружить эффект.');}
    catch(e){$('plan-result').className='invalid';set('plan-result',e.message);}
  });
})();
