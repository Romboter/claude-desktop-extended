#!/usr/bin/env node
// settings-panel anchor test: runs extensions/settings-panel/page.js against the claude-desktop-extra
// nav fixtures (built from a verbatim capture of the real Settings modal) in headless Chrome.
// Usage: node tests/settings-dom.test.mjs [--chromium PATH]
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PAGE_JS = readFileSync(join(ROOT, "extensions/settings-panel/page.js"), "utf8");
const PAGE_CSS = readFileSync(join(ROOT, "extensions/settings-panel/page.css"), "utf8");
const argv = process.argv.slice(2);
const CHROME = argv.includes("--chromium") ? argv[argv.indexOf("--chromium") + 1]
  : ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"].find((p) => { try { readFileSync(p); return true; } catch { return false; } });
if (!CHROME) { console.error("no chrome found; pass --chromium PATH"); process.exit(2); }

const ROW_BASE = "flex h-control w-full items-center gap-sm rounded px-sm text-left text-body transition-colors cursor-pointer";
const ROW_OFF = "text-secondary hover:bg-fill-ghost-hover hover:text-primary";
const ROW_ON = "bg-alpha-2 font-medium text-primary";
const HDR_CLS = "px-sm pt-md text-caption text-muted";
const LIST_CLS = "flex flex-col gap-px";
const LABEL_CLS = "min-w-0 flex-1 truncate";
// The icon is an Anthropicons ICON-FONT span: a 1em flex box at font-size 20px
// whose text is a private-use ligature character. NOT an <svg>, NOT an <img>.
const ICON_STYLE = "font-family: var(--font-anthropicons, Anthropicons-Variable); " +
  "font-feature-settings: &quot;liga&quot; 0; font-optical-sizing: auto; line-height: 1; " +
  "width: 1em; height: 1em; display: flex; align-items: center; justify-content: center; " +
  "flex-shrink: 0; user-select: none; font-size: 20px; font-weight: 433.3;";

let pua = 0xe000;
function icon(cls) {
  return `<span data-cds="Icon" class="${cls || "shrink-0 text-secondary"}" aria-hidden="true" ` +
    `style="${ICON_STYLE}">&#x${(pua++).toString(16).toUpperCase()};</span>`;
}

const slug = (s) => s.replace(/\W+/g, "-").toLowerCase();

// `noTestId` reproduces the rows upstream leaves untagged - the whole desktop-only
// group is like that on the live nav, which is why the test ids may locate the nav
// but must never be used to enumerate its rows.
function item(label, opts = {}) {
  const cls = ROW_BASE + " " + (opts.selected ? ROW_ON : ROW_OFF) + (opts.badge ? " opacity-60" : "");
  const cur = opts.selected && opts.attr ? ' aria-current="page"' : "";
  const key = opts.key || slug(label);
  const testid = opts.noTestId ? "" : ` data-testid="${key}-settings"`;
  return `<li${testid}><button type="button" id="row-${key}"${cur} ` +
    `class="${cls}">${icon()}<span class="${LABEL_CLS}">${label}</span></button></li>`;
}

// A group is a header div and a list, as PLAIN SIBLINGS. There is no wrapper
// element around them - that is the fact the injection got wrong.
function group(header, items) {
  return `<div class="${HDR_CLS}">${header}</div>
      <ul class="${LIST_CLS}">${items.join("")}</ul>`;
}

