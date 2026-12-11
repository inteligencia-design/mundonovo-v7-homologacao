// Candidate: pure preflight planner. Does not modify a workbook, call Graph, or deploy production.
export function planDailyUpdate(grid, formulas, input) {
  const months=["JAN","FEV","MAR","ABR","MAI","JUN","JUL","AGO","SET","OUT","NOV","DEZ"];
  const productAliases={RBDPO:"RBDPOIL",RBDPOIL:"RBDPOIL",RBDPS:"RBDPS",RBDPKS:"RBDPKS"};
  const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/\s+/g,"");
  const reject=code=>{throw new Error(code)};
  const blank=v=>v===null||v===undefined||v==="";
  const formula=v=>typeof v==="string"&&v.startsWith("=");
  const serialDate=v=>new Date(Date.UTC(1899,11,30)+Math.round(v)*86400000).toISOString().slice(0,10);
  const asDate=v=>typeof v==="number"&&v>40000&&v<60000?serialDate(v):typeof v==="string"&&/^\d{4}-\d{2}-\d{2}/.test(v)?v.slice(0,10):null;
  const date=input?.date;
  if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)reject("invalid_quote_date");
  if(!Array.isArray(grid)||!Array.isArray(formulas)||grid.length!==formulas.length||grid.length<38||!grid.every(r=>Array.isArray(r)&&r.length>=13)||!formulas.every(r=>Array.isArray(r)&&r.length>=13))reject("invalid_sheet_shape");
  const product=productAliases[input.product];
  if(!product)reject("product_mapping_unconfirmed");
  const year=Number(input.delivery_year);
  if(!Number.isInteger(year)||year<Number(date.slice(0,4))||year>Number(date.slice(0,4))+2)reject("delivery_year_required");
  if(!Array.isArray(input.changes)||!input.changes.length||input.changes.length>24)reject("invalid_changes");
  const vendorCols={ICOF:[2,3,4,5,6],GAR:[8,9,10,11,12]};
  const parseMonth=v=>{
    const d=asDate(v);
    if(d)return {month:Number(d.slice(5,7)),year:Number(d.slice(0,4))};
    const s=norm(v),m=/^(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)(?:[/-](\d{4}))?$/.exec(s);
    return m?{month:months.indexOf(m[1])+1,year:m[2]?Number(m[2]):null}:null;
  };
  const resolve=(col,start,end,anchor)=>{
    const ay=Number(anchor.slice(0,4)),am=Number(anchor.slice(5,7));
    let last=null;const list=[];
    for(let r=start;r<end;r++){
      const m=parseMonth(grid[r][col]);if(!m)continue;
      let absolute;
      if(m.year!==null)absolute=m.year*12+m.month-1;
      else if(last===null){
        const base=ay*12+am-1;
        absolute=ay*12+m.month-1;
        while(absolute<base-1)absolute+=12;
        if(absolute>base+10)reject("ambiguous_first_delivery");
      }else{
        absolute=Math.floor(last/12)*12+m.month-1;
        while(absolute<last)absolute+=12;
      }
      if(last!==null&&absolute-last>12)reject("delivery_sequence_conflict");
      last=absolute;list.push({r,year:Math.floor(absolute/12),month:absolute%12+1});
    }
    return list;
  };
  const plans=[],seen=new Set();
  for(const change of input.changes){
    const supplier=change.supplier==="ICOF"?"ICOF":change.supplier==="Golden (GAR)"||change.supplier==="Golden Agri"?"GAR":null;
    const month=parseMonth(change.delivery);
    if(!supplier||!month||month.year!==null&&month.year!==year||change.price!==null&&(typeof change.price!=="number"||!Number.isFinite(change.price)||change.price<=0||change.price>1e9))reject("invalid_change");
    const key=supplier+"|"+month.month;
    if(seen.has(key))reject("duplicate_change");seen.add(key);
    const [pc,pp,mc,priceCol,fc]=vendorCols[supplier];
    if(asDate(grid[3][mc])!==date)reject("quote_date_mismatch");
    const priorDate=asDate(grid[3][pc]);
    if(!priorDate||priorDate>=date)reject("prior_date_unconfirmed");
    const supplierName=norm(grid[5][pc]);
    if(supplier==="ICOF"?supplierName!=="ICOF":!["GAR","GOLDENAGRI","GOLDEN(GAR)"].includes(supplierName))reject("supplier_mismatch");
    const starts=grid.flatMap((row,r)=>productAliases[norm(row[pc])]===product?[r]:[]);
    if(starts.length!==1)reject("product_block_ambiguous");
    const start=starts[0]+1;
    let end=grid.length;
    for(let r=start;r<grid.length;r++)if(["RBDPO","RBDPOIL","RBDPS","RBDPKO","RBDOKI","RBDPKS"].includes(norm(grid[r][pc]))){end=r;break;}
    const current=resolve(mc,start,end,date).filter(m=>m.month===month.month&&m.year===year);
    if(current.length!==1)reject("delivery_not_unique");
    const row=current[0].r;
    if(formula(formulas[row][priceCol]))reject("price_cell_has_formula");
    const previous=resolve(pc,start,end,priorDate).filter(m=>m.month===month.month&&m.year===year&&!blank(grid[m.r][pp]));
    if(previous.length>1)reject("prior_price_ambiguous");
    if(previous.length===1&&previous[0].r!==row)reject("prior_price_row_mismatch");
    if(previous.length===0&&!blank(grid[row][pp]))reject("prior_price_month_mismatch");
    if(previous.length===1&&(!formula(formulas[row][fc])||typeof grid[row][pp]!=="number"||grid[row][pp]<=0))reject("prior_formula_unconfirmed");
    plans.push({address:String.fromCharCode(65+priceCol)+(row+1),row:row+1,supplier,product,delivery_year:year,month:month.month,value:change.price,previous_price:previous.length?grid[previous[0].r][pp]:null,existing_formula:formulas[row][fc]??null});
  }
  return plans;
}
