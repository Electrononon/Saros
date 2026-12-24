# Download hourly cloud cover for every viewing spot, and save it to Postgres.
# Weather data from Open-Meteo (ERA5).

import time
import psycopg
import requests
from datetime import timedelta


FIRST_YEAR = 1985
LAST_YEAR = 2024
HOURS_PER_SITE = 336  # 14 days x 24 hours per day


# Get the first and last day of the two weeks around an eclipse, in a given year
def date_window(eclipse_date, year):
    eclipse_year = eclipse_date.replace(year=year)
    start = eclipse_year - timedelta(days=7)
    end = eclipse_year + timedelta(days=6)

    return start, end


# Get hourly cloud cover for several sites in one request, from start to end
def fetch_year(sites, start, end):
    response = requests.get(
        "https://archive-api.open-meteo.com/v1/archive",
        params={
            "latitude": ",".join(str(site[1]) for site in sites),
            "longitude": ",".join(str(site[2]) for site in sites),
            "start_date": str(start),
            "end_date": str(end),
            "hourly": "cloud_cover_low,cloud_cover_mid,cloud_cover_high",
            "models": "era5",
        },
        timeout=300,
    )
    response.raise_for_status()
    results = response.json()

    # Ensure that results is a list of dictionaries
    # One site only gives a dictionary, while several sites already give a list of dictionaries.
    if isinstance(results, dict):
        results = [results]

    rows = []
    for site, result in zip(sites, results, strict=True):
        hourly = result["hourly"]
        for low, mid, high, hour_at in zip(
            hourly["cloud_cover_low"],
            hourly["cloud_cover_mid"],
            hourly["cloud_cover_high"],
            hourly["time"],
            strict=True,
        ):
            rows.append((site[0], low, mid, high, hour_at + "+00:00"))

    return rows


# Try a request up to 5 times, waiting longer after each failure
def fetch_with_retry(sites, start, end):
    for attempt in range(1, 6):
        try:
            return fetch_year(sites, start, end)
        except requests.RequestException as error:
            print(f"Attempt {attempt} failed: {error}")
            if attempt == 5:
                raise
            time.sleep(60 * attempt)


# Save rows to cloud_history, skipping any hour that is already there
def save_rows(conn, rows):
    with conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO cloud_history
                (site_id, low_cloud_cover, mid_cloud_cover, high_cloud_cover, hour_at)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (site_id, hour_at) DO NOTHING
            """,
            rows,
        )


# Count how many hours are already saved for one site, from start to end
def count_rows(conn, site_id, start, end):
    first_hour = f"{start}T00:00+00:00"
    day_after = f"{end + timedelta(days=1)}T00:00+00:00"

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT COUNT(*)
            FROM cloud_history
            WHERE site_id = %s AND hour_at >= %s AND hour_at < %s
            """,
            (site_id, first_hour, day_after),
        )
        return cur.fetchone()[0]


# Get the date of every eclipse, oldest first
def get_eclipse_dates(conn):
    with conn.cursor() as cur:
        cur.execute("SELECT eclipse_date FROM eclipses ORDER BY eclipse_date")
        return [row[0] for row in cur.fetchall()]


# Get the id, latitude and longitude of every site for one eclipse
def get_sites(conn, eclipse_date):
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT site_id, latitude, longitude
            FROM sites
            WHERE eclipse_date = %s
            ORDER BY spot_number
            """,
            (eclipse_date,),
        )
        return cur.fetchall()


if __name__ == "__main__":
    with psycopg.connect("host=localhost dbname=eclipse") as conn:
        for eclipse_date in get_eclipse_dates(conn):
            sites = get_sites(conn, eclipse_date)

            for year in range(FIRST_YEAR, LAST_YEAR + 1):
                start, end = date_window(eclipse_date, year)

                # Only ask for the sites that aren't fully saved yet
                missing = []
                for site in sites:
                    if count_rows(conn, site[0], start, end) != HOURS_PER_SITE:
                        missing.append(site)

                if not missing:
                    print("skip", eclipse_date, year)
                    continue

                rows = fetch_with_retry(missing, start, end)
                save_rows(conn, rows)
                conn.commit()

                print("saved", eclipse_date, year, len(rows))
                time.sleep(3)
