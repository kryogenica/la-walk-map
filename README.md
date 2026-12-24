# LA walk map

Scores every grid square of Los Angeles by real walking time to the places you care about.

- `web/` is the app: `engine.js` (routing, runs in a Web Worker), `app.js` (map, scoring, editing), `data/` (streets, starter lists, place directory). Serve the folder with any static server, e.g. `python3 -m http.server`.
- `pipeline/` rebuilds `web/data` from Overture Maps, LA Metro GTFS, the California Protected Areas Database (CPAD, www.calands.org, December 2025) and CAL FIRE's land ownership layer (CC BY 4.0), with street homelessness from LAHSA and MyLA311:

```
pip install pyarrow duckdb numpy scipy shapely openpyxl pyshp
cd pipeline
python3 fetch.py ../raw && python3 graph.py ../raw ../web/data && python3 places.py ../raw ../web/data && python3 transit.py ../raw ../web/data && python3 homeless.py ../raw ../web/data
node verify.js ../web/data ../sample.json && python3 verify.py ../raw ../web/data ../sample.json
```

`BUS_DAY` in `places.py` must be a weekday inside the current Metro timetable; `RELEASE` in `fetch.py` picks the Overture release (old ones are deleted after about two months).

**Score.** Each category gives full points up to its near limit, falling in a straight line to zero at its far limit, averaged over its nearest *k* places. The overall score is the weighted average, 0 to 100. A must-have with no points rules the square out.

**Shares.** Weights are stored as relative numbers (`w`, null counts as 1) and shown as shares of 100% among the ticked categories, so unticking and reticking one restores the same split. Setting a share leaves the others in proportion. The cutoff in the legend paints everything under a score, or past a number of minutes, in the lowest colour; it changes the picture, not the scores.

**Parks** are green blocks open to the public: parks of every size, recreation grounds, dog parks, named gardens and nature reserves. Golf courses, cemeteries and school fields don't count. A park is reached where a path or street crosses its edge; if none is mapped, from the pavement beside it.

`pipeline/access.py` decides who may enter each one: `public`, `private`, `restricted` (closed, ticket, permit) or `unconfirmed` (campus lawns, and anything without a record). Only `public` ones count; the rest are drawn as dashed outlines. The evidence, in order: `pipeline/park_reviews.csv`, OpenStreetMap access tags, the state's parks inventory, the operator, a city or county web page, and who owns the land. To correct a park, add a row to `park_reviews.csv` with its source and rebuild. Open parks in the state inventory that the map data lacks are added.

**Showing places.** The symbol beside each category puts it on the map (saved with your settings). Many places in view draw as dots, a few as symbols, and names appear up close. Rail also draws Metro's lines and stations, and buses draw as streets, thicker where they come more often, with single stops only up close; both come from `web/data/transit.json`. Symbols and colours are the `MARKS` list at the top of `web/app.js`.

**Street homelessness** is a layer for information; it never changes the score. `pipeline/homeless.py` combines two sources, both as totals within a quarter mile of each 100 m square:

- *Counted*: people, tents or makeshift shelters, and vehicles that looked lived in, from the January 2026 Greater Los Angeles Homeless Count by census tract (LAHSA, published by the [Economic Roundtable](https://economicrt.org/publication/los-angeles-county-homeless-count-data-library/)). Tract totals are spread along the tract's streets, so local numbers are estimates. People under 25 living outside on their own, Long Beach, Glendale and Pasadena are not in it, and [RAND](https://www.rand.org/pubs/research_reports/RRA4438-1.html) found the official count misses people, most of all in Skid Row.
- *Reported*: how many of the last 90 days had an encampment request in [MyLA311](https://data.lacity.org/City-Infrastructure-Service-Requests/MyLA311-Cases-2026/2cy6-i7zn/about_data) (City of LA only), against the same weeks two years earlier. It shows where people complain, not how many live there. Most 2025 records have no location, and the 311 system changed in between.

The city updates its 311 data daily: rerun `homeless.py` alone to refresh it. Each year needs its dataset id in `REPORTS`, and its count file in `COUNT`.

**Colours** are the `RAMPS` list at the top of the map section in `web/app.js`: five stops each for light and dark. New entries appear in the legend's menu; the first is the default.

**Not modelled:** hills, waiting at crossings, safety, rent, and buses run by agencies other than LA Metro.
