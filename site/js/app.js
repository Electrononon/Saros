// The page: loads the data, and keeps the panels and the globe in step.

const NEXT_ECLIPSE = "2027-08-02";
const FIRST_YEAR = 1995;
const BIG_CITY = 100000;
const NEAR_CITY_KM = 150;
const STREET_SIZE = 900000;  // How big the globe gets when showing a town's streets
const WIDE_SCREEN = "(min-width: 1001px)";
const SAME_PLACE_KM = 1;
const NEARLY_TOTAL = 90;  // From this % covered, say plainly that it still misses totality
const ROUGH_KM = 150;  // Further than this from a weather spot, a town's estimate is rough

const $ = id => document.getElementById(id);

// What the visitor has chosen
const state = { eclipse: NEXT_ECLIPSE, start: null, anyDistance: false, town: null, year: 2017, miles: false, popupClosed: false };

const data = {};
let globe;

async function loadJson(name) {
    const response = await fetch(`data/${name}.json`);
    if (!response.ok) {
        throw new Error(`Could not load ${name}.json`);
    }
    return response.json();
}

// Make an element with some text and attributes. Text is never treated as HTML
function make(tag, text = "", attributes = {}) {
    const element = document.createElement(tag);
    element.textContent = text;
    for (const [name, value] of Object.entries(attributes)) {
        element.setAttribute(name, value);
    }
    return element;
}

function formatDate(date) {
    return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
        year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
    });
}

function formatTotality(seconds) {
    const whole = Math.floor(seconds);
    return whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)} min ${whole % 60} s`;
}

function formatDistance(km) {
    const distance = state.miles ? km * 0.621371 : km;
    return `${Math.round(distance).toLocaleString("en-US")} ${state.miles ? "miles" : "km"}`;
}

const forEclipse = list => list.filter(row => row.eclipse_date === state.eclipse);

// Search again, and update the list, the pins and the details
function updateResults(moveGlobe = true) {
    const towns = forEclipse(data.places);
    const groups = findTowns(towns, forEclipse(data.spots), state.start, state.anyDistance);

    const suggested = groups.flatMap(group => group.towns);
    suggested.forEach((town, i) => town.number = i + 1);
    globe.pins = suggested;
    globe.start = state.start;

    showGroups(groups);
    pickTown(suggested[0], false);

    if (moveGlobe) {
        const focus = groups[0].towns.length > 0 ? groups[0].towns : suggested;
        const places = state.start && !state.anyDistance ? [...focus, state.start] : forEclipse(data.spots);
        globe.moveTo(globe.viewOf(places), 1100);
    }
}

// Write the list of suggested towns
function showGroups(groups) {
    const results = $("results");
    results.replaceChildren();
    if (state.start) {
        results.append(makeStartView());
    }

    for (const group of groups) {
        const countries = new Set(group.towns.map(town => town.country));
        const onlyCountry = countries.size === 1 ? group.towns[0].country : null;

        if (group.kind === "local") {
            results.append(make("h2", `Best in ${withThe(state.start.country)}`));
        } else if (group.kind === "missed") {
            const { name, country, km } = group.closest;
            if (countryGetsTotality(state.start.country)) {
                results.append(make("h2", `No towns to suggest in ${withThe(state.start.country)}`));
                results.append(make("p", "Part of it is in the path, but there's no cloud data for that part."));
            } else {
                results.append(make("h2", `Totality misses ${withThe(state.start.country)}`));
                results.append(make("p", `The nearest town that gets it is ${name}, ${country}, ${formatDistance(km)} away.`));
            }
        } else if (group.kind === "abroad") {
            results.append(make("h2", onlyCountry ? `Best in ${withThe(onlyCountry)}` : "Best in other countries"));
            results.append(make("p", "Check travel advice before you go."));
        } else {
            results.append(make("h2", "Best on the whole path"));
            results.append(make("p", onlyCountry ? `They're all in ${withThe(onlyCountry)}.` : "More towns from the countries that get more of the path."));
        }

        // The column names only need to appear once
        if (group.towns.length > 0 && !results.querySelector(".columns")) {
            const columns = make("div", "", { class: "columns" });
            columns.append(make("span", "Town"), make("span", "Chance of a clear sky"));
            results.append(columns);
        }

        for (const town of group.towns) {
            results.append(makeTownButton(town, !onlyCountry));
        }
    }
}

