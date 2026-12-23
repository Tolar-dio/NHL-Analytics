"""The writer's queue: fact sheets for everything Claude should write (or rewrite) in its own voice.

Runs in the nightly workflow after site/build.py and write_stories.py, and publishes site/data/writer/queue.json
with the site (so nothing is committed and nothing secret is in it: only the derived, credited numbers the site
already shows). A scheduled Claude session reads it from the live site, writes in the voice described in
WRITING.md, and commits its pieces to data/stories/ and data/news/. The API writer (write_stories.py) stays as
the safety net: its version shows until the session's version lands, and fills in if a session never runs.

Items:
  recap     every game from the last three days without a session recap
  preview   every game on today's slate without a session preview for the current projected goalies
  player    skaters and goalies whose writeup is missing or stale (tonight's players and the Pulse names first)
  team      teams whose writeup is missing or older than a week (or who played since it was written)
  take      news stories from the last two days without a take of ours
  move      trades, staff changes and injuries to regulars from the last four days without a note
  feature   the weekly column and the player and team deep dives, when one is due
"""
import datetime as dt
import glob
import json
import os
import sys
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from write_stories import SEASON, STORY_VERSION, preview_facts, recap_facts, tidy  # noqa: E402
from writer_context import coverage, path as wpath, said, team_coverage  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site", "data")
STORIES = os.path.join(ROOT, "data", "stories", SEASON)
PLAYERS_PER_RUN = int(os.environ.get("WRITER_PLAYERS", "60"))
PLAYER_STALE_DAYS, TEAM_STALE_DAYS = 14, 7


def jl(p, default=None):
    try:
        return json.load(open(p))
    except Exception:
        return default


def by_session(p, goalies=None):
    d = jl(p)
    if not d or d.get("by") != "session":
        return False
    return not goalies or not d.get("goalies") or d["goalies"] == goalies


def age_days(iso):
    try:
        return (dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(iso)).total_seconds() / 86400
    except Exception:
        return 999


def player_facts(row, f, goalie=False):
    """One skater or goalie: season numbers, form, ranges, wins added, comps, path to the NHL, what's being said."""
    st = (f or {}).get("story") or {}
    # skater logs run oldest first and goalie logs newest first: sort, so the last ten are the latest ten in order
    log = sorted((f or {}).get("log") or [], key=lambda g: g.get("date") or "")
    eh, a3 = (f or {}).get("eh") or {}, (f or {}).get("a3z") or {}
    if isinstance(eh, list):   # goalies: one Evolving-Hockey row per season, not a card (Nov 9, 2026: this crashed the queue)
        seasons = [{k: r.get(k) for k in ("season", "gp", "gsax", "gar") if r.get(k) is not None} for r in eh if isinstance(r, dict)]
        value = dict(note="Evolving-Hockey's own goals saved above expected and goals above replacement by season; their scale differs from "
                          "ours, and this season's row is as of their last export, so its games may trail",
                     goalie_seasons=[r for r in seasons if len(r) > 1][-4:]) if any(len(r) > 1 for r in seasons) else None
    else:
        value = dict(season=eh.get("season"), war=eh.get("war"), notes=eh.get("notes")) if eh else None
    if not isinstance(a3, dict):
        a3 = {}
    season = dict(row)
    if goalie and season.get("sa"):   # tidy() rounds to two places, which turns .906 into .91: pass it preformatted
        season["sv_pct"] = f"{1 - season.get('ga', 0) / season['sa']:.3f}".lstrip("0")
    sv3 = lambda v: None if v is None else f"{v:.3f}".lstrip("0")
    net = dict(   # the goalie page's own reads; goalie files carry no story block, so without these the sheet was thin
        our_notes=(f or {}).get("notes"), last_season=(f or {}).get("prev"),
        by_shot_danger=[dict(band=x.get("label"), shots=x.get("shots"), goals=x.get("goals"), save_pct=sv3(x.get("sv")),
                             league_save_pct=sv3(x.get("lg_sv")), goals_saved_above_expected=x.get("gsax"))
                        for x in (f or {}).get("bands") or []] or None) if goalie else {}
    return tidy(dict(
        name=row["name"], team=row["team"], position="G" if goalie else row.get("pos"), **net,
        season=season, bio=st.get("bio"), form=st.get("form"), flags=st.get("flags"), story_lines=st.get("lines"),
        talent_range=(f or {}).get("range"), wins_added=(f or {}).get("wins"),
        plays_like=[dict(name=c["name"], team=c["team"], match=c["match"], shared=c["shared"]) for c in ((f or {}).get("like") or {}).get("comps", [])] or None,
        last_ten_games=[{k: g.get(k) for k in ("date", "opp", "home", "res", "gf", "ga", "toi", "g", "a", "sog", "ixg", "sv", "ga_g", "gsax")} for g in log[-10:]] or None,
        value_by_evolving_hockey=value,
        hand_tracking_by_all_three_zones=dict(season=a3.get("season"), notes=a3.get("notes")) if a3 else None,
        **wpath((f or {}).get("dossier"), notes=4, seasons=3, wiki_chars=600), **said(coverage(row["id"]), news=5, posts=3, videos=2, days=10),
    ))


