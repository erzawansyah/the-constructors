/**
 * Composes the home page ("Committee in Color") from its rendered markdown:
 * the hero, then one block per h2 section, styled by position. Visible text
 * comes from landing/content/home.md (and the config through placeholders);
 * this file adds structure, member colours and portraits only.
 *
 * Markers in home.md that this file replaces:
 *   <div data-pillars></div>        eight member pillars under the hero
 *   <div data-bench="..." ...></div> the committee bench of the run example
 *   <div data-ladder ...></div>      the validity ladder
 */
import { escapeHtml } from "./figure";
import { AGENT_COLORS, MEMBER_STAGES, figureSvg, inkOn, portraitSvg } from "./portraits";

/** Section order in home.md, one per h2. */
const SECTIONS = ["committee", "run", "how", "ladder", "who", "limits", "cta"] as const;

/** Pillar heights in the hero (decorative rhythm). */
const PILLAR_HEIGHTS = [230, 262, 214, 250, 236, 268, 222, 246];

/** Members whose tint colours each card group, in card order. */
const HOW_TINTS = ["interviewer", "language_reviewer", "literature"] as const;
const WHO_TINTS = ["structural_screening", "content_panel", "simulation"] as const;
const CHIP_TINTS = ["content_panel", "structural_screening", "simulation", "literature"] as const;
/** The member who earns each reachable rung of the ladder. */
const RUNG_MEMBERS = ["content_panel", "structural_screening", "simulation"] as const;

const BENCH_STATES = ["done", "asking", "idle"] as const;
type BenchState = (typeof BENCH_STATES)[number];

function fail(message: string): never {
  throw new Error(`landing/content/home.md: ${message}`);
}

function headingId(chunk: string): string {
  const match = /<h2 id="([^"]+)"/.exec(chunk);
  if (!match) fail("a section has no h2 heading");
  return match[1];
}

function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-z][a-z0-9-]*)="([^"]*)"/g)) result[m[1]] = m[2];
  return result;
}

/** Replaces the one `<div data-NAME ...></div>` marker in `chunk`. */
function replaceMarker(
  chunk: string,
  name: string,
  render: (attrs: Record<string, string>) => string,
): string {
  const re = new RegExp(`<div data-${name}\\b[^>]*></div>`);
  const match = re.exec(chunk);
  if (!match) fail(`the marker <div data-${name}> is missing`);
  return chunk.replace(match[0], render(attributes(match[0])));
}

function tintStyle(stage: (typeof MEMBER_STAGES)[number]): string {
  const look = AGENT_COLORS[stage];
  return `--member: ${look.color}; --tint: ${look.tint}; --shade: ${look.shirt}`;
}

/** Splits a section into its head (h2, eyebrow, intro paragraph) and the rest. */
function splitHead(chunk: string, withIntro = true): { head: string; rest: string } {
  const pattern = withIntro
    ? /^\s*(<h2 [^>]*>[\s\S]*?<\/h2>)\s*(<p class="eyebrow[^"]*">[\s\S]*?<\/p>)?\s*(<p>[\s\S]*?<\/p>)?/
    : /^\s*(<h2 [^>]*>[\s\S]*?<\/h2>)\s*(<p class="eyebrow[^"]*">[\s\S]*?<\/p>)?/;
  const match = pattern.exec(chunk);
  if (!match) fail("a section does not start with its h2 heading");
  const [all, h2, eyebrow = "", intro = ""] = match;
  const lead = intro.replace(/^<p>/, '<p class="lead">');
  return {
    head: `<div class="section-head" data-reveal>\n${h2}\n${eyebrow}\n${lead}\n</div>`,
    rest: chunk.slice(all.length).trim(),
  };
}

function section(chunk: string, name: string, inner: string): string {
  return `<section class="section section-${name}" aria-labelledby="${headingId(chunk)}"><div class="wrap">\n${inner}\n</div></section>`;
}

