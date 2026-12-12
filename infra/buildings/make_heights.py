"""Build Kinshasa's building-height grid from Google Open Buildings 2.5D Temporal (2023).

Source: gs://open-buildings-temporal-data (public, no account needed), licence CC BY 4.0 / ODbL,
credit "Google Open Buildings". Each 0.5 m GeoTIFF has bands: fractional count, height (m), presence (0-1).
We read a 2 m overview, keep pixels where a building is likely, and take the tallest height in each
cell of a lon/lat grid. Output: data/kinshasa-heights.bin.gz (uint8, 0.5 m per unit) + .json header.

Run: python3 -I infra/buildings/make_heights.py   (needs rasterio, numpy; about 100 MB of downloads)
"""
import gzip, json, os, sys, urllib.request
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform_bounds

BASE = 'https://storage.googleapis.com/open-buildings-temporal-data'
YEAR = '2023_06_30'
W, S, E, N = 15.13, -4.55, 15.60, -4.20          # Kinshasa urban area
STEP = 0.00008                                    # about 8.9 m
OVERVIEW = 4                                      # read 0.5 m tiles at 2 m
PRESENCE_MIN = 0.4
UTM = (505000, 9495000, 567000, 9537000)        # the same area in UTM zone 33S metres
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('GDAL_HTTP_TIMEOUT', '60')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '4')
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'data', 'kinshasa-heights')

cols, rows = round((E - W) / STEP), round((N - S) / STEP)
dst = np.zeros((rows, cols), np.float32)
dst_tf = from_origin(W, N, STEP, STEP)

def sources():
    for cell in ('1b', '1d'):
        with urllib.request.urlopen(f'{BASE}/v1/manifests/{cell}_EPSG_32733_{YEAR}.json') as r:
            m = json.load(r)
        pre = m['uriPrefix'].replace('gs://open-buildings-temporal-data', BASE)
        for ts in m['tilesets']:
            for s in ts['sources']:
                a, d = s['affineTransform'], s['dimensions']
                x0, y1 = a['translateX'], a['translateY']
                x1, y0 = x0 + d['width'] * a['scaleX'], y1 + d['height'] * a['scaleY']
                if x1 > UTM[0] and x0 < UTM[2] and y1 > UTM[1] and y0 < UTM[3]:   # skip far tiles without opening them
                    yield pre + s['uris'][0]

done = 0
for url in sources():
    with rasterio.open('/vsicurl/' + url) as src:
        b = transform_bounds(src.crs, 'EPSG:4326', *src.bounds)
        if b[2] < W or b[0] > E or b[3] < S or b[1] > N:
            continue
        shape = (src.height // OVERVIEW, src.width // OVERVIEW)
        h = src.read(2, out_shape=shape, resampling=Resampling.average)
        p = src.read(3, out_shape=shape, resampling=Resampling.average)
        h[(p < PRESENCE_MIN) | (h < 0)] = 0
        tf = src.transform * src.transform.scale(src.width / shape[1], src.height / shape[0])
        tmp = np.zeros_like(dst)
        reproject(h, tmp, src_transform=tf, src_crs=src.crs, dst_transform=dst_tf, dst_crs='EPSG:4326',
                  resampling=Resampling.max, src_nodata=None, dst_nodata=0)
        np.maximum(dst, tmp, out=dst)
        done += 1
        print('tile', done, url.rsplit('/', 2)[-2:], file=sys.stderr)

grid = np.clip(np.round(dst * 2), 0, 255).astype(np.uint8)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with gzip.open(OUT + '.bin.gz', 'wb', compresslevel=9) as f:
    f.write(grid.tobytes())
json.dump({'west': W, 'north': N, 'step': STEP, 'cols': cols, 'rows': rows, 'unitM': 0.5,
           'source': 'Google Open Buildings 2.5D Temporal, 2023 (CC BY 4.0)'}, open(OUT + '.json', 'w'), indent=1)
print('cells with buildings:', int((grid > 0).sum()), 'of', grid.size, file=sys.stderr)
