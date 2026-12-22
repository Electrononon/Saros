-- Viewing spots on an eclipse's central line.
CREATE TABLE sites (
    site_id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    label             TEXT,
    latitude          NUMERIC(8,5),
    longitude         NUMERIC(8,5),
    mid_totality_at   TIMESTAMPTZ,
    totality_seconds  NUMERIC(4,1)
);
 
-- The estimated cloud cover (0-100%) at one spot for one hour.
CREATE TABLE cloud_history (
    site_id           INTEGER,
    low_cloud_cover   SMALLINT,
    mid_cloud_cover   SMALLINT,
    high_cloud_cover  SMALLINT,
    hour_at           TIMESTAMPTZ,
    PRIMARY KEY (site_id, hour_at)
);
