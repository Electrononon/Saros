// Work out how good a town is for watching the eclipse. A higher score is better.
//
// clearPct         the town's chance of a clear sky, from 0 to 100
// totalitySeconds  how long totality lasts there
// longestSeconds   the longest totality of any town on this path
// distanceKm       how far away it is (0 when distance doesn't matter)
// halvingKm        the score should halve every time the distance grows by this much
function scoreTown(clearPct, totalitySeconds, longestSeconds, distanceKm, halvingKm) {
    return Math.pow(clearPct / 100, 2) * Math.sqrt(totalitySeconds / longestSeconds) * Math.pow(0.5, distanceKm / halvingKm);
}
