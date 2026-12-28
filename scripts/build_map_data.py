# Build the map's coastlines, lakes and borders, and the list of cities people can search for.
# Writes site/data/world.json and site/data/cities.json.
# Map from Natural Earth. Cities from GeoNames (CC BY 4.0).
#
# Run it from the main folder of the project: python scripts/build_map_data.py

import json

import geonamescache
import requests
from shapely.geometry import shape
from shapely.geometry.polygon import orient


MAP_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/"
LAND = "ne_50m_land.geojson"
LAKES = "ne_50m_lakes.geojson"
BORDERS = "ne_50m_admin_0_boundary_lines_land.geojson"

MIN_POPULATION = 15000

# Two old names in GeoNames that aren't separate cities
SKIP_CITIES = {("New South Memphis", "TN"), ("East Independence", "MO")}

# GeoNames uses numbers for Canada's provinces and territories
PROVINCES = {
    "01": "AB", "02": "BC", "03": "MB", "04": "NB", "05": "NL", "07": "NS", "08": "ON",
    "09": "PE", "10": "QC", "11": "SK", "12": "YT", "13": "NT", "14": "NU",
}


# Download one Natural Earth file, and return its shapes
def download_shapes(name):
    response = requests.get(MAP_URL + name, timeout=60)
    response.raise_for_status()

    shapes = []
    for feature in response.json()["features"]:
        if feature["geometry"]:
            shapes.append(shape(feature["geometry"]))
    return shapes


# Round a list of points, to keep the file small
def round_points(points, decimals):
    return [[round(longitude, decimals), round(latitude, decimals)] for longitude, latitude in points]


# Smooth the shapes and leave out tiny ones. Sizes are in degrees, so a bigger detail means a rougher map
def simplify_shapes(shapes, detail, min_area, decimals):
    simplified = []
    for full_shape in shapes:
        smooth = full_shape.simplify(detail)

        # Some shapes are made of several parts, like a country's islands
        for part in getattr(smooth, "geoms", [smooth]):
            if part.is_empty:
                continue

            if part.geom_type == "LineString":
                simplified.append(round_points(part.coords, decimals))
            elif part.area >= min_area:
                # d3 needs the outside of a shape to go clockwise, or it fills everything else instead
                part = orient(part, -1)
                rings = [part.exterior, *part.interiors]
                simplified.append([round_points(ring.coords, decimals) for ring in rings])

    return simplified


# Build a rough map for the whole globe, and a detailed one for zooming in
def build_world():
    land = download_shapes(LAND)
    lakes = download_shapes(LAKES)
    borders = download_shapes(BORDERS)

    return {
        "simple": {
            "land": simplify_shapes(land, 0.06, 0.08, 2),
            "lakes": simplify_shapes(lakes, 0.05, 0.3, 2),
            "borders": simplify_shapes(borders, 0.06, 0, 2),
        },
        "detailed": {
            "land": simplify_shapes(land, 0.012, 0.004, 3),
            "lakes": simplify_shapes(lakes, 0.012, 0.01, 3),
            "borders": simplify_shapes(borders, 0.012, 0, 3),
        },
    }


# Get a city's state or province, for the US and Canada only
def find_region(city):
    if city["countrycode"] == "US":
        return city["admin1code"]
    if city["countrycode"] == "CA":
        return PROVINCES.get(city["admin1code"], "")
    return ""


# List every city as [name, region, country, latitude, longitude, population], biggest first
def build_cities():
    cache = geonamescache.GeonamesCache(min_city_population=MIN_POPULATION)
    countries = cache.get_countries()

    cities = []
    for city in cache.get_cities().values():
        region = find_region(city)
        if (city["name"], region) in SKIP_CITIES:
            continue

        cities.append([
            city["name"],
            region,
            countries[city["countrycode"]]["name"],
            round(city["latitude"], 3),
            round(city["longitude"], 3),
            city["population"],
        ])

    return sorted(cities, key=lambda city: city[5], reverse=True)


# Save data as a small JSON file for the website
def save_json(name, data):
    with open(f"site/data/{name}.json", "w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    world = build_world()
    save_json("world", world)
    print("world.json:", len(world["detailed"]["land"]), "pieces of land")

    cities = build_cities()
    save_json("cities", cities)
    print("cities.json:", len(cities), "cities")
