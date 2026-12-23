"""Build the JSON the dashboard reads (site/data/*.json).

Run after the nightly pull and analysis steps:
    python analysis/player_flags.py
    python analysis/onice.py
    python analysis/props_data.py 20252026   (once; cheap to repeat)
    python analysis/props_data.py 20262027
    python site/build.py [--date YYYY-MM-DD]

Everything here is derived from public NHL data and MoneyPuck shot data
(credit MoneyPuck.com). No paid or private data goes into this public site.
"""
import argparse, base64, datetime as dt, glob, gzip, hashlib, json, os, re, sys, urllib.request
from zoneinfo import ZoneInfo
import numpy as np
import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "analysis"))
import models as M  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

SITE = os.path.join(ROOT, "site")
OUTD = os.path.join(SITE, "data")
CUR, PREV = M.CUR, M.PREV
TBL = lambda s, f: os.path.join(ROOT, "data", "tables", s, f)
AN = os.path.join(ROOT, "analysis", "output")
HEADERS = {"User-Agent": "nhl-analytics-personal-research/1.0"}


def r(x, n=2):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), n)


FANTASY_SALT = hashlib.sha256(b"ice-sheet-fantasy-v1").digest()[:16]   # fixed, so a browser that unlocked once stays unlocked
FANTASY_ITER = 600_000


def write_fantasy(payload):
    """The My team page is never published in the clear. With FANTASY_PASSWORD set (a GitHub secret) it is
    AES-GCM encrypted under a PBKDF2 key and the browser decrypts it after the password is typed; without the
    secret nothing is written at all, so a missing secret can't leak the page."""
    for stale in ("fantasy.json", "fantasy.lock.json"):
        if os.path.exists(os.path.join(OUTD, stale)):
            os.remove(os.path.join(OUTD, stale))
    pw = os.environ.get("FANTASY_PASSWORD", "").strip()
    if not pw:
        print("  fantasy: no FANTASY_PASSWORD set, My team page not published")
        return
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=FANTASY_SALT, iterations=FANTASY_ITER).derive(pw.encode())
    iv = os.urandom(12)
    ct = AESGCM(key).encrypt(iv, json.dumps(payload, separators=(",", ":")).encode(), None)
    b64 = lambda b: base64.b64encode(b).decode()
    dump("fantasy.lock.json", dict(v=1, iter=FANTASY_ITER, salt=b64(FANTASY_SALT), iv=b64(iv), ct=b64(ct)))


def dump(name, obj):
    os.makedirs(OUTD, exist_ok=True)
    with open(os.path.join(OUTD, name), "w") as f:
        json.dump(obj, f, separators=(",", ":"), allow_nan=False)
    print(f"  {name}: {os.path.getsize(os.path.join(OUTD, name)) / 1024:.0f} KB")


def clean(v):
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating, float)):
        return None if np.isnan(v) else round(float(v), 3)
    return v


def records(df, cols):
    return [{c: clean(v) for c, v in zip(cols, row)} for row in df[cols].itertuples(index=False, name=None)]


# ------------------------------------------------------------------ expected lineups

def check_lineup_teams(lu, last_team, rost, names):
    """Last line of defense: every priced skater belongs to exactly one team, and it is his current one.

    Current team = the ESPN roster that lists him when rosters loaded, else the team of his latest game.
    A player listed for a team he is not on (or for two teams) is dropped from the wrong pool and from that
    team's strength, with a ::warning:: in the run log, so a stale source can't put a traded player back on
    his old team's prices or storylines.
    """
    on_team = {}
    for t, ids in rost.items():
        for i in ids or ():
            on_team.setdefault(i, set()).add(t)
    seen = {}
    for team, pool in lu["pool"].items():
        for i in list(pool):
            if i in on_team:
                cur = on_team[i]
            else:
                cur = {last_team[i]} if i in last_team else None
            bad = None
            if rost.get(team) and cur is not None and team not in cur:
                bad = f"on {'/'.join(sorted(cur))}'s roster or games, not {team}'s"
            elif i in seen and seen[i] != team:
                bad = f"already priced for {seen[i]}"
            if bad:
                print(f"::warning::lineup check: dropped {names.get(i, i)} ({i}) from {team}: {bad}")
                del pool[i]
                if lu["extra"].get(i) == team:
                    del lu["extra"][i]
                if team in lu["strength"]:
                    lu["strength"][team] = [x for x in lu["strength"][team] if x != i]
                lu["returning"] = [r for r in lu["returning"] if not (r["id"] == i and r["team"] == team)]
            else:
                seen[i] = team
    return lu


def expected_lineups(teams, pgc, prev_pg, gg_cur, gg_prev, names, today):
    """Who to price tonight, per team, and which goalies start.

    Pool: everyone who dressed in any of the team's last three games, minus players ESPN lists Out, on IR
    or suspended, plus players coming back (Out/IR in the last three weeks and since cleared, or day-to-day
    without a recent game). Each gets a lineup tag: "last" (dressed last game), "recent" (missed the last
    game or more) or "returning". Prices are conditional on playing, like a sportsbook prop.
    Team strength uses last game's lineup minus the injured plus the returning.
    Without ESPN's report it falls back to last game's lineup, as before.
    """
    sys.path.insert(0, os.path.join(ROOT, "scripts"))
    import espn
    lu = dict(pool={}, strength={}, extra={}, out=set(), inj={}, probable={}, returning=[], source="last game's lineup (ESPN unavailable)")
    cols = ["player_id", "team", "pos", "date"]
    sk = pd.concat([prev_pg[cols], pgc[cols]]).sort_values("date").groupby("player_id").last()
    gl = pd.concat([gg_prev[["player_id", "team", "date"]], gg_cur[["player_id", "team", "date"]]]).sort_values("date").groupby("player_id").last()
    idx = {}
    for i, row in sk.iterrows():
        idx.setdefault(espn.bare(names.get(i, "")), []).append((int(i), row.team, row.pos))
    for i, row in gl.iterrows():
        idx.setdefault(espn.bare(names.get(i, "")), []).append((int(i), row.team, "G"))

    def match(name, team, pos):
        c = idx.get(espn.bare(name), [])
        for f in (lambda x: x[1] == team and x[2] == pos, lambda x: x[1] == team, lambda x: x[2] == pos):
            m = {x[0] for x in c if f(x)}
            if len(m) == 1:
                return m.pop()
        return None

    ok = False
    try:
        cur_inj = espn.injuries()
        hist = espn.update_history(cur_inj, write=False)   # the news job owns data/injuries
        back = espn.returning(hist, cur_inj)
        ok = True
    except Exception as e:
        print(f"  ESPN injury report unavailable ({e!r}); pricing last game's lineups")
        cur_inj, back = [], []
    try:
        for team, nm in espn.probables(today).items():
            gid = match(nm, team, "G")
            if gid:
                lu["probable"][team] = gid
    except Exception as e:
        print(f"  ESPN probable goalies unavailable ({e!r})")

    for x in cur_inj:
        i = match(x["name"], x["team"], x["pos"])
        if i:   # status, injury type and ESPN's expected return, for the storylines (site/narrative.py)
            lu["inj"][i] = dict(team=x["team"], status=x["status"], out=x["out"], kind=x.get("kind"), back=x["back"])
        if i and x["out"]:
            lu["out"].add(i)
    ret = {}
    for x in back:
        i = match(x["name"], x["team"], x["pos"])
        if i and x["pos"] != "G":
            ret[i] = (x["team"], f"Back from injury: {x['why']}")
    for x in cur_inj:   # day-to-day and no recent game: could be back tonight
        i = match(x["name"], x["team"], x["pos"])
        if i and not x["out"] and x["pos"] != "G" and i not in ret and (not x["back"] or x["back"][:10] <= str(today)):
            ret[i] = (x["team"], "Day-to-day; could return")

    last_team = pgc.sort_values("date").groupby("player_id").team.last()
    last_date = pgc.groupby("player_id").date.max()
    rost = {}
    if ok:
        for team in teams:
            try:
                rost[team] = {i for i in (match(nm, team, pos) for nm, pos in espn.roster(team)) if i}
            except Exception as e:
                print(f"  ESPN roster for {team} unavailable ({e!r})")
    for team in teams:
        tg = pgc[pgc.team == team]
        gids = tg.sort_values("date").game_id.drop_duplicates().tolist()
        if not gids:
            continue
        last1 = set(tg[tg.game_id == gids[-1]].player_id)
        if not ok:
            lu["pool"][team] = {i: ("last", "") for i in sorted(last1)}
            lu["strength"][team] = sorted(last1)
            continue
        last3 = {i for i in tg[tg.game_id.isin(gids[-3:])].player_id if last_team.get(i) == team}
        on = rost.get(team)
        if on:
            last1 &= on              # traded, waived or sent down since
            last3 &= on
        pool = {}
        for i in sorted(last3):
            if i in lu["out"]:
                continue
            if i in last1:
                pool[i] = ("last", "")
            else:
                played = set(tg[tg.player_id == i].game_id)
                missed = len(gids) - 1 - max(gids.index(g) for g in played)
                pool[i] = ("recent", "Missed the last game" if missed == 1 else f"Missed the last {missed} games")
        for i, (t, note) in ret.items():
            if t != team or i in lu["out"] or pool.get(i, ("",))[0] == "last":
                continue
            # ESPN's injury history remembers the team he was hurt or suspended on. A player traded while
            # listed drops off that team's report, which reads as "cleared"; never bring him back to the
            # old team (Dec 1, 2026: Dylan Larkin, traded DET -> MTL on Nov 22, priced for Detroit).
            if on and i not in on:
                print(f"::warning::{names.get(i, i)} cleared from {team}'s injury report but not on its roster; not priced for {team}")
                continue
            if last_team.get(i) not in (None, team):
                print(f"::warning::{names.get(i, i)} cleared from {team}'s injury report but last played for {last_team[i]}; not priced for {team}")
                continue
            pool[i] = ("returning", note)
            lu["extra"][i] = team
        # just traded or claimed: on this roster, last played for someone else in the past ten days
        for i in on or ():
            old = last_team.get(i)
            if old and old != team and i not in lu["out"] and i not in pool and \
                    (today - dt.date.fromisoformat(last_date[i])).days <= 10 and i in sk.index and sk.pos[i] != "G":
                pool[i] = ("returning", f"Just joined from {old}")
        lu["pool"][team] = pool
        lu["strength"][team] = [i for i, (st, _) in pool.items() if st in ("last", "returning")]
        lu["returning"] += [dict(id=i, team=team, name=names.get(i), note=n) for i, (st, n) in pool.items() if st == "returning"]
    check_lineup_teams(lu, last_team, rost, names)
    if ok:
        lu["source"] = "last three games, ESPN injury report"
    n = lambda st: sum(1 for p in lu["pool"].values() for s, _ in p.values() if s == st)
    print(f"  lineups: {n('last')} from last game, {n('recent')} recent, {n('returning')} returning; "
          f"{len(lu['out'])} on ESPN's Out/IR list; {len(lu['probable'])} ESPN probable goalies")
    return lu


