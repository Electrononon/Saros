-- Chance of a clear sky at each spot.
-- For viewing eclipses, the rule determining a clear sky is: 
--    low cloud <= 15% and mid cloud <= 15%, with any amount of high cloud.

-- Note: This uses all 40 years, so it describes the past, meaning it's not a prediction.

WITH site_hours AS (
    -- The UTC hour nearest totality for each spot
    SELECT site_id,
           EXTRACT(HOUR FROM (mid_totality_at + INTERVAL '30 minutes') AT TIME ZONE 'UTC') AS totality_hour
    FROM sites
),
labelled AS (
    -- That hour's weather on every day, labelled clear or not
    SELECT s.site_id,
           CASE
               WHEN low_cloud_cover > 15 THEN 'not clear'
               WHEN mid_cloud_cover > 15 THEN 'not clear'
               WHEN low_cloud_cover IS NULL OR mid_cloud_cover IS NULL THEN 'unknown'
               ELSE 'clear'
           END AS sky
    FROM site_hours AS s
    JOIN cloud_history AS c
      ON c.site_id = s.site_id
     AND EXTRACT(HOUR FROM c.hour_at AT TIME ZONE 'UTC') = s.totality_hour
)
-- Clear hours as a percentage of known hours
SELECT site_id,
       COUNT(*) AS total_hours,
       ROUND(
           100.0 * COUNT(CASE WHEN sky = 'clear' THEN 1 END)
           / NULLIF(COUNT(*) - COUNT(CASE WHEN sky = 'unknown' THEN 1 END), 0),
           1
       ) AS pct_clear
FROM labelled
GROUP BY site_id
ORDER BY pct_clear DESC;