// Find what the chosen eclipse looks like from a place
function viewFrom(place) {
    const { moments } = data.sky.find(sky => sky.eclipse_date === state.eclipse);
    return bestView(place, moments);
}

// Check if any city in a country gets totality, even where there's no cloud data
function countryGetsTotality(country) {
    return data.cities.some(city => city.country === country && viewFrom(city)?.share === 1);
}

// Say what the eclipse looks like from the starting city, with a picture
function makeStartView() {
    const view = viewFrom(state.start);

    // A city in the path is also in the list of towns, which has how long totality lasts there
    const town = forEclipse(data.places).find(place => distanceKm(place, state.start) < SAME_PLACE_KM);

    const box = make("div", "", { class: "start-view" });
    const words = make("div");
    words.append(make("strong", `From ${state.start.name}`));

    if (town) {
        box.append(drawTotality());
        words.append(make("p", `In the path. Totality lasts ${formatTotality(town.totality_seconds)}.`));
    } else if (!view) {
        words.append(make("p", "This eclipse can't be seen from here."));
    } else if (view.share === 1) {
        box.append(drawTotality());
        words.append(make("p", "In the path of totality."));
    } else {
        box.append(drawPartial(view));
        words.append(make("p", `The Moon covers ${formatCovered(view.share)} of the Sun.`));
        if (Math.round(view.share * 100) >= NEARLY_TOTAL) {
            words.append(make("p", "This misses totality. You won't see the corona, and the sky won't go fully dark.", { class: "warning" }));
        }
    }
    box.append(words);
    return box;
}

// Find the closest big city to a town, to show roughly where it is
function bigCityNear(town) {
    const bigCities = data.cities.filter(city => city.population >= BIG_CITY);
    const city = closestIn(bigCities, town);
    const km = distanceKm(city, town);

    // Closer than this, it's probably the same place
    return km > 5 && km < NEAR_CITY_KM ? city.name : null;
}

// "United States" needs a "the" in front of it, but "Canada" doesn't
function withThe(country) {
    return /^(United|Netherlands|Philippines|Bahamas|Maldives|Czech Republic)/.test(country) ? `the ${country}` : country;
}

function makeTownButton(town, showCountry) {
    const button = make("button", "", { type: "button", class: "place", "aria-pressed": "false" });

    const pin = make("span", town.number, { class: "pin" });
    pin.style.background = skyColor(town.clear_pct);

    const words = make("span");
    const facts = [formatTotality(town.totality_seconds)];
    if (town.km !== null) {
        facts.unshift(formatDistance(town.km));
    }
    const name = make("strong", showCountry ? `${town.name}, ${town.country}` : town.name);
    const bigCity = bigCityNear(town);
    if (bigCity) {
        name.append(make("em", `, near ${bigCity}`));
    }
    words.append(name, make("small", facts.join(", ")));

    button.append(pin, words, make("b", formatChance(town.clear_pct)));
    button.town = town;
    button.addEventListener("click", () => pickTown(town, true));
    return button;
}

// Select a town, and show its details
function pickTown(town, moveGlobe) {
    if (!town) {
        return;
    }
    state.town = town;
    state.popupClosed = false;
    globe.selected = town;
    globe.changed = true;

    for (const button of document.querySelectorAll(".place")) {
        button.setAttribute("aria-pressed", button.town === town);
    }
    showDetails();
    showPathChart();

    if (moveGlobe) {
        globe.moveTo({ longitude: town.longitude, latitude: town.latitude }, 700);
    }
}

// Fill in the pop-up beside the selected town
function showDetails() {
    const town = state.town;
    const chance = make("p", "", { class: "chance" });
    chance.append(make("strong", formatChance(town.clear_pct)), "chance of a clear sky");

    let facts = `${formatTotality(town.totality_seconds)} of totality`;
    if (state.start) {
        facts += `, ${formatDistance(distanceKm(state.start, town))} away`;
    }

    const parts = [make("h2", `${town.name}, ${town.country}`), chance, make("p", facts)];
    if (town.nearest_km > ROUGH_KM) {
        parts.push(make("p", `Rough estimate: the nearest weather spot is ${formatDistance(town.nearest_km)} away.`));
    }
    parts.push(makeStreetLink(town));

    const close = make("button", "×", { type: "button", class: "close", "aria-label": "Close" });
    close.addEventListener("click", () => {
        state.popupClosed = true;
        globe.changed = true;
    });
    $("details").replaceChildren(...parts, close);
}