ARCHIVE = os.path.join(ROOT, "data", "archive", CUR)


def archive_tonight(day, games, props, lu):
    """Keep each game's pre-game numbers so the live track record can be graded later.

    A game's entry is rewritten on every build until puck drop, then frozen. If the first build that sees
    a game comes after puck drop, the entry is kept but marked pregame=false and left out of grading.
    (data/archive/<season>/<date>.json, committed by the nightly workflow.)
    """
    path = os.path.join(ARCHIVE, f"{day}.json")
    arc = json.load(open(path)) if os.path.exists(path) else dict(date=day, games={})
    now = dt.datetime.now(dt.timezone.utc)
    keep = ["id", "name", "team", "pos", "lineup", "p_goal", "p_1pt", "p_2pts", "p_3pts", "exp_sog", "p_sog2", "p_sog3",
            "p_sog4", "exp_blk", "p_blk1", "p_blk2", "p_blk3", "proj_toi", "g_f", "sleeper"]
    def saves_of(g, side):   # the projected starter's saves numbers (graded only when he starts)
        x = (g.get(side + "_saves") or {}).get("by", {}).get(str(g.get(side + "_goalie")))
        return dict(id=g.get(side + "_goalie"), exp_sa=g[side + "_saves"]["exp_sa"], **x) if x else None
    for g in games:
        gid = str(g["id"])
        start = dt.datetime.fromisoformat(g["start"].replace("Z", "+00:00")) if g.get("start") else None
        pre = start is None or now < start
        if gid in arc["games"] and not pre:
            continue
        arc["games"][gid] = dict(
            built=now.isoformat(timespec="minutes"), pregame=pre, start=g.get("start"), away=g["away"], home=g["home"],
            away_goalie=g["away_goalie"], home_goalie=g["home_goalie"], away_goalie_src=g.get("away_goalie_src"),
            home_goalie_src=g.get("home_goalie_src"), away_xg=g["away_xg"], home_xg=g["home_xg"], total=g["total"],
            o55=g["o55"], o65=g["o65"], lineup_source=lu["source"], market=g.get("market"),
            sleepers=[dict(id=x["id"], kind=x["kind"], p_goal=x["p_goal"], p_1pt=x["p_1pt"]) for x in g.get("sleepers") or []],
            away_saves=saves_of(g, "away"), home_saves=saves_of(g, "home"), sim=g.get("sim"),
            props=[{k: p.get(k) for k in keep} for p in props if p["game"] == g["id"]])
    os.makedirs(ARCHIVE, exist_ok=True)
    with open(path, "w") as f:
        json.dump(arc, f, separators=(",", ":"))


# ------------------------------------------------------------------ NHL EDGE extras

AREA_ORDER = ["Low Slot", "Crease", "L Net Side", "R Net Side", "High Slot", "L Circle", "R Circle", "L Corner",
              "R Corner", "Behind the Net", "Center Point", "L Point", "R Point", "Outside L", "Outside R",
              "Beyond Red Line", "Offensive Neutral Zone"]


def load_edge(season):
    """The tables scripts/fetch_external.py keeps from NHL EDGE (missing files just mean empty extras)."""
    d = os.path.join(ROOT, "data", "external", "edge", season)
    rd = lambda f: pd.read_csv(os.path.join(d, f)) if os.path.exists(os.path.join(d, f)) else pd.DataFrame()
    areas, hard, dist, gareas = rd("shot_areas.csv.gz"), rd("hard_shots.csv.gz"), rd("distance_games.csv.gz"), rd("goalie_areas.csv.gz")
    out = dict(speed={}, game_top={}, miles={}, player={}, goalie_hd={})
    for x in hard.itertuples() if len(hard) else []:
        if pd.isna(x.mph) or pd.isna(x.period):
            continue
        out["speed"][(int(x.game_id), int(x.player_id), int(x.period), str(x.time_in_period))] = round(float(x.mph), 1)
        k = (int(x.player_id), int(x.game_id))
        out["game_top"][k] = max(out["game_top"].get(k, 0), round(float(x.mph), 1))
    for x in dist.itertuples() if len(dist) else []:
        if not pd.isna(x.miles_all):
            out["miles"][(int(x.player_id), int(x.game_id))] = round(float(x.miles_all), 2)
    for pid, grp in areas.groupby("player_id") if len(areas) else []:
        rows = [dict(area=a.area, sog=int(a.sog), g=int(a.goals or 0), sh=r(a.sh_pct, 3), sh_pct=r(a.sh_pctile, 2),
                     sog_pct=r(a.sog_pctile, 2)) for a in grp.itertuples()]
        rows.sort(key=lambda a: (-a["sog"], AREA_ORDER.index(a["area"]) if a["area"] in AREA_ORDER else 99))
        out["player"].setdefault(int(pid), {})["areas"] = rows
    for pid, grp in hard.groupby("player_id") if len(hard) else []:
        top = grp.sort_values("mph", ascending=False).head(3)
        out["player"].setdefault(int(pid), {})["hard"] = [dict(mph=r(h.mph, 1), game=int(h.game_id), date=h.date,
                                                                 period=int(h.period), t=h.time_in_period) for h in top.itertuples()]
    for x in gareas.itertuples() if len(gareas) else []:
        if x.area == "all:high" and not pd.isna(x.save_pct):
            out["goalie_hd"][int(x.goalie_id)] = dict(save_pct=r(x.save_pct, 3), pctile=r(x.save_pct_pctile, 2),
                                                      lg=r(x.league_save_pct, 3))
    print(f"  edge extras: {len(out['player'])} skaters with area/speed data, {len(out['miles'])} player-games with distance, "
          f"{len(out['goalie_hd'])} goalies")
    return out


# ------------------------------------------------------------------ market lines

def american_p(o):
    return 100 / (o + 100) if o > 0 else -o / (-o + 100)


def fetch_market(slate):
    """DraftKings lines the NHL API publishes for today's games (moneyline, total, puck line). Free, live only.
    Returns {game_id: {...}} with the vig removed from each two-way market and the total goals the over
    price implies (the mean that gives that over probability under the same tie rule the model uses)."""
    out = {}
    try:
        req = urllib.request.Request("https://api-web.nhle.com/v1/partner-game/US/now", headers=HEADERS)
        with urllib.request.urlopen(req, timeout=30) as resp:
            js = json.load(resp)
    except Exception as e:
        print(f"  market lines unavailable ({e!r})")
        return out
    ids = {g["id"] for g in slate}
    # once a game starts the feed carries in-game odds (a 3-0 lead reads as -15000), which aren't a pre-game market
    now = dt.datetime.now(dt.timezone.utc)
    started = {g["id"] for g in slate if g.get("start") and dt.datetime.fromisoformat(g["start"].replace("Z", "+00:00")) <= now}
    for g in js.get("games", []):
        if g.get("gameId") not in ids or g.get("gameId") in started:
            continue
        odds = {side: {(o["description"], o.get("qualifier") or ""): o["value"] for o in g[side + "Team"].get("odds", [])}
                for side in ("home", "away")}
        m = dict(book="DraftKings", updated=js.get("lastUpdatedUTC"))
        mh, ma = odds["home"].get(("MONEY_LINE_2_WAY", "")), odds["away"].get(("MONEY_LINE_2_WAY", ""))
        if mh is not None and ma is not None:
            ph, pa = american_p(mh), american_p(ma)
            m.update(ml_home=int(mh), ml_away=int(ma), p_home=round(ph / (ph + pa), 4))
        ov = next(((q, v) for (d, q), v in odds["home"].items() if d == "OVER_UNDER" and q.startswith("O")), None)
        un = next(((q, v) for (d, q), v in odds["away"].items() if d == "OVER_UNDER" and q.startswith("U")), None)
        if ov and un:
            line = float(ov[0][1:])
            po, pu = american_p(ov[1]), american_p(un[1])
            p_over = po / (po + pu)
            m.update(total=line, over=int(ov[1]), under=int(un[1]), p_over=round(p_over, 4))
            # the expected total that makes P(goals > line) = p_over, both teams equal, ties adding a goal
            lo, hi = 3.0, 10.0
            for _ in range(40):
                mid = (lo + hi) / 2
                d = M.total_dist(mid / 2, mid / 2)
                (lo, hi) = (mid, hi) if d[np.arange(len(d)) > line].sum() < p_over else (lo, mid)
            m["implied_total"] = round((lo + hi) / 2, 2)
        out[g["gameId"]] = m
    # games under way keep the last pre-game line the archive froze, if a build saw one
    for g in slate:
        if g["id"] in started and g.get("date"):
            path = os.path.join(ARCHIVE, f"{g['date']}.json")
            a = (json.load(open(path)).get("games", {}) if os.path.exists(path) else {}).get(str(g["id"])) or {}
            if a.get("pregame") and a.get("market"):
                out[g["id"]] = {k: v for k, v in a["market"].items() if not k.startswith("model_")}
    print(f"  market lines: {len(out)} of {len(ids)} games ({len(started)} already started)")
    return out


