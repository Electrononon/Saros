-- The first 10 eclipses are in the backtest. The later ones were added after it, only for the map.
INSERT INTO eclipses (eclipse_date, region, in_backtest)
VALUES
    ('1999-08-11', 'Europe, Middle East, South Asia', TRUE),
    ('2001-06-21', 'Southern Africa', TRUE),
    ('2006-03-29', 'West and North Africa, Turkey, Central Asia', TRUE),
    ('2008-08-01', 'Arctic, Russia, China', TRUE),
    ('2009-07-22', 'India, China', TRUE),
    ('2017-08-21', 'United States', TRUE),
    ('2020-12-14', 'Chile, Argentina', TRUE),
    ('2024-04-08', 'Mexico, United States, Canada', TRUE),
    ('2027-08-02', 'North Africa, Arabia, Somalia', TRUE),
    ('2028-07-22', 'Australia, New Zealand', TRUE),
    ('2030-11-25', 'Southern Africa, Australia', FALSE),
    ('2034-03-20', 'West and North Africa, Middle East, South Asia', FALSE),
    ('2035-09-02', 'China, Korea, Japan', FALSE),
    ('2037-07-13', 'Australia, New Zealand', FALSE),
    ('2038-12-26', 'Australia, New Zealand', FALSE),
    ('2041-04-30', 'Angola to Somalia', FALSE),
    ('2042-04-20', 'Malaysia, Indonesia, Philippines', FALSE),
    ('2044-08-23', 'Greenland, Canada, United States', FALSE),
    ('2045-08-12', 'United States, Caribbean, South America', FALSE);