/** A paragraph that holds only a docs link reads as a "more" link. */
function moreLinks(html: string): string {
  return html.replace(/<p>(<a href="\/docs\/[^"]*">[^<]*<\/a>)<\/p>/g, '<p class="more">$1</p>');
}

function hero(chunk: string): string {
  let html = chunk.trim();
  if (!/<h1>/.test(html)) fail("the hero has no h1 heading");
  // First paragraph after the h1 is the lead; the paragraph of links holds the
  // buttons; the paragraph after it is the note under the buttons.
  html = html.replace(/(<\/h1>\s*)<p>/, '$1<p class="lead">');
  let actionsFound = false;
  html = html.replace(/<p>((?:\s*<a href="[^"]+">[^<]*<\/a>\s*)+)<\/p>(\s*)<p>/, (_m, links: string, gap: string) => {
    actionsFound = true;
    let n = 0;
    const buttons = links.replace(/<a href="/g, () => {
      n += 1;
      return n === 1 ? '<a class="button" href="' : '<a class="button button-outline" href="';
    });
    return `<p class="actions">${buttons}</p>${gap}<p class="hero-note">`;
  });
  if (!actionsFound) fail("the hero needs a paragraph of links followed by a note");
  html = replaceMarker(html, "pillars", () => {
    const pillars = MEMBER_STAGES.map((stage, i) => {
      const color = AGENT_COLORS[stage].color;
      const num = String(i + 1).padStart(2, "0");
      return `<div class="pillar" style="--member: ${color}; --pillar-h: ${PILLAR_HEIGHTS[i]}px; --i: ${i}"><span class="pillar-num" style="color: ${inkOn(color)}">${num}</span>${figureSvg(stage)}</div>`;
    }).join("");
    return `<div class="pillars" aria-hidden="true">${pillars}</div>`;
  });
  const split = html.indexOf('<div class="pillars"');
  return `<section class="hero"><div class="wrap hero-text">\n${html.slice(0, split).trim()}\n</div><div class="wrap">${html.slice(split)}</div></section>`;
}

