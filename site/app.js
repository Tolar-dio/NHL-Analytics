/* Read the Ice front end. Plain JS, no build step. Data comes from data/*.json,
   rebuilt every morning by site/build.py. */
"use strict";

const D = {};                       // loaded data
const S = {                         // UI state
  game: null, pos: "all", q: "", sleepOnly: false, mkt: "p_goal", sort: { key: "p_goal", dir: -1 },
  goalies: {}, tLimit: innerWidth < 700 ? 20 : 40, pSort: { key: "pts", dir: -1 }, pPos: "all", pTeam: "all", pMin: 3, pLimit: innerWidth < 700 ? 20 : 60,
};
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { v === "" || v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} },
};

// ------------------------------------------------------------------ number helpers
const pct = (p, d = 0) => (p == null ? "–" : (100 * p).toFixed(d) + "%");
const num = (x, d = 1) => (x == null ? "–" : Number(x).toFixed(d));
// no sign on anything that rounds to zero ("−0.0" reads as a real number)
const signed = (x, d = 1) => { if (x == null) return "–"; const r = +Math.abs(x).toFixed(d); return (r === 0 ? "" : x > 0 ? "+" : "−") + Math.abs(x).toFixed(d); };
function fair(p) {
  if (!p || p <= 0 || p >= 1) return "–";
  return p < 0.5 ? "+" + Math.round((100 * (1 - p)) / p) : String(Math.round((-100 * p) / (1 - p)));
}
function decimalOdds(s) {
  const o = parseFloat(String(s).replace(/[^\d.+-]/g, ""));
  if (!isFinite(o) || Math.abs(o) < 100) return null;
  return o > 0 ? 1 + o / 100 : 1 + 100 / -o;
}
const dateLabel = (iso) => {
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short" }) + " " + d.getDate();
};
// game times in the visitor's own time zone ("7:00 PM EDT")
const gameTime = (utc) => (utc ? new Date(utc).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "");

// ------------------------------------------------------------------ teams, your team, players you follow
const TEAM_NAME = { ANA: "Anaheim Ducks", BOS: "Boston Bruins", BUF: "Buffalo Sabres", CAR: "Carolina Hurricanes", CBJ: "Columbus Blue Jackets",
  CGY: "Calgary Flames", CHI: "Chicago Blackhawks", COL: "Colorado Avalanche", DAL: "Dallas Stars", DET: "Detroit Red Wings", EDM: "Edmonton Oilers",
  FLA: "Florida Panthers", LAK: "Los Angeles Kings", MIN: "Minnesota Wild", MTL: "Montréal Canadiens", NJD: "New Jersey Devils",
  NSH: "Nashville Predators", NYI: "New York Islanders", NYR: "New York Rangers", OTT: "Ottawa Senators", PHI: "Philadelphia Flyers",
  PIT: "Pittsburgh Penguins", SEA: "Seattle Kraken", SJS: "San Jose Sharks", STL: "St. Louis Blues", TBL: "Tampa Bay Lightning",
  TOR: "Toronto Maple Leafs", UTA: "Utah Mammoth", VAN: "Vancouver Canucks", VGK: "Vegas Golden Knights", WPG: "Winnipeg Jets", WSH: "Washington Capitals" };
const DIVISIONS = [["Atlantic", "BOS BUF DET FLA MTL OTT TBL TOR"], ["Metropolitan", "CAR CBJ NJD NYI NYR PHI PIT WSH"],
  ["Central", "CHI COL DAL MIN NSH STL UTA WPG"], ["Pacific", "ANA CGY EDM LAK SEA SJS VAN VGK"]].map(([d, t]) => [d, t.split(" ")]);
const teamName = (abbr) => TEAM_NAME[abbr] || abbr;
// each team's main color, and a lighter one that reads on the dark theme (colors only: no logos, which are trademarks)
const TEAM_COLOR = { ANA: ["#F47A38", "#F78F55"], BOS: ["#C99A1E", "#FFB81C"], BUF: ["#003087", "#5B8DEF"], CAR: ["#CE1126", "#F05A6B"],
  CBJ: ["#002654", "#5E86C2"], CGY: ["#C8102E", "#F2C14E"], CHI: ["#CF0A2C", "#F25A6C"], COL: ["#6F263D", "#4A90D9"], DAL: ["#006847", "#3FB47E"],
  DET: ["#CE1126", "#F05A6B"], EDM: ["#FF4C00", "#FF7A3D"], FLA: ["#C8102E", "#E8B74A"], LAK: ["#111111", "#A2AAAD"], MIN: ["#154734", "#53A07A"],
  MTL: ["#AF1E2D", "#E8545F"], NJD: ["#CE1126", "#F05A6B"], NSH: ["#C99A1E", "#FFB81C"], NYI: ["#00539B", "#F47D30"], NYR: ["#0038A8", "#6A92E8"],
  OTT: ["#C52032", "#E0B44C"], PHI: ["#F74902", "#FF7A3D"], PIT: ["#C9920E", "#FCB514"], SEA: ["#001628", "#99D9D9"], SJS: ["#006D75", "#3FBFC8"],
  STL: ["#002F87", "#FCB514"], TBL: ["#002868", "#6A92E8"], TOR: ["#00205B", "#6A92E8"], UTA: ["#2C6FAE", "#71AFE5"], VAN: ["#00205B", "#3FB47E"],
  VGK: ["#8C7341", "#C9AE72"], WPG: ["#041E42", "#5B8DEF"], WSH: ["#C8102E", "#F05A6B"] };
// second colors, used for the home side when both teams wear nearly the same color (Bruins and Penguins)
const TEAM_ALT = { ANA: ["#8C7341", "#D4B47C"], BOS: ["#111111", "#C8CDD2"], BUF: ["#C99A1E", "#FFB81C"], CAR: ["#111111", "#C8CDD2"],
  CBJ: ["#CE1126", "#F05A6B"], CGY: ["#111111", "#F05A6B"], CHI: ["#111111", "#C8CDD2"], COL: ["#236192", "#B2496A"], DAL: ["#5A6A72", "#A2AAAD"],
  DET: ["#111111", "#C8CDD2"], EDM: ["#041E42", "#5B8DEF"], FLA: ["#041E42", "#5B8DEF"], LAK: ["#6E7478", "#E8F0F6"], MIN: ["#A6192E", "#E8545F"],
  MTL: ["#192168", "#6A7FE0"], NJD: ["#111111", "#C8CDD2"], NSH: ["#041E42", "#5B8DEF"], NYI: ["#F47D30", "#5B8DEF"], NYR: ["#CE1126", "#F05A6B"],
  OTT: ["#111111", "#C8CDD2"], PHI: ["#111111", "#C8CDD2"], PIT: ["#111111", "#C8CDD2"], SEA: ["#355464", "#68A2B9"], SJS: ["#111111", "#C8CDD2"],
  STL: ["#C99A1E", "#5B8DEF"], TBL: ["#111111", "#C8CDD2"], TOR: ["#4A5A6A", "#C8CDD2"], UTA: ["#090909", "#C8CDD2"], VAN: ["#00843D", "#6A92E8"],
  VGK: ["#333F42", "#C8CDD2"], WPG: ["#AC162C", "#F05A6B"], WSH: ["#041E42", "#5B8DEF"] };
const tc = (abbr, k = "tc", alt = false) => { const c = (alt && TEAM_ALT[abbr]) || TEAM_COLOR[abbr] || ["#1f4e9c", "#5b8deb"]; return `--${k}-l:${c[0]};--${k}-d:${c[1]}`; };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const near = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i])) < 110;
// both sides of a matchup, with the home team on its second color when the two would blur together
const tc2 = (away, home) => {
  const A = TEAM_COLOR[away], H = TEAM_COLOR[home];
  const clash = A && H && (near(A[0], H[0]) || near(A[1], H[1]));
  return `${tc(away, "ta")};${tc(home, "th", clash)}`;
};
const mugUrl = (team, id) => `https://assets.nhle.com/mugs/nhl/${esc(D.meta.season)}/${esc(team)}/${id}.png`;
const mug = (team, id, name, size = 44) => `<img class="mug" src="${mugUrl(team, id)}" alt="" width="${size}" height="${size}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'mug mug-empty'}))">`;
// the visitor's team and the players they follow live in this browser only
const myTeam = () => { const t = store.get("ice-team"); return t && TEAM_NAME[t] ? t : null; };
const FOLLOW_KEY = "ice-follow";
const follows = {
  list() { try { const v = JSON.parse(store.get(FOLLOW_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } },
  has(id) { return this.list().some((x) => x.id === +id); },
  toggle(x) {
    const l = this.list(), i = l.findIndex((y) => y.id === +x.id);
    if (i >= 0) l.splice(i, 1); else l.push({ id: +x.id, kind: x.kind, name: x.name, team: x.team });
    store.set(FOLLOW_KEY, l.length ? JSON.stringify(l) : "");
    return i < 0;
  },
};
// a Follow button for player and goalie pages
function followBtn(x) {
  const on = follows.has(x.id);
  return `<button type="button" class="follow ${on ? "on" : ""}" data-follow="${x.id}" data-kind="${x.kind}" data-name="${esc(x.name)}" data-team="${esc(x.team || "")}"
    aria-pressed="${on}">${on ? "Following" : "Follow"}</button>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest?.("[data-pickteam]")) { openTeamPicker(); return; }
  const b = e.target.closest?.("[data-follow]");
  if (!b) return;
  const on = follows.toggle({ id: b.dataset.follow, kind: b.dataset.kind, name: b.dataset.name, team: b.dataset.team });
  b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); b.textContent = on ? "Following" : "Follow";
});
function setMyTeam(t) {
  store.set("ice-team", t || "");
  applyTeamButton();
}
function applyTeamButton() {
  const b = $("#teamBtn"), t = myTeam();
  if (!b) return;
  b.textContent = t ? t : "Your team";
  b.classList.toggle("set", !!t);
  b.setAttribute("aria-label", t ? `Your team: ${teamName(t)}. Change it` : "Pick your team");
}
// the team picker: a dialog of all 32 teams by division
function openTeamPicker(after) {
  let dlg = $("#teamDlg");
  if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "teamDlg"; dlg.className = "team-dlg"; document.body.appendChild(dlg); }
  const cur = myTeam();
  dlg.innerHTML = `<form method="dialog" class="td-head"><h2>Pick your team</h2><button class="chip" value="close" aria-label="Close">Close</button></form>
    <p class="note">We'll put your team first on Tonight, highlight it on the league chart, and open it when you tap Teams. It's saved in this browser only.</p>
    <div class="td-grid">${DIVISIONS.map(([d, ts]) => `<div><h3>${d}</h3>${ts.map((t) => `<button type="button" class="td-team ${t === cur ? "on" : ""}" data-myteam="${t}">
      <b>${t}</b><span>${esc(TEAM_NAME[t])}</span></button>`).join("")}</div>`).join("")}</div>
    ${cur ? `<p class="note"><button type="button" class="linkish" data-myteam="">Clear my team</button></p>` : ""}`;
  dlg.onclick = (e) => {
    const b = e.target.closest("[data-myteam]");
    if (b) { setMyTeam(b.dataset.myteam); dlg.close(); if (after) after(b.dataset.myteam); else route(); return; }
    if (e.target === dlg) dlg.close();   // click on the backdrop
  };
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
}

// Poisson helpers for client-side recomputation when a goalie is swapped
function poisPmf(l, n) { const out = [Math.exp(-l)]; for (let k = 1; k <= n; k++) out.push((out[k - 1] * l) / k); return out; }
function totalDist(la, lb) {
  const N = 15, a = poisPmf(la, N), b = poisPmf(lb, N), out = new Array(2 * N + 2).fill(0);
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) out[i + j + (i === j ? 1 : 0)] += a[i] * b[j];
  return out;
}

// ------------------------------------------------------------------ tooltip
const tip = $("#tip");
function showTip(target, x, y) {
  tip.innerHTML = target.dataset.tip;
  tip.hidden = false;
  placeTip(x, y);
}
function placeTip(x, y) {
  const r = tip.getBoundingClientRect();
  let left = x + 14, top = y + 14;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (top + r.height > innerHeight - 8) top = y - r.height - 14;
  tip.style.left = Math.max(8, left) + "px";
  tip.style.top = Math.max(8, top) + "px";
}
document.addEventListener("pointermove", (e) => {
  const t = e.target.closest?.("[data-tip]");
  if (t && e.pointerType === "mouse") showTip(t, e.clientX, e.clientY);
  else if (e.pointerType === "mouse" && !e.target.closest?.(".shotmap svg")) tip.hidden = true;
});
document.addEventListener("click", (e) => {
  const t = e.target.closest?.("[data-tip]");
  if (t && !t.closest("a,button")) { const r = t.getBoundingClientRect(); showTip(t, r.left + r.width / 2, r.top); }
  else tip.hidden = true;
});
addEventListener("scroll", () => (tip.hidden = true), { passive: true });

// ------------------------------------------------------------------ SVG building blocks
const mainW = (max, min = 320) => Math.max(min, Math.min(max, ($("#view").clientWidth || 1000) - 32));
function ticks(lo, hi, n = 5) {
  const step0 = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

function rinkSVG(shots, opts = {}) {
  // half rink in feet: centre red line x=0, blue line x=25, goal line x=89, boards x=100
  return `<svg class="chart rink" viewBox="-1 -43.5 102 87" role="img" aria-label="${esc(opts.label || "Shot map")}">
    <path class="boards" d="M0,-42.5 L72,-42.5 A28,28 0 0 1 100,-14.5 L100,14.5 A28,28 0 0 1 72,42.5 L0,42.5 Z"/>
    <rect class="redline" x="-0.5" y="-42.5" width="1" height="85"/>
    <rect class="blueline" x="25" y="-42.5" width="1" height="85"/>
    <circle class="dot" cx="20" cy="-22" r="0.6"/><circle class="dot" cx="20" cy="22" r="0.6"/>
    <text class="zone-label" x="1.5" y="41">Center line</text><text class="zone-label" x="26.5" y="41">Blue line</text>
    <circle class="circle" cx="69" cy="-22" r="15"/><circle class="circle" cx="69" cy="22" r="15"/>
    <circle class="dot" cx="69" cy="-22" r="0.6"/><circle class="dot" cx="69" cy="22" r="0.6"/>
    <line class="goalline" x1="89" y1="-36.7" x2="89" y2="36.7"/>
    <path class="crease" d="M89,-4 L85.5,-4 A6,6 0 0 0 85.5,4 L89,4 Z"/>
    <rect class="net" x="89" y="-3" width="3.3" height="6" rx="0.8"/>
    ${shotDots(shots, opts.scale || 1, 0.7, 3.4)}
  </svg>`;
}

// ------------------------------------------------------------------ shot maps: tap or click a dot for its details
// Every shot map is wrapped by shotMap(): the dots carry their index, a tap picks the nearest dot (so small
// ones are easy to hit on a phone), the picked dot gets a ring and its details show in a panel under the
// map, which stays put however the page is zoomed. Mouse hover shows a short label.
const SHOT_TYPE = { w: "Wrist shot", s: "Snap shot", l: "Slap shot", b: "Backhand", t: "Tip-in", d: "Deflection", r: "Wraparound",
  p: "Poke", a: "Batted puck", x: "Between-the-legs shot", c: "Lacrosse-style shot" };
const STATE_NAME = { PP: "power play", SH: "shorthanded", EN: "into an empty net", EA: "with the extra attacker" };
const SHOTMAPS = {};
let smSeq = 0, smPointer = "mouse";
function shotDots(shots, scale, base, k) {
  const marks = shots.map((s, i) => {
    const [x, y, xg, g] = s, rr = (base + Math.sqrt(xg / 1000) * k) * scale;
    return { g, svg: `<circle class="${g ? "goal" : "shot"}" cx="${x}" cy="${-y}" r="${(g ? Math.max(rr, 1.3) : rr).toFixed(2)}" data-i="${i}"></circle>` };
  });
  marks.sort((a, b) => a.g - b.g);   // goals on top
  return marks.map((m) => m.svg).join("") + `<g class="sm-sel" aria-hidden="true"></g>`;
}
// kind "game": shots carry game fields (see site/games.py); "player"/"team": [x, y, xg, goal, game number, second, type(, shooter)]
function shotMap(svg, shots, ctx) {
  const id = "sm" + ++smSeq;
  for (const k of Object.keys(SHOTMAPS)) if (!document.getElementById(k)) delete SHOTMAPS[k];
  const order = shots.map((s, i) => i).sort((a, b) => (ctx.kind === "game" ? shots[a][5] - shots[b][5] : (shots[a][4] - shots[b][4]) || (shots[a][5] - shots[b][5])));
  SHOTMAPS[id] = { shots, ctx, order, sel: -1 };
  const hint = shots.length ? `Tap a dot for the shot's details, or <button type="button" class="linkish" data-sm-first="goal">start with the first goal</button>.` : "No shots yet.";
  return `<div class="shotmap" id="${id}">${svg}<div class="shot-info" aria-live="polite"><p class="si-hint">${hint}</p></div></div>`;
}
const smClock = (sec) => {
  const per = Math.min(Math.floor(sec / 1200) + 1, 4), t = sec - (per - 1) * 1200;
  return `${["1st", "2nd", "3rd", "OT"][per - 1]}, ${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")} in`;
};
function smNearest(map, svg, e, maxPx) {
  const ctm = svg.getScreenCTM();
  if (!ctm) return -1;
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
  let best = -1, bd = Infinity;
  map.shots.forEach((s, i) => { const d = Math.hypot(s[0] - pt.x, -s[1] - pt.y) - (s[3] ? 0.6 : 0); if (d < bd) { bd = d; best = i; } });
  return bd * Math.hypot(ctm.a, ctm.b) <= maxPx ? best : -1;
}
function smLabel(map, i) {
  const s = map.shots[i], c = map.ctx, nm = c.kind === "game" ? c.names[s[6]] : c.kind === "team" ? c.names[s[8]] : c.name;
  return `${s[3] ? "<b>Goal</b>" : "Shot"}${nm ? ` by ${esc(nm)}` : ""}, ${(s[2] / 10).toFixed(1)}% chance<br><span class="dim">Click for details</span>`;
}
function smSelect(box, i) {
  const map = SHOTMAPS[box.id];
  if (!map) return;
  const svg = box.querySelector("svg"), layer = svg.querySelector(".sm-sel"), info = box.querySelector(".shot-info");
  map.sel = i;
  box.classList.toggle("has-sel", i >= 0);
  if (i < 0) { layer.innerHTML = ""; return; }
  const s = map.shots[i], dot = svg.querySelector(`circle[data-i="${i}"]`), r = dot ? +dot.getAttribute("r") : 1.5;
  // the picked dot is redrawn on top with a ring around it
  const vb = svg.viewBox.baseVal, ring = r + Math.max(2.4, vb.width / 60);
  layer.innerHTML = `<line class="sm-cross" x1="${vb.x}" x2="${vb.x + vb.width}" y1="${-s[1]}" y2="${-s[1]}"/>
    <line class="sm-cross" x1="${s[0]}" x2="${s[0]}" y1="${vb.y}" y2="${vb.y + vb.height}"/>
    <circle class="sm-ring" cx="${s[0]}" cy="${-s[1]}" r="${ring.toFixed(2)}"/>
    <circle class="${s[3] ? "goal" : "shot"} sm-on" cx="${s[0]}" cy="${-s[1]}" r="${r}"/>`;
  const pos = map.order.indexOf(i);
  info.innerHTML = `${smDescribe(map, i)}
    <div class="si-nav"><button type="button" class="chip" data-sm-step="-1" ${pos <= 0 ? "disabled" : ""} aria-label="Previous shot">‹ Earlier</button>
      <span class="dim">${pos + 1} of ${map.order.length}</span>
      <button type="button" class="chip" data-sm-step="1" ${pos >= map.order.length - 1 ? "disabled" : ""} aria-label="Next shot">Later ›</button>
      <button type="button" class="chip" data-sm-goal="1">Next goal</button>
      <button type="button" class="linkish" data-sm-clear>Clear</button></div>`;
  if (map.ctx.kind !== "game") smGameLine(box, s);
}
// NHL EDGE only publishes each player's ten hardest shots, so most shots have no speed
const speedNote = (mph) => (mph ? ` · <b>${num(mph, 1)} mph</b> <span class="dim">(one of his 10 hardest this season)</span>` : "");
function smDescribe(map, i) {
  const s = map.shots[i], c = map.ctx;
  const type = SHOT_TYPE[c.kind === "game" ? s[8] : s[6]] || "Shot";
  const dist = c.kind === "game" && s[9] != null ? s[9] : Math.round(Math.hypot(89 - Math.abs(s[0]), s[1]));
  const chance = `${(s[2] / 10).toFixed(1)}% chance (xG ${(s[2] / 1000).toFixed(2)})`;
  if (c.kind !== "game") {
    const who = c.kind === "team" ? c.names[s[8]] : c.name, pid = c.kind === "team" ? s[8] : c.id;
    return `<p class="si-head"><b class="${s[3] ? "si-goal" : ""}">${s[3] ? "Goal" : "Shot"}</b>${who ? ` · ${playerLink(pid, who)}` : ""} · <span class="si-game">${smClock(s[5])}</span></p>
      <p class="si-body">${type} from ${dist} ft · ${chance}${speedNote(s[7])}</p>`;
  }
  const team = s[4] ? c.home : c.away, opp = s[4] ? c.away : c.home;
  // score just before this shot, from the shooter's side
  let mine = 0, theirs = 0;
  for (const j of map.order) { if (j === i) break; const q = map.shots[j]; if (q[3]) (q[4] === s[4] ? mine++ : theirs++); }
  const score = mine === theirs ? `tied ${mine}-${theirs}` : `${team} ${mine > theirs ? "up" : "down"} ${mine}-${theirs}`;
  const flags = s[12] || 0, bits = [];
  if (flags & 1) bits.push("rebound");
  if (flags & 2) bits.push("off the rush");
  if (STATE_NAME[s[7]]) bits.push(STATE_NAME[s[7]]);
  const goal = s[3] && c.goals ? c.goals.find((x) => String(x.eid) === String(s[11])) : null;
  const goalie = s[10] ? c.names[s[10]] : "";
  const result = s[3] ? "" : flags & 4 ? (goalie ? `Saved by ${esc(goalie)}` : "On net, saved") : "Missed the net";
  const shooter = s[6] && c.names[s[6]] ? (c.live ? esc(c.names[s[6]]) : playerLink(s[6], c.names[s[6]])) : team;
  return `<p class="si-head"><b class="${s[3] ? "si-goal" : ""}">${s[3] ? "Goal" : "Shot"}</b> · ${shooter} <span class="dim">${team}</span> · ${smClock(s[5])}</p>
    <p class="si-body">${type} from ${dist} ft · ${chance}${speedNote(s[14])}${bits.length ? ` · ${bits.join(", ")}` : ""}</p>
    <p class="si-body">${result ? `${result} · ` : goalie ? `Beat ${esc(goalie)} · ` : ""}${score} before it${s[13] >= 0 ? ` · ${s[13]} s into his shift` : ""}</p>
    ${goal ? `<p class="si-body">${goal.assists && goal.assists.length ? `Assists: ${goal.assists.map((a) => playerLink(a.pid, a.name)).join(", ")}` : "Unassisted"}${goal.num ? ` · his ${ordinal(goal.num)} of the season` : ""}
      ${c.seqs && c.seqs[String(goal.eid)] ? ` · <button type="button" class="linkish" data-replay="${goal.eid}">Replay it</button>` : ""}${goal.clip ? ` · <a href="${esc(goal.clip)}" target="_blank" rel="noopener">Watch on NHL.com</a>` : ""}</p>` : ""}`;
}
async function smGameLine(box, s) {
  try {
    const idx = await getJSON("data/games/index.json");
    const g = idx.find((x) => x.id % 10000 === s[4]);
    const el = box.querySelector(".si-game");
    if (!g || !el) return;
    const team = SHOTMAPS[box.id]?.ctx.team || (D.skaters.find((p) => p.id === (SHOTMAPS[box.id]?.ctx.id ?? s[7]))?.team);
    const opp = team === g.home ? `vs ${g.away}` : team === g.away ? `at ${g.home}` : `${g.away} at ${g.home}`;
    el.innerHTML = `<a href="#game/${g.id}">${shortDate(g.date)} ${opp}</a>, ${smClock(s[5])}`;
  } catch (e) { /* the clock alone is fine */ }
}
// the live page redraws every minute; keep the picked shot (matched by time and shooter)
function smKeep(root) {
  const box = root.querySelector(".shotmap"), m = box && SHOTMAPS[box.id];
  return m && m.sel >= 0 ? m.shots[m.sel].slice(5, 7) : null;
}
function smRestore(root, keep) {
  const box = root.querySelector(".shotmap"), m = box && SHOTMAPS[box.id];
  if (!keep || !m) return;
  const i = m.shots.findIndex((s) => s[5] === keep[0] && String(s[6]) === String(keep[1]));
  if (i >= 0) smSelect(box, i);
}
document.addEventListener("pointerdown", (e) => { smPointer = e.pointerType || "mouse"; }, { capture: true, passive: true });
document.addEventListener("click", (e) => {
  const box = e.target.closest?.(".shotmap");
  if (!box || !SHOTMAPS[box.id]) return;
  const map = SHOTMAPS[box.id], b = e.target.closest("button");
  if (b && b.dataset.smStep) {
    const pos = map.order.indexOf(map.sel) + +b.dataset.smStep;
    if (pos >= 0 && pos < map.order.length) smSelect(box, map.order[pos]);
    return;
  }
  if (b && (b.dataset.smGoal || b.dataset.smFirst)) {
    const from = b.dataset.smFirst ? -1 : map.order.indexOf(map.sel);
    const next = map.order.slice(from + 1).find((j) => map.shots[j][3]) ?? map.order.find((j) => map.shots[j][3]);
    smSelect(box, next ?? map.order[0]);
    return;
  }
  if (b && b.dataset.replay && map.ctx.game && typeof openTheater === "function") {
    history.replaceState(null, "", `#game/${map.ctx.game.id}/${b.dataset.replay}`);
    openTheater(map.ctx.game, b.dataset.replay);
    return;
  }
  if (b && "smClear" in b.dataset) { smSelect(box, -1); box.querySelector(".shot-info").innerHTML = `<p class="si-hint">Tap a dot for the shot's details.</p>`; return; }
  const svg = e.target.closest("svg");
  if (!svg) return;
  const i = smNearest(map, svg, e, smPointer === "mouse" ? 14 : 26);
  if (i >= 0) { tip.hidden = true; smSelect(box, i); }
});
document.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  const svg = e.target.closest?.(".shotmap svg"), box = svg && svg.closest(".shotmap");
  if (!box || !SHOTMAPS[box.id]) return;
  const i = smNearest(SHOTMAPS[box.id], svg, e, 14);
  svg.style.cursor = i >= 0 ? "pointer" : "";
  if (i >= 0) { tip.innerHTML = smLabel(SHOTMAPS[box.id], i); tip.hidden = false; placeTip(e.clientX, e.clientY); }
  else tip.hidden = true;
});

