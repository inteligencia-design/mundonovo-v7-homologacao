// Candidate integration at the existing mn-ofertas-historico POST handler.
// Run ONLY after its existing module-access and server-side user authorization.
// This helper is not deployed and does not accept browser calls directly.
export async function saveAuthorizedOffer(db: any, body: any, actor: string) {
  if (!actor || typeof body?.date !== "string" || !Array.isArray(body?.changes)) {
    return { status: 422, body: {error:"invalid_offer"} };
  }
  const {data,error}=await db.rpc("mn_offer_save_with_graph_queue",{
    p_date:body.date,p_product:body.product,p_changes:body.changes,p_actor:actor
  });
  if(error) {
    const allowed=["legacy_delivery_year_unconfirmed","delivery_year_conflict","invalid_offer","invalid_changes","invalid_cell","invalid_year_or_price","duplicate_cell"];
    const message=allowed.includes(error.message)?error.message:"offer_save_unavailable";
    return {status:message==="offer_save_unavailable"?503:422,body:{error:message}};
  }
  return {status:200,body:{saved:data.saved,queued:data.queued,excel_status:data.queued?"pending":"no_change"}};
}
