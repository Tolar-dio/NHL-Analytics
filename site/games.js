/* Game catalogue, game pages and same-day previews. Loaded after app.js and
   reuses its helpers ($, esc, pct, signed, num, fair, table, sortRows, ...). */
"use strict";

const cache = {};
async function getJSON(path) {
  if (!cache[path]) {
    const once = () => fetch(path, { cache: "no-cache" }).then((r) => { if (!r.ok) throw Object.assign(new Error(path), { status: r.status }); return r.json(); });
    // a dropped connection gets a second try, and a failure is never remembered; only a 404 means the page isn't there
    cache[path] = once().catch((e) => (e.status === 404 ? Promise.reject(e) : new Promise((ok) => setTimeout(ok, 700)).then(once)))
      .catch((e) => { delete cache[path]; throw e; });
  }
  return cache[path];
}
const endTag = (e) => (e && e !== "REG" ? ` <span class="end">${e}</span>` : "");
const shortDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const headshot = (url, alt) => url ? `<img class="mug" src="${esc(url)}" alt="${esc(alt)}" loading="lazy" width="40" height="40">` : `<span class="mug mug-empty" aria-hidden="true"></span>`;
const strengthLabel = { ev: "Even strength", pp: "Power play", sh: "Shorthanded", en: "Empty net" };
const PER = (p, type) => (type === "SO" ? "SO" : type === "OT" || p > 3 ? "OT" : ["", "1st", "2nd", "3rd"][p]);
const PEN_NAMES = {
  "delaying-game-puck-over-glass": "delay of game (puck over glass)", "delaying-game-unsuccessful-challenge": "delay of game (failed challenge)",
  "delaying-game-face-off-violation": "delay of game (faceoff)", "too-many-men-on-the-ice": "too many men",
  "interference-goalkeeper": "goalie interference", "high-sticking-double-minor": "high-sticking (double minor)",
  "roughing-removing-opponents-helmet": "roughing (removing a helmet)", "illegal-check-to-head": "illegal check to the head",
};
const penName = (k) => PEN_NAMES[k] || (k || "penalty").replace(/^ps-/, "penalty shot: ").replace(/-/g, " ");

// Period-by-period box: goals, shots on goal and expected goals for both teams
function linescore(g) {
  const cols = (g.lines || []).map((x) => ({ p: x.p, type: x.type, label: PER(x.p, x.type) }));
  if (!cols.length) return "";
  const sog = Object.fromEntries((g.sog_periods || []).map((x) => [x.p, x]));
  const xg = Object.fromEntries((g.periods || []).map((x) => [x.p, x]));
  const byP = Object.fromEntries(g.lines.map((x) => [x.p, x]));
  const cell = (v) => `<td>${v ?? ""}</td>`;
  const row = (label, team, side, get, total, cls = "") => `<tr class="${cls}">${label}<th scope="row">${team}</th>${cols.map((c) => cell(get(c, side))).join("")}<td class="tot">${total}</td></tr>`;
  const sum = (arr) => arr.reduce((a, b) => a + (b || 0), 0);
  const sogTot = (side) => sum((g.sog_periods || []).map((x) => x[side]));
  const goalWin = g.h > g.a ? "h" : "a";
  return `<div class="table-wrap ls-wrap"><table class="linescore">
    <thead><tr><th></th><th></th>${cols.map((c) => `<th>${c.label}</th>`).join("")}<th class="tot">Total</th></tr></thead>
    <tbody>
      ${row(`<th rowspan="2" class="grp">Goals</th>`, g.away, "a", (c) => byP[c.p]?.a, g.a, goalWin === "a" ? "won" : "")}
      ${row("", g.home, "h", (c) => byP[c.p]?.h, g.h, goalWin === "h" ? "won" : "")}
      ${row(`<th rowspan="2" class="grp">Shots</th>`, g.away, "a", (c) => (c.type === "SO" ? "" : sog[c.p]?.a), sogTot("a"), "brk")}
      ${row("", g.home, "h", (c) => (c.type === "SO" ? "" : sog[c.p]?.h), sogTot("h"))}
      ${row(`<th rowspan="2" class="grp">xG</th>`, g.away, "a", (c) => (xg[c.p] ? num(xg[c.p].xg_a, 2) : ""), num(g.xg_a, 2), "brk")}
      ${row("", g.home, "h", (c) => (xg[c.p] ? num(xg[c.p].xg_h, 2) : ""), num(g.xg_h, 2))}
    </tbody></table></div>`;
}

function shootoutTable(g) {
  const A = g.shootout.filter((x) => x.team === g.away), H = g.shootout.filter((x) => x.team === g.home);
  const n = Math.max(A.length, H.length);
  const cell = (x) => !x ? "<td></td>" : `<td><b>${esc(x.name)}</b> <span class="${x.result === "goal" ? "goal-word" : "dim"}">${x.result === "goal" ? "scored" : "stopped"}</span></td>`;
  return `<div class="table-wrap"><table class="so-table"><thead><tr><th>Round</th><th>${g.away}</th><th>${g.home}</th></tr></thead><tbody>
    ${Array.from({ length: n }, (_, i) => `<tr><td>${i + 1}</td>${cell(A[i])}${cell(H[i])}</tr>`).join("")}</tbody></table></div>`;
}

function penaltyList(g) {
  if (!g.penalties || !g.penalties.length) return `<p class="note">No penalties.</p>`;
  return `<ol class="pen-list">${g.penalties.map((x) => `<li><span class="gi-when">${PER(x.period)} ${esc(x.t || "")}</span>
    <b>${esc(x.who || "Bench")}</b> <span class="gi-team">${x.team}</span> <span class="dim">${esc(penName(x.what))}, ${x.dur} min</span></li>`).join("")}</ol>`;
}

