-- Rerun the results with a stricter definition of a clear sky, then undo the change.
-- Clear means low cloud <= 10%, mid cloud <= 10% and high cloud <= 50%.
BEGIN;

CREATE OR REPLACE VIEW daily_sky AS
SELECT s.eclipse_date, 
       s.site_id, 
       (c.hour_at AT TIME ZONE 'UTC')::date AS weather_date, 
       CASE
            WHEN c.low_cloud_cover > 10 THEN 'not clear'
            WHEN c.mid_cloud_cover > 10 THEN 'not clear'
            WHEN c.high_cloud_cover > 50 THEN 'not clear'
            WHEN c.low_cloud_cover IS NULL OR mid_cloud_cover IS NULL OR c.high_cloud_cover IS NULL THEN 'unknown'
            ELSE 'clear'
       END AS sky
FROM sites as s
JOIN cloud_history as c
ON c.site_id = s.site_id
AND EXTRACT(HOUR FROM c.hour_at AT TIME ZONE 'UTC') = EXTRACT(HOUR FROM (s.mid_totality_at + INTERVAL '30 minutes') AT TIME ZONE 'UTC');

\ir results.sql

ROLLBACK;
