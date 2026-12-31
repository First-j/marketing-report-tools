/* Offline fixed-horizon binary A/B analysis. No network, persistence or dependencies. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ExperimentLab = api;
})(globalThis, function () {
  'use strict';
  const LIMIT = 1_000_000_000;
  const Z = 1.959963984540054, Z80 = 0.8416212335729143, Z90 = 1.2815515655446004;
  const SRM_CRIT = 10.827566170662733; // chi-square upper alpha=0.001, df=1
  function count(raw, name, min=0) {
    const s = typeof raw === 'string' ? raw.trim() : raw;
    if (!(typeof s === 'number' || (typeof s === 'string' && /^\d{1,10}$/.test(s)))) throw Error(name+': нужно целое число.');
    const n=Number(s);
    if (!Number.isSafeInteger(n) || n<min || n>LIMIT) throw Error(name+': допустимо от '+min+' до 1 000 000 000.');
    return n;
  }
  function decimal(raw, name) {
    if (typeof raw==='number' && Number.isFinite(raw)) return raw;
    if (typeof raw==='string' && /^\d{1,3}(?:[.,]\d{1,9})?$/.test(raw.trim())) return Number(raw.trim().replace(',','.'));
    throw Error(name+': укажите число (не более 9 знаков после запятой).');
  }
  function group(nRaw,xRaw,name) {
    const n=count(nRaw,'Участники '+name,1), x=count(xRaw,'Успехи '+name);
    if (x>n) throw Error('Успехов в группе '+name+' больше, чем участников.');
    const p=x/n, q=(n-x)/n, t=Z*Z/n, center=(p+t/2)/(1+t);
    const width=Z*Math.sqrt((p*q+t/4)/n)/(1+t);
    return {n,x,p,lo:x===0?0:Math.max(0,center-width),hi:x===n?1:Math.min(1,center+width)};
  }
  function allocation(nA,nB,raw) {
    if (raw===null || raw===undefined || raw==='') return {status:'unknown', chi2:null};
    const share=decimal(raw,'Плановая доля A')/100;
    if (share<0.01 || share>0.99) throw Error('Плановая доля A: от 1 до 99 %.');
    const total=nA+nB, expectedA=total*share, expectedB=total*(1-share);
    if (Math.min(expectedA,expectedB)<5) return {status:'sparse',chi2:null,expectedA,expectedB};
    const dev=nA-expectedA, chi2=dev*dev*(1/expectedA+1/expectedB);
    return {status:chi2>=SRM_CRIT?'alert':'not_flagged',chi2,expectedA,expectedB};
  }
  function analyze(o) {
    if (!o || typeof o!=='object') throw Error('Недостаточно данных.');
    const a=group(o.nA,o.xA,'A'), b=group(o.nB,o.xB,'B'), m=decimal(o.threshold,'Практический порог')/100;
    if (m<0 || m>1) throw Error('Практический порог: от 0 до 100 п. п.');
    const d=b.p-a.p, lo=Math.max(-1,d-Math.hypot(b.p-b.lo,a.hi-a.p)), hi=Math.min(1,d+Math.hypot(b.hi-b.p,a.p-a.lo));
    const srm=allocation(a.n,b.n,o.planA), reasons=[];
    if (o.independent!==true) reasons.push('Не подтверждены случайное назначение и независимые, непересекающиеся группы.');
    if (o.fixed!==true) reasons.push('Не подтверждены заранее заданные метрика, порог и единственная финальная проверка.');
    if (o.complete!==true) reasons.push('Не подтверждены полные исходы по всем назначенным участникам за одинаковое окно.');
    if (srm.status==='unknown') reasons.push('Плановое распределение неизвестно: SRM не проверен.');
    if (srm.status==='sparse') reasons.push('Ожидаемая группа меньше 5: χ² для SRM ненадёжен.');
    if (srm.status==='alert') reasons.push('Распределение участников не соответствует плану (SRM). Проверьте назначение и пропуски до интерпретации.');
    if (Math.min(a.x,b.x,a.n-a.x,b.n-b.x)<10) reasons.push('В одной из групп меньше 10 успехов или неуспехов: интервалы показаны, решение заблокировано.');
    let status='blocked';
    if (!reasons.length) {
      if(lo>m) status='above_practical';
      else if(hi < -m) status='below_practical';
      else if(lo<=0 && hi>=0) status='uncertain_direction';
      else status='uncertain_practical';
    }
    return {a,b,d,lo,hi,relative:a.x===0?null:d/a.p,threshold:m,srm,reasons,status};
  }
  function plan(base,target,power=80) {
    const p=decimal(base,'Базовая конверсия')/100,q=decimal(target,'Целевая конверсия')/100;
    if (!(p>0 && p<1 && q>0 && q<1 && p!==q)) throw Error('Укажите две разные конверсии строго между 0 и 100 %.');
    if (power!==80 && power!==90) throw Error('Мощность: 80 или 90 %.');
    const m=(p+q)/2, n=Math.ceil(((Z*Math.sqrt(2*m*(1-m))+(power===80?Z80:Z90)*Math.sqrt(p*(1-p)+q*(1-q)))/Math.abs(q-p))**2);
    if (!Number.isSafeInteger(n)|| n>LIMIT) throw Error('Требуемая выборка выше лимита расчёта (1 млрд на группу).');
    if (Math.min(n*p,n*(1-p),n*q,n*(1-q))<10) throw Error('Для этих долей нормальная аппроксимация плана ненадёжна: ожидается менее 10 успехов или неуспехов. Нужен точный расчёт.');
    return {n,total:2*n,power};
  }
  return Object.freeze({analyze,plan});
});