// ------------------------------------------------------------------ charts
function rinkChrome(leftLabel, rightLabel) {
  const half = (s) => `<circle class="circle" cx="${s * 69}" cy="-22" r="15"/><circle class="circle" cx="${s * 69}" cy="22" r="15"/>
    <circle class="dot" cx="${s * 69}" cy="-22" r="0.6"/><circle class="dot" cx="${s * 69}" cy="22" r="0.6"/>
    <circle class="dot" cx="${s * 20}" cy="-22" r="0.6"/><circle class="dot" cx="${s * 20}" cy="22" r="0.6"/>
    <line class="goalline" x1="${s * 89}" y1="-36.7" x2="${s * 89}" y2="36.7"/>
    <path class="crease" d="M${s * 89},-4 L${s * 85.5},-4 A6,6 0 0 ${s > 0 ? 0 : 1} ${s * 85.5},4 L${s * 89},4 Z"/>
    <rect class="net" x="${s > 0 ? 89 : -92.3}" y="-3" width="3.3" height="6" rx="0.8"/>
    <rect class="blueline" x="${s > 0 ? 25 : -26}" y="-42.5" width="1" height="85"/>`;
  return `<path class="boards" d="M-72,-42.5 L72,-42.5 A28,28 0 0 1 100,-14.5 L100,14.5 A28,28 0 0 1 72,42.5 L-72,42.5 A28,28 0 0 1 -100,14.5 L-100,-14.5 A28,28 0 0 1 -72,-42.5 Z"/>
    <rect class="redline" x="-0.5" y="-42.5" width="1" height="85"/><circle class="circle" cx="0" cy="0" r="15"/>
    ${half(1)}${half(-1)}
    ${leftLabel ? `<text class="zone-label" x="-50" y="-44" text-anchor="middle" style="font-size:3.4px;font-weight:700">${leftLabel}</text>` : ""}
    ${rightLabel ? `<text class="zone-label" x="50" y="-44" text-anchor="middle" style="font-size:3.4px;font-weight:700">${rightLabel}</text>` : ""}`;
}

function fullRinkSVG(shots, away, home) {
  return `<svg class="chart rink" viewBox="-101 -46 202 92" role="img" aria-label="Both teams' shots: ${away} shooting left, ${home} shooting right">
    ${rinkChrome(`${away} shooting this way`, `${home} shooting this way`)}${shotDots(shots, 1, 0.6, 3)}</svg>`;
}
// a game's shot map with tap-for-details (live pages pass ESPN's names and no goal list)
function gameShotMap(g, shots, names) {
  const nm = { ...names };
  for (const x of g.goalies || []) if (x.id) nm[x.id] = x.name;
  return shotMap(fullRinkSVG(shots, g.away, g.home), shots, { kind: "game", names: nm, away: g.away, home: g.home, goals: g.goals, seqs: g.seqs, game: g.seqs ? g : null, live: !!g.live });
}

function flowChart(g) {
  const W = mainW(1000), H = Math.max(240, Math.round(W * 0.3)), m = { l: 40, r: 56, t: 14, b: 32 };
  const shots = [...g.shots].sort((a, b) => a[5] - b[5]);
  const end = g.end === "REG" ? 3600 : Math.max(3600, ...shots.map((s) => s[5] + 30), 3900);
  const series = { 0: [[0, 0]], 1: [[0, 0]] }, tot = { 0: 0, 1: 0 }, goals = [];
  shots.forEach((s) => {
    const k = s[4];
    series[k].push([s[5], tot[k]]);
    tot[k] += s[2] / 1000;
    series[k].push([s[5], tot[k]]);
    if (s[3]) goals.push({ k, t: s[5], v: tot[k], pid: s[6] });
  });
  const stop = g.now != null ? Math.min(g.now, end) : end;   // live games: lines stop at the current game time
  series[0].push([stop, tot[0]]); series[1].push([stop, tot[1]]);
  const ymax = Math.max(1, tot[0], tot[1]) * 1.08;
  const X = (t) => m.l + (t / end) * (W - m.l - m.r), Y = (v) => H - m.b - (v / ymax) * (H - m.t - m.b);
  const path = (pts) => "M" + pts.map(([t, v]) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join(" L");
  const periods = [1200, 2400, 3600].filter((t) => t < end).map((t, i) => `<line class="grid" x1="${X(t)}" x2="${X(t)}" y1="${m.t}" y2="${H - m.b}"/>`);
  const plabels = ["1st", "2nd", "3rd", "OT"].map((l, i) => i * 1200 < end ? `<text x="${X(Math.min(i * 1200 + 600, (i * 1200 + end) / 2))}" y="${H - 10}" text-anchor="middle">${l}</text>` : "");
  const yt = ticks(0, ymax, 4).map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(1)}</text>`);
  const col = { 1: "var(--blue)", 0: "var(--ink)" };
  const dots = goals.map((q) => `<g data-tip="${esc(`<b>Goal</b> ${esc((D._names && D._names[q.pid]) || "")}, ${Math.floor(q.t / 60)}:${String(q.t % 60).padStart(2, "0")} elapsed`)}">
    <circle cx="${X(q.t)}" cy="${Y(q.v)}" r="10" fill="transparent"/><circle cx="${X(q.t)}" cy="${Y(q.v)}" r="5" fill="var(--red)" stroke="var(--sheet)" stroke-width="2"/></g>`);
  const endLbl = (k, abbr) => `<text class="lbl" x="${W - m.r + 6}" y="${Y(tot[k]) + 4}">${abbr} ${tot[k].toFixed(2)}</text>`;
  const lblGap = Math.abs(Y(tot[0]) - Y(tot[1])) < 14;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Expected goals building through the game">
    ${yt.join("")}${periods.join("")}
    <path d="${path(series[0])}" fill="none" stroke="${col[0]}" stroke-width="2" stroke-linejoin="round"/>
    <path d="${path(series[1])}" fill="none" stroke="${col[1]}" stroke-width="2" stroke-linejoin="round"/>
    ${dots.join("")}${lblGap ? "" : endLbl(0, g.away) + endLbl(1, g.home)}${plabels.join("")}</svg>`;
}

