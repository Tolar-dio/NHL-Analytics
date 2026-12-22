/* Player page extras.
   "Value and impact": Evolving-Hockey's GAR/WAR, xGAR and RAPM (shown with their permission, credited and linked):
   plain notes, a league map, where his value came from by phase, WAR by season, percentiles and context.
   "How he plays": All Three Zones hand tracking (Corey Sznajder), shown as an interactive style map of every forward or
   defenseman, percentile bars, where his shots and setups come from next to a typical player at his position, and a
   few plain sentences on what to watch for. Derived numbers only, credited.
   "Highlights": his goals and assists this season, each with our replay of the build-up and the NHL's official clip,
   plus the latest official game highlights through YouTube's player. */
"use strict";

const PLAY_MAPS = {
  F: [
    { k: "create", label: "Shooter or playmaker", x: "chances60", y: "sa1_60", xl: "His scoring chances per 60", yl: "Primary shot assists per 60",
      q: ["Does both", "Playmaker", "Finisher", "Support role"] },
    { k: "quality", label: "Getting the good looks", x: "shots60", y: "hd_shots60", xl: "Shot attempts per 60", yl: "Shots off high-danger passes per 60",
      q: ["Volume and quality", "Waits for the good look", "Shoots from anywhere", "Low volume"] },
    { k: "carry", label: "Carrying the puck in", x: "entries60", y: "carry_pct", xl: "Zone entries per 60", yl: "Share of entries carried in",
      q: ["Drives the play in", "Picks his spots", "Dumps it in a lot", "Rarely leads the entry"] },
  ],
  D: [
    { k: "move", label: "Moving the puck", x: "exit_poss_pct", y: "carry_pct", xl: "Exits with possession", yl: "Share of entries carried in",
      q: ["Puck mover", "Carries, but exits are messy", "Clean exits, dumps it in", "Chip and chase"] },
    { k: "defend", label: "Defending the blue line", x: "denial_pct", y: "exit_poss_pct", xl: "Entries denied against him", yl: "Exits with possession",
      q: ["Two-way", "Moves it, gives up the line", "Holds the line", "Under pressure both ways"] },
    { k: "offense", label: "Offense from the back", x: "chances60", y: "sa1_60", xl: "His scoring chances per 60", yl: "Primary shot assists per 60",
      q: ["Drives offense", "Distributor", "Shooter", "Stay-at-home"] },
  ],
};
const PLAY_SHARE = new Set(["carry_pct", "exit_poss_pct", "denial_pct", "rush_share"]);
const playVal = (k, v) => (v == null ? "–" : PLAY_SHARE.has(k) ? pct(v, 0) : num(v, 2));
const GLOSSARY = [
  ["Scoring chances", "Shot attempts from the home-plate area in front of the net, between the faceoff dots and up to the top of the circles. Most goals come from there, so chances say more about a player than total shots."],
  ["Primary shot assists", "The last pass before a shot attempt. Assists only count passes before goals, which makes them noisy; shot assists count every pass that creates a shot, so they settle much faster and are the best early sign of future assists."],
  ["Chance assists", "Primary shot assists on scoring chances: the passes that set up the dangerous looks."],
  ["High-danger passes", "Passes across the royal road (the line from the net out to the middle of the ice, which forces the goalie to move side to side) and passes from behind the goal line. Shots off those passes go in far more often."],
  ["Zone entries and carry-ins", "How the puck gets over the offensive blue line. Carrying it in keeps possession; dumping it in gives it up and asks the forecheck to win it back. Carry-ins lead to far more scoring chances."],
  ["Exits with possession", "Getting the puck out of his own end by carrying it or passing it out with control, rather than clearing it off the glass or turning it over. Clean exits are how teams spend less time defending."],
  ["Entries denied", "When an opponent tries to get into the zone on his side, how often the entry fails. The best defensemen take away the blue line before a play can start."],
  ["Off the rush, forecheck or cycle", "What happened before the shot: the rush is offense in transition, the forecheck is winning the puck back in the offensive zone, and the cycle is sustained possession down low."],
];

