// How much of the Sun the Moon covers, as seen from any place on Earth.

const SUN_RADIUS = 696000;    // In kilometers, like every distance here
const MOON_RADIUS = 1736.8;
const EARTH_RADIUS = 6378.137;
const EARTH_FLATTENING = 0.00669438;  // The Earth is slightly wider at the equator
const SUNSET_ANGLE = -0.83;   // The Sun's top edge disappears when its middle is this many degrees below the horizon
const SMALL_STEP = 1 / 30;    // Two seconds, as part of a minute
const RADIANS = Math.PI / 180;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Find where a place is, measured from the middle of the Earth, and which way is straight up there
function placeInSpace(place) {
    const latitude = place.latitude * RADIANS;
    const longitude = place.longitude * RADIANS;
    const up = [
        Math.cos(latitude) * Math.cos(longitude),
        Math.cos(latitude) * Math.sin(longitude),
        Math.sin(latitude),
    ];
    const size = EARTH_RADIUS / Math.sqrt(1 - EARTH_FLATTENING * up[2] ** 2);
    const position = [size * up[0], size * up[1], size * (1 - EARTH_FLATTENING) * up[2]];
    return { position, up };
}

// Work out how much of the Sun's area the Moon covers, from 0 to 1.
// Sun and moon are how big they look (the radius), and gap is how far apart their middles look
function coveredShare(sun, moon, gap) {
    if (gap >= sun + moon) {
        return 0;
    }
    if (gap <= Math.abs(sun - moon)) {
        return Math.min(1, (moon / sun) ** 2);
    }

    // The overlap of two circles is made of two slices, one from each circle
    const sunAngle = Math.acos((gap ** 2 + sun ** 2 - moon ** 2) / (2 * gap * sun));
    const moonAngle = Math.acos((gap ** 2 + moon ** 2 - sun ** 2) / (2 * gap * moon));
    const sunSlice = sun ** 2 * (sunAngle - Math.sin(2 * sunAngle) / 2);
    const moonSlice = moon ** 2 * (moonAngle - Math.sin(2 * moonAngle) / 2);
    return (sunSlice + moonSlice) / (Math.PI * sun ** 2);
}

// Find which side of the Sun the Moon is on, for someone facing the Sun.
// Returns how far right and how far above it is, as parts of a step that is 1 long
function moonSide(toSun, toMoon, up) {
    const right = cross(toSun, up);
    const above = cross(right, toSun);
    const x = dot(toMoon, right) / Math.hypot(...right);
    const y = dot(toMoon, above) / Math.hypot(...above);
    const length = Math.hypot(x, y);
    return { right: x / length, above: y / length };
}

// Work out what a place sees at one moment. Returns null if the Sun is down.
// A moment is six numbers: the Sun's position, then the Moon's
function viewAt(moment, { position, up }) {
    const toSun = subtract(moment.slice(0, 3), position);
    const toMoon = subtract(moment.slice(3, 6), position);
    const sunKm = Math.hypot(...toSun);
    const moonKm = Math.hypot(...toMoon);

    const height = Math.asin(dot(toSun, up) / sunKm) / RADIANS;
    if (height < SUNSET_ANGLE) {
        return null;
    }

    const sun = Math.asin(SUN_RADIUS / sunKm);
    const moon = Math.asin(MOON_RADIUS / moonKm);
    const gap = Math.acos(Math.min(1, dot(toSun, toMoon) / (sunKm * moonKm)));

    // The Moon's size, distance and side are compared to the Sun, for the drawing
    return { share: coveredShare(sun, moon, gap), moonSize: moon / sun, gap: gap / sun, side: moonSide(toSun, toMoon, up) };
}

// Find the moment when the most of the Sun is covered.
// Returns null if the eclipse can't be seen, because it misses the place or the Sun is down
function bestView(place, moments) {
    const spot = placeInSpace(place);
    let best = null;
    let bestMinute = 0;

    for (let i = 0; i < moments.length; i++) {
        const view = viewAt(moments[i], spot);
        if (view && view.share > (best ? best.share : 0)) {
            best = view;
            bestMinute = i;
        }
    }
    if (!best) {
        return null;
    }

    // Look again every few seconds around that minute, because totality can be very short
    const last = moments.length - 1;
    for (let time = bestMinute - 1; time <= bestMinute + 1; time += SMALL_STEP) {
        const i = Math.floor(time);
        if (i >= 0 && i < last) {
            const between = moments[i].map((value, k) => value + (moments[i + 1][k] - value) * (time - i));
            const view = viewAt(between, spot);
            if (view && view.share > best.share) {
                best = view;
            }
        }
    }
    return best;
}

// Write how much is covered. Only totality is 100%, so anything close to it says "over 99%"
function formatCovered(share) {
    const percent = share * 100;
    if (percent > 99) {
        return "over 99%";
    }
    return percent < 1 ? "less than 1%" : `${Math.round(percent)}%`;
}

// Draw the Sun with the Moon in front of it, to scale and on the correct side.
// The top of the picture points straight up in the sky, and y gets bigger going down
function drawPartial(view) {
    const x = 22 + view.side.right * view.gap * 20;
    const y = 22 - view.side.above * view.gap * 20;
    return drawing(`
        <clipPath id="sun-shape"><circle cx="22" cy="22" r="20"/></clipPath>
        <circle cx="22" cy="22" r="20" fill="#ffd08a"/>
        <circle cx="${x}" cy="${y}" r="${view.moonSize * 20}" fill="#3a2952" clip-path="url(#sun-shape)"/>`);
}

// Draw totality: a black Moon with the Sun's corona glowing around it
function drawTotality() {
    return drawing(`
        <radialGradient id="corona">
            <stop offset="0.6" stop-color="#fff6ea"/>
            <stop offset="0.7" stop-color="#ffd9b0" stop-opacity="0.55"/>
            <stop offset="1" stop-color="#ffb890" stop-opacity="0"/>
        </radialGradient>
        <circle cx="22" cy="22" r="22" fill="url(#corona)"/>
        <circle cx="22" cy="22" r="13.4" fill="#0b0711"/>`);
}

// Put shapes into a small picture. The text beside it says the same thing, so screen readers skip it
function drawing(shapes) {
    const picture = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    picture.setAttribute("viewBox", "0 0 44 44");
    picture.setAttribute("aria-hidden", "true");
    picture.innerHTML = shapes;
    return picture;
}
