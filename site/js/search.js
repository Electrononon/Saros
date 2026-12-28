// The search rules: which towns to suggest, and in what order.

const HALVING_KM = 500;   // The score halves every 500 km, or more for people far from the path
const SPACING_KM = 40;    // Towns in the same list must be at least this far apart
const CLOSE_SCORE = 0.95; // A bigger town nearby can replace one if it scores at least 95% as much
const ABROAD_SPACING_KM = 250;  // Further apart, so they're really different places to go
const LOCAL_COUNT = 3;
const ABROAD_COUNTRIES = 3;
const ANYWHERE_COUNTRIES = 5;

// Compute distance between two places, in kilometers
function distanceKm(a, b) {
    return d3.geoDistance([a.longitude, a.latitude], [b.longitude, b.latitude]) * 6371;
}

// Find the item in a list that is closest to a place
function closestIn(list, place) {
    return list.reduce((best, item) => distanceKm(item, place) < distanceKm(best, place) ? item : best);
}

// Give every town its real distance and its score, best first
function scoreAll(towns, start, anyDistance) {
    const longest = Math.max(...towns.map(town => town.totality_seconds));

    const scored = towns.map(town => ({
        ...town,
        km: start ? distanceKm(start, town) : null,
    }));

    const nearest = start ? Math.min(...scored.map(town => town.km)) : 0;
    const halving = Math.max(HALVING_KM, nearest / 2);

    for (const town of scored) {
        const distance = start && !anyDistance ? town.km : 0;
        town.score = scoreTown(town.clear_pct, town.totality_seconds, longest, distance, halving);
    }

    return scored.sort((a, b) => b.score - a.score);
}

// Swap a town for the biggest one nearby, as long as its score is almost as good.
// Size only settles near ties. It never beats a clearly better sky
function preferBigger(town, towns) {
    let best = town;
    for (const other of towns) {
        if (other.population > best.population && other.country === town.country
            && other.score >= town.score * CLOSE_SCORE && distanceKm(other, town) <= SPACING_KM) {
            best = other;
        }
    }
    return best;
}

// Take the best few towns, skipping any that are too close to one already taken
function pickSpaced(towns, count, spacing) {
    const picked = [];
    const isFree = town => picked.every(other => distanceKm(other, town) >= spacing);
    for (const town of towns) {
        if (isFree(town)) {
            const bigger = preferBigger(town, towns);
            picked.push(isFree(bigger) ? bigger : town);
        }
        if (picked.length === count) {
            break;
        }
    }
    return picked;
}

// Count how many of the path's 20 weather spots are in each country, going by the nearest town.
// The spots are spread along the path, so this shows how much of it each country gets
function countSpots(spots, towns) {
    const counts = {};
    for (const spot of spots) {
        const { country } = closestIn(towns, spot);
        counts[country] = (counts[country] || 0) + 1;
    }
    return counts;
}

// Decide how many towns a country gets: 3 for a big part of the path, 2 for some of it, 1 for a little
function townsFor(spotCount) {
    if (spotCount >= 8) {
        return 3;
    }
    return spotCount >= 4 ? 2 : 1;
}

// Take the best towns from the best few countries, with more from the ones that get more of the path
function pickPerCountry(towns, spotCounts, countryLimit) {
    const countries = [...new Set(towns.map(town => town.country))].slice(0, countryLimit);
    return countries.flatMap(country => {
        const inCountry = towns.filter(town => town.country === country);
        return pickSpaced(inCountry, townsFor(spotCounts[country] || 0), ABROAD_SPACING_KM);
    });
}

// Find the towns to suggest. Returns a list of groups, each with a title and its towns
function findTowns(towns, spots, start, anyDistance) {
    const ranked = scoreAll(towns, start, anyDistance);
    const spotCounts = countSpots(spots, towns);

    if (!start || anyDistance) {
        return [{ kind: "anywhere", towns: pickPerCountry(ranked, spotCounts, ANYWHERE_COUNTRIES) }];
    }

    const local = ranked.filter(town => town.country === start.country);
    const abroad = ranked.filter(town => town.country !== start.country);
    const groups = [];

    if (local.length > 0) {
        groups.push({ kind: "local", towns: pickSpaced(local, LOCAL_COUNT, SPACING_KM) });
    } else {
        const closest = ranked.reduce((best, town) => town.km < best.km ? town : best);
        groups.push({ kind: "missed", closest, towns: [] });
    }

    if (abroad.length > 0) {
        groups.push({ kind: "abroad", towns: pickPerCountry(abroad, spotCounts, ABROAD_COUNTRIES) });
    }

    return groups;
}
