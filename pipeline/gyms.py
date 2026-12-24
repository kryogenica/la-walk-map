"""Gyms by brand and kind, called by places.py

Writes sets/gyms.csv: kind,name,lat,lon,count. The kinds and their labels are GYMS in web/app.js.
Only listings with a source that is still being updated count: the old directories in the mix keep gyms for years after they close.
"""
import csv, re, sys
from collections import Counter, defaultdict
import duckdb, numpy as np, shapely
from graph import W, S, E, N, MX, MY

LIVE = {"meta", "DAC", "AllThePlaces", "Uberall"}                 # business pages and the chains' own store lists
# kind, listing name, website: either is enough. Earlier ones win where two share an address, as when EōS took over Gold's
BRANDS = [("la-fitness", r"la fitness\b", r"//(www\.)?lafitness\.com"), ("planet", r"planet fitness", r"planetfitness\.com"), ("crunch", r"crunch fitness", r"//(www\.)?crunch\.com"),
    ("eos", r"e[oōö]s fitness", r"eosfitness\.com"), ("chuze", r"chuze", r"chuzefitness\.com"), ("fitness19", r"fitness 19\b", r"fit(ness)?19\.com"), ("esporta", r"esporta", r"esportafitness\.com"),
    ("24hour", r"(magic johnson )?24[- ]?hour fitness", r"24hourfitness\.com"), ("equinox", r"equinox( |$)(?!equest)", r"equinox\.com/clubs"), ("johnreed", r"john reed", r"johnreed\.fitness"),
    ("clubstudio", r"club studio", r"clubstudiofitness\.com"), ("bay", r"(the )?bay club", r"bayclubs\.com"), ("golds", r"gold.?s gym", r"goldsgym\.com"), ("anytime", r"anytime fitness", r"anytimefitness\.com"),
    ("ufc", r"ufc gym", r"ufcgym\.com"), ("ymca", r".*\by\.?m\.?c\.?a\b", r"ymca(la)?\.org|lbymca"),
    ("orangetheory", r"orange ?theory", r"orangetheory"), ("f45", r"f45", r"f45training"), ("barrys", r"barry.?s( |$)(?!tick)", r"barrys\.com"), ("crossfit", r".*crossfit", r"crossfit"),
    ("clubpilates", r"club pilates", r"clubpilates\.com"), ("purebarre", r"pure barre", r"purebarre\.com"), ("corepower", r"core ?power yoga", r"corepoweryoga"), ("solidcore", r"\[?solidcore", r"solidcore\.co"),
    ("cycling", r"soul ?cycle|cycle ?bar|cycle house|row house", r"soul-cycle|cyclebar\.com"), ("boxing", r"rumble|title boxing|9 ?round|box union|boxunion|i ?love ?kickboxing", r"rumbleboxing|titleboxingclub|9round"),
    ("blink", r"blink fitness", r"blinkfitness"), ("snap", r"snap fitness", r"snapfitness"), ("powerhouse", r".*powerhouse gym", r"powerhousegym"), ("worldgym", r"world gym", r"worldgym\.com"), ("curves", r"curves\b", r"curves\.com"),
    ("independent", r"usa fitness|speakeasy fitness|the yard gym|workout anytime|burn boot camp|coreology", r"speakeasyfitness|coreology")]
LABEL = {"la-fitness": "LA Fitness", "planet": "Planet Fitness", "crunch": "Crunch Fitness", "eos": "EōS Fitness", "chuze": "Chuze Fitness", "fitness19": "Fitness 19", "esporta": "Esporta Fitness", "24hour": "24 Hour Fitness",
    "equinox": "Equinox", "johnreed": "John Reed Fitness", "clubstudio": "Club Studio", "bay": "Bay Club", "golds": "Gold's Gym", "anytime": "Anytime Fitness", "ufc": "UFC Gym", "orangetheory": "Orangetheory", "f45": "F45",
    "barrys": "Barry's", "clubpilates": "Club Pilates", "purebarre": "Pure Barre", "corepower": "CorePower Yoga", "solidcore": "[solidcore]", "blink": "Blink Fitness", "snap": "Snap Fitness", "powerhouse": "Powerhouse Gym", "worldgym": "World Gym", "curves": "Curves"}
