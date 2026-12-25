"""Which of the listings called coffee shops are one: the map data also gives that label to banks, cinemas, suppliers, restaurants and boba shops.

The rule is somewhere you can walk in and buy a coffee as the main thing. Bakery cafes with an espresso bar (Paris Baguette, 85C, Panera) stay, and so does
anything there is no evidence against. Out are the names in coffee_reviews.csv, each with its reason, and names that say plainly they sell something else."""
import csv, os, re
from collections import Counter

COFFEE = re.compile(r"coffee|caf[eéè]|caff|espresso|roast|brew|k[ao]ff?ee|koff|kopi|java|latte|mocha|bean", re.I)
OTHER = [("tea, boba or mushroom drinks", r"\bboba|boba\b|bubble tea|\btea\b|tea ?house|sharetea|tapioca|matcha"), ("juice, smoothies or fruit", r"juice bar|\bjuice$|\bjuice n\b|acai|smoothie"),
         ("dessert", r"ice cream|gelato|frozen yogurt|creamery"), ("bakery, bagels or doughnuts", r"do(ugh)?nuts?\b|bagels?\b|\bbakery$"),
         ("not a coffee shop: other business", r"\bbank\b|parking|cinema|theat(er|re)\b|baggage|optometr|eye care|dental|insurance|salon\b|apartments?\b"), ("restaurant or fast food", r"mcdonald|\bihop\b|taco|pizza|burger|sushi|ristorante")]
BRANDS = {"starbucks.com": "Starbucks", "dutchbros.com": "Dutch Bros Coffee", "coffeebean.com": "The Coffee Bean & Tea Leaf"}      # chains whose branches are listed under a street name
KEEP = re.compile(r"^(dunkin|joe (&|and) the juice)", re.I)
SMALL = {"the", "coffee", "coffees", "cafe", "café", "company", "co", "shop", "of", "house", "coffeehouse", "tea", "leaf", "and", "roasters", "roaster", "roasting", "roastery", "bar", "llc", "inc", "lounge"}

def shops(listings, near):
    """listings: dicts with n, addr, web, lat, lon, best first. near(a, b): metres between two."""
    out = {}
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "coffee_reviews.csv"), newline="") as f:
        for r in csv.DictReader(f): out.setdefault(r["name"], []).append((r["address"], r["reason"]))
    kept, why, gone = [], Counter(), []
    key = lambda n: " ".join(w for w in re.findall(r"\w+", re.sub(r"[\u2019'\u00ae]", "", n.lower())) if w not in SMALL)
    for p in listings:
        n = p["n"]; reason = next((r for a, r in out.get(n, []) if a in p["addr"]), None)
        if not reason:
            brand = next((b for d, b in BRANDS.items() if re.search(rf"(^|[/.]){re.escape(d)}", p["web"])), None)
            if brand and not re.search("starbucks|dutch bros|coffee bean", n, re.I): p = {**p, "n": brand}; n = brand
            if not COFFEE.search(n) and not KEEP.search(n): reason = next((r for r, w in OTHER if re.search(w, n, re.I)), None)
        if not reason:
            k = key(n); reason = "same shop listed twice" if k and any(k == key(q["n"]) and near(p, q) < 40 for q in kept if abs(q["lat"] - p["lat"]) < .001) else None
        if reason: why[reason] += 1; gone.append((n, reason))
        else: kept.append(p)
    for r, k in why.most_common(): print(f"  {k:4d}  {r}")
    return kept, gone
