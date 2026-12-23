-- 0089 Raigarh 6 KM ticket name (23 Dec 2026).
--
-- Every 6 KM runner in TGCG Raigarh 2027 can win a cash prize (0088), so "Non Competitive" comes off the ticket name.
-- The group stays non_competitive: there is still no competitive 6 KM entry. Raigarh only; Raipur is not touched.
--
-- Run after 0088, which finds the ticket by its old name. Safe to re-run.

update ticket_categories
set name = '6KM - Dream Run'
where event_id = (select id from events where slug = 'raigarh-2027')
  and name = '6KM - Dream Run Non Competitive';