// Zoom in to the town's streets, or link to them if the street map can't load
function makeStreetLink(town) {
    const { latitude, longitude } = town;
    if (globe.streets.state === "failed") {
        return make("a", "See the streets on OpenStreetMap", {
            href: `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=12/${latitude}/${longitude}`,
            target: "_blank",
            rel: "noopener",
        });
    }
    const button = make("button", "See the streets", { type: "button", class: "link" });
    button.addEventListener("click", () => {
        globe.moveTo({ latitude, longitude, zoom: STREET_SIZE / globe.view.radius }, 1800);
    });
    return button;
}

// Put the pop-up on the side of the pin where it covers the fewest other pins.
// Returns the space it takes up, or null if it isn't showing
function placePopup() {
    const popup = $("details");
    const onPhone = !matchMedia(WIDE_SCREEN).matches;
    const showing = !onPhone && !state.popupClosed && globe.isVisible(state.town);
    popup.classList.toggle("away", !onPhone && !showing);
    if (!showing) {
        return null;
    }

    const [x, y] = globe.toScreen(state.town);
    const width = popup.offsetWidth;
    const height = popup.offsetHeight;
    const edges = { left: $("sidebar").offsetWidth + 8, right: $("globe").clientWidth - 8 };
    const top = Math.max(60, Math.min($("globe").clientHeight - height - 80, y - height / 2));
    if (x < edges.left || x > edges.right || y < 0 || y > $("globe").clientHeight) {
        popup.classList.add("away");
        return null;
    }

    const boxes = [x + 26, x - 26 - width].map(left => {
        const box = { left, right: left + width, top, bottom: top + height };
        const covered = [...globe.pins, state.start].filter(place => {
            if (!place || place === state.town || !globe.isVisible(place)) {
                return false;
            }
            const [px, py] = globe.toScreen(place);
            return px > box.left - 12 && px < box.right + 12 && py > box.top - 12 && py < box.bottom + 12;
        });
        const fits = box.left >= edges.left && box.right <= edges.right;
        return { ...box, cost: covered.length + (fits ? 0 : 100) };
    });
    const best = boxes[1].cost < boxes[0].cost ? boxes[1] : boxes[0];
    popup.style.left = `${Math.round(best.left)}px`;
    popup.style.top = `${Math.round(best.top)}px`;
    return best;
}

// The bar chart: the chance of a clear sky at the 20 weather spots, from one end of the path to the other
function showPathChart() {
    const spots = forEclipse(data.spots);
    const towns = forEclipse(data.places);
    const nearest = closestIn(spots, state.town);

    const bars = make("div", "", { class: "bars" });
    const countries = [];
    for (const spot of spots) {
        const button = make("button", "", {
            type: "button",
            "aria-pressed": spot === nearest,
            "aria-label": `Weather spot ${spot.spot_number}, ${formatChance(spot.clear_pct)} clear`,
            title: `${formatChance(spot.clear_pct)} clear`,
        });
        const bar = make("span");
        bar.style.height = `calc(var(--bar-size) * ${Math.max(3, spot.clear_pct) / 100})`;
        bar.style.background = skyColor(spot.clear_pct);
        button.append(bar);
        button.addEventListener("click", () => pickNear(spot));
        bars.append(button);

        // Name the country under each run of bars
        const country = closestIn(towns, spot).country;
        const last = countries[countries.length - 1];
        if (last && last.country === country) {
            last.count += 1;
        } else {
            countries.push({ country, count: 1 });
        }
    }

    const names = make("div", "", { class: "bar-names" });
    for (const { country, count } of countries) {
        // Leave out a name that's too long for its bars. It still shows when pointed at
        const fits = country.length <= count * 3;
        const name = make("span", fits ? country : "", { title: country });
        name.style.gridColumn = `span ${count}`;
        names.append(name);
    }
    const intro = make("p", `Each bar is a weather spot. The outlined one is nearest to ${state.town.name}, ${state.town.country}.`);
    $("path-chart").replaceChildren(intro, bars, names);
}

