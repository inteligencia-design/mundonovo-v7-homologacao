import {planDailyUpdate} from "./template-plan.mjs";
// Candidate only. 'call' is a server-side Graph client bound to one allowlisted workbook.
// The worker caller MUST hold the exclusive workbook lease and verify the current queue revision.
export async function applyDailyPrices(call: (path:string,method?:string,body?:unknown)=>Promise<any>, worksheet: string, input: any, assertCurrent:()=>Promise<void>) {
  if (typeof worksheet!=="string" || !/^(TESTE-INTEGRACAO|\d{2}-\d{2})$/.test(worksheet)) throw Error("worksheet_not_allowlisted");
  if(worksheet!=="TESTE-INTEGRACAO" && worksheet!==input.date.slice(8,10)+"-"+input.date.slice(5,7)) throw Error("worksheet_date_mismatch");
  const ws="/worksheets/"+encodeURIComponent(worksheet);
  const range=(a:string)=>ws+"/range(address='"+a+"')";
  const read=async()=>{const r=await call(range("A1:M66"));if(!r.ok||!Array.isArray(r.data?.values)||!Array.isArray(r.data?.formulas))throw Error("sheet_read_failed");return r.data;};
  const blank=(v:any)=>v===null||v===undefined||v==="";
  const same=(a:any,b:any)=>b===null?blank(a):typeof b==="number"&&!blank(a)&&Math.abs(Number(String(a).replace(",","."))-b)<1e-7;
  const isFormula=(v:any)=>typeof v==="string"&&v.startsWith("=");
  const before=await read();
  const patches=planDailyUpdate(before.values,before.formulas,input);
  for(const p of patches){
    await assertCurrent();
    const old=before.values[p.row-1][p.address[0].charCodeAt(0)-65];
    if(same(old,p.value))continue;
    const w=await call(range(p.address),"PATCH",{values:[[p.value===null?"":p.value]]});
    if(!w.ok)throw Error("price_write_pending");
  }
  const after=await read();
  if(before.formulas.length!==after.formulas.length)throw Error("formula_shape_changed");
  for(let r=0;r<before.formulas.length;r++)for(let c=0;c<before.formulas[r].length;c++){
    const a=before.formulas[r][c],b=after.formulas[r]?.[c];
    if((isFormula(a)||isFormula(b))&&a!==b)throw Error("formula_changed");
  }
  for(const p of patches){
    const c=p.address[0].charCodeAt(0)-65,r=p.row-1;
    if(!same(after.values[r]?.[c],p.value))throw Error("price_readback_failed");
    if(p.previous_price!==null&&p.value!==null){
      const actual=after.values[r]?.[c+1],expected=p.value/p.previous_price-1;
      if(!same(actual,expected))throw Error("variation_check_failed");
    }
  }
  await assertCurrent();
  // Caller closes persistent Graph session, re-reads outside session, and only then acknowledges outbox.
  return {worksheet,cells:patches.map(p=>p.address),formulas_preserved:true,session_readback_verified:true};
}
