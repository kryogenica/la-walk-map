# LA walk map

**Where in Los Angeles could you live and walk to the things you care about?**

This map splits LA into small squares and gives each one a score from 0 to 100. The closer it is, on foot, to groceries, coffee, parks, trains and whatever else matters to you, the higher the score.

### [➜ Open the map](https://kryogenica.github.io/la-walk-map/)

It's free, there's nothing to install, and it works on a phone.

[![The whole map: Los Angeles covered in squares from blue to red, with the list of categories on the right](docs/images/map.jpg)](https://kryogenica.github.io/la-walk-map/)

**Red is good, blue is not.** The red squares have the most of what you picked within a short walk. The black numbers are the best areas for your choices.

## See what's near any spot

Click anywhere on the map. You get that spot's score, the nearest place of each kind and how long the walk takes. The black lines are the actual routes.

![A spot in Los Feliz scoring 68, with black walking routes to a supermarket, a park and a train station, and the walking times listed beside it](docs/images/spot.jpg)

This spot in Los Feliz scores 68. A supermarket is 9 minutes away and the train is 11, but the nearest LA Fitness is a 45-minute walk, so gyms add nothing.

Walks follow real streets and paths, not a straight line, so a freeway or a hillside in the way counts against a place.

## Make it yours

Everyone wants something different, so nearly everything can be changed:

- **Turn things on or off.** Don't care about gyms? Untick them.
- **Decide what matters most.** Each category has a slider for its share of the score.
- **Say how far is too far.** Press **Edit** (or **Choose**) on a category to set how many minutes you'd walk.
- **Set a must-have.** Squares that are too far from it disappear from the map.
- **Add your own places**, such as work or a friend's home. Search by name, paste a Google Maps link, or click the map.
- **Need more room?** Click the title of the legend, at the lower left, to fold it away.
- **See places on the map.** Tap the round symbol beside a category.

Your choices are saved in your own browser. There's no account.

## What it looks at

| | Full points within | No points beyond |
|---|---|---|
| **Supermarkets** | 5 min | 20 min |
| **Busy areas** (streets full of shops, bars and restaurants) | 3 blocks of its edge | 12 blocks |
| **Coffee shops** (average of the nearest 3) | 5 min | 15 min |
| **Gyms** | 10 min | 30 min |
| **Metro rail entrances** | 6 min | 20 min |
| **Frequent bus stops** | 4 min | 12 min |
| **Parks** open to the public | 5 min | 20 min |
| **Trailheads** for hiking | 15 min | 45 min |
| **Street parking** | *scored by how crowded the curb is* | |

These are the starting settings, and each one counts equally until you change it. Street homelessness nearby takes points off, and you can turn that off too.

### Busy areas

The yellow and orange patches are where shops, bars and restaurants cluster, much like the shaded areas on Google Maps. Living inside one or up to 3 blocks away gets full points. After that the points fade, down to none at 12 blocks.

![Central LA with busy streets such as Melrose, Rodeo Drive and Hollywood shaded in yellow and orange](docs/images/busy.jpg)

### Street parking

How hard is it to park on the street? The map compares the legal curb spaces nearby with the cars likely to want them. Here red means easy and blue means hard: Koreatown and Hollywood are tough, Hancock Park is easy.

![Street parking around central LA: blue in Koreatown and Hollywood, red in Hancock Park and the hills, blank in Beverly Hills and West Hollywood](docs/images/parking.jpg)

It's an estimate, for the City of LA only. Blank areas have no estimate. Always read the signs.

### Gyms, by brand

Pick only the gyms you'd actually join, from budget chains to independent ones.

<img src="docs/images/gyms.jpg" width="380" alt="The gym list with tick boxes grouped into budget, mid-range, premium and independent">

### Street homelessness

Gray dots are from the official count in January 2026. Black dots are encampments reported to the city in the last 90 days. You choose how much this matters and from how far away.

![Venice with gray and black dots, and darker shading where many are close together](docs/images/homeless.jpg)

Gray dots show roughly how many people there are in an area, not exactly where anyone is. Reports show where people complain, not how many live there.

## On your phone

<img src="docs/images/phone.jpg" width="300" alt="The map on a phone, with the categories below it">

## Good to know

- **It's a starting point, not the last word.** Visit a place before you decide to live there.
- **Some listings are out of date.** A shop may have closed or moved.
- **It doesn't know about** hills, waiting at crossings, rent or safety.
- **Some cities have less data.** Street parking and encampment reports cover only the City of LA. Long Beach, Glendale and Pasadena aren't in the homeless count, so they can look better than they should.

## Where the information comes from

Streets and places: [Overture Maps](https://overturemaps.org/), including data © OpenStreetMap contributors. Trains and buses: LA Metro. Parks: the California Protected Areas Database ([CPAD](https://www.calands.org), December 2025) and CAL FIRE (CC BY 4.0). Homeless count: LAHSA, through the [Economic Roundtable](https://economicrt.org/publication/los-angeles-county-homeless-count-data-library/). Encampment reports, curbs, meters and parking tickets: the City of Los Angeles. Car ownership: U.S. Census Bureau.

## For developers

The app is plain JavaScript in `web/`, with no build step. The scripts in `pipeline/` rebuild its data. To run it on your own computer:

```
git clone https://github.com/kryogenica/la-walk-map.git
cd la-walk-map/web
python3 -m http.server
```

Then open http://localhost:8000. How every score is worked out, how it was checked and how to rebuild the data are in the [technical notes](docs/how-it-works.md).
