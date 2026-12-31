/* Reconcile two independently prepared daily campaign exports. */
"use strict";
const MarketingReconciliation = (() => {
  const shared=typeof MarketingAudit!=="undefined"?MarketingAudit:require("./audit-core.js");
  const {records,parseNum,dateOK,strip,normalize,seps}=shared.helpers;
  const METRICS=["spend","leads","orders","conversions","revenue"];
  const aliases={
    date:["date","day","дата","день"],
    campaign:["campaign","campaign name","campaign id","название кампании","кампания","рекламная кампания","id кампании"],
    spend:["spend","cost","ad spend","расход","расходы","затраты"],
    leads:["leads","лиды"],orders:["orders","заказы"],
    conversions:["conversions","конверсии","целевые действия"],
    revenue:["revenue","выручка"]
  };
  const units=1000000n;
  function iso(s){
    if(!dateOK(s))return null;
    if(s.includes(".")){const [d,m,y]=s.split(".");return y+"-"+m+"-"+d;}
    return s;
  }
  function dec(v){
    if(v===null||v===undefined)return null;
    const sign=v<0n?"-":"";v=v<0n?-v:v;
    const frac=String(v%units).padStart(6,"0").replace(/0+$/,"");
    return sign+String(v/units)+(frac?"."+frac:"");
  }
  function parse(text,options,side){
    if(text.length>shared.LIMIT||new TextEncoder().encode(text).length>shared.LIMIT)throw Error(side+": File exceeds 4 MiB");
    text=text.replace(/^\uFEFF/,"");
    if(!strip(text)||text.includes("\0"))throw Error(side+": Empty CSV or NUL");
    let sep=options.delimiter??null,mark=options.decimal_mark??".";
    if(![".",","].includes(mark))throw Error(side+": Unknown decimal mark");
    function mapping(hdr){
      const map={};
      for(const [k,ns] of Object.entries(aliases)){
        const hits=hdr.map((h,i)=>ns.includes(normalize(h))?i:-1).filter(i=>i>=0);
        if(hits.length>1)throw Error("Ambiguous columns: "+k);
        if(hits.length)map[k]=hits[0];
      }
      return map;
    }
    if(sep===null){
      const candidates=seps.filter(sep=>{
        try{const h=records(text,sep).next().value?.[1]||[];return h.some(x=>aliases.date.includes(normalize(x)))&&h.some(x=>aliases.campaign.includes(normalize(x)));}
        catch{return false;}
      });
      if(candidates.length!==1)throw Error(side+": Cannot detect unique separator; choose explicitly");
      sep=candidates[0];
    }
    if(!seps.includes(sep))throw Error(side+": Unsupported delimiter");
    const it=records(text,sep),hdr=it.next().value?.[1]||[];
    if(!hdr.length||hdr.some(h=>!strip(h)))throw Error(side+": Missing or blank header");
    const map=mapping(hdr),metrics=METRICS.filter(m=>m in map),columns={};
    if(!("date" in map)||!("campaign" in map)||!metrics.length)throw Error(side+": Need date, campaign and at least one recognized metric");
    for(const [k,i] of Object.entries(map))columns[k]=hdr[i];
    const keys=new Map(),issues=[];
    let rows=0,excluded_rows=0,duplicate_rows=0,issue_count=0,cells=0,min=null,max=null;
    const campaignOK=c=>c!==undefined&&strip(c)&&c.length<=256&&!/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/.test(c);
    const isSummary=c=>["итого","всего","total","grand total"].includes(strip(c).toLowerCase());
    const warn=(line,code,field)=>{issue_count++;if(issues.length<250)issues.push({line,code,field});};
    for(const [line,raw] of it){
      if(!raw.length)continue;
      rows++;cells+=raw.length;
      if(rows>25000||cells>300000)throw Error(side+": Input exceeds 25,000 records or 300,000 cells");
      if(raw.length!==hdr.length){
        excluded_rows++;warn(line,"row_width",null);
        // Width shifts may make these positions unreliable. Retain a potential
        // key only to mark it ambiguous, never to compute a value.
        const d=raw[map.date]!==undefined?iso(strip(raw[map.date])):null,c=raw[map.campaign];
        if(d&&campaignOK(c)&&!isSummary(c)){
          const key=JSON.stringify([d,c]),k=keys.get(key)||{date:d,campaign:c,count:0,suspect:0,values:{}};
          k.suspect++;keys.set(key,k);warn(line,"possible_key",null);
        }
        continue;
      }
      const date=iso(strip(raw[map.date])),campaign=raw[map.campaign];
      const validCampaign=campaignOK(campaign);
      if(!date||!validCampaign){excluded_rows++;if(!date)warn(line,"invalid_date","date");if(!validCampaign)warn(line,"invalid_campaign","campaign");continue;}
      if(isSummary(campaign)){excluded_rows++;warn(line,"possible_summary","campaign");continue;}
      min=min===null||date<min?date:min;max=max===null||date>max?date:max;
      const key=JSON.stringify([date,campaign]),values={};
      for(const metric of metrics){
        try{
          const p=parseNum(raw[map[metric]],mark);
          if(p===null){values[metric]=null;warn(line,"missing_metric",metric);}
          // Modelled lead/order values must not silently stand for whole business events.
          else if(["leads","orders"].includes(metric)&&p[0]%units)throw Error("Expected whole count");
          else values[metric]=p[0];
        }catch{values[metric]=null;warn(line,"invalid_metric",metric);}
      }
      if(keys.has(key)){
        const k=keys.get(key);
        if(k.count>0){duplicate_rows++;warn(line,"duplicate_key",null);}else k.values=values;
        k.count++;
      }else keys.set(key,{date,campaign,count:1,suspect:0,values});
    }
    if(!rows)warn(1,"empty_report",null);
    return {keys,info:{rows,excluded_rows,duplicate_rows,min_date:min,max_date:max,columns,issues,issue_count}};
  }
  function reconcile(left,right,options={}){
    const scope_confirmed=options.scope_confirmed===true;
    const requested=options.compare??[];
    if(!Array.isArray(requested)||requested.some(v=>!METRICS.includes(v)))throw Error("Unknown metric confirmation");
    const compare=METRICS.filter(m=>requested.includes(m));
    const a=parse(left,options.a??{},"A"),b=parse(right,options.b??{},"B");
    const metrics=METRICS.filter(m=>m in a.info.columns||m in b.info.columns||compare.includes(m));
    const both={};
    for(const m of metrics)both[m]=m in a.info.columns&&m in b.info.columns;
    const comparable=metrics.filter(m=>scope_confirmed&&both[m]&&compare.includes(m));
    const statuses={matched:0,left_only:0,right_only:0,ambiguous:0};
    const sums={},pairs={};for(const m of metrics){sums[m]=[0n,0n];pairs[m]=0;}
    const rows=[];
    const all=new Set([...a.keys.keys(),...b.keys.keys()]);
    for(const key of all){
      const x=a.keys.get(key),y=b.keys.get(key),r=x||y;
      const status=(x?.count>1||y?.count>1||x?.suspect||y?.suspect)?"ambiguous":x&&y?"matched":x?"left_only":"right_only";
      statuses[status]++;
      const values={};
      for(const m of metrics){
        const u=x?.count===1&&!x.suspect?(x.values[m]??null):null,v=y?.count===1&&!y.suspect?(y.values[m]??null):null;
        let d=null;
        if(status==="matched"&&!a.info.excluded_rows&&!b.info.excluded_rows&&comparable.includes(m)&&u!==null&&v!==null){
          d=v-u;pairs[m]++;sums[m][0]+=u;sums[m][1]+=v;
        }
        values[m]={a:dec(u),b:dec(v),delta:dec(d)};
      }
      rows.push({date:r.date,campaign:r.campaign,status,a_count:x?.count??0,b_count:y?.count??0,a_uncertain:x?.suspect??0,b_uncertain:y?.suspect??0,values});
    }
    const totals={};
    for(const m of metrics){
      let reason=null;
      if(!both[m])reason="missing_column";
      else if(!scope_confirmed||!compare.includes(m))reason="unconfirmed_definition";
      else if(a.info.excluded_rows||b.info.excluded_rows)reason="excluded_rows";
      else if(!rows.length)reason="empty";
      else if(statuses.matched!==rows.length)reason="unmatched_or_ambiguous";
      else if(pairs[m]!==rows.length)reason="incomplete_values";
      const [u,v]=sums[m];
      totals[m]={a:reason?null:dec(u),b:reason?null:dec(v),delta:reason?null:dec(v-u),compared_keys:pairs[m],reason};
    }
    return {scope_confirmed,confirmed_metrics:compare,sources:{a:a.info,b:b.info},statuses,metrics,comparable_metrics:comparable,totals,rows};
  }
  return Object.freeze({reconcile,METRICS:Object.freeze(METRICS)});
})();
if(typeof module!=="undefined"&&module.exports)module.exports=MarketingReconciliation;