function scatterTeams(teams, fav) {
  const W = mainW(1000), H = Math.max(440, Math.round(W * 0.56)), m = { l: 52, r: 24, t: 16, b: 48 };
  const xs = teams.map((t) => t.xgf60), ys = teams.map((t) => t.xga60);
  const pad = 0.12;
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (v) => m.t + ((v - y0) / (y1 - y0)) * (H - m.t - m.b);   // fewer allowed = higher on the chart
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const ax = avg(xs), ay = avg(ys);
  const gx = ticks(x0, x1, 6).map((v) => `<line class="grid" x1="${X(v)}" x2="${X(v)}" y1="${m.t}" y2="${H - m.b}"/><text x="${X(v)}" y="${H - m.b + 16}" text-anchor="middle">${v.toFixed(1)}</text>`);
  const gy = ticks(y0, y1, 6).map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(1)}</text>`);
  // place labels right of the dot, else left, above or below, else drop them (tooltip still works)
  const placed = [], lw = 30, lh = 14;
  const hit = (b) => placed.some((p) => b.x < p.x + p.w && b.x + b.w > p.x && b.y < p.y + p.h && b.y + b.h > p.y);
  const order = [...teams].sort((a, b) => (b.team === fav) - (a.team === fav));
  order.forEach((t) => placed.push({ x: X(t.xgf60) - 5, y: Y(t.xga60) - 5, w: 10, h: 10 }));
  const labelPos = {};
  order.forEach((t) => {
    const cx = X(t.xgf60), cy = Y(t.xga60);
    for (const [dx, dy, anchor] of [[8, 0, "start"], [-8, 0, "end"], [0, -13, "middle"], [0, 15, "middle"]]) {
      const left = anchor === "start" ? cx + dx : anchor === "end" ? cx + dx - lw : cx - lw / 2;
      const b = { x: left, y: cy + dy - lh / 2, w: lw, h: lh };
      if (!hit(b) && b.x > m.l && b.x + b.w < W && b.y > m.t && b.y + b.h < H - m.b) { placed.push(b); labelPos[t.team] = { dx, dy, anchor }; return; }
    }
  });
  const dots = teams.map((t) => {
    const isFav = t.team === fav, lp = labelPos[t.team];
    const tipTxt = `<b>${t.team}</b> ${t.w}-${t.l}-${t.otl}, ${t.pts} pts<br>Creates ${t.xgf60.toFixed(2)} xG/60, allows ${t.xga60.toFixed(2)}<br>Expected goal share ${t.xg_pct.toFixed(1)}%`;
    // red is reserved for goals site-wide, so the favourite team is the dark dot with a blue ring
    return `<a href="#teams/${t.team}" aria-label="${esc(teamName(t.team))}" data-tip="${esc(tipTxt)}"><circle cx="${X(t.xgf60)}" cy="${Y(t.xga60)}" r="12" fill="transparent"/>
      <circle cx="${X(t.xgf60)}" cy="${Y(t.xga60)}" r="${isFav ? 6.5 : 4.5}" fill="${isFav ? "var(--ink)" : "var(--blue)"}" stroke="${isFav ? "var(--blue)" : "var(--sheet)"}" stroke-width="${isFav ? 2.5 : 2}"/>
      ${lp ? `<text class="lbl" x="${X(t.xgf60) + lp.dx}" y="${Y(t.xga60) + 4 + lp.dy}" text-anchor="${lp.anchor}" style="${isFav ? "fill:var(--ink);font-weight:700" : ""}">${t.team}</text>` : ""}</a>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Teams by chances created and allowed per 60 minutes">
    ${gx.join("")}${gy.join("")}
    <line class="axis" x1="${X(ax)}" x2="${X(ax)}" y1="${m.t}" y2="${H - m.b}"/>
    <line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${Y(ay)}" y2="${Y(ay)}"/>
    <text x="${W - m.r}" y="${m.t + 12}" text-anchor="end" class="lbl">Outchancing opponents</text>
    <text x="${m.l + 6}" y="${H - m.b - 8}" class="lbl">Getting outchanced</text>
    ${dots.join("")}
    <text x="${(m.l + W - m.r) / 2}" y="${H - 6}" text-anchor="middle">Expected goals created per 60 minutes</text>
    <text transform="translate(12 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle">Expected goals allowed per 60 (fewer is higher)</text>
  </svg>`;
}

function divergingBars(rows, valueKey, labelFn, tipFn, hrefFn) {
  const W = mainW(900), rowH = 24, m = { l: W < 500 ? 150 : 200, r: 44, t: 6 }, H = m.t + rows.length * rowH + 22;
  const maxAbs = Math.max(...rows.map((r) => Math.abs(r[valueKey])), 1);
  const pad = 40;   // room for the value label at either end, so the longest bar never runs into a name
  const X = (v) => m.l + pad + ((v + maxAbs) / (2 * maxAbs)) * (W - m.l - m.r - 2 * pad);
  const bars = rows.map((r, i) => {
    const v = r[valueKey], y = m.t + i * rowH, x0 = X(0), x1 = X(v);
    const left = Math.min(x0, x1), w = Math.max(Math.abs(x1 - x0), 1.5);
    const col = v >= 0 ? "var(--blue)" : "var(--red)";
    const rx = Math.min(4, w / 2);
    const g = `<g data-tip="${esc(tipFn(r))}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>
      <text x="${m.l - 8}" y="${y + 15}" text-anchor="end" class="lbl">${esc(W < 500 ? labelFn(r).replace(/^(\S)\S*\s/, "$1. ") : labelFn(r))}</text>
      <rect x="${left}" y="${y + 5}" width="${w}" height="12" rx="${rx}" fill="${col}"/>
      <text x="${v >= 0 ? x1 + 6 : x1 - 6}" y="${y + 15}" text-anchor="${v >= 0 ? "start" : "end"}">${signed(v)}</text></g>`;
    return hrefFn ? `<a href="${hrefFn(r)}">${g}</a>` : g;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Goals saved above expected by goalie">
    <line class="axis" x1="${X(0)}" x2="${X(0)}" y1="0" y2="${H - 18}"/>${bars.join("")}
    <text x="${X(0)}" y="${H - 2}" text-anchor="middle">0 = exactly as many goals as the shots deserved</text></svg>`;
}

function calibrationChart(cal, label) {
  const W = mainW(520), H = Math.round(W * 0.78), m = { l: 52, r: 16, t: 12, b: 44 };
  const top = Math.ceil(Math.max(...cal.map((c) => Math.max(c.pred, c.act))) * 10) / 10 + 0.05;
  const X = (v) => m.l + (v / top) * (W - m.l - m.r), Y = (v) => H - m.b - (v / top) * (H - m.t - m.b);
  const t = ticks(0, top, 4);
  const grid = t.map((v) => `<line class="grid" x1="${X(v)}" x2="${X(v)}" y1="${m.t}" y2="${H - m.b}"/><line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>
    <text x="${X(v)}" y="${H - m.b + 15}" text-anchor="middle">${Math.round(v * 100)}%</text><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v * 100)}%</text>`);
  const nMax = Math.max(...cal.map((c) => c.n));
  const pts = cal.map((c) => `<g data-tip="${esc(`We said ${pct(c.pred, 1)}, it happened ${pct(c.act, 1)}<br>${c.n.toLocaleString()} player-games`)}">
    <circle cx="${X(c.pred)}" cy="${Y(c.act)}" r="${4 + 6 * Math.sqrt(c.n / nMax)}" fill="var(--blue)" stroke="var(--sheet)" stroke-width="2"/></g>`);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid.join("")}
    <line class="axis" x1="${X(0)}" y1="${Y(0)}" x2="${X(top)}" y2="${Y(top)}"/>
    ${pts.join("")}
    <text x="${(m.l + W - m.r) / 2}" y="${H - 6}" text-anchor="middle">What we said</text>
    <text transform="translate(11 ${(m.t + H - m.b) / 2}) rotate(-90)" text-anchor="middle">What happened</text></svg>`;
}

const cellBar = (p, max = 0.5) => `<span class="cellbar"><span>${pct(p)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.min(100, (100 * p) / max)}%"></span></span></span>`;
function divCell(v, scale, digits = 1) {
  if (v == null) return `<span class="dim">–</span>`;
  const w = Math.min(50, (Math.abs(v) / scale) * 50);
  const style = v >= 0 ? `left:50%;width:${w}%;background:var(--blue)` : `right:50%;width:${w}%;background:var(--red)`;
  return `<span class="div-cell"><span class="${v >= 0 ? "pos" : "neg"}">${signed(v, digits)}</span><span class="div-track"><span style="${style}"></span></span></span>`;
}

