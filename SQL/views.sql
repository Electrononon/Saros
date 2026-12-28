-- Views for the backtest, with each one building on the view above it.

-- Whether the sky was clear at one spot on one day, at the hour nearest totality.
-- Clear means low cloud <= 15% and mid cloud <= 15%, with any amount of high cloud.
CREATE OR REPLACE VIEW daily_sky AS
SELECT s.eclipse_date, 
       s.site_id, 
       (c.hour_at AT TIME ZONE 'UTC')::date AS weather_date, 
       CASE
            WHEN c.low_cloud_cover > 15 THEN 'not clear'
            WHEN c.mid_cloud_cover > 15 THEN 'not clear'
            WHEN c.low_cloud_cover IS NULL OR mid_cloud_cover IS NULL THEN 'unknown'
            ELSE 'clear'
       END AS sky
FROM sites as s
JOIN cloud_history as c
ON c.site_id = s.site_id
AND EXTRACT(HOUR FROM c.hour_at AT TIME ZONE 'UTC') = EXTRACT(HOUR FROM (s.mid_totality_at + INTERVAL '30 minutes') AT TIME ZONE 'UTC');

-- How many of the 14 days were clear at one spot in one year.
CREATE OR REPLACE VIEW yearly_sky AS
SELECT eclipse_date, 
       site_id, 
       EXTRACT(YEAR FROM weather_date) AS year, 
       COUNT(CASE WHEN sky = 'clear' THEN 1 END) AS clear_days, 
       COUNT(CASE WHEN sky <> 'unknown' THEN 1 END) AS known_days
FROM daily_sky
GROUP BY eclipse_date, site_id, EXTRACT(YEAR FROM weather_date);

-- Total clear days at one spot in all earlier years.
CREATE OR REPLACE VIEW spot_history AS
SELECT eclipse_date, 
       site_id, 
       year, 
       SUM(clear_days) OVER (
          PARTITION BY site_id
          ORDER BY year
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ) AS past_clear,
       SUM(known_days) OVER (
          PARTITION BY site_id
          ORDER BY year
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ) AS past_known
FROM yearly_sky;

-- The 20 spots of each eclipse ranked by past clear-sky chance, for each year from 1995.
CREATE OR REPLACE VIEW ranked_spots AS
WITH percentages AS (
     SELECT h.eclipse_date,
            h.year,
            h.site_id,
            s.spot_number,
            s.totality_seconds,
            100.0 * h.past_clear / NULLIF(h.past_known, 0) AS past_pct
     FROM spot_history AS h
     JOIN sites AS s
     ON h.site_id = s.site_id 
     WHERE h.year >= 1995
)
SELECT eclipse_date,
       year,
       site_id,
       past_pct,
       ROW_NUMBER() OVER (
           PARTITION BY eclipse_date, year
           ORDER BY past_pct DESC, totality_seconds DESC, spot_number
       ) AS history_rank
FROM percentages;

-- Whether the sky was clear at each spot on the eclipse day itself, in each year.
CREATE OR REPLACE VIEW eclipse_day_sky AS
SELECT eclipse_date, 
       site_id, 
       EXTRACT(YEAR FROM weather_date) AS year, 
       sky
FROM daily_sky
WHERE EXTRACT(MONTH FROM weather_date) = EXTRACT(MONTH FROM eclipse_date)
AND EXTRACT(DAY FROM weather_date) = EXTRACT(DAY FROM eclipse_date);

-- The spot with the longest totality for each eclipse. Ties go to the lower spot number.
CREATE OR REPLACE VIEW longest_spots AS
WITH numbered AS (
    SELECT eclipse_date,
           site_id,
           ROW_NUMBER() OVER (
               PARTITION BY eclipse_date
               ORDER BY totality_seconds DESC, spot_number
           ) AS totality_rank
    FROM sites
)
SELECT eclipse_date, site_id
FROM numbered
WHERE totality_rank = 1;

-- Whether the sky was clear on the eclipse day at two spots, for each eclipse and year:
-- the one that was clear most often in earlier years, and the one with the longest totality.
-- Only uses the eclipses that are part of the backtest.
CREATE OR REPLACE VIEW backtest AS
SELECT p.eclipse_date,
       p.year,
       p.site_id AS history_site,
       h.sky AS history_sky,
       l.site_id AS longest_site,
       t.sky AS longest_sky
