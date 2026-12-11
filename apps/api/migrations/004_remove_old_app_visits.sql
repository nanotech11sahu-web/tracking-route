-- One-time cleanup requested by the owner on 2026-12-11: remove visits made with the old app
-- (no business picked). Visits made with the shop-visit flow are kept.
UPDATE stops SET matched_visit_id = NULL, matched_client_id = NULL WHERE matched_visit_id IN (SELECT id FROM (SELECT id FROM visits WHERE business_id IS NULL) AS old_visits);
DELETE FROM visits WHERE business_id IS NULL;