// Select the town closest to a place, as long as it's reasonably near
function pickNear(place) {
    const town = closestIn(forEclipse(data.places), place);
    if (distanceKm(town, place) < 250) {
        const pin = globe.pins.find(other => other.name === town.name && other.latitude === town.latitude);
        pickTown(pin || { ...town, km: state.start ? distanceKm(state.start, town) : null }, true);
    }
}

// The past years: did each way of choosing a spot get a clear sky?
function showYearsChart() {
    const tests = forEclipse(data.tests);
    const test = tests[state.year - FIRST_YEAR];
    const historyClear = test.history_sky === "clear";
    const longestClear = test.longest_sky === "clear";

    let verdict;
    if (test.history_spot === test.longest_spot) {
        verdict = `both picked the same spot. It was ${historyClear ? "clear" : "cloudy"}.`;
    } else if (historyClear && longestClear) {
        verdict = "both spots were clear.";
    } else if (historyClear) {
        verdict = "only the clearest-past spot was clear.";
    } else if (longestClear) {
        verdict = "only the longest-totality spot was clear.";
    } else {
        verdict = "both spots were cloudy.";
    }

    const lastYear = FIRST_YEAR + tests.length - 1;
    const result = make("p", "In ", { class: "year-result" });
    result.append(make("strong", state.year), `, ${verdict}`);

    const chart = make("div", "", { class: "years" });
    chart.append(...makeYearRow("Spot with the clearest past", tests, "history_sky"));
    chart.append(...makeYearRow("Spot with the longest totality", tests, "longest_sky"));

    const ends = make("div", "", { class: "year-ends" });
    ends.append(make("span", FIRST_YEAR), make("span", "Gold is clear, purple is cloudy"), make("span", lastYear));
    chart.append(ends);

    const note = make("p", "Each pick only used the weather from earlier years.", { class: "year-note" });
    $("years-chart").replaceChildren(make("p", summarizeYears(tests), { class: "year-summary" }), note, chart, result);
}

// Say in one sentence how often each way of choosing a spot got a clear sky
function summarizeYears(tests) {
    const history = tests.filter(test => test.history_sky === "clear").length;
    const longest = tests.filter(test => test.longest_sky === "clear").length;
    const years = tests.length;

    if (tests.every(test => test.history_spot === test.longest_spot)) {
        return `The spot with the clearest past also had the longest totality, and it got a clear sky in ${history} of ${years} years.`;
    }
    if (history === longest) {
        return `Going by past clouds and going for the longest totality both got a clear sky in ${history} of ${years} years.`;
    }
    return `Going by past clouds got a clear sky in ${history} of ${years} years, while going for the longest totality got ${longest}.`;
}

function makeYearRow(title, tests, column) {
    const row = make("div", "", { class: "year-row" });
    let clearYears = 0;
    for (const test of tests) {
        const clear = test[column] === "clear";
        clearYears += clear ? 1 : 0;
        const button = make("button", "", {
            type: "button",
            class: clear ? "clear" : "",
            "aria-pressed": test.year === state.year,
            "aria-label": `${title}, ${test.year}: ${clear ? "clear" : "cloudy"}`,
            title: test.year,
        });
        button.addEventListener("click", () => {
            state.year = test.year;
            showYearsChart();
        });
        row.append(button);
    }
    return [make("span", title), make("strong", `${clearYears} of ${tests.length} clear`), row];
}

// The names to show on the map: every city, then the small towns on this path
function namesForMap() {
    const key = place => `${place.name} ${place.latitude.toFixed(1)}`;
    const known = new Set(data.cities.map(key));
    return [...data.cities, ...forEclipse(data.places).filter(town => !known.has(key(town)))];
}

// Switch to another eclipse
function pickEclipse(date) {
    state.eclipse = date;
    $("eclipse").value = date;
    globe.setEclipse(data.paths.find(path => path.eclipse_date === date), forEclipse(data.spots));
    globe.cities = namesForMap();
    updateResults();
    showYearsChart();
}

// Fill the eclipse menu, with the ones still to come first
function fillEclipseMenu() {
    const today = new Date().toLocaleDateString("en-CA");
    const upcoming = make("optgroup", "", { label: "Still to come" });
    const past = make("optgroup", "", { label: "Some past eclipses" });

    const dates = data.paths.map(path => path.eclipse_date).sort();
    for (const date of dates) {
        const option = make("option", formatDate(date), { value: date });
        if (date >= today) {
            upcoming.append(option);
        } else {
            past.prepend(option);
        }
    }
    $("eclipse").append(...[upcoming, past].filter(group => group.children.length > 0));
}

