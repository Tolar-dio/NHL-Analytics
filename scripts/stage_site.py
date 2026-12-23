"""Stage the public files in _site/ for GitHub Pages (run by the nightly workflow after the build).

Copies the page, its scripts and the built data (never config.json or the Python sources), stamps every script and
stylesheet address with a version so a browser can't mix yesterday's code with today's, and writes the pages other
sites read: go/<kind>/<id>.html (title and description for link previews, then on to the real page) and sitemap.xml.
"""
import glob
import hashlib
import html
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE, OUT = os.path.join(ROOT, "site"), os.path.join(ROOT, "_site")
BASE = "https://readtheice.app"
PRIVATE = ("fantasy.json", "shots.json")   # the roster in the clear; the writers' 1.3 MB shot file


def load(name, default):
    try:
        with open(os.path.join(SITE, "data", name)) as f:
            return json.load(f)
    except Exception:
        return default


def stage():
    shutil.rmtree(OUT, ignore_errors=True)
    os.makedirs(OUT)
    files = ["index.html", "404.html", "robots.txt", "style.css", "og.png", "manifest.webmanifest"]
    files += [os.path.basename(p) for p in glob.glob(os.path.join(SITE, "*.js"))]
    for f in files:
        shutil.copy(os.path.join(SITE, f), OUT)
    for d in ("icons", "fonts", "data"):
        shutil.copytree(os.path.join(SITE, d), os.path.join(OUT, d))
    for f in PRIVATE:
        if os.path.exists(os.path.join(OUT, "data", f)):
            os.remove(os.path.join(OUT, "data", f))
    code = [os.path.join(OUT, f) for f in sorted(files) if f.endswith((".js", ".css"))]
    v = hashlib.sha256(b"".join(open(p, "rb").read() for p in code)).hexdigest()[:10]
    p = os.path.join(OUT, "index.html")
    s = open(p).read()
    s, n = re.subn(r'((?:src|href)="[a-z]+\.(?:js|css))"', rf'\1?v={v}"', s)
    open(p, "w").write(s)
    sw = os.path.join(OUT, "sw.js")
    t = open(sw).read().replace("__V__", v)
    open(sw, "w").write(t)
    print(f"staged {len(files)} files, version {v} on {n} addresses")


def go(kind, ident, target, title, desc):
    d = os.path.join(OUT, "go", kind)
    os.makedirs(d, exist_ok=True)
    e = lambda x: html.escape(str(x), quote=True)
    with open(os.path.join(d, f"{ident}.html"), "w") as f:
        f.write(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)} | Read the Ice</title><meta name="description" content="{e(desc)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Read the Ice"><meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{BASE}/go/{kind}/{ident}.html">
<meta property="og:image" content="{BASE}/og.png"><meta name="twitter:card" content="summary_large_image">
<script>location.replace("/#{target}")</script></head><body><h1>{e(title)}</h1><p>{e(desc)}</p><p><a href="/#{target}">Open on Read the Ice</a></p></body></html>""")


def share_pages():
    n = 0
    src = open(os.path.join(SITE, "app.js")).read()
    names = dict(re.findall(r'\b([A-Z]{3}): "([^"]+)"', src[src.index("TEAM_NAME"):][:2500]))   # the site's own list
    for x in load("skaters.json", []):
        go("player", x["id"], f"players/{x['id']}", f"{x['name']}, {x['team']}",
           f"{int(x['g'])} goals and {int(x['a'])} assists in {int(x['gp'])} games, on {x['ixg']:.1f} expected goals. His chances, his shot map, how he plays and what we expect next.")
        n += 1
    for x in load("goalies.json", []):
        g = x.get("gsax")
        more = f", {abs(g):.1f} goals {'saved above' if g >= 0 else 'below'} expected" if g is not None else ""
        go("goalie", x["id"], f"goalie/{x['id']}", f"{x['name']}, {x['team']}", f"{x['gp']} games{more}. Save rates by shot danger, start log and form.")
        n += 1
    for t, name in names.items():
        go("team", t, f"teams/{t}", f"{name}", "Expected goals, lines, special teams, who's out and who's filling in.")
        n += 1
    for g in load(os.path.join("games", "index.json"), []):
        tail = f" ({g['end']})" if g.get("end") and g["end"] != "REG" else ""
        go("game", g["id"], f"game/{g['id']}", f"{g['away']} {g['a']}, {g['home']} {g['h']}{tail}", g.get("blurb") or "Every shot, who deserved it, and a replay of every goal.")
        n += 1
        go("preview", g["id"], f"game/{g['id']}", f"{g['away']} {g['a']}, {g['home']} {g['h']}{tail}", g.get("blurb") or "How it went, shot by shot.")   # a shared preview outlives its game
    ton = load("tonight.json", {})
    for g in ton.get("games", []):
        go("preview", g["id"], f"preview/{g['id']}", f"{names.get(g['away'], g['away'])} at {names.get(g['home'], g['home'])}: preview",
           f"We expect {g['away_xg']:.1f} goals for {g['away']} and {g['home_xg']:.1f} for {g['home']}. Goalies, lines, who scores and the stories to watch.")
        n += 1
    feats = load("features.json", [])
    for f in feats:
        go("feature", f["slug"], f"feature/{f['slug']}", f["title"], f.get("dek") or "From Read the Ice.")
        n += 1
    urls = [f"{BASE}/"] + [f"{BASE}/go/feature/{f['slug']}.html" for f in feats]
    with open(os.path.join(OUT, "sitemap.xml"), "w") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                + "".join(f"<url><loc>{html.escape(u)}</loc></url>\n" for u in urls) + "</urlset>\n")
    print(f"{n} link-preview pages, {len(urls)} addresses in the sitemap")


if __name__ == "__main__":
    stage()
    share_pages()