// `nested` is the pane as Anthropic ships it now (captured from a live v2.9939.4
// install): the scrolling body is no longer a direct child of the pane. Between
// them sit a `display: contents` wrapper and a flex column, so a search that only
// looks at the pane's children finds no scroller and hides the WHOLE pane -
// header, close button and solid background included.
//
// `nested === "grid"` is the v19.28495.1 shape (live capture 2026-12-17): the
// dialog is a CSS grid, the header row with the close button is its own grid
// item, and the content pane sits under a `display: contents` wrapper whose box
// measures 0x0 - so the header row looked like the biggest sibling of the nav.
function dialog(navInner, nested) {
  if (nested === "grid" || nested === "deepgrid") {
    const body = `<div id="panebody" class="panebody">upstream settings sections</div>`;
    const col = nested === "deepgrid" ? `<div class="wrapcol"><div class="wrapcol">${body}</div></div>` : `<div class="wrapcol">${body}</div>`;
    return `
<div role="dialog" tabindex="-1" data-cds="Dialog" class="dialog dialog-grid" aria-labelledby="ttl">
  <div class="contents">
    <nav aria-label="Settings" class="navcol grid-nav">
      <h2 id="ttl" class="sr-only">Settings</h2>
      <div class="contents">
        <div class="shrink-0 px-md pt-md"><input type="text" data-settings-search="" role="combobox" placeholder="Search" aria-label="Search settings"></div>
        <div id="navbox" class="navbox">${navInner}</div>
      </div>
    </nav>
    <div id="toprow" class="grid-top"><div>Settings</div><button type="button" id="close-btn">close</button></div>
    <div class="contents"><span style="display: none"></span>
      <div id="pane" class="pane grid-pane">
        <div class="subhead"></div>
        <div class="contents">${col}</div>
      </div>
    </div>
  </div>
</div>`;
  }
  const paneInner = nested
    ? `<div class="panehead"><button type="button" id="close-btn">close</button></div>
    <div class="subhead"></div>
    <div class="contents"><div class="wrapcol"><div id="panebody" class="panebody">upstream settings sections</div></div></div>`
    : `<div class="panehead"><button type="button" id="close-btn">close</button></div>
    <div id="panebody" class="panebody">upstream settings sections</div>`;
  return `
<div role="dialog" tabindex="-1" data-cds="Dialog" class="dialog" aria-labelledby="ttl">
  <nav aria-label="Settings" class="navcol">
    <h2 id="ttl" class="sr-only">Settings</h2>
    <div class="shrink-0 px-md pt-md"><input type="text" data-settings-search="" role="combobox" placeholder="Search" aria-label="Search settings"></div>
    <div id="navbox" class="navbox">${navInner}</div>
  </nav>
  <div id="pane" class="pane">
    ${paneInner}
  </div>
</div>`;
}

// Scenario 1-3: the real shape. `attr` puts aria-current="page" on the selected
// button as the capture does; without it only the class swap is left, which is
// the harder path. `ambiguous` makes a second row deviate from the shared class
// shape, so no selected row can be identified at all.
const FIXTURE_REAL = (attr, ambiguous, nested) => dialog(`
      ${group("Settings", [
        item("General", { selected: true, attr }),
        item("Account", { badge: ambiguous }),
        item("Usage"),
        item("Capabilities"),
        item("Claude Code", { key: "claude-code" }),
        item("Cowork")
      ])}
      ${group("Desktop app", [
        item("General", { key: "desktop-general" }),
        item("Extensions"),
        item("Developer")
      ])}
      ${group("Customize", [item("Skills")])}
      <div class="${HDR_CLS}">Example Org</div>
      <a id="row-org" href="/admin-settings/organization" class="orglink">${icon()}<span class="${LABEL_CLS}">Organization</span>${icon("text-muted")}</a>`, nested);

// Scenario 4: real rows and real lists, but no group header text we know. There
// is nothing to insert next to, so our rows are appended to the LAST list behind
// a divider - and a divider inside a <ul> has to be an <li>.
const FIXTURE_NO_HEADERS = dialog(`
      <ul class="${LIST_CLS}">${[
        item("General", { selected: true, attr: true }),
        item("Account"),
        item("Usage"),
        item("Cowork")
      ].join("")}</ul>
      <ul class="${LIST_CLS}">${[item("Extensions"), item("Developer")].join("")}</ul>`);

