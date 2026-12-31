/* Local advertising-report checks. No network or runtime dependencies. */
"use strict";
const MarketingAudit = (() => {
  const LIMIT = 4 * 1024 * 1024, UNIT = 1000000n;
  const aliases = {
    date: ["date","day","дата","день"],
    campaign: ["campaign","campaign name","название кампании","кампания","рекламная кампания"],
    impressions: ["impressions","views","показы"], clicks: ["clicks","клики","переходы"],
    spend: ["spend","cost","ad spend","расход","расходы","затраты"],
    conversions: ["conversions","целевые действия","конверсии"],
    revenue: ["revenue","conversion value","выручка","доход","ценность конверсий"]
  };
  const metrics = ["impressions","clicks","spend","conversions","revenue"];
  const seps = [",",";","\t","|"];
  const strip = s => s.replace(/^[ \t\r\n\v\f\u00a0\u202f]+|[ \t\r\n\v\f\u00a0\u202f]+$/g,"");
  const normalize = s => strip(s).toLowerCase().replaceAll("_"," ").replaceAll("ё","е").replace(/[ \t\r\n\v\f\u00a0\u202f]+/g," ");
  function* records(text, sep) {
    let row=[], cell="", quoted=false, closed=false, touched=false, line=1;
    function push() {
      if (row.length >= 128) throw Error("Too many columns (limit 128)");
      row.push(cell); cell=""; closed=false;
    }
    for (let i=0;i<text.length;i++) {
      const c=text[i];
      if (c === "\r" || c === "\n") {
        let end=c;
        if (c === "\r" && text[i+1] === "\n") {end+="\n"; i++;}
        if (quoted) cell+=end;
        else {
          if (touched) push();
          yield [line,row]; row=[]; touched=false;
        }
        line++;
      } else if (quoted) {
        if (c === '"') {
          if (text[i+1] === '"') {cell+='"';i++;}
          else {quoted=false;closed=true;}
        } else cell+=c;
      } else {
        touched=true;
        if (c === sep) push();
        else if (closed) throw Error("Unexpected character after quote, line "+line);
        else if (c === '"' && !cell.length) quoted=true;
        else cell+=c;
      }
      if (cell.length > 131072) throw Error("CSV field exceeds limit");
    }
    if (quoted) throw Error("Unclosed quoted field");
    if (touched) {push();yield [line,row];}
  }
  function parseNum(s,mark) {
    s=strip(s);
    if (s.length>40) throw Error("Numeric field too long");
    if (["","-","—","n/a","na","null"].includes(s.toLowerCase())) return null;
    const re = mark==="." ? /^[+-]?(?:[0-9]+|[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+)(?:\.[0-9]+)?$/ :
      /^[+-]?(?:[0-9]+|[0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+)(?:,[0-9]+)?$/;
    if (!re.test(s)) throw Error("Invalid number or decimal/grouping separator");
    const [whole,frac=""] = s.replace(/^[+-]/,"").replace(/[ \u00a0\u202f]/g,"").split(mark);
    if (whole.length>15||frac.length>6) throw Error("Limit is 15 integral digits and 6 decimal places");
    const v=BigInt(whole)*UNIT+BigInt(frac.padEnd(6,"0"));
    if (s.startsWith("-") && v) throw Error("Expected a nonnegative finite number");
    return [v,frac.length];
  }
  function dateOK(s) {
    let a=/^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(s);
    let y,m,d;
    if(a) [,y,m,d]=a;
    else {a=/^([0-9]{2})\.([0-9]{2})\.([0-9]{4})$/.exec(s); if(!a)return false; [,d,m,y]=a;}
    y=+y;m=+m;d=+d;
    const days=[0,31,(y%4===0&&(y%100!==0||y%400===0))?29:28,31,30,31,30,31,31,30,31,30,31];
    return y>=1 && m>=1 && m<=12 && d>=1 && d<=days[m];
  }
  function audit(text,sep=null,mark=".",view=false) {
    if(text.length>LIMIT||new TextEncoder().encode(text).length>LIMIT)throw Error("File exceeds 4 MiB");
    text=text.replace(/^\uFEFF/,"");
    if (!strip(text)) throw Error("CSV is empty");
    if(text.includes("\0"))throw Error("NUL byte in input; use UTF-8 CSV");
    if(![".",","].includes(mark))throw Error("Unknown decimal mark");
    if(sep===null){
      const candidates=seps.filter(s=>{
        try {
          const cols=records(text,s).next().value?.[1] || [];
          return cols.length>1 && cols.some(h=>Object.values(aliases).some(ns=>ns.includes(normalize(h))));
        }catch{return false;}
      });
      if(candidates.length>1)throw Error("Ambiguous separator; choose one explicitly");
      sep=candidates[0] || (mark===","?";":",");
    }
    if(!seps.includes(sep))throw Error("Unsupported delimiter");
    const it=records(text,sep), hdr=it.next().value?.[1] || [];
    if(!hdr.length||hdr.some(h=>!strip(h)))throw Error("Missing or blank header");
    const col={}, mapping={};
    for(const [key,names] of Object.entries(aliases)) {
      const hits=hdr.map((h,i)=>names.includes(normalize(h))?i:-1).filter(i=>i>=0);
      if(hits.length>1)throw Error("Ambiguous columns for "+key);
      if(hits.length) {mapping[key]=hits[0];col[key]=hdr[hits[0]];}
    }
    const ms=metrics.filter(m=>m in mapping);
    if(!ms.length)throw Error("No recognized metrics; use canonical English headers");
    const campaigns = view && "campaign" in mapping ? new Map() : null;
    const sums={}, digits={}, missing={}, invalid={},seen=new Map(),issues=[];
    let summary=0, rows=0, cells=0, malformed=0, dup=0, issue_count=0;
    function warn(code,line,field,detail){issue_count++;if(issues.length<250)issues.push({code,line,field,detail});}
    for(const m of ms){sums[m]=0n;digits[m]=0;}
    if("impressions" in mapping && normalize(hdr[mapping.impressions])==="views")warn("views_alias",1,"impressions","Views interpreted as impressions; verify these are ad impressions, not video views");
    for(const [line,raw] of it) {
      if(!raw.length)continue;
      rows++;cells+=raw.length;
      if(rows>25000||cells>300000)throw Error("Input exceeds 25,000 records or 300,000 cells");
      if(raw.length!==hdr.length){malformed++;warn("row_width",line,null,"Row length differs from header");continue;}
      const key=JSON.stringify(raw);
      if(seen.has(key)){dup++;warn("duplicate_row",line,null,"Exact repeat of row ending at line "+seen.get(key)+"; retained");}
      else seen.set(key,line);
      if("date" in mapping&&!dateOK(strip(raw[mapping.date])))warn("date",line,"date","Expected ISO YYYY-MM-DD or DD.MM.YYYY");
      if("campaign" in mapping&&!strip(raw[mapping.campaign]))warn("missing_campaign",line,"campaign","Campaign is blank");
      if("campaign" in mapping && ["итого","всего","total","grand total"].includes(strip(raw[mapping.campaign]).toLowerCase())){summary++;warn("possible_summary",line,"campaign","Possible summary mixed with detail; totals withheld");}
      const v={};
      for(const m of ms) {
        try {
          const p=parseNum(raw[mapping[m]],mark);
          if(p===null){missing[m]=(missing[m]||0)+1;warn("missing_metric",line,m,"Missing value, not zero");continue;}
          if((m==="impressions"||m==="clicks")&&p[0]%UNIT)throw Error("Expected whole count");
          v[m]=p[0];sums[m]+=p[0];digits[m]=Math.max(digits[m],p[1]);
        }catch(e){invalid[m]=(invalid[m]||0)+1;warn("invalid_metric",line,m,e.message);}
      }
      if(campaigns && v.spend!==undefined){
        const name=strip(raw[mapping.campaign]);
        campaigns.set(name,(campaigns.get(name)||0n)+v.spend);
      }
      if(v.clicks>v.impressions)warn("clicks_gt_impressions",line,"clicks","Review platform definitions and data consistency");
      if(v.conversions>v.clicks)warn("conversions_gt_clicks",line,"conversions","May be valid for multiple or view-through conversions; check attribution");
      if(v.spend>0n && v.clicks===0n)warn("spend_without_clicks",line,"spend","May be valid for impression-based campaigns");
    }
    if(!rows)warn("empty_report",1,null,"Header present but no data records");
    const totals={},complete={};
    for(const m of ms){
      if(!rows||malformed||summary||missing[m]||invalid[m])totals[m]=null;
      else{
        const v=sums[m],d=digits[m];complete[m]=v;
        totals[m]=String(v/UNIT)+(d?"."+String(v%UNIT).padStart(6,"0").slice(0,d):"");
      }
    }
    function ratio(a,b,scale=1n){
      if(complete[a]===undefined||!complete[b])return null;
      const n=complete[a]*scale*10000n, den=complete[b];
      const q=(2n*n+den)/(2n*den);
      return String(q/10000n)+"."+String(q%10000n).padStart(4,"0");
    }
    const kpis={CTR_pct:ratio("clicks","impressions",100n),CPC:ratio("spend","clicks"),CPA:ratio("spend","conversions"),CVR_pct:ratio("conversions","clicks",100n),ROAS:ratio("revenue","spend")};
    const report={rows,malformed_rows:malformed,duplicate_rows:dup,columns:col,totals,missing,invalid,kpis,issues,issue_count};
    if(!view)return report;
    const mix=campaigns && complete.spend>0n ? [...campaigns.entries()].sort((a,b)=>a[1]===b[1]?0:a[1]>b[1]?-1:1).slice(0,8).map(([name,v])=>({name,amount:String(v/UNIT)+(v%UNIT?"."+String(v%UNIT).padStart(6,"0").replace(/0+$/,""):""),share:Number((v*10000n+complete.spend/2n)/complete.spend)/100})):[];
    return {report,mix};
  }
  return Object.freeze({audit,LIMIT,helpers:Object.freeze({records,parseNum,dateOK,strip,normalize,seps:Object.freeze(seps.slice())})});
})();
if(typeof module!=="undefined" && module.exports)module.exports=MarketingAudit;
