-- How often each way of choosing a spot had a clear sky, across all tests.
SELECT COUNT(*) AS tests,
       ROUND(100.0 * COUNT(CASE WHEN history_sky = 'clear' THEN 1 END) / NULLIF(COUNT(*), 0), 1) AS history_pct,
       ROUND(100.0 * COUNT(CASE WHEN longest_sky = 'clear' THEN 1 END) / NULLIF(COUNT(*), 0), 1) AS longest_pct
FROM backtest;

-- How often each way of choosing a spot had a clear sky, for each eclipse.
WITH pct_labelled AS (
    SELECT eclipse_date,
           100.0 * COUNT(CASE WHEN history_sky = 'clear' THEN 1 END) / NULLIF(COUNT(*), 0) AS history_pct,
           100.0 * COUNT(CASE WHEN longest_sky = 'clear' THEN 1 END) / NULLIF(COUNT(*), 0) AS longest_pct
    FROM backtest
    GROUP BY eclipse_date
)
SELECT b.eclipse_date,
       e.region,
       ROUND(b.history_pct, 1) AS history_pct,
       ROUND(b.longest_pct, 1) AS longest_pct,
       ROUND(b.history_pct - b.longest_pct, 1) AS gap
FROM pct_labelled AS b
JOIN eclipses AS e
ON e.eclipse_date = b.eclipse_date
ORDER BY gap DESC, b.eclipse_date;

-- How often both ways chose the same spot, and how often the choice changed the outcome.
SELECT eclipse_date,
       COUNT(CASE WHEN history_site = longest_site THEN 1 END) AS same_spot,
       COUNT(CASE WHEN history_sky <> longest_sky THEN 1 END) AS different_sky
FROM backtest
GROUP BY eclipse_date
ORDER BY eclipse_date;

-- How often a typical spot and the best spot in hindsight had a clear sky, across all eclipses.
SELECT ROUND(AVG(typical_pct), 1) AS typical_pct,
       ROUND(AVG(best_pct), 1) AS best_pct
FROM baselines;
