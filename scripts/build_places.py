# Build the list of towns inside each eclipse's path, with an estimate of totality.
# Reads NASA's eclipse path tables and writes data/places.csv.
# Eclipse Predictions by Fred Espenak, NASA's GSFC. Towns from GeoNames (CC BY 4.0).

import csv
from math import sqrt

import geonamescache
from shapely import contains_xy
from shapely.geometry import LineString

from build_sites import ECLIPSES, distance_km, download, fill_in, nasa_url, read_path


MIN_POPULATION = 1000
MIN_TOTALITY = 10  # 10 seconds
STEP = 20


# Get the path's width in km from each row of NASA's table
def read_widths(page):
    widths = []
    for line in page.splitlines():
        parts = line.split()

        # The same rows that read_path keeps. The width is second from the end
        if len(parts) < 10 or ":" not in parts[0] or "m" not in parts[-1]:
            continue

        widths.append(float(parts[-2]))

    return widths


# Get every town as (name, country, latitude, longitude)
def get_towns():
    cache = geonamescache.GeonamesCache(min_city_population=MIN_POPULATION)
    countries = cache.get_countries()

    towns = []
    for city in cache.get_cities().values():
        country = countries[city["countrycode"]]["name"]
        towns.append((city["name"], country, city["latitude"], city["longitude"]))

    return towns


# Keep only the towns roughly near the path, so there are fewer to check properly
def keep_nearby(towns, points):
    # shapely wants longitude first
    line = LineString([(point[1], point[0]) for point in points])
    area = line.buffer(8)

    nearby = []
    for town in towns:
        if contains_xy(area, town[3], town[2]):
            nearby.append(town)

    return nearby


# Find which of these positions in the list is closest to a town. Returns the position and distance
def closest_of(latitude, longitude, points, positions):
    best = None
    best_distance = None
    for i in positions:
        distance = distance_km(latitude, longitude, points[i][0], points[i][1])
        if best is None or distance < best_distance:
            best = i
            best_distance = distance

    return best, best_distance


# Find the closest point on the central line to a town
def closest_point(latitude, longitude, points):
    # Check every 20th point first, then every point around the best one
    rough, _ = closest_of(latitude, longitude, points, range(0, len(points), STEP))
    start = max(0, rough - STEP)
    end = min(len(points), rough + STEP + 1)

    return closest_of(latitude, longitude, points, range(start, end))


# Estimate totality in seconds. It is longest on the central line and 0 at the edge
def estimate_totality(distance, half_width, central_seconds):
    if distance >= half_width:
        return 0

    return central_seconds * sqrt(1 - (distance / half_width) ** 2)


if __name__ == "__main__":
    towns = get_towns()
    print(f"Checking {len(towns)} towns")

    with open("data/places.csv", "w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(["eclipse_date", "name", "country", "latitude", "longitude", "totality_seconds"])

        for date in ECLIPSES:
            page = download(nasa_url(date), f"nasa_{date}.html")
            rows = read_path(page, date)
            widths = read_widths(page)

            # Fill in both lists the same way, so points[i] and wide_points[i] are the same place
            points = fill_in(rows)
            wide_points = fill_in([(row[0], row[1], row[2], width) for row, width in zip(rows, widths)])

            seen = set()
            for name, country, latitude, longitude in keep_nearby(towns, points):
                i, distance = closest_point(latitude, longitude, points)
                totality_seconds = estimate_totality(distance, wide_points[i][3] / 2, points[i][3])

                # The table allows only one town at each exact location
                location = (f"{latitude:.5f}", f"{longitude:.5f}")
                if totality_seconds < MIN_TOTALITY or location in seen:
                    continue

                seen.add(location)
                writer.writerow([date, name, country, *location, f"{totality_seconds:.1f}"])

            print(f"{date}: {len(seen)} towns")