# ------------------------------------------------------------------ schedule

def fetch_schedule(day):
    """Two schedule weeks starting at `day`. Falls back to SCHEDULE_CACHE (json) offline."""
    games = []
    try:
        for start in (day, day + dt.timedelta(days=7)):
            req = urllib.request.Request(f"https://api-web.nhle.com/v1/schedule/{start}", headers=HEADERS)
            with urllib.request.urlopen(req, timeout=30) as resp:
                js = json.load(resp)
            for wk in js.get("gameWeek", []):
                for g in wk.get("games", []):
                    if g.get("gameType") in (2, 3):
                        games.append({"id": g["id"], "date": wk["date"], "start": g.get("startTimeUTC"),
                                      "away": g["awayTeam"]["abbrev"], "home": g["homeTeam"]["abbrev"],
                                      "state": g.get("gameState")})
    except Exception as e:  # sandbox / offline
        cache = os.environ.get("SCHEDULE_CACHE")
        print(f"  schedule fetch failed ({e!r}); cache={cache}")
        if cache and os.path.exists(cache):
            games = json.load(open(cache))
    seen, out = set(), []
    for g in games:
        if g["id"] not in seen:
            seen.add(g["id"])
            out.append(g)
    return sorted(out, key=lambda g: (g["date"], g["start"] or ""))


# ------------------------------------------------------------------ pieces

def standings(games, tg):
    reg = games[games.game_type == "regular"]
    rows = []
    for _, g in reg.iterrows():
        so = g.decided_in == "SO"
        for team, gf, ga in ((g.home, g.home_score, g.away_score), (g.away, g.away_score, g.home_score)):
            win = gf > ga
            rows.append(dict(team=team, w=int(win), l=int(not win and g.decided_in == "REG"),
                             otl=int(not win and g.decided_in != "REG"),
                             gf=gf - int(so and win), ga=ga - int(so and not win)))
    s = pd.DataFrame(rows).groupby("team").sum()
    s["gp"] = s.w + s.l + s.otl
    s["pts"] = 2 * s.w + s.otl
    t = tg[tg.game_type == "regular"].groupby("team").agg(xgf=("xgf", "sum"), xga=("xga", "sum"), toi=("toi", "sum"))
    s = s.join(t)
    s["xgf60"] = s.xgf / s.toi * 60
    s["xga60"] = s.xga / s.toi * 60
    s["xg_pct"] = 100 * s.xgf / (s.xgf + s.xga)
    s["g_minus_xg"] = s.gf - s.xgf          # finishing luck (+ = scoring above chances)
    s["ga_minus_xga"] = s.ga - s.xga        # goaltending luck (+ = allowing more than chances)
    s["pts_pct"] = s.pts / (2 * s.gp)
    s = s.reset_index().sort_values(["pts", "gp"], ascending=[False, True])
    return records(s, ["team", "gp", "w", "l", "otl", "pts", "pts_pct", "gf", "ga", "xgf", "xga",
                       "xgf60", "xga60", "xg_pct", "g_minus_xg", "ga_minus_xga"])


def goalies(gg, ev, names, prev_gg):
    sog = ev[ev.event.isin(["shot-on-goal", "goal"]) & ev.goalie_id.notna()]
    sa = sog.groupby("goalie_id").size()
    g = gg[gg.game_type == "regular"].groupby("player_id").agg(
        team=("team", "last"), gp=("game_id", "nunique"), starts=("starter", "sum"),
        toi=("toi", "sum"), xga=("xga", "sum"), ga=("ga", "sum"))
    g["sa"] = sa.reindex(g.index).fillna(0)
    g["sv_pct"] = 1 - g.ga / g.sa.replace(0, np.nan)
    g["gsax"] = g.xga - g.ga
    g["gsax60"] = g.gsax / g.toi * 60
    p = prev_gg[prev_gg.game_type == "regular"].groupby("player_id").agg(prev_gp=("game_id", "nunique"),
                                                                         prev_xga=("xga", "sum"), prev_ga=("ga", "sum"))
    g = g.join(p)
    g["prev_gsax"] = g.prev_xga - g.prev_ga
    g["name"] = g.index.map(names)
    g = g.reset_index().rename(columns={"player_id": "id"}).sort_values("gsax", ascending=False)
    return records(g[g.toi > 0], ["id", "name", "team", "gp", "starts", "sa", "ga", "xga", "gsax", "gsax60",
                                 "sv_pct", "prev_gp", "prev_gsax"])


