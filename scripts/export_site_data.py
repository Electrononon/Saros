import json
import os
import psycopg

# Return all 200 spots as a list of dictionaries, ready to save as JSON.
def get_spots(conn):
    with conn.cursor() as cur:
        cur.execute("""
            SELECT c.eclipse_date, c.chance_rank, c.spot_number, s.latitude, s.longitude, s.totality_seconds, ROUND(c.clear_pct, 1) AS clear_pct
            FROM spot_chances AS c
            JOIN sites AS s
            ON c.site_id = s.site_id
            ORDER BY c.eclipse_date, c.spot_number
        """)
        rows = cur.fetchall()

    spots = []
    for eclipse_date, chance_rank, spot_number, latitude, longitude, totality_seconds, clear_pct in rows:
        spots.append({
            "eclipse_date": str(eclipse_date),
            "chance_rank": chance_rank,
            "spot_number": spot_number,
            "latitude": float(latitude),
            "longitude": float(longitude),
            "totality_seconds": float(totality_seconds),
            "clear_pct": float(clear_pct)
        })

    return spots


# Return all 300 tests as a list of dictionaries: each method's spot and its sky.
def get_tests(conn):
    with conn.cursor() as cur:
        cur.execute("""
            SELECT b.eclipse_date, b.year, b.history_sky, b.longest_sky, h.spot_number AS history_spot, l.spot_number AS longest_spot
            FROM backtest AS b
            JOIN sites as h
            ON b.history_site = h.site_id
            JOIN sites as l
            ON b.longest_site = l.site_id
            ORDER BY b.eclipse_date, b.year;
        """)
        rows = cur.fetchall()
    
    tests = []
    for eclipse_date, year, history_sky, longest_sky, history_spot, longest_spot in rows:
        tests.append({
            "eclipse_date": str(eclipse_date),
            "year": int(year),
            "history_sky": history_sky,
            "longest_sky": longest_sky,
            "history_spot": history_spot,
            "longest_spot": longest_spot
        })
    
    return tests


# Return every town inside a path as a list of dictionaries, with its estimated chance of a clear sky.
def get_places(conn):
    with conn.cursor() as cur:
        cur.execute("""
            SELECT p.eclipse_date, p.name, p.country, p.latitude, p.longitude, p.totality_seconds, ROUND(c.clear_pct, 1) AS clear_pct, ROUND(c.nearest_km, 0) AS nearest_km
            FROM places as p
            JOIN place_chances as c
            ON p.place_id = c.place_id
            ORDER BY p.eclipse_date, p.place_id;
        """)
        rows = cur.fetchall()

    places = []
    for eclipse_date, name, country, latitude, longitude, totality_seconds, clear_pct, nearest_km in rows:
        places.append({
            "eclipse_date": str(eclipse_date),
            "name": name,
            "country": country,
            "latitude": float(latitude),
            "longitude": float(longitude),
            "totality_seconds": float(totality_seconds),
            "clear_pct": float(clear_pct),
            "nearest_km": int(nearest_km)
        })
    
    return places


if __name__ == "__main__":
    with psycopg.connect("host=localhost dbname=eclipse") as conn:
        spots = get_spots(conn)
        tests = get_tests(conn)
        places = get_places(conn)

    # Save the spots where the website can read them
    os.makedirs("site/data", exist_ok=True)
    with open("site/data/spots.json", "w") as file:
        json.dump(spots, file)
    
    with open("site/data/tests.json", "w") as file:
        json.dump(tests, file)

    with open("site/data/places.json", "w") as file:
        json.dump(places, file)

    print(f"Saved {len(spots)} spots")
    print(f"Saved {len(tests)} tests")
    print(f"Saved {len(places)} places")
