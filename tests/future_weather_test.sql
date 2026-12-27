-- Check that changing future weather never changes an earlier prediction.
-- We make every sky clear from 2011 onwards, and see if any prediction up to and including 2011 changes.
-- The prediction for 2011 must not change either, because it only uses 1985 to 2010.
-- For the test to pass, early_changed must be 0, and late_changed must be above 0.

BEGIN;

CREATE TEMPORARY TABLE before_change AS
SELECT * FROM ranked_spots;

UPDATE cloud_history SET low_cloud_cover = 0, mid_cloud_cover = 0, high_cloud_cover = 0 WHERE hour_at >= '2011-01-01 00:00:00+00';

SELECT COUNT(CASE WHEN b.year <= 2011 THEN 1 END) AS early_changed,
       COUNT(CASE WHEN b.year > 2011 THEN 1 END) AS late_changed
FROM before_change AS b
JOIN ranked_spots AS r
ON b.eclipse_date = r.eclipse_date
AND b.year = r.year
AND b.site_id = r.site_id
WHERE r.past_pct <> b.past_pct;

ROLLBACK;
