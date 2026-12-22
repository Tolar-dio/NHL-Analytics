/* The narrative layer on the page: the Pulse tab (who's hot, who's not, and whether it's real), storylines and
   players to watch on previews and Tonight, the story block on player pages and storylines on team pages.
   Everything it shows is written by site/narrative.py from the site's own numbers. */
"use strict";

const VERDICT = {
  earned: ["Earned", "The chances are up too, so this has legs."],
  partly: ["Partly real", "Chances are up a little; finishing is doing most of the work."],
  bounces: ["Bounces", "The chances are normal. Expect it to cool."],
  due: ["Due", "The chances are still there; the goals usually follow."],
  real: ["Real dip", "The chances have dried up too."],
  mixed: ["Mixed", "A few fewer chances, and the ones he gets aren't going in."],
};
const SL_KIND = { streak: "Streak", luck: "Luck", b2b: "Schedule", rest: "Schedule", sched: "Schedule", trip: "Road trip", home: "Home", stand: "Home stand",
  rematch: "Rematch", series: "Series", playoff: "Playoff rematch", division: "Division", injury: "Injury", back: "Returning", new: "New face",
  goalie: "In net", special: "Special teams", market: "Market", milestone: "Milestone", former: "Old team", hometown: "Homecoming",
  vs: "History", hot: "Hot", cold: "Cold" };

// a Hot or Cold tag for tables (props, skaters); the tooltip says whether the chances back it
function formTag(r) {
  if (!r || !r.form) return "";
  const v = VERDICT[r.fv] || ["", ""];
  return `<span class="tag tag-form tag-${r.form}" data-tip="${esc(`<b>${r.form === "hot" ? "Hot" : "Cold"}: ${v[0]}</b><br>${v[1]}<br><span class='dim'>His last ten games compared with what we'd expect at his ice time.</span>`)}">${r.form === "hot" ? "Hot" : "Cold"}</span>`;
}

// storylines: what's going on, and whether the model already accounts for it
function storyList(lines, opts = {}) {
  if (!lines || !lines.length) return "";
  return `<ul class="slines${opts.compact ? " compact" : ""}">${lines.map((x) => {
    const eff = opts.compact || x.priced == null ? "" : `<p class="sl-eff"><span class="sl-priced ${x.priced ? "in" : "out"}">${x.priced ? "Factored in" : "Story only"}</span> ${x.effect ? esc(x.effect) : ""}</p>`;
    const where = opts.game ? `<a class="sl-game" href="#preview/${x.game}">${x.away} at ${x.home}</a>` : "";
    return `<li class="sl"${opts.compact && x.effect ? ` data-tip="${esc(`<b>${x.priced ? "Factored into our numbers" : "Story only, not in our numbers"}</b><br>${x.effect}`)}"` : ""}>
      <span class="sl-team">${x.team || "Both"}</span>
      <div><span class="sl-kind">${SL_KIND[x.k] || ""}</span>${where}<p class="sl-text">${esc(x.text)}</p>${x.ripple ? `<p class="sl-ripple"><b>Who gets his minutes:</b> ${esc(x.ripple)}</p>` : ""}${eff}</div></li>`;
  }).join("")}</ul>`;
}

// players to watch: three a team, with the stories around them and the model's numbers
function watchCards(list, team) {
  return (list || []).map((w) => `<article class="wcard">
      <div class="wc-head">${(w.team || team) && typeof mug === "function" ? mug(w.team || team, w.id, w.name, 36) : ""}${playerLink(w.id, w.name)}${w.team ? `<span class="dim">${w.team}</span>` : ""}${typeof injuryTag === "function" ? injuryTag(w.name) : ""}</div>
      <div class="wc-chips">${w.chips.map((c) => `<span class="wchip wchip-${c.k}">${esc(c.t)}</span>`).join("")}</div>
      ${w.why ? `<p class="wc-why">${esc(w.why)}</p>` : ""}
      <p class="wc-line">${esc(w.line)} <span class="dim">Fair odds to score: ${fair(w.p_goal)}</span></p>
    </article>`).join("");
}
function watchBlock(watch, teams) {
  if (!watch) return "";
  return `<div class="grid-2">${teams.map((t) => `<div><h3>${t}</h3><div class="wlist">${watchCards(watch[t], t)}</div></div>`).join("")}</div>`;
}

const pulseRows = (items, empty) => items && items.length ? `<ul class="plist prow">${items.map((x) => `<li>${playerLink(x.id, x.name)} <span class="dim">${x.team}</span><span class="pr-text">${esc(x.text)}</span></li>`).join("")}</ul>` : `<p class="empty">${empty}</p>`;

