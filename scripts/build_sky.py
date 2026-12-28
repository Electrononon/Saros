# Work out where the Sun and Moon are during each eclipse, and save it for the website.
# The website uses this to find how much of the Sun is covered from any city.
#
# Run it from the main folder of the project: python scripts/build_sky.py

import json
import math
from datetime import datetime, timedelta

import ephem

KM_PER_AU = 149597870.7
EARTH_RADIUS = 6378
SHADOW_RADIUS = 3700  # The partial shadow reaches a bit less than this far from its middle, in km


# Get the position of the Sun or Moon in km, measured from the middle of the Earth.
# x points to latitude 0, longitude 0, y points to longitude 90 east, and z points to the North Pole
def find_position(body, time, greenwich):
    body.compute(time, epoch=time)
    longitude = body.g_ra - greenwich
    latitude = body.g_dec
    km = body.earth_distance * KM_PER_AU
    return [
        round(km * math.cos(latitude) * math.cos(longitude)),
        round(km * math.cos(latitude) * math.sin(longitude)),
        round(km * math.sin(latitude)),
    ]


# Check if the Moon's partial shadow touches the Earth at this moment
def shadow_touches_earth(sun, moon):
    line = [m - s for s, m in zip(sun, moon)]
    length = math.hypot(*line)
    direction = [value / length for value in line]

    # The closest the middle of the shadow gets to the middle of the Earth
    along = sum(m * d for m, d in zip(moon, direction))
    miss = math.sqrt(math.hypot(*moon) ** 2 - along ** 2)
    return along < 0 and miss < EARTH_RADIUS + SHADOW_RADIUS


# List the Sun and Moon positions for every minute of an eclipse
def build_moments(eclipse_date):
    observer = ephem.Observer()
    observer.lon = "0"
    observer.lat = "0"
    start = datetime.fromisoformat(eclipse_date) - timedelta(hours=12)

    moments = []
    for minute in range(48 * 60):
        time = ephem.Date(start + timedelta(minutes=minute))
        observer.date = time
        greenwich = observer.sidereal_time()
        sun = find_position(ephem.Sun(), time, greenwich)
        moon = find_position(ephem.Moon(), time, greenwich)
        if shadow_touches_earth(sun, moon):
            moments.append(sun + moon)
    return moments


def main():
    with open("site/data/spots.json") as file:
        dates = sorted({spot["eclipse_date"] for spot in json.load(file)})

    sky = []
    for eclipse_date in dates:
        moments = build_moments(eclipse_date)
        sky.append({"eclipse_date": eclipse_date, "moments": moments})
        print(f"{eclipse_date}: {len(moments)} minutes")

    with open("site/data/sky.json", "w") as file:
        json.dump(sky, file, separators=(",", ":"))


if __name__ == "__main__":
    main()