function styleMapSVG(lg, card, pid, map, W) {
  const pos = card.pos, ki = (k) => lg.keys.indexOf(k);
  const ix = ki(map.x), iy = ki(map.y);
  const pool = lg.rows.filter((r) => r[3] === pos && r[ix] != null && r[iy] != null);
  const mine = card.rows.reduce((o, r) => ((o[r.k] = r.v), o), {});
  const meRow = pool.find((r) => r[0] === pid);
  const mx = meRow ? meRow[ix] : mine[map.x], my = meRow ? meRow[iy] : mine[map.y];
  const H = Math.round(Math.min(460, Math.max(300, W * 0.72))), m = { l: 48, r: 14, t: 14, b: 42 };
  const xs = pool.map((r) => r[ix]).concat(mx ?? []), ys = pool.map((r) => r[iy]).concat(my ?? []);
  const q = (a, p) => { const s = [...a].sort((u, v) => u - v); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  // trim the extremes a little so a handful of tiny samples don't flatten everyone else; they sit on the edge
  const x0 = Math.min(q(xs, 0.005), mx ?? Infinity), x1 = Math.max(q(xs, 0.995), mx ?? -Infinity);
  const y0 = Math.min(q(ys, 0.005), my ?? Infinity), y1 = Math.max(q(ys, 0.995), my ?? -Infinity);
  const px = (x1 - x0) * 0.06 || 0.1, py = (y1 - y0) * 0.06 || 0.1;
  const X = (v) => m.l + ((Math.min(Math.max(v, x0 - px), x1 + px) - (x0 - px)) / (x1 - x0 + 2 * px)) * (W - m.l - m.r);
  const Y = (v) => H - m.b - ((Math.min(Math.max(v, y0 - py), y1 + py) - (y0 - py)) / (y1 - y0 + 2 * py)) * (H - m.t - m.b);
  const med = (a) => q(a, 0.5);
  const mxd = med(pool.map((r) => r[ix])), myd = med(pool.map((r) => r[iy]));
  const fmt = (k, v) => (PLAY_SHARE.has(k) ? `${Math.round(100 * v)}%` : (+v).toFixed(1));
  const tx = ticks(x0 - px, x1 + px, 5), ty = ticks(y0 - py, y1 + py, 5);
  const grid = tx.map((v) => `<line class="grid" x1="${X(v)}" x2="${X(v)}" y1="${m.t}" y2="${H - m.b}"/><text x="${X(v)}" y="${H - m.b + 15}" text-anchor="middle">${fmt(map.x, v)}</text>`).join("") +
    ty.map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmt(map.y, v)}</text>`).join("");
  const tipOf = (r) => `<b>${esc(r[1])}</b> ${r[2]}<br>${esc(map.xl)}: ${playVal(map.x, r[ix])}<br>${esc(map.yl)}: ${playVal(map.y, r[iy])}`;
  // last season's map includes players with no page this season: their dots show the tip but don't link
  const onPage = new Set(D.skaters.map((x) => x.id));
  const dots = pool.filter((r) => r[0] !== pid).map((r) => { const inner = `<circle cx="${X(r[ix])}" cy="${Y(r[iy])}" r="8" fill="transparent"/>
      <circle class="sm-dot" cx="${X(r[ix])}" cy="${Y(r[iy])}" r="3.5"/>`;
    return onPage.has(r[0]) ? `<a href="#players/${r[0]}" data-tip="${esc(tipOf(r))}">${inner}</a>` : `<g data-tip="${esc(tipOf(r) + "<br><i>No games this season</i>")}">${inner}</g>`; }).join("");
  // a few names for orientation: the league leaders on each axis, where they fit
  const lead = [...pool].sort((a, b) => b[ix] - a[ix]).slice(0, 2).concat([...pool].sort((a, b) => b[iy] - a[iy]).slice(0, 2))
    .filter((r, i, a) => r[0] !== pid && a.findIndex((z) => z[0] === r[0]) === i);
  const hit = (b, list) => list.some((p) => b.x < p.x + p.w && b.x + b.w > p.x && b.y < p.y + p.h && b.y + b.h > p.y);
  const meName = (lg.rows.find((r) => r[0] === pid)?.[1] || card.name || "Him").split(" ").slice(-1)[0];
  const halfW = meName.length * 4.2, lx = mx == null ? 0 : Math.min(Math.max(X(mx), m.l + halfW), W - m.r - halfW);
  const meBox = mx != null ? [{ x: Math.min(lx - halfW, X(mx) - 9) - 4, y: Y(my) - 27, w: Math.max(2 * halfW, 18) + 12, h: 37 }] : [];
  // quadrant names sit in the outer corner of each quadrant; if he is standing there, they move to the inner corner by the median line
  const qPos = [[W - m.r - 4, "end", m.t + 12, Y(myd) - 6], [m.l + 6, "start", m.t + 12, Y(myd) - 6],
    [W - m.r - 4, "end", H - m.b - 8, Y(myd) + 16], [m.l + 6, "start", H - m.b - 8, Y(myd) + 16]];
  const qBoxes = [];
  const quads = map.q.map((txt, i) => {
    const [x, anchor, yOut, yIn] = qPos[i], w = txt.length * 6.2 + 4, bx = anchor === "end" ? x - w : x;
    for (const y of [yOut, yIn]) {
      const b = { x: bx, y: y - 11, w, h: 14 };
      if (!hit(b, meBox) && !hit(b, qBoxes)) { qBoxes.push(b); return `<text class="lbl sm-q" x="${x}" y="${y}" text-anchor="${anchor}">${esc(txt)}</text>`; }
    }
    return "";
  }).join("");
  const placed = meBox.concat(qBoxes);
  const labels = lead.map((r) => {
    const nm = String(r[1]).split(" ").slice(-1)[0], w = nm.length * 6.4 + 4, cx = X(r[ix]), cy = Y(r[iy]);
    for (const [dx, anchor] of [[7, "start"], [-7, "end"]]) {
      const b = { x: anchor === "start" ? cx + dx : cx + dx - w, y: cy - 7, w, h: 14 };
      if (b.x > m.l && b.x + w < W - m.r && !hit(b, placed)) {
        placed.push(b);
        return `<text class="lbl sm-lead" x="${cx + dx}" y="${cy + 4}" text-anchor="${anchor}">${esc(nm)}</text>`;
      }
    }
    return "";
  }).join("");
  const me = mx == null ? "" : `<g data-tip="${esc(`<b>${esc(lg.rows.find((r) => r[0] === pid)?.[1] || card.name || "Him")}</b><br>${esc(map.xl)}: ${playVal(map.x, mx)}<br>${esc(map.yl)}: ${playVal(map.y, my)}`)}">
      <circle cx="${X(mx)}" cy="${Y(my)}" r="8" class="sm-me"/>
      <text class="lbl sm-me-lbl" x="${lx}" y="${Y(my) - 13}" text-anchor="middle">${esc(meName)}</text></g>`;
  return `<svg class="chart style-map" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${map.label}: every ${pos === "D" ? "defenseman" : "forward"} with 150+ tracked minutes`)}">
    ${grid}
    <line class="axis" x1="${X(mxd)}" x2="${X(mxd)}" y1="${m.t}" y2="${H - m.b}"/><line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${Y(myd)}" y2="${Y(myd)}"/>
    ${quads}
    ${dots}${labels}${me}
    <text x="${(m.l + W - m.r) / 2}" y="${H - 6}" text-anchor="middle">${esc(map.xl)}</text>
    <text transform="translate(12 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle">${esc(map.yl)}</text>
  </svg>`;
}