// ------------------------------------------------------------------ the pulse, inside League
// Form: one table of every player in a streak, a slump, a breakout or a luck swing, with filters, in place of the
// eight separate lists the Pulse used to have. Every row carries its verdict: is it backed by the chances or not.
const FORM_KINDS = [
  ["hot", "Hot", "Points well above what we'd expect at his ice time"],
  ["cold", "Cold", "Points well below what we'd expect"],
  ["due", "Due for more", "The chances are there; the goals aren't yet"],
  ["cooling", "Due to cool", "Scoring well ahead of his chances"],
  ["breakout", "Breakouts", "Young, a bigger role, and more chances than last season"],
  ["rookie", "Rookies", "This season's rookies, by production"],
  ["streak", "Streaks", "Point and goal streaks"],
  ["drought", "Droughts", "Long runs without a goal or a point"],
];
const FORM_SRC = { hot: "hot", cold: "cold", due: "due", cooling: "cooling", breakout: "breakouts", rookie: "rookies", streak: "streaks", drought: "droughts" };
function formRows(P) {
  const by = new Map();
  for (const [k] of FORM_KINDS) for (const x of P[FORM_SRC[k]] || []) {
    const r = by.get(x.id) || by.set(x.id, { id: x.id, name: x.name, team: x.team, pos: x.pos, items: [] }).get(x.id);
    r.items.push({ k, text: k === "hot" || k === "cold" ? x.why || x.text : x.text, verdict: x.verdict, x });
  }
  return [...by.values()];
}
async function leagueForm(el) {
  el.innerHTML = `<p class="note">Loading…</p>`;
  const P = await getJSON("data/pulse.json");
  const rows = formRows(P);
  S.formK ||= "all";
  const counts = Object.fromEntries(FORM_KINDS.map(([k]) => [k, rows.filter((r) => r.items.some((i) => i.k === k)).length]));
  el.innerHTML = `<section class="zone">
      <h2>Who's hot, who's not, and whether it's real</h2>
      <p class="lede">Every streak, slump and breakout we're tracking, judged against the chances behind it. "Earned" means his chances are up too; "Bounces" means the puck is going in more than the chances say it should. ${esc(P.note || "")}</p>
      <div class="chips" role="group" aria-label="Show">
        <button type="button" class="chip" data-fk="all" aria-pressed="${S.formK === "all"}">All <span class="dim">${rows.length}</span></button>
        ${FORM_KINDS.filter(([k]) => counts[k]).map(([k, l, tip]) => `<button type="button" class="chip" data-fk="${k}" aria-pressed="${S.formK === k}" title="${esc(tip)}">${l} <span class="dim">${counts[k]}</span></button>`).join("")}
      </div>
      <p class="note" id="formTip"></p>
      <ul class="form-list" id="formList"></ul>
      <button type="button" class="chip" id="formMore" hidden></button>
      <p class="note">Updated every morning, through ${esc(new Date(P.through + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }))}. Thresholds are strict early in the season, and every line names its sample.</p>
    </section>`;
  const label = Object.fromEntries(FORM_KINDS.map(([k, l]) => [k, l]));
  const draw = () => {
    const k = S.formK, list = rows.filter((r) => k === "all" || r.items.some((i) => i.k === k));
    $("#formTip", el).textContent = k === "all" ? "" : FORM_KINDS.find((x) => x[0] === k)?.[2] || "";
    const shown = list.slice(0, S.formN || 15);
    $("#formMore", el).hidden = shown.length >= list.length;
    $("#formMore", el).textContent = `Show ${Math.min(15, list.length - shown.length)} more of ${list.length - shown.length}`;
    $("#formList", el).innerHTML = shown.length ? shown.map((r) => {
      const main = (k === "all" ? r.items[0] : r.items.find((i) => i.k === k)) || r.items[0];
      const v = VERDICT[main.verdict];
      const stat = main.k === "hot" || main.k === "cold" ? `<b>${main.x.pts}</b> pts in ${main.x.n} <span class="dim">(${num(main.x.xpts, 1)} expected)</span>`
        : main.k === "rookie" ? `<b>${main.x.pts}</b> pts in ${main.x.gp}` : "";
      return `<li class="form-row">
        <div class="fr-who">${r.team ? mug(r.team, r.id, r.name, 36) : ""}<div>${playerLink(r.id, r.name)}<span class="dim"> ${r.team}${r.pos ? ", " + r.pos : ""}</span>
          <div class="fr-tags">${r.items.map((i) => `<span class="ftag ftag-${i.k}">${label[i.k]}</span>`).join("")}${v ? `<span class="tag tag-v tag-v-${main.verdict}" data-tip="${esc(v[1])}">${v[0]}</span>` : ""}</div></div></div>
        <div class="fr-text">${stat ? `<div class="fr-stat">${stat}</div>` : ""}<p>${esc(main.text)}</p></div></li>`;
    }).join("") : `<li class="empty">Nobody meets the bar for this one yet.</li>`;
  };
  el.querySelectorAll("[data-fk]").forEach((b) => b.addEventListener("click", () => {
    S.formK = b.dataset.fk; S.formN = 15;
    el.querySelectorAll("[data-fk]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.fk === S.formK));
    draw();
  }));
  $("#formMore", el).addEventListener("click", () => { S.formN = (S.formN || 15) + 15; draw(); });
  draw();
}
// Stories: tonight's storylines (with whether each one is in our numbers), milestones in reach, most talked about
async function leagueStories(el) {
  el.innerHTML = `<p class="note">Loading…</p>`;
  const P = await getJSON("data/pulse.json");
  el.innerHTML = `<section class="zone">
      <h2>Tonight's storylines</h2>
      ${(P.headlines || []).length ? `<p class="lede">The biggest storylines across tonight's games. "Factored in" means it moves our numbers (rest, injuries, goalies, special teams); "Story only" means it's worth knowing but doesn't. Tap a game for its preview.</p>
      ${storyList(P.headlines, { game: true })}` : `<p class="empty">No games tonight.</p>`}
    </section>
    <section class="zone"><h2>Milestones in reach</h2><p class="lede">Career numbers before each player's next game.</p>
      ${pulseRows(P.milestones, "Nothing within reach this week.")}</section>
    <div id="talked"></div>`;
  const h = await talkedAbout().catch(() => null);
  const t = $("#talked", el); if (t && h) t.outerHTML = `<section class="zone">${h}</section>`;
}
// goalie form: last five starts, beside the season-long saves above expected on the Goalies sub-tab
function goalieFormBlock(P) {
  const card = (g) => `<article class="pcard"><div class="pc-head">${g.team ? mug(g.team, g.id, g.name, 36) : ""}${goalieLink(g.id, g.name)}<span class="dim">${g.team}, ${g.rec} this season</span></div>
      <div class="pc-stat"><b>${signed(g.gsax5, 1)}</b> goals saved above expected <span class="dim">in his last ${g.n5} starts (${g.rec5}), ${svPct(g.sv5)}</span></div></article>`;
  return `<div class="grid-2"><div><h3>On a heater</h3>${P.goalies_hot.length ? `<div class="wlist">${P.goalies_hot.map(card).join("")}</div>` : `<p class="empty">None yet.</p>`}</div>
    <div><h3>Struggling</h3>${P.goalies_cold.length ? `<div class="wlist">${P.goalies_cold.map(card).join("")}</div>` : `<p class="empty">None yet.</p>`}</div></div>
    <p class="note">Last five starts. Goalie form swings hard and barely carries over from one season to the next, so our projections lean on it only a little.</p>`;
}

const svPct = (x) => (x == null ? "–" : x.toFixed(3).replace(/^0/, ""));

// the story block on a player page: who he is, his form, and what's around him
// the bio line in the player page header: age, birthplace, size, draft, and his NHL teams when there are several
function playerBio(st) {
  const b = st.bio || {}, bits = [];
  if (b.age) bits.push(`Age ${b.age}`);
  if (b.born) bits.push(`born in ${esc(b.born)}`);
  if (b.height) bits.push(`${b.height}${b.weight ? `, ${b.weight} lb` : ""}`);
  if (b.shoots) bits.push(`shoots ${b.shoots === "L" ? "left" : "right"}`);
  const draft = b.draft ? (b.draft === "Undrafted" ? "Undrafted" : `Drafted ${esc(b.draft)}`) : "";
  const teams = (b.teams || []).length > 1 ? `NHL teams: ${b.teams.map(([t, n]) => `${t} (${n})`).join(", ")}` : "";
  const career = st.career ? `Career: ${st.career.gp.toLocaleString()} games, ${st.career.g} goals, ${st.career.pts.toLocaleString()} points` : "";
  return [bits.join(", "), draft].filter(Boolean).join(". ") + (st.rookie ? ` <span class="tag">Rookie</span>` : "") +
    ((teams || career) ? `<br><span class="dim">${[teams, career].filter(Boolean).join(". ")}</span>` : "");
}
// the story block under the stat tiles: his form, streaks, flags, milestones and tonight's storylines
function playerStory(st) {
  if (!st) return "";
  const f = st.form || {};
  let form = "";
  if (f.state) {
    const v = VERDICT[f.verdict] || ["", ""];
    form = `<p class="ps-form"><span class="tag tag-form tag-${f.state}">${f.state === "hot" ? "Hot" : "Cold"}</span><span class="tag tag-v tag-v-${f.verdict}">${v[0]}</span> ${esc(f.text)}</p>`;
  } else if (f.n >= 3) {
    const near = Math.abs(f.pts - f.xpts) < 1.5;
    form = `<p class="ps-form">${f.pts} points (${f.g} G) in his last ${f.n} games, ${near ? "right about what" : f.pts > f.xpts ? "a little above what" : "a little below what"} we'd expect at his ice time (${num(f.xpts, 1)}).${f.ixg != null ? ` ${num(f.ixg, 1)} expected goals on his own shots.` : ""}</p>`;
  }
  const streaks = (f.streaks || []).map((s) => `<span class="wchip wchip-${s.k === "points" || s.k === "goals" ? "streak" : "due"}">${esc(s.text)}</span>`).join("");
  const flags = (st.flags || []).map((x) => `<li><b>${esc(x.label)}.</b> ${esc(x.text)}</li>`).join("");
  const ms = (st.milestones || []).map((m) => `<li><b>Milestone.</b> ${esc(m.text)}${m.stat === "gp" || m.stat.startsWith("first") ? "" : "."}</li>`).join("");
  const tonight = (st.tonight || []).map((t) => `<li><b>Tonight.</b> ${esc(t)}</li>`).join("");
  return `<div class="pstory">${form}${streaks ? `<div class="wc-chips">${streaks}</div>` : ""}
      ${flags || ms || tonight ? `<ul class="notes">${tonight}${flags}${ms}</ul>` : ""}</div>`;
}

// ------------------------------------------------------------------ our own writing (scripts/write_features.py)
const FEATURE_KIND = { column: "Around the league", player: "Player deep dive", team: "Team deep dive" };
const readMins = (w) => `${Math.max(1, Math.round((w || 0) / 230))} min read`;
function featureCard(f) {
  return `<article class="news-item feat-item">
    <div class="ni-meta"><span class="feat-kind">${FEATURE_KIND[f.kind] || "Feature"}</span> · ${shortDate(f.date)} · ${readMins(f.words)}</div>
    <h3><a href="#feature/${esc(f.slug)}">${esc(f.title)}</a></h3>
    ${f.dek ? `<p class="ni-desc">${esc(f.dek)}</p>` : ""}
  </article>`;
}
const featureLink = (f) => `<a class="feat-link" href="#feature/${esc(f.slug)}"><span class="feat-kind">${FEATURE_KIND[f.kind]}</span> ${esc(f.title)} <span class="dim">${shortDate(f.date)}</span></a>`;
async function renderFeature(view, slug) {
  view.innerHTML = `<p class="empty">Loading…</p>`;
  let f;
  try { f = await getJSON(`data/features/${slug}.json`); } catch (e) {
    view.innerHTML = `<section class="zone"><p class="crumbs"><a href="#news/features">Features</a></p><h1>Not found</h1><p class="lede">We couldn't find that piece. Everything we've published is on the <a href="#news/features">Features</a> tab.</p></section>`;
    return;
  }
  const body = f.text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
    .map((x) => (x.startsWith("## ") ? `<h3>${esc(x.slice(3))}</h3>` : `<p>${esc(x)}</p>`)).join("");
  const subj = f.kind === "player" && f.subject?.id ? `<a href="#players/${f.subject.id}">${esc(f.subject.name)}'s page</a>` :
    f.kind === "team" ? `<a href="#teams/${esc(f.subject.team)}">the ${esc(f.subject.team)} page</a>` : `<a href="#league/form">League form</a>`;
  view.innerHTML = `<article class="zone feature">
      <p class="crumbs"><a href="#news/features">Features</a></p>
      <p class="kicker">${FEATURE_KIND[f.kind] || "Feature"}</p>
      <h1>${esc(f.title)}</h1>
      ${f.dek ? `<p class="lede feat-dek">${esc(f.dek)}</p>` : ""}
      <p class="byline">Read the Ice · Written with AI from our data · ${new Date(f.date + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} · ${readMins(f.words)}</p>
      <div class="story feature-body">${body}</div>
      <p class="note ai-note">How this was made: an AI model (Claude, by Anthropic) wrote this piece from our data, each player's career record, and the recent headlines and reporters' posts shown on our player pages. Any quote appears word for word in one of those and is credited; there are no interviews or inside information. Shot data and expected goals courtesy of MoneyPuck.com; game, shift and tracking data from the NHL. More on ${subj}, and on <a href="#about/ai">how we use AI</a>.</p>
    </article>`;
}