def team_news(team, roster, days=14, players=4, per=4):
    """The biggest stories around a team right now, by how much is being written: its players with the most
    headlines in the last two weeks (a trade request, a suspension, an injury, a slump), plus the team's own
    coverage and reporters' posts. A preview or writeup that misses the top story here has missed the story."""
    rows = []
    for pid, name in roster:
        cov = coverage(pid) or {}
        heads = [n for n in cov.get("news", []) if age_days(n.get("d")) <= days]
        if heads:
            rows.append(dict(player=name, headlines_last_two_weeks=len(heads),
                             headlines=[dict(headline=n["t"], outlet=n.get("o"), date=(n.get("d") or "")[:10]) for n in heads[:per]]))
    rows.sort(key=lambda r: -r["headlines_last_two_weeks"])
    tc = said(team_coverage(team), news=6, posts=4, videos=2, days=days)
    return tidy(dict(most_written_about_players=rows[:players] or None, **tc))


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower().strip()


def main():
    now = dt.datetime.now(dt.timezone.utc)
    items, errors = [], []

    def safe(kind, ident, build):
        """One item's fact sheet. A sheet that fails is skipped and reported; it doesn't take the whole queue with it
        (Nov 9, 2026: one goalie's card crashed the script and the site published no queue at all)."""
        try:
            return build()
        except Exception as e:
            errors.append(dict(kind=kind, id=ident, error=repr(e)))
            print(f"::warning::writer queue: {kind} {ident} skipped: {e!r}")
            return None
    idx = jl(os.path.join(SITE, "games", "index.json"), [])
    cutoff = (now - dt.timedelta(days=3)).date().isoformat()
    for row in idx:
        if row["date"] < cutoff:
            continue
        out = os.path.join(STORIES, "recaps", f"{row['id']}.json")
        if by_session(out):
            continue
        g = jl(os.path.join(SITE, "games", f"{row['id']}.json"))
        if not g:
            continue
        def recap_sheet(g=g):
            facts = recap_facts(g)
            facts["win_probability"] = tidy(dict(goals_that_swung_it=[dict(team=x["team"], scorer=x.get("name"), period=x["period"],
                                                                           win_chance_before_pct=round(100 * x["before"]), after_pct=round(100 * x["after"]))
                                                                      for x in sorted((g.get("wp") or {}).get("goals", []), key=lambda x: -abs(x["swing"]))[:3]],
                                                 biggest_save=(g.get("wp") or {}).get("save"), most_wins_added=(g.get("wp") or {}).get("top")))
            return facts
        facts = safe("recap", row["id"], recap_sheet)
        if facts is None:
            continue
        items.append(dict(kind="recap", id=row["id"], date=row["date"], out=f"data/stories/{SEASON}/recaps/{row['id']}.json",
                          current=(jl(out) or {}).get("text"), facts=facts))

    tonight = jl(os.path.join(SITE, "tonight.json"), {})
    roster = {}
    for f in ("skaters.json", "goalies.json"):
        for r in jl(os.path.join(SITE, f), []):
            roster.setdefault(r["team"], []).append((r["id"], r["name"]))
    for pid, x in ((jl(os.path.join(SITE, "depth.json"), {}) or {}).get("players") or {}).items():
        if x.get("team") and x.get("name") and int(pid) not in {i for i, _ in roster.get(x["team"], [])}:
            roster.setdefault(x["team"], []).append((int(pid), x["name"]))
    news_cache = {}
    tn = lambda t: news_cache.setdefault(t, team_news(t, roster.get(t, [])))
    for it in items:   # recaps: what each team's season is about, so a game is told inside its story
        if it["kind"] == "recap":
            it["facts"]["biggest_stories_around_each_team"] = safe("recap stories", it["id"], lambda: {t: tn(t) for t in (it["facts"].get("away"), it["facts"].get("home")) if t})
    race = {r["team"]: r for r in (jl(os.path.join(SITE, "race.json"), {}) or {}).get("rows", [])}
    for p_path in sorted(glob.glob(os.path.join(SITE, "previews", "*.json"))):
        p = jl(p_path)
        if not p or p["id"] not in {g["id"] for g in tonight.get("games", [])}:
            continue
        goalies = [((p.get("goalies") or {}).get(t) or {}).get("id") for t in (p["away"], p["home"])]
        out = os.path.join(STORIES, "previews", tonight.get("date", ""), f"{p['id']}.json")
        if by_session(out, goalies):
            continue
        facts = safe("preview", p["id"], lambda: preview_facts(p))
        if facts is None:
            continue
        facts["playoff_race"] = {t: {k: race[t].get(k) for k in ("pts", "xpts", "proj", "playoffs", "division")} for t in (p["away"], p["home"]) if t in race} or None
        facts["biggest_stories_around_each_team"] = safe("preview stories", p["id"], lambda: {t: tn(t) for t in (p["away"], p["home"])})
        items.append(dict(kind="preview", id=p["id"], date=tonight.get("date"), goalies=goalies,
                          out=f"data/stories/{SEASON}/previews/{tonight.get('date')}/{p['id']}.json",
                          current=(jl(out) or {}).get("text"), facts=facts))

    # players: tonight's first, then the Pulse names, then everyone else with a stale or missing writeup
    sk = {r["id"]: r for r in jl(os.path.join(SITE, "skaters.json"), [])}
    gk = {r["id"]: r for r in jl(os.path.join(SITE, "goalies.json"), [])}
    pulse = jl(os.path.join(SITE, "pulse.json"), {}) or {}
    tonight_ids = [p["id"] for p in sorted(tonight.get("props", []), key=lambda p: -p.get("p_1pt", 0))]
    tonight_ids += [g.get(f"{s}_goalie") for g in tonight.get("games", []) for s in ("away", "home")]
    pulse_ids = [x.get("id") for lst in pulse.values() if isinstance(lst, list) for x in lst if isinstance(x, dict)]
    order = list(dict.fromkeys([i for i in tonight_ids + pulse_ids if i] + sorted(sk, key=lambda i: -sk[i].get("pts", 0)) + list(gk)))
    # a player back from a long absence whose writeup predates his return goes first: it still says he's hurt
    # (Dec 22, 2026: MacKinnon's page read "right now is the wait" two days after he came back)
    def returned(pid):
        old = jl(os.path.join(STORIES, "writeups", "players", f"{pid}.json")) or {}
        if not old.get("written") or old.get("gp") == sk[pid].get("gp"):
            return False
        f = jl(os.path.join(SITE, "players", f"{pid}.json"))
        ds = sorted(x["date"] for x in ((f or {}).get("log") or []) if x.get("date"))
        return (len(ds) > 1 and old["written"][:10] <= ds[-1]
                and (dt.date.fromisoformat(ds[-1]) - dt.date.fromisoformat(ds[-2])).days >= 14)
    back = [i for i in order if i in sk and returned(i)]
    # then players who have gone out since theirs was written: their page mustn't talk as if they're playing
    # (Dec 23, 2026: 29 of them, Rantanen and Sorokin included)
    hist = jl(os.path.join(ROOT, "data", "injuries", "history.json"), {}) or {}
    newest = max((h.get("last") or "" for h in hist.values()), default="")
    out_since = {norm(h["name"]): (h.get("first") or "")[:10] for h in hist.values()
                 if h.get("out") and (h.get("last") or "")[:10] >= newest[:10]}
    def newly_out(pid):
        since = out_since.get(norm((sk.get(pid) or gk.get(pid) or {}).get("name", "")))
        old = jl(os.path.join(STORIES, "writeups", "players", f"{pid}.json")) or {}
        return bool(since and old.get("written") and old["written"][:10] <= since)
    hurt = [i for i in order if i not in back and newly_out(i)]
    # and the most out of date, so nobody's sits for weeks behind tonight's names
    def behind(pid):
        old = jl(os.path.join(STORIES, "writeups", "players", f"{pid}.json")) or {}
        return ((sk.get(pid) or gk.get(pid) or {}).get("gp") or 0) - (old.get("gp") or 0) + age_days(old.get("written")) / 7 if old else 99
    first = back + hurt
    oldest = sorted((i for i in order if i not in first and behind(i) >= 6), key=behind, reverse=True)[:20]
    first += oldest
    order = first + [i for i in order if i not in first]
    n = 0
    for pid in order:
        if n >= PLAYERS_PER_RUN:
            break
        goalie = pid in gk and pid not in sk
        row = gk.get(pid) if goalie else sk.get(pid)
        if not row or (row.get("gp") or 0) < 3:
            continue
        out = os.path.join(STORIES, "writeups", "players", f"{pid}.json")
        old = jl(out) or {}
        if old.get("by") == "session" and age_days(old.get("written")) < PLAYER_STALE_DAYS and old.get("gp") == row.get("gp") and pid not in tonight_ids[:40]:
            continue
        if old.get("by") == "session" and age_days(old.get("written")) < 2 and pid not in back and pid not in hurt:
            continue
        f = jl(os.path.join(SITE, "goalies" if goalie else "players", f"{pid}.json"))
        facts = safe("player", pid, lambda: player_facts(row, f, goalie))
        if facts is None:
            continue
        h = next((h for h in hist.values() if norm(h["name"]) == norm(row.get("name", "")) and h.get("out") and (h.get("last") or "")[:10] >= newest[:10]), None)
        if h:
            facts["injury"] = dict(status=h.get("status"), listed_since=(h.get("first") or "")[:10], expected_back=h.get("back"), source="ESPN")
        items.append(dict(kind="player", id=pid, gp=row.get("gp"), out=f"data/stories/{SEASON}/writeups/players/{pid}.json",
                          current=old.get("text"), facts=facts))
        n += 1

    teams = {t["team"]: t for t in jl(os.path.join(SITE, "teams.json"), [])}
    prof = jl(os.path.join(SITE, "team_profiles.json"), {}) or {}
    for t, row in sorted(teams.items()):
        out = os.path.join(STORIES, "writeups", "teams", f"{t}.json")
        old = jl(out) or {}
        if old.get("by") == "session" and age_days(old.get("written")) < TEAM_STALE_DAYS and old.get("gp") == row.get("gp"):
            continue
        tp = jl(os.path.join(SITE, "tactics", f"{t}.json"), {}) or {}
        facts = safe("team", t, lambda: tidy(dict(team=t, standings=row, profile=prof.get(t), playoff_race=race.get(t), biggest_stories=tn(t),
                                                  top_lines=(tp.get("lines") or [])[:3], top_pairs=(tp.get("pairs") or [])[:2], style=tp.get("style"),
                                                  **said(team_coverage(t), news=6, posts=4, videos=3, days=10))))
        if facts is None:
            continue
        items.append(dict(kind="team", id=t, gp=row.get("gp"), out=f"data/stories/{SEASON}/writeups/teams/{t}.json", current=old.get("text"), facts=facts))

    # news takes, and notes on trades, staff changes and injuries to regulars. The session is the only writer of these now;
    # `base` holds the fields the file needs besides the text.
    news = jl(os.path.join(ROOT, "data", "news", "index.json"), {}) or {}
    depth = (jl(os.path.join(SITE, "depth.json"), {}) or {}).get("players") or {}
    person = lambda p: sk.get(p["id"]) or gk.get(p["id"])
    minutes = lambda ps: [dict(player=depth[str(p["id"])]["name"], his_role=depth[str(p["id"])].get("role"), summary=depth[str(p["id"])]["text"])
                          for p in ps if (depth.get(str(p["id"])) or {}).get("text")] or None
    for st in (news.get("stories") or [])[:40]:
        ids = st.get("ids") or [st.get("id")]
        done = next((f"data/news/{i}.json" for i in ids if os.path.exists(os.path.join(ROOT, "data", "news", f"{i}.json"))), None)
        if age_days(st.get("latest") or st.get("published")) > 2 or (done and (jl(os.path.join(ROOT, done)) or {}).get("by") == "session"):
            continue
        players = [person(p) for p in st.get("players", []) if person(p)]
        if not players and not 1 <= len(st.get("teams") or []) <= 2:
            continue
        facts = safe("take", st.get("id"), lambda: tidy(dict(
            reports=[dict(outlet=i.get("source"), headline=i.get("title"), summary=i.get("desc"), published=i.get("published")) for i in (st.get("items") or [])[:5]],
            players=players[:4] or None, teams=[teams[t] for t in st.get("teams", []) if t in teams] or None,
            who_gets_his_minutes=minutes(st.get("players", [])) if st.get("family") == "injury" else None)))
        if facts is not None:
            items.append(dict(kind="take", id=st["id"], out=done or f"data/news/{st['id']}.json", base=dict(id=st["id"], headline=st["title"]),
                              current=st.get("take"), facts=facts))
    for m in (news.get("moves") or [])[:80]:
        out = f"data/news/moves/{m['id']}.json"
        regular = m["kind"] == "injury" and any(str(p["id"]) in depth for p in m.get("players", []))
        if (m["kind"] not in ("trade", "staff") and not regular) or age_days(m["date"] + "T12:00:00+00:00") > 4 or os.path.exists(os.path.join(ROOT, out)):
            continue
        facts = safe("move", m["id"], lambda: tidy(dict(date=m["date"], transaction=[dict(team=i["team"], announcement=i["text"]) for i in m["items"]],
            players=[person(p) for p in m.get("players", []) if person(p)][:4] or None, teams=[teams[t] for t in m.get("teams", []) if t in teams] or None,
            who_gets_his_minutes=minutes(m.get("players", [])) if regular else None)))
        if facts is not None:
            items.append(dict(kind="move", id=m["id"], out=out, base=dict(id=m["id"], date=m["date"]), facts=facts))

    # the weekly column and the deep dives (the choice of subject and the fact sheets are write_features.py's)
    import write_features as WF
    day = WF.today_local()
    for kind, key in safe("feature", "due", lambda: WF.due(WF.existing(), day)) or []:
        got = safe("feature", key, lambda: WF.brief(kind, key, day))
        if not got or not got[0]:
            continue
        facts, task, _, subject, tms, slug = got
        items.append(dict(kind="feature", id=slug, out=f"data/stories/{SEASON}/features/{slug}.json",
                          base=dict(slug=slug, kind=kind, date=str(day), subject=subject, teams=[t for t in tms if t]),
                          brief=task.replace("JSON facts:", "").strip(), facts=facts))

    os.makedirs(os.path.join(SITE, "writer"), exist_ok=True)
    q = dict(made=now.isoformat(timespec="seconds"), season=SEASON, story_version=STORY_VERSION, slate_date=tonight.get("date"),
             counts={k: sum(1 for i in items if i["kind"] == k) for k in ("preview", "recap", "feature", "take", "move", "team", "player")},
             errors=errors or None, items=items)
    json.dump(q, open(os.path.join(SITE, "writer", "queue.json"), "w"), separators=(",", ":"), default=str)
    print("writer queue:", q["counts"], f"{os.path.getsize(os.path.join(SITE, 'writer', 'queue.json')) // 1024} KB", f"({len(errors)} skipped)" if errors else "")


if __name__ == "__main__":
    main()