// ------------------------------------------------------------------ catalogue
const SORTS = {
  newest: { label: "Newest", fn: (a, b) => b.date.localeCompare(a.date) || b.id - a.id },
  robbed: { label: "Won while outplayed", fn: (a, b) => a.w_deserve - b.w_deserve },
  chaos: { label: "Most chances", fn: (a, b) => b.chaos - a.chaos },
  close: { label: "Coin flips", fn: (a, b) => Math.abs(a.dtw_home - 0.5) - Math.abs(b.dtw_home - 0.5) },
};
function gameRow(x, team) {
  const w = x.winner, lab = (t, sc) => `<span class="${t === w ? "won" : ""}">${t} ${sc}</span>`;
  // from a team's point of view, show that team's share; otherwise the winner's
  const who = team || w;
  const share = who === x.home ? x.dtw_home : 1 - x.dtw_home;
  const won = who === w;
  const flag = won && share < 0.35 ? `<span class="tag">${team ? "Stole one" : "Outplayed and won"}</span>`
    : team && !won && share > 0.65 ? `<span class="tag">Deserved better</span>` : "";
  const persp = team ? (won ? "W" : x.end !== "REG" ? "OTL" : "L") : "";
  return `<li><a class="game-row" href="#game/${x.id}">
    <span class="gr-date">${shortDate(x.date)}${persp ? ` <b class="res res-${persp}">${persp}</b>` : ""}</span>
    <span class="gr-score">${lab(x.away, x.a)} <span class="dim">at</span> ${lab(x.home, x.h)}${endTag(x.end)}</span>
    <span class="gr-deserve" data-tip="${esc(`Replaying every shot, ${who} wins ${pct(share)} of the time.`)}">
      <span class="bar-track"><span class="bar-fill" style="width:${100 * share}%"></span></span><span>${who} deserved ${pct(share)}</span></span>
    <span class="gr-blurb">${flag}${x.blurb ? esc(x.blurb) : x.star ? `Top performer: ${esc(x.star)}` : ""}</span></a></li>`;
}
async function renderGames(view) {
  view.innerHTML = `<p class="empty">Loading the season's games…</p>`;
  const idx = await getJSON("data/games/index.json");
  S.gTeam ||= "all"; S.gSort ||= "newest"; S.gLimit ||= 40;
  const draw = () => {
    let rows = idx.filter((x) => S.gTeam === "all" || x.away === S.gTeam || x.home === S.gTeam);
    rows = [...rows].sort(SORTS[S.gSort].fn);
    $("#gameList").innerHTML = rows.slice(0, S.gLimit).map((x) => gameRow(x, S.gTeam === "all" ? null : S.gTeam)).join("") ||
      `<li class="empty">No games yet for that team.</li>`;
    $("#gMore").hidden = rows.length <= S.gLimit;
  };
  const teams = [...new Set(idx.flatMap((x) => [x.away, x.home]))].sort();
  view.innerHTML = `<section class="zone">
      <h1>Every game, replayed</h1>
      <p class="lede">All ${idx.length} games this season, each with every shot, how the chances piled up, player-by-player numbers and a replay of every goal. "Deserved" replays each game's shots thousands of times and counts how often the winner still wins: under 35% means they got away with one. <a href="#goals">Watch every goal from the latest night</a>.</p>
      <div class="controls">
        <select id="gTeam" aria-label="Team"><option value="all">All teams</option>${teams.map((t) => `<option value="${t}" ${S.gTeam === t ? "selected" : ""}>${esc(teamName(t))}</option>`).join("")}</select>
        <div class="chips" role="group" aria-label="Sort games">${Object.entries(SORTS).map(([k, v]) => `<button type="button" class="chip" data-gsort="${k}" aria-pressed="${S.gSort === k}">${v.label}</button>`).join("")}</div>
      </div>
      <ul class="game-list" id="gameList"></ul>
      <div class="controls" style="margin-top:10px"><button type="button" class="chip" id="gMore">Show more games</button></div>
    </section>`;
  draw();
  $("#gTeam").addEventListener("change", (e) => { S.gTeam = e.target.value; draw(); });
  $("#gMore").addEventListener("click", () => { S.gLimit += 40; draw(); });
  $$("[data-gsort]", view).forEach((b) => b.addEventListener("click", () => { S.gSort = b.dataset.gsort; $$("[data-gsort]", view).forEach((x) => x.setAttribute("aria-pressed", x === b)); draw(); }));
}

