/**
 * Composes the home page from its rendered markdown: the hero, then one block
 * per h2 section. The sections are styled by position (how it works, who it is
 * for, what it cannot tell you, try it), so the content file keeps its order.
 */
import { escapeHtml } from "./figure";
import { MEMBER_STAGES, portraitSvg } from "./portraits";

const SECTION_COUNT = 4;

function headingId(chunk: string): string {
  const match = /<h2 id="([^"]+)"/.exec(chunk);
  if (!match) throw new Error("landing/content/home.md: a section has no h2 heading");
  return match[1];
}

function section(chunk: string, className: string, inner: string = chunk): string {
  return `<section class="section ${className}" aria-labelledby="${headingId(chunk)}"><div class="wrap">\n${inner}\n</div></section>`;
}

/** Puts the i-th portrait into the i-th item of the first ordered list. */
function withPortraits(chunk: string): string {
  const start = chunk.indexOf("<ol>");
  const end = chunk.indexOf("</ol>", start);
  if (start === -1 || end === -1) {
    throw new Error("landing/content/home.md: the first section has no ordered list");
  }
  const list = chunk.slice(start, end);
  const items = list.split("<li>").length - 1;
  if (items !== MEMBER_STAGES.length) {
    throw new Error(
      `landing/content/home.md: the list has ${items} items, expected ${MEMBER_STAGES.length}`,
    );
  }
  let index = 0;
  const decorated = list
    .replace(/<li>/g, () => {
      const svg = portraitSvg(MEMBER_STAGES[index], `list-${index}`);
      index += 1;
      return `<li class="member"><span class="member-portrait">${svg}</span><div class="member-text">`;
    })
    .replace(/<\/li>/g, "</div></li>");
  return chunk.slice(0, start) + decorated + chunk.slice(end);
}

/** Three h3 groups become three cards. */
function withCards(chunk: string): string {
  const parts = chunk.split(/(?=<h3 id=")/);
  const cards = parts.slice(1);
  if (cards.length !== 3) {
    throw new Error(`landing/content/home.md: expected 3 h3 groups, found ${cards.length}`);
  }
  const body = cards.map((c) => `<div class="card">\n${c.trim()}\n</div>`).join("\n");
  return `${parts[0].trim()}\n<div class="cards">\n${body}\n</div>`;
}

/** The main-area HTML of the home page. */
export function composeHome(html: string, appUrl: string): string {
  const [hero, ...sections] = html.split(/(?=<h2 id=")/);
  if (sections.length !== SECTION_COUNT) {
    throw new Error(
      `landing/content/home.md: expected ${SECTION_COUNT} h2 sections, found ${sections.length}`,
    );
  }
  const row = MEMBER_STAGES.map((stage, i) => portraitSvg(stage, `hero-${i}`)).join("");
  const blocks = [
    `<section class="hero"><div class="wrap">\n<div class="hero-text">\n${hero.trim()}\n</div>\n<div class="portrait-row" aria-hidden="true">${row}</div>\n</div></section>`,
    section(sections[0], "section-how", withPortraits(sections[0])),
    section(sections[1], "section-who", withCards(sections[1])),
    section(sections[2], "section-limits panel-limits"),
    section(sections[3], "section-try"),
  ];
  // Links to the app are the call to action: style them as buttons.
  const target = `<a href="${escapeHtml(appUrl)}"`;
  return blocks.join("\n").split(target).join(`<a class="button" href="${escapeHtml(appUrl)}"`);
}
