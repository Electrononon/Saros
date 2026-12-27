import json
import os
import psycopg

# Return all 200 spots as a list of dictionaries, ready to save as JSON.
def get_spots(conn):
    with conn.cursor() as cur:
        cur.execute("""
            SELECT c.eclipse_date, c.chance_rank, c.spot_number,
                s.latitude, s.longitude, s.totality_seconds,
                ROUND(c.clear_pct, 1) AS clear_pct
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

if __name__ == "__main__":
    with psycopg.connect("host=localhost dbname=eclipse") as conn:
        spots = get_spots(conn)

    # Save the spots where the website can read them
    os.makedirs("site/data", exist_ok=True)
    with open("site/data/spots.json", "w") as file:
        json.dump(spots, file)

    print(f"Saved {len(spots)} spots")