const cityLabel = city => [city.name, city.region, city.country].filter(Boolean).join(", ");

// Ignore capitals and accents, so "sao paulo" finds "São Paulo"
const simplify = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Find cities that start with what was typed. The list is sorted by size, so big ones come first
function findCities(typed) {
    const text = simplify(typed);
    if (text.length < 2) {
        return [];
    }
    return data.cities.filter(city => city.search.startsWith(text)).slice(0, 6);
}

// Make a text box suggest cities as you type
function setUpSearch(input, onChoose) {
    const list = input.parentElement.querySelector(".suggestions");
    let chosen = 0;

    const show = () => {
        const cities = findCities(input.value);
        chosen = 0;
        list.replaceChildren(...cities.map((city, i) => {
            const button = make("button", cityLabel(city), { type: "button", tabindex: "-1", class: i === 0 ? "chosen" : "" });
            // mousedown comes before the box loses focus, which would hide the list
            button.addEventListener("mousedown", event => {
                event.preventDefault();
                choose(city);
            });
            const item = make("li");
            item.append(button);
            return item;
        }));
        if (cities.length === 0 && input.value.trim().length > 2) {
            list.append(make("li", "No city found. Try a bigger one nearby.", { class: "empty" }));
        }
        list.hidden = list.children.length === 0;
    };

    const choose = city => {
        input.value = cityLabel(city);
        list.hidden = true;
        onChoose(city);
    };

    input.addEventListener("input", () => {
        show();
        if (input.value.trim() === "" && state.start) {
            onChoose(null);
        }
    });
    input.addEventListener("focus", () => input.select());
    input.addEventListener("blur", () => list.hidden = true);
    input.addEventListener("keydown", event => {
        const buttons = [...list.querySelectorAll("button")];
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (buttons.length === 0) {
                return;
            }
            event.preventDefault();
            buttons[chosen].classList.remove("chosen");
            chosen = (chosen + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
            buttons[chosen].classList.add("chosen");
        } else if (event.key === "Enter" && !list.hidden) {
            event.preventDefault();
            if (buttons.length > 0) {
                choose(findCities(input.value)[chosen]);
            }
        } else if (event.key === "Escape") {
            list.hidden = true;
        }
    });
}

// Set the visitor's starting city, and search from there
function setStart(city, openTheMap) {
    state.start = city;
    $("city").value = city ? cityLabel(city) : "";
    $("intro-city").value = $("city").value;
    if (openTheMap) {
        openMap();
    }
    updateResults();
}

// Work out where the globe should sit so the panels don't cover it
function placeGlobe(milliseconds) {
    const width = $("globe").clientWidth;
    const height = $("globe").clientHeight;

    if (document.body.classList.contains("opening")) {
        const radius = Math.max(width * 0.375, Math.min(420, height * 0.55));
        const intro = $("intro").getBoundingClientRect();
        const top = Math.max(intro.bottom + 40, height * 0.5);
        globe.moveTo({ x: width / 2, y: top + radius, radius, zoom: 1, longitude: 24, latitude: -10 }, milliseconds);
        return;
    }

    let box = { left: 0, right: width, top: 40, bottom: height };
    if (matchMedia(WIDE_SCREEN).matches) {
        box = {
            left: $("sidebar").offsetWidth,
            right: width,
            top: 50,
            bottom: height,
        };
    }
    const radius = Math.min(box.right - box.left, box.bottom - box.top) * 0.46;
    globe.moveTo({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2, radius: Math.max(120, radius) }, milliseconds);
}

function openMap() {
    if (!document.body.classList.contains("opening")) {
        return;
    }
    document.body.classList.remove("opening");
    globe.showShadow = false;
    placeGlobe(1100);
    try {
        history.replaceState(null, "", "#map");
    } catch {
        // Some previews don't allow this, and the page works without it
    }
}

function openIntro() {
    document.body.classList.add("opening");
    window.scrollTo(0, 0);
    if (state.eclipse !== NEXT_ECLIPSE) {
        pickEclipse(NEXT_ECLIPSE);
    }
    globe.showShadow = true;
    placeGlobe(1200);
}

