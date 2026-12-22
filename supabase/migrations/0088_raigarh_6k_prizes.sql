-- 0088 Raigarh 6 KM cash prizes (22 Dec 2026).
--
-- Every 6 KM runner in TGCG Raigarh 2027 can win a cash prize, with no competitive entry. The registration form's
-- 6 KM description said "without competing for prizes"; this replaces it. Raigarh only; Raipur is not touched.
--
-- Safe to re-run.

update ticket_categories
set description = 'Open to everyone. Every 6 KM runner can win a cash prize: top 3 in Open (any gender), top 3 Women, and top 3 in 45+ (men and women each). Winners submit photo ID, proof of age and bank details after the race.'
where event_id = (select id from events where slug = 'raigarh-2027')
  and name = '6KM - Dream Run Non Competitive';
