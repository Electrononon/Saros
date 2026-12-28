-- Check the data and the views. Every problem count must be 0.
WITH wrong_eclipses AS (
    SELECT eclipse_date FROM sites GROUP BY eclipse_date HAVING COUNT(*) <> 20
), 
wrong_spots AS (
    SELECT site_id FROM cloud_history GROUP BY site_id HAVING COUNT(*) <> 13440 
),
wrong_picks AS (
    SELECT eclipse_date, year
    FROM ranked_spots
    GROUP BY eclipse_date, year
    HAVING COUNT(CASE WHEN history_rank = 1 THEN 1 END) <> 1
)
SELECT 'No missing cloud values' AS test, COUNT(*) AS problems
FROM cloud_history
WHERE low_cloud_cover IS NULL
   OR mid_cloud_cover IS NULL
   OR high_cloud_cover IS NULL

UNION ALL

SELECT 'Every eclipse has 20 spots', COUNT(*)
FROM wrong_eclipses

UNION ALL

SELECT 'Every spot has 13440 hours', COUNT(*)
FROM wrong_spots

UNION ALL

SELECT 'Percentages are between 0 and 100', COUNT(*)
FROM ranked_spots
WHERE past_pct < 0 OR past_pct > 100

UNION ALL

SELECT 'History covers exactly the earlier years', COUNT(*)
FROM spot_history AS h
JOIN eclipses AS e
ON e.eclipse_date = h.eclipse_date
WHERE e.in_backtest
AND h.year > 1985
AND h.past_known <> 14 * (h.year - 1985)

UNION ALL

SELECT 'Every test has exactly one pick', COUNT(*)
FROM wrong_picks;