// sortable table: cols = [{key, label, fmt(row), num:true, nosort}]
const lgSm = (long, short) => `<span class="lg">${long}</span><span class="sm">${short}</span>`;   // a shorter column header on phones
function table(rows, cols, sort, id) {
  const head = cols.map((c) => `<th data-key="${c.key}" class="${c.nosort ? "nosort" : ""} ${c.cls || ""}" ${sort && sort.key === c.key ? `aria-sort="${sort.dir < 0 ? "descending" : "ascending"}"` : ""} scope="col">${c.label}</th>`).join("");
  const body = rows.map((r) => `<tr data-id="${r.id ?? ""}">${cols.map((c) => `<td class="${c.cls || ""}">${c.fmt ? c.fmt(r) : esc(r[c.key] ?? "–")}</td>`).join("")}</tr>`).join("");
  return `<div class="table-wrap"><table id="${id}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function sortRows(rows, sort) {
  return [...rows].sort((a, b) => {
    const va = a[sort.key], vb = b[sort.key];
    if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1;
    return (typeof va === "string" ? va.localeCompare(vb) : va - vb) * sort.dir;
  });
}
function bindSort(root, sort, rerender) {
  $$("th[data-key]:not(.nosort)", root).forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.key;
    if (sort.key === k) sort.dir *= -1; else { sort.key = k; sort.dir = -1; }
    rerender();
  }));
}
const ordinal = (n) => n + ((n % 100 >= 11 && n % 100 <= 13) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"));
const playerLink = (id, name) => `<a class="who" href="#players/${id}">${esc(name)}</a>`;

// ------------------------------------------------------------------ TONIGHT
function goalieFor(game, side) {
  const pick = S.goalies[game.id]?.[side] ?? probableId(game, side) ?? game[side + "_goalie"];
  const opts = game[side + "_goalies"] || [];
  return opts.find((o) => o.id === pick) || opts[0] || { factor: 1, name: "Unknown" };
}
function liveGame(game) {
  // recompute team expected goals and totals for the chosen goalies
  const dfltA = (game.away_goalies || []).find((o) => o.id === game.away_goalie)?.factor || 1;
  const dfltH = (game.home_goalies || []).find((o) => o.id === game.home_goalie)?.factor || 1;
  const ga = goalieFor(game, "away"), gh = goalieFor(game, "home");
  const away_xg = game.away_xg * (gh.factor / dfltH), home_xg = game.home_xg * (ga.factor / dfltA);
  const dist = totalDist(away_xg, home_xg);
  let tot = 0, o55 = 0, o65 = 0;
  dist.forEach((p, k) => { tot += p * k; if (k >= 6) o55 += p; if (k >= 7) o65 += p; });
  return { ...game, away_xg, home_xg, total: tot, o55, o65, ga, gh };
}
// the props markets, and P(X >= k) for a Poisson mean (gamma-mixed with shape r when the build set one)
const MARKETS = [["p_goal", "Goal"], ["p_1pt", "1+ points"], ["p_2pts", "2+ points"], ["p_3pts", "3+ points"],
  ["p_sog2", "2+ shots"], ["p_sog3", "3+ shots"], ["p_sog4", "4+ shots"],
  ["p_blk1", "1+ blocks"], ["p_blk2", "2+ blocks"], ["p_blk3", "3+ blocks"], ["saves", "Goalie saves"]];
const MARKET_GROUPS = [["Scoring", ["p_goal", "p_1pt", "p_2pts", "p_3pts"]], ["Shots on goal", ["p_sog2", "p_sog3", "p_sog4"]],
  ["Blocked shots", ["p_blk1", "p_blk2", "p_blk3"]], ["Goalies", ["saves"]]];
const mktKind = (k) => (k.startsWith("p_sog") ? "sog" : k.startsWith("p_blk") ? "blk" : k === "saves" ? "saves" : k === "p_goal" ? "goal" : "pts");
// a goalie's saves tonight: the team's expected shots against times his save rate (analysis/saves.py), negative binomial
function goalieSaves(game, side) {
  const S2 = game[side + "_saves"]; if (!S2) return null;
  const gl = goalieFor(game, side), x = S2.by[String(gl.id)];
  const sv = x ? x.sv : 0.902, mu = S2.exp_sa * sv;
  return { game, side, id: gl.id, name: gl.name, team: game[side], opp: game[side === "away" ? "home" : "away"], exp_sa: S2.exp_sa,
    sv, sv_season: x && x.sv_season, gp: x ? x.gp : 0, saves_pg: x && x.saves_pg, exp_saves: mu, size: S2.size,
    p20: nbTail(mu, S2.size, 20), p25: nbTail(mu, S2.size, 25), p30: nbTail(mu, S2.size, 30) };
}
// the model's correction to 1+ points (P1_CAL in analysis/models.py), reapplied when a goalie change reprices a player
const p1cal = (p) => { const c = D.tonight.p1cal; if (!c) return p; const q = Math.min(Math.max(p, 1e-4), 1 - 1e-4);
  return 1 / (1 + Math.exp(-(c[0] + c[1] * Math.log(q / (1 - q))))); };
function nbTail(lam, r, k) {
  let p, tot = 0;
  if (!r) { p = Math.exp(-lam); for (let i = 0; i < k; i++) { tot += p; p *= lam / (i + 1); } }
  else { const q = r / (r + lam); p = Math.pow(q, r); for (let i = 0; i < k; i++) { tot += p; p *= ((r + i) / (i + 1)) * (1 - q); } }
  return 1 - tot;
}
function liveProps() {
  const games = Object.fromEntries(D.tonight.games.map((g) => [g.id, liveGame(g)]));
  return D.tonight.props.map((p) => {
    const g = games[p.game]; if (!g) return p;
    const oppGoalie = p.team === g.away ? g.gh : g.ga;
    const k = oppGoalie.factor / (p.g_f || 1);
    if (k === 1) return p;
    const lg = p.lam_g * k, lp = p.lam_p * k, dp = (D.tonight.disp || {});
    const p2 = nbTail(lp, dp.p, 2);
    return { ...p, p_goal: nbTail(lg, dp.g, 1), p_1pt: Math.max(p1cal(nbTail(lp, dp.p, 1)), p2), p_2pts: p2, p_3pts: nbTail(lp, dp.p, 3) };
  });
}

// the model's game numbers next to DraftKings' (published free by the NHL), so totals are read against the
// market, not a league average: the model's totals have never beaten either
function marketLine(g) {
  const m = g.market, mine = `Our numbers: ${g.home} ${pct(winHome(g))}, ${g.total.toFixed(1)} goals`;
  if (!m || m.total == null) return `<div class="game-foot" data-tip="${esc("Our game totals haven't beaten a simple league-average guess in testing, so read them as context.")}">${mine}. No sportsbook line yet.</div>`;
  const ml = (o) => (o > 0 ? `+${o}` : `${o}`);
  const tip = `<b>DraftKings, via the NHL</b><br>${g.away} ${ml(m.ml_away)}, ${g.home} ${ml(m.ml_home)} (${pct(m.p_home)} ${g.home} once the margin is removed)<br>Over/under ${m.total}: over ${ml(m.over)}, under ${ml(m.under)}; the over price implies about ${num(m.implied_total, 1)} goals<br><span class="dim">Our totals haven't beaten the sportsbook line or a league-average guess in testing.</span>`;
  return `<div class="game-foot mkt" data-tip="${esc(tip)}"><span><b>Sportsbook</b> ${g.home} ${pct(m.p_home)}, O/U ${m.total}</span><span class="dim">${mine}</span></div>`;
}
function winHome(g) {
  const a = poisPmf(g.away_xg, 15), h = poisPmf(g.home_xg, 15);
  let w = 0, t = 0;
  a.forEach((pa, i) => h.forEach((ph, j) => { if (j > i) w += pa * ph; else if (i === j) t += pa * ph; }));
  return w + t / 2;
}
// Sleepers: our own under-the-radar picks per game (site/sleepers.py), with the reasons
const SLEEPER_KIND = { depth: "Depth scorer", point: "Underrated for a point" };
function sleeperOf(id) {
  for (const g of (D.tonight && D.tonight.games) || []) for (const x of g.sleepers || []) if (x.id === id) return x;
  return null;
}
function sleeperTag(r) {
  if (!r.sleeper) return "";
  const x = sleeperOf(r.id);
  return `<span class="tag tag-sleeper" data-tip="${esc(`<b>${SLEEPER_KIND[r.sleeper] || "Sleeper"}</b><br>${x ? x.why : ""}`)}">Sleeper</span>`;
}
function sleeperCard(x, game, open) {
  const depth = x.kind === "depth", why = esc(x.why.replace(/\s*We have him at [^.]*\.$/, ""));
  const odds = depth ? `${pct(x.p_goal)} to score (fair ${x.fair_goal}), ${pct(x.p_1pt)} for a point.` : `${pct(x.p_1pt)} for a point (fair ${x.fair_point}), ${pct(x.p_goal)} to score.`;
  return `<details class="pick"${open ? " open" : ""}><summary>${mug(x.team, x.id, x.name, 40)}
      <span class="pk-who"><b>${esc(x.name)}</b><small>${SLEEPER_KIND[x.kind] || "Sleeper"} · ${x.team} vs ${x.opp}</small></span>
      <span class="pk-num"><b>${pct(depth ? x.p_goal : x.p_1pt)}</b><small>${depth ? "to score" : "for a point"}</small></span></summary>
    <div class="pk-body"><p>${why}</p><p>${odds}</p><p>${playerLink(x.id, `${x.name}'s page`)}${game ? ` · <a href="#preview/${game.id}">${game.away} at ${game.home} preview</a>` : ""}</p></div></details>`;
}
// Lines that score together (analysis/sim.py): the game simulator's joint chances for linemates
function linkSection(games, props) {
  const nm = Object.fromEntries((props || []).map((p) => [p.id, p.name]));
  const all = games.flatMap((g) => ((g.sim && g.sim.pairs) || []).map((x) => ({ ...x, g })))
    .filter((x) => nm[x.a] && nm[x.b] && x.p_a > 0 && x.p_b > 0 && x.p_a < 1)
    .map((x) => ({ ...x, lift: x.p_both / (x.p_a * x.p_b), cond: x.p_both / x.p_a, other: (x.p_b - x.p_both) / (1 - x.p_a) }))
    .sort((a, b) => b.p_both - a.p_both).slice(0, 6);
  if (!all.length) return "";
  const ln = (n) => esc(n.split(" ").slice(1).join(" ") || n);
  return `<section class="zone"><h2>Lines that score together</h2>
    <p class="lede">Linemates are usually on the ice for each other's goals, so their nights are tied together. These are tonight's likeliest pairs to both get a point.</p>
    <div class="picks">${all.map((x) => `<details class="pick"><summary>${mug(x.team, x.a, nm[x.a], 40)}${mug(x.team, x.b, nm[x.b], 40)}
      <span class="pk-who"><b>${ln(nm[x.a])} and ${ln(nm[x.b])}</b><small>${x.g.away} at ${x.g.home}</small></span>
      <span class="pk-num"><b>${pct(x.p_both)}</b><small>both score a point</small></span></summary>
      <div class="pk-body"><p>It would be ${pct(x.p_a * x.p_b)} if their nights were unrelated. When ${ln(nm[x.a])} gets a point, ${ln(nm[x.b])} gets one ${pct(x.cond)} of the time, against ${pct(x.other)} when he doesn't.</p>
        <p>${playerLink(x.a, nm[x.a])} · ${playerLink(x.b, nm[x.b])} · <a href="#preview/${x.g.id}">Preview</a></p></div></details>`).join("")}</div>
    <p class="note">From our game simulator, which plays each game out second by second. In testing, linemates both got a point 27% of the time, against 21% if their nights had been unrelated; the simulator said 30%, so we scale its links back by that much.</p></section>`;
}
function sleeperSection(games) {
  const all = games.flatMap((g) => (g.sleepers || []).map((x) => [x, g]));
  if (!all.length) return "";
  return `<section class="zone"><h2>Sleepers</h2>
    <p class="lede">Our under-the-radar picks: depth forwards whose recent shots have been dangerous, and players whose chance of a point is better than their season says. Tap one for the reasons. They're long shots by design, and we <a href="#model">grade every one</a>.</p>
    <div class="picks">${all.sort((a, b) => (a[0].kind === b[0].kind ? 0 : a[0].kind === "depth" ? -1 : 1) || (b[0].kind === "depth" ? b[0].p_goal - a[0].p_goal : b[0].p_1pt - a[0].p_1pt)).map(([x, g]) => sleeperCard(x, g)).join("")}</div></section>`;
}

// the game of the night: your team's game, else the closest game with the most goals in it, among those still to start
// where a game stands: "pre", "in" or "post" from the live scoreboard, or the clock when that hasn't answered
function gamePhase(g) {
  const L = LIVE.byNhl[g.id];
  if (L) return L.state;
  const h = (Date.now() - Date.parse(g.start)) / 36e5;
  return h > 4 ? "post" : h > 0.2 ? "in" : "pre";
}
function heroGame(games, mine) {
  // the biggest game still to be played; once everything has started, the cards below carry the scores
  const pool = games.filter((g) => gamePhase(g) === "pre");
  const score = (g) => { const w = winHome(g); return (1 - Math.abs(2 * w - 1)) * 0.6 + Math.min(1, g.total / 7) * 0.4 + (g.sleepers || []).length * 0.02; };
  const g = (mine && pool.find((x) => x.away === mine || x.home === mine)) || [...pool].sort((a, b) => score(b) - score(a))[0];
  if (!g) return "";
  const wh = winHome(g), yours = mine && (g.away === mine || g.home === mine);
  const props = (D.tonight.props || []).filter((p) => p.game === g.id && !(injuryOf(p.name) && injuryOf(p.name).abbr !== "DTD"));
  const top = (t) => props.filter((p) => p.team === t).sort((a, b) => b.p_goal - a.p_goal).slice(0, 2);
  const goalie = (side, team) => { const x = goalieFor(g, side); return x && x.id ? `<a class="hero-g" href="#goalie/${x.id}">${mug(team, x.id, x.name, 36)}<span><small>In net</small>${esc(x.name)}</span></a>` : ""; };
  const watch = (p) => `<a class="hero-p" href="#players/${p.id}">${mug(p.team, p.id, p.name, 44)}<span><b>${esc(p.name)}</b><small>${pct(p.p_goal)} to score · ${pct(p.p_1pt)} for a point</small></span></a>`;
  const team = (t, side) => `<div class="hero-team hero-${side}"><a class="hero-abbr" href="#teams/${t}">${t}</a><span class="hero-name">${esc(teamName(t))}</span>${goalie(side, t)}</div>`;
  return `<section class="hero tcol" style="${tc2(g.away, g.home)}" aria-label="Game of the night">
    <div class="hero-kicker"><span>${yours ? "Your team tonight" : "Game of the night"}</span><span>${gameTime(g.start)}</span></div>
    <div class="hero-match">${team(g.away, "away")}<div class="hero-at">at</div>${team(g.home, "home")}</div>
    <div class="hero-split" role="img" aria-label="${esc(`Chance to win: ${g.away} ${pct(1 - wh)}, ${g.home} ${pct(wh)}`)}">
      <span class="hs-a" style="width:${100 * (1 - wh)}%"><b data-count="${Math.round(100 * (1 - wh))}">${pct(1 - wh)}</b></span><span class="hs-h"><b data-count="${Math.round(100 * wh)}">${pct(wh)}</b></span></div>
    <p class="hero-line">Our chance to win, with ${num(g.away_xg, 1)} and ${num(g.home_xg, 1)} expected goals${g.market && g.market.p_home != null ? `. The sportsbook says ${g.home} ${pct(g.market.p_home)}` : ""}.</p>
    <div class="hero-watch">${[...top(g.away), ...top(g.home)].map(watch).join("")}</div>
    <div class="hero-cta"><a class="chip chip-solid" href="#preview/${g.id}">Read the preview</a><span class="live-line" data-live="${g.id}"></span></div>
  </section>`;
}

