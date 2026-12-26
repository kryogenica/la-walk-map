# How it works: the technical notes

For anyone who wants to change the app, rebuild its data or check a method. For what it does and how to use it, see the [README](../README.md).

The site is GitHub Pages, served from the root of `main`; the root page forwards to `web/`.

- `web/` is the app: `engine.js` (routing, runs in a Web Worker), `app.js` (map, scoring, editing), `data/` (streets, starter lists, place directory). Serve the folder with any static server, e.g. `python3 -m http.server`.
- `pipeline/` rebuilds `web/data` from Overture Maps, LA Metro GTFS, the California Protected Areas Database (CPAD, www.calands.org, December 2025) and CAL FIRE's land ownership layer (CC BY 4.0), with street homelessness from LAHSA and MyLA311:

```
pip install pyarrow duckdb numpy scipy shapely openpyxl pyshp
cd pipeline
python3 fetch.py ../raw && python3 graph.py ../raw ../web/data && python3 places.py ../raw ../web/data && python3 transit.py ../raw ../web/data && python3 homeless.py ../raw ../web/data && python3 parking.py ../raw ../web/data
node verify.js ../web/data ../sample.json && python3 verify.py ../raw ../web/data ../sample.json
```

`BUS_DAY` in `places.py` must be a weekday inside the current Metro timetable; `RELEASE` in `fetch.py` picks the Overture release (old ones are deleted after about two months).

**Score.** Each category gives full points up to its near limit, falling in a straight line to zero at its far limit, averaged over its nearest *k* places. The overall score is the weighted average, 0 to 100, minus the street homelessness points below, never under 0. A must-have with no points rules the square out.

**Shares.** Weights are stored as relative numbers (`w`, null counts as 1) and shown as shares of 100% among the ticked categories, so unticking and reticking one restores the same split. Setting a share leaves the others in proportion. The cutoff in the legend paints everything under a score, or past a number of minutes, in the lowest colour; it changes the picture, not the scores.

**Parks** are green blocks open to the public: parks of every size, recreation grounds, dog parks, named gardens and nature reserves. Golf courses, cemeteries and school fields don't count. A park is reached where a path or street crosses its edge; if none is mapped, from the pavement beside it.

`pipeline/access.py` decides who may enter each one: `public`, `private`, `restricted` (closed, ticket, permit) or `unconfirmed` (campus lawns, and anything without a record). Only `public` ones count; the rest are drawn as dashed outlines. The evidence, in order: `pipeline/park_reviews.csv`, OpenStreetMap access tags, the state's parks inventory, the operator, a city or county web page, and who owns the land. To correct a park, add a row to `park_reviews.csv` with its source and rebuild. Open parks in the state inventory that the map data lacks are added.

**Busy areas.** `pipeline/busy.py` finds where restaurants, bars and shops cluster, the same idea as the shaded areas on Google Maps, whose own shapes are not available as data. It takes listings updated this year, smooths them over about 90 m and cuts the result at 9, 4.5 and 2.8 places per hectare: busiest, busy, and smaller strips. The first two count at first; the levels are ticked in the category's tab. A square is scored on its walk to the edge of the nearest one, where a street or path crosses the outline: full points inside and up to 3 blocks out, then an even fade to none at 12. A block is 130 m (corners near busy areas are 118 m apart in the middle case, 149 m on average); `good` and `max` are in blocks for this category only. The areas are shaded in yellow and orange. This measures how much there is, not how many people come: there is no open foot-traffic data. It replaced "Shops and restaurants", which averaged the walks to the 20 nearest places.

**Street parking.** An estimate of how crowded the curb is, for the City of LA only; nobody publishes the number of legal spaces or how hard one is to find. `pipeline/parking.py` counts spaces from the city's curb survey, takes one off for each address ticketed for a red zone or a no-parking or no-stopping sign since 2024, marks permit streets (from tickets) and meters, and sets them against the cars residents own (Census) plus 8 for each shop or restaurant. 12 spaces for every 10 cars within the chosen distance (200 m at first) give full points and 2 give none, on a log scale. Free and permit spaces count at first, meters don't. Where there is no estimate, the other categories share its weight. Check: over 20,000 squares, more spaces per car goes with fewer tickets for double parking, blocked driveways, sidewalks and hydrants per metre of curb (rank correlation -0.65; spaces alone, -0.16). Those tickets are not used in the estimate. It can't see garages, posted hours or whether a space is free tonight, and hill roads without a built curb are left blank.