STUDIO = {"yoga_studio", "pilates_studio", "barre_class", "boot_camp", "boxing_class", "boxing_gym", "cycling_class", "cycle_studio", "kickboxing_club"}
NOT = re.compile(r"""\bkids?\b|kidnast|child|toddler|\bmy gym\b|we rock the|tumbl|gymnastic|cheer|\bdance|baseball|softball|volleyball|soccer|basketball|hockey|tennis|golf|swim|\bpool\b|stables|equest|skat|rehab|physical therap|chiropr|rolfing|massage|
 armenian center|town hall|school|academy of music|recreation and comm|promenade\b|osteostrong|spa\b|salon|nutrition|supplement|equipment|repair|apparel|clothing|photo|sound\b|studios? rental|models|talent|church|chabad|preschool|teen center|early child|corporate|office|enrollment|association|foundation|stadium|field\b|station\b|trail\b|
 stretch ?lab|cryo|recovery|zumba|\bposters?\b|street workout|chargers|tan\b""".replace("\n ", ""), re.I)
CLOSED_DOOR = re.compile(r"""hotel|hilton|marriott|hyatt|sheraton|westin|fairmont|ritz|crowne plaza|four points|homewood|suites|\binn\b|resort|apartment|residen|condo|\bvilla\b|towers?\b|gardens|onyx|avalon|jefferson at|marina city|redwood|visconti|
 orsini|catalina|university|college|\busc\b|\bucla\b|csu|caltech|high school|campus|student|employee|corporate|chevron|symantec|legalzoom|getty|raytheon|boeing|google|survios|naval|air force|military|police|^gym$|^the gym$|^fitness (center|room)$|^gym (at|@)|\bgym @|fitness center at|the gym (at|@)|clubhouse|hoa\b""".replace("\n ", ""), re.I)
PRIVATE = re.compile(r"personal train|private|trainer|training studio|1[- ]on[- ]1|one on one|dogpound|dog pound|ultimate performance|fitness together|strength shoppe|inform fitness|coaching|\bpt\b|by appointment|\bfitness by\b|\bbody by\b|the training (room|loft|lab)", re.I)
CLASS = re.compile(r"pilates|yoga|barre|bar method|pop physique|cycl|\bspin|lagree|boxing|kickbox|megaformer|b[uü]nda|boot ?camp|hiit", re.I)
FIGHT = re.compile(r"karate|kung ?fu|judo|jiu|jitsu|hapkido|taekwondo|tae kwon|aikido|martial|muay|wrestl|capoeira|fenc|surf|chess|dunk|adventure park|parkour|freerun|archery|climb", re.I)
GYMMY = re.compile(r"gym|fitness|\bfit\b|fit$|strength|barbell|muscle|iron|athletic|weightlift|powerlift|workout|health club|training|performance|bodybuild|lift", re.I)
xy = lambda lon, lat: ((lon - W) * MX, (lat - S) * MY); norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())

def tidy(a):
    a = re.sub(r"\s+", " ", a.split(",")[0]).strip(); a = a.title() if a.isupper() else a
    return re.sub(r"(\d)(Th|St|Nd|Rd)\b", lambda m: m[1] + m[2].lower(), a)

def door(a):                                             # street number and first word of the street, to spot two names at one address
    m = re.match(r"(\d+)\w?\s+(?:(?:n|s|e|w|north|south|east|west)\.? +)?(\w+)", a.replace("LA Fitness, ", ""), re.I); return m and (m[1] + m[2]).lower()