// first visit: what the site is, and a prompt to pick a team
function welcomeCard() {
  if (store.get("ice-welcome")) return "";
  return `<section class="welcome" id="welcome" aria-label="Welcome">
    <div><h2>Welcome to Read the Ice</h2>
      <p>Every NHL game, explained with the numbers behind it: who's most likely to score tonight, which teams are better or worse than their record says, how every goal happened, and how coaches are using their players. Updated every morning, with live scores at night.</p>
      <p class="row" style="gap:10px;flex-wrap:wrap"><button type="button" class="chip chip-solid" data-welcome="team">${myTeam() ? "Change your team" : "Pick your team"}</button><a class="chip" href="#about">How it works</a></p></div>
    <button type="button" class="welcome-x" data-welcome="close" aria-label="Dismiss">×</button></section>`;
}
function bindWelcome(view) {
  const w = $("#welcome", view);
  if (!w) return;
  w.addEventListener("click", (e) => {
    const b = e.target.closest("[data-welcome]");
    if (!b) return;
    store.set("ice-welcome", "1");
    if (b.dataset.welcome === "team") openTeamPicker(() => route());
    else w.remove();
  });
}
// one line on how our numbers have held up, linking to the full Track record (which lives in the footer now)
function recordLine() {
  const L = D.model && D.model.live;
  if (!L || !L.goal || !L.games) return "";
  return `<p class="record-line"><b>How we've done:</b> across ${L.games.toLocaleString()} games this season we expected ${Math.round(L.goal.pred).toLocaleString()} goal scorers and ${L.goal.act.toLocaleString()} scored, and our scoring chances beat a simple baseline on ${L.goal.nights_beat} of ${L.nights} nights. <a href="#model">Our full track record</a></p>`;
}
// a day without games (and the holiday break): when hockey is back, how the last night went, and what's worth reading
async function renderOffDay(view, mine) {
  const here = location.hash, N = D.meta.next, long = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const mineIn = N && mine && N.games.find((g) => g.includes(mine));
  const days = N ? Math.round((Date.parse(N.date) - Date.parse(D.tonight.date)) / 864e5) : 0;
  view.innerHTML = `${welcomeCard()}<section class="zone page-head"><h1>No games today</h1>
      <p class="lede">${N ? `Hockey is back ${days === 1 ? "tomorrow" : `on ${long(N.date)}`} with ${N.games.length} game${N.games.length === 1 ? "" : "s"}.${mineIn ? ` Your ${esc(teamName(mine))} ${mineIn[0] === mine ? "visit" : "host"} the ${esc(teamName(mineIn[0] === mine ? mineIn[1] : mineIn[0]))}.` : ""} Odds, goalies and previews go up that morning.` : "Odds, goalies and previews go up on the morning of the next game day."}</p>
      ${N ? `<ul class="next-slate" aria-label="Next games">${N.games.map(([a, h]) => `<li><a href="#teams/${a}">${a}</a> <span class="dim">at</span> <a href="#teams/${h}">${h}</a></li>`).join("")}</ul>` : ""}</section>
    <section class="zone" id="offLast"></section><section class="zone" id="offRead" hidden></section><section class="zone" id="offForm" hidden></section>`;
  bindWelcome(view);
  const [idx, feats, pulse] = await Promise.all(["games/index", "features", "pulse"].map((f) => getJSON(`data/${f}.json`).catch(() => null)));
  if (location.hash !== here || !$("#offLast", view)) return;
  const last = (idx || []).filter((g) => g.date === D.meta.last_game);
  if (last.length) $("#offLast", view).innerHTML = `<h2>${days ? "The last night of games" : "Last night"}, ${shortDate(D.meta.last_game)}</h2><ul class="game-list">${last.map((g) => gameRow(g, null)).join("")}</ul>
      <div class="controls" style="margin-top:12px"><a class="chip" href="#goals/${D.meta.last_game}">Replay every goal</a><a class="chip" href="#games">All games</a></div>`;
  const recent = (feats || []).filter((f) => (Date.parse(D.tonight.date) - Date.parse(f.date)) / 864e5 <= 14).slice(0, 3);
  if (recent.length) { const el = $("#offRead", view); el.hidden = false; el.innerHTML = `<h2>Worth reading</h2><div class="read-list">${recent.map(featureCard).join("")}</div>`; }
  const hot = ((pulse || {}).hot || []).slice(0, 5);
  if (hot.length) { const el = $("#offForm", view); el.hidden = false;
    el.innerHTML = `<h2>Who's hot</h2><ul class="facts">${hot.map((x) => `<li>${playerLink(x.id, x.name)} <span class="dim">${esc(x.team)}</span><br>${esc(x.text)}</li>`).join("")}</ul>
      <div class="controls" style="margin-top:14px"><a class="chip" href="#league/form">Everyone's form</a><a class="chip" href="#league">Standings and the playoff race</a><a class="chip" href="#news">News</a></div>`; }
}
function renderTonight(view) {
  const T = D.tonight, mine = myTeam(), followed = follows.list();
  if (!T.games.length) {
    return renderOffDay(view, mine);
  }
  // your team's game goes first
  // then what's on now, what's still to come, and what's over
  const isMine = (g) => (mine && (g.away === mine || g.home === mine) ? 1 : 0), ord = { in: 0, pre: 1, post: 2 };
  const games = T.games.map(liveGame).sort((a, b) => isMine(b) - isMine(a) || ord[gamePhase(a)] - ord[gamePhase(b)]);
  const count = { pre: 0, in: 0, post: 0 };
  games.forEach((g) => count[gamePhase(g)]++);
  const plural = (n) => `${n} game${n === 1 ? "" : "s"}`;
  const on = games.filter((g) => gamePhase(g) !== "pre"), ahead = games.filter((g) => gamePhase(g) === "pre");
  const scoresHead = count.post === games.length ? `${plural(games.length)}, all final` : [count.in && `${count.in} live`, count.post && `${count.post} final`].filter(Boolean).join(", ");
  const scoresLede = count.in ? "Scores update every 30 seconds. Tap a game for the live shot map and win probability."
    : `Tap a game for its shot map, how the chances went and who deserved it.${ahead.length ? "" : " Full recaps go up in the morning, along with the next slate."}`;
  const maxXg = Math.max(...games.flatMap((g) => [g.away_xg, g.home_xg]), 3.5);
  const gameCard = (g) => {
    const side = (abbr, xg, key) => {
      const opts = g[key + "_goalies"] || [], chosen = goalieFor(g, key);
      return `<div class="side side-${key}"><span class="abbr">${abbr}</span>
        <span class="bar-track" data-tip="${esc(`${abbr} expected goals tonight: ${xg.toFixed(2)}`)}"><span class="bar-fill" style="width:${(100 * xg) / maxXg}%"></span></span>
        <span class="xg">${xg.toFixed(2)}</span></div>
        <label class="goalie"><select data-game="${g.id}" data-side="${key}" aria-label="${abbr} goalie">
          ${opts.map((o) => `<option value="${o.id}" ${o.id === chosen.id ? "selected" : ""}>${esc(o.name)} (${o.starts} start${o.starts === 1 ? "" : "s"})</option>`).join("")}
        </select><span class="g-src">${esc(goalieSource(g, key))}${g[key + "_b2b"] ? `<span class="tag tag-b2b" data-tip="${esc("Second night of a back-to-back. Last season, teams in that spot got 47.4% of the expected goals (286 games), and our numbers account for it.")}">Back-to-back</span>` : ""}</span></label>`;
    };
    const yours = isMine(g);
    const wh = winHome(g), ph = gamePhase(g), L = LIVE.byNhl[g.id];
    if (ph !== "pre") {
      const fav = wh >= 0.5 ? g.home : g.away, fp = pct(Math.max(wh, 1 - wh));
      const line = (t, key, me, them) => `<div class="side side-${key} sc-row ${ph === "post" && L && me < them ? "sc-lost" : ""}"><span class="abbr">${t}</span><span class="sc-name">${esc(teamName(t))}</span><b class="sc" data-sc="${g.id}:${key === "away" ? "a" : "h"}">${L ? me : ""}</b></div>`;
      return `<article class="game tcol game-${ph} ${yours ? "is-mine" : ""}" style="${tc2(g.away, g.home)}" data-gid="${g.id}">
      <div class="game-time"><span class="sc-st" data-st="${g.id}">${L ? stateLabel(L) : ph === "post" ? "Final" : "Under way"}</span><a class="preview-link" href="#preview/${g.id}">Preview</a></div>
      ${line(g.away, "away", L?.a, L?.h)}${line(g.home, "home", L?.h, L?.a)}
      <div class="game-foot">We had ${fav} at ${fp} to win.<span data-shots="${g.id}">${L ? ` Shots ${L.sog_a}-${L.sog_h}.` : ""}</span></div>
      <a class="chip chip-solid sc-go" href="#live/${g.id}">${ph === "in" ? "Follow it live" : "See how it went"}</a>
    </article>`;
    }
    return `<article class="game tcol ${S.game === g.id ? "is-picked" : ""} ${yours ? "is-mine" : ""}" style="${tc2(g.away, g.home)}" data-gid="${g.id}">
      <div class="game-time"><span>${gameTime(g.start)}</span><span class="row" style="gap:12px"><a class="preview-link" href="#preview/${g.id}">Preview</a><button type="button" data-pick="${g.id}">Player odds</button></span></div>
      ${side(g.away, g.away_xg, "away")}${side(g.home, g.home_xg, "home")}
      <div class="winsplit" data-tip="${esc(`Our chance to win: ${g.away} ${pct(1 - wh)}, ${g.home} ${pct(wh)}`)}"><span class="ws-a" style="width:${100 * (1 - wh)}%"><b>${pct(1 - wh)}</b></span><span class="ws-h"><b>${pct(wh)}</b></span></div>
      ${marketLine(g)}
      <div class="live-line" data-live="${g.id}"></div>
    </article>`;
  };
  const date = new Date(T.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  view.innerHTML = `<section class="zone page-head"><h1>${esc(date)}</h1></section>`;
  const startAt = Object.fromEntries(T.games.map((g) => [g.id, Date.parse(g.start)]));
  const started = (r) => (startAt[r.game] && Date.now() >= startAt[r.game] ? 1 : 0);
  const MKT_NOTE = {
    sog: "Shots on goal are the official count: goals and saved shots, not misses or blocked shots. We start from his shots per 60 minutes this season, blended with last season, then adjust for tonight's ice time and how many shots the opponent usually allows.",
    blk: "Blocks are the official count, which depends a little on each rink's scorer. We start from his blocks per 60 minutes this season, blended with last season, then adjust for tonight's ice time and how many shots the opponent usually takes. Defensemen block about twice as many shots as forwards.",
    saves: "Saves are for the goalie we expect to start (change him in the game cards above and this updates). We take the shots his team usually allows and the opponent usually takes, then his save rate, which we lean toward league average because save rates swing a lot. Type in a sportsbook's line to see our chance of the over. These are our least certain numbers: in testing they beat a flat league average, but not by much.",
  };
  const drawSaves = () => {
    const Tgs = T.games.map(liveGame).filter((g) => !S.game || g.id === S.game);
    let rows = Tgs.flatMap((g) => ["away", "home"].map((side) => goalieSaves(g, side))).filter(Boolean)
      .map((x) => ({ ...x, id: x.id, gid: x.game.id }));
    if (S.q) rows = rows.filter((r) => (r.name || "").toLowerCase().includes(S.q.toLowerCase()));
    S.gSort ||= { key: "exp_saves", dir: -1 };
    rows = sortRows(rows, S.gSort).sort((a, b) => started({ game: a.gid }) - started({ game: b.gid }));
    const lineKey = (id) => `saveline:${T.date}:${id}`, oKey = (id) => `odds:${T.date}:saves:${id}`;
    const overAt = (r) => { const l = parseFloat(store.get(lineKey(r.id)) || ""); return isFinite(l) ? nbTail(r.exp_saves, r.size, Math.floor(l) + 1) : null; };
    const evCell = (r) => { const d = decimalOdds(store.get(oKey(r.id)) || ""), p = overAt(r);
      if (!d || p == null) return `<span class="dim">–</span>`; const ev = p * d - 1; return `<span class="${ev >= 0 ? "pos" : "neg"}">${signed(100 * ev, 0)}%</span>`; };
    const overCell = (r) => { const p = overAt(r); return p == null ? `<span class="dim">Enter a line</span>` : `<b>${pct(p)}</b> <span class="dim">fair ${fair(p)}</span>`; };
    const cols = [
      { key: "name", label: "Goalie", fmt: (r) => `<div class="pcell">${mug(r.team, r.id, r.name, 32)}<div><a class="who" href="#goalie/${r.id}">${esc(r.name)}</a><span class="sub">${r.team} vs ${r.opp}</span>${started({ game: r.gid }) ? `<span class="tag tag-started" data-tip="This game has started. These numbers were set before puck drop.">Started</span>` : ""}${injuryTag(r.name)}</div></div>` },
      { key: "exp_sa", label: "Shots against", fmt: (r) => num(r.exp_sa, 1), cls: "hide-sm" },
      { key: "sv", label: "Save rate", fmt: (r) => `<span data-tip="${esc(`Our save rate for him: ${r.sv.toFixed(3).slice(1)}, his season ${r.sv_season != null ? r.sv_season.toFixed(3).slice(1) : "not started yet"}, leaned toward league average (about .900) because save rates swing a lot`)}">${r.sv.toFixed(3).slice(1)}<br><span class="dim">${r.sv_season != null ? r.sv_season.toFixed(3).slice(1) + " so far" : "no starts"}</span></span>`, cls: "hide-sm" },
      { key: "exp_saves", label: "Saves: we expect", fmt: (r) => `<b>${num(r.exp_saves, 1)}</b>${r.saves_pg != null ? `<br><span class="dim">${num(r.saves_pg, 1)} a game</span>` : ""}` },
      { key: "p20", label: "20+", fmt: (r) => pct(r.p20), cls: "hide-sm" },
      { key: "p25", label: "25+", fmt: (r) => pct(r.p25) },
      { key: "p30", label: "30+", fmt: (r) => pct(r.p30), cls: "hide-sm" },
      { key: "line", label: "Book line", nosort: true, fmt: (r) => `<input class="odds-in line-in" inputmode="decimal" data-id="${r.id}" placeholder="26.5" value="${esc(store.get(lineKey(r.id)) || "")}" aria-label="Sportsbook saves line for ${esc(r.name)}">` },
      { key: "over", label: "Over chance", nosort: true, fmt: overCell, cls: "over" },
      { key: "odds", label: "Over odds", nosort: true, fmt: (r) => `<input class="odds-in" inputmode="text" data-id="${r.id}" placeholder="odds" value="${esc(store.get(oKey(r.id)) || "")}" aria-label="Book odds on the over for ${esc(r.name)}">` },
      { key: "ev", label: "Return", nosort: true, fmt: evCell, cls: "ev" },
    ];
    $("#propsTable").innerHTML = rows.length ? table(rows, cols, S.gSort, "props") : `<p class="empty">No goalies match.</p>`;
    bindSort($("#propsTable"), S.gSort, drawTable);
    $$("#propsTable .odds-in", view).forEach((inp) => inp.addEventListener("input", () => {
      store.set(inp.classList.contains("line-in") ? lineKey(inp.dataset.id) : oKey(inp.dataset.id), inp.value.trim());
      const r = rows.find((x) => String(x.id) === inp.dataset.id), tr = inp.closest("tr");
      tr.querySelector(".over").innerHTML = overCell(r); tr.querySelector(".ev").innerHTML = evCell(r);
    }));
  };
  const drawTable = () => {
    $("#mktNote").textContent = MKT_NOTE[mktKind(S.mkt)] || "";
    if (S.mkt === "saves") return drawSaves();
    let rows = liveProps();
    if (S.game) rows = rows.filter((r) => r.game === S.game);
    if (S.pos !== "all") rows = rows.filter((r) => r.pos === S.pos);
    if (S.sleepOnly) rows = rows.filter((r) => r.sleeper);
    if (S.followOnly && followed.length) { const ids = new Set(followed.map((x) => x.id)); rows = rows.filter((r) => ids.has(r.id)); }
    if (S.q) rows = rows.filter((r) => plainText(r.name).includes(plainText(S.q)));
    // players ESPN lists as out or on IR sink to the bottom (still shown, flagged)
    const out = (r) => { const x = injuryOf(r.name); return x && x.abbr !== "DTD" ? 1 : 0; };
    // games already under way or over sink below the ones still to come; their numbers were set before puck drop
    const all = sortRows(rows, S.sort).sort((a, b) => started(a) - started(b) || out(a) - out(b));
    rows = all.slice(0, S.game || S.q || S.sleepOnly || S.followOnly ? 400 : S.tLimit);
    const mk = S.mkt, mkLabel = MARKETS.find(([k]) => k === mk)[1];
    const oddsKey = (id) => (mk === "p_goal" ? `odds:${T.date}:${id}` : `odds:${T.date}:${mk}:${id}`);
    const evCell = (r) => {
      const d = decimalOdds(store.get(oddsKey(r.id)) || "");
      if (!d || r[mk] == null) return `<span class="dim">–</span>`;
      const ev = r[mk] * d - 1;
      return `<span class="${ev >= 0 ? "pos" : "neg"}">${signed(100 * ev, 0)}%</span>`;
    };
    const kind = mktKind(mk);
    const other = mk === "p_goal" ? ["p_2pts", "2+ points"] : kind === "blk" ? ["p_sog2", "2+ shots"] : ["p_goal", "Goal chance"];
    const ctxCol = kind === "goal" ? { key: "g", label: "Goals (xG)", fmt: (r) => `${r.g} <span class="dim">(${num(r.ixg, 1)})</span>`, cls: "hide-sm" }
      : kind === "sog" ? { key: "exp_sog", label: "Shots: we expect", fmt: (r) => `<b>${num(r.exp_sog, 1)}</b> <span class="dim">(${num(r.sog_pg, 1)} a game)</span>`, cls: "hide-sm" }
      : kind === "blk" ? { key: "exp_blk", label: "Blocks: we expect", fmt: (r) => `<b>${num(r.exp_blk, 1)}</b> <span class="dim">(${num(r.blk_pg, 1)} a game)</span>`, cls: "hide-sm" }
      : { key: "pts", label: "Points (GP)", fmt: (r) => `${r.pts} <span class="dim">(${r.gp})</span>`, cls: "hide-sm" };
    const cols = [
      { key: "name", label: "Player", fmt: (r) => `<div class="pcell">${mug(r.team, r.id, r.name, 32)}<div>${playerLink(r.id, r.name)}<span class="sub">${r.team} vs ${r.opp}</span>${started(r) ? `<span class="tag tag-started" data-tip="This game has started. These numbers were set before puck drop.">Started</span>` : ""}${sleeperTag(r)}${formTag(r)}${injuryTag(r.name)}${lineupTag(r)}</div></div>` },
      { key: "pos", label: "Pos", cls: "hide-sm" },
      { key: "proj_toi", label: "Proj TOI", fmt: (r) => num(r.proj_toi, 1), cls: "hide-sm" },
      ctxCol,
      { key: mk, label: lgSm(mk === "p_goal" ? "Goal chance" : `${mkLabel} chance`, "Chance"), fmt: (r) => cellBar(r[mk], ["p_1pt", "p_sog2", "p_blk1"].includes(mk) ? 1 : 0.5) },
      { key: "fair_m", label: lgSm("Fair odds", "Fair"), nosort: true, fmt: (r) => fair(r[mk]) },
      { key: "odds", label: lgSm("Your odds", "Yours"), nosort: true, fmt: (r) => `<input class="odds-in" inputmode="text" data-id="${r.id}" placeholder="odds" value="${esc(store.get(oddsKey(r.id)) || "")}" aria-label="Book odds for ${esc(r.name)}, ${esc(mkLabel)}"><span class="ev ev-sm">${evCell(r)}</span>` },
      { key: "ev", label: "Return", nosort: true, fmt: evCell, cls: "ev hide-sm" },
      { key: other[0], label: other[1], fmt: (r) => cellBar(r[other[0]], 0.5), cls: "hide-sm" },
    ];
    $("#propsTable").innerHTML = (rows.length ? table(rows, cols, S.sort, "props") : `<p class="empty">${S.followOnly ? "None of the players you follow are in tonight's games." : "No skaters match. Clear the search or change the filters."}</p>`) +
      (all.length > rows.length ? `<div class="controls" style="margin-top:10px"><button type="button" class="chip" id="tMore">Show ${Math.min(40, all.length - rows.length)} more of ${all.length}</button></div>` : "");
    $("#tMore")?.addEventListener("click", () => { S.tLimit += 40; drawTable(); });
    bindSort($("#propsTable"), S.sort, drawTable);
    $$(".odds-in", view).forEach((inp) => inp.addEventListener("input", () => {
      store.set(oddsKey(inp.dataset.id), inp.value.trim());
      const r = rows.find((x) => String(x.id) === inp.dataset.id);
      inp.closest("tr").querySelectorAll(".ev").forEach((x) => (x.innerHTML = evCell(r)));
    }));
  };
  // two short rows instead of eleven buttons: what to price, then how many
  const drawPick = () => {
    const box = $("#mktPick"), cur = MARKET_GROUPS.find(([, ks]) => ks.includes(S.mkt)) || MARKET_GROUPS[0];
    const label = (k) => MARKETS.find(([m]) => m === k)[1];
    box.innerHTML = `<div class="seg" role="group" aria-label="What to price">${MARKET_GROUPS.map(([g, ks]) => `<button type="button" data-mkt="${ks[0]}" aria-pressed="${g === cur[0]}">${{ "Shots on goal": "Shots", "Blocked shots": "Blocks", Goalies: "Saves" }[g] || g}</button>`).join("")}</div>
      ${cur[1].length > 1 ? `<div class="chips" role="group" aria-label="${cur[0]}">${cur[1].map((k) => `<button type="button" class="chip" data-mkt="${k}" aria-pressed="${S.mkt === k}">${label(k)}</button>`).join("")}</div>` : ""}`;
    $$("[data-mkt]", box).forEach((b) => b.addEventListener("click", () => {
      S.mkt = b.dataset.mkt; if (S.mkt !== "saves") S.sort = { key: S.mkt, dir: -1 };
      drawPick(); drawTable();
    }));
  };
  const go = subTabs(view, "tonight", [
    ["games", "Games", (el) => {
      // once games are on, their scores lead; the featured game steps aside until nothing is live
      el.innerHTML = `${welcomeCard()}${count.in ? "" : heroGame(games, mine)}
    <section class="zone">
      ${on.length ? `<h2>${scoresHead}</h2><p class="lede">${scoresLede}</p><div class="slate slate-done">${on.map(gameCard).join("")}</div>` : ""}
      ${ahead.length ? `<h2>${on.length ? "Still to come" : `${plural(games.length)} tonight`}</h2>
      <p class="lede">Each bar is the goals we expect that team to score. Switch a goalie and every number updates.${on.length ? "" : " Scores go live at puck drop."}</p>
      <div class="slate slate-pre">${ahead.map(gameCard).join("")}</div>` : ""}
      ${recordLine()}
    </section>`;
      $$("[data-pick]", el).forEach((b) => b.addEventListener("click", () => {
        S.game = +b.dataset.pick;
        const sel = $("#gPick", view); if (sel) { sel.value = S.game; drawTable(); }
        go("odds");
      }));
      $$("select[data-game]", el).forEach((sel) => sel.addEventListener("change", () => {
        (S.goalies[sel.dataset.game] ||= {})[sel.dataset.side] = +sel.value;
        store.set("goalies:" + T.date, JSON.stringify(S.goalies));
        const y = scrollY, x = $(".slate-pre", el).scrollLeft;
        renderTonight(view);
        const sl = $(".slate-pre", view); if (sl) sl.scrollLeft = x;
        scrollTo(0, y);
      }));
      bindWelcome(el);
      fillLiveLines();
    }],
    ["odds", "Player odds", (el) => {
      el.innerHTML = `<section class="zone">
      <h2>Who scores, who stacks points</h2>
      <p class="lede">Every skater's chance to score, get points, put shots on goal or block them, and each starter's saves. Have a sportsbook price? Type it in to see the expected return.</p>
      <div class="controls">
        <select id="gPick" aria-label="Game"><option value="">All ${games.length} games</option>${games.map((g) => `<option value="${g.id}" ${S.game === g.id ? "selected" : ""}>${g.away} at ${g.home}</option>`).join("")}</select>
        <input type="search" id="q" placeholder="Find a player" value="${esc(S.q)}" aria-label="Find a player">
        <div class="chips" role="group" aria-label="Position">
          ${["all", "F", "D"].map((p) => `<button type="button" class="chip" data-pos="${p}" aria-pressed="${S.pos === p}">${p === "all" ? "All skaters" : p === "F" ? "Forwards" : "Defense"}</button>`).join("")}
        </div>
        <label class="check"><input type="checkbox" id="sleepOnly" ${S.sleepOnly ? "checked" : ""}> Sleepers only</label>
        ${followed.length ? `<label class="check"><input type="checkbox" id="followOnly" ${S.followOnly ? "checked" : ""}> Players I follow</label>` : ""}
      </div>
      <div class="mkt-pick" id="mktPick"></div>
      <p class="note" id="mktNote"></p>
      <div id="propsTable"></div>
      <p class="note">Sleepers are our own under-the-radar picks, explained on the Sleepers tab. Lineups: everyone who dressed in any of the team's last three games, minus players listed as injured, plus players returning; anyone who missed the last game is tagged, and every number assumes the player dresses. ${esc(T.goalie_note)}</p>
      <p class="note gamble-note">For information and entertainment, not betting advice. Odds you type stay in this browser. If you bet, do it only where it's legal and you're of age. Gambling problem? Call 1-800-GAMBLER.</p>
    </section>`;
      drawPick(); drawTable();
      $("#gPick").addEventListener("change", (e) => { S.game = +e.target.value || null; drawTable(); });
      $("#q").addEventListener("input", (e) => { S.q = e.target.value; drawTable(); });
      $("#sleepOnly").addEventListener("change", (e) => { S.sleepOnly = e.target.checked; drawTable(); });
      $("#followOnly")?.addEventListener("change", (e) => { S.followOnly = e.target.checked; drawTable(); });
      $$("[data-pos]", el).forEach((b) => b.addEventListener("click", () => {
        S.pos = b.dataset.pos; $$("[data-pos]", el).forEach((x) => x.setAttribute("aria-pressed", x === b)); drawTable();
      }));
    }],
    ["sleepers", "Sleepers", (el) => {
      el.innerHTML = `${sleeperSection(games)}${linkSection(games, T.props)}` || `<p class="empty">No sleepers tonight. We only pick one when there's a real reason.</p>`;
    }],
  ], location.hash.split("/")[1]);
}

// ------------------------------------------------------------------ LEAGUE
function renderLeague(view, sub) {
  const teams = D.teams, fav = myTeam();
  S.lSort ||= { key: "pts", dir: -1 };
  view.innerHTML = `<section class="zone page-head"><h1>League</h1></section>`;
  subTabs(view, "league", [
    ["standings", "Standings", (el) => {
      el.innerHTML = `
        <section class="zone">
          <h2>Who's actually good</h2>
          <p class="lede">Records can flatter a team for a while. Chances don't lie for long. Every team is placed by the quality of the chances it creates (left to right) and allows (fewer is higher), per 60 minutes. Up and to the right is where you want to be. ${fav ? `${esc(teamName(fav))}, your team, is the dark dot.` : `<button type="button" class="linkish" data-pickteam>Pick your team</button> to highlight it.`} Tap any team to open it.</p>
          <div class="figure">${scatterTeams(teams, fav)}</div>
        </section>
        <section class="zone">
          <h2>Standings, with the luck shown</h2>
          <p class="lede">The standings, plus the two things that make a record misleading. (Our goals leave out shootout winners, which the NHL counts, so ours can run a few lower than the official totals.) Finishing is goals scored minus what the team's chances usually produce. Goaltending is the chances against minus goals allowed, so positive means the goalies are stealing games. Both swing hard over a few weeks and usually drift back toward zero; a team winning on both is due for a cooler stretch.</p>
          <div id="standings"></div>
        </section>
        <section class="zone" id="lRace" hidden></section>`;
      const draw = () => {
        const rows = sortRows(teams.map((t) => ({ ...t, id: t.team, rec: `${t.w}-${t.l}-${t.otl}`, gaLuck: t.xga - t.ga })), S.lSort);
        $("#standings", el).innerHTML = table(rows, [
          { key: "team", label: "Team", fmt: (r) => `<a class="who" href="#teams/${r.team}">${r.team}</a>` },
          { key: "gp", label: "GP" }, { key: "rec", label: "Record", nosort: true }, { key: "pts", label: "Pts" },
          { key: "xg_pct", label: "xG share", fmt: (r) => pct(r.xg_pct / 100, 1) },
          { key: "gf", label: "GF" }, { key: "ga", label: "GA" },
          { key: "g_minus_xg", label: "Finishing", fmt: (r) => divCell(r.g_minus_xg, 8) },
          { key: "gaLuck", label: "Goaltending", fmt: (r) => divCell(r.gaLuck, 8) },
        ], S.lSort, "standings-t");
        if (fav) $(`#standings tr[data-id="${fav}"]`, el)?.classList.add("is-mine");
        bindSort($("#standings", el), S.lSort, draw);
      };
      draw();
      return renderRace($("#lRace", el)).catch(() => {});
    }],
    ["form", "Form", (el) => leagueForm(el)],
    ["goalies", "Goalies", async (el) => {
      const goalies = D.goalies.filter((g) => g.sa >= 60).sort((a, b) => b.gsax - a.gsax);
      el.innerHTML = `<section class="zone">
          <h2>Saves above expected</h2>
          <p class="lede">How many goals each goalie has saved compared with an average goalie facing the same shots. Goalies with at least 60 shots against (blocked shots excluded). Tap one for his full page: save rate by shot danger, rebounds and every shot he has faced.</p>
          <div class="figure" id="gBars"></div><button type="button" class="chip" id="gAll" hidden></button>
        </section>
        <section class="zone" id="gForm"><h2>Lately</h2><p class="note">Loading…</p></section>`;
      // the two ends are the story; the middle of 60-odd goalies is one tap away
      const bars = (rows) => divergingBars(rows, "gsax", (g) => `${g.name} ${g.team}`,
            (g) => `<b>${esc(g.name)}</b> ${g.team}<br>${g.gp} GP, ${pct(g.sv_pct, 1)} save rate<br>Allowed ${g.ga} on ${num(g.xga, 1)} expected${g.prev_gsax != null ? `<br>Last season ${signed(g.prev_gsax)}` : ""}<br><span class="dim">Tap for his page</span>`,
            (g) => `#goalie/${g.id}`);
      const cut = goalies.length > 26;
      $("#gBars", el).innerHTML = bars(cut ? [...goalies.slice(0, 12), ...goalies.slice(-8)] : goalies);
      const all = $("#gAll", el);
      if (cut) { all.hidden = false; all.textContent = `Top 12 and bottom 8 shown. See all ${goalies.length}`; all.addEventListener("click", () => { $("#gBars", el).innerHTML = bars(goalies); all.hidden = true; }); }
      const P = await getJSON("data/pulse.json").catch(() => null);
      const box = $("#gForm", el);
      if (box) box.innerHTML = P ? `<h2>Lately</h2>${goalieFormBlock(P)}` : "";
    }],
    ["impact", "Impact", async (el) => {
      el.innerHTML = `<section class="zone" id="lClutch" hidden></section><section class="zone" id="lThreat" hidden></section>`;
      await Promise.all([renderClutch($("#lClutch", el)).catch(() => {}), renderThreatBoard($("#lThreat", el)).catch(() => {})]);
    }],
    ["stories", "Stories", (el) => leagueStories(el)],
  ], sub);
}

// ------------------------------------------------------------------ TEAMS
function skaterCols() {
  return [
    { key: "name", label: "Player", fmt: (r) => playerLink(r.id, r.name) + formTag(r) },
    { key: "pos", label: "Pos", cls: "hide-sm" }, { key: "gp", label: "GP" },
    { key: "toi_pg", label: "TOI", fmt: (r) => num(r.toi_pg, 1) },
    { key: "g", label: "G" }, { key: "a", label: "A" }, { key: "pts", label: "P" },
    { key: "ixg", label: "xG", fmt: (r) => num(r.ixg, 1) },
    { key: "g_minus_xg", label: "G − xG", fmt: (r) => divCell(r.g_minus_xg, 4) },
    { key: "xgf5", label: "5v5 xG share", fmt: (r) => (r.xgf5 == null ? "–" : pct(r.xgf5 / 100)) },
    { key: "rel5", label: "Team better with him", fmt: (r) => divCell(r.rel5, 30) },
  ];
}
// One team's season, game by game: xG for above the axis, xG against below, result underneath.
function trendChart(team, idx) {
  const games = idx.filter((x) => x.away === team || x.home === team).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  if (!games.length) return `<p class="note">No games yet.</p>`;
  // draw at the column's real width so text stays at reading size on phones
  const full = mainW(1240), W = Math.round(innerWidth > 860 ? (full - 28) / 2 - 24 : full - 24);
  const H = 210, m = { l: 30, r: 8, t: 10, b: 26 }, mid = m.t + (H - m.t - m.b) / 2;
  const vmax = Math.max(4, ...games.map((x) => Math.max(x.xg_a, x.xg_h))) * 1.05;
  const half = (H - m.t - m.b) / 2, Y = (v) => (v / vmax) * half;
  const step = (W - m.l - m.r) / Math.max(games.length, 8), bw = Math.min(26, step * 0.62);
  const bars = games.map((x, i) => {
    const home = x.home === team, f = home ? x.xg_h : x.xg_a, a = home ? x.xg_a : x.xg_h;
    const gf = home ? x.h : x.a, ga = home ? x.a : x.h, opp = home ? x.away : x.home;
    const res = gf > ga ? "W" : x.end !== "REG" ? "OT" : "L";
    const cx = m.l + step * (i + 0.5);
    const tipTxt = `<b>${home ? "vs" : "at"} ${opp}</b>, ${shortDate(x.date)}<br>${res === "W" ? "Won" : "Lost"} ${gf}-${ga}${x.end !== "REG" ? ` (${x.end})` : ""}<br>Chances ${num(f, 2)} for, ${num(a, 2)} against`;
    return `<a href="#game/${x.id}" aria-label="${esc(`${shortDate(x.date)} ${x.home ? "vs" : "at"} ${x.opp || ""}`)}" data-tip="${esc(tipTxt)}"><rect x="${cx - step / 2}" y="${m.t}" width="${step}" height="${H - m.t - m.b + 18}" fill="transparent"/>
      <rect class="tf" x="${cx - bw / 2}" y="${mid - Y(f)}" width="${bw}" height="${Y(f)}" rx="2"/>
      <rect class="ta" x="${cx - bw / 2}" y="${mid}" width="${bw}" height="${Y(a)}" rx="2"/>
      ${step >= 15 ? `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="tres tres-${res}">${res}</text>`
        : `<rect class="tdot tdot-${res}" x="${cx - bw / 2}" y="${H - 16}" width="${bw}" height="8" rx="2"/>`}</a>`;
  });
  const ticks2 = [2, 4].filter((v) => v < vmax).map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${mid - Y(v)}" y2="${mid - Y(v)}"/><text x="${m.l - 6}" y="${mid - Y(v) + 4}" text-anchor="end">${v}</text>
    <line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${mid + Y(v)}" y2="${mid + Y(v)}"/><text x="${m.l - 6}" y="${mid + Y(v) + 4}" text-anchor="end">${v}</text>`);
  return `<svg class="chart trend" viewBox="0 0 ${W} ${H}" role="group" aria-label="${team} expected goals for and against by game">
    ${ticks2.join("")}<line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${mid}" y2="${mid}"/>${bars.join("")}</svg>
    <div class="legend"><span><i style="background:var(--blue)"></i>Chances created (xG)</span><span><i style="background:var(--axis)"></i>Chances allowed</span>${step < 15 ? `<span><i class="tkey"></i>Bottom row: a filled mark is a win</span>` : ""}</div>`;
}

// Teams landing: all 32 by division, with record and share of the chances
function renderTeamsHome(view) {
  const mine = myTeam(), by = Object.fromEntries(D.teams.map((t) => [t.team, t]));
  const card = (abbr) => {
    const t = by[abbr]; if (!t) return "";
    const share = t.xg_pct / 100;
    return `<a class="tcard ${abbr === mine ? "is-mine" : ""}" href="#teams/${abbr}">
      <span class="tc-name">${esc(teamName(abbr))}</span>
      <span class="tc-rec">${t.w}-${t.l}-${t.otl}, <b>${t.pts}</b> pts</span>
      <span class="tc-share" data-tip="${esc(`Share of expected goals: ${pct(share, 1)}<br>Above 50% means they out-chance their opponents`)}"><span class="share-bar"><span style="width:${Math.min(100, Math.max(0, (share - 0.35) / 0.3 * 100))}%"></span></span>${pct(share)}</span></a>`;
  };
  view.innerHTML = `<section class="zone">
      <h1>Teams</h1>
      <p class="lede">Every team's season: record, the chances behind it, shot maps, lines and deployment, special teams, goalies and every game. The bar is each team's share of expected goals; past the middle mark means they out-chance their opponents. ${mine ? "" : `<button type="button" class="linkish" data-pickteam>Pick your team</button> and Teams will open straight to it.`}</p>
      <div class="tgrid">${DIVISIONS.map(([d, ts]) => `<div><h3>${d}</h3>${[...ts].sort((a, b) => (by[b]?.pts ?? 0) - (by[a]?.pts ?? 0) || (by[a]?.gp ?? 0) - (by[b]?.gp ?? 0)).map(card).join("")}</div>`).join("")}</div>
    </section>`;
}
function renderTeams(view, param, sub) {
  if (!param || param === "all" || !TEAM_NAME[param.toUpperCase()]) {
    if (!param && myTeam()) { history.replaceState(null, "", "#teams/" + myTeam()); param = myTeam(); }
    else return renderTeamsHome(view);
  }
  const team = param.toUpperCase(), mine = myTeam();
  const t = D.teams.find((x) => x.team === team);
  const abbrs = D.teams.map((x) => x.team).sort();
  const sk = D.skaters.filter((s) => s.team === team);
  const gl = D.goalies.filter((g) => g.team === team);
  const rank = [...D.teams].sort((a, b) => b.pts - a.pts || a.gp - b.gp).findIndex((x) => x.team === team) + 1;
  const finishing = t ? t.g_minus_xg : 0, keeping = t ? t.xga - t.ga : 0;
  const story = !t ? "" : [
    `${team} is getting ${pct(t.xg_pct / 100)} of the expected goals in its games (50% is an even split of the chances).`,
    Math.abs(finishing) >= 3 ? `Its shooters are ${finishing > 0 ? "running hot" : "running cold"}: ${signed(finishing)} goals compared with what their chances usually produce.` : `Its shooters are scoring about what their chances usually produce.`,
    Math.abs(keeping) >= 3 ? `Its goalies are ${keeping > 0 ? "stealing goals" : "letting in extra goals"} (${signed(keeping)} against the shots they've faced).` : `Its goaltending is about average for the shots faced.`,
  ].join(" ");
  S.tSort ||= { key: "pts", dir: -1 };
  view.innerHTML = `
    <section class="zone tcol team-head page-head" style="${tc(team)}">
      <div class="controls"><a class="crumbs-a" href="#teams/all">All teams</a>
        <select id="teamPick" aria-label="Team">${abbrs.map((a) => `<option value="${a}" ${a === team ? "selected" : ""}>${esc(teamName(a))}</option>`).join("")}</select>
        ${mine === team ? `<span class="tag tag-mine">Your team</span>` : `<button type="button" class="follow" data-setteam="${team}">Make this my team</button>`}</div>
      <h1>${esc(teamName(team))}</h1>
      <p class="lede">${t ? `<b>${t.w}-${t.l}-${t.otl}, ${t.pts} points</b>, ${ordinal(rank)} in the league.` : ""}</p>
    </section>`;
  const here = location.hash.split("/").slice(0, 2).join("/");
  const still = () => location.hash.split("/").slice(0, 2).join("/") === here;
  subTabs(view, `teams/${team}`, [
    ["overview", "Overview", async (el) => {
      el.innerHTML = `<section class="zone"><p class="lede">${story}</p><div class="stat-row" id="teamTiles"></div><div id="teamTake"></div><div id="teamStory"></div></section>
        <section class="zone grid-2">
          <div class="figure"><h3>Every unblocked shot this season</h3><div id="teamShots"><p class="note">Loading shots…</p></div></div>
          <div><h3>Game by game</h3><p class="note">Chances created above the line, chances allowed below, every game in order. Hover or tap a game for the score.</p>
            <div id="teamTrend" class="figure trend-fig"></div>
            <h3 style="margin-top:20px">Goalies</h3>
            ${gl.length ? table(gl.map((g) => ({ ...g })), [
              { key: "name", label: "Goalie", nosort: true, fmt: (g) => goalieLink(g.id, g.name) },
              { key: "gp", label: "GP", nosort: true }, { key: "sv_pct", label: "Save rate", nosort: true, fmt: (g) => pct(g.sv_pct, 1) },
              { key: "gsax", label: lgSm("Saves above expected", "Above expected"), nosort: true, fmt: (g) => divCell(g.gsax, 8) },
            ], null, "tg") : `<p class="empty">No goalie data yet.</p>`}
          </div>
        </section>`;
      writerInto($("#teamTake", el), `writeups/teams/${team}.json`, { kicker: "Our take", fold: true });
      getJSON(`data/team_shots/${team}.json`).catch(() => []).then((shots) => {
        if (!still() || !$("#teamShots", el)) return;
        $("#teamShots", el).innerHTML = `<p class="note">Bigger dots were better chances. Red dots went in. Tap one for who, when and how.</p>
          ${shotMap(rinkSVG(shots, { label: `${team} shot map`, scale: 0.7 }), shots, { kind: "team", team, names: Object.fromEntries(D.skaters.map((s) => [s.id, s.name])) })}
          <div class="legend"><span><i style="background:var(--blue);opacity:.5"></i>Shot or miss</span><span><i style="background:var(--red)"></i>Goal</span></div>`;
      });
      const [prof, idx] = await Promise.all([getJSON("data/team_profiles.json").catch(() => ({})), getJSON("data/games/index.json")]);
      if (!still()) return;
      const P = prof[team] || {};
      const lg = (k) => { const v = Object.values(prof).map((x) => x[k]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
      const vsLg = (k, hib) => { const a = lg(k); if (a == null || P[k] == null) return ""; const d = P[k] - a; return `${hib ? (d >= 0 ? "better" : "worse") : (d <= 0 ? "better" : "worse")} than average (${num(a, 2)})`; };
      const tile = (v, label, s_) => `<div class="stat"><b>${v}</b><span>${label}</span>${s_ ? `<small>${s_}</small>` : ""}</div>`;
      $("#teamTiles", el).innerHTML = t ? [
        tile(pct(t.xg_pct / 100), "Share of expected goals", "all situations"),
        tile(P.xg5_share == null ? "–" : pct(P.xg5_share), "At five on five"),
        tile(num(P.pp_xg_pg, 2), "Power play xG a game", vsLg("pp_xg_pg", true)),
        tile(num(P.pk_xga_pg, 2), "Penalty kill xG allowed", vsLg("pk_xga_pg", false)),
        tile(`${num(P.pen_taken_pg, 1)} / ${num(P.pen_drawn_pg, 1)}`, "Penalties taken / drawn", "per game"),
        tile(signed(t.g_minus_xg), "Finishing", "goals minus expected"),
        tile(signed(t.xga - t.ga), "Goaltending", "goals saved above expected"),
      ].join("") : "";
      $("#teamTrend", el).innerHTML = trendChart(team, idx);
      if ((P.story || []).length) $("#teamStory", el).innerHTML = `<h3 class="kicker">Storylines</h3><ul class="notes team-notes">${P.story.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
      getJSON("data/features.json").then((fs) => {   // the latest deep dive on this team
        const f = (fs || []).find((x) => x.kind === "team" && x.subject && x.subject.team === team);
        if (f && still() && $("#teamStory", el)) $("#teamStory", el).insertAdjacentHTML("beforeend", featureLink(f));
      }).catch(() => {});
      getJSON("data/depth.json").then((dj) => {   // injured regulars and who's getting their minutes (site/depthchart.py)
        const outs = Object.values(dj.players || {}).filter((x) => x.team === team && x.status && x.text);
        if (!outs.length || !still() || !$("#teamStory", el)) return;
        $("#teamStory", el).insertAdjacentHTML("afterend", `<div class="ripples"><h3 class="kicker">Who's out, and who's filling in</h3>
          <ul class="notes">${outs.map((x) => `<li><b>${playerLink(x.id, x.name)}</b> <span class="dim">(${esc(x.status)}; ${esc(x.role)})</span>. ${esc(x.text)}</li>`).join("")}</ul></div>`);
      }).catch(() => {});
    }],
    ["lines", "Lines", async (el) => {
      el.innerHTML = `<section class="zone" id="teamTactics"><p class="note">Loading lines and deployment…</p></section>`;
      await renderTactics($("#teamTactics", el), team);
      if (/Loading lines/.test($("#teamTactics", el).textContent)) $("#teamTactics", el).innerHTML = `<p class="empty">No line data for ${team} yet.</p>`;
      $("#teamTactics", el).hidden = false;
    }],
    ["players", "Players", (el) => {
      el.innerHTML = `<section class="zone"><h2>Skaters</h2><p class="lede">Tap a column to sort. xG is the expected goals from a player's own shots. "Team better with him" compares the team's share of five-on-five chances with him on the ice to its share without him: +5 means five points better.</p><div id="teamSk"></div></section>`;
      const draw = () => { $("#teamSk", el).innerHTML = table(sortRows(sk, S.tSort), skaterCols(), S.tSort, "tsk"); bindSort($("#teamSk", el), S.tSort, draw); };
      draw();
    }],
    ["games", "Games", async (el) => {
      el.innerHTML = `<p class="note">Loading the season…</p>`;
      const html = await teamLog(team);
      if (still()) el.innerHTML = html;
    }],
    ["news", "News", async (el) => {
      el.innerHTML = `<section class="zone buzz" id="teamRoom" hidden></section><div id="teamNews"></div><p class="empty" id="tNoNews" hidden>Nothing new on ${team} in the last few days.</p>`;
      const [, r] = await Promise.all([renderRoom($("#teamRoom", el), team).catch(() => {}), teamNews(team).catch(() => null)]);
      if (!still()) return;
      const n = $("#teamNews", el);
      if (n) { n.outerHTML = r ? r.html : ""; const blk = el.querySelector(".media-block"); if (r && blk) bindMedia(blk, r.listen); }
      if ($("#teamRoom", el).hidden && !r) $("#tNoNews", el).hidden = false;
    }],
  ], sub);
  $("#teamPick").addEventListener("change", (e) => (location.hash = "#teams/" + e.target.value));
  $("[data-setteam]", view)?.addEventListener("click", (e) => { setMyTeam(e.target.dataset.setteam); route(); });
}

// ------------------------------------------------------------------ PLAYERS
function verdictFor(p) {
  const bits = [];
  if (p.own && p.g_minus_xg >= 2) bits.push(`He has scored ${num(p.g_minus_xg, 1)} more goals than an average shooter would on his chances, at about the rate he finished last season. That's his level, not a hot streak.`);
  else if (p.g_minus_xg >= 2) bits.push(`He has scored ${num(p.g_minus_xg, 1)} more goals than his chances usually produce, so expect fewer to go in from here.`);
  else if (p.g_minus_xg <= -1.5) bits.push(`He has ${num(-p.g_minus_xg, 1)} fewer goals than his chances usually produce, so goals should come if the chances keep coming.`);
  if (p.oi_luck >= 4) bits.push(`His team has scored ${num(p.oi_luck, 1)} more goals than expected while he's on the ice, which tends not to last.`);
  if (p.oi_luck <= -4) bits.push(`His team has been unlucky with him on the ice, ${num(-p.oi_luck, 1)} goals worse than the chances say.`);
  if (p.rel5 != null && Math.abs(p.rel5) >= 10) bits.push(`At five on five his team's share of the chances is ${Math.round(Math.abs(p.rel5))} points ${p.rel5 > 0 ? "higher" : "lower"} with him on the ice than without him.`);
  return bits.length ? bits.join(" ") : "Nothing unusual yet: his results line up with how he's playing.";
}
// NHL EDGE extras for one skater: where his shots come from (the NHL's 17 tracked areas) and his hardest shots
function edgeBlock(ed, log) {
  const areas = (ed.areas || []).filter((a) => a.sog > 0);
  const total = areas.reduce((t, a) => t + a.sog, 0);
  const vsOf = Object.fromEntries((log || []).map((x) => [x.id, `${x.home ? "vs" : "@"} ${x.opp}`]));
  const areaRows = areas.slice(0, 6).map((a) => `<tr><td>${esc(a.area)}</td><td>${a.sog} <span class="dim">(${pct(a.sog / total)})</span></td><td>${a.g}</td>
    <td>${a.sh == null ? "–" : pct(a.sh, 0)}</td></tr>`).join("");
  const hard = (ed.hard || []).map((h) => `<li><b>${num(h.mph, 1)} mph</b> <a href="#game/${h.game}">${shortDate(h.date)} ${esc(vsOf[h.game] || "")}</a>, ${["1st", "2nd", "3rd"][h.period - 1] || "OT"} ${esc(h.t)}</li>`).join("");
  return `${areas.length ? `<h3 style="margin-top:22px">Where his shots on goal come from</h3>
      <div class="table-wrap"><table class="mini"><thead><tr><th>Area</th><th>Shots</th><th>Goals</th><th>Sh%</th></tr></thead><tbody>${areaRows}</tbody></table></div>
      <p class="note">The NHL's own tracked shot locations (EDGE), his six busiest areas this season. A handful of shots per area is noise; it settles over a few months.</p>` : ""}
    ${hard ? `<h3 style="margin-top:18px">Hardest shots</h3><ul class="plist">${hard}</ul>` : ""}`;
}
// search over skaters and goalies; used on the Players landing and on every player page
function bindPlayerSearch(view) {
  const q = $("#pq", view), sugg = $("#sugg", view);
  if (!q) return;
  q.addEventListener("input", () => {
    const t = q.value.trim().toLowerCase();
    if (t.length < 2) { sugg.hidden = true; return; }
    const t2 = plainText(t);
    const hits = D.skaters.filter((s) => plainText(s.name).includes(t2)).map((s) => ({ ...s, kind: "players" }))
      .concat((D.goalies || []).filter((g) => plainText(g.name).includes(t2)).map((g) => ({ ...g, kind: "goalie" }))).slice(0, 8);
    sugg.innerHTML = hits.map((s) => `<li><button type="button" data-go="${s.kind}/${s.id}">${esc(s.name)} <span class="dim">${s.team}${s.kind === "goalie" ? ", G" : ""}</span></button></li>`).join("") || `<li><button type="button" disabled>No player by that name has played this season</button></li>`;
    sugg.hidden = false;
    $$("[data-go]", sugg).forEach((b) => b.addEventListener("click", () => (location.hash = "#" + b.dataset.go)));
  });
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") $("[data-go]", sugg)?.click(); });
}
const searchBox = (ph = "Search any skater or goalie") => `<div class="controls"><input type="search" id="pq" placeholder="${ph}" aria-label="${ph}" autocomplete="off"></div>
      <ul class="suggest" id="sugg" hidden></ul>`;

// Players landing: search, the players you follow, league leaders, and the full skater table
function renderPlayersHome(view) {
  const fl = follows.list(), props = Object.fromEntries((D.tonight.props || []).map((x) => [x.id, x]));
  const gl = Object.fromEntries((D.goalies || []).map((g) => [g.id, g]));
  const sk = Object.fromEntries(D.skaters.map((x) => [x.id, x]));
  const followCard = (f) => {
    const x = f.kind === "goalie" ? gl[f.id] : sk[f.id], tn = props[f.id];
    const href = f.kind === "goalie" ? `#goalie/${f.id}` : `#players/${f.id}`;
    const line = !x ? "No games this season" : f.kind === "goalie" ? `${x.gp} GP, ${pct(x.sv_pct, 1)}, ${signed(x.gsax)} saved above expected` : `${x.g} G, ${x.a} A in ${x.gp} GP`;
    return `<a class="fcard" href="${href}"><b>${esc(f.name)}</b> <span class="dim">${esc(x?.team || f.team || "")}</span><span>${line}</span>
      ${tn ? `<span class="fc-tonight">Tonight vs ${tn.opp}: ${pct(tn.p_goal)} to score</span>` : ""}</a>`;
  };
  const min = Math.max(1, Math.round((D.meta.games_played || 0) / 32 * 0.4));   // about 40% of team games
  const qual = D.skaters.filter((x) => x.gp >= min);
  const board = (title, rows, val, note) => `<div class="board"><h3>${title}</h3><ol>${rows.map((r) => `<li>${playerLink(r.id, r.name)} <span class="dim">${r.team}</span><b>${val(r)}</b></li>`).join("")}</ol>${note ? `<p class="note">${note}</p>` : ""}</div>`;
  const top = (arr, k, n = 5, dir = -1) => [...arr].filter((x) => x[k] != null).sort((a, b) => (a[k] - b[k]) * dir).slice(0, n);
  const goalies = (D.goalies || []).filter((g) => g.sa >= 60).sort((a, b) => b.gsax - a.gsax).slice(0, 5);
  view.innerHTML = `<section class="zone">
      <h1>Players</h1>
      <p class="lede">Search for any skater or goalie. Tap <b>Follow</b> on a player's page to keep him here, with his numbers on game nights.</p>
      ${searchBox()}
    </section>
    ${fl.length ? `<section class="zone"><h2>Players you follow</h2><div class="fgrid">${fl.map(followCard).join("")}</div></section>` : ""}
    <section class="zone"><h2>Leaders</h2>
      <div class="boards">
        ${board("Points", top(D.skaters, "pts"), (r) => r.pts)}
        ${board("Goals", top(D.skaters, "g"), (r) => r.g)}
        ${board("Most dangerous shooters", top(D.skaters, "ixg"), (r) => num(r.ixg, 1), "Expected goals from their own shots: the quality and number of their chances.")}
        ${board("Due for more goals", top(qual, "g_minus_xg", 5, 1), (r) => signed(r.g_minus_xg), "Goals minus expected goals. The chances are there; the goals usually follow.")}
        ${board("Goalies", goalies, (r) => signed(r.gsax), "Goals saved above what an average goalie would allow on the same shots.")}
      </div>
    </section>
    <section class="zone"><h2>Every skater</h2>
      <div class="controls">
        <div class="chips" role="group" aria-label="Position">${["all", "F", "D"].map((x) => `<button type="button" class="chip" data-ppos="${x}" aria-pressed="${S.pPos === x}">${x === "all" ? "All" : x === "F" ? "Forwards" : "Defense"}</button>`).join("")}</div>
        <select id="pTeam" aria-label="Team"><option value="all">All teams</option>${D.teams.map((t) => t.team).sort().map((a) => `<option value="${a}" ${S.pTeam === a ? "selected" : ""}>${esc(teamName(a))}</option>`).join("")}</select>
        <label class="check">Min games <input type="text" id="pMin" value="${S.pMin}" style="width:48px" inputmode="numeric"></label>
      </div>
      <div id="allSk"></div><div class="controls" style="margin-top:10px"><button type="button" class="chip" id="more">Show more</button></div>
    </section>`;
  const draw = () => {
    let rows = D.skaters.filter((x) => x.gp >= S.pMin && (S.pPos === "all" || x.pos === S.pPos) && (S.pTeam === "all" || x.team === S.pTeam));
    rows = sortRows(rows, S.pSort).slice(0, S.pLimit);
    const cols = skaterCols(); cols.splice(1, 0, { key: "team", label: "Team" });
    $("#allSk").innerHTML = table(rows, cols, S.pSort, "allsk");
    bindSort($("#allSk"), S.pSort, draw);
  };
  draw();
  $("#more").addEventListener("click", () => { S.pLimit += 60; draw(); });
  $$("[data-ppos]", view).forEach((b) => b.addEventListener("click", () => { S.pPos = b.dataset.ppos; $$("[data-ppos]", view).forEach((x) => x.setAttribute("aria-pressed", x === b)); draw(); }));
  $("#pTeam").addEventListener("change", (e) => { S.pTeam = e.target.value; draw(); });
  $("#pMin").addEventListener("input", (e) => { S.pMin = +e.target.value || 0; draw(); });
  bindPlayerSearch(view);
}
function renderPlayers(view, param, sub) {
  if (!param) return renderPlayersHome(view);
  const p = D.skaters.find((s) => s.id === +param);
  if (!p) {
    if ((D.goalies || []).some((g) => g.id === +param)) { location.replace("#goalie/" + param); return; }
    view.innerHTML = `<section class="zone"><p class="crumbs"><a href="#players">Players</a></p><h1>Player not found</h1><p class="lede">He hasn't played an NHL game this season. Try the search on the <a href="#players">Players</a> page.</p></section>`;
    return;
  }
  const tile = (v, label, sub_) => `<div class="stat"><b>${v}</b><span>${label}</span>${sub_ ? `<small>${sub_}</small>` : ""}</div>`;
  const meter = (label, pctl, val) => pctl == null ? "" : `<div class="meter"><span>${label}</span><span class="bar-track" data-tip="${esc(`${Math.round(100 * pctl)}th percentile in the league`)}"><span class="bar-fill" style="width:${100 * pctl}%"></span></span><span class="val">${val}</span></div>`;
  const last = p.p_gp ? `Last season${p.p_team && p.p_team !== p.team ? ` with ${p.p_team}` : ""}: ${p.p_g} G, ${p.p_pts} P in ${p.p_gp} GP` : "No NHL games last season";
  view.innerHTML = `
    <section class="zone page-head">
      <p class="crumbs"><a href="#players">Players</a></p>
      <div class="phead tcol" style="${tc(p.team)}">
        <div class="ph-photo"><img src="${mugUrl(p.team, p.id)}" alt="" width="128" height="128" decoding="async"
          onerror="this.parentNode.classList.add('ph-none'); this.remove()">${p.num != null ? `<span class="ph-num">${p.num}</span>` : ""}</div>
        <div class="ph-text"><h1>${esc(p.name)}</h1>
          <div class="meta"><a href="#teams/${p.team}">${esc(teamName(p.team))}</a>, ${p.pos === "D" ? "defense" : "forward"}, ${p.gp} games, ${num(p.toi_pg, 1)} minutes a night</div>
          ${followBtn({ id: p.id, kind: "skater", name: p.name, team: p.team })}</div>
        <div class="meta ph-bio" id="pBio"></div></div>
      <div class="inj-bar" id="injBar" hidden></div>
    </section>`;
  injuryBar(p.name);
  const here = location.hash.split("/").slice(0, 2).join("/");
  const still = () => location.hash.split("/").slice(0, 2).join("/") === here;
  const fileP = getJSON(`data/players/${p.id}.json`).then((f) => (Array.isArray(f) ? { log: f } : f));
  fileP.then((f) => { if (still() && f.story && $("#pBio")) $("#pBio").innerHTML = playerBio(f.story); }).catch(() => {});
  subTabs(view, `players/${p.id}`, [
    ["overview", "Overview", async (el) => {
      el.innerHTML = `<section class="zone">
      <div class="stat-row">
        ${tile(p.g, "Goals", `${num(p.ixg, 1)} expected`)}${tile(p.a, "Assists")}${tile(p.pts, "Points", `${p.ppp} on the power play`)}
        ${tile(signed(p.g_minus_xg), "Goals vs chances", p.g_minus_xg >= 0 ? "scoring above" : "scoring below")}
        ${tile(p.xgf5 == null ? "–" : pct(p.xgf5 / 100), "5v5 xG share", p.rel5 == null ? "" : `${signed(p.rel5, 0)} vs without him`)}
        ${tile(p.sog, "Shots", `${p.hits} hits, ${p.blk} blocks`)}
      </div>
      <p class="verdict">${esc(verdictFor(p))}</p>
      <div id="pTake"></div><div id="pStory"></div></section>
        <section class="zone grid-2 grid-top">
          <div class="figure"><h3>Shot map</h3><div id="pShots"><p class="note">Loading his shots…</p></div></div>
          <div>
            <h3>What we expect from him</h3>
            <p class="note">${esc(last)}.</p>
            ${meter("Our estimate", Math.min(1, (p.m_ixg60 || 0) / 1.6), `${num(p.m_ixg60, 2)} xG/60`)}
            ${meter("This season", Math.min(1, (p.ixg60 || 0) / 1.6), `${num(p.ixg60, 2)} xG/60`)}
            ${meter("Last season", p.p_ixg60 == null ? null : Math.min(1, p.p_ixg60 / 1.6), `${num(p.p_ixg60, 2)} xG/60`)}
            <p class="note">Expected goals from his own shots per 60 minutes. Our estimate is what tonight's odds use: this season's rate, pulled toward last season and his role, because a few weeks of games is too few to trust on their own.</p>
          </div>
        </section>
        <section class="zone plays" id="pRange" hidden></section>`;
      writerInto($("#pTake", el), `writeups/players/${p.id}.json`, { kicker: "Our take", fold: true, check: async (d) => writeupCheck((await fileP).log, p)(d) });
      const f = await fileP;
      if (!still()) return;
      const shots = f.shots || [];
      $("#pShots", el).innerHTML = `<p class="note">${shots.length} unblocked shots this season. Bigger dots were better chances; red went in. Tap one for the details.</p>
        ${shotMap(rinkSVG(shots, { label: `${p.name} shot map` }), shots, { kind: "player", id: p.id, name: p.name })}
        <div class="legend"><span><i style="background:var(--blue);opacity:.5"></i>Shot or miss</span><span><i style="background:var(--red)"></i>Goal</span></div>`;
      if (f.story) $("#pStory", el).innerHTML = playerStory(f.story);
      renderRange($("#pRange", el), f, p);
      getJSON("data/features.json").then((fs) => {   // a deep dive on him, if there is one
        const ft = (fs || []).find((x) => x.kind === "player" && x.subject && x.subject.id === p.id);
        if (ft && still() && $("#pStory", el)) $("#pStory", el).insertAdjacentHTML("beforeend", featureLink(ft));
      }).catch(() => {});
    }],
    ["plays", "How he plays", async (el) => {
      el.innerHTML = `<p class="note">Loading…</p>`;
      const f = await fileP;
      if (still()) renderHowHePlays(el, f, p, `<div class="grid-2 grid-top"><div>            <h3>Skating and shooting, tracked</h3>
            ${p.max_speed_pctile == null ? `<p class="note">No NHL Edge tracking for him yet.</p>` : `
              ${meter("Top speed", p.max_speed_pctile, `${num(p.max_speed_mph, 1)} mph`)}
              ${meter("20+ mph bursts", p.bursts_pctile, `${p.bursts_20mph}`)}
              ${meter("Hardest shot", p.top_shot_pctile, `${num(p.top_shot_mph, 1)} mph`)}
              ${meter("Distance skated", p.distance_pctile, `${Math.round(100 * p.distance_pctile)}th pct`)}
              <p class="note">From the NHL's player tracking (EDGE). Bars show his percentile among all NHL skaters this season.</p>`}</div><div>${f.edge ? edgeBlock(f.edge, f.log || []) : ""}</div></div>`);
    }],
    ["career", "Career", async (el) => {
      el.innerHTML = `<section class="zone path" id="pPath"><p class="note">Loading his path to the NHL…</p></section>`;
      const f = await fileP;
      if (!still()) return;
      if (f.dossier) renderPath($("#pPath", el), f.dossier, p.name);
      else $("#pPath", el).innerHTML = `<p class="empty">No career record for him yet.</p>`;
    }],
    ["games", "Games", async (el) => {
      el.innerHTML = `<section class="zone"><h2>Game by game</h2><p class="lede">Every game this season, newest first. xG is the expected goals from his own shots; on-ice xG ± is chances for minus chances against while he was on the ice. Tap a game to open it.</p>
        <div id="pLog"><p class="note">Loading his games…</p></div></section><section class="zone" id="pReel" hidden></section>`;
      const f = await fileP;
      if (!still()) return;
      $("#pLog", el).innerHTML = playerLogTable(f.log || []);
      renderReel($("#pReel", el), f.reel, f.log || [], p.name).catch(() => {});
    }],
    ["news", "News", (el) => playerNews(el, p, still)],
  ], sub);
  bindPlayerSearch(view);
}
// his game log as a table (the Games sub-tab)
function playerLogTable(rows) {
  if (!rows.length) return `<p class="note">No games yet this season.</p>`;
  const anyMiles = rows.some((x) => x.miles != null), anyMph = rows.some((x) => x.mph);
  const res = (x) => `<b class="res res-${x.res}">${x.res}</b>`;
  return table([...rows].reverse().map((x) => ({ ...x, pm: (x.xgf ?? 0) - (x.xga ?? 0), pts: x.g + x.a })), [
    { key: "date", label: "Game", nosort: true, fmt: (x) => `<a href="#game/${x.id}">${shortDate(x.date)} ${x.home ? "vs" : "@"} ${x.opp}</a>` },
    { key: "res", label: "Result", nosort: true, fmt: (x) => `${res(x)} <span class="sub">${x.gf}-${x.ga}</span>` },
    { key: "toi", label: "TOI", nosort: true, fmt: (x) => num(x.toi, 1) },
    { key: "g", label: "G", nosort: true }, { key: "a", label: "A", nosort: true },
    { key: "sog", label: "Shots", nosort: true },
    { key: "ixg", label: "xG", nosort: true, fmt: (x) => num(x.ixg, 2) },
    { key: "pm", label: "On-ice xG ±", nosort: true, fmt: (x) => divCell(x.pm, 1.5, 2), cls: "hide-sm" },
    ...(anyMiles ? [{ key: "miles", label: "Miles", nosort: true, fmt: (x) => (x.miles == null ? `<span class="dim">–</span>` : num(x.miles, 2)), cls: "hide-sm" }] : []),
    ...(anyMph ? [{ key: "mph", label: "Top shot", nosort: true, fmt: (x) => (x.mph ? `${num(x.mph, 1)}` : `<span class="dim">–</span>`), cls: "hide-sm" }] : []),
  ], null, "plog") + (anyMiles || anyMph ? `<p class="note hide-sm">Miles skated and shot speeds are NHL EDGE tracking. The public feed only covers each player's last ten games and his ten hardest shots, so earlier games and slower shots show a dash.</p>` : "");
}
// one News tab: what reporters and outlets are saying (the buzz) and the stories and media that mention him
async function playerNews(el, p, still) {
  el.innerHTML = `<section class="zone buzz" id="pBuzz" hidden></section><div id="pMedia"></div><p class="empty" id="pNoNews" hidden>Nothing about him in the last few days.</p>`;
  const [, r] = await Promise.all([
    renderBuzz($("#pBuzz", el), p.id, p.name).catch(() => {}),
    relatedMedia(null, p.id, `${p.name} in the news`).catch(() => null),
  ]);
  if (!still()) return;
  const m = $("#pMedia", el);
  if (m) { m.outerHTML = r ? r.html : ""; const blk = el.querySelector(".media-block"); if (r && blk) bindMedia(blk, r.listen); }
  if ($("#pBuzz", el).hidden && !r) $("#pNoNews", el).hidden = false;
}

// ------------------------------------------------------------------ FANTASY
// My team is published encrypted (see write_fantasy in build.py). The password never leaves the browser:
// it derives the AES key with PBKDF2, and only that key is remembered on this device after a successful unlock.
const FKEY = "ice-fantasy-key";
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64e = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
async function fantasyKeyFromPassword(pw, L) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64d(L.salt), iterations: L.iter, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
}
async function fantasyOpen(key, L) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(L.iv) }, key, b64d(L.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
function showFantasyTab(on) {
  const a = $('.tabs a[data-tab="fantasy"]');
  if (a) a.hidden = !on;
}
async function renderFantasy(view) {
  view.innerHTML = `<p class="empty">Opening…</p>`;
  let L;
  try { L = await getJSON("data/fantasy.lock.json"); } catch (e) {
    view.innerHTML = `<section class="zone"><h1>Nothing here</h1><p class="lede">This page isn't published. <a href="#tonight">Back to tonight</a>.</p></section>`;
    return;
  }
  if (!(window.crypto && crypto.subtle)) { view.innerHTML = `<p class="empty">This browser can't unlock the page.</p>`; return; }
  const saved = store.get(FKEY);
  if (saved) {
    try {
      const key = await crypto.subtle.importKey("raw", b64d(saved), "AES-GCM", false, ["decrypt"]);
      drawFantasy(view, await fantasyOpen(key, L));
      showFantasyTab(true);
      return;
    } catch (e) { store.set(FKEY, ""); }   // password changed since this device unlocked
  }
  showFantasyTab(false);
  view.innerHTML = `<section class="zone lock">
      <h1>Private</h1>
      <p class="lede">This page is locked. Enter the password to open it on this device.</p>
      <form class="controls" id="unlock" autocomplete="off">
        <input type="password" id="fpw" aria-label="Password" placeholder="Password" autocomplete="current-password" required>
        <button type="submit" class="chip chip-solid">Unlock</button>
      </form>
      <p class="note" id="fmsg" role="status"></p>
    </section>`;
  $("#unlock").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const msg = $("#fmsg");
    msg.textContent = "Checking…";
    try {
      const key = await fantasyKeyFromPassword($("#fpw").value, L);
      const F = await fantasyOpen(key, L);
      store.set(FKEY, b64e(await crypto.subtle.exportKey("raw", key)));
      showFantasyTab(true);
      drawFantasy(view, F);
    } catch (e) {
      msg.textContent = "That password didn't work.";
      $("#fpw").select();
    }
  });
  $("#fpw").focus();
}

function drawFantasy(view, F) {
  const today = D.tonight.date;
  const props = Object.fromEntries((D.tonight.props || []).map((p) => [p.id, p]));
  const sk = Object.fromEntries(D.skaters.map((s) => [s.id, s]));
  const days = F.days, wk = days.slice(0, 7);
  const rows = F.roster.map((r) => {
    const s = sk[r.id] || {};
    return { ...r, gp: s.gp, pts: s.pts, g: s.g, ixg: s.ixg, gmx: s.g_minus_xg, luck: s.oi_luck, rel5: s.rel5,
             games7: wk.filter((d) => r.sched[d]).length, tonight: props[r.id]?.p_goal };
  });
  const perDay = days.map((d) => rows.filter((r) => r.slot !== "G" && r.sched[d]).length);
  const head = `<tr><th class="nosort">Player</th>${days.map((d) => `<th class="nosort ${d === today ? "today" : ""}">${dateLabel(d)}</th>`).join("")}<th class="nosort">Next 7</th></tr>`;
  const body = rows.map((r) => `<tr><td><span class="slot">${r.slot}</span>${playerLink(r.id, r.name || "")}<span class="sub">${r.team || ""}</span>${injuryTag(r.name)}</td>
     ${days.map((d) => `<td class="${r.sched[d] ? "game-day" : "off"} ${d === today ? "today" : ""}">${r.sched[d] ? esc(r.sched[d]) : "·"}</td>`).join("")}<td>${r.games7}</td></tr>`).join("");
  const foot = `<tr><td><b>Skaters playing</b></td>${perDay.map((n, i) => `<td class="${days[i] === today ? "today" : ""}"><b>${n}</b></td>`).join("")}<td></td></tr>`;
  const sells = rows.filter((r) => r.slot !== "G" && ((r.gmx ?? 0) >= 2 || (r.luck ?? 0) >= 4));
  const buys = rows.filter((r) => r.slot !== "G" && (r.gmx ?? 0) <= -1.2);
  const flag = (r, why) => `<li>${playerLink(r.id, r.name)}: ${why}</li>`;
  view.innerHTML = `
    <section class="zone">
      <h1>${esc(F.team_name)}</h1>
      <p class="lede">${esc(F.league)} roster, the next ten days of games, and who's running lucky. The bottom row counts how many of your skaters play each day, so days with more games than lineup spots are where bench players need to slide in.</p>
      <div class="table-wrap"><table class="sched"><thead>${head}</thead><tbody>${body}${foot}</tbody></table></div>
    </section>
    <section class="zone grid-2">
      <div><h3>Running hot, sell before it cools</h3>
        ${sells.length ? `<ul>${sells.map((r) => flag(r, `${signed(r.gmx)} goals vs chances, on-ice luck ${signed(r.luck)}`)).join("")}</ul>` : `<p class="note">Nobody on your roster is far above their underlying numbers.</p>`}</div>
      <div><h3>Due for goals, hold or buy</h3>
        ${buys.length ? `<ul>${buys.map((r) => flag(r, `${r.g} goals on ${num(r.ixg, 1)} expected`)).join("")}</ul>` : `<p class="note">Nobody is far below their chances yet.</p>`}</div>
    </section>
    <section class="zone"><h2>Tonight's odds for your guys</h2>
      ${(() => { const t = rows.filter((r) => r.tonight != null).sort((a, b) => b.tonight - a.tonight);
        return t.length ? table(t, [
          { key: "name", label: "Player", nosort: true, fmt: (r) => playerLink(r.id, r.name) },
          { key: "slot", label: "Slot", nosort: true },
          { key: "tonight", label: "Goal chance", nosort: true, fmt: (r) => cellBar(r.tonight, 0.5) },
          { key: "p2", label: "2+ points", nosort: true, fmt: (r) => cellBar(props[r.id].p_2pts, 0.5) },
        ], null, "ft") : `<p class="note">None of your players are in tonight's games.</p>`; })()}
      <p class="note">Unlocked on this device. <button type="button" class="linkish" id="relock">Lock it again</button></p>
    </section>`;
  $("#relock").addEventListener("click", () => { store.set(FKEY, ""); showFantasyTab(false); location.hash = "#tonight"; });
}

// ------------------------------------------------------------------ MODEL
// The prices this site actually showed, frozen at puck drop and graded the next morning (analysis/track.py).
// Unlike the backtest, these had to guess lineups and goalies.
function recordTable(L) {
  const n0 = (x) => Math.round(x).toLocaleString();
  const rows = [["Goal scorers", L.goal.pred, L.goal.act], L.pts1 && ["Players with a point", L.pts1.pred, L.pts1.act], ["Players with 2+ points", L.pts.pred, L.pts.act], L.pts3 && ["Players with 3+ points", L.pts3.pred, L.pts3.act],
    L.sog && ["Shots on goal", L.sog.exp, L.sog.act], L.sog && ["Players with 3+ shots", L.sog.p3, L.sog.act3], L.blk && ["Blocked shots", L.blk.exp, L.blk.act], L.blk && ["Players with 2+ blocks", L.blk.p2, L.blk.act2],
    L.saves && ["Goalie saves", L.saves.exp, L.saves.act], L.saves && ["Goalies with 25+ saves", L.saves.p25, L.saves.act25]].filter(Boolean);
  return `<div class="table-wrap"><table class="mini rec-table"><thead><tr><th></th><th class="tnum">Predicted</th><th class="tnum">Happened</th><th class="tnum">We were</th></tr></thead><tbody>${rows.map(([k, p, a]) => {
    const d = 100 * (p / a - 1);
    return `<tr><td>${k}</td><td class="tnum">${n0(p)}</td><td class="tnum">${n0(a)}</td><td class="tnum ${Math.abs(d) >= 5 ? "neg" : ""}">${Math.abs(d) < 0.5 ? "even" : `${Math.abs(d).toFixed(0)}% ${d > 0 ? "high" : "low"}`}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}
function liveRecord(L) {
  const head = `<h2>Live record</h2>`;
  if (!L || !L.nights) return `<section class="zone">${head}<p class="lede">Since October 16, every number on the Tonight page is saved at puck drop, along with the lineups and goalies we expected, and graded here the next morning. The season replay above knew the real lineups and starting goalies; this record doesn't, so it's the tougher test.</p></section>`;
  const pc = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "–");
  const lu = L.lineup, small = L.nights < 14;
  return `<section class="zone">${head}
    <p class="lede">Every number on the Tonight page is saved at puck drop, with the lineups and goalies we expected, and graded the next morning. So far: ${L.nights} night${L.nights === 1 ? "" : "s"} (${shortDate(L.first)} to ${shortDate(L.last)}), ${L.games} games, ${L.player_games.toLocaleString()} player-games.${small ? " That's a small sample: one hot night swings these numbers." : ""}</p>
    ${recordTable(L)}
    <p class="note">Predicted is how many we expected, adding up every player's chance; an honest model lands close. Game totals miss by ${L.totals.mae.toFixed(1)} goals on average, about what a league-average guess does, so read those as context.${L.first < "2026-12-22" ? " Our 2+ and 3+ point chances ran high until December 22, when we found the cause and fixed it." : ""}</p>
    <ul class="facts">
      <li><b>Against a simple guess.</b> Our scoring chances beat a baseline (league scoring rates times ice time) on ${L.goal.nights_beat} of ${L.nights} nights. Error score, lower is better: ${L.goal.ll.toFixed(4)} for us, ${L.goal.ll_base.toFixed(4)} for the baseline.</li>
      <li><b>Lineups.</b> ${pc(lu.last.dressed, lu.last.priced)} of players from each team's last lineup dressed. Of the ones we tag as having missed the last game, ${pc(lu.recent.dressed, lu.recent.priced)} played${lu.returning.priced ? `; of those we tag as coming back, ${pc(lu.returning.dressed, lu.returning.priced)}` : ""}.</li>
      <li><b>Starting goalies.</b> We named the right one ${pc(L.goalies.hits, L.goalies.n)} of the time.</li>
      ${L.sleepers ? `<li><b>Sleepers.</b> ${[L.sleepers.depth && `Depth scorers: ${L.sleepers.depth.act} of ${L.sleepers.depth.n} scored, ${Math.round(L.sleepers.depth.pred)} expected`, L.sleepers.point && `underrated point picks: ${L.sleepers.point.act} of ${L.sleepers.point.n} got a point, ${Math.round(L.sleepers.point.pred)} expected`].filter(Boolean).join("; ")}. Long shots by design.</li>` : ""}
      ${L.market && L.market.games ? `<li><b>Against the sportsbook</b> (${L.market.games} games, lines published by the NHL). On totals we miss by ${L.market.total_mae_model} goals and the book by ${L.market.total_mae_market}. On picking winners the book is better: Brier score ${L.market.win_brier_market.toFixed(3)} to our ${L.market.win_brier_model.toFixed(3)}, lower is better.</li>` : ""}
    </ul>
  </section>`;
}
// How much of each stat is skill and how much is luck (analysis/stability.py, fitted on last season's totals).
function signalNoise(S) {
  if (!S || !S.rows) return "";
  const pos = { F: "Forwards", D: "Defensemen", G: "Goalies" };
  const order = ["onice_xgf", "shots", "blocks", "ixg", "points", "onice_xga", "goals", "sv_pct", "sh_pct"];
  const rows = order.flatMap((k) => S.rows.filter((r) => r.stat === k));
  return `<section class="zone">
    <h2>Signal and noise</h2>
    <p class="lede">Every stat is part skill and part luck. This is how many games it takes before a player's own number tells you more than the league average does, measured two independent ways on last season (they agree closely). It's why our projections lean on shots and chances far more than on goals: a hot shooting week barely moves our numbers, while a jump in shots moves them fast.</p>
    ${table(rows, [
      { key: "label", label: "Stat", fmt: (r) => esc(r.label) },
      { key: "pos", label: "Who", fmt: (r) => pos[r.pos] },
      { key: "games_half_signal", label: "Games until half skill", fmt: (r) => `<b>${r.games_half_signal >= 100 ? Math.round(r.games_half_signal) : num(r.games_half_signal, 0)}</b>${r.pos === "G" ? " starts" : ""}` },
      { key: "rel_20", label: "Skill share after 20 games", fmt: (r) => cellBar(r.rel_20, 1), cls: "hide-sm" },
      { key: "rel_82", label: "After a full season", fmt: (r) => cellBar(r.rel_82, 1) },
    ], null, "sn")}
    <p class="note">Read it like this: a forward's shots on goal are half skill after about ${Math.round((S.rows.find((r) => r.stat === "shots" && r.pos === "F") || {}).games_half_signal || 10)} games, but his shooting percentage needs about ${Math.round((S.rows.find((r) => r.stat === "sh_pct" && r.pos === "F") || {}).games_half_signal || 100)}, more than a season. Offense on the ice settles fast; defense on the ice takes about four times as long, so be slow to judge a player's defense from his numbers.</p>
  </section>`;
}
// Does the simulated game look like the real one? (analysis/sim_check.py, walk-forward on this season)
function scorecardSection(S) {
  if (!S || !S.rows) return "";
  const f = (r, v) => (r.unit === "share" ? pct(v) : num(v, v >= 10 ? 1 : 2));
  return `<section class="zone">
    <h2>Does our game look like the real one?</h2>
    <p class="lede">Behind the scenes we play every game out second by second: lines rotating, penalties, score effects, goalies pulled late. Here is what those simulated games look like next to the ${S.games} real ones from ${shortDate(S.first)} to ${shortDate(S.last)}, each simulated using only what we knew before it. Where they differ, our picture of hockey is wrong, and this is where we look first.</p>
    ${table(S.rows, [
      { key: "assumption", label: "", fmt: (r) => esc(r.assumption) },
      { key: "simulated", label: "Simulated", fmt: (r) => f(r, r.simulated) + (r.independent != null ? ` <span class="dim">(${pct(r.independent)} if unrelated)</span>` : "") },
      { key: "actual", label: "Real games", fmt: (r) => `<b>${f(r, r.actual)}</b>` },
    ], null, "sc")}
    <p class="note">The biggest miss: real games are tighter than simulated ones. Far more end within a goal, which suggests teams protect leads in ways shot rates alone don't capture. Linemates' points move together much as the simulator says, which is why it powers "Lines that score together" on the Tonight page. The prices we publish still come from our separate models, which tested as good or better on each market.</p>
  </section>`;
}
function renderModel(view) {
  const M = D.model, ts = M.this_season;
  view.innerHTML = `
    <section class="zone">
      <h1>Can you trust these numbers?</h1>
      <p class="lede">We'd rather show you than tell you. We replayed all of ${esc(M.season)} the honest way, predicting each night using only the games played before it, and checked every prediction against what happened. Since this season began we also grade everything we publish, the morning after.</p>
      <div class="grid-3">
        <div><div class="bignum">${M.goal.pred.toLocaleString()}</div><p>goal scorers predicted across ${M.player_games.toLocaleString()} player-games. ${M.goal.act.toLocaleString()} actually scored.</p></div>
        <div><div class="bignum">${M.pts.pred.toLocaleString()}</div><p>two-point games predicted. ${M.pts.act.toLocaleString()} actually happened.</p></div>
        <div><div class="bignum">${M.totals.corr.toFixed(2)}</div><p>correlation between our projected game totals and the actual totals over ${M.games.toLocaleString()} games. That's close to no signal, so we show totals as context, not as a prediction.</p></div>
      </div>
    </section>
    ${liveRecord(M.live)}
    ${signalNoise(M.stability)}
    ${scorecardSection(M.scorecard)}
    <section class="zone grid-2">
      <div class="figure narrow"><h3>Goal chances</h3><p class="note">Each dot groups player-games by the chance we gave. On the diagonal means that when we said 20%, it happened about 20% of the time. Bigger dots hold more games.</p>${calibrationChart(M.goal.cal, "Goal probability calibration")}</div>
      <div class="figure narrow"><h3>Two or more points</h3><p class="note">Same check for multi-point games.</p>${calibrationChart(M.pts.cal, "Two point probability calibration")}</div>
    </section>
    <section class="zone">
      <h2>What this does and doesn't prove</h2>
      <p class="lede">Our player numbers beat a simple baseline (league scoring rates times ice time) in every month of last season, and they're well calibrated. That's the floor, not the finish line. Sportsbooks are much sharper than a baseline, and the free odds we can check against cover game lines only, not player markets. Read our numbers as an honest starting point and compare them with the price you're offered.</p>
      ${ts ? `<p class="lede">This season so far: ${ts.goal_pred} scorers predicted and ${ts.goal_actual} actual across ${ts.player_games.toLocaleString()} player-games.</p>` : ""}
    </section>`;
}

// ------------------------------------------------------------------ router
const ROUTES = { tonight: renderTonight, games: renderGames, game: renderGame, preview: renderPreview, goals: renderGoals, live: renderLive, news: renderNews, feature: renderFeature, league: (v, p) => renderLeague(v, p),
  teams: renderTeams, players: renderPlayers, goalie: renderGoalie, fantasy: renderFantasy, model: renderModel, about: renderAbout };
const TAB_OF = { game: "games", goals: "games", preview: "tonight", live: "tonight", feature: "news", goalie: "players", model: "", about: "" };
// old addresses that still arrive from shared links: the Pulse now lives inside League
const MOVED = { pulse: (p) => `league/${p === "tonight" ? "stories" : p === "league" ? "goalies" : "form"}` };

// Sub-tabs inside a page (player, goalie, team, League). Each panel renders the first time it's opened, so a page
// only fetches and draws what the visitor looks at. The choice goes in the address (#players/<id>/career) without
// adding a history entry, so Back still leaves the page.
function edgeFade(el) {
  if (!el) return;
  const set = () => el.classList.toggle("has-more", el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  if (!el.dataset.fade) { el.dataset.fade = "1"; el.addEventListener("scroll", set, { passive: true }); }
  set();
}
function subTabs(root, base, tabs, current) {
  const first = tabs.some((t) => t[0] === current) ? current : tabs[0][0];
  root.insertAdjacentHTML("beforeend", `<div class="subtabs-wrap"><div class="subtabs" role="tablist" aria-label="Sections">${tabs.map(([k, l]) =>
    `<button type="button" role="tab" id="st-${k}" aria-controls="sp-${k}" aria-selected="${k === first}" tabindex="${k === first ? 0 : -1}" data-stab="${k}">${l}</button>`).join("")}</div></div>
    ${tabs.map(([k]) => `<div class="subpanel" role="tabpanel" id="sp-${k}" aria-labelledby="st-${k}" ${k === first ? "" : "hidden"}></div>`).join("")}`);
  const bar = root.querySelector(".subtabs-wrap"), m = $(".masthead"), done = new Set();
  bar.style.top = m && getComputedStyle(m).position === "sticky" ? `${m.offsetHeight}px` : "0px";
  const show = (k, focus, user) => {
    bar.querySelectorAll("[data-stab]").forEach((b) => { const on = b.dataset.stab === k; b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); if (on && user) b.scrollIntoView({ block: "nearest", inline: "nearest" }); });
    root.querySelectorAll(":scope > .subpanel").forEach((p) => (p.hidden = p.id !== `sp-${k}`));
    const panel = root.querySelector(`#sp-${k}`);
    if (!done.has(k)) {
      done.add(k);
      try {
        const r = tabs.find((t) => t[0] === k)[2](panel);
        if (r && r.catch) r.catch((e) => (panel.innerHTML = `<p class="empty">This section didn't load (${esc(e.message)}).</p>`));
        Promise.resolve(r).then(() => countUp(panel));
      } catch (e) { panel.innerHTML = `<p class="empty">This section didn't load (${esc(e.message)}).</p>`; }
    }
    if (user) {
      history.replaceState(null, "", `#${base}/${k}`);
      const stick = parseFloat(bar.style.top || 0);
      if (bar.getBoundingClientRect().top <= stick + 1) scrollTo(0, scrollY + bar.getBoundingClientRect().top - stick);
    }
  };
  bar.addEventListener("click", (e) => { const t = e.target.closest("[data-stab]"); if (t) show(t.dataset.stab, false, true); });
  bar.addEventListener("keydown", (e) => {
    if (!e.target.matches("[data-stab]") || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t[0] === e.target.dataset.stab), n = tabs.length;
    const j = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : n - 1)) % n;
    show(tabs[j][0], true, true);
  });
  show(first);
  edgeFade(bar.querySelector(".subtabs"));
  return (k) => show(k, false, true);
}
// page changes cross-fade where the browser supports it; numbers marked data-count tick up when they appear
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function countUp(root) {
  if (calm()) return;
  root.querySelectorAll("[data-count]").forEach((el) => {
    const end = +el.dataset.count, suffix = el.textContent.replace(/^[\d.]+/, ""), t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 800); el.textContent = Math.round(end * (1 - Math.pow(1 - k, 3))) + suffix; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
// Page changes cross-fade. A transition the browser skips or aborts (a second tap before the first finished, a
// hidden tab) rejects its promises; that's expected, so they're caught here instead of surfacing as errors.
function route(e) {
  if (e !== "resize" && document.startViewTransition && !calm() && D.meta && !document.hidden) {
    try {
      const vt = document.startViewTransition(() => routeNow(e));
      for (const k of ["ready", "finished", "updateCallbackDone"]) vt[k]?.catch?.(() => {});
      return vt;
    } catch (err) { /* fall through to a plain page change */ }
  }
  return routeNow(e);
}
// once a page has drawn: its own title in the browser tab and history, and a Share button on pages people send around
const SHARE = { game: "game", live: "live", preview: "preview", players: "player", goalie: "goalie", teams: "team", feature: "feature" };
function pageReady(view, tab, param) {
  const h = $("h1", view), name = h && h.textContent.replace(/\s+/g, " ").trim();
  document.title = tab === "tonight" || !name ? "Read the Ice: NHL analytics, explained" : `${name} | Read the Ice`;
  $$(".table-wrap", view).forEach((t) => { if (t.scrollWidth > t.clientWidth + 2 && !$("a,button,input", t)) t.tabIndex = 0; });   // reachable by keyboard
  const crumbs = $(".crumbs", view);
  if (SHARE[tab] && param && crumbs && !$(".share", view) && !/not found|not tonight/i.test(name || ""))
    crumbs.insertAdjacentHTML("beforeend", `<button type="button" class="share" data-share="${SHARE[tab]}/${esc(param)}"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 15V4M8 7.5 12 3.5l4 4M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>Share</button>`);
}
function toast(t) {
  const el = $("#toast");
  el.textContent = t; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2600);
}
document.addEventListener("click", async (e) => {
  if (e.target.closest?.("#skip")) { e.preventDefault(); $("#view").focus(); return; }
  const b = e.target.closest?.("[data-share]");
  if (!b) return;
  // go/<kind>/<id>.html carries the page's own title and description for link previews, then opens the page
  const url = /readtheice\.app$/.test(location.hostname) && !b.dataset.share.startsWith("live") ? `${location.origin}/go/${b.dataset.share}.html` : location.href;
  const title = document.title;
  try {
    if (navigator.share) await navigator.share({ title, url });
    else { await navigator.clipboard.writeText(url); toast("Link copied"); }
  } catch (err) { if (err.name !== "AbortError") toast("Couldn't share. Copy the address from your browser instead."); }
});

// search from anywhere: players, goalies, teams and tonight's games
const plainText = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function findHits(q) {
  const words = plainText(q).split(/\s+/).filter(Boolean);
  const hit = (s) => { const t = plainText(s); return words.every((w) => t.includes(w)); };
  const starts = (s) => (plainText(s).split(/[\s-]+/).some((w) => w.startsWith(words[0])) ? 0 : 1);
  const teams = Object.keys(TEAM_NAME).filter((t) => hit(`${teamName(t)} ${t}`)).map((t) => ({ href: `#teams/${t}`, name: teamName(t), abbr: t, sub: "Team", rank: 0 }));
  const games = D.tonight.games.filter((g) => hit(`${teamName(g.away)} ${g.away} ${teamName(g.home)} ${g.home}`))
    .map((g) => ({ href: gamePhase(g) === "pre" ? `#preview/${g.id}` : `#live/${g.id}`, name: `${g.away} at ${g.home}`, sub: gamePhase(g) === "pre" ? `Tonight, ${gameTime(g.start)}` : liveStatus(LIVE.byNhl[g.id]) || "Tonight", rank: 1 }));
  const people = D.skaters.filter((s) => hit(s.name)).map((s) => ({ href: `#players/${s.id}`, name: s.name, sub: `${s.team}, ${s.pos}`, team: s.team, id: s.id, rank: 2 + starts(s.name), w: s.pts || 0 }))
    .concat((D.goalies || []).filter((g) => hit(g.name)).map((g) => ({ href: `#goalie/${g.id}`, name: g.name, sub: `${g.team}, G`, team: g.team, id: g.id, rank: 2 + starts(g.name), w: g.gp || 0 })))
    .sort((a, b) => a.rank - b.rank || b.w - a.w);
  return [...teams, ...games, ...people].slice(0, 14);
}
function openFind() {
  const box = $("#find"), q = $("#findQ"), list = $("#findList");
  if (!D.tonight) return;
  const row = (x) => `<li><a href="${x.href}">${x.id ? mug(x.team, x.id, x.name, 32) : x.abbr ? `<span class="find-dot tcol" style="${tc(x.abbr)}"></span>` : `<span class="find-dot find-game"></span>`}<span>${esc(x.name)}</span><span class="dim">${esc(x.sub)}</span></a></li>`;
  const draw = () => {
    const t = q.value.trim();
    if (!t) {
      const fl = follows.list().slice(0, 6).map((f) => ({ href: f.kind === "goalie" ? `#goalie/${f.id}` : `#players/${f.id}`, name: f.name, sub: `${f.team}, following`, team: f.team, id: f.id }));
      const mine = myTeam() ? [{ href: `#teams/${myTeam()}`, name: teamName(myTeam()), abbr: myTeam(), sub: "Your team" }] : [];
      list.innerHTML = [...mine, ...fl].map(row).join("") || `<li class="find-tip">Try a player ("McDavid"), a team ("Utah") or one of tonight's games.</li>`;
      return;
    }
    const hits = findHits(t);
    list.innerHTML = hits.map(row).join("") || `<li class="find-tip">Nothing matches "${esc(t)}". We cover everyone who has played an NHL game this season.</li>`;
  };
  if (!box.dataset.ready) {
    box.dataset.ready = "1";
    q.addEventListener("input", () => openFind.draw());
    q.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); $("a", list)?.click(); }
      if (e.key === "ArrowDown") { e.preventDefault(); $("a", list)?.focus(); }
    });
    list.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const all = $$("a", list), i = all.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : -1);
      (i < 0 ? q : all[Math.min(i, all.length - 1)]).focus();
    });
    list.addEventListener("click", (e) => { if (e.target.closest("a")) box.close(); });
    box.addEventListener("click", (e) => { if (e.target === box) box.close(); });   // the backdrop
  }
  openFind.draw = draw;
  q.value = ""; draw();
  box.showModal(); q.focus();
}
$("#findBtn").addEventListener("click", openFind);
addEventListener("keydown", (e) => {
  if ((e.key === "/" || (e.key === "k" && (e.metaKey || e.ctrlKey))) && !e.target.matches?.("input,select,textarea")) { e.preventDefault(); openFind(); }
});

