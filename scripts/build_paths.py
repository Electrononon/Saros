# Draw the path of totality for each eclipse: its center line and its two edges.
# It follows the center line, and at each point walks sideways until totality stops.
#
# Run build_sky.py first, then run this from the main folder of the project:
# python scripts/build_paths.py

import json

import numpy as np

SUN_RADIUS = 696000  # In km, like every distance here
MOON_RADIUS = 1736.8
EARTH_RADIUS = 6371
EQUATOR_RADIUS = 6378.137
FLATTENING = 0.00669438  # The Earth is slightly wider at the equator
SUNSET_ANGLE = -0.83  # The Sun's top edge disappears at this many degrees below the horizon

SECONDS_APART = 2  # How often to check the Sun and Moon
WINDOW = 180  # Check this many moments before and after the shadow passes
POINT_SPACING = 60  # Save a point about every 60 km along the path
END_SPACING = 8  # Use smaller steps past the ends of the center line, to draw the rounded tips
SEARCH_WIDTH = 400  # No path is wider than this on each side
SEARCH_STEP = 8


# Turn a latitude and longitude into an arrow pointing straight up from there
def to_arrow(latitude, longitude):
    latitude, longitude = np.radians(latitude), np.radians(longitude)
    return np.array([
        np.cos(latitude) * np.cos(longitude),
        np.cos(latitude) * np.sin(longitude),
        np.sin(latitude),
    ])


# Turn an arrow back into [longitude, latitude]
def to_place(arrow):
    longitude = np.degrees(np.arctan2(arrow[1], arrow[0]))
    latitude = np.degrees(np.arcsin(arrow[2]))
    return [round(float(longitude), 3), round(float(latitude), 3)]


# Go a distance in km from a point on the globe, in a direction
def travel(start, direction, km):
    angle = km / EARTH_RADIUS
    return start * np.cos(angle) + direction * np.sin(angle)


# Fill in the Sun and Moon positions between the saved minutes
def fill_in_seconds(moments):
    minutes = np.arange(len(moments))
    times = np.arange(0, len(moments) - 1, SECONDS_APART / 60)
    columns = [np.interp(times, minutes, column) for column in np.array(moments, float).T]
    sky = np.array(columns).T
    return sky[:, :3], sky[:, 3:]


# Find where the middle of the Moon's shadow hits the Earth at each moment.
# Returns the moments when it hits, and an arrow to each point
def find_center_line(sun, moon):
    # Stretch the poles so the Earth becomes a perfect ball, which makes this simpler
    stretch = np.array([1, 1, 1 / np.sqrt(1 - FLATTENING)])
    start = moon * stretch
    direction = (moon - sun) * stretch
    direction /= np.linalg.norm(direction, axis=1, keepdims=True)

    along = np.sum(start * direction, axis=1)
    inside = along ** 2 - np.sum(start ** 2, axis=1) + EQUATOR_RADIUS ** 2
    hits = np.flatnonzero(inside >= 0)
    points = start[hits] + direction[hits] * (-along[hits] - np.sqrt(inside[hits]))[:, None]

    # The way that's straight up from a point on the stretched Earth
    arrows = points * stretch
    return hits, arrows / np.linalg.norm(arrows, axis=1, keepdims=True)


# Check if a place gets totality, looking at the moments around when the shadow passes
def gets_totality(up, sun, moon, moment):
    size = EQUATOR_RADIUS / np.sqrt(1 - FLATTENING * up[2] ** 2)
    position = size * up * np.array([1, 1, 1 - FLATTENING])

    window = slice(max(0, moment - WINDOW), moment + WINDOW)
    to_sun = sun[window] - position
    to_moon = moon[window] - position
    sun_km = np.linalg.norm(to_sun, axis=1)
    moon_km = np.linalg.norm(to_moon, axis=1)

    sun_size = np.arcsin(SUN_RADIUS / sun_km)
    moon_size = np.arcsin(MOON_RADIUS / moon_km)
    gap = np.arccos(np.minimum(1, np.sum(to_sun * to_moon, axis=1) / (sun_km * moon_km)))
    height = np.degrees(np.arcsin(to_sun @ up / sun_km))
    return bool(np.any((gap <= moon_size - sun_size) & (height > SUNSET_ANGLE)))


