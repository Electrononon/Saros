-- The total solar eclipses in this project, and the regions each path crosses.
CREATE TABLE eclipses (
    eclipse_date      DATE PRIMARY KEY,
    region            TEXT NOT NULL,
    in_backtest       BOOLEAN NOT NULL
);

-- Viewing spots on an eclipse's central line.
CREATE TABLE sites (
    site_id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    eclipse_date      DATE NOT NULL REFERENCES eclipses (eclipse_date),
    spot_number       INTEGER NOT NULL,
    latitude          NUMERIC(8,5) NOT NULL,
    longitude         NUMERIC(8,5) NOT NULL,
    mid_totality_at   TIMESTAMPTZ NOT NULL,
    totality_seconds  NUMERIC(4,1) NOT NULL,
    UNIQUE (eclipse_date, spot_number)
);

-- The estimated cloud cover (0-100%) at one spot for one hour.
CREATE TABLE cloud_history (
    site_id           INTEGER REFERENCES sites (site_id),
    low_cloud_cover   SMALLINT CHECK (low_cloud_cover BETWEEN 0 AND 100),
    mid_cloud_cover   SMALLINT CHECK (mid_cloud_cover BETWEEN 0 AND 100),
    high_cloud_cover  SMALLINT CHECK (high_cloud_cover BETWEEN 0 AND 100),
    hour_at           TIMESTAMPTZ,
    PRIMARY KEY (site_id, hour_at)
);

-- Towns inside an eclipse's path, used to suggest places to go.
CREATE TABLE places (
    place_id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    eclipse_date      DATE NOT NULL REFERENCES eclipses (eclipse_date),
    name              TEXT NOT NULL,
    country           TEXT NOT NULL,
    latitude          NUMERIC(8,5) NOT NULL,
    longitude         NUMERIC(8,5) NOT NULL,
    totality_seconds  NUMERIC(4,1) NOT NULL,
    UNIQUE (eclipse_date, latitude, longitude)
);
