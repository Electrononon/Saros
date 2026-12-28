// The globe: drawing it, and turning and zooming it.

const SKY_COLORS = ["#80609a", "#a8658f", "#d5728a", "#f39c79", "#ffd08a"];
const MIN_ZOOM = 0.7;
const MAX_ZOOM = 250;            // Without the streets, there's nothing more to see past here
const MAX_STREET_ZOOM = 9000;
const DETAIL_ZOOM = 4;    // Use the detailed coastlines from this zoom
const HEADER_HEIGHT = 60;
const STEADY_ZOOM = 5;
const LABEL_ZOOM = 1.6;   // City names appear from this zoom
const MAX_LABELS = 45;
const FONT = "'Schibsted Grotesk', system-ui, sans-serif";

// Pick a color for a chance of a clear sky: purple is cloudy, gold is clear
function skyColor(clearPct) {
    return SKY_COLORS[Math.min(4, Math.floor(clearPct / 20))];
}

// Write a chance as a whole number. Nothing is certain, so it never says 100%
function formatChance(clearPct) {
    return `${Math.min(99, Math.round(clearPct))}%`;
}

// True when the visitor has asked their device for less movement
function wantsLessMotion() {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

class Globe {
    // onPick is called with the place the visitor clicked, as {latitude, longitude, pin}
    constructor(canvas, world, onPick) {
        this.canvas = canvas;
        this.world = { simple: this.measure(world.simple), detailed: this.measure(world.detailed) };
        this.onPick = onPick;
        this.grid = d3.geoGraticule10();

        // Where the globe is on the screen, and which way it faces
        this.view = { x: 0, y: 0, radius: 300, zoom: 1, longitude: 24, latitude: 10 };
        this.path = null;
        this.spots = [];
        this.pins = [];
        this.selected = null;
        this.start = null;
        this.showShadow = true;
        this.hover = null;
        this.cities = [];

        // The street map, and the pop-up beside the selected town. The page sets both of these
        this.streets = null;
        this.placePopup = () => null;

        // The globe, and the flat map that lines up with the streets
        this.round = d3.geoOrthographic().clipAngle(90).precision(0.4);
        this.flat = d3.geoMercator().precision(0.4);
        this.projection = this.round;
        this.listen();
        this.changed = true;
        requestAnimationFrame(() => this.loop());
    }

    // Work out where each piece of land, lake or border is, so drawing can skip the ones out of view
    measure(map) {
        const types = { land: "Polygon", lakes: "Polygon", borders: "LineString" };
        const measured = {};
        for (const layer in types) {
            measured[layer] = map[layer].map(coordinates => {
                const points = layer === "borders" ? coordinates : coordinates[0];
                const center = d3.geoCentroid({ type: "MultiPoint", coordinates: points });
                const reach = Math.max(...points.map(point => d3.geoDistance(center, point)));
                return { type: types[layer], coordinates, center, reach };
            });
        }
        return measured;
    }

    // Collect the pieces of one layer that are in view
    inView(layer, width, height) {
        const { longitude, latitude, radius, zoom } = this.view;
        const map = zoom < DETAIL_ZOOM ? this.world.simple : this.world.detailed;
        const span = Math.asin(Math.min(1, Math.hypot(width, height) / (radius * zoom)));
        const pieces = map[layer].filter(piece =>
            d3.geoDistance(piece.center, [longitude, latitude]) < span + piece.reach);
        return { type: "GeometryCollection", geometries: pieces };
    }

    // Redraw whenever something has changed, or while the shadow is moving
    loop() {
        if (this.changed || (this.showShadow && !wantsLessMotion())) {
            this.changed = false;
            this.draw();
        }
        requestAnimationFrame(() => this.loop());
    }

    // Show a new eclipse
    setEclipse(path, spots) {
        this.path = path;
        this.spots = spots;
        this.band = this.makeBand(path.limits);
        this.shadowStart = performance.now();
        this.changed = true;
    }

    // Join the path's two edges into one shape
    makeBand(limits) {
        const ring = [...limits[0], ...limits[1].slice().reverse(), limits[0][0]];
        const band = { type: "Polygon", coordinates: [ring] };

        // If the points go round the wrong way, d3 fills everything except the path
        if (d3.geoArea(band) > 2 * Math.PI) {
            band.coordinates = [ring.reverse()];
        }
        return band;
    }

    // True when a place is on the side of the globe we can see
    isVisible(place) {
        const center = [this.view.longitude, this.view.latitude];
        return d3.geoDistance(center, [place.longitude, place.latitude]) < 1.55;
    }

    // Find where a place is on the screen
    toScreen(place) {
        return this.projection([place.longitude, place.latitude]);
    }

    // Smoothly move to a new view. If it's already moving, finish both moves together
    moveTo(target, milliseconds = 900) {
        const from = { ...this.view };
        const to = { ...(this.target || this.view), ...target };
        this.target = to;

        // Turn the short way round
        to.longitude = from.longitude + ((to.longitude - from.longitude) % 360 + 540) % 360 - 180;

        const move = this.move = {};
        if (milliseconds === 0 || wantsLessMotion()) {
            this.view = { ...to };
            this.target = null;
            this.changed = true;
            return;
        }

        const started = performance.now();
        const step = now => {
            if (this.move !== move) {
                return;
            }
            const t = Math.min(1, (now - started) / milliseconds);
            const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
            for (const key in to) {
                this.view[key] = from[key] + (to[key] - from[key]) * eased;
            }
            this.changed = true;
            if (t < 1) {
                requestAnimationFrame(step);
            } else {
                this.target = null;
            }
        };
        requestAnimationFrame(step);
    }

    // The view that shows all of these places
    viewOf(places) {
        const points = places.map(place => [place.longitude, place.latitude]);
        const center = d3.geoCentroid({ type: "MultiPoint", coordinates: points });
        const spread = Math.max(0.12, ...points.map(point => d3.geoDistance(center, point)));
        const zoom = Math.max(0.95, Math.min(6, 0.8 / Math.sin(Math.min(1.5, spread))));
        return { longitude: center[0], latitude: center[1], zoom };
    }

    zoomBy(amount, milliseconds = 300) {
        const current = (this.target || this.view).zoom;
        const highest = this.streets?.state === "ready" ? MAX_STREET_ZOOM : MAX_ZOOM;
        const zoom = Math.max(MIN_ZOOM, Math.min(highest, current * amount));
        this.moveTo({ zoom }, milliseconds);
    }

    // Zoom in or out while keeping the place under the cursor where it is
    zoomAt(point, amount) {
        const place = this.placeAt(point);
        this.zoomBy(amount, 0);

        // When zooming out to the whole globe, stay centered so it doesn't swing around
        if (!place || (amount < 1 && this.view.zoom < STEADY_ZOOM)) {
            return;
        }

        // Turn the globe until that place is back under the cursor. Each try gets closer
        const flat = this.projection === this.flat;
        for (let i = 0; i < 4; i++) {
            this.setProjection(flat, this.canvas.clientWidth, this.canvas.clientHeight);
            const now = this.placeAt(point);
            if (!now) {
                return;
            }
            const turn = (place[0] - now[0] + 540) % 360 - 180;
            this.view.longitude += turn;
            this.view.latitude = Math.max(-85, Math.min(85, this.view.latitude + place[1] - now[1]));
        }
    }

    // Find the longitude and latitude at a point on the screen, or null if it's off the globe
    placeAt(point) {
        const { x, y, radius, zoom } = this.view;
        if (Math.hypot(point[0] - x, point[1] - y) > radius * zoom * 0.9) {
            return null;
        }
        return this.projection.invert(point);
    }

    // Turn and zoom with the keyboard
    pressKey(event) {
        const step = 12 / this.view.zoom;
        const { longitude, latitude } = this.target || this.view;
        const moves = {
            ArrowLeft: { longitude: longitude - step },
            ArrowRight: { longitude: longitude + step },
            ArrowUp: { latitude: Math.min(85, latitude + step) },
            ArrowDown: { latitude: Math.max(-85, latitude - step) },
        };
        if (moves[event.key]) {
            event.preventDefault();
            this.moveTo(moves[event.key], 200);
        } else if (event.key === "+" || event.key === "=") {
            this.zoomBy(1.5);
        } else if (event.key === "-") {
            this.zoomBy(1 / 1.5);
        }
    }

    // Set up dragging, zooming and clicking
    listen() {
        const canvas = this.canvas;
        canvas.addEventListener("keydown", event => this.pressKey(event));
        const fingers = new Map();
        let moved = 0;
        let gap = 0;

        const position = event => {
            const box = canvas.getBoundingClientRect();
            return [event.clientX - box.left, event.clientY - box.top];
        };

        canvas.addEventListener("pointerdown", event => {
            if (fingers.size === 0) {
                moved = 0;
            }
            fingers.set(event.pointerId, position(event));
            gap = 0;
            this.move = null;
            this.target = null;
            canvas.setPointerCapture(event.pointerId);
        });

        canvas.addEventListener("pointermove", event => {
            const now = position(event);
            const before = fingers.get(event.pointerId);

            if (!before) {
                this.setHover(now);
                return;
            }
            fingers.set(event.pointerId, now);

            // Two fingers: zoom by how much further apart they are
            if (fingers.size === 2) {
                const [a, b] = [...fingers.values()];
                const newGap = Math.hypot(a[0] - b[0], a[1] - b[1]);
                if (gap > 0) {
                    this.zoomAt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], newGap / gap);
                }
                gap = newGap;
                moved = 99;
                return;
            }

            // One finger or the mouse: turn the globe
            const dx = now[0] - before[0];
            const dy = now[1] - before[1];
            moved += Math.abs(dx) + Math.abs(dy);
            const degrees = 57.3 / (this.view.radius * this.view.zoom);
            this.view.longitude -= dx * degrees / Math.max(0.35, Math.cos(this.view.latitude / 57.3));
            this.view.latitude = Math.max(-85, Math.min(85, this.view.latitude + dy * degrees));
            this.changed = true;
        });

        canvas.addEventListener("pointerup", event => {
            fingers.delete(event.pointerId);
            gap = 0;
            if (moved < 5) {
                this.click(position(event));
            }
        });
        canvas.addEventListener("pointercancel", event => fingers.delete(event.pointerId));

        canvas.addEventListener("wheel", event => this.scroll(event), { passive: false });
    }

    // Zoom with the scroll wheel. The page also calls this for boxes that sit on top of the map
    scroll(event) {
        event.preventDefault();
        const box = this.canvas.getBoundingClientRect();
        this.zoomAt([event.clientX - box.left, event.clientY - box.top], Math.exp(-event.deltaY * 0.0016));
    }

    // Find the closest thing to a point on the screen, within a few pixels
    closestTo(point, things, reach) {
        let best = null;
        let bestGap = reach;
        for (const thing of things) {
            if (!this.isVisible(thing)) {
                continue;
            }
            const [x, y] = this.toScreen(thing);
            const gap = Math.hypot(x - point[0], y - point[1]);
            if (gap < bestGap) {
                best = thing;
                bestGap = gap;
            }
        }
        return best;
    }

    // Label the pin or weather spot under the mouse
    setHover(point) {
        if (this.showShadow) {
            return;
        }
        const hover = this.closestTo(point, this.pins, 18) || this.closestTo(point, this.spots, 10);
        this.canvas.style.cursor = hover ? "pointer" : "grab";
        if (hover !== this.hover) {
            this.hover = hover;
            this.changed = true;
        }
    }

    click(point) {
        if (this.showShadow) {
            return;
        }
        const pin = this.closestTo(point, this.pins, 20);
        const place = this.projection.invert(point);
        const { x, y, radius, zoom } = this.view;
        if (pin) {
            this.onPick({ pin });
        } else if (place && Math.hypot(point[0] - x, point[1] - y) < radius * zoom) {
            this.onPick({ longitude: place[0], latitude: place[1] });
        }
    }

    draw() {
        const canvas = this.canvas;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        const sharpness = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(width * sharpness) || canvas.height !== Math.round(height * sharpness)) {
            canvas.width = Math.round(width * sharpness);
            canvas.height = Math.round(height * sharpness);
        }

        const ctx = canvas.getContext("2d");
        ctx.setTransform(sharpness, 0, 0, sharpness, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const streetsShowing = this.streets?.follow(this.view, width, height);
        this.setProjection(streetsShowing, width, height);
        const shape = d3.geoPath(this.projection, ctx);
        if (!streetsShowing) {
            this.drawWorld(ctx, shape, width, height);
        }
        if (!this.path) {
            return;
        }

        // The eclipse's path
        ctx.beginPath();
        shape(this.band);
        ctx.fillStyle = `rgba(255, 157, 122, ${this.pathOpacity(streetsShowing)})`;
        ctx.fill();
        this.outlineOf(ctx, shape, { type: "LineString", coordinates: this.path.line }, "#ffc4ab", 1.6);

        if (this.showShadow) {
            this.drawShadow(ctx, shape);
        } else {
            this.drawPlaces(ctx, width, height, streetsShowing);
        }
    }

    // Fade the path little by little over the streets, so the roads under it are easy to see
    pathOpacity(streetsShowing) {
        if (!streetsShowing) {
            return 0.3;
        }
        const timesBigger = this.view.radius * this.view.zoom / STREETS_SHOW;
        return Math.max(0.12, 0.3 - 0.06 * Math.log2(timesBigger));
    }

    // Set how places on Earth become points on the screen
    setProjection(streetsShowing, width, height) {
        const { x, y, longitude, latitude } = this.view;
        const radius = this.view.radius * this.view.zoom;
        if (streetsShowing) {
            this.projection = this.flat
                .rotate([-longitude, 0])
                .center([0, latitude])
                .scale(radius * Math.cos(latitude * Math.PI / 180));
        } else {
            this.projection = this.round.rotate([-longitude, -latitude]).scale(radius);
        }
        this.projection.translate([x, y]).clipExtent([[-20, -20], [width + 20, height + 20]]);
    }

    // The glow, sea, land and borders
    drawWorld(ctx, shape, width, height) {
        const { x, y } = this.view;
        const radius = this.view.radius * this.view.zoom;

        // The glow around the edge, like the Sun's corona
        if (radius < 2000) {
            const glow = ctx.createRadialGradient(x, y, radius * 0.985, x, y, radius * 1.38);
            glow.addColorStop(0, "rgba(255, 226, 196, 0.85)");
            glow.addColorStop(0.035, "rgba(255, 176, 138, 0.42)");
            glow.addColorStop(0.2, "rgba(196, 110, 150, 0.16)");
            glow.addColorStop(0.55, "rgba(110, 70, 150, 0.06)");
            glow.addColorStop(1, "rgba(60, 30, 90, 0)");
            this.circle(ctx, x, y, radius * 1.38, glow);
        }

        // The sea, land and borders
        this.circle(ctx, x, y, radius, "#09060d");
        ctx.beginPath();
        shape(this.inView("land", width, height));
        ctx.fillStyle = "#150f1c";
        ctx.fill();
        this.outline(ctx, "#413252", 0.8);
        ctx.beginPath();
        shape(this.inView("lakes", width, height));
        ctx.fillStyle = "#09060d";
        ctx.fill();
        this.outline(ctx, "#413252", 0.6);
        this.outlineOf(ctx, shape, this.grid, "rgba(214, 198, 226, 0.06)", 1);
        this.outlineOf(ctx, shape, this.inView("borders", width, height), "#342843", 0.9);
    }

    circle(ctx, x, y, radius, color) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, 2 * Math.PI);
        ctx.fillStyle = color;
        ctx.fill();
    }

    outline(ctx, color, width) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = "round";
        ctx.stroke();
    }

    outlineOf(ctx, shape, thing, color, width) {
        ctx.beginPath();
        shape(thing);
        this.outline(ctx, color, width);
    }

    // The Moon's shadow, moving along the path on the opening screen
    drawShadow(ctx, shape) {
        const line = this.path.line;
        const progress = wantsLessMotion() ? 0.45 : (performance.now() - this.shadowStart) / 9000 % 1.15;
        if (progress >= 1) {
            return;
        }

        const position = progress * (line.length - 1);
        const i = Math.floor(position);
        const center = d3.geoInterpolate(line[i], line[Math.min(line.length - 1, i + 1)])(position - i);

        for (const [size, darkness] of [[6, 0.2], [4.2, 0.28], [2.7, 0.4]]) {
            ctx.beginPath();
            shape(d3.geoCircle().center(center).radius(size)());
            ctx.fillStyle = `rgba(4, 2, 8, ${darkness})`;
            ctx.fill();
        }
        ctx.beginPath();
        shape(d3.geoCircle().center(center).radius(1.35)());
        ctx.fillStyle = "#050308";
        ctx.fill();
        this.outline(ctx, "#fff1dc", 1.6);
    }

    // City names. Bigger cities come first, and more appear as you zoom in
    drawCities(ctx, width, height, taken) {
        const { zoom } = this.view;
        if (zoom < LABEL_ZOOM) {
            return;
        }

        // Only consider the biggest cities when zoomed out
        const count = Math.min(this.cities.length, Math.round(45 * zoom ** 2));
        let drawn = 0;
        ctx.font = `500 12.5px ${FONT}`;

        for (let i = 0; i < count && drawn < MAX_LABELS; i++) {
            const city = this.cities[i];
            if (Math.abs(city.latitude - this.view.latitude) > 80 / zoom || !this.isVisible(city)) {
                continue;
            }
            const [x, y] = this.toScreen(city);
            if (x < 0 || y < HEADER_HEIGHT || x > width || y > height) {
                continue;
            }

            // Skip a name that would cover another one
            const box = { left: x - 4, right: x + 12 + ctx.measureText(city.name).width, top: y - 9, bottom: y + 9 };
            const covers = taken.some(other => box.left < other.right && box.right > other.left
                && box.top < other.bottom && box.bottom > other.top);
            if (covers) {
                continue;
            }
            taken.push(box);
            drawn += 1;

            this.circle(ctx, x, y, 2, "#d6c6e2");
            ctx.lineWidth = 3;
            ctx.strokeStyle = "rgba(11, 7, 17, 0.85)";
            ctx.strokeText(city.name, x + 7, y + 4);
            ctx.fillStyle = "#d6c6e2";
            ctx.fillText(city.name, x + 7, y + 4);
        }
    }

    // The space around a pin or label, so city names stay out of it
    spaceAround(ctx, place, size, name) {
        const [x, y] = this.toScreen(place);
        ctx.font = `600 14px ${FONT}`;
        const right = name ? size + 16 + ctx.measureText(name).width : size;
        return { left: x - size, right: x + right, top: y - size, bottom: y + size };
    }

    // Find where to write the starting city's name, so the pins and the pop-up cover as little of it as possible
    placeStartName(ctx, x, y, popup) {
        const busy = this.pins.filter(pin => this.isVisible(pin)).map(pin => this.spaceAround(ctx, pin, 15));
        if (popup) {
            busy.push(popup);
        } else if (this.selected && this.isVisible(this.selected)) {
            busy.push(this.spaceAround(ctx, this.selected, 18, this.selected.name));
        }

        // Try the right, left, below, above, and the corners. The first one wins a tie
        ctx.font = `600 14px ${FONT}`;
        const length = ctx.measureText(this.start.name).width;
        const choices = [
            [x + 18, y + 5], [x - 18 - length, y + 5],
            [x - length / 2, y + 30], [x - length / 2, y - 20],
            [x - length, y + 30], [x, y + 30],
            [x - length, y - 20], [x, y - 20],
        ];
        let best = choices[0];
        let leastCovered = Infinity;
        for (const [left, bottom] of choices) {
            let covered = 0;
            for (const box of busy) {
                const across = Math.min(left + length + 6, box.right) - Math.max(left - 6, box.left);
                const down = Math.min(bottom + 7, box.bottom) - Math.max(bottom - 15, box.top);
                covered += Math.max(0, across) * Math.max(0, down);
            }
            if (covered < leastCovered) {
                best = [left, bottom];
                leastCovered = covered;
            }
        }
        return best;
    }

    // The weather spots as small dots, and the suggested towns as numbered pins
    drawPlaces(ctx, width, height, streetsShowing) {
        const popup = this.placePopup();
        const taken = this.pins.filter(pin => this.isVisible(pin)).map(pin => this.spaceAround(ctx, pin, 15));
        if (popup) {
            taken.push(popup);
        }
        if (this.selected && !popup && this.isVisible(this.selected)) {
            taken.push(this.spaceAround(ctx, this.selected, 18, this.selected.name));
        }
        let startName = null;
        if (this.start && this.isVisible(this.start)) {
            const [x, y] = this.toScreen(this.start);
            startName = this.placeStartName(ctx, x, y, popup);
            const [left, bottom] = startName;
            const length = ctx.measureText(this.start.name).width;
            taken.push(this.spaceAround(ctx, this.start, 10));
            taken.push({ left: left - 6, right: left + length + 6, top: bottom - 15, bottom: bottom + 7 });
        }
        for (const spot of this.spots) {
            if (this.isVisible(spot)) {
                taken.push(this.spaceAround(ctx, spot, 6));
            }
        }
        if (!streetsShowing) {
            this.drawCities(ctx, width, height, taken);
        }

        for (const spot of this.spots) {
            if (this.isVisible(spot)) {
                const [x, y] = this.toScreen(spot);
                this.circle(ctx, x, y, 5, "#07050a");
                this.circle(ctx, x, y, 3.5, skyColor(spot.clear_pct));
            }
        }

        if (startName) {
            const [x, y] = this.toScreen(this.start);
            ctx.beginPath();
            ctx.moveTo(x, y - 8);
            ctx.lineTo(x + 8, y);
            ctx.lineTo(x, y + 8);
            ctx.lineTo(x - 8, y);
            ctx.closePath();
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            this.label(ctx, this.start.name, startName[0], startName[1], width);
        }

        // Draw the first pins last, so they stay on top
        for (const pin of [...this.pins].reverse()) {
            if (this.isVisible(pin) && pin !== this.selected) {
                this.drawPin(ctx, pin);
            }
        }
        if (this.selected && this.isVisible(this.selected)) {
            this.drawPin(ctx, this.selected);
            if (!popup) {
                const [x, y] = this.toScreen(this.selected);
                this.label(ctx, this.selected.name, x + 24, y + 5, width);
            }
        }

        if (this.hover && this.hover !== this.selected && this.isVisible(this.hover)) {
            const [x, y] = this.toScreen(this.hover);
            const text = this.hover.name || `Weather spot: ${formatChance(this.hover.clear_pct)} clear`;
            this.label(ctx, text, x + 18, y - 12, width);
        }
    }

    drawPin(ctx, pin) {
        const [x, y] = this.toScreen(pin);
        const selected = pin === this.selected;
        this.circle(ctx, x, y, selected ? 17 : 13, selected ? "#ffffff" : "#07050a");
        if (selected) {
            this.circle(ctx, x, y, 14.5, "#07050a");
        }
        this.circle(ctx, x, y, selected ? 12.5 : 11, skyColor(pin.clear_pct));
        if (pin.number) {
            ctx.fillStyle = "#1c1026";
            ctx.font = `700 14px ${FONT}`;
            ctx.textAlign = "center";
            ctx.fillText(pin.number, x, y + 5);
            ctx.textAlign = "left";
        }
    }

    // Write a label, moving it to the left if it would run off the screen
    label(ctx, text, x, y, width) {
        ctx.font = `600 14px ${FONT}`;
        const length = ctx.measureText(text).width;
        if (x + length + 10 > width) {
            x -= length + 50;
        }
        ctx.beginPath();
        ctx.roundRect(x - 6, y - 15, length + 12, 22, 5);
        ctx.fillStyle = "rgba(11, 7, 17, 0.86)";
        ctx.fill();
        ctx.fillStyle = "#fbf4f8";
        ctx.fillText(text, x, y);
    }
}
