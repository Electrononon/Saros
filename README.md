# Saros

Saros is a PostgreSQL project and interactive map that helps you choose where to watch a total solar eclipse. It uses 40 years of historical cloud data to estimate how often the sky is clear along an eclipse's path, and tests whether that history leads to better viewing spots.

**Live site:** https://saros-eclipse.vercel.app

![The Saros map](docs/map.png)

## Overview

Totality lasts only a few minutes, and clouds can hide all of it. The location with the longest totality is not necessarily the one with the best chance of a clear sky, so choosing where to watch involves a trade-off.

Saros has two parts:

- **PostgreSQL backtest:** compares choosing the spot with the clearest past against choosing the spot with the longest totality.
- **Interactive map:** recommends towns based on historical cloud cover, length of totality, and distance from a starting city.

## Features

- Town recommendations for 19 total solar eclipses between 1999 and 2045
- Maximum coverage of the Sun from any starting city
- Cloud history for 20 weather spots along each path
- An interactive map that zooms from the whole globe to street level

## Results

| Selection method | Clear sky | Tests |
|---|---|---|
| Best single spot in hindsight | 88.3% | 265 of 300 |
| Clearest past | 83.7% | 251 of 300 |
| Longest totality | 65.7% | 197 of 300 |
| Typical spot (average of all 20) | 51.5% | 3,091 of 6,000 |

Choosing the spot with the clearest past produced a clear sky 18.0 percentage points more often than choosing the longest totality (95% confidence interval: 6.7 to 31.3). The interval is wide because the backtest covers only 10 paths. Past clouds performed better on 6 of those paths and tied on the other 4. Under a stricter definition of a clear sky, the advantage was 20.3 percentage points.

The best single spot in hindsight is the one on each path that was clear most often during the test years. It can only be known afterward, so it serves as an upper reference point. Compared with a typical spot, choosing by past clouds recovered 87% of the possible improvement: (83.7 − 51.5) ÷ (88.3 − 51.5).

### Results by eclipse

The chart shows the number of clear-sky years out of 30 for each eclipse path.

![Results by eclipse](docs/findings.png)