// Scenarios 6-7: the very same shape with the interface in Spanish. The nav is a
// remote SPA and it is translated; nothing but the data-testid attributes and the
// nesting survives a language change, so these two fixtures are what proves the
// injection does not depend on English.
//
// The rows that keep an English word do so for a reason: "General" is spelled the
// same in Spanish, and "Cowork", "Claude Code" and "Plugins" are product names the
// SPA leaves untranslated. That is exactly the handful of accidental matches a
// Spanish session reported, and it is why the label path finds a nav of four rows
// there instead of eleven.
//
// `withTestIds` false is the same nav on a build that carries no test ids: the
// label path is then the only way in, and the anchor has to be found by structure.
const FIXTURE_ES = (withTestIds) => {
  const es = (label, opts = {}) => item(label, Object.assign({ noTestId: !withTestIds }, opts));
  return dialog(`
      ${group("Ajustes", [
        es("General", { selected: true, attr: true }),
        es("Cuenta", { key: "account" }),
        es("Uso", { key: "usage" }),
        es("Capacidades", { key: "capabilities" }),
        es("Claude Code", { key: "claude-code" }),
        es("Cowork", { key: "cowork" })
      ])}
      ${group("Aplicación de escritorio", [
        // Upstream tags no row of its desktop-only group, in any language.
        item("General", { key: "desktop-general", noTestId: true }),
        item("Extensiones", { key: "extensions", noTestId: true }),
        item("Desarrollador", { key: "developer", noTestId: true })
      ])}
      ${group("Personalizar", [
        es("Habilidades", { key: "skills" }),
        es("Plugins", { key: "plugins" })
      ])}
      <div class="${HDR_CLS}">Organización de ejemplo</div>
      <a id="row-org" href="/admin-settings/organization" class="orglink">${icon()}<span class="${LABEL_CLS}">Organización</span>${icon("text-muted")}</a>`);
};

// Scenario 5: exotic - one flat list of bare links, no lists, no group headers
// and no icon of any kind. Every degradation at once: a fabricated <div> header
// in the nav container, a label appended as a text node, a link clone made
// focusable by hand, and no glyph.
const FIXTURE_BARE = dialog(`
      <a class="nvi" href="#">General</a>
      <a class="nvi" href="#">Account</a>
      <a class="nvi" href="#">Privacy</a>
      <a class="nvi" href="#">Notifications</a>`);

// --- the in-page test driver ----------------------------------------------

// Runs after the installer. Everything it checks is observable DOM state, so a
// failure names a real regression a user would see.
// Live layout seen on claude.ai 2026-12-20: <ul> lists alternating with empty divider divs, no group headers.
const DIV_CLS = "border-t border-alpha-2 mx-sm";
const FIXTURE_DIVIDERS = dialog(`
      <ul class="${LIST_CLS}">${[item("Account", { selected: true, attr: true }), item("Billing"), item("Usage")].join("")}</ul>
      <div class="${DIV_CLS}"></div>
      <ul class="${LIST_CLS}">${["Appearance", "Your Claude", "Capabilities", "Notifications", "Privacy", "Wellbeing"].map((t) => item(t)).join("")}</ul>
      <div class="${DIV_CLS}"></div>
      <ul class="${LIST_CLS}">${[item("Plugins"), item("Code")].join("")}</ul>
      <div class="${DIV_CLS}"></div>
      <ul class="${LIST_CLS}">${item("Desktop app")}</ul>`);


