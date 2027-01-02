-- 0090 Raigarh 6 KM prize wording (2 Jan 2027).
--
-- "Every 6 KM runner can win a cash prize" (0088) could be read as everyone getting money. The registration form's
-- 6 KM description now says that the top 3 in each category win. Raigarh only; Raipur is not touched.
--
-- Run after 0089, which renamed the ticket. Safe to re-run.

update ticket_categories
set description = 'Open to everyone, no competitive entry needed. Cash prizes for the top 3 in each category: Open (any gender), Women, and 45+ (men and women each). Winners submit photo ID, proof of age and bank details after the race.'
where event_id = (select id from events where slug = 'raigarh-2027')
  and name = '6KM - Dream Run';
