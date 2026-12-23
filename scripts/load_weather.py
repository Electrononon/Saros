import time
import psycopg
import requests


def fetch_year(sites, year):
    """Get two weeks of hourly cloud cover for every site in one request."""
    response = requests.get(
        "https://archive-api.open-meteo.com/v1/archive",
        params={
            "latitude": ",".join(str(site[1]) for site in sites),
            "longitude": ",".join(str(site[2]) for site in sites),
            "start_date": f"{year}-04-01",
            "end_date": f"{year}-04-14",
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


def save_rows(conn, rows):
    with conn.cursor() as cur:
        cur.executemany(
            """
            INSERT INTO cloud_history
                (site_id, low_cloud_cover, mid_cloud_cover, high_cloud_cover, hour_at)
            VALUES (%s, %s, %s, %s, %s)
            """,
            rows,
        )


def count_rows(conn, site_id, year):
    start = f"{year}-04-01T00:00+00:00"
    end = f"{year}-04-15T00:00+00:00"

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT COUNT(*)
            FROM cloud_history
            WHERE site_id = %s AND hour_at >= %s AND hour_at < %s
            """,
            (site_id, start, end),
        )
        return cur.fetchone()[0]


if __name__ == "__main__":
    with psycopg.connect("host=localhost dbname=eclipse") as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT site_id, latitude, longitude FROM sites ORDER BY site_id")
            sites = cur.fetchall()

        for year in range(1985, 2025):
            missing = [site for site in sites if count_rows(conn, site[0], year) != 336]
            if not missing:
                print("skip", year)
                continue

            rows = fetch_year(missing, year)
            save_rows(conn, rows)
            conn.commit()

            print("saved", year, len(rows))
            time.sleep(3)