const DRIVER = String.raw`
(async function () {
  var out = [];
  var ok = function (c, m) { out.push((c ? "PASS " : "FAIL ") + m); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.__calls = [];
  var added = false, removedSide = false;
  window.cdx = { invoke: function (ext, ch) {
    window.__calls.push([].slice.call(arguments, 1));
    if (ch === "install") added = true;
    if (ch === "uninstall") removedSide = true;
    if (ch === "changelog") return Promise.resolve("# Changelog\n\n## 2.0\n\n- added <b>x</b>\n  and more\n\nA note.");
    if (ch === "preview" && window.__fail) return Promise.reject(new Error("boom"));
    if (ch === "preview" && /grows/.test(arguments[2])) return Promise.resolve({ id: "g1", name: "grows", installed: "1", newKinds: ["main"], newRisky: ["main"], risky: true, kinds: ["main"], sha256: "ab", source: "x" });
    if (ch === "preview") return Promise.resolve({ id: "s1", name: "shelf", risky: true, kinds: ["page"] });
    if (ch === "catalog") return Promise.resolve([{ name: "linked", version: "1", repository: "https://x/r", info: "https://x/h" }, { name: "grows", version: "2", installed: "1", url: "https://x/grows.zip" }, { name: "shelf", url: "https://x/shelf.zip", sha256: "ab", changelog: "notes",  version: "1", description: "short", details: "the whole story" }, { name: "gone", version: "1", deprecated: "x" }, { name: "kept", version: "1", deprecated: "x", installed: "1" }]);
    if (ch !== "list") return Promise.resolve({ restart: false });
    return Promise.resolve({ restartPending: true, extensions: (added ? [{ name: "shelf", version: "1", description: "short", tags: [], authors: [], origin: "user", enabled: true, state: "ok", apply: "live", kinds: ["page"], settings: [], values: {} }] : []).concat(removedSide ? [] : [{ name: "side", version: "1", tags: [], authors: [], origin: "user", hasData: true, enabled: false, state: "disabled", apply: "live", kinds: ["page"], settings: [], values: {} }]).concat([
      { name: "grows", version: "1", tags: [], authors: [], origin: "user", enabled: true, state: "ok", apply: "live", kinds: ["page"], settings: [], values: {} },
      { name: "waits", tags: [], authors: [], origin: "user", needsApproval: true, enabled: true, state: "blocked", apply: "restart", kinds: ["main"], settings: [], values: {} },
      { name: "hello", version: "1", description: "says hello", details: "Long <img src=x> story", deprecated: "Use <b>world</b>", core: false, enabled: true, state: "ok", apply: "restart", kinds: ["page"], settings: [{ key: "n", type: "number", label: "Count", default: 2, display: "compact" }, { key: "wait", type: "number", label: "Wait", display: "minutes", enabledWhen: { key: "n", equals: 100000 } }, { key: "age", type: "number", label: "Age", display: "hours", enabledWhen: { key: "n", equals: 1 } }, { key: "notes", type: "textarea", label: "Notes" }, { key: "where", type: "choice", label: "Count scope", with: "n", choices: ["here", "there"] }, { key: "lvl", type: "number", slider: true, label: "Level", min: 0, max: 0.9, step: 0.05, display: "percent" }], values: { lvl: 0.2, n: 100000, wait: 4320, age: 25, notes: "a\nb" }, tags: ["Chat"], authors: ["Ann"], favorite: false },
      { name: "bad", tags: [], authors: [], enabled: true, state: "failed", error: "no match", apply: "restart", kinds: ["patches"], settings: [], values: {} },
      { name: "alerts", tags: ["Appearance"], authors: [], favorite: true, enabled: false, state: "disabled", apply: "live", kinds: ["page"], settings: [{ key: "icons", type: "switch", label: "Show icons" }], values: {} },
      { name: "panel", repository: "https://x/p", tags: [], authors: [], core: true, enabled: true, state: "ok", apply: "restart", kinds: ["page"], settings: [], values: {} }
    ]) });
  } };
  await sleep(500);
  ok(!!document.querySelector(".cdbx-group"), "our group was inserted");
  var item = document.querySelector(".cdbx-item");
  ok(!!item, "our row exists");
  var hdr = document.querySelector(".cdbx-navhdr");
  ok(!hdr || hdr.tagName === "DIV", "group header is a div sibling");
  if (document.querySelector("[data-fixture=dividers]") || true) { var hdrs = document.querySelectorAll(".cdbx-navhdr"); if (hdrs.length && hdrs[0].className.indexOf("border-t") >= 0) ok(hdrs[0].children.length === 0 && !hdrs[0].textContent.trim(), "divider group header is an empty divider"); }
  var list = document.querySelector(".cdbx-navlist");
  ok(!list || list.tagName === "UL", "our list is a ul");
  if (item) {
    (item.querySelector("button,a,[role=button]") || item).click();
    await sleep(300);
    var panel = document.querySelector(".cdbx-panel");
    ok(!!panel, "panel mounted after click");
    ok(panel && /hello/.test(panel.textContent) && /not working/.test(panel.textContent), "panel lists extensions and flags failed ones");
    ok(panel && /Restart Claude/.test(panel.textContent), "restart banner shown when a restart is pending");
    ok(panel && panel.querySelectorAll("button[role=switch]").length >= 3, "every extension has a switch");
    ok(panel && !/Count/.test(panel.textContent) && !panel.querySelector(".cdx-set"), "settings stay hidden until a row is opened");
    var cards = panel ? [].slice.call(panel.querySelectorAll(".cdx-lrow")) : [];
    ok(cards.filter(function (c) { return !c.classList.contains("cdx-req"); }).length === 8, "one list holds installed and not yet installed");
    ok(/^bad/.test(cards[0].textContent) && /^grows/.test(cards[1].textContent) && /^waits/.test(cards[2].textContent) && /^alerts/.test(cards[3].textContent), "problems and updates sort first, then favorites");
    var helloCard = cards.filter(function (c) { return /says hello/.test(c.textContent); })[0];
    if (helloCard) { helloCard.click(); await sleep(150); }
    var modal = panel.querySelector(".cdx-crumb") ? panel : null;
    ok(modal && /Count/.test(modal.textContent) && /by Ann/.test(modal.textContent) && !/user installed|Chat/.test(modal.textContent), "row opens a page with settings and author, without the tag line");
    ok(modal && modal.querySelector(".cdx-pdesc").textContent === "Long <img src=x> story" && !modal.querySelector("img"), "detail page shows details as plain text");
    var side = modal && modal.querySelector('select[aria-label="Count scope"]');
    ok(side && side.closest(".cdx-set").querySelector('input[aria-label="Count"]') && modal.querySelectorAll(".cdx-set").length === 5, "a setting with \"with\" shares that setting's row");
    ok(modal && /Deprecated/.test(modal.textContent) && /Use <b>world<\/b>/.test(modal.textContent), "detail page says why it is deprecated, as plain text");
    var ta = modal && modal.querySelector("textarea");
    ok(ta && ta.value === "a\nb", "textarea setting renders its multi-line value");
    if (ta) { ta.value = "x\ny"; ta.dispatchEvent(new Event("change", { bubbles: true })); await sleep(150); ok(window.__calls.some(function (c) { return c[0] === "setOption" && c[1] === "hello" && c[2] === "notes" && c[3] === "x\ny"; }), "textarea change calls setOption with the full text"); }
    var field = function (name) { return modal.querySelector('input[aria-label="' + name + '"]'); };
    var shown = function (name) { var o = field(name) && field(name).parentNode.querySelector("output"); return o ? o.textContent : null; };
    var typed = function (name, value) { field(name).value = value; field(name).dispatchEvent(new Event("input", { bubbles: true })); return shown(name); };
    var read = [shown("Count"), shown("Wait"), shown("Age"), shown("Level")].join("|");
    ok(read === "100k|3 days|1 day 1 hr|20%", "number settings read in their display format: " + read);
    read = [typed("Count", "1250000"), typed("Count", "950"), typed("Count", ""), typed("Wait", "90"), typed("Wait", "0"), typed("Age", "3")].join("|");
    ok(read === "1.25M|||1 hr 30 min||", "and follow the typing, saying nothing when it would only repeat the field: " + read);
    var age = field("Age"), wait = field("Wait");
    ok(age && age.disabled && age.closest(".cdx-set").classList.contains("cdx-unused") && !wait.disabled && !wait.closest(".cdx-unused"), "a setting whose enabledWhen does not hold is dimmed and disabled");
    typed("Wait", "10079");
    var box = wait.getBoundingClientRect(), said = wait.parentNode.querySelector("output").getBoundingClientRect();
    ok(Math.round(box.width) === 150 && said.right <= box.left, "the readout sits left of a full-width field: " + Math.round(box.width));
    var rng = document.querySelector('input[type="range"][aria-label="Level"]');
    if (rng) { window.__calls.length = 0; rng.value = "0.5"; rng.dispatchEvent(new Event("input", { bubbles: true })); await sleep(50); }
    ok(rng && rng.isConnected && window.__calls.some(function (c) { return c[0] === "setOption" && c[2] === "lvl" && c[3] === 0.5; }), "a slider saves while dragged, without a redraw");
    ok(rng && rng.parentNode.textContent === "50%", "and its readout follows in the same format");
    var star = modal && modal.querySelector('button[aria-label^="Favorite"]');
    if (star) { star.click(); await sleep(150); ok(window.__calls.some(function (c) { return c[0] === "setFavorite" && c[1] === "hello" && c[2] === true; }), "star button calls setFavorite"); }
    var closeB = panel.querySelector(".cdx-crumb");
    if (closeB) { closeB.click(); await sleep(100); }
    ok(!panel.querySelector(".cdx-crumb"), "breadcrumb returns to the list");
    var tagSel = panel && panel.querySelector('select[aria-label="Tag"]');
    if (tagSel) { tagSel.value = "Chat"; tagSel.dispatchEvent(new Event("change")); await sleep(50); ok(panel.querySelectorAll(".cdx-lrow:not(.cdx-req)").length === 1, "tag filter narrows the grid"); tagSel.value = ""; tagSel.dispatchEvent(new Event("change")); await sleep(50); }
    var search = panel && panel.querySelector("input.cdx-search");
    if (search) { search.value = "zzzz"; search.dispatchEvent(new Event("input")); }
    ok(panel && /No extensions match/.test(panel.textContent), "search filters the grid");
    if (search) { search.value = ""; search.dispatchEvent(new Event("input")); }
    var sws = panel ? panel.querySelectorAll("button[role=switch]") : [];
    var req = panel.querySelector(".cdx-req"), lock = req && req.querySelector("[role=switch]");
    ok(/Required/.test(panel.textContent) && lock && lock.disabled && lock.getAttribute("aria-checked") === "true" && !req.querySelector(".cdx-star"), "a required extension has a locked switch and no star");
    ok(req.querySelector('[aria-label="View source of panel"]'), "a required extension links to its source");
    req.click(); await sleep(100);
    ok(panel.querySelector(".cdx-crumb") && !panel.querySelector('[aria-label="Changelog of panel"]') && panel.querySelector('[role=switch]').disabled, "its page opens, with no changelog button when it has none");
    panel.querySelector(".cdx-crumb").click(); await sleep(100);
    var offSw = Array.prototype.filter.call(sws, function (b) { return b.getAttribute("aria-label") === "alerts"; })[0];
    if (offSw) { offSw.click(); await sleep(200); ok(window.__calls.some(function (c) { return c[0] === "setEnabled" && c[1] === "alerts" && c[2] === true; }), "clicking a switch calls setEnabled with the new state"); }
    var show = panel.querySelector('select[aria-label="Show"]');
    show.value = "off"; show.dispatchEvent(new Event("change")); await sleep(50);
    var names = [].map.call(panel.querySelectorAll(".cdx-lrow:not(.cdx-req) .cdx-name"), function (n) { return n.textContent; }).sort().join();
    ok(/linked/.test(names) && /shelf/.test(names) && /side/.test(names) && !/hello|gone|kept/.test(names), "Disabled includes what is not downloaded yet");
    show = panel.querySelector('select[aria-label="Show"]'); show.value = "all"; show.dispatchEvent(new Event("change")); await sleep(50);
    ok(!Array.prototype.some.call(panel.querySelectorAll("button"), function (b) { return /^(Install|Remove)$/.test(b.textContent); }), "rows have a switch, no Install or Remove");
    var src = panel.querySelector('button[aria-label="View source of linked"]');
    if (src) src.click();
    ok(window.__calls.some(function (c) { return c[0] === "openSource" && c[1] === "linked"; }), "a Browse row links to its source");
    var st = panel.querySelector('[data-fav="shelf"]');
    ok(st && st.getAttribute("aria-pressed") === "false" && getComputedStyle(st).opacity === "0", "the star is hidden until hover");
    window.__calls.length = 0; st.click(); await sleep(150);
    st = panel.querySelector('[data-fav="shelf"]');
    ok(window.__calls.some(function (c) { return c[0] === "setFavorite" && c[1] === "shelf" && c[2] === true; }) && st.getAttribute("aria-pressed") === "true" && !panel.querySelector(".cdx-crumb"), "clicking the star favorites without opening the row, downloaded or not");
    window.__calls.length = 0; st.click(); await sleep(150);
    ok(window.__calls.some(function (c) { return c[0] === "setFavorite" && c[1] === "shelf" && c[2] === false; }), "clicking it again removes the favorite");
    var info = panel.querySelector('[aria-label="More info about linked"]');
    ok(info && info.nextElementSibling.getAttribute("aria-label") === "View source of linked" && !panel.querySelector('[aria-label="More info about shelf"]'), "More info sits left of the source link, only when there is one");
    window.__calls.length = 0; if (info) info.click(); await sleep(50);
    ok(window.__calls.some(function (c) { return c[0] === "openInfo" && c[1] === "linked"; }), "More info opens the info");
    var shelfRow = panel.querySelector('[data-get="shelf"]').closest(".cdx-lrow");
    ok(shelfRow.querySelector(".cdx-src").nextElementSibling.getAttribute("role") === "switch", "the source column sits beside the switch on every row");
    shelfRow.click(); await sleep(100);
    ok(/the whole story/.test(panel.textContent) && /Turn it on to see its settings/.test(panel.textContent), "a row that is not downloaded opens its page too");
    var lg = panel.querySelector('[aria-label="Changelog of shelf"]'); if (lg) lg.click(); await sleep(100);
    var body = panel.querySelector(".cdx-log");
    ok(body && body.querySelector("h2").textContent === "2.0" && body.querySelector("li").textContent === "added <b>x</b> and more" && !body.querySelector("b"), "the changelog page shows versions and bullets as text");
    var back = panel.querySelectorAll(".cdx-crumbs .cdx-crumb")[1]; if (back) back.click(); await sleep(100);
    ok(/the whole story/.test(panel.textContent) && !panel.querySelector(".cdx-log"), "the extension name in the breadcrumb goes back");
    panel.querySelector(".cdx-crumb").click(); await sleep(100);
    var approve = Array.prototype.filter.call(panel.querySelectorAll("button"), function (b) { return b.textContent === "Approve all"; })[0];
    if (approve) { approve.click(); await sleep(150); }
    ok(window.__calls.some(function (c) { return c[0] === "setEnabled" && c[1] === "waits" && c[2] === true && c[3] === true; }), "Approve all approves the waiting extensions");
    var inst = panel.querySelector('[data-get="shelf"]');
    ok(/can run code inside Claude/.test(panel.textContent), "the list says once that extensions run code");
    window.__calls.length = 0; inst.click(); await sleep(300);
    var did = window.__calls.map(function (c) { return c[0]; }).filter(function (c) { return /^(preview|install|setEnabled)$/.test(c); }).join();
    ok(did === "preview,install,setEnabled" && panel.querySelector('[data-get="shelf"][aria-checked="true"]'), "switching on downloads, installs and enables");
    ok(panel.lastElementChild.classList.contains("cdx-restart"), "the restart bar is last, so it never pushes rows down");
    added = false; panel.querySelector('[role=switch][aria-label="alerts"]').click(); await sleep(200);
    window.__fail = true;
    panel.querySelector('[data-get="shelf"]').click(); await sleep(200);
    ok(/boom/.test(panel.querySelector(".cdx-failed").textContent) && panel.querySelector('[data-get="shelf"][aria-checked="false"]'), "a failed download stays on its row, switch off");
    window.__fail = false; window.__calls.length = 0; panel.querySelector('[aria-label="Update grows"]').click(); await sleep(200);
    ok(panel.querySelector(".cdx-pv") && !window.__calls.some(function (c) { return c[0] === "install"; }), "an update that gains abilities asks before installing");
    var addB = Array.prototype.filter.call(panel.querySelectorAll("button"), function (b) { return b.textContent === "Add extensions"; })[0];
    addB.click(); await sleep(100);
    ok(panel.querySelector('input[aria-label="Extension to install"]') && panel.querySelector('[role=switch][aria-label="Trust my extensions folder"]') && !panel.querySelector('[role=switch][aria-label="alerts"]'), "Add extensions is its own page");
    var rm = panel.querySelector('[data-rm="side"]'); if (rm) rm.click(); await sleep(50);
    var box = panel.querySelector(".cdx-confirm input[type=checkbox]");
    ok(box && !box.checked, "removing a source offers to delete its data, unticked");
    window.__calls.length = 0; var yes = panel.querySelector(".cdx-confirm .cdx-danger"); if (yes) yes.click(); await sleep(150);
    ok(window.__calls.some(function (c) { return c[0] === "uninstall" && c[1] === "side" && c[2] === false; }), "removing keeps the data by default");
    panel.querySelector(".cdx-crumb").click(); await sleep(100);
    var ours = document.querySelectorAll(".cdbx-item");
    ok(ours.length === 2 && /Extensions/.test(ours[0].textContent) && /Extra page/.test(ours[1].textContent), "an extra nav entry follows Extensions");
    ok(ours[0] && ours[0].querySelector(".cdx-badge") && ours[1] && !ours[1].querySelector(".cdx-badge"), "only Extensions carries the badge");
    if (ours[1]) { (ours[1].querySelector("button,a,[role=button]") || ours[1]).click(); await sleep(200); ok(document.querySelectorAll(".cdbx-panel").length === 1 && document.querySelector(".cdbx-panel").textContent === "extra page body", "it renders its own page"); (ours[0].querySelector("button,a,[role=button]") || ours[0]).click(); await sleep(300); panel = document.querySelector(".cdbx-panel"); ok(panel && /Extensions/.test(panel.querySelector("h1").textContent), "and Extensions comes back"); }
    var rows = document.querySelectorAll("[role=dialog] nav li button");
    var other = Array.prototype.filter.call(rows, function (b) { return !b.closest(".cdbx-item"); })[0];
    if (other) { other.click(); await sleep(200); ok(!document.querySelector(".cdbx-panel"), "clicking an upstream row removes the panel"); }
  }
  var pre = document.createElement("pre");
  pre.textContent = "CDB-BEGIN\n" + out.join("\n") + "\nCDB-END";
  document.body.appendChild(pre);
})();
`;