**Coffee shops.** The map data labels all sorts of places as coffee shops: a bank, a cinema, coffee suppliers, burger chains, boba shops. `pipeline/coffee.py` keeps somewhere you can walk in and buy a coffee as the main thing. Bakery cafes with an espresso bar stay, and so does anything there is no evidence against. It drops names listed in `pipeline/coffee_reviews.csv`, each with its reason, and names that plainly say they sell something else; it also merges a shop listed twice. To correct one, edit that file and rebuild. It does not check whether a shop has closed.

**Gyms.** One category, split into brands and kinds that are ticked in its own tab (Choose): budget, mid-range and premium chains, class chains, and one tick each for mom and pop gyms, private and personal training, and independent studios. LA Fitness is the only one on at first. `pipeline/gyms.py` sorts the listings, by name and website for chains and by name and listing type for the rest, so a few independents will be in the wrong group. Only listings with a source updated this year count, because old directories keep gyms long after they close. Where two chains share an address the newer owner keeps it (most Gold's Gyms are now EōS). Hotel, office, campus and residents-only gyms are left out. The ticks are saved as `kinds`.

**Showing places.** The symbol beside each category puts it on the map (saved with your settings). Many places in view draw as dots, a few as symbols, and names appear up close. Rail also draws Metro's lines and stations, and buses draw as streets, thicker where they come more often, with single stops only up close; both come from `web/data/transit.json`. Symbols and colours are the `MARKS` list at the top of `web/app.js`.

**Street homelessness** is drawn as gray and black dots and takes points off the score: the user's weight (0 to 100, default 100) times how much is near.

- *Near* means within the user's distance (10 m to ¼ mile, default 200 m). A sighting counts 1 beside you and fades in a straight line to 0 at that distance. Sightings within reach of the same spot add up.
- The sum is divided by the average of the worst 25 squares on the map at that distance, which are in Skid Row, so the result runs from 0 to 1. `curve` in `web/app.js` then bends it: a few sightings take little of the weight, many take nearly all (at 200 m: Hollywood and Highland 7%, MacArthur Park 90%, Skid Row 100%). Grid squares use their average, a clicked spot its exact position.
- A place reported to 311 counts `sqrt(days) / 2`: half a counted person for one day of reports, three times that for nine days.
- Unticking it leaves the score alone. Places without data lose nothing, so Long Beach, Glendale and Pasadena look better than they may be, and cities outside LA have the count but no reports.

`pipeline/homeless.py` combines the two sources:

- *Counted*: people, tents or makeshift shelters, and vehicles that looked lived in, from the January 2026 Greater Los Angeles Homeless Count by census tract (LAHSA, published by the [Economic Roundtable](https://economicrt.org/publication/los-angeles-county-homeless-count-data-library/)). The tract is as fine as it gets, so totals are spread along the tract's streets: gray dots are placed at random and local numbers are estimates. People under 25 living outside on their own, Long Beach, Glendale and Pasadena are not in it, and [RAND](https://www.rand.org/pubs/research_reports/RRA4438-1.html) found the official count misses people, most of all in Skid Row.
- *Reported*: how many of the last 90 days had an encampment request in [MyLA311](https://data.lacity.org/City-Infrastructure-Service-Requests/MyLA311-Cases-2026/2cy6-i7zn/about_data) (City of LA only), against the same weeks a year earlier. It shows where people complain, not how many live there.

The city updates its 311 data daily: rerun `homeless.py` alone to refresh it. New years are found by name (`MyLA311 Cases 2027`); a new homeless count needs its file in `COUNT` and its year in `COUNT_YEAR`.

**Colours** are the `RAMPS` list at the top of the map section in `web/app.js`: five stops each for light and dark. New entries appear in the legend's menu; the first is the default.

**Not modelled:** hills, waiting at crossings, safety, rent, and buses run by agencies other than LA Metro.