FROM ranked_spots AS p
JOIN longest_spots AS l
ON l.eclipse_date = p.eclipse_date
JOIN eclipse_day_sky AS h
ON h.site_id = p.site_id AND h.year = p.year
JOIN eclipse_day_sky AS t
ON t.site_id = l.site_id AND t.year = p.year
JOIN eclipses AS e
ON e.eclipse_date = p.eclipse_date
WHERE p.history_rank = 1
AND e.in_backtest;

-- Each spot's chance of a clear sky using all 40 years, ranked within its eclipse.
CREATE OR REPLACE VIEW spot_chances AS
WITH clear_percentages AS (
     SELECT s.site_id,
            s.eclipse_date,
            s.spot_number,
            s.totality_seconds,
            100.0 * SUM(y.clear_days) / NULLIF(SUM(y.known_days), 0) AS clear_pct
     FROM sites AS s
     JOIN yearly_sky AS y
     ON s.site_id = y.site_id
     GROUP BY s.site_id,
            s.eclipse_date,
            s.spot_number,
            s.totality_seconds
)
SELECT eclipse_date,
       site_id,
       spot_number,
       totality_seconds,
       clear_pct,
       ROW_NUMBER() OVER (
          PARTITION BY eclipse_date
          ORDER BY clear_pct DESC, totality_seconds DESC
       ) AS chance_rank
FROM clear_percentages;

-- Compute distance between two coordinates, in kilometers.
CREATE OR REPLACE FUNCTION distance_km(lat1 NUMERIC, lon1 NUMERIC, lat2 NUMERIC, lon2 NUMERIC)
RETURNS NUMERIC
LANGUAGE SQL IMMUTABLE
AS $$
    SELECT CAST(2 * 6371 * ASIN(SQRT(
        POWER(SIN(RADIANS(lat2 - lat1) / 2), 2)
        + COS(RADIANS(lat1)) * COS(RADIANS(lat2)) * POWER(SIN(RADIANS(lon2 - lon1) / 2), 2)
    )) AS NUMERIC)
$$;

-- Each town's chance of a clear sky, estimated from its two nearest viewing spots.
CREATE OR REPLACE VIEW place_chances AS
WITH spot_distances AS (
       SELECT p.place_id, 
              c.clear_pct, 
              distance_km(s.latitude, s.longitude, p.latitude, p.longitude) AS km
       FROM places as p
       JOIN sites as s
       ON s.eclipse_date = p.eclipse_date
       JOIN spot_chances as c
       ON s.site_id = c.site_id),
ranked_distances AS (
       SELECT place_id, 
              clear_pct, 
              km, 
              ROW_NUMBER() OVER (
                     PARTITION BY place_id
                     ORDER BY km
              ) AS distance_rank
       FROM spot_distances
)
SELECT place_id, 
       SUM(clear_pct / GREATEST(km, 1)) / SUM(1 / GREATEST(km, 1)) AS clear_pct,
       MIN(km) AS nearest_km
FROM ranked_distances
WHERE distance_rank <= 2
GROUP BY place_id;

-- How often the sky was clear at a typical spot and at the best spot, for each eclipse.
-- The best spot is picked in hindsight, so it's a limit to compare with, not a real method.
CREATE OR REPLACE VIEW baselines AS
WITH spot_rates AS (
    -- How often the sky was clear on eclipse day at each spot, from 1995 to 2024
    SELECT d.eclipse_date,
           d.site_id,
           100.0 * COUNT(CASE WHEN d.sky = 'clear' THEN 1 END) / NULLIF(COUNT(*), 0) AS clear_pct
    FROM eclipse_day_sky AS d
    JOIN eclipses AS e
    ON d.eclipse_date = e.eclipse_date
    WHERE e.in_backtest
    AND d.year >= 1995
    GROUP BY d.eclipse_date, d.site_id
)
SELECT eclipse_date,
       ROUND(AVG(clear_pct), 1) AS typical_pct,
       ROUND(MAX(clear_pct), 1) AS best_pct
FROM spot_rates
GROUP BY eclipse_date
ORDER BY eclipse_date;
