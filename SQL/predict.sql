-- Show the 5 spots with the best chance of a clear sky for one eclipse.
-- Run command: psql eclipse -v eclipse_date=[eclipse] -f sql/predict.sql
-- E.g. for 2027 eclipse: psql eclipse -v eclipse_date=2027-08-02 -f sql/predict.sql
SELECT c.chance_rank, 
       c.spot_number, 
       s.latitude, 
       s.longitude, 
       s.totality_seconds, 
       ROUND(c.clear_pct, 1) AS clear_pct
FROM spot_chances AS c
JOIN sites AS s
ON c.site_id = s.site_id
WHERE c.eclipse_date = :'eclipse_date'
ORDER BY c.chance_rank
LIMIT 5;