// ------------------------------------------------------------------ game page
async function renderGame(view, id, sub) {
  view.innerHTML = `<p class="empty">Loading the game…</p>`;
  let g;
  try { g = await getJSON(`data/games/${id}.json`); } catch (e) { if (e.status !== 404) throw e; view.innerHTML = `<section class="zone"><p class="crumbs"><a href="#games">All games</a></p><h1>Game not found</h1><p class="lede">Games get their page the morning after they're played. Every finished one is on the <a href="#games">Games</a> page, and tonight's are on <a href="#tonight">Tonight</a>.</p></section>`; return; }
  D._names = Object.fromEntries(g.players.map((p) => [p.id, p.name]));
  const winner = g.h > g.a ? g.home : g.away, dtwW = winner === g.home ? g.dtw_home : 1 - g.dtw_home;
  const ts = g.team_stats || {};
  const stat = (label, a, h, tipTxt) => `<div class="vs"${tipTxt ? ` data-tip="${esc(tipTxt)}"` : ""}><span>${a ?? "–"}</span><b>${label}</b><span>${h ?? "–"}</span></div>`;
  const goalItem = (x) => `<li class="goal-item">
      ${headshot(x.headshot, x.name)}
      <div><div class="gi-top"><span class="gi-when">${x.ptype === "OT" ? "OT" : ["", "1st", "2nd", "3rd"][x.period] || `P${x.period}`} ${esc(x.t)}</span> <b>${esc(x.name)}</b> <span class="dim">(${x.num})</span> <span class="gi-team">${x.team}</span></div>
        <div class="gi-sub">${x.assists.length ? `from ${x.assists.map((a) => esc(a.name)).join(" and ")}` : "unassisted"}. ${esc(strengthLabel[x.strength] || x.strength)}, ${esc(x.shot || "shot")}${x.xg != null ? `, a ${pct(x.xg)} chance` : ""}. <span class="dim">${g.away} ${x.score.split("-")[0]}, ${g.home} ${x.score.split("-")[1]}</span></div></div>
      <span class="gi-acts">${g.seqs && g.seqs[String(x.eid)] ? `<button type="button" class="watch replay" data-replay="${x.eid}">Replay</button>` : ""}
      ${x.clip ? `<a class="watch" href="${esc(x.clip)}" target="_blank" rel="noopener">Watch</a>` : ""}</span></li>`;
  const pcols = [
    { key: "name", label: "Player", fmt: (r) => `${playerLink(r.id, r.name)}<span class="sub">${r.pos}</span>` },
    { key: "gs", label: lgSm("Game score", "Score"), fmt: (r) => num(r.gs, 2) },
    { key: "toi", label: "TOI", fmt: (r) => num(r.toi, 1) },
    { key: "g", label: "G" }, { key: "a", label: "A" }, { key: "sog", label: "Shots" },
    { key: "ixg", label: "xG", fmt: (r) => num(r.ixg, 2) },
    { key: "xgdiff", label: "On-ice xG ±", fmt: (r) => divCell(r.xgdiff, 1.5, 2), cls: "hide-sm" },
    { key: "hits", label: "Hits", cls: "hide-sm" }, { key: "blk", label: "Blocks", cls: "hide-sm" },
  ];
  S.gpSort ||= { key: "gs", dir: -1 };
  const so = g.shootout && g.shootout.length;
  const drawP = () => {
    for (const [team, el] of [[g.away, "#pAway"], [g.home, "#pHome"]]) {
      const rows = sortRows(g.players.filter((p) => p.team === team).map((p) => ({ ...p, xgdiff: (p.xgf ?? 0) - (p.xga ?? 0) })), S.gpSort);
      $(el).innerHTML = table(rows, pcols, S.gpSort, "p" + team);
      bindSort($(el), S.gpSort, drawP);
    }
  };
  view.innerHTML = `
    <section class="zone page-head tcol" style="${tc2(g.away, g.home)}">
      <p class="crumbs"><a href="#games">All games</a></p>
      <h1><span class="t-a">${g.away}</span> ${g.a}, <span class="t-h">${g.home}</span> ${g.h}${g.end !== "REG" ? ` (${g.end})` : ""}</h1>
      <p class="lede">${esc(new Date(g.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))} at ${esc(g.venue)}. <a href="${esc(g.gamecenter)}" target="_blank" rel="noopener">Watch the recap and condensed game on NHL.com</a></p>
      <div class="deserve" data-tip="${esc("Every shot replayed thousands of times using its chance of going in; ties split evenly")}">
            <div class="bignum">${pct(dtwW)}</div>
            <p>of replays go ${winner}'s way. ${dtwW < 0.35 ? `${winner} won a game it usually loses.` : dtwW > 0.65 ? `${winner} earned this one.` : "This one could have gone either way."}</p>
          </div>
    </section>`;
  const here = location.hash.split("/").slice(0, 2).join("/");
  const deep = sub && g.seqs && g.seqs[sub] ? sub : null;   // #game/<id>/<goal> opens that goal's replay
  const bindReplays = (el) => el.querySelectorAll("[data-replay]").forEach((b) => b.addEventListener("click", () => {
    history.replaceState(null, "", `#game/${g.id}/${b.dataset.replay}`);
    openTheater(g, b.dataset.replay);
  }));
  subTabs(view, `game/${g.id}`, [
    ["recap", "Recap", (el) => {
      el.innerHTML = `<section class="zone"><div class="game-open">
        <div><div id="gStory">${g.story ? `<div class="story">${g.story.split(/\n\s*\n/).map((p) => `<p>${esc(p)}</p>`).join("")}</div>${AI_LABEL}` : ""}</div>
          ${g.context && g.context.length ? `<h3 class="kicker">The story</h3><ul class="notes story-notes">${g.context.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
          ${g.notes && g.notes.length ? `<h3 class="kicker">What decided it</h3><ul class="notes">${g.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
          <h3 class="kicker">By period</h3>${linescore(g)}</div>
        <div><div class="vs-grid">
            <div class="vs vs-head"><span>${g.away}</span><b></b><span>${g.home}</span></div>
            ${stat("Expected goals", num(g.xg_a, 2), num(g.xg_h, 2), "Sum of every unblocked shot's chance of going in")}
            ${stat("At even strength", num(g.xg5_a, 2), num(g.xg5_h, 2))}
            ${stat("Shot attempts", g.cf_a, g.cf_h, "Shots, misses and blocked shots")}
            ${stat("Shots on goal", ts.sog?.[0], ts.sog?.[1])}
            ${stat("Power play", ts.powerPlay?.[0], ts.powerPlay?.[1])}
            ${stat("Faceoffs", ts.faceoffWins?.[0], ts.faceoffWins?.[1])}
            ${stat("Hits", ts.hits?.[0], ts.hits?.[1])}
          </div>
          <h3 style="margin-top:22px">Three stars</h3><ol class="stars">${g.stars.map((s) => `<li>${headshot(s.headshot, s.name)}<div><b>${esc(s.name)}</b> ${s.team}<div class="dim">${s.pos === "G" ? (s.sv != null ? `${pct(s.sv, 1)} saves` : "goalie") : `${s.g} G, ${s.a} A`}</div></div></li>`).join("")}</ol></div>
      </div></section>
    <div id="gHighlights"></div>
    ${g.series && g.series.length > 1 ? `<section class="zone"><h2>Season series</h2><ul class="game-list">${g.series.map((x) => x.a == null
      ? `<li><span class="game-row is-future"><span class="gr-date">${shortDate(x.date)}</span><span class="gr-score">${x.away} at ${x.home}</span><span class="dim gr-note">Upcoming</span></span></li>`
      : `<li><a class="game-row" href="#game/${x.id}"><span class="gr-date">${shortDate(x.date)}</span><span class="gr-score">${x.away} ${x.a} <span class="dim">at</span> ${x.home} ${x.h}${endTag(x.end)}</span>${x.id === g.id ? `<span class="dim gr-note">This game</span>` : ""}</a></li>`).join("")}</ul></section>` : ""}`;
      writerInto($("#gStory", el), `recaps/${g.id}.json`);
      gameHighlights(g.id).then((html) => {
        const x = $("#gHighlights", el);
        if (!x || !location.hash.startsWith(here)) return;
        x.outerHTML = html;
        const sec = el.querySelector(".hl-video"); if (sec) bindMedia(sec, []);
      }).catch(() => {});
    }],
    ["goals", "Goals", (el) => {
      el.innerHTML = `<section class="zone grid-2">
      <div><h2>Goals</h2><ol class="goal-list">${g.goals.map(goalItem).join("") || `<li class="empty">No goals.</li>`}</ol>
        ${so ? `<h3 style="margin-top:18px">Shootout</h3>${shootoutTable(g)}` : ""}</div>
      <div><h2>Penalties</h2>${penaltyList(g)}</div></section>`;
      bindReplays(el);
    }],
    ["chances", "Chances", (el) => {
      el.innerHTML = `<section class="zone">
      <h2>How the chances piled up</h2>
      <p class="lede">Each line climbs by a shot's chance of going in. Red dots are goals. Steep stretches are when a team was taking over.</p>
      <div class="figure">${flowChart(g)}
        <div class="legend"><span><i style="background:var(--ink)"></i>${g.away}</span><span><i style="background:var(--blue)"></i>${g.home}</span><span><i style="background:var(--red)"></i>Goal</span></div></div>
    </section>
    <section class="zone tcol" id="gWP" style="${tc2(g.away, g.home)}" hidden></section>
    <section class="zone">
      <h2>Every shot</h2>
      <div class="figure">${gameShotMap(g, g.shots, D._names)}
        <div class="legend"><span><i style="background:var(--blue);opacity:.5"></i>Shot or miss, sized by chance</span><span><i style="background:var(--red)"></i>Goal</span></div></div>
    </section>`;
      renderWP($("#gWP", el), g);
    }],
    ["players", "Players", (el) => {
      el.innerHTML = `<section class="zone"><h2>In net</h2>${table(g.goalies.filter((x) => x.toi > 0), [
          { key: "name", label: "Goalie", nosort: true, fmt: (x) => `${esc(x.name)}<span class="sub">${x.team}</span>` },
          { key: "sa", label: "Shots", nosort: true }, { key: "ga", label: "GA", nosort: true },
          { key: "gsax", label: lgSm("Saves above expected", "Above expected"), nosort: true, fmt: (x) => divCell(x.gsax, 3, 2) },
        ], null, "gg")}</section>
    <section class="zone">
      <h2>Player by player</h2>
      <p class="lede">Game score credits goals, assists, shots, blocks and what happened on the ice while each player was out there. On-ice xG ± is chances for minus chances against during his shifts.</p>
      <div class="grid-2"><div><h3>${g.away}</h3><div id="pAway"></div></div><div><h3>${g.home}</h3><div id="pHome"></div></div></div>
    </section>`;
      drawP();
    }],
  ], deep ? "goals" : sub);
  if (deep) openTheater(g, deep);
}

// recaps and previews are written with AI from the game's data (scripts/write_stories.py); say so under each
const AI_LABEL = `<p class="ai-label">Written with AI from our game data. <a href="#about/ai">How we use AI</a></p>`;

// ------------------------------------------------------------------ preview page
// an old preview or live link to a game that has since been played opens that game's page
async function toFinished(id) {
  const idx = await getJSON("data/games/index.json").catch(() => []);
  if (!idx.some((x) => String(x.id) === String(id))) return false;
  location.replace(`#game/${id}`);
  return true;
}
async function renderPreview(view, id, sub) {
  view.innerHTML = `<p class="empty">Loading the preview…</p>`;
  let p;
  try { p = await getJSON(`data/previews/${id}.json`); } catch (e) {
    if (e.status !== 404) throw e;
    if (await toFinished(id)) return;
    view.innerHTML = `<section class="zone"><p class="crumbs"><a href="#tonight">Tonight</a></p><h1>No preview for that game</h1><p class="lede">Previews go up on game day. See <a href="#tonight">what's next</a> or <a href="#games">every finished game</a>.</p></section>`; return; }
  const A = p.teams[p.away], H = p.teams[p.home];
  // once the game is in the catalogue it's over: say so up top and point to the full game page
  const fin = (await getJSON("data/games/index.json").catch(() => [])).find((x) => x.id === p.id);
  const finalNote = fin ? `<p class="final-note"><b>Final: ${esc(fin.away)} ${fin.a}, ${esc(fin.home)} ${fin.h}${fin.end && fin.end !== "REG" ? ` (${esc(fin.end)})` : ""}.</b> This preview was written before the game. <a href="#game/${fin.id}">The full game, shot by shot</a></p>` : "";
  const better = (a, h, higherIsBetter = true) => {
    if (a == null || h == null || a === h) return ["", ""];
    const aBetter = higherIsBetter ? a > h : a < h;
    return aBetter ? ["better", ""] : ["", "better"];
  };
  const row = (label, a, h, fmt, hib = true, tipTxt) => {
    const [ca, ch] = better(a, h, hib);
    return `<div class="vs"${tipTxt ? ` data-tip="${esc(tipTxt)}"` : ""}><span class="${ca}">${fmt(a)}</span><b>${label}</b><span class="${ch}">${fmt(h)}</span></div>`;
  };
  const f2 = (x) => num(x, 2), fp = (x) => (x == null ? "–" : pct(x));
  const form = (t) => `<ol class="form">${t.last5.map((x) => {
    const res = x.gf > x.ga ? "W" : x.end !== "REG" ? "OTL" : "L";
    return `<li><a href="#game/${x.id}" data-tip="${esc(`${x.home ? "vs" : "at"} ${x.opp}, ${x.gf}-${x.ga}${x.end !== "REG" ? " " + x.end : ""}<br>Got ${pct(x.xg_share)} of the expected goals`)}">
      <b class="res res-${res}">${res}</b><span class="bar-track"><span class="bar-fill" style="width:${100 * x.xg_share}%"></span></span><span class="dim">${x.home ? "vs" : "@"} ${x.opp}</span></a></li>`;
  }).join("")}</ol>`;
  const goalieCard = (gc, team) => !gc ? `<div class="gcard"><h3>${team}</h3><p class="note">No projected goalie yet.</p></div>` :
    `<div class="gcard"><h3>${team}</h3><b>${gc.id ? `<a href="#goalie/${gc.id}">${esc(gc.name)}</a>` : esc(gc.name)}</b> <span class="dim">projected</span>
      <div>This season: ${gc.gp} games, ${pct(gc.sv_pct, 1)} save rate, ${signed(gc.gsax)} saves above expected</div>
      ${gc.hd_sv != null ? `<div>High-danger saves: ${pct(gc.hd_sv, 1)} <span class="dim">(league ${pct(gc.hd_sv_lg, 1)}, ${ordinal(Math.round(100 * gc.hd_sv_pctile))} percentile, NHL EDGE)</span></div>` : ""}
      <div class="dim">Last season: ${gc.prev_gp ? `${gc.prev_gp} games, ${signed(gc.prev_gsax)} saves above expected` : "no NHL games"}</div></div>`;
  const lines = (t) => {
    const L = p.lines[t];
    const unit = (u, tag) => `<li><span class="ln-tag">${tag}</span>${u.map((x) => playerLink(x.id, x.name) + injuryTag(x.name)).join(", ")}</li>`;
    const extra = [...(L.F_extra || []), ...(L.D_extra || [])];
    return `<div><h3>${t}</h3>
      <ol class="lines">${(L.F || []).map((u, i) => unit(u, `L${i + 1}`)).join("")}</ol>
      <ol class="lines">${(L.D || []).map((u, i) => unit(u, `D${i + 1}`)).join("")}</ol>
      ${extra.length ? `<p class="note">Also dressed: ${extra.map((x) => playerLink(x.id, x.name)).join(", ")}</p>` : ""}</div>`;
  };
  const props = (t) => table([...p.props[t].goal.map((x) => ({ ...x, what: "Goal", pr: x.p_goal })), ...p.props[t].pts.map((x) => ({ ...x, what: "2+ points", pr: x.p_2pts }))], [
    { key: "name", label: t, nosort: true, fmt: (x) => playerLink(x.id, x.name) + injuryTag(x.name) + lineupTag(x) },
    { key: "what", label: "Market", nosort: true },
    { key: "pr", label: "Chance", nosort: true, fmt: (x) => cellBar(x.pr, 0.6) },
    { key: "fair", label: "Fair odds", nosort: true, fmt: (x) => fair(x.pr) },
  ], null, "pp" + t);
  const rest = (t) => t.rest_days == null ? "–" : t.rest_days <= 0 ? "Back-to-back" : `${t.rest_days} day${t.rest_days === 1 ? "" : "s"}`;
  const series = p.series.filter((x) => x.a != null);
  const xgBar = (t, v) => `<div class="xgbar"><b>${t}</b><span class="bar-track"><span class="bar-fill" style="width:${Math.min(100, (100 * v) / 4.5)}%"></span></span><span>${num(v, 2)}</span></div>`;
  view.innerHTML = `
    <section class="zone page-head tcol" style="${tc2(p.away, p.home)}">
      <p class="crumbs"><a href="#tonight">Tonight</a></p>
      <h1><span class="t-a">${esc(teamName(p.away))}</span> at <span class="t-h">${esc(teamName(p.home))}</span></h1>
      <p class="lede">${gameTime(p.start)}. Projected goalies: ${p.goalies[p.away] ? esc(p.goalies[p.away].name) : "not known yet"} and ${p.goalies[p.home] ? esc(p.goalies[p.home].name) : "not known yet"}.</p>
      ${finalNote}
    </section>`;
  subTabs(view, `preview/${p.id}`, [
    ["preview", "Preview", (el) => {
      el.innerHTML = `<section class="zone"><div class="game-open">
        <div><div id="pvStory">${p.story ? `<div class="story">${p.story.split(/\n\s*\n/).map((x) => `<p>${esc(x)}</p>`).join("")}</div>${AI_LABEL}` : ""}</div>
          ${p.notes && p.notes.length ? (p.story
            ? `<details class="fold"><summary>The numbers behind it</summary><ul class="notes">${p.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></details>`
            : `<h3 class="kicker">Where it tilts</h3><ul class="notes">${p.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`) : ""}</div>
        <div>
          <h3 class="kicker">Goals we expect tonight</h3>
          ${xgBar(p.away, p.away_xg)}${xgBar(p.home, p.home_xg)}
          ${p.market && p.market.total != null ? `<p class="note"><b>Sportsbook</b> (DraftKings, via the NHL): ${p.home} ${pct(p.market.p_home)} to win with the bookmaker's margin removed, over/under ${p.market.total} (about ${num(p.market.implied_total, 1)} goals). <b>Our model</b>: ${p.home} ${pct(p.market.model_p_home)}, ${num(p.total, 1)} goals. Our game totals haven't beaten the sportsbook or a league-average guess in testing, so read ours as context.</p>`
            : `<p class="note">${num(p.total, 1)} goals in all. Our game totals haven't beaten a league-average guess in testing, so read this as context.</p>`}
          ${p.away_b2b || p.home_b2b ? `<p class="note">${[p.away_b2b ? p.away : null, p.home_b2b ? p.home : null].filter(Boolean).join(" and ")} ${p.away_b2b && p.home_b2b ? "are both" : "is"} on the second night of a back-to-back. Last season, teams in that spot got 47.4% of the expected goals, and our numbers account for it.</p>` : ""}
          <h3 class="kicker">Tale of the tape</h3>
          <div class="vs-grid">
            <div class="vs vs-head"><span>${p.away}</span><b></b><span>${p.home}</span></div>
            ${row("Chances created per 60", A.xgf60, H.xgf60, f2, true, "Expected goals per 60 minutes, all situations")}
            ${row("Chances allowed per 60", A.xga60, H.xga60, f2, false)}
            ${row("5v5 chance share", A.xg5_share, H.xg5_share, fp)}
            ${row("Power play xG per game", A.pp_xg_pg, H.pp_xg_pg, f2)}
            ${row("Penalty kill xG allowed per game", A.pk_xga_pg, H.pk_xga_pg, f2, false)}
            ${row("Penalties taken per game", A.pen_taken_pg, H.pen_taken_pg, f2, false)}
            ${row("Goals per game", A.gf_pg, H.gf_pg, f2)}
            ${row("Goals allowed per game", A.ga_pg, H.ga_pg, f2, false)}
            <div class="vs"><span>${rest(A)}</span><b>Rest</b><span>${rest(H)}</span></div>
          </div>
          <p class="note">The better side of each row is in bold.</p>
        </div>
      </div></section>`;
      // the starters can change after a preview is written; say so instead of letting the text name the wrong goalie
      writerInto($("#pvStory", el), `previews/${p.date}/${p.id}.json`, { check: (d) => {
        const now = [p.away, p.home].map((t) => p.goalies[t]);
        const moved = now.filter((x) => x && x.id && (d.goalies || []).length && !d.goalies.includes(x.id));
        return moved.length ? { note: `Goalie change since this was written: we now expect ${moved.map((x) => x.name).join(" and ")} to start. The numbers on this page are up to date.` } : null;
      } });
    }],
    ["stories", "Storylines", (el) => { el.innerHTML = `${p.mood && Object.keys(p.mood).length ? `<section class="zone"><h2>Where they're at</h2>
      <p class="lede">How each team comes into tonight: the last game and what it meant, recent form, a coaching change, who's missing.</p>
      <div class="grid-2 moods">${[p.away, p.home].filter((t) => p.mood[t]).map((t) => `<div class="mood"><h3>${esc(teamName(t))}</h3><p>${esc(p.mood[t].text)}</p></div>`).join("")}</div></section>` : ""}
    ${(p.storylines || []).length ? `<section class="zone"><h2>Storylines</h2>
      <p class="lede">What's happening around this game, and whether it's factored into our numbers. Streaks, reunions and milestones make good stories, but our projections only move on things that show up in the chances: rest, injuries, goalies, special teams.</p>
      ${storyList(p.storylines)}</section>` : ""}
    <section class="zone"><h2>Last five</h2><p class="lede">Each bar is that game's share of expected goals; past the middle tick means they out-chanced the other team. Tap a game to open it.</p>
      <div class="grid-2"><div><h3>${p.away}</h3>${form(A)}</div><div><h3>${p.home}</h3>${form(H)}</div></div></section>
    ${series.length ? `<section class="zone"><h2>Earlier this season</h2><ul class="game-list">${series.map((x) => `<li><a class="game-row" href="#game/${x.id}"><span class="gr-date">${shortDate(x.date)}</span><span class="gr-score">${x.away} ${x.a} <span class="dim">at</span> ${x.home} ${x.h}${endTag(x.end)}</span><span class="dim gr-note">${x.h > x.a ? x.home : x.away} deserved ${pct(x.h > x.a ? x.dtw_home : 1 - x.dtw_home)}</span></a></li>`).join("")}</ul></section>` : ""}`; }],
    ["players", "Players", (el) => { el.innerHTML = `${p.watch && Object.keys(p.watch).length ? `<section class="zone"><h2>Players to watch</h2>
      <p class="lede">Three a side: the likeliest producers, with the stories around them. The percentages are our projections, which the stories don't change.</p>
      ${watchBlock(p.watch, [p.away, p.home])}</section>` : ""}
    ${(p.sleepers || []).length ? `<section class="zone"><h2>Sleepers</h2>
      <p class="lede">Our under-the-radar picks for this game, on how they've been playing and what they're up against, never on "he's due". Long shots by design, graded on the <a href="#model">Track record</a> page.</p>
      <div class="picks">${p.sleepers.map((x) => sleeperCard(x, null, true)).join("")}</div></section>` : ""}
    <section class="zone"><h2>Likeliest to produce</h2><p class="lede">Each team's likeliest goal scorers and two-point players, with the fair odds each chance works out to. Every skater is on the <a href="#tonight">Tonight</a> page.</p>
      <div class="grid-2"><div>${props(p.away)}</div><div>${props(p.home)}</div></div></section>`; }],
    ["lineups", "Lineups", (el) => { el.innerHTML = `<section class="zone"><h2>In net</h2><p class="lede">ESPN's probable starters once posted, otherwise whoever has started most recently. Choose a different goalie on the Tonight page and every number updates.</p>
      <div class="grid-2">${goalieCard(p.goalies[p.away], p.away)}${goalieCard(p.goalies[p.home], p.home)}</div></section>
    <section class="zone"><h2>Lines from their last game</h2><p class="lede">Built from who shared the most ice time last game. Coaches shuffle lines often, so treat these as likely, not certain.</p>
      <div class="grid-2">${lines(p.away)}${lines(p.home)}</div></section>`; }],
  ], sub);
}

// team season log (appended to the Teams page)
async function teamLog(team) {
  const idx = await getJSON("data/games/index.json");
  const rows = idx.filter((x) => x.away === team || x.home === team);
  return `<section class="zone"><h2>Season log</h2><p class="lede">Every ${team} game, newest first. The bar is how often ${team} would win if the game were replayed from its shots: the result it deserved.</p>
    <ul class="game-list">${rows.map((x) => gameRow(x, team)).join("")}</ul></section>`;
}

// ------------------------------------------------------------------ goals reel: every goal from one night
async function renderGoals(view, date) {
  view.innerHTML = `<p class="empty">Loading the night's goals…</p>`;
  const idx = await getJSON("data/games/index.json");
  const dates = [...new Set(idx.map((x) => x.date))].sort();
  const day = dates.includes(date) ? date : dates[dates.length - 1];
  const di = dates.indexOf(day);
  const games = (await Promise.all(idx.filter((x) => x.date === day).sort((a, b) => a.id - b.id).map((x) => getJSON(`data/games/${x.id}.json`).catch(() => null)))).filter(Boolean);
  const all = [];
  games.forEach((g) => {
    const winner = g.h > g.a ? g.home : g.away, loserScore = Math.min(g.a, g.h);
    let wCount = 0;
    g.goals.forEach((x) => {
      const seq = g.seqs && g.seqs[String(x.eid)];
      if (x.team === winner) wCount++;
      all.push({ g, x, seq, gwg: x.team === winner && wCount === loserScore + 1 && g.end !== "SO" });
    });
  });
  const playable = all.filter((r) => r.seq && r.x.strength !== "en");
  const pick = (fn) => playable.length ? playable.reduce((a, b) => (fn(b) < fn(a) ? b : a)) : null;
  const lowest = pick((r) => r.x.xg ?? 1);
  const longest = pick((r) => -(r.seq.events.length));
  const quickest = pick((r) => (r.seq.events[0]?.k === "faceoff" ? r.seq.duration : 999));
  const card = (label, r, why) => !r ? "" : `<div class="hl"><span class="hl-label">${label}</span>
      <b>${esc(r.x.name)}</b> <span class="dim">${r.x.team} vs ${r.x.team === r.g.home ? r.g.away : r.g.home}, ${r.x.ptype === "OT" ? "OT" : ["", "1st", "2nd", "3rd"][r.x.period] || ""} ${esc(r.x.t)}</span>
      <span class="hl-why">${why}</span>
      <button type="button" class="watch replay" data-g="${r.g.id}" data-e="${r.x.eid}">Replay</button></div>`;
  const item = (r) => {
    const x = r.x;
    return `<li class="goal-item">${headshot(x.headshot, x.name)}
      <div><div class="gi-top"><span class="gi-when">${x.ptype === "OT" ? "OT" : ["", "1st", "2nd", "3rd"][x.period] || ""} ${esc(x.t)}</span> <b>${esc(x.name)}</b> <span class="dim">(${x.num})</span> <span class="gi-team">${x.team}</span>${r.gwg ? ` <span class="tag">Game winner</span>` : ""}</div>
        <div class="gi-sub">${x.assists.length ? `from ${x.assists.map((a) => esc(a.name)).join(" and ")}` : "unassisted"}. ${esc(strengthLabel[x.strength] || x.strength)}, ${esc(x.shot || "shot")}${x.xg != null ? `, a ${pct(x.xg)} chance` : ""}${r.seq ? `. ${r.seq.events.length} recorded moments over ${r.seq.duration}s` : ""}.</div></div>
      <span class="gi-acts">${r.seq ? `<button type="button" class="watch replay" data-g="${r.g.id}" data-e="${x.eid}">Replay</button>` : ""}
      ${x.clip ? `<a class="watch" href="${esc(x.clip)}" target="_blank" rel="noopener">Watch</a>` : ""}</span></li>`;
  };
  view.innerHTML = `
    <section class="zone">
      <p class="crumbs"><a href="#games">All games</a></p>
      <div class="row"><h1>Every goal, ${esc(new Date(day + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))}</h1></div>
      <div class="controls">
        ${di > 0 ? `<a class="chip" href="#goals/${dates[di - 1]}">Previous night</a>` : ""}
        ${di < dates.length - 1 ? `<a class="chip" href="#goals/${dates[di + 1]}">Next night</a>` : ""}
      </div>
      <p class="lede">${all.length} goals across ${games.length} game${games.length === 1 ? "" : "s"}. Replay rebuilds each one from the recorded events; Watch opens the official clip.</p>
      <div class="hl-row">
        ${card("Lowest-chance goal", lowest, lowest ? `a ${pct(lowest.x.xg)} chance` : "")}
        ${card("Busiest build-up", longest, longest ? `${longest.seq.events.length} recorded moments over ${longest.seq.duration} seconds` : "")}
        ${quickest && quickest.seq.duration < 999 ? card("Fastest off a faceoff", quickest, `${quickest.seq.duration} seconds after the draw`) : ""}
      </div>
    </section>
    ${games.map((g) => `<section class="zone"><a class="game-row" href="#game/${g.id}"><span class="gr-date">${g.end !== "REG" ? g.end : "Final"}</span>
        <span class="gr-score"><span class="${g.a > g.h ? "won" : ""}">${g.away} ${g.a}</span> <span class="dim">at</span> <span class="${g.h > g.a ? "won" : ""}">${g.home} ${g.h}</span></span>
        <span class="dim gr-note">Open the game page</span></a>
      <ol class="goal-list">${all.filter((r) => r.g === g).map(item).join("") || `<li class="empty">No goals.</li>`}</ol></section>`).join("")}`;
  view.querySelectorAll("[data-g]").forEach((b) => b.addEventListener("click", () => {
    const g = games.find((x) => String(x.id) === b.dataset.g);
    D._names = Object.fromEntries(g.players.map((p) => [p.id, p.name]));
    openTheater(g, b.dataset.e);
  }));
}