# Find exactly where totality stops, between a distance that gets it and one that doesn't
def find_edge(center, sideways, inside, outside, sun, moon, moment):
    for _ in range(12):
        middle = (inside + outside) / 2
        if gets_totality(travel(center, sideways, middle), sun, moon, moment):
            inside = middle
        else:
            outside = middle
    return travel(center, sideways, inside)


# Find both edges of the path beside a point. Returns None if nowhere beside it gets totality
def find_edges(center, forward, sun, moon, moment):
    sideways = np.cross(center, forward)
    distances = range(-SEARCH_WIDTH, SEARCH_WIDTH + 1, SEARCH_STEP)
    total = [km for km in distances
             if gets_totality(travel(center, sideways, km), sun, moon, moment)]
    if not total:
        return None
    left = find_edge(center, sideways, total[-1], total[-1] + SEARCH_STEP, sun, moon, moment)
    right = find_edge(center, sideways, total[0], total[0] - SEARCH_STEP, sun, moon, moment)
    return left, right


# Get the direction from one point toward another
def direction_to(start, end):
    direction = end - start * (start @ end)
    return direction / np.linalg.norm(direction)


# Keep going past the end of the center line until totality stops, to draw the rounded tip
def find_tip(end, forward, sun, moon, moment):
    tip = []
    km = END_SPACING
    while True:
        center = travel(end, forward, km)
        edges = find_edges(center, direction_to(center, travel(end, forward, km + 1)), sun, moon, moment)
        if edges is None:
            return tip
        tip.append(edges)
        km += END_SPACING


# Keep the first and last points, and one about every POINT_SPACING km between them
def thin_out(arrows):
    kept = [0]
    for i in range(1, len(arrows)):
        if arrows[i] @ arrows[kept[-1]] < np.cos(POINT_SPACING / EARTH_RADIUS):
            kept.append(i)
    if kept[-1] != len(arrows) - 1:
        kept.append(len(arrows) - 1)
    return kept


# Work out the center line and edges for one eclipse
def build_path(eclipse_date, moments):
    sun, moon = fill_in_seconds(moments)
    hits, arrows = find_center_line(sun, moon)
    kept = thin_out(arrows)
    hits, arrows = hits[kept], arrows[kept]

    middle = []
    for i, center in enumerate(arrows):
        if i < len(arrows) - 1:
            forward = direction_to(center, arrows[i + 1])
        else:
            forward = -direction_to(center, arrows[i - 1])
        edges = find_edges(center, forward, sun, moon, hits[i])
        if edges:
            middle.append(edges)

    # The first tip is found going backward, so its order and its sides are the other way round
    first = find_tip(arrows[0], -direction_to(arrows[0], arrows[1]), sun, moon, hits[0])
    first = [(right, left) for left, right in reversed(first)]
    last = find_tip(arrows[-1], -direction_to(arrows[-1], arrows[-2]), sun, moon, hits[-1])

    edges = first + middle + last
    return {
        "eclipse_date": eclipse_date,
        "line": [to_place(arrow) for arrow in arrows],
        "limits": [[to_place(pair[side]) for pair in edges] for side in (0, 1)],
    }


def main():
    with open("site/data/sky.json") as file:
        sky = json.load(file)

    paths = []
    for eclipse in sky:
        path = build_path(eclipse["eclipse_date"], eclipse["moments"])
        paths.append(path)
        print(f"{path['eclipse_date']}: {len(path['line'])} points")

    with open("site/data/paths.json", "w") as file:
        json.dump(paths, file, separators=(",", ":"))


if __name__ == "__main__":
    main()