// Switch between kilometers and miles
function setUnits(miles) {
    state.miles = miles;
    $("use-km").setAttribute("aria-pressed", !miles);
    $("use-miles").setAttribute("aria-pressed", miles);
    updateResults(false);
}

// Switch between the two charts
function showTab(name) {
    for (const tab of ["path", "years"]) {
        $(`tab-${tab}`).setAttribute("aria-pressed", tab === name);
        $(`${tab}-chart`).hidden = tab !== name;
    }
}

// Connect every button and box to what it does
function connectControls() {
    setUpSearch($("intro-city"), city => setStart(city, city !== null));
    setUpSearch($("city"), city => setStart(city, false));

    $("intro-form").addEventListener("submit", event => {
        event.preventDefault();
        const typed = $("intro-city").value;
        const city = findCities(typed)[0];
        if (city && !(state.start && typed === cityLabel(state.start))) {
            setStart(city, true);
        } else {
            openMap();
            updateResults();
        }
    });

    $("home").addEventListener("click", event => {
        event.preventDefault();
        openIntro();
    });
    $("open-map").addEventListener("click", event => {
        event.preventDefault();
        openMap();
        updateResults();
    });

    $("eclipse").addEventListener("change", event => pickEclipse(event.target.value));
    $("any-distance").addEventListener("change", event => {
        state.anyDistance = event.target.checked;
        updateResults();
    });
    $("use-km").addEventListener("click", () => setUnits(false));
    $("use-miles").addEventListener("click", () => setUnits(true));

    // Keep zooming when the cursor passes over a box on top of the map
    for (const id of ["details", "legend", "controls"]) {
        $(id).addEventListener("wheel", event => {
            if (matchMedia(WIDE_SCREEN).matches) {
                globe.scroll(event);
            }
        }, { passive: false });
    }

    $("zoom-in").addEventListener("click", () => globe.zoomBy(1.5));
    $("zoom-out").addEventListener("click", () => globe.zoomBy(1 / 1.5));
    $("whole-path").addEventListener("click", () => globe.moveTo(globe.viewOf(globe.spots)));

    $("tab-path").addEventListener("click", () => showTab("path"));
    $("tab-years").addEventListener("click", () => showTab("years"));

    $("open-about").addEventListener("click", () => $("about").showModal());
    $("close-about").addEventListener("click", () => $("about").close());
    window.addEventListener("resize", () => placeGlobe(0));
}

async function startPage() {
    const names = ["world", "paths", "sky", "spots", "tests", "places", "cities"];
    const files = await Promise.all(names.map(loadJson));
    names.forEach((name, i) => data[name] = files[i]);

    // cities.json stores each city as a short list, to keep the file small
    data.cities = data.cities.map(([name, region, country, latitude, longitude, population]) => {
        const city = { name, region, country, latitude, longitude, population };
        city.search = simplify(cityLabel(city));
        return city;
    });

    // Add each town's population, for the towns that are also in cities.json
    const placeKey = place => `${place.name} ${place.latitude.toFixed(3)} ${place.longitude.toFixed(3)}`;
    const populations = new Map(data.cities.map(city => [placeKey(city), city.population]));
    for (const town of data.places) {
        town.population = populations.get(placeKey(town)) || 0;
    }

    $("intro-text").textContent = `${formatDate(NEXT_ECLIPSE)}. See which towns on its path are most likely to be clear, from 40 years of cloud data.`;
    globe = new Globe($("globe"), data.world, place => place.pin ? pickTown(place.pin, false) : pickNear(place));
    globe.placePopup = placePopup;
    globe.showShadow = document.body.classList.contains("opening");
    globe.streets = new Streets($("streets"), () => globe.changed = true, () => {
        // Without the streets, come back to where there's something to see
        showDetails();
        globe.zoomBy(1);
    });
    document.fonts.ready.then(() => globe.changed = true);
    fillEclipseMenu();
    connectControls();
    pickEclipse(NEXT_ECLIPSE);
    placeGlobe(0);
    $("loading").hidden = true;
    document.body.classList.remove("loading");

    if (location.hash === "#about") {
        $("about").showModal();
    }
}

startPage().catch(error => {
    console.error(error);
    $("loading").textContent = "The map couldn't load. Please refresh the page.";
});