// registered before the installer, as page scripts are before Settings can be opened
const NAV_PAGE = 'window.__cdxNavPages = [{ kind: "extra", label: "Extra page", icon: [["path", { d: "M4 4h16v16H4z" }, {}]], render: function (panel) { panel.textContent = "extra page body"; } }];';
function page(fixture) {
  return "<!doctype html><meta charset=utf-8><style>" + PAGE_CSS + "</style><body>" + fixture +
    "<script>" + NAV_PAGE + "</script><script>" + PAGE_JS.replace(/<\/script>/g, "<\\/script>") + "</script><script>" + DRIVER + "</script></body>";
}
const scenarios = [["real", FIXTURE_REAL(true, false)], ["real-classonly", FIXTURE_REAL(false, false)], ["real-nested", FIXTURE_REAL(true, false, true)],
  ["real-grid", FIXTURE_REAL(true, false, "grid")], ["real-deepgrid", FIXTURE_REAL(true, false, "deepgrid")], ["es-testid", FIXTURE_ES(true)],
  ["no-headers", FIXTURE_NO_HEADERS], ["dividers", FIXTURE_DIVIDERS]];
const dir = mkdtempSync(join(tmpdir(), "cdx-settings-"));
if (argv.includes("--keep")) console.log("files in", dir);
let fail = 0;
for (const [name, fixture] of scenarios) {
  const file = join(dir, name + ".html");
  writeFileSync(file, page(fixture), "utf8");
  let dump = "";
  try {
    dump = execFileSync(CHROME, ["--headless", "--disable-gpu", "--no-sandbox", "--window-size=1000,700", "--virtual-time-budget=8000", "--dump-dom", "file:///" + file.replace(/\\/g, "/")],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) { console.error("[" + name + "] chrome failed: " + e.message); fail++; continue; }
  if (argv.includes("--debug")) console.log(name, "dump bytes", dump.length);
  const m = dump.match(/CDB-BEGIN\r?\n([\s\S]*?)\r?\nCDB-END/);
  if (!m) { console.error("[" + name + "] no result: the page script or driver threw"); fail++; continue; }
  const lines = m[1].split(/\r?\n/).filter(Boolean);
  const bad = lines.filter((l) => l.startsWith("FAIL"));
  fail += bad.length;
  console.log("[" + name + "] " + (lines.length - bad.length) + "/" + lines.length + (bad.length ? "  " + bad.join("; ") : ""));
}
process.exit(fail ? 1 : 0);