/** The ordered list of eight members becomes eight colour cards. */
function committee(chunk: string): string {
  const { head, rest } = splitHead(chunk);
  const start = rest.indexOf("<ol>");
  const end = rest.indexOf("</ol>", start);
  if (start === -1 || end === -1) fail("the committee section has no ordered list");
  const items = [...rest.slice(start, end).matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  if (items.length !== MEMBER_STAGES.length) {
    fail(`the committee list has ${items.length} items, expected ${MEMBER_STAGES.length}`);
  }
  const cards = items.map((item, i) => {
    const stage = MEMBER_STAGES[i];
    const match = /^\s*<strong>([\s\S]*?)<\/strong>\s*<span class="member-role">([\s\S]*?)<\/span>\s*([\s\S]*)$/.exec(item);
    if (!match) fail(`committee item ${i + 1} needs **name**, a member-role span, then the description`);
    const [, name, role, job] = match;
    return [
      `<li class="member" style="${tintStyle(stage)}; --d: ${i % 4}" data-reveal>`,
      `<span class="member-disc">${portraitSvg(stage, `member-${i}`)}</span>`,
      `<div class="member-head"><h3 class="member-name">${name}</h3><span class="member-role">${role}</span></div>`,
      `<p class="member-job">${job.trim()}</p>`,
      "</li>",
    ].join("");
  });
  const list = `<ol class="members carousel">\n${cards.join("\n")}\n</ol>`;
  const after = moreLinks(rest.slice(end + "</ol>".length));
  return section(chunk, "committee", `${head}\n${rest.slice(0, start)}${list}${after}`);
}

function bench(attrs: Record<string, string>): string {
  const states = (attrs["data-bench"] ?? "").split(/\s+/).filter(Boolean);
  if (states.length !== MEMBER_STAGES.length) fail(`data-bench needs ${MEMBER_STAGES.length} states`);
  const seats = states.map((state, i) => {
    if (!(BENCH_STATES as readonly string[]).includes(state)) fail(`unknown bench state ${state}`);
    const label = attrs[`data-label-${state}`];
    if (!label) fail(`data-bench is missing data-label-${state}`);
    const stage = MEMBER_STAGES[i];
    return `<li class="seat is-${state as BenchState}" style="${tintStyle(stage)}; --i: ${i}"><span class="seat-portrait">${portraitSvg(stage, `bench-${i}`)}</span><span class="seat-state">${label}</span></li>`;
  });
  return `<ol class="bench">${seats.join("")}</ol>`;
}

function run(chunk: string): string {
  const { head, rest } = splitHead(chunk);
  if (!rest.includes('class="run-demo"')) fail("the run section needs the run-demo figure");
  const demo = replaceMarker(rest, "bench", bench).replace('<figure class="run-demo"', '<figure class="run-demo" data-reveal');
  return section(chunk, "run", `<div class="split">\n<div>${head}</div>\n${demo}\n</div>`);
}

/** h3 groups become cards; `tints` colours them in order. */
function cardGroups(rest: string, tints: readonly (typeof MEMBER_STAGES)[number][], numbered: boolean): string {
  const parts = rest.split(/(?=<h3 id=")/);
  const intro = parts[0].startsWith("<h3") ? "" : parts[0];
  const cards = parts.filter((p) => p.startsWith("<h3"));
  if (cards.length !== tints.length) fail(`expected ${tints.length} h3 groups, found ${cards.length}`);
  const body = cards
    .map((c, i) => {
      const num = numbered ? `<span class="card-num" aria-hidden="true">${i + 1}</span>` : "";
      return `<div class="card" style="${tintStyle(tints[i])}; --d: ${i}" data-reveal>${num}\n${moreLinks(c.trim())}\n</div>`;
    })
    .join("\n");
  return `${intro.trim()}\n<div class="cards carousel">\n${body}\n</div>`;
}

function how(chunk: string): string {
  const { head, rest } = splitHead(chunk, false);
  return section(chunk, "how", `${head.replace("<h2 ", '<h2 class="visually-hidden" ')}\n${cardGroups(rest, HOW_TINTS, true)}`);
}

function ladder(chunk: string): string {
  const { head, rest } = splitHead(chunk);
  const body = replaceMarker(rest, "ladder", (attrs) => {
    const word = attrs["data-rung-word"];
    const gate = attrs["data-gate"];
    const max = attrs["data-max"];
    if (!word || !gate || !max) fail("data-ladder needs data-rung-word, data-gate and data-max");
    const rungs = [1, 2, 3, 4, 5].map((n) => {
      const label = attrs[`data-rung-${n}`];
      if (!label) fail(`data-ladder is missing data-rung-${n}`);
      const reachable = n <= RUNG_MEMBERS.length;
      const fill = reachable ? ` style="--member: ${AGENT_COLORS[RUNG_MEMBERS[n - 1]].color}"` : "";
      const tag = n === RUNG_MEMBERS.length ? `<span class="rung-max">${max}</span>` : "";
      const gateNote = n === RUNG_MEMBERS.length + 1 ? `<p class="rung-gate">${gate}</p>` : "";
      const cls = reachable ? "rung" : "rung rung-human";
      return `<li class="${cls} rung-${n}"${fill}>${gateNote}<div class="rung-bar"></div><span class="rung-num">${word} <span class="mono">${n}</span></span><span class="rung-label">${label}</span>${tag}</li>`;
    });
    return `<ol class="ladder" data-reveal>${rungs.join("")}</ol>`;
  });
  return section(chunk, "ladder", `${head}\n${body}`);
}

function who(chunk: string): string {
  const { head, rest } = splitHead(chunk, false);
  return section(chunk, "who", `${head}\n${cardGroups(rest, WHO_TINTS, false)}`);
}

function limits(chunk: string): string {
  const { head, rest } = splitHead(chunk, false);
  const split = rest.indexOf('<div class="scale-list">');
  if (split === -1) fail("the limits section needs the scale-list block");
  let left = rest.slice(0, split);
  let n = 0;
  left = left.replace(/<ul>([\s\S]*?)<\/ul>/, (_m, items: string) => {
    const chips = items.replace(/<li>/g, () => {
      const stage = CHIP_TINTS[n % CHIP_TINTS.length];
      n += 1;
      return `<li class="chip" style="${tintStyle(stage)}">`;
    });
    return `<ul class="chips" data-reveal>${chips}</ul>`;
  });
  if (n === 0) fail("the limits section needs a bullet list");
  const right = rest.slice(split).replace('<div class="scale-list">', '<div class="scale-list" data-reveal>');
  return section(chunk, "limits", `<div class="split split-top">\n<div>${head}\n${moreLinks(left)}</div>\n<div>${right}</div>\n</div>`);
}

function cta(chunk: string): string {
  const dots = MEMBER_STAGES.map((s, i) => `<i style="--member: ${AGENT_COLORS[s].color}; --i: ${i}"></i>`).join("");
  return section(chunk, "cta", `<div class="cta-band" data-reveal>\n<div class="cta-dots" aria-hidden="true">${dots}</div>\n${chunk.trim()}\n</div>`);
}

/** The main-area HTML of the home page. */
export function composeHome(html: string, appUrl: string): string {
  const [first, ...sections] = html.split(/(?=<h2 id=")/);
  if (sections.length !== SECTIONS.length) {
    fail(`expected ${SECTIONS.length} h2 sections (${SECTIONS.join(", ")}), found ${sections.length}`);
  }
  const blocks = [
    hero(first),
    committee(sections[0]),
    run(sections[1]),
    how(sections[2]),
    ladder(sections[3]),
    who(sections[4]),
    limits(sections[5]),
    cta(sections[6]),
  ];
  // Remaining links to the app are calls to action: style them as buttons.
  const target = `<a href="${escapeHtml(appUrl)}"`;
  return blocks.join("\n").split(target).join(`<a class="button" href="${escapeHtml(appUrl)}"`);
}