function routeNow(e) {
  const rerender = e === "resize";
  const keepY = scrollY;
  let [tab, param, sub] = (location.hash.slice(1) || "tonight").split("/");
  if (MOVED[tab]) { history.replaceState(null, "", "#" + MOVED[tab](param)); [tab, param, sub] = location.hash.slice(1).split("/"); }
  const fn = ROUTES[tab] || renderTonight;
  const active = tab in TAB_OF ? TAB_OF[tab] : ROUTES[tab] ? tab : "tonight";
  $$(".tabs a").forEach((a) => (a.dataset.tab === active ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  edgeFade($(".tabs"));
  // every page gets its own box: one that finishes loading after the visitor has moved on writes into a box
  // that's no longer on screen (News used to land on top of the player page you'd just opened)
  const view = document.createElement("div");
  view.className = "page";
  $("#view").replaceChildren(view);
  const p = fn(view, param, sub);
  countUp(view);
  if (p && p.catch) p.catch((e) => { if (!view.isConnected) return; view.innerHTML = `<section class="zone"><h1>This page didn't load</h1><p class="lede">Check your connection and try again. If it keeps happening, the game or player may have moved.</p><button type="button" class="chip chip-solid" onclick="location.reload()">Try again</button></section>`; window.Sentry?.captureException?.(e); });
  Promise.resolve(p).catch(() => {}).then(() => { if (view.isConnected) pageReady(view, tab, param); });
  tip.hidden = true;
  if (rerender) {
    // Same page at a new width: put the reader back where they were once the async render settles.
    Promise.resolve(p).then(() => requestAnimationFrame(() => scrollTo(0, keepY)));
  } else if (tab === "about" && param) requestAnimationFrame(() => { const x = document.getElementById("about-" + param); if (x) { x.open = true; x.scrollIntoView(); } });
  else scrollTo(0, 0);   // a new page starts at the top
}

function applyThemeLabel() {
  const dark = document.documentElement.dataset.theme === "dark" ||
    (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  $("#themeToggle").textContent = dark ? "Light" : "Dark";
}
$("#themeToggle").addEventListener("click", () => {
  const dark = $("#themeToggle").textContent === "Dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  store.set("ice-theme", dark ? "dark" : "light");
  applyThemeLabel();
});

// Charts are drawn at the container's width, so redraw when the WIDTH changes (rotation, desktop window resize).
// Phone browsers fire "resize" whenever the address bar slides in or out while scrolling; that only changes
// the height, and redrawing on it is what kept throwing phones back to the top of the page.
let rz, lastW = innerWidth;
addEventListener("resize", () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (innerWidth === lastW || !D.meta || document.activeElement?.matches("input,select")) return;
    lastW = innerWidth;
    route("resize");
  }, 250);
});
async function boot() {
  applyThemeLabel();
  const files = ["meta", "teams", "goalies", "skaters", "tonight", "model"];   // shots load per player or team, on their pages
  try {
    const got = await Promise.all(files.map((f) => ((window.BOOT || {})[f] || fetch(`data/${f}.json`, { cache: "no-cache" })).then((r) => { if (!r.ok) throw new Error(f); return r.json(); })));
    files.forEach((f, i) => (D[f] = got[i]));
  } catch (e) {
    window.BOOT = {};
    $("#view").innerHTML = `<section class="zone"><h1>${navigator.onLine === false ? "You're offline" : "We couldn't load today's numbers"}</h1><p class="lede">${navigator.onLine === false ? "Reconnect and we'll pick up where you left off." : "We may be in the middle of an update. Give it a minute and try again."}</p><button type="button" class="chip chip-solid" onclick="location.reload()">Try again</button></section>`;
    return;
  }
  try { S.goalies = JSON.parse(store.get("goalies:" + D.tonight.date) || "{}"); } catch (e) { S.goalies = {}; }
  const up = D.meta.updated_utc ? new Date(D.meta.updated_utc) : null;
  const upTxt = up && !isNaN(up) ? up.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : `${D.meta.updated} MT`;
  $("#freshness").textContent = `Updated ${upTxt} · results through ${dateLabel(D.meta.last_game)}`;
  applyTeamButton();
  $("#teamBtn").addEventListener("click", () => openTeamPicker());
  showFantasyTab(!!store.get(FKEY));
  addEventListener("hashchange", route);
  route();
  liveStart();      // ESPN scoreboard: live scores and probable goalies
  liveInjuries();   // ESPN injury report: flags on the odds
}
boot();