// his share of each kind against a typical player at his position: one bar each, the average as a tick
function mixBars(title, mine, avg, cats, noun) {
  if (!mine || mine.n < 8) return "";
  const rows = cats.filter(([k]) => (mine.shares[k] || 0) > 0 || (avg && avg[k] > 0.03)).map(([k, label]) => {
    const v = mine.shares[k] || 0, a = avg ? avg[k] || 0 : null;
    const tipTxt = `<b>${esc(label)}</b><br>Him: ${pct(v, 0)} of his ${noun}${a != null ? `<br>Typical: ${pct(a, 0)}` : ""}`;
    return `<div class="mix-row" data-tip="${esc(tipTxt)}"><span class="mix-l">${esc(label)}</span>
      <span class="mix-track"><span class="mix-fill" style="width:${Math.min(100, 100 * v / 0.6)}%"></span>${a != null ? `<span class="mix-avg" style="left:${Math.min(100, 100 * a / 0.6)}%"></span>` : ""}</span>
      <span class="mix-v">${pct(v, 0)}</span></div>`;
  }).join("");
  return `<h3 class="mix-h">${esc(title)} <span class="dim">(${mine.n} ${noun})</span></h3><div class="mix">${rows}</div>`;
}

async function renderPlays(el, card, pid, name) {
  let lg = null, worth = null;
  try { lg = (await getJSON("data/a3z_league.json"))[card.season]; } catch (e) { lg = null; }
  if (card.value) try { worth = await getJSON("data/a3z_value.json"); } catch (e) { worth = null; }
  const maps = PLAY_MAPS[card.pos === "D" ? "D" : "F"];
  S.playMap = maps.some((m) => m.k === S.playMap) ? S.playMap : maps[0].k;
  const posName = card.pos === "D" ? "defensemen" : "forwards", posOne = card.pos === "D" ? "defenseman" : "forward";
  const poolN = (map) => lg ? lg.rows.filter((r) => r[3] === card.pos && r[lg.keys.indexOf(map.x)] != null && r[lg.keys.indexOf(map.y)] != null).length : 0;
  const mapOK = poolN(maps[0]) >= 25, ranked = card.rows.some((r) => r.pctile != null);
  const typ = (r) => (r.lg == null ? "" : `typical ${r.share ? pct(r.lg, 0) : num(r.lg, 1)}`);
  const bars = !ranked ? card.rows.map((r) => `<div class="meter"><span>${esc(r.label)}</span><span class="dim">${typ(r)}</span>
      <span class="val">${r.share ? pct(r.v, 0) : `${num(r.v, 1)}/60`}</span></div>`).join("") : card.rows.map((r) => `<div class="meter"><span>${esc(r.label)}</span>
      <span class="bar-track" data-tip="${esc(`${r.pctile == null ? "Too few tracked players to rank" : `${ordinal(Math.min(99, Math.max(1, Math.round(100 * r.pctile))))} percentile among ${posName}`}${r.lg != null ? `<br>Typical: ${r.share ? pct(r.lg, 0) : num(r.lg, 2) + " per 60"}` : ""}`)}"><span class="bar-fill" style="width:${r.pctile == null ? 0 : 100 * r.pctile}%"></span></span>
      <span class="val">${r.share ? pct(r.v, 0) : `${num(r.v, 1)}/60`}</span></div>`).join("");
  const cats = lg ? lg.pass_cats : [], plays = lg ? lg.play_cats : [];
  const draw = () => {
    const box = el.querySelector("#playMap");
    if (!box || !lg) return;
    const map = maps.find((m) => m.k === S.playMap);
    if (poolN(map) >= 25) box.innerHTML = styleMapSVG(lg, card, pid, map, Math.max(300, box.clientWidth || 520));
  };
  el.innerHTML = `<h2>How he plays</h2>
    <p class="lede">Hand-tracked from ${card.games} of his games (${Math.round(card.toi5)} minutes at five on five) in ${esc(card.season)}: every shot, the passes before it, and every time he carried the puck in or out.</p>
    <div class="plays-notes">${card.notes.map((n) => `<p>${esc(n)}</p>`).join("")}</div>
    <div class="grid-2 plays-grid">
      ${!mapOK ? `<div class="figure"><h3>The league map</h3><p class="note">It fills in once enough ${posName} have 150 tracked minutes in ${esc(card.season)}. Until then, the bars below compare where his shots and setups come from with a typical ${posOne}.</p></div>` : `<div class="figure">
        <div class="chips" role="group" aria-label="Map">${maps.map((m) => `<button type="button" class="chip" data-pmap="${m.k}" aria-pressed="${S.playMap === m.k}">${esc(m.label)}</button>`).join("")}</div>
        <div id="playMap" class="play-map">${lg ? "" : `<p class="note">The league map isn't available.</p>`}</div>
        <p class="note">Every ${posOne} with at least 150 tracked minutes; the lines are the middle of the pack. Hover or tap a dot for the player, tap again to open his page.</p>
      </div>`}
      <div>
        <h3>${ranked ? `Percentiles among ${posName}` : "His rates"}</h3>${bars}
      </div>
    </div>
    <div class="mix-grid">
      <div>${mixBars("The pass before his shots", card.mix?.shot, card.avg?.shot, cats, "shots")}</div>
      <div>${mixBars("Where his setups come from", card.mix?.ast, card.avg?.ast, cats.filter(([k]) => k !== "none"), "setups")}</div>
      <div>${mixBars("How his shots happen", card.mix?.play, card.avg?.play, plays, "shots")}</div>
    </div>
    ${card.mix?.shot ? `<p class="note"><span class="mix-key"></span> marks a typical ${posOne}. Bars run to 60%.</p>` : ""}
    ${possessionBlock(card.value, card.pos, worth)}
    <details class="fold glossary"><summary>What these stats mean</summary>
      <dl>${GLOSSARY.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join("")}</dl></details>
    <p class="note">Five-on-five tracking by All Three Zones (Corey Sznajder, allthreezones.com), which covers about a third of each season's games. A few games of tracking is noise; the numbers settle over a couple of months.</p>`;
  el.hidden = false;
  draw();
  // touch: the first tap on a dot names the player, a second tap on the same dot opens his page
  let armed = null, ptype = "mouse";
  const box = el.querySelector("#playMap");
  box?.addEventListener("pointerdown", (e) => (ptype = e.pointerType));
  box?.addEventListener("click", (e) => {
    const link = e.target.closest("a");
    if (!link || ptype === "mouse" || armed === link) return;
    e.preventDefault();
    e.stopPropagation();
    armed = link;
    const r = link.getBoundingClientRect();
    showTip(link, r.left + r.width / 2, r.top);
  });
  el.querySelectorAll("[data-pmap]").forEach((b) => b.addEventListener("click", () => {
    S.playMap = b.dataset.pmap;
    el.querySelectorAll("[data-pmap]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.pmap === S.playMap));
    draw();
  }));
}

// ------------------------------------------------------------------ value and impact (Evolving-Hockey, with permission)
const VALUE_MAPS = [
  { k: "impact", label: "Impact both ways", x: "rapm_off", y: "rapm_def", xl: "Chances created (RAPM xGF/60)", yl: "Chances prevented (RAPM xGA/60, flipped)",
    q: ["Drives play both ways", "Defense first", "Offense first", "Under water"] },
  { k: "phase", label: "Value by phase", x: "evo60", y: "evd60", xl: "Even-strength offense (GAR per 60)", yl: "Even-strength defense (GAR per 60)",
    q: ["Two-way value", "Defensive value", "Offensive value", "Gives value back"] },
];
const VALUE_GLOSSARY = [
  ["GAR and WAR", "Goals Above Replacement adds up everything a skater does (even-strength offense and defense, power play, penalty kill, penalties drawn and taken) in goals, compared with a replacement-level player: the kind a team can call up or sign for the minimum. About six goals make one win, which is WAR."],
  ["xGAR and xWAR", "The same totals built from the quality of chances instead of goals, so shooting and goaltending luck mostly drop out. When WAR runs well ahead of xWAR, some of the season was hot finishing or hot goaltending."],
  ["RAPM", "Regularized adjusted plus-minus: a regression over every shift that separates a player's effect on his team's chances from his linemates', his opponents', the score and where the shift started. Shown per 60 minutes at even strength: +0.20 xGF/60 means his team creates about 0.2 more expected goals an hour with him out there."],
  ["Teammate and competition quality", "The average impact (RAPM) of the players he shares the ice with and plays against, weighted by time together. Context, not talent: strong linemates flatter raw on-ice numbers, which is what RAPM and GAR correct for."],
];

function partBars(parts, posOne) {
  const lim = Math.max(8, ...parts.map((p) => Math.abs(p[1])), ...parts.map((p) => Math.abs(p[2] || 0)));
  const at = (v) => 50 + (50 * v) / lim;
  return `<div class="vbars">${parts.map(([label, v, typ]) => `<div class="mix-row vb-row" data-tip="${esc(`<b>${esc(label)}</b><br>Him: ${signed(v, 1)} goals${typ != null ? `<br>Typical ${posOne}: ${signed(typ, 1)}` : ""}`)}">
      <span class="mix-l">${esc(label)}</span>
      <span class="mix-track vb-track"><span class="vb-zero"></span>
        <span class="vb-fill ${v < 0 ? "vb-neg" : ""}" style="left:${Math.min(at(v), 50)}%;width:${Math.abs(at(v) - 50)}%"></span>
        ${typ != null ? `<span class="mix-avg" style="left:${at(typ)}%"></span>` : ""}</span>
      <span class="mix-v">${signed(v, 1)}</span></div>`).join("")}</div>`;
}

function warBars(hist) {
  const lim = Math.max(3, ...hist.map((h) => Math.max(h.war || 0, h.xwar || 0)));
  return `<div class="mix">${hist.map((h) => `<div class="mix-row" data-tip="${esc(`<b>${esc(h.season)}</b>${h.gp != null ? `, ${h.gp} games` : ""}<br>WAR ${h.war == null ? "not in the export" : num(h.war, 1)}<br>xWAR ${num(h.xwar, 1)}`)}">
      <span class="mix-l">${esc(h.season)}</span>
      <span class="mix-track">${h.war != null ? `<span class="mix-fill" style="width:${Math.max(0, (100 * h.war) / lim)}%"></span>` : ""}
        ${h.xwar != null ? `<span class="mix-avg" style="left:${Math.min(100, Math.max(0, (100 * h.xwar) / lim))}%"></span>` : ""}</span>
      <span class="mix-v">${h.war == null ? `<span class="dim">(${num(h.xwar, 1)})</span>` : num(h.war, 1)}</span></div>`).join("")}</div>`;
}

async function renderValue(el, card, pid) {
  let lg = null;
  try { lg = (await getJSON("data/eh_league.json"))[card.season]; } catch (e) { lg = null; }
  const posName = card.pos === "D" ? "defensemen" : "forwards", posOne = card.pos === "D" ? "defenseman" : "forward";
  const cur = String(D.meta.season || ""), curLab = cur ? `${cur.slice(0, 4)}-${cur.slice(6)}` : "";
  const when = card.season === curLab ? `this season (${card.season})` : `${card.season}, his most recent season in their data`;
  S.valueMap = VALUE_MAPS.some((m) => m.k === S.valueMap) ? S.valueMap : VALUE_MAPS[0].k;
  const fmtRow = (r) => (r.unit === "wins" ? num(r.v, 1) : r.unit === "goals" ? signed(r.v, 1) : `${signed(r.v, 2)}/60`);
  const fmtTyp = (r) => (r.lg == null ? "" : r.unit === "wins" ? num(r.lg, 1) : r.unit === "goals" ? signed(r.lg, 1) : `${signed(r.lg, 2)} per 60`);
  const bar = (r) => `<div class="meter"><span>${esc(r.label)}</span>
      <span class="bar-track" data-tip="${esc(`${r.pctile == null ? "Too few players to rank" : `${ordinal(Math.min(99, Math.max(1, Math.round(100 * r.pctile))))} percentile among ${posName}${r.lower_better ? " (fewer is better, so a long bar is good)" : ""}`}${r.lg != null ? `<br>Typical: ${fmtTyp(r)}` : ""}`)}"><span class="bar-fill" style="width:${r.pctile == null ? 0 : 100 * r.pctile}%"></span></span>
      <span class="val">${fmtRow(r)}</span></div>`;
  const impact = card.rows.filter((r) => !["qot", "qoc"].includes(r.k)), context = card.rows.filter((r) => ["qot", "qoc"].includes(r.k));
  const shim = { pos: card.pos, name: card.name, rows: Object.entries(card.map || {}).map(([k, v]) => ({ k, v })) };
  const poolN = (m) => (lg ? lg.rows.filter((r) => r[3] === card.pos && r[lg.keys.indexOf(m.x)] != null && r[lg.keys.indexOf(m.y)] != null).length : 0);
  const mapOK = poolN(VALUE_MAPS[0]) >= 25;
  const draw = () => {
    const box = el.querySelector("#valueMap"), m = VALUE_MAPS.find((x) => x.k === S.valueMap);
    if (box && lg && poolN(m) >= 25) box.innerHTML = styleMapSVG(lg, shim, pid, m, Math.max(300, box.clientWidth || 520));
  };
  el.innerHTML = `<h2>Value and impact</h2>
    <p class="lede">Evolving-Hockey's models of what he's worth and what changes when he's on the ice, from ${esc(when)}. Unlike plus-minus or raw on-ice numbers, they adjust for teammates, opponents, score and zone starts.</p>
    <div class="plays-notes">${(card.notes || []).map((n) => `<p>${esc(n)}</p>`).join("")}</div>
    <div class="grid-2 plays-grid">
      ${mapOK ? `<div class="figure">
        <div class="chips" role="group" aria-label="Map">${VALUE_MAPS.map((m) => `<button type="button" class="chip" data-vmap="${m.k}" aria-pressed="${S.valueMap === m.k}">${esc(m.label)}</button>`).join("")}</div>
        <div id="valueMap" class="play-map"></div>
        <p class="note">Every ${posOne} with at least 500 minutes in ${esc(card.season)}; the lines are the middle of the pack. Hover or tap a dot for the player, tap again to open his page.</p>
      </div>` : ""}
      <div>
        <h3>Where his ${card.gar == null ? "value" : `${num(card.gar, 1)} goals`} came from</h3>
        ${partBars(card.parts || [], posOne)}
        <h3 class="mix-h">Wins above replacement by season</h3>
        ${warBars(card.history || [])}
        <p class="note"><span class="mix-key"></span> marks a typical ${posOne} above, and his expected WAR (xWAR) by season.${(card.history || []).some((h) => h.war == null) ? " A number in brackets is xWAR only." : ""}</p>
      </div>
    </div>
    <div class="grid-2">
      <div><h3>Percentiles among ${posName}</h3>${impact.map(bar).join("")}</div>
      ${context.length ? `<div><h3>Context</h3>${context.map(bar).join("")}<p class="note">Higher means stronger teammates or tougher opponents, not a better player.</p></div>` : ""}
    </div>
    <details class="fold glossary"><summary>What these stats mean</summary>
      <dl>${VALUE_GLOSSARY.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join("")}</dl></details>
    <p class="note">Models by <a href="https://evolving-hockey.com" target="_blank" rel="noopener">Evolving-Hockey</a>, used with their permission. ${esc(card.season)} regular season.</p>`;
  el.hidden = false;
  draw();
  let armed = null, ptype = "mouse";
  const box = el.querySelector("#valueMap");
  box?.addEventListener("pointerdown", (e) => (ptype = e.pointerType));
  box?.addEventListener("click", (e) => {
    const link = e.target.closest("a");
    if (!link || ptype === "mouse" || armed === link) return;
    e.preventDefault();
    e.stopPropagation();
    armed = link;
    const r = link.getBoundingClientRect();
    showTip(link, r.left + r.width / 2, r.top);
  });
  el.querySelectorAll("[data-vmap]").forEach((b) => b.addEventListener("click", () => {
    S.valueMap = b.dataset.vmap;
    el.querySelectorAll("[data-vmap]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.vmap === S.valueMap));
    draw();
  }));
}

// ------------------------------------------------------------------ highlights
const ROLE = { G: "Goal", A1: "Primary assist", A2: "Secondary assist" };
async function renderReel(el, reel, log, name) {
  const items = reel || [];
  let video = "";
  try {   // the latest game of his with official NHL highlights on YouTube (loaded on tap, through YouTube's player)
    const d = await newsIndex();
    const g = [...(log || [])].reverse().find((x) => d.highlights && d.highlights[String(x.id)]);
    if (g) video = `<div class="reel-video">${videoCard({ id: d.highlights[String(g.id)], channel: "NHL on YouTube", published: null, teams: [],
      title: `Highlights: ${shortDate(g.date)} ${g.home ? "vs" : "at"} ${g.opp}` }).replace(/<div class="ni-meta">.*?<\/div>/s, "")}</div>`;
  } catch (e) { video = ""; }
  if (!items.length && !video) { el.hidden = true; return; }
  const per = (x) => (x.ptype === "OT" ? "OT" : ["", "1st", "2nd", "3rd"][x.period] || "");
  const item = (x) => `<li class="goal-item reel-item">
      <span class="reel-role reel-${x.role}">${x.role === "G" ? "G" : x.role}</span>
      <div><div class="gi-top"><span class="gi-when">${shortDate(x.date)} ${x.home ? "vs" : "at"} ${x.opp}</span> <b>${ROLE[x.role] || "Assist"}</b>
          <span class="dim">${per(x)} ${esc(x.t)}</span></div>
        <div class="gi-sub">${x.role === "G" ? "" : `On ${esc(x.scorer)}'s goal. `}${esc(strengthLabel[x.strength] || x.strength || "")}${x.shot ? `, ${esc(x.shot)}` : ""}${x.xg != null ? `, a ${pct(x.xg)} chance` : ""}.</div></div>
      <span class="gi-acts">${x.seq ? `<button type="button" class="watch replay" data-rg="${x.game}" data-re="${x.eid}">Replay</button>` : ""}
        ${x.clip ? `<a class="watch" href="${esc(x.clip)}" target="_blank" rel="noopener">Watch</a>` : ""}</span></li>`;
  const goals = items.filter((x) => x.role === "G").length, ast = items.length - goals;
  S.reelN = 8;
  const list = () => `<ol class="goal-list">${items.slice(0, S.reelN).map(item).join("")}</ol>
    ${items.length > S.reelN ? `<div class="controls" style="margin-top:10px"><button type="button" class="chip" data-reelmore>Show all ${items.length}</button></div>` : ""}`;
  el.innerHTML = `<h2>Highlights</h2>
    <p class="lede">${items.length ? `His ${goals} goal${goals === 1 ? "" : "s"} and ${ast} assist${ast === 1 ? "" : "s"} this season, newest first. Replay rebuilds the play from the NHL's recorded events and shift charts; Watch opens the official clip on NHL.com.` : "No goals or assists yet this season."}</p>
    ${video}<div id="reelList">${list()}</div>`;
  el.hidden = false;
  bindMedia(el, []);
  el.addEventListener("click", async (e) => {
    const more = e.target.closest("[data-reelmore]");
    if (more) { S.reelN = items.length; el.querySelector("#reelList").innerHTML = list(); return; }
    const b = e.target.closest("[data-rg]");
    if (!b) return;
    const g = await getJSON(`data/games/${b.dataset.rg}.json`);
    D._names = Object.fromEntries((g.players || []).map((p) => [p.id, p.name]));
    openTheater(g, b.dataset.re);
  });
}

// ------------------------------------------------------------------ "How he plays" sub-tab
// One view for everything about his game beyond the box score: a short summary up top, then each model's full
// card folded underneath, drawn the first time it's opened (the style maps need a visible box to size against).
function renderHowHePlays(el, f, p) {
  const posName = p.pos === "D" ? "defensemen" : "forwards";
  const ord = (x) => ordinal(Math.min(99, Math.max(1, Math.round(100 * x))));
  const rows = [];
  const row = (label, pctl, value, text, fold) => rows.push({ label, pctl, value, text, fold });
  const t = f.threat;
  if (t && t.toi >= 200) row("Threat added", t.pct, `${signed(t.total60, 2)}/60`,
    `Every play he makes, valued by what it did to his team's chances. ${t.pct != null ? `${ord(t.pct)} percentile among ${posName}.` : ""}`, "threat");
  const eh = f.eh;
  if (eh && eh.war != null) row("Value", eh.rank && eh.qual ? 1 - (eh.rank - 1) / eh.qual : null, `${num(eh.war, 1)} WAR`,
    `Wins above a replacement-level player in ${eh.season}${eh.rank && eh.qual ? `, ${ordinal(eh.rank)} of ${eh.qual} ${posName}` : ""}. Evolving-Hockey's model.`, "value");
  const dm = f.defense && f.defense[f.defense.main];
  if (dm && dm.p && dm.p.xga60_rel != null) row("Defense", dm.p.xga60_rel, `${signed(dm.v.xga60_rel, 2)}/60`,
    `Chances against with him on the ice compared with his team while he sits (${dm.season}). Negative is better.`, "defense");
  const a = f.a3z;
  if (a) {
    const tv = a.value && (a.value.rows || []).find((r) => r.k === "total_v");
    row("Puck moving", tv ? tv.pctile : null, tv ? `${signed(tv.v, 3)}/60` : "",
      `${a.style ? a.style + " " : ""}Hand-tracked by All Three Zones${tv ? `; what his entries, exits and denials are worth in ${a.value.season}` : ""}.`, "a3z");
  }
  const lk = f.like && f.like.comps && f.like.comps[0];
  if (lk) row("Plays like", null, `${lk.match}% match`, `Closest style: ${lk.name} (${lk.team})${lk.shared.length ? `. Both ${lk.shared.slice(0, 2).join(" and ")}` : ""}.`, "like");
  if (!rows.length) { el.innerHTML = `<p class="empty">Not enough of his play tracked yet. These views fill in once he has a few hundred minutes this season or last.</p>`; return; }
  const folds = {
    threat: ["Threat added", "Every event he's part of, valued by what it did to the next 20 seconds", (box) => renderThreat(box, f, p)],
    value: ["Value and impact", "Evolving-Hockey: wins above replacement, and what changes with him on the ice", (box) => renderValue(box, eh, p.id)],
    defense: ["Defense", "Chances against, blocks, takeaways and how he's deployed", (box) => renderDefense(box, { ...f.defense, name: p.name }, p.id, { eh, a3z: a })],
    a3z: ["Hand-tracked play", "All Three Zones: passes, zone entries and exits, and a style map of the league", (box) => renderPlays(box, a, p.id, p.name)],
    like: ["Plays like", "The players whose game looks most like his", (box) => renderLike(box, f.like, p.name)],
  };
  el.innerHTML = `<section class="zone glance">
      <h2>At a glance</h2>
      <p class="lede">The short version of how ${esc(p.name)} plays. Bars are his percentile among ${posName}; open any line below for the full picture.</p>
      <div class="glance-rows">${rows.map((r) => `<button type="button" class="glance-row" data-open="${r.fold}">
        <span class="gl-l">${r.label}</span>
        ${r.pctl == null ? `<span></span>` : `<span class="bar-track"><span class="bar-fill" style="width:${Math.round(100 * r.pctl)}%"></span></span>`}
        <b class="gl-v">${esc(r.value)}</b>
        <span class="gl-t">${esc(r.text)}</span></button>`).join("")}</div>
    </section>
    ${rows.map((r) => `<details class="fold" data-fold="${r.fold}"><summary><b>${folds[r.fold][0]}</b><span class="dim">${folds[r.fold][1]}</span></summary><section class="zone plays fold-body"></section></details>`).join("")}`;
  const open = (d) => {
    if (d.dataset.done) return;
    d.dataset.done = "1";
    const box = d.querySelector(".fold-body");
    box.innerHTML = `<p class="note">Loading…</p>`;
    Promise.resolve(folds[d.dataset.fold][2](box)).then(() => {
      box.hidden = false;
      if (/Loading…/.test(box.textContent) && box.children.length === 1) box.innerHTML = `<p class="empty">Not enough data for this view yet.</p>`;
    }).catch(() => (box.innerHTML = `<p class="empty">This view didn't load.</p>`));
  };
  el.querySelectorAll("details.fold").forEach((d) => d.addEventListener("toggle", () => d.open && open(d)));
  el.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => {
    const d = el.querySelector(`details[data-fold="${b.dataset.open}"]`);
    if (!d) return;
    d.open = true;
    d.scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: "start" });
  }));
}