def shot_coords(ev):
    """Unblocked shots, normalised so every team attacks the right-hand net."""
    s = ev[ev.event.isin(["shot-on-goal", "missed-shot", "goal"]) & ev.x.notna()].copy()
    is_home = s.team == s.home_team
    side = s.home_defending_side
    known = side.isin(["left", "right"])
    attack_right = np.where(known, np.where(is_home, side == "left", side == "right"), s.x >= 0)
    flip = np.where(attack_right, 1, -1)
    s["nx"], s["ny"] = s.x * flip, s.y * flip
    return s


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", help="slate date (default: today in Denver)")
    a = ap.parse_args()
    today = dt.date.fromisoformat(a.date) if a.date else dt.datetime.now(ZoneInfo("America/Denver")).date()
    print(f"building site data for {today}")

    cur, prev = M.load(CUR), M.load(PREV)
    pri = M.build_prev_priors(prev)
    names = pd.concat([prev["names"], cur["names"]])
    names = names[~names.index.duplicated(keep="last")]
    plist = pd.read_csv(TBL(CUR, "players.csv.gz")).drop_duplicates("player_id").set_index("player_id")
    ev = pd.read_csv(TBL(CUR, "events.csv.gz"))
    ev = ev[ev.period_type != "SO"]
    ev["sc"] = ev.situation_code.fillna(0).astype(int).astype(str).str.zfill(4)
    games = cur["games"]

    # ---- meta
    last_game = games.date.max()
    now = dt.datetime.now(dt.timezone.utc)
    meta = dict(updated=now.astimezone(ZoneInfo("America/Denver")).strftime("%Y-%m-%d %H:%M"),
                updated_utc=now.strftime("%Y-%m-%dT%H:%M:%SZ"),
                slate_date=str(today), season=CUR, games_played=int(len(games)), last_game=last_game,
                credit="Shot data and expected goals courtesy of MoneyPuck.com. Game data from the NHL API.")

    # the next night with games, for the front page on off days and over the holiday break
    try:
        with open(os.path.join(ROOT, "data", "external", "schedule", f"{CUR}.json")) as f:
            coming = [g for g in json.load(f)["games"] if g["date"] > str(today)]
        day = min(g["date"] for g in coming)
        meta["next"] = dict(date=day, games=[[g["away"], g["home"]] for g in coming if g["date"] == day])
    except Exception as e:
        print(f"::warning::no next slate: {e!r}")

    # ---- teams and goalies
    teams_rows = standings(games, cur["tg"])
    dump("teams.json", teams_rows)
    goalie_rows = goalies(cur["gg"], ev, names, prev["gg"])
    edge = load_edge(CUR)
    for g in goalie_rows:   # EDGE: high-danger save % from the NHL's tracked shot locations
        hd = edge["goalie_hd"].get(g["id"])
        if hd:
            g.update(hd_sv=hd["save_pct"], hd_sv_pctile=hd["pctile"], hd_sv_lg=hd["lg"])
    dump("goalies.json", goalie_rows)

    # ---- skaters: this season (all situations, MoneyPuck xG)
    pg = cur["pg"][cur["pg"].game_type == "regular"]
    sk = pg.groupby("player_id").agg(team=("team", "last"), pos=("pos", "last"), gp=("game_id", "nunique"),
                                     toi=("toi", "sum"), g=("g", "sum"), a=("a", "sum"), pts=("pts", "sum"),
                                     sog=("sog", "sum"), ixg=("ixg", "sum"), xgf=("xgf", "sum"), xga=("xga", "sum"),
                                     gf=("gf", "sum"), ga=("ga", "sum"))
    is_home = ev.team == ev.home_team
    own = np.where(is_home, ev.sc.str[2], ev.sc.str[1]).astype(int)
    opp = np.where(is_home, ev.sc.str[1], ev.sc.str[2]).astype(int)
    goals = ev[(ev.event == "goal")]
    ppg = goals[(own > opp)[ev.event.values == "goal"]]
    cnt = lambda s: s.dropna().astype(int).value_counts()
    sk["ppp"] = pd.concat([ppg.player1_id, ppg.player2_id, ppg.player3_id]).dropna().astype(int) \
                  .value_counts().reindex(sk.index).fillna(0)
    sk["hits"] = cnt(ev[ev.event == "hit"].player1_id).reindex(sk.index).fillna(0)
    sk["blk"] = cnt(ev[ev.event == "blocked-shot"].player2_id).reindex(sk.index).fillna(0)
    sk["toi_pg"] = sk.toi / sk.gp
    sk["ixg60"] = sk.ixg / sk.toi * 60
    sk["pts60"] = sk.pts / sk.toi * 60
    sk["g_minus_xg"] = sk.g - sk.ixg
    sk["oi_luck"] = (sk.gf - sk.ga) - (sk.xgf - sk.xga)   # on-ice goal diff vs expected, all situations
    # 5v5 on-ice from onice.py
    oi = pd.read_csv(os.path.join(AN, "onice_5v5.csv"), index_col=0)
    sk = sk.join(oi[["CF%", "xGF%", "xGF%_rel"]].rename(columns={"CF%": "cf5", "xGF%": "xgf5", "xGF%_rel": "rel5"}))
    # last season
    pp = prev["pg"][prev["pg"].game_type == "regular"].groupby("player_id").agg(
        p_team=("team", "last"), p_gp=("game_id", "nunique"), p_toi=("toi", "sum"), p_g=("g", "sum"),
        p_a=("a", "sum"), p_pts=("pts", "sum"), p_ixg=("ixg", "sum"))
    sk = sk.join(pp)
    sk["p_ixg60"] = sk.p_ixg / sk.p_toi * 60
    sk["p_pts60"] = sk.p_pts / sk.p_toi * 60
    # model-shrunk true-talent estimates (what the prop model believes)
    fp = M.fit_players(cur, str(today), pri)
    sk = sk.join(fp[["ixg60", "oxgf60", "ipp"]].rename(columns={"ixg60": "m_ixg60", "oxgf60": "m_oxgf60", "ipp": "m_ipp"}))
    # NHL Edge
    edge_path = os.path.join(ROOT, "data", "external", "edge", CUR, "skaters.csv.gz")
    if os.path.exists(edge_path):
        ed = pd.read_csv(edge_path).set_index("player_id")
        sk = sk.join(ed[["max_speed_mph", "max_speed_pctile", "bursts_20mph", "bursts_pctile", "top_shot_mph",
                         "top_shot_pctile", "distance_pctile", "oz_time_ev_pct"]])
    sk["name"] = sk.index.map(names)
    sk["num"] = plist.number.reindex(sk.index)
    sk_idx = sk.copy()                 # by player id, for the narrative layer
    sk = sk.reset_index().rename(columns={"player_id": "id"})
    cols = ["id", "name", "team", "pos", "num", "gp", "toi_pg", "g", "a", "pts", "ppp", "sog", "hits", "blk",
            "ixg", "ixg60", "pts60", "g_minus_xg", "oi_luck", "cf5", "xgf5", "rel5",
            "p_team", "p_gp", "p_g", "p_a", "p_pts", "p_ixg60", "p_pts60", "m_ixg60", "m_oxgf60", "m_ipp",
            "max_speed_mph", "max_speed_pctile", "bursts_20mph", "bursts_pctile", "top_shot_mph",
            "top_shot_pctile", "distance_pctile", "oz_time_ev_pct"]
    cols = [c for c in cols if c in sk.columns]
    sk_rows = records(sk.sort_values("pts", ascending=False), cols)   # written once the narrative layer adds form

    # ---- shot maps (this season): {player_id: [[x, y, xg_milli, goal], ...]}
    s = shot_coords(ev)
    mpx = pd.read_csv(os.path.join(AN, "shots_with_xg.csv.gz"), usecols=["game_id", "event_id", "xg"])
    s = s.merge(mpx, on=["game_id", "event_id"], how="left")
    # prefer MoneyPuck xG where available (same join as props_data)
    mpcols = ["game_id", "time", "shooterPlayerId", "xGoal", "period", "shotRebound", "shotRush", "shooterTimeOnIce"]
    mp = pd.concat([pd.read_csv(f, usecols=lambda c: c in mpcols)
                    for f in glob.glob(os.path.join(ROOT, "data", "external", "moneypuck", CUR, "*.csv.gz"))])
    for c in ("shotRebound", "shotRush", "shooterTimeOnIce"):
        if c not in mp:
            mp[c] = np.nan
    mp = mp[mp.period <= 4]
    mp["game_id"] = int(CUR[:4]) * 1000000 + mp.game_id
    mp = mp.rename(columns={"time": "game_seconds", "shooterPlayerId": "player1_id"}) \
           .drop_duplicates(["game_id", "game_seconds", "player1_id"])
    s = s.merge(mp[["game_id", "game_seconds", "player1_id", "xGoal", "shotRebound", "shotRush", "shooterTimeOnIce"]],
                on=["game_id", "game_seconds", "player1_id"], how="left")
    s["xgv"] = s.xGoal.fillna(s.xg).fillna(0.05)
    # strength state from the shooter's side (EN = into an empty net, EA = shooter's goalie pulled)
    ih = s.team == s.home_team
    own_sk = np.where(ih, s.sc.str[2], s.sc.str[1]).astype(int)
    opp_sk = np.where(ih, s.sc.str[1], s.sc.str[2]).astype(int)
    own_g = np.where(ih, s.sc.str[3], s.sc.str[0]) == "1"
    opp_g = np.where(ih, s.sc.str[0], s.sc.str[3]) == "1"
    s["state"] = np.select([~opp_g, ~own_g, own_sk > opp_sk, own_sk < opp_sk], ["EN", "EA", "PP", "SH"], "EV")

    # ---- game catalogue (every game this season)
    from games import build_games
    stories = os.path.join(ROOT, "data", "stories", CUR, "recaps")
    shifts_all = pd.read_csv(TBL(CUR, "shifts.csv.gz"))
    game_index = build_games(CUR, ev, s, cur["pg"], cur["gg"], games, names, os.path.join(OUTD, "games"), stories,
                             shifts=shifts_all, plist=plist, speeds=edge["speed"])
    # ---- per-player game logs (one small file each, loaded when a player page opens)
    plog = os.path.join(OUTD, "players")
    os.makedirs(plog, exist_ok=True)
    plogs = {}
    gh = games.set_index("game_id")
    for pid, grp in cur["pg"].groupby("player_id"):
        rows = []
        for x in grp.sort_values(["date", "game_id"]).itertuples():
            if x.game_id not in gh.index:
                continue
            gm = gh.loc[x.game_id]
            home = gm.home == x.team
            gf_, ga_ = (int(gm.home_score), int(gm.away_score)) if home else (int(gm.away_score), int(gm.home_score))
            rows.append(dict(id=int(x.game_id), date=x.date, opp=x.opp, home=bool(home),
                             res="W" if gf_ > ga_ else ("OTL" if gm.decided_in != "REG" else "L"), gf=gf_, ga=ga_,
                             toi=r(x.toi, 1), g=int(x.g), a=int(x.a), sog=int(x.sog), ixg=r(x.ixg, 2),
                             xgf=r(x.xgf, 2), xga=r(x.xga, 2), miles=edge["miles"].get((int(pid), int(x.game_id))),
                             mph=edge["game_top"].get((int(pid), int(x.game_id)))))
        plogs[int(pid)] = rows

    # ---- All Three Zones (hand tracking, from the private repo when the nightly could fetch it): a "how he creates
    # offense" card per skater; this season's card replaces last season's once he has enough tracked minutes
    a3z_cards, a3z_league = {}, {}
    try:
        import a3z as A3
        for season in (PREV, CUR):
            if A3.available(season):
                c, lg = A3.profiles(season, {int(k): v for k, v in names.items()})
                # this season's card takes over once it can be ranked (150 tracked minutes); until then a
                # bigger sample from last season says more than a few games of tracking
                a3z_cards.update({pid: x for pid, x in c.items() if season == PREV or pid not in a3z_cards or x["toi5"] >= 150})
                if lg:
                    a3z_league[lg["season"]] = lg
        try:   # possession value: what his entries, exits and denials were worth (analysis/a3z_value.py)
            import a3z_value as AV
            V = AV.values()
            pv = {ss: AV.players(ss, V) for ss in (PREV, CUR) if A3.available(ss)}
            for pid, card in a3z_cards.items():
                cs = next((k for k, lab in A3.LABEL.items() if lab == card["season"]), None)
                if cs in pv and pid in pv[cs]:
                    card["value"] = pv[cs][pid]
            dump("a3z_value.json", AV.table(V))
            print(f"  possession value: {V['n']['entries']} entries, {V['n']['exits']} exits")
        except Exception as e:
            print(f"  possession value skipped: {e!r}")
        if a3z_cards:
            meta["credit"] += " " + A3.CREDIT
            dump("a3z_league.json", a3z_league)   # the style map on player pages (derived per-60 rates, credited)
            print(f"  a3z: {len(a3z_cards)} skater cards")
    except Exception as e:
        print(f"  a3z cards skipped: {e!r}")

    # ---- Evolving-Hockey (Tolar's exports, private repo; shown with credit by EH's permission, Oct 2026): a "value
    # and impact" card per skater from his newest season in the exports, and the league table for its map
    eh_cards = {}
    try:
        import eh as EH
        if EH.available():
            eh_cards, eh_league = EH.cards({int(k): v for k, v in names.items()})
            if eh_cards:
                meta["credit"] += " " + EH.CREDIT
                dump("eh_league.json", eh_league)
                print(f"  eh: {len(eh_cards)} skater value cards")
    except Exception as e:
        print(f"  eh cards skipped: {e!r}")

    # ---- each skater's goals and assists this season, for the player page's highlight reel: our replay of the
    # build-up (from the recorded events) and the NHL's official clip, linked, never rehosted
    reel = {}
    # each game's human story (streaks snapped, comebacks, late winners, firsts, milestones): on the game page and
    # in the recap writer's facts (site/narrative.py game_context)
    import narrative as N
    contexts = {}
    try:
        res_by_team = {t: N._results(cur, t) for t in sorted(set(cur["games"].home) | set(cur["games"].away))}
        bios_ctx = N.load_bios(CUR)
        pgs = cur["pg"][cur["pg"].game_type == "regular"].sort_values(["date", "game_id"]).copy()
        grp = pgs.groupby("player_id")
        pgs["gp0"], pgs["g0"], pgs["p0"] = grp.cumcount(), grp.g.cumsum() - pgs.g, grp.pts.cumsum() - pgs.pts
        before_by_game = {gid: dict(zip(q.player_id, zip(q.gp0, q.g0, q.p0))) for gid, q in pgs.groupby("game_id")}
    except Exception as e:
        print(f"  game context skipped: {e!r}")
        res_by_team = None
    # win probability through every game, the goals and saves that swung it, and wins added (analysis/winprob.py)
    try:
        import winprob as WPM
        wp_games, wp_sk, wp_gk = WPM.season(CUR)
        nm_wp = {int(k): v for k, v in names.items()}
        clutch = WPM.season_table(wp_sk, wp_gk, nm_wp)
        dump("clutch.json", clutch)
        dump("winprob.json", WPM.params())   # the live pages run the same win probability in the browser
        print(f"  win probability: {len(wp_games)} games")
    except Exception as e:
        print(f"  win probability skipped: {e!r}")
        wp_games, clutch = {}, None
    def wins_of(pid):
        """His wins added this season and where that ranks (skaters by goals, goalies by saves)."""
        if not clutch:
            return None
        for key, rows, val in (("skater", clutch["skaters"], "goals"), ("goalie", clutch["goalies"], "saves_added")):
            for i, r in enumerate(rows):
                if r["id"] == pid:
                    if val == "goals":   # ranked among skaters who have scored; one without a goal has no rank (it read "707 of 504")
                        return dict(r, kind=key, rank=i + 1 if r.get(val, 0) > 0 else None, of=len([x for x in rows if x.get(val, 0) > 0]))
                    return dict(r, kind=key, rank=i + 1, of=len(rows))
        return None
    # Threat Added (analysis/threat.py): every event valued by what it did to its team's next 20 seconds
    threat_cards, threat_out = {}, None
    try:
        import threat as TH
        te = TH.main()
        tr = TH.ratings(CUR, te[["game_id", "season", "event", "threat", "player1_id", "player2_id"]])
        kinds = [k for k in ("shooting", "puck", "faceoffs", "physical", "discipline") if k + "60" in tr]
        q = tr[tr.toi >= 200]
        for pid, x in tr.iterrows():
            if x.toi < 60:
                continue
            peers = q[q.pos == x.pos].total60
            threat_cards[int(pid)] = dict(total60=r(x.total60, 3), total=r(x.total, 2), toi=r(x.toi, 0), pos=x.pos,
                                          pct=r(float((peers < x.total60).mean()), 3) if len(peers) and x.toi >= 200 else None,
                                          kinds={k: r(x[k + "60"], 3) for k in kinds})
        names_ = {int(i): n for i, n in names.items()}
        board = lambda pos, asc: [dict(id=int(i), name=names_.get(int(i)), total60=r(x.total60, 3), toi=r(x.toi, 0),
                                       **{k: r(x[k + "60"], 3) for k in kinds}) for i, x in q[q.pos == pos].sort_values("total60", ascending=asc).head(10).iterrows()]
        tv = te[te.season.astype(str) == CUR].groupby("event").threat.mean()
        threat_out = dict(forwards=board("F", False), defense=board("D", False), values={k: r(v, 4) for k, v in tv.items()})
        dump("threat.json", threat_out)
        print(f"  threat added: {len(threat_cards)} skaters")
    except Exception as e:
        print(f"  threat added skipped: {e!r}")
    # deserved standings and playoff odds (analysis/race.py)
    try:
        import race as RACE
        r_out, r_left = RACE.race(CUR, PREV)
        dump("race.json", RACE.publish(r_out, r_left))
        print(f"  playoff race: {r_left} games left")
    except Exception as e:
        print(f"  playoff race skipped: {e!r}")
    # talent ranges and rest-of-season projections (analysis/ranges.py)
    rng_sk, rng_gk = {}, {}
    try:
        import ranges as RNG
        sched = json.load(open(os.path.join(ROOT, "data", "external", "schedule", f"{CUR}.json")))["games"]
        done = set(games.game_id)
        g_left = {}
        for g_ in sched:
            if g_["id"] not in done and g_["date"] >= str(today):
                for t_ in (g_["home"], g_["away"]):
                    g_left[t_] = g_left.get(t_, 0) + 1
        rng_sk = RNG.skaters(cur["pg"], prev["pg"], g_left)
        sa_tot = sum(g["sa"] for g in goalie_rows)
        rng_gk = RNG.goalies(cur["gg"], prev["gg"], sum(g["xga"] for g in goalie_rows) / sa_tot) if sa_tot else {}
        print(f"  ranges: {len(rng_sk)} skaters, {len(rng_gk)} goalies")
    except Exception as e:
        print(f"  ranges skipped: {e!r}")
    for gi in game_index:
        try:
            with open(os.path.join(OUTD, "games", f"{gi['id']}.json")) as f:
                G = json.load(f)
        except Exception:
            continue
        if int(G["id"]) in wp_games:
            try:
                G["wp"] = WPM.summary(wp_games[int(G["id"])], nm_wp, G["home"], G["away"])
                with open(os.path.join(OUTD, "games", f"{gi['id']}.json"), "w") as f:
                    json.dump(G, f, separators=(",", ":"), allow_nan=False, default=lambda o: o.item() if hasattr(o, "item") else str(o))
            except Exception as e:
                print(f"  win probability for {G.get('id')} failed: {e!r}")
        if res_by_team is not None:
            try:
                ctx = N.game_context(G, res_by_team, before_by_game.get(G["id"], {}), bios_ctx)
                contexts[G["id"]] = ctx
                if G.get("context") != ctx["lines"] or G.get("context_facts") != ctx["facts"]:
                    G["context"], G["context_facts"] = ctx["lines"], ctx["facts"]
                    with open(os.path.join(OUTD, "games", f"{gi['id']}.json"), "w") as f:
                        json.dump(G, f, separators=(",", ":"), allow_nan=False, default=lambda o: o.item() if hasattr(o, "item") else str(o))
            except Exception as e:
                print(f"  context for {G.get('id')} failed: {e!r}")
        seqs = G.get("seqs") or {}
        for x in G.get("goals", []):
            if x.get("ptype") == "SO":
                continue
            opp = G["home"] if x["team"] == G["away"] else G["away"]
            base = dict(game=G["id"], date=G["date"], opp=opp, home=x["team"] == G["home"], period=x["period"], ptype=x.get("ptype"),
                        t=x["t"], strength=x.get("strength"), shot=x.get("shot"), xg=x.get("xg"), clip=x.get("clip"), eid=x["eid"],
                        seq=str(x["eid"]) in seqs, scorer=x["name"], score=x.get("score"))
            reel.setdefault(int(x["pid"]), []).append(dict(base, role="G"))
            for i, a_ in enumerate(x.get("assists") or []):
                if a_.get("pid"):
                    reel.setdefault(int(a_["pid"]), []).append(dict(base, role=f"A{i + 1}"))

    # ---- narrative layer: form, streaks, breakouts, regression, milestones (site/narrative.py)
    from previews import team_profile
    profiles = {t: {k: v for k, v in team_profile(t, s, cur["tg"], ev, game_index).items() if k != "last5"}
                for t in sorted(set(cur["tg"].team))}
    bios = N.load_bios(CUR)
    import dossier as DOS
    DCTX = DOS.Context(CUR, bios)       # careers, draft, NHLe, Wikipedia: each player's path to the NHL
    P = N.season_pulse(CUR, PREV, cur, prev, names, fp, pri["players"], sk_idx, teams_rows, goalie_rows, profiles, bios, today)
    for row in sk_rows:
        f = P["skater"].get(row["id"], {}).get("form", {})
        row["form"], row["fv"] = f.get("state"), f.get("verdict")
        if P["skater"].get(row["id"], {}).get("own_level"):
            row["own"] = 1   # finishing at his own level from last season, so the page doesn't call it luck
    dump("skaters.json", sk_rows)

    all_shots = s
    s = s[s.nx > 0]
    # [x, y, xg_milli, goal, game number (last 4 digits of the game id), game second, shot type code, mph or 0]
    from games import SHOT_CODE
    shots = {}
    for pid, grp in s.groupby("player1_id"):
        shots[str(int(pid))] = [[int(round(x)), int(round(y)), int(round(v * 1000)), int(e == "goal"), int(gid) % 10000,
                                 int(sec), SHOT_CODE.get(t, ""), edge["speed"].get((int(gid), int(pid), int(per), tip), 0)]
                                for x, y, v, e, gid, sec, t, per, tip in zip(grp.nx, grp.ny, grp.xgv, grp.event, grp.game_id,
                                                                             grp.game_seconds, grp.shot_type, grp.period,
                                                                             grp.time_in_period)]
    dump("shots.json", shots)   # the writers read this; the site loads one player's or one team's shots instead
    tshots = {}
    for row_ in sk_rows:   # not "r": that name is main()'s rounding helper
        for x in shots.get(str(row_["id"]), []):
            tshots.setdefault(row_["team"], []).append(x[:8] + [row_["id"]])
    os.makedirs(os.path.join(OUTD, "team_shots"), exist_ok=True)
    for t, rows_ in tshots.items():
        with open(os.path.join(OUTD, "team_shots", f"{t}.json"), "w") as f:
            json.dump(rows_, f, separators=(",", ":"))

    # ---- goalie pages (site/goalies.py): danger bands, rebounds, shots-against map, start log, EDGE areas, EH history
    try:
        import goalies as GP
        eh_g = None
        try:
            import eh as EH
            eh_g = EH.load("goalies") if EH.available() else None
        except Exception:
            eh_g = None
        gareas = pd.read_csv(os.path.join(ROOT, "data", "external", "edge", CUR, "goalie_areas.csv.gz")) \
            if os.path.exists(os.path.join(ROOT, "data", "external", "edge", CUR, "goalie_areas.csv.gz")) else None
        gsum = GP.build(all_shots, cur["gg"], prev["gg"], games, names, os.path.join(OUTD, "goalies"), box=N.goalie_box(CUR),
                        edge_areas=gareas, eh=eh_g, shot_code=SHOT_CODE)
        try:   # where each goalie came from (site/dossier.py)
            for gid_ in gsum:
                path = os.path.join(OUTD, "goalies", f"{gid_}.json")
                if os.path.exists(path):
                    gj = json.load(open(path))
                    gj["dossier"] = DOS.build(int(gid_), DCTX)
                    gj["range"] = rng_gk.get(int(gid_))
                    gj["wins"] = wins_of(int(gid_))
                    json.dump(gj, open(path, "w"), separators=(",", ":"), default=lambda o: o.item() if hasattr(o, "item") else str(o))
        except Exception as e:
            print(f"  goalie dossiers skipped: {e!r}")
        for g in goalie_rows:
            g.update({k: v for k, v in (gsum.get(g["id"]) or {}).items() if v is not None})
        dump("goalies.json", goalie_rows)
        print(f"  goalies/: {len(gsum)} goalie pages")
    except Exception as e:
        print(f"  goalie pages skipped: {e!r}")

    # ---- defense (analysis/defense.py output): this season next to last season, percentiles, notes, league map
    def_cards = {}
    try:
        import defense as DF
        cur_def = os.path.join(AN, CUR, "defense.csv")
        if not os.path.exists(cur_def):
            DF.build(CUR)
        prev_def = os.path.join(ROOT, "data", "derived", f"defense_{PREV}.csv")
        if not os.path.exists(prev_def):
            prev_def = os.path.join(AN, PREV, "defense.csv")
        def_cards, def_league = DF.cards(cur_def, prev_def, {int(k): v for k, v in names.items()}, CUR, PREV)
        dump("defense_league.json", def_league)
        print(f"  defense: {len(def_cards)} skater cards")
    except Exception as e:
        print(f"  defense cards skipped: {e!r}")

    # ---- tactics (site/tactics.py): lines, pairs, special-teams units, deployment, team style
    try:
        import tactics as TX
        evr = ev[ev.game_type == "regular"].copy()
        evr["psec"] = evr.game_seconds - (evr.period.clip(upper=4) - 1) * 1200
        att = evr[evr.event.isin(["shot-on-goal", "missed-shot", "goal", "blocked-shot"])][["game_id", "period", "psec", "team", "event", "event_id"]]
        att = att.merge(all_shots[["game_id", "event_id", "xgv"]], on=["game_id", "event_id"], how="left")
        att["xgv"] = att.xgv.fillna(0.0)
        shf = pd.read_csv(TBL(CUR, "shifts.csv.gz")).dropna(subset=["player_id"])
        shf["player_id"] = shf.player_id.astype(int)
        shf = shf[shf.game_id.isin(evr.game_id.unique())]
        posmap = {int(i): ("D" if p == "D" else ("G" if p == "G" else "F")) for i, p in plist.position.items()}
        TG, TP = TX.build(evr, shf, posmap, att)
        dfn = pd.read_csv(os.path.join(AN, CUR, "defense.csv"), index_col=0) if os.path.exists(os.path.join(AN, CUR, "defense.csv")) else None
        style, style_lg, style_season = None, None, None
        try:
            for ssn in ("2026-27", "2025-26"):
                st_, lg_ = TX.a3z_style(ssn)
                if st_ and len(st_) >= 20 and min(v["games"] for v in st_.values()) >= 8:
                    style, style_lg, style_season = st_, lg_, ssn
                    break
        except Exception as e:
            print(f"  team style skipped: {e!r}")
        os.makedirs(os.path.join(OUTD, "tactics"), exist_ok=True)
        for team in sorted(set(shf.team)):
            tv = TX.team_view(team, TG, TP, {int(k): v for k, v in names.items()}, dfn, style, style_lg)
            tv["style_season"] = style_season
            with open(os.path.join(OUTD, "tactics", f"{team}.json"), "w") as f:
                json.dump(tv, f, separators=(",", ":"), default=lambda o: o.item() if hasattr(o, "item") else str(o))
        print(f"  tactics/: {len(set(shf.team))} teams")
    except Exception as e:
        print(f"  tactics skipped: {e!r}")

    # ---- tonight
    sched = fetch_schedule(today)
    slate = [g for g in sched if g["date"] == str(today)]
    gss = cur["gg"][cur["gg"].starter].sort_values("date")
    pgc = cur["pg"][cur["pg"].date < str(today)]
    teams_tonight = sorted({t for g in slate for t in (g["away"], g["home"])})
    lu = expected_lineups(teams_tonight, pgc, prev["pg"], cur["gg"], prev["gg"], names, today)
    # depth chart and "who gets his minutes" for injured regulars (site/depthchart.py), from the shift charts;
    # published for the hourly news job, which adds it to takes on injury stories
    ctx_games = None
    try:
        import depthchart as DC
        ctx_games = pd.read_csv(os.path.join(ROOT, "analysis", "output", CUR, "context_games.csv"))
        ctx_games = ctx_games[ctx_games.date < str(today)]
        nm_int = {int(k): v for k, v in names.items()}
        hurt = {int(p) for p, v in lu["inj"].items() if v.get("out")}   # never "next in line" while he's hurt himself
        rip = {}
        for team in sorted(set(ctx_games.team)):
            gids = DC.team_games(ctx_games, team)[-DC.RECENT:]
            for pid, rr in DC.roles(ctx_games, team, gids).items():
                if rr["gp"] >= 2 and ((rr["pos"] == "F" and rr["line"] <= 3) or (rr["pos"] == "D" and rr["line"] <= 2) or rr["pp_unit"] == 1):
                    x = DC.ripple(ctx_games, team, pid, nm_int, today, hurt)
                    if x:
                        rip[pid] = x
        for pid, v in lu["inj"].items():
            x = DC.ripple(ctx_games, v["team"], int(pid), nm_int, today, hurt)
            if x:
                x["status"] = v.get("status")
                rip[int(pid)] = x
        lu["ripple"] = rip
        dump("depth.json", dict(date=str(today), players={str(k): v for k, v in rip.items()}))
        print(f"  depth: {len(rip)} regulars and injured players with a who-steps-in read")
    except Exception as e:
        print(f"  depth chart skipped: {e!r}")
    lu["contexts"] = contexts
    try:   # coaching changes in the last three weeks (the news job's moves list), for each team's mood
        mv = json.load(open(os.path.join(ROOT, "data", "news", "index.json"))).get("moves", [])
        cutoff = str(today - dt.timedelta(days=21))
        lu["staff"] = {}
        for m in mv:
            if m.get("kind") == "staff" and m.get("date", "") >= cutoff:
                for it in m.get("items", []):
                    if it.get("team") and re.search(r"head coach", it.get("text", ""), re.I):
                        lu["staff"].setdefault(it["team"], []).append(dict(date=m["date"], text=it["text"]))
    except Exception as e:
        print(f"  staff moves skipped: {e!r}")
    def proj_goalie(team):
        """ESPN's probable starter when it's posted; otherwise most starts in the last five, skipping anyone hurt."""
        if team in lu["probable"]:
            return lu["probable"][team], "espn"
        last5 = gss[(gss.team == team) & ~gss.player_id.isin(lu["out"])].tail(5)
        if last5.empty:
            return None, "model"
        c = last5.player_id.value_counts()
        top = c[c == c.max()].index
        return int(last5[last5.player_id.isin(top)].player_id.iloc[-1]), "model"
    rows, gm_out = [], []
    rosters = lu["strength"]
    market = fetch_market(slate) if slate else {}
    yesterday = str(today - dt.timedelta(days=1))
    played = set(games[games.date == yesterday].home) | set(games[games.date == yesterday].away)
    tired = lambda t: t in played    # second night of a back-to-back
    if slate:
        fpt = M.fit_players(cur, str(today), pri, extra=lu["extra"])
        tm = M.fit_teams(cur, str(today), fpt, pri, M.K, rosters)
        try:   # dynamic team ratings (analysis/ratings.py, Nov 18, 2026) replace the season-average team strength
            import ratings as RT
            dyn = RT.current((PREV, CUR))
            print(f"  dynamic ratings: {len(dyn['a'])} teams, league level {np.exp(dyn['c']):.2f} goals")
        except Exception as e:
            dyn = None
            print(f"  dynamic ratings skipped, using season averages: {e!r}")
        for g in slate:
            (ga_, gas), (gh_, ghs) = proj_goalie(g["away"]), proj_goalie(g["home"])
            for team, opp, og in ((g["away"], g["home"], gh_), (g["home"], g["away"], ga_)):
                rows += [{"player_id": i, "team": team, "opp": opp, "opp_goalie": og, "game": g["id"],
                          "lineup": st, "lineup_note": note, "b2b": tired(team), "opp_b2b": tired(opp), "home": team == g["home"]}
                         for i, (st, note) in lu["pool"].get(team, {}).items()]
            if dyn:
                la0, lh0 = RT.goal_means(dyn, g["away"], g["home"])
                la = la0 * M.goalie_factor(tm, g["home"], gh_) * M.b2b_factor(tired(g["away"]), tired(g["home"]))
                lh = lh0 * M.goalie_factor(tm, g["away"], ga_) * M.b2b_factor(tired(g["home"]), tired(g["away"]))
            else:
                la = M.team_lambda(tm, g["away"], g["home"], gh_) * M.b2b_factor(tired(g["away"]), tired(g["home"])) * M.home_factor(False)
                lh = M.team_lambda(tm, g["home"], g["away"], ga_) * M.b2b_factor(tired(g["home"]), tired(g["away"])) * M.home_factor(True)
            dist = M.total_dist(la, lh)
            k = np.arange(len(dist))
            def options(team, chosen):
                ids = list(dict.fromkeys(([chosen] if chosen else []) +
                                         gss[gss.team == team].player_id.astype(int).tolist()[::-1]))[:5]   # enough to match ESPN's probable starter
                return [dict(id=i, name=names.get(i), factor=r(M.goalie_factor(tm, team, i), 4),
                             starts=int((gss.player_id == i).sum()), out=bool(i in lu["out"])) for i in ids]
            mk = market.get(g["id"])
            if mk:   # how the model's own numbers compare with the market's
                mk["model_p_home"] = r(M.win_prob(la, lh), 4)
                mk["model_p_over"] = r(dist[np.arange(len(dist)) > mk["total"]].sum(), 4) if "total" in mk else None
            gm_out.append(dict(id=g["id"], start=g["start"], away=g["away"], home=g["home"], market=mk,
                               away_b2b=tired(g["away"]), home_b2b=tired(g["home"]),
                               away_goalie=ga_, home_goalie=gh_, away_goalie_src=gas, home_goalie_src=ghs,
                               away_goalies=options(g["away"], ga_), home_goalies=options(g["home"], gh_),
                               away_xg=r(la, 3), home_xg=r(lh, 3), total=r((dist * k).sum()),
                               o55=r(dist[k >= 6].sum(), 3), o65=r(dist[k >= 7].sum(), 3)))
        try:   # All Three Zones playmaking nudge on the points means (models.A3Z_B); off when the tables aren't here
            import a3z as A3
            _pg = cur["pg"][(cur["pg"].game_type == "regular") & (cur["pg"].pos != "G")] if "pos" in cur["pg"] else cur["pg"]
            M.A3Z_Z, M.A3Z_NORM = A3.current_z(CUR, PREV, toi=_pg.groupby("player_id").toi.sum().to_dict())
            if M.A3Z_Z:
                print(f"  a3z: points nudge for {len(M.A3Z_Z)} skaters (league mean factor {M.A3Z_NORM:.3f})")
        except Exception as e:
            print(f"  a3z points nudge skipped: {e!r}")
        d = M.price_players(pd.DataFrame(rows).set_index("player_id"), fpt, tm).reset_index()
        d["name"] = d.player_id.map(names)
        try:      # shots on goal (analysis/sog.py): this season blended with last, ice time, opponent shots allowed
            import sog as SOG
            d = SOG.prices(d, cur["pg"], prev["pg"], str(today))
        except Exception as e:
            print(f"  shot prices skipped: {e!r}")
        try:      # blocked shots (analysis/blocks.py): his block rate, ice time, how much tonight's opponent shoots
            import blocks as BLK
            d = BLK.prices(d, cur["pg"], prev["pg"], cur["tg"], str(today))
        except Exception as e:
            print(f"  block prices skipped: {e!r}")
        try:      # season shots on goal and blocks a game, shown next to the projections
            sea = cur["pg"][(cur["pg"].game_id.astype(str).str[4:6] == "02") & (cur["pg"].date < str(today))]
            sea = sea.groupby("player_id").agg(sog_s=("sog", "sum"), blk_s=("blk", "sum"), gp_s=("game_id", "nunique"))
            d["sog_pg"] = (d.player_id.map(sea.sog_s) / d.player_id.map(sea.gp_s)).round(2)
            d["blk_pg"] = (d.player_id.map(sea.blk_s) / d.player_id.map(sea.gp_s)).round(2)
        except Exception as e:
            print(f"  season shot and block rates skipped: {e!r}")
        try:      # goalie saves (analysis/saves.py) for every goalie a team might start, so a goalie switch reprices them
            import saves as SV
            srows = [dict(game=g["id"], side=side, team=g[side], opp=g["home" if side == "away" else "away"],
                          home=side == "home", goalie_id=o["id"])
                     for g in gm_out for side in ("away", "home") for o in g[side + "_goalies"]]
            if srows:
                sv = SV.prices(pd.DataFrame(srows), cur["tg"], cur["gg"], prev["tg"], prev["gg"], str(today))
                ggs = cur["gg"][(cur["gg"].game_id.astype(str).str[4:6] == "02") & (cur["gg"].date < str(today))]
                gstat = ggs.groupby("player_id").agg(gp=("game_id", "nunique"), saves=("saves", "sum"), sa=("sa", "sum"))
                for g in gm_out:
                    for side in ("away", "home"):
                        q = sv[(sv.game == g["id"]) & (sv.side == side)]
                        if q.empty:
                            continue
                        by = {}
                        for x in q.itertuples():
                            st = gstat.loc[x.goalie_id] if x.goalie_id in gstat.index else None
                            by[str(x.goalie_id)] = dict(sv=r(x.sv, 4), exp_saves=r(x.exp_saves, 2),
                                                        **{f"p{k}": r(getattr(x, f"p_saves{k}"), 4) for k in SV.LINES},
                                                        gp=int(st.gp) if st is not None else 0,
                                                        saves_pg=r(st.saves / st.gp, 1) if st is not None and st.gp else None,
                                                        sv_season=r(st.saves / st.sa, 3) if st is not None and st.sa else None)
                        g[side + "_saves"] = dict(exp_sa=r(float(q.exp_sa.iloc[0]), 2), size=SV.SIZE, by=by)
                print(f"  saves: {len(srows)} goalie options across {len(gm_out)} games")
        except Exception as e:
            print(f"  saves prices skipped: {e!r}")
        # the game simulator (analysis/sim.py): linemate links and the shape of each game. Published prices stay with
        # the separate models (they tested as good or better); the simulator adds what they can't see: how teammates'
        # nights move together, and how often a game reaches overtime, the empty net or the power play.
        try:
            import sim as SIM
            P_sim = SIM.params()
            SIM_LINK = 0.73
            ctxp = os.path.join(ROOT, "analysis", "output", PREV, "context_games.csv")
            rates_s, pos_avg_s = SIM.player_rates(cur["pg"], prev["pg"], str(today), ctx_cur=ctx_games,
                                                  ctx_prev=pd.read_csv(ctxp) if os.path.exists(ctxp) else None)
            fin_s = fpt["fin"].to_dict() if "fin" in fpt else None
            nsim = 0
            for g in gm_out:
                dd = d[d.game == g["id"]]
                pm = rates_s.pos.to_dict()
                uh = SIM.units(ctx_games, g["home"], set(dd[dd.team == g["home"]].player_id), str(today), pos_map=pm)
                ua = SIM.units(ctx_games, g["away"], set(dd[dd.team == g["away"]].player_id), str(today), pos_map=pm)
                if min(len(uh["lines"]), len(ua["lines"])) < 3 or min(len(uh["pairs"]), len(ua["pairs"])) < 2:
                    continue
                G = SIM.Game(g["home"], g["away"], uh, ua, rates_s, pos_avg_s, fin_s)
                tg_p = {int(x.player_id): dict(g=float(x.lam_g), pts=float(x.lam_p), sog=float(x.exp_sog), blk=float(x.exp_blk))
                        for x in dd.itertuples() if not pd.isna(x.lam_g) and not pd.isna(getattr(x, "exp_sog", np.nan)) and not pd.isna(getattr(x, "exp_blk", np.nan))}
                sog_t = (g["away_saves"]["exp_sa"] / SV.SCALE, g["home_saves"]["exp_sa"] / SV.SCALE) if g.get("away_saves") and g.get("home_saves") else (28.0, 28.0)
                SIM.calibrate(G, P_sim, (g["home_xg"], g["away_xg"]), sog_t, n=300, rounds=3, players=tg_p)
                out = SIM.simulate(G, P_sim, 2000, seed=g["id"] % 100000)
                pts = out["g"] + out["a"]
                pairs = []
                for side, u in (("home", uh), ("away", ua)):
                    for line in u["lines"][:2]:
                        for a_, b_ in ((line[0], line[1]), (line[0], line[2]), (line[1], line[2])):
                            pa, pb = pts[:, G.ix[a_]] >= 1, pts[:, G.ix[b_]] >= 1
                            # the simulator keeps lines together all game, so it overstates the link: in the
                            # walk-forward test the excess over independence was 0.73 of what it said (27.3% actual,
                            # 29.8% simulated, 20.6% independent); scale it back by that much
                            ind = pa.mean() * pb.mean()
                            both = ind + SIM_LINK * ((pa & pb).mean() - ind)
                            pairs.append(dict(a=int(a_), b=int(b_), team=g[side], p_a=r(pa.mean(), 3), p_b=r(pb.mean(), 3), p_both=r(both, 3)))
                sc = out["score"]
                g["sim"] = dict(p_ot=r(out["went_ot"].mean(), 3), p_so=r(out["tied"].mean(), 3), en=r(out["en_goals"].sum(1).mean(), 2),
                                ppg=r(out["pp_goals"].sum(1).mean(), 2), one_goal=r((np.abs(sc[:, 0] - sc[:, 1]) == 1).mean(), 3), pairs=pairs)
                nsim += 1
            print(f"  simulator: {nsim} of {len(gm_out)} games")
        except Exception as e:
            print(f"  simulator skipped: {e!r}")
        # sleepers: our own under-the-radar picks per game, on process, role and matchup (site/sleepers.py)
        sleepers, d["sleeper"] = {}, None
        try:
            import sleepers as SL
            sleepers, kinds = SL.pick(d, cur["pg"], prev["pg"], all_shots, ctx_games, teams_rows, goalie_rows,
                                      {int(k): v for k, v in names.items()}, lu["strength"], gm_out, str(today))
            d["sleeper"] = d.player_id.map(kinds)
            print(f"  sleepers: {sum(len(v) for v in sleepers.values())} across {len(sleepers)} games")
        except Exception as e:
            print(f"  sleepers skipped: {e!r}")
        d = d.rename(columns={"player_id": "id"}).sort_values("p_goal", ascending=False)
        props = records(d, ["id", "name", "team", "opp", "game", "pos", "gp", "g", "pts", "ixg", "proj_toi",
                            "pp_share", "p_goal", "p_1pt", "p_2pts", "p_3pts", "exp_sog", "p_sog2", "p_sog3", "p_sog4",
                            "sog_pg", "exp_blk", "p_blk1", "p_blk2", "p_blk3", "blk_pg",
                            "lam_g", "lam_p", "g_f", "sleeper",
                            "lineup", "lineup_note"])
        archive_tonight(str(today), gm_out, props, lu)
        for p in props:
            f = P["skater"].get(p["id"], {}).get("form", {})
            p["form"], p["fv"] = f.get("state"), f.get("verdict")
    else:
        props, sleepers = [], {}
    stories, headlines = N.game_stories(P, gm_out, props, lu, sched, cur, prev, names, profiles, teams_rows, game_index,
                                        bios, today, CUR) if gm_out else ({}, [])
    for g in gm_out:
        g["storylines"] = stories.get(g["id"], {}).get("storylines", [])[:3]
        g["sleepers"] = sleepers.get(g["id"], [])
        if g["id"] in stories:
            stories[g["id"]]["sleepers"] = g["sleepers"]
    if gm_out:
        from previews import build_previews
        shifts = shifts_all
        posmap = plist.position.map(lambda p: "D" if p == "D" else ("G" if p == "G" else "F"))
        build_previews(slate, props, gm_out, all_shots, cur["tg"], ev, game_index, goalie_rows, pgc, shifts,
                       posmap, names, os.path.join(OUTD, "previews"),
                       os.path.join(ROOT, "data", "stories", CUR, "previews", str(today)), str(today), stories=stories)
    # ---- per-team profile (special teams, penalties, 5v5 share) plus storylines, for the Teams page
    for t, prof in profiles.items():
        T = P["team"].get(t, {})
        prof.update(story=[x["text"] for x in T.get("lines", []) if x["k"] != "luck"][:4],   # the page's lede covers luck
                    last10=T.get("last10"), xg10=T.get("xg10"))
    dump("team_profiles.json", profiles)
    # ---- the Pulse page, and the story block on each player page
    watch = sorted((dict(w, team=t, game=gid) for gid, x in stories.items() for t, ws in x["watch"].items() for w in ws[:1]),
                   key=lambda w: -(w["p_goal"] + 0.4 * w["p_2pts"]))
    dump("pulse.json", dict(date=str(today), through=last_game, note=P["sample_note"], headlines=headlines, watch=watch[:8],
                            **P["lists"]))
    dump("week.json", N.week_digest(cur, game_index, os.path.join(OUTD, "games"), names, P, bios, today))   # the weekly column's facts
    tonight_lines = {}
    for gid, x in stories.items():
        for line in x["storylines"]:
            if line.get("pid"):
                tonight_lines.setdefault(line["pid"], []).append(line["text"])
    # plays like: closest skaters by usage and style (analysis/similar.py)
    sim = {}
    try:
        import similar as SIM
        a3rows = None
        if a3z_league:
            fr = [pd.DataFrame(lg["rows"], columns=lg["keys"]).set_index("id") for _, lg in sorted(a3z_league.items())]
            a3rows = pd.concat(fr)
            a3rows = a3rows[~a3rows.index.duplicated(keep="last")]
        sim = SIM.comps(SIM.profile([PREV, CUR], sk, None, a3rows), {int(k): v for k, v in names.items()})
        print(f"  plays like: {len(sim)} skaters")
    except Exception as e:
        print(f"  plays like skipped: {e!r}")
    for pid, rows in plogs.items():
        S = P["skater"].get(pid) or P["goalie"].get(pid) or {}
        story = {k: S.get(k) for k in ("bio", "form", "flags", "milestones", "career", "rookie", "age") if S.get(k) is not None}
        if pid in tonight_lines:
            story["tonight"] = tonight_lines[pid]
        with open(os.path.join(plog, f"{pid}.json"), "w") as f:
            try:
                dos = DOS.build(pid, DCTX, S.get("season"))
            except Exception as e:
                print(f"  ! dossier {pid}: {e!r}")
                dos = None
            json.dump(dict(log=rows, shots=shots.get(str(pid)), edge=edge["player"].get(pid), story=story or None, range=rng_sk.get(pid), wins=wins_of(pid), threat=threat_cards.get(pid), like=sim.get(pid), a3z=a3z_cards.get(pid), eh=eh_cards.get(pid), defense=def_cards.get(pid),
                           dossier=dos,
                           reel=sorted(reel.get(pid, []), key=lambda r: (r["date"], r["period"], r["t"]), reverse=True)), f, separators=(",", ":"),
                      default=lambda o: o.item() if hasattr(o, "item") else str(o))
    print(f"  players/: {len(plogs)} game logs")
    dump("tonight.json", dict(date=str(today), games=gm_out, props=props, headlines=headlines,
                              lineup_source=lu["source"], disp=M.DISP, p1cal=list(M.P1_CAL) if M.P1_CAL else None,
                              goalie_note="Starting goalies are ESPN's probable starters once posted; until then we use whoever has "
                                          "started most of the team's last five games. Starters are often confirmed only an hour or two before puck drop."))

    # ---- model report: full-season backtest (static) + this season walk-forward
    bt_static = os.path.join(SITE, "static", "backtest_20252026.json")
    model = json.load(open(bt_static)) if os.path.exists(bt_static) else {}
    try:
        dates = [x for x in sorted(cur["pg"].date.unique()) if x >= f"{CUR[:4]}-10-04"]
        P1, T1 = M.run_backtest(cur, dates, pri)
        model["this_season"] = dict(player_games=int(len(P1)), games=int(len(T1)),
                                    goal_pred=r(P1.p_goal.sum(), 0), goal_actual=int(P1.y_goal.sum()),
                                    pts_pred=r(P1.p_2pts.sum(), 0), pts_actual=int(P1.y_2.sum()),
                                    goal_ll=r(M.logloss(P1.y_goal, P1.p_goal), 4),
                                    goal_ll_base=r(M.logloss(P1.y_goal, P1.base_g), 4))
    except Exception as e:
        print("  this-season backtest skipped:", e)
    try:   # the live record: frozen pre-game prices graded against results (analysis/track.py)
        import track
        model["live"] = track.track(cur)
    except Exception as e:
        print("  live track record skipped:", e)
    try:   # the game simulator's assumptions against reality (analysis/sim_check.py scorecard)
        model["scorecard"] = json.load(open(os.path.join(ROOT, "data", "derived", "sim_scorecard.json")))
    except Exception as e:
        print(f"  scorecard skipped: {e!r}")
    try:   # how much of each stat is skill (analysis/stability.py, last full season): the "signal and noise" table
        model["stability"] = json.load(open(os.path.join(ROOT, "data", "derived", "stability.json")))
    except Exception as e:
        print(f"  stability table skipped: {e!r}")
    dump("model.json", model)

    # ---- in-game xG model for the live game page (ESPN feed, before MoneyPuck's numbers exist)
    import xg_live
    xg_live.train(os.path.join(OUTD, "xg_live.json"))

    # ---- fantasy roster
    cfg = json.load(open(os.path.join(SITE, "config.json")))
    week = [str(today + dt.timedelta(days=i)) for i in range(10)]
    team_days = {}
    for g in sched:
        if g["date"] in week:
            for t, o, h in ((g["away"], g["home"], False), (g["home"], g["away"], True)):
                team_days.setdefault(t, {})[g["date"]] = ("vs " if h else "@ ") + o
    roster = []
    for p in cfg["fantasy"]["roster"]:
        team = plist.team.get(p["id"]) if p["id"] in plist.index else p.get("team")
        roster.append(dict(id=p["id"], slot=p["slot"], team=team, name=names.get(p["id"], p.get("name")),
                           sched={d: team_days.get(team, {}).get(d) for d in week}))
    write_fantasy(dict(team_name=cfg["fantasy"]["team_name"], league=cfg["fantasy"]["league"],
                       days=week, roster=roster))
    dump("meta.json", meta)


if __name__ == "__main__":
    main()
