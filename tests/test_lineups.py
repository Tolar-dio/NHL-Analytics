"""Regression tests for tonight's lineups (site/build.py expected_lineups / check_lineup_teams).

Dec 1, 2026: Dylan Larkin was on Detroit's injury report (suspended, refusing to play), was traded to
Montreal on Nov 22 and dropped off Detroit's report. The injury history read that as "cleared" and the
build priced him as a returning Red Wing while he was playing for Montreal. Run: python -m pytest tests
"""
import datetime as dt
import os
import sys
import types

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "analysis"))
sys.path.insert(0, os.path.join(ROOT, "site"))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build  # noqa: E402
import espn as real_espn  # noqa: E402

TODAY = dt.date(2026, 12, 1)
LARKIN, RASMUSSEN, SUZUKI, SEIDER = 8477946, 8479992, 8480018, 8481542
NAMES = {LARKIN: "Dylan Larkin", RASMUSSEN: "Michael Rasmussen", SUZUKI: "Nick Suzuki", SEIDER: "Moritz Seider"}


def fake_espn(injuries, history, rosters):
    m = types.SimpleNamespace()
    m.bare = real_espn.bare
    m.injuries = lambda: injuries
    m.update_history = lambda cur, write=False: history
    m.returning = lambda hist, cur: real_espn.returning(hist, cur, now=dt.datetime(2026, 12, 1, 12, tzinfo=dt.timezone.utc))
    m.probables = lambda today: {}
    m.roster = lambda team: rosters[team]
    return m


def tables():
    rows = []
    # Larkin's last DET game in October, then four games for MTL after the trade
    rows.append((2026020187, "2026-10-26", LARKIN, "DET", "F"))
    for gid, d in [(2026020379, "2026-11-23"), (2026020397, "2026-11-25"), (2026020415, "2026-11-28"), (2026020435, "2026-11-30")]:
        rows += [(gid, d, LARKIN, "MTL", "F"), (gid, d, SUZUKI, "MTL", "F")]
    for gid, d in [(2026020380, "2026-11-24"), (2026020400, "2026-11-26"), (2026020420, "2026-11-29")]:
        rows += [(gid, d, RASMUSSEN, "DET", "F"), (gid, d, SEIDER, "DET", "D")]
    pgc = pd.DataFrame(rows, columns=["game_id", "date", "player_id", "team", "pos"])
    empty = pd.DataFrame(columns=["game_id", "date", "player_id", "team", "pos"])
    g = pd.DataFrame(columns=["player_id", "team", "date"])
    return pgc, empty, g


HISTORY = {"3114755": {"name": "Dylan Larkin", "team": "DET", "pos": "F", "out": True, "status": "Injured Reserve",
                       "first": "2026-10-29T17:02+00:00", "last": "2026-11-23T01:22+00:00",
                       "last_out": "2026-11-23T01:22+00:00", "back": "2026-12-20"}}
ROSTERS = {"DET": [("Michael Rasmussen", "F"), ("Moritz Seider", "D")],
           "MTL": [("Dylan Larkin", "F"), ("Nick Suzuki", "F")]}


def run(monkeypatch, rosters):
    monkeypatch.setitem(sys.modules, "espn", fake_espn([], HISTORY, rosters))
    pgc, prev, g = tables()
    return build.expected_lineups(["DET", "MTL"], pgc, prev, g, g, NAMES, TODAY)


def test_traded_player_not_returned_to_old_team(monkeypatch):
    lu = run(monkeypatch, ROSTERS)
    assert LARKIN not in lu["pool"]["DET"]
    assert LARKIN not in lu["strength"]["DET"]
    assert not any(r["id"] == LARKIN and r["team"] == "DET" for r in lu["returning"])
    assert lu["pool"]["MTL"][LARKIN][0] == "last"


def test_without_rosters_last_game_team_still_blocks_old_team(monkeypatch):
    # ESPN roster call failed for every team: his latest game (MTL) must still keep him off DET
    def broken(team):
        raise RuntimeError("roster down")
    monkeypatch.setitem(sys.modules, "espn", fake_espn([], HISTORY, {}))
    sys.modules["espn"].roster = broken
    pgc, prev, g = tables()
    lu = build.expected_lineups(["DET", "MTL"], pgc, prev, g, g, NAMES, TODAY)
    assert LARKIN not in lu["pool"]["DET"]


def test_check_drops_player_listed_for_wrong_team():
    lu = dict(pool={"DET": {LARKIN: ("returning", "x"), SEIDER: ("last", "")}, "MTL": {SUZUKI: ("last", "")}},
              strength={"DET": [LARKIN, SEIDER], "MTL": [SUZUKI]}, extra={LARKIN: "DET"},
              returning=[dict(id=LARKIN, team="DET", name="Dylan Larkin", note="x")])
    build.check_lineup_teams(lu, {LARKIN: "MTL", SEIDER: "DET", SUZUKI: "MTL"},
                             {"DET": {SEIDER}, "MTL": {LARKIN, SUZUKI}}, NAMES)
    assert LARKIN not in lu["pool"]["DET"] and LARKIN not in lu["strength"]["DET"]
    assert LARKIN not in lu["extra"] and lu["returning"] == []
    assert SEIDER in lu["pool"]["DET"]


def test_check_drops_duplicate_team():
    lu = dict(pool={"DET": {LARKIN: ("last", "")}, "MTL": {LARKIN: ("last", "")}},
              strength={"DET": [LARKIN], "MTL": [LARKIN]}, extra={}, returning=[])
    build.check_lineup_teams(lu, {}, {}, NAMES)
    assert sum(LARKIN in p for p in lu["pool"].values()) == 1