More detail is available on the [findings page](https://saros-eclipse.vercel.app/findings.html).

## Method

### Backtest

Each of the 10 eclipse paths has 20 weather spots along its center line. For every year from 1995 to 2024, both methods select one spot per path, and the selection is checked against that year's weather on the eclipse's calendar date. This gives 10 paths × 30 years = 300 tests. The 9 eclipses from 2030 to 2045 were added later for the map and are not part of the backtest.

Every path is tested on the same 30 years, regardless of when its eclipse took place. Each test treats the year as if the eclipse had happened then, and uses only the weather before it.

The cloud data begins in 1985, so the first test year has 10 years of history to draw on. Each later test has one more year.

### Historical cloud cover

A spot's history covers a 14-day window in each earlier year: the 7 days before the eclipse date, the date itself, and the 6 days after. Only the hour nearest totality is used.

Each test uses only years before the one being tested. `tests/future_weather_test.sql` verifies that no later weather affects a selection.

### Definition of a clear sky

A sky is classified as clear when low and middle clouds each cover 15% of the sky or less. High clouds are allowed because they are often thin enough to see the Sun through, although thick ones can still hide it.

This is a modeling choice, not a standard definition. The limits were chosen before any weather data was loaded, so they were not adjusted to fit the results. The stricter definition lowers the low and middle cloud limits to 10% and limits high clouds to 50%.

### Confidence interval

The confidence interval is calculated by bootstrapping the 10 eclipse paths. Tests on the same path share the same spots and much of the same history, so they are not independent.

## Database

| Table | One row represents |
|---|---|
| `eclipses` | One eclipse |
| `sites` | One weather spot on an eclipse path |
| `cloud_history` | Cloud cover at one spot for one hour (about 5.1 million rows) |
| `places` | One town in an eclipse path |

The backtest is built as a chain of views. Each view builds on the previous one, from hourly cloud cover to clear days per year, historical totals, ranked spots, and final results.

A window function totals each spot's clear days and excludes the year being tested and all later years:

```sql
SUM(clear_days) OVER (
    PARTITION BY site_id
    ORDER BY year
    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
) AS past_clear
```

The website does not connect to the database. The results are exported as JSON files, which the site loads directly.

## Town recommendations

The site scores each town in an eclipse's path and recommends the highest-scoring ones:

```text
score = (clear chance)² × √(totality ÷ longest totality on the path) × 0.5^(distance ÷ halving distance)
```

- **Clear chance** is squared, which gives it more weight than totality. It is estimated from the two nearest weather spots, using all years from 1985 to 2024.
- **Totality** is measured relative to the longest totality on the path.
- **Distance** halves the score every 500 km, or every half of the distance to the nearest town in the path if that is larger. This keeps recommendations useful for distant starting cities. Distances are straight lines, and distance can also be ignored.

## Technology

| Component | Tools |
|---|---|
| Database | PostgreSQL 19 |
| Data processing | Python 3.12, requests, psycopg, shapely, geonamescache, ephem |
| Website | HTML, CSS, JavaScript, D3, MapLibre |
| Hosting | Vercel |

### Project structure

```text
SQL/          Tables, views, results, and predictions
tests/        Data checks and the future-weather test
scripts/      Data download and site export
data/         Weather spots and towns
predictions/  Dated predictions for 2027 and 2028
site/         Website
docs/         Images for this README
```

## Setup

**Requirements:** PostgreSQL and Python 3.12

The commands below are for a macOS or Linux terminal. After step 1, run them from the project folder.

### 1. Clone the repository and install the packages

```bash
git clone https://github.com/electrononon/Saros.git
cd Saros
python3.12 -m venv .venv
source .venv/bin/activate
pip install requests "psycopg[binary]" shapely geonamescache ephem
```

To view the website without rebuilding the data, skip to step 5. The exported data is included in the repository.

### 2. Create the database

```bash
createdb eclipse
psql eclipse -f SQL/schema.sql
psql eclipse -f SQL/eclipses.sql
psql eclipse -c "\copy sites (eclipse_date, spot_number, latitude, longitude, mid_totality_at, totality_seconds) FROM 'data/sites.csv' CSV HEADER"
psql eclipse -c "\copy places (eclipse_date, name, country, latitude, longitude, totality_seconds) FROM 'data/places.csv' CSV HEADER"
```

### 3. Download the cloud data

The download can take several hours. It can be stopped and restarted safely.

```bash
python scripts/load_weather.py
```

### 4. Run the analysis and tests

```bash
psql eclipse -f SQL/views.sql
psql eclipse -f SQL/results.sql
python scripts/bootstrap.py
psql eclipse -f tests/data_tests.sql
psql eclipse -f tests/future_weather_test.sql
python scripts/export_site_data.py
```

### 5. Run the site

```bash
python3 -m http.server 8000 -d site
```

The site is then available at http://localhost:8000.

## Limitations

The main limitations are the small number of eclipse paths and the use of modeled cloud data instead of direct observations. Testing more paths and comparing the cloud data with satellite images would strengthen the results. The [findings page](https://saros-eclipse.vercel.app/findings.html) covers the limitations in more detail.

## Data sources

- **Clouds:** ERA5 data from [Open-Meteo](https://open-meteo.com/), generated using Copernicus Climate Change Service information
- **Eclipse paths:** Eclipse Predictions by Fred Espenak, NASA's GSFC
- **Towns and cities:** [GeoNames](https://www.geonames.org/) (CC BY 4.0)
- **Coastlines and borders:** [Natural Earth](https://www.naturalearthdata.com/)
- **Streets:** [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://www.openmaptiles.org/), and [OpenStreetMap](https://www.openstreetmap.org/copyright)