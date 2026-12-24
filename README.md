# LA walk map

Scores every grid square of Los Angeles by real walking time to the places you care about.

- `web/` is the app: `engine.js` (routing, runs in a Web Worker), `app.js` (map, scoring, editing), `data/` (streets, starter lists, place directory). Serve the folder with any static server, e.g. `python3 -m http.server`.
- `pipeline/` rebuilds `web/data` from Overture Maps and LA Metro GTFS:

```
pip install pyarrow duckdb numpy scipy shapely
cd pipeline
python3 fetch.py ../raw && python3 graph.py ../raw ../web/data && python3 places.py ../raw ../web/data
node verify.js ../web/data ../sample.json && python3 verify.py ../raw ../web/data ../sample.json
```

`BUS_DAY` in `places.py` must be a weekday inside the current Metro timetable; `RELEASE` in `fetch.py` picks the Overture release (old ones are deleted after about two months).

**Score.** Each category gives full points up to its near limit, falling in a straight line to zero at its far limit, averaged over its nearest *k* places. The overall score is the weighted average, 0 to 100. A must-have with no points rules the square out.

**Parks** are green blocks you can walk into: named parks, recreation grounds, dog parks, gardens and nature reserves of any size, and unnamed parks of an acre or more. Golf courses, cemeteries and school fields don't count. A park is reached where a path or street crosses its edge; if none is mapped, from the pavement beside it.

**Colours** are the `RAMPS` list at the top of the map section in `web/app.js`: five stops each for light and dark. New entries appear in the legend's menu; the first is the default.

**Not modelled:** hills, waiting at crossings, safety, rent, and buses run by agencies other than LA Metro.
