"""Download the raw LA extracts (Overture Maps + LA Metro GTFS) into a cache folder.

    python3 fetch.py RAW_DIR

Overture's street network is OpenStreetMap-derived and includes footpaths, stairs and trails.
"""
import os, sys, time, urllib.request, zipfile
import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq
import pyarrow.compute as pc

RELEASE = "2026-12-16.0"
# west, south, east, north: City of LA plus the cities it surrounds, Malibu's edge to Pasadena / Long Beach
BBOX = (-118.70, 33.70, -118.06, 34.345)

COLS = {
    "transportation/segment": ["id", "names", "subtype", "class", "subclass", "connectors", "access_restrictions", "road_flags", "geometry"],
    "places/place": ["id", "names", "brand", "categories", "taxonomy", "basic_category", "confidence", "operating_status", "websites", "addresses", "sources", "geometry"],
    "base/land_use": ["id", "names", "subtype", "class", "source_tags", "geometry"],
    "base/water": ["id", "names", "subtype", "class", "geometry"],
    "base/infrastructure": ["id", "names", "subtype", "class", "geometry"],
    "divisions/division": ["id", "names", "subtype", "class", "geometry"],
    "divisions/division_area": ["id", "names", "subtype", "class", "geometry"],
}
GTFS = {"rail": "https://gitlab.com/LACMTA/gtfs_rail/-/raw/master/gtfs_rail.zip",
        "bus": "https://gitlab.com/LACMTA/gtfs_bus/-/raw/master/gtfs_bus.zip"}

# California Protected Areas Database (who may enter each public parcel) and CAL FIRE's public land ownership,
# from the open copy that Source Cooperative keeps on S3
CPAD = "https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/cboettig/cpad/"
PUBLIC_LAND = {"cpad": "cpad-2025b-holdings.parquet", "own": "ca-land-ownership-2026.parquet"}

def main(raw):
    os.makedirs(raw, exist_ok=True)
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("HTTPS_PROXY"))
    w, s, e, n = BBOX
    f = (pc.field("bbox", "xmin") < e) & (pc.field("bbox", "xmax") > w) & (pc.field("bbox", "ymin") < n) & (pc.field("bbox", "ymax") > s)
    for key, cols in COLS.items():
        theme, typ = key.split("/")
        out = f"{raw}/{typ}.parquet"
        if os.path.exists(out): continue
        t = time.time()
        d = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={typ}", filesystem=s3)
        tab = d.to_table(columns=[c for c in cols if c in d.schema.names], filter=f)
        pq.write_table(tab, out)
        print(typ, tab.num_rows, f"{time.time()-t:.0f}s", flush=True)
    for k, u in PUBLIC_LAND.items():
        if not os.path.exists(f"{raw}/{k}.parquet"): urllib.request.urlretrieve(CPAD + u, f"{raw}/{k}.parquet")
    for k, u in GTFS.items():
        if os.path.exists(f"{raw}/{k}/stops.txt"): continue
        urllib.request.urlretrieve(u, f"{raw}/{k}.zip")
        zipfile.ZipFile(f"{raw}/{k}.zip").extractall(f"{raw}/{k}")

if __name__ == "__main__":
    main(sys.argv[1])
