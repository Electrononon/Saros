# Estimate how sure we can be of the gap between the two ways of choosing a spot.

import random
import psycopg


ROUNDS = 10000

# Get how many points history was ahead by, for each eclipse
def get_gaps(conn):
    with conn.cursor() as cur:
        cur.execute(
            """
            WITH pct_labelled AS (
                SELECT eclipse_date,
                       100.0 * COUNT(CASE WHEN history_sky = 'clear' THEN 1 END) / NULLIF(COUNT(*), 0) AS history_pct,
                       100.0 * COUNT(CASE WHEN longest_sky = 'clear' THEN 1 END) / NULLIF(COUNT(*), 0) AS longest_pct
                FROM backtest
                GROUP BY eclipse_date
            )
            SELECT history_pct - longest_pct
            FROM pct_labelled
            ORDER BY eclipse_date
            """
        )
        rows = cur.fetchall()

    gaps = []
    for row in rows:
        gaps.append(float(row[0]))

    return gaps

# Estimate the 95% range of the average gap, by redrawing the eclipses many times
def bootstrap(gaps, rounds):
    avgs = []

    for i in range(rounds):
        random_gaps = random.choices(gaps, k=len(gaps))
        avgs.append(sum(random_gaps)/len(random_gaps))

    avgs.sort()

    low = int(rounds * 0.025)
    high = int(rounds * 0.975)

    return avgs[low], avgs[high]

if __name__ == "__main__":
    random.seed(42)  # Same random draws every time, so the result can be repeated

    with psycopg.connect("host=localhost dbname=eclipse") as conn:
        gaps = get_gaps(conn)

    low, high = bootstrap(gaps, ROUNDS)

    print("Gaps:", [round(gap, 1) for gap in gaps])
    print("Average gap:", round(sum(gaps) / len(gaps), 1))
    print("95% range:", round(low, 1), "to", round(high, 1))
