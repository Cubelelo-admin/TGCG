-- 0071 POC totals count each runner once (16 Dec 2026).
--
-- poc_totals (0024) added the runners tagged to a POC and the runners with a category-change adjustment the POC
-- collected or refunded. A runner tagged to the POC who also changed category under them was counted twice: Sadbhav
-- showed 19 on the dashboard's By Group POC table while Registrations lists 18 (TGCG-2590, a Child Runner switch with
-- a -₹850 adjustment). Same for Abhishek, Rajnandgaon Runners and Vivek Singal.
--
-- Now: a POC's count is its distinct runners (tagged to it, or with an adjustment it collected); the amount is as
-- before (their registration amounts plus the adjustments). A runner with no POC whose upgrade a POC collected still
-- counts for that POC, once. Safe to re-run.

begin;

create or replace function poc_totals(p_event_id uuid)
returns table (poc_name text, paid_count bigint, amount_inr numeric) as $$
  select x.poc_name, count(distinct x.registration_id)::bigint, coalesce(sum(x.amt), 0)
  from (
    select r.poc_name, r.id as registration_id, r.amount_inr as amt
    from registrations r
    where r.event_id = p_event_id
      and r.payment_status = 'paid'
      and r.poc_name is not null
    union all
    select a.poc_name, a.registration_id, a.amount_inr
    from registration_adjustments a
    join registrations r on r.id = a.registration_id
    where a.event_id = p_event_id
      and r.payment_status = 'paid'
      and a.poc_name is not null
  ) x
  group by x.poc_name
  order by x.poc_name;
$$ language sql stable;

revoke execute on function poc_totals(uuid) from public, anon, authenticated;
grant execute on function poc_totals(uuid) to service_role;

commit;
