-- CANDIDATE ONLY: production database migration, not applied.
-- Existing historical rows remain unchanged. Do not deploy until reviewed.
begin;
alter table public.mn_offer_entries add column if not exists delivery_year integer;
alter table public.mn_offer_entries add constraint mn_offer_entries_delivery_year_check
 check (delivery_year is null or delivery_year between extract(year from quote_date)::integer and extract(year from quote_date)::integer+2);
create table public.mn_offer_graph_outbox (
 id bigint generated always as identity primary key,
 quote_date date not null,
 product text not null,
 supplier text not null,
 delivery text not null,
 delivery_year integer not null,
 price numeric,
 status text not null default 'pending' check(status in ('pending','processing','verified','failed','blocked')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 lease_id uuid,
 lease_until timestamptz,
 last_error text,
 created_at timestamptz not null default now(),
 verified_at timestamptz
);
create index mn_offer_graph_outbox_pending on public.mn_offer_graph_outbox(status,next_attempt_at,id);
alter table public.mn_offer_graph_outbox enable row level security;
revoke all on public.mn_offer_graph_outbox from public, anon, authenticated;
grant select,insert,update on public.mn_offer_graph_outbox to service_role;
grant usage,select on sequence public.mn_offer_graph_outbox_id_seq to service_role;
create function public.mn_offer_save_with_graph_queue(p_date date,p_product text,p_changes jsonb,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 cell jsonb; v_supplier text; v_delivery text; v_year integer; v_price numeric;
 old_row public.mn_offer_entries%rowtype; v_exists boolean; queued integer:=0;
 seen text[]:=array[]::text[]; cell_key text; current_day date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if p_date is null or p_date<date '2026-06-01' or p_date>current_day
 or p_product is null or p_product not in ('RBDPO','RBDPS','RBDPKS')
 or p_actor is null or jsonb_typeof(p_changes) is distinct from 'array' then
 raise exception using errcode='22023',message='invalid_offer';
 end if;
 if jsonb_array_length(p_changes) not between 1 and 24 then raise exception using errcode='22023',message='invalid_changes'; end if;
 perform pg_advisory_xact_lock(hashtextextended('mn-offer-graph:'||p_date::text||':'||p_product,0));
 for cell in select value from jsonb_array_elements(p_changes) loop
  v_supplier:=cell->>'supplier';v_delivery:=cell->>'delivery';
  if jsonb_typeof(cell->'delivery_year') is distinct from 'number'
  or coalesce(cell->>'delivery_year','') !~ '^[0-9]{4}$'
  or not (cell ? 'price') or jsonb_typeof(cell->'price') not in ('number','null')
  or v_supplier is null or v_supplier not in ('ICOF','Golden (GAR)')
  or v_delivery is null or v_delivery not in ('Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez') then
   raise exception using errcode='22023',message='invalid_cell';
  end if;
  v_year:=(cell->>'delivery_year')::integer;v_price:=(cell->>'price')::numeric;
  if v_year not between extract(year from p_date)::integer and extract(year from p_date)::integer+2
  or (v_price is not null and (v_price<=0 or v_price>1000000000 or scale(v_price)>4)) then
   raise exception using errcode='22023',message='invalid_year_or_price';
  end if;
  cell_key:=v_supplier||'|'||v_delivery;
  if cell_key=any(seen) then raise exception using errcode='22023',message='duplicate_cell'; end if;
  seen:=array_append(seen,cell_key);
  select * into old_row from public.mn_offer_entries
   where quote_date=p_date and supplier=v_supplier and product=p_product and delivery=v_delivery for update;
  v_exists:=found;
  if v_exists and old_row.delivery_year is null then
   raise exception using errcode='22023',message='legacy_delivery_year_unconfirmed';
  end if;
  if v_exists and old_row.delivery_year<>v_year then
   raise exception using errcode='22023',message='delivery_year_conflict';
  end if;
  if v_exists and old_row.price is not distinct from v_price then continue; end if;
  insert into public.mn_offer_entries(quote_date,supplier,product,delivery,delivery_year,price,updated_by,updated_at)
   values(p_date,v_supplier,p_product,v_delivery,v_year,v_price,p_actor,now())
   on conflict(quote_date,supplier,product,delivery) do update
   set price=excluded.price,delivery_year=excluded.delivery_year,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
  insert into public.mn_offer_graph_outbox(quote_date,product,supplier,delivery,delivery_year,price)
   values(p_date,p_product,v_supplier,v_delivery,v_year,v_price);
  queued:=queued+1;
 end loop;
 return jsonb_build_object('saved',jsonb_array_length(p_changes),'queued',queued);
end $$;
revoke all on function public.mn_offer_save_with_graph_queue(date,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.mn_offer_save_with_graph_queue(date,text,jsonb,uuid) to service_role;
commit;
