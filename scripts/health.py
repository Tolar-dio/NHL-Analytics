"""Is the site what a visitor should see? Run every day after the morning writer (.github/workflows/health.yml).

A failed check fails the run, and GitHub emails the owner. Added Dec 23, 2026: an API key had stopped working in
November and the column, deep dives, news takes and trade notes went quiet for five weeks while every run stayed green.
"""
import datetime as dt
import glob
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from write_features import existing  # noqa: E402
from write_stories import SEASON  # noqa: E402

SITE = os.environ.get("SITE_URL", "https://readtheice.app")
now = dt.datetime.now(dt.timezone.utc)
bad, ok = [], []


def get(path):
    req = urllib.request.Request(f"{SITE}/{path}", headers={"User-Agent": "readtheice.app health check", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read()


def check(name, fn):
    try:
        problem = fn()
    except Exception as e:
        problem = f"{type(e).__name__}: {e}"
    (bad if problem else ok).append(f"{name}: {problem or 'ok'}")


def hours(iso):
    return (now - dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))).total_seconds() / 3600


def local(path):
    with open(os.path.join(ROOT, path)) as f:
        return json.load(f)


def fresh():
    h = hours(json.loads(get("data/meta.json"))["updated_utc"])
    return f"last rebuilt {h:.0f} hours ago" if h > 20 else None


def queue():
    q = json.loads(get("data/writer/queue.json"))
    return f"{len(q['errors'])} fact sheets failed, first {q['errors'][0]}" if q.get("errors") else None


def recaps():
    idx = json.loads(get("data/games/index.json"))
    last = max(g["date"] for g in idx)
    ids = [g["id"] for g in idx if g["date"] == last]
    miss = [i for i in ids if not os.path.exists(os.path.join(ROOT, "data", "stories", SEASON, "recaps", f"{i}.json"))]
    return f"{len(miss)} of {len(ids)} recaps missing for {last}" if len(miss) > len(ids) / 3 else None


def column():
    ds = [f["date"] for f in existing() if f["kind"] == "column"]
    age = (now.date() - dt.date.fromisoformat(max(ds))).days if ds else 999
    return f"newest weekly column is {age} days old" if age > 9 else None


def news():
    n = local("data/news/index.json")
    if n.get("updated") and hours(n["updated"]) > 5:
        return f"news last gathered {hours(n['updated']):.0f} hours ago"
    st = [s for s in n.get("stories", []) if 18 < hours(s.get("latest") or s.get("published")) < 60 and s.get("players")]
    have = [s for s in st if any(os.path.exists(os.path.join(ROOT, "data", "news", f"{i}.json")) for i in s.get("ids") or [s["id"]])]
    if len(st) >= 2 and not have:
        return f"none of the last {len(st)} stories has a take"
    lost = [m["id"] for m in n.get("moves", []) if not m.get("take") and os.path.exists(os.path.join(ROOT, "data", "news", "moves", f"{m['id']}.json"))
            and hours(local(f"data/news/moves/{m['id']}.json")["written"]) > 5]
    if lost:
        return f"{len(lost)} notes on moves are written but not on the site"
    files = glob.glob(os.path.join(ROOT, "data", "news", "*.json"))
    return None if files else "no news files"


def pages():
    out = []
    for p in ("", "app.js", "style.css", "sw.js", "robots.txt", "sitemap.xml", "data/tonight.json", "data/skaters.json", "data/pulse.json",
              "data/features.json", "go/player/8478402.html"):
        try:
            if len(get(p)) < 50:
                out.append(f"{p or 'home'} is empty")
        except Exception as e:
            out.append(f"{p or 'home'}: {e}")
    return "; ".join(out) or None


if __name__ == "__main__":
    for name, fn in (("Rebuilt today", fresh), ("Writer's queue", queue), ("Last night's recaps", recaps), ("Weekly column", column),
                     ("News takes", news), ("Pages load", pages)):
        check(name, fn)
    print("\n".join(ok))
    for b in bad:
        print(f"::error::{b}")
    sys.exit(1 if bad else 0)
