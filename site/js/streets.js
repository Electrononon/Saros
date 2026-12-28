// The street map, shown under the eclipse path once the visitor zooms in close.
// The streets come from OpenStreetMap, through OpenFreeMap, and are drawn by MapLibre.

const TILES = "https://tiles.openfreemap.org/planet";
const LETTERS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const STREETS_SHOW = 12000;   // Show the streets once the globe's radius is this many pixels. Lower is earlier
const STREETS_LOAD = STREETS_SHOW / 2;  // Start loading them a little before that
const STREETS_WAIT = 12000;   // Give up if nothing has arrived after this many milliseconds

const ROAD_COLOR = "#5b4672";
const BIG_ROAD_COLOR = "#8a6f9f";
const NAME = ["coalesce", ["get", "name_en"], ["get", "name:latin"], ["get", "name"]];

// Make a width or text size that grows from one zoom level to another
function growing(fromZoom, fromSize, toZoom, toSize) {
    return ["interpolate", ["exponential", 1.5], ["zoom"], fromZoom, fromSize, toZoom, toSize];
}

function roads(id, classes, color, width, minzoom) {
    return {
        id,
        type: "line",
        source: "streets",
        "source-layer": "transportation",
        minzoom,
        filter: ["match", ["get", "class"], classes, true, false],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": color, "line-width": width },
    };
}

function placeNames(id, classes, size, color, minzoom) {
    return {
        id,
        type: "symbol",
        source: "streets",
        "source-layer": "place",
        minzoom,
        filter: ["match", ["get", "class"], classes, true, false],
        layout: { "text-field": NAME, "text-font": ["Noto Sans Regular"], "text-size": size, "text-max-width": 8 },
        paint: { "text-color": color, "text-halo-color": "#0b0711", "text-halo-width": 1.4 },
    };
}

// What to draw, from the bottom up, in the site's own colors
function streetStyle() {
    const area = (id, layer, color, filter) => ({
        id, type: "fill", source: "streets", "source-layer": layer, paint: { "fill-color": color }, ...(filter && { filter }),
    });

    return {
        version: 8,
        glyphs: LETTERS,
        sources: { streets: { type: "vector", url: TILES } },
        layers: [
            { id: "land", type: "background", paint: { "background-color": "#21172e" } },
            area("woods", "landcover", "#251c33", ["==", ["get", "class"], "wood"]),
            area("parks", "park", "#281e37"),
            area("water", "water", "#0e0916"),
            {
                id: "rivers", type: "line", source: "streets", "source-layer": "waterway",
                paint: { "line-color": "#0e0916", "line-width": growing(8, 0.8, 16, 5) },
            },
            { ...area("buildings", "building", "#2f2240"), minzoom: 13 },
            roads("small-roads", ["minor", "service", "track"], "#46355a", growing(12, 0.5, 18, 12), 12),
            roads("roads", ["primary", "secondary", "tertiary"], ROAD_COLOR, growing(8, 0.6, 18, 18), 8),
            roads("big-roads", ["motorway", "trunk"], BIG_ROAD_COLOR, growing(6, 0.8, 18, 22), 5),
            roads("railways", ["rail"], "#3f3052", 1, 11),
            {
                id: "borders", type: "line", source: "streets", "source-layer": "boundary",
                filter: ["all", ["<=", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
                paint: { "line-color": "#7a6390", "line-width": 1, "line-dasharray": [3, 2] },
            },
            {
                id: "road-names", type: "symbol", source: "streets", "source-layer": "transportation_name", minzoom: 13,
                layout: { "symbol-placement": "line", "text-field": NAME, "text-font": ["Noto Sans Regular"], "text-size": 12 },
                paint: { "text-color": "#cdbbdc", "text-halo-color": "#21172e", "text-halo-width": 1.4 },
            },
            placeNames("village-names", ["village", "suburb"], 12, "#c4b2d4", 11),
            placeNames("town-names", ["town"], 13, "#d6c6e2", 8),
            placeNames("city-names", ["city"], 15, "#fbf4f8", 4),
        ],
    };
}

class Streets {
    // onReady is called once the streets can be shown, and onFail if they can't be reached
    constructor(box, onReady, onFail) {
        this.box = box;
        this.onReady = onReady;
        this.onFail = onFail;
        this.state = "waiting";  // Then loading, and finally ready or failed
    }

    // Load the map code and the first streets. This only happens once, when they're first needed
    async load() {
        this.state = "loading";
        const timer = setTimeout(() => this.finish("failed"), STREETS_WAIT);
        try {
            const { Map } = await import("../vendor/maplibre-gl.mjs");
            this.map = new Map({
                container: this.box, style: streetStyle(), interactive: false, attributionControl: false, ...this.camera,
            });
            this.map.on("error", () => {
                if (!this.map.getSource("streets")?.vectorLayerIds) {
                    this.finish("failed");
                }
            });
            this.map.once("idle", () => {
                clearTimeout(timer);
                this.finish("ready");
            });
        } catch {
            this.finish("failed");
        }
    }

    finish(result) {
        if (this.state !== "loading") {
            return;
        }
        this.state = result;
        if (result === "ready") {
            this.onReady();
        } else {
            this.onFail();
        }
    }

    // Keep the street map lined up with the globe. Returns true if the streets are showing
    follow(view, width, height) {
        const radius = view.radius * view.zoom;
        if (radius < STREETS_LOAD) {
            this.box.classList.remove("showing");
            return false;
        }

        // MapLibre's world is 512 pixels wide at zoom 0, and doubles with each zoom level
        const worldWidth = 2 * Math.PI * radius * Math.cos(view.latitude * Math.PI / 180);
        this.camera = {
            center: [view.longitude, view.latitude],
            zoom: Math.log2(worldWidth / 512),
            padding: {
                left: Math.max(0, 2 * view.x - width),
                right: Math.max(0, width - 2 * view.x),
                top: Math.max(0, 2 * view.y - height),
                bottom: Math.max(0, height - 2 * view.y),
            },
        };
        if (this.state === "waiting") {
            this.load();
        } else if (this.map) {
            this.map.jumpTo(this.camera);
        }

        const showing = this.state === "ready" && radius >= STREETS_SHOW;
        this.box.classList.toggle("showing", showing);
        return showing;
    }
}
