# Kinshasa routing and map-matching server (OSRM, car profile, MLD).
# Build: docker build -t kf3d-osrm infra/osrm   Run: docker run -p 5000:5000 kf3d-osrm
FROM ghcr.io/project-osrm/osrm-backend:v5.27.1 AS build
RUN apt-get update && apt-get install -y --no-install-recommends wget osmium-tool ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /data
# OpenStreetMap extract of the DR Congo from Geofabrik, cut to Kinshasa and its outskirts.
RUN wget -q https://download.geofabrik.de/africa/congo-democratic-republic-latest.osm.pbf -O drc.osm.pbf \
 && osmium extract -b 15.0,-4.75,15.9,-4.0 drc.osm.pbf -o kinshasa.osm.pbf \
 && rm drc.osm.pbf \
 && osrm-extract -p /opt/car.lua kinshasa.osm.pbf \
 && osrm-partition kinshasa.osrm \
 && osrm-customize kinshasa.osrm

FROM ghcr.io/project-osrm/osrm-backend:v5.27.1
COPY --from=build /data /data
EXPOSE 5000
CMD ["osrm-routed", "--algorithm", "mld", "--max-matching-size", "600", "/data/kinshasa.osrm"]