def gyms(raw, la):
    """la is the LA Fitness list places.py has made; those that closed or changed hands are dropped here."""
    R = duckdb.connect().sql(f"""select names.primary, geometry, basic_category, taxonomy."primary", confidence, coalesce(addresses[1].freeform,''), coalesce(websites[1],''), sources from '{raw}/place.parquet'
        where names.primary is not null and coalesce(operating_status,'open')='open' and confidence >= .7
        and basic_category in ('gym','fitness_studio','sport_or_fitness_facility','sport_or_recreation_club','community_center') order by confidence desc, id""").fetchall()
    g = shapely.get_coordinates(shapely.from_wkb([bytes(r[1]) for r in R])); year = max(str(s["update_time"])[:4] for r in R for s in r[7]); out, why = defaultdict(list), Counter()
    
    fresh = lambda src, sets=LIVE: any(q["dataset"] in sets and str(q["update_time"])[:4] == year for q in src)
    rank = {k: i for i, (k, *_) in enumerate(BRANDS)}; taken = []; doors = defaultdict(list)
    def put(kind, name, lon, lat, addr, same):
        x, y = xy(lon, lat); d = door(addr); num = d and re.match(r"\d+", d)[0] or addr
        if any(k == kind and np.hypot(x - a, y - b) < (2000 if kind in LABEL and num == q else same) for a, b, k, q in taken): why["same place listed twice"] += 1; return
        hit = [k for a, b, k in doors[d] if np.hypot(x - a, y - b) < 800 and (k == kind or rank.get(kind, 99) < rank["ymca"])] if d else []
        if hit: why["same place listed twice" if hit[0] == kind else f"{kind}: address is now {hit[0]}"] += 1; return
        taken.append((x, y, kind, num)); doors[d].append((x, y, kind)); out[kind].append((name, lat, lon, addr))
    chain, rest, own = [], [], []
    for r, (lon, lat) in zip(R, g):
        n, _, bc, tax, cf, addr, web, src = r; n = n.strip(); live = fresh(src) or cf >= .9 and fresh(src, {"BrightQuery"})
        kind = next((k for k, name, site in BRANDS if re.match(name, n, re.I)), None) or next((k for k, name, site in BRANDS if re.search(site, web, re.I) and k != "crossfit"), None)
        if kind == "golds" and "eosfitness" in web: kind = "eos"
        if kind == "la-fitness" or n.isupper() and "lafitness.com" in web: own.append((*xy(lon, lat), fresh(src, {"AllThePlaces"}), live)); continue
        if NOT.search(n) or not (W < lon < E and S < lat < N): why["not a gym"] += 1; continue
        if not live: why["no live source" + (" (chains)" if kind else "")] += 1; continue
        if not re.match(r"\d", addr): why["no street address"] += 1; continue
        (chain if kind else rest).append((n, kind, tax, bc, cf, addr, web, lon, lat))
    others = {door(c[5]): xy(c[7], c[8]) for c in chain if rank[c[1]] < rank["ymca"] and c[1] != "esporta"}
    for n, a, b in la:                                   # the chain's own store list settles it; otherwise a live listing and nobody else at that address
        x, y = xy(b, a); mine = [o for o in own if np.hypot(o[0] - x, o[1] - y) < 250]; o = others.get(door(n))
        if any(m[2] for m in mine) or any(m[3] for m in mine) and not (o and np.hypot(o[0] - x, o[1] - y) < 800): put("la-fitness", n, b, a, n[12:], 0)
        else: print("  closed or changed hands:", n)
    for n, kind, tax, bc, cf, addr, web, lon, lat in sorted(chain, key=lambda r: rank[r[1]]):
        if bc == "community_center" and kind != "ymca": continue
        put(kind, f"{LABEL[kind]}, {tidy(addr)}" if kind in LABEL else f"{n}, {tidy(addr)}", lon, lat, addr, 60 if kind == "crossfit" else 400)
    seen = defaultdict(list)
    for n, _, tax, bc, cf, addr, web, lon, lat in rest:
        if bc == "community_center" or bc == "sport_or_recreation_club" and tax not in STUDIO: continue
        if tax == "gym" and CLOSED_DOOR.search(n): why["hotel, office, campus or residents only"] += 1; continue
        elif FIGHT.search(n) and not re.search("gym|fitness", n, re.I): why["martial arts and other sports"] += 1; continue
        elif tax in STUDIO or tax == "gym" and CLASS.search(n): kind = "studio"
        elif (tax == "fitness_trainer" and GYMMY.search(n)) or PRIVATE.search(n): kind = "private"
        elif tax == "gym" and (GYMMY.search(n) or GYMMY.search(web.split("?")[0].split("//")[-1])): kind = "independent"
        else: why["not clearly a gym"] += 1; continue
        x, y = xy(lon, lat); key = norm(n)[:9], norm(re.split(r",|#| ste| suite| unit", addr, flags=re.I)[0])
        if any(np.hypot(x - a, y - b) < 400 for a, b in seen[key[0]]) or key[1] in seen and any(np.hypot(x - a, y - b) < 150 and k == kind for a, b, k in seen[key[1]]): why["same place listed twice"] += 1; continue
        seen[key[0]].append((x, y)); seen[key[1]].append((x, y, kind)); put(kind, n, lon, lat, addr, 0)
    print("gyms", {k: len(v) for k, v in out.items()}); print("  left out", dict(why.most_common(14)))
    return out

def save(out, folder):
    with open(f"{folder}/sets/gyms.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["kind", "name", "lat", "lon", "count"])
        for k, v in out.items(): w.writerows([k, n, f"{a:.5f}", f"{b:.5f}", 1] for n, a, b, _ in v)
