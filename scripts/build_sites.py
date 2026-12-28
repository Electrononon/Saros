# Build the list of viewing spots: 20 for each eclipse, evenly spaced over land.
# Reads NASA's eclipse path tables and writes data/sites.csv.
# Eclipse Predictions by Fred Espenak, NASA's GSFC. Map outlines from Natural Earth.

import csv
import json
import time
from datetime import datetime, timedelta
from math import radians, sin, cos, asin, sqrt
from pathlib import Path

import requests
from shapely.geometry import Point, shape
from shapely.ops import unary_union
from shapely.prepared import prep


ECLIPSES = [
    "1999-08-11",
    "2001-06-21",
    "2006-03-29",
    "2008-08-01",
    "2009-07-22",
    "2017-08-21",
    "2020-12-14",
    "2024-04-08",
    "2027-08-02",
    "2028-07-22",
    "2030-11-25",
    "2034-03-20",
    "2035-09-02",
    "2037-07-13",
    "2038-12-26",
    "2041-04-30",
    "2042-04-20",
    "2044-08-23",
    "2045-08-12",
]

SPOTS_PER_ECLIPSE = 20
MIN_ROWS = 20
GAP_KM = 5


# Compute distance between two coordinates, in kilometers
def distance_km(lat1, lon1, lat2, lon2):
    lat1, lon1, lat2, lon2 = map(radians, (lat1, lon1, lat2, lon2))

    dlat = lat2 - lat1
    dlon = lon2 - lon1

    h = sin(dlat/2)**2 + cos(lat1) * cos(lat2) * sin(dlon/2)**2

    return 2 * 6371 * asin(sqrt(h))


# Pick n evenly spaced points from a list
def pick_even(point_lst, n):
    step = (len(point_lst) - 1) / (n - 1)

    points = []
    for i in range(0, n):
        points.append(point_lst[round(i * step)])

    return points


# Get the text of a web page, and save a copy so it only downloads once
def download(url, file_name):
    path = Path("data/raw") / file_name

    if not path.exists():
        response = requests.get(url, timeout=60)
        response.raise_for_status()

        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(response.text, encoding="utf-8")
        time.sleep(1)

    return path.read_text(encoding="utf-8")


# Build the address of NASA's table for one eclipse date
def nasa_url(date):
    day = datetime.strptime(date, "%Y-%m-%d")
    months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    month = months[day.month - 1]

    if day.year <= 2000:
        folder = "SEpath1951"
    else:
        folder = "SEpath2001"

    return f"https://eclipse.gsfc.nasa.gov/SEpath/{folder}/SE{day.year}{month}{day.day:02d}Tpath.html"


# Turn parts like "32" and "17.0N" into decimal degrees. South and west are negative.
def to_decimal(degrees, minutes_and_letter):
    minutes = float(minutes_and_letter[:-1])
    letter = minutes_and_letter[-1]

    decimal = int(degrees) + minutes / 60
    if letter == "S" or letter == "W":
        decimal = -decimal

    return decimal


# Some eclipses start just before midnight, so their first rows belong to the day before
def fix_midnight(rows):
    fixed = []
    for latitude, longitude, mid_totality_at, totality_seconds in rows:
        if mid_totality_at > rows[-1][2]:
            mid_totality_at -= timedelta(days=1)
        fixed.append((latitude, longitude, mid_totality_at, totality_seconds))

    return fixed


# Turn NASA's table into a list of (latitude, longitude, time, totality seconds)
def read_path(page, date):
    midnight = datetime.strptime(date, "%Y-%m-%d")

    rows = []
    for line in page.splitlines():
        parts = line.split()

        # Table rows start with a time like 18:42 and end with a length like 04m22.7s
        if len(parts) < 10 or ":" not in parts[0] or "m" not in parts[-1]:
            continue

        # Count from the end of the row, where the central line is
        latitude = to_decimal(parts[-9], parts[-8])
        longitude = to_decimal(parts[-7], parts[-6])

        hour, minute = parts[0].split(":")
        mid_totality_at = midnight + timedelta(hours=int(hour), minutes=int(minute))

        tot_min, tot_sec = parts[-1].strip("s").split("m")
        totality_seconds = int(tot_min) * 60 + float(tot_sec)

        rows.append((latitude, longitude, mid_totality_at, totality_seconds))

    return fix_midnight(rows)


# Add extra points between NASA's rows, about GAP_KM apart
def fill_in(rows):
    points = []
    for start, end in zip(rows, rows[1:]):
        # Skip the jump from 180 to -180 degrees, which is far out at sea
        if abs(end[1] - start[1]) > 180:
            continue

        distance = distance_km(start[0], start[1], end[0], end[1])
        pieces = max(1, round(distance / GAP_KM))

        for i in range(0, pieces):
            fraction = i / pieces
            latitude = start[0] + (end[0] - start[0]) * fraction
            longitude = start[1] + (end[1] - start[1]) * fraction
            mid_totality_at = start[2] + (end[2] - start[2]) * fraction
            totality_seconds = start[3] + (end[3] - start[3]) * fraction
            points.append((latitude, longitude, mid_totality_at, totality_seconds))

    points.append(rows[-1])
    return points


# Load a map file, and join its outlines into one shape
def load_map(name):
    url = f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{name}.geojson"
    data = json.loads(download(url, f"{name}.geojson"))

    outlines = []
    for feature in data["features"]:
        if feature["geometry"]:
            outlines.append(shape(feature["geometry"]))

    return prep(unary_union(outlines))


# Keep only the points that are on land and not in a lake
def keep_land(points, land, lakes):
    land_points = []
    for point in points:
        # shapely wants longitude first
        location = Point(point[1], point[0])
        if land.contains(location) and not lakes.contains(location):
            land_points.append(point)

    return land_points


if __name__ == "__main__":
    land = load_map("ne_50m_land")
    lakes = load_map("ne_50m_lakes")

    with open("data/sites.csv", "w", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(["eclipse_date", "spot_number", "latitude", "longitude", "mid_totality_at", "totality_seconds"])

        for date in ECLIPSES:
            page = download(nasa_url(date), f"nasa_{date}.html")
            rows = read_path(page, date)
            if len(rows) < MIN_ROWS:
                raise SystemExit(f"{date}: only found {len(rows)} rows, so check the page")

            points = fill_in(rows)
            land_points = keep_land(points, land, lakes)
            spots = pick_even(land_points, SPOTS_PER_ECLIPSE)

            for spot_number, spot in enumerate(spots, start=1):
                latitude, longitude, mid_totality_at, totality_seconds = spot
                writer.writerow([
                    date,
                    spot_number,
                    f"{latitude:.5f}",
                    f"{longitude:.5f}",
                    mid_totality_at.strftime("%Y-%m-%d %H:%M:%S+00"),
                    f"{totality_seconds:.1f}",
                ])

            first = spots[0]
            last = spots[-1]
            print(f"{date}: {len(spots)} spots, from {first[0]:.1f}, {first[1]:.1f} to {last[0]:.1f}, {last[1]:.1f}")
