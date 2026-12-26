#!/usr/bin/env node
// Themes page test: settings-panel page.js plus themes page.js in headless Chrome with a fake bridge.
// Usage: node tests/themes-dom.test.mjs [--chromium PATH] [--shot DIR]
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(ROOT, "extensions", f), "utf8");
const argv = process.argv.slice(2);
const arg = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
const CHROME = arg("--chromium") || ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/chromium", "/usr/bin/google-chrome"]
  .find((p) => { try { readFileSync(p); return true; } catch { return false; } });
if (!CHROME) { console.error("no chrome found; pass --chromium PATH"); process.exit(2); }

const row = (t, on) => `<li><button type="button" ${on ? 'aria-current="page" ' : ""}class="navrow ${on ? "on" : "off"}"><span class="lbl truncate">${t}</span></button></li>`;
const FIXTURE = `<div role="dialog" class="dialog"><nav aria-label="Settings" class="navcol">
<div class="hdr">Settings</div><ul>${row("General", true)}${row("Account")}${row("Usage")}${row("Capabilities")}</ul>
<div class="hdr">Desktop app</div><ul>${row("Developer")}</ul></nav>
<div class="pane"><div>upstream settings</div></div></div>`;
const STYLE = `body{margin:0;font:14px system-ui;background:#262624;color:#eee}.dialog{display:flex;width:1000px;height:700px}
.navcol{width:200px}.navrow{display:flex;gap:6px;width:100%;background:none;border:0;color:inherit;padding:4px 8px}.on{background:#444}
ul{list-style:none;padding:0;margin:0}.hdr{padding:8px;opacity:.6}.pane{flex:1}`;

const DRIVER = String.raw`
(async function () {
  var out = [];
  var ok = function (c, m) { out.push((c ? "PASS " : "FAIL ") + m); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var calls = window.__calls;
  var called = function () { var a = [].slice.call(arguments); return calls.some(function (c) { return JSON.stringify(c.slice(0, a.length)) === JSON.stringify(a); }); };
  try {
    await sleep(300);
    var navs = [].map.call(document.querySelectorAll(".cdbx-item"), function (n) { return n.textContent.trim(); });
    ok(navs.join() === "Extensions,Themes", "nav shows Themes after Extensions: " + navs.join());
    var item = document.querySelectorAll(".cdbx-item button")[1];
    item.click(); await sleep(300);
    var panel = document.querySelector(".cdbx-panel");
    var $ = function (s) { return panel.querySelector(s); };
    var $$ = function (s) { return [].slice.call(panel.querySelectorAll(s)); };
    var names = function () { return $$(".cdx-tname").map(function (n) { return n.textContent; }).join(); };
    if (window.__shot) return;
    ok(called("sync"), "first render calls sync");
    ok(names() === "Gta Vi,Claude default,Ubuntu,Arch,Nord", "active, default, favorites, then the rest: " + names());
    ok($$('[role="radiogroup"]').length === 1 && $$('[role="radiogroup"] [role="radio"]').length === 5, "one radio group holds every row");
    ok($$('[role="radio"][aria-checked="true"]').length === 1 && $$('[role="radio"]')[0].getAttribute("aria-checked") === "true", "only the active theme is checked");
    ok($$(".cdx-swatches").every(function (s) { return /light and dark/.test(s.getAttribute("aria-label") || ""); }), "each swatch pair has a label");
    ok($$('[role="radio"][tabindex="0"]').length === 1, "the group is one tab stop");
    var tiles = $$(".cdx-swatch");
    ok(tiles.length === 10 && tiles.every(function (t) { return t.querySelectorAll("i").length === 1 && t.querySelectorAll("b").length === 5; }), "every tile has the text line and five dots, Claude default included");
    var box5 = tiles[2].getBoundingClientRect(), dots = [].slice.call(tiles[2].querySelectorAll("b")).map(function (d) { return d.getBoundingClientRect(); });
    ok(dots.every(function (d, i) { return d.width >= 5 && d.left >= box5.left && d.right <= box5.right && (!i || d.left >= dots[i - 1].right); }), "the dots fit the tile without overlapping");
    var tags = $$("select").pop(); tags.focus();
    ok([].every.call(tags.options, function (o) { return o.style.backgroundColor && o.style.color; }), "dropdown options get the page's colors");

    var rows = function () { return $$(".cdx-lrow"); };
    calls.length = 0;
    $$('[role="radio"]')[0].focus();
    $$('[role="radio"]')[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    ok(document.activeElement === $$('[role="radio"]')[1] && !called("apply"), "arrow keys move without applying");

    var nameOf = function (t) { return $$(".cdx-tname").filter(function (n) { return n.textContent === t; })[0]; };
    calls.length = 0; nameOf("Arch").click(); await sleep(100);
    ok($(".cdx-crumb") && !called("apply"), "clicking a name opens details and does not apply");
    ok($$(".cdx-mock").length === 2 && /The Arch look/.test(panel.textContent) && /1\.2\.0/.test(panel.textContent) && /First <b>release<\/b>/.test(panel.textContent) && !$(".cdx-log b"), "details show both mock chats, version and changelog as text");
    ok($('a[aria-label="More info about Arch"]').href === "https://x.test/arch" && !$('a[href^="javascript"]'), "links are https only");
    var escapes = 0, seen = function (e) { if (e.key === "Escape") escapes++; };
    document.addEventListener("keydown", seen);
    calls.length = 0; $('button[aria-label="Preview dark"]').click(); await sleep(100);
    ok(called("preview", "claude/arch", "dark") && !called("apply"), "clicking a tile previews it");
    ok(escapes === 1, "and closes Settings");
    ok($('button[aria-label="Preview light"]'), "both tiles preview");
    document.removeEventListener("keydown", seen);
    document.querySelectorAll(".cdbx-item button")[0].click(); await sleep(300);
    location.hash = "";
    window.__cdxThemesReopen("claude/nord"); await sleep(400);
    ok(location.hash === "#settings", "reopening asks claude.ai for Settings: " + location.hash);
    panel = document.querySelector(".cdbx-panel");
    ok($(".cdx-crumbcur") && $(".cdx-crumbcur").textContent === "Nord", "Cancel brings the same details page back");
    $(".cdx-crumb").click(); await sleep(100);
    nameOf("Arch").click(); await sleep(100);
    $(".cdx-crumb").click(); await sleep(100);

    calls.length = 0; nameOf("Arch").closest(".cdx-lrow").querySelector('[role="radio"]').click(); await sleep(200);
    ok(called("apply", "claude/arch"), "clicking a radio applies");
    ok(names().indexOf("Arch,") === 0, "the applied theme is pinned first: " + names());
    var toast = document.querySelector(".cdbx-toast-on");
    ok(toast && /Back to previous theme/.test(toast.textContent), "a toast offers the previous theme");
    calls.length = 0; toast.querySelector("button").click(); await sleep(200);
    ok(called("back") && names().indexOf("Gta Vi,") === 0, "back() returns to it");

    calls.length = 0; nameOf("Nord").closest(".cdx-lrow").querySelector(".cdx-swatches").click(); await sleep(200);
    ok(called("apply", "claude/nord"), "clicking swatches applies");
    calls.length = 0; $('[aria-label="Claude default"][role="radio"]').click(); await sleep(200);
    ok(called("apply", "") && names().indexOf("Claude default,") === 0, "Claude default applies the empty id");

    var escaped = 0, watch = function (e) { if (e.key === "Escape") escaped++; };
    document.addEventListener("keydown", watch);
    calls.length = 0; $('[aria-label="Preview Nord"]').click(); await sleep(100);
    ok(called("preview", "claude/nord", "", "list") && !called("apply") && escaped === 1 && !$(".cdx-crumb"), "a row's preview button previews in the current mode, without applying or opening");
    ok(!$('[aria-label="Preview Claude default"]'), "Claude default has nothing to preview");
    document.removeEventListener("keydown", watch);
    window.__cdxThemesReopen(""); await sleep(300);
    panel = document.querySelector(".cdbx-panel");
    ok(!$(".cdx-crumb") && $$('[role="radio"]').length === 5, "Cancel from a list preview returns to the list");

    var hold = window.__modeScript, box = document.createElement("div"), other = document.createElement("div");
    box.setAttribute("data-mode", "dark"); other.setAttribute("data-mode", "code"); document.body.append(box, other);
    hold("light");
    ok(box.getAttribute("data-mode") === "light" && other.getAttribute("data-mode") === "code", "a preview holds light/dark attributes only");
    var late = document.createElement("div"); late.setAttribute("data-mode", "dark"); document.body.appendChild(late);
    box.setAttribute("data-mode", "dark"); await sleep(50);
    ok(box.getAttribute("data-mode") === "light" && late.getAttribute("data-mode") === "light", "it stays held when the app rewrites or adds one");
    hold(null); await sleep(50);
    ok(box.getAttribute("data-mode") === "dark" && late.getAttribute("data-mode") === "dark" && other.getAttribute("data-mode") === "code", "and the app's own values come back");
    box.remove(); late.remove(); other.remove();

    var star = $('[data-fav="claude/gta-vi"]');
    ok(getComputedStyle(star).opacity === "0", "the star is hidden until hover");
    calls.length = 0; star.click(); await sleep(200);
    ok(called("favorite", "claude/gta-vi", true) && !$(".cdx-crumb") && $('[data-fav="claude/gta-vi"]').getAttribute("aria-pressed") === "true", "the star favorites without opening");

    var q = $("input.cdx-search");
    q.value = "nord"; q.dispatchEvent(new Event("input"));
    ok(names() === "Nord", "search narrows rows: " + names());
    q.value = "zzzz"; q.dispatchEvent(new Event("input"));
    ok(rows().length === 0 && /No themes match/.test(panel.textContent), "search with no match says so");
    q.value = ""; q.dispatchEvent(new Event("input"));
    var tag = $('select[aria-label="Tag"]'); tag.value = "linux"; tag.dispatchEvent(new Event("change"));
    ok(names() === "Arch,Nord,Ubuntu" || names() === "Ubuntu,Arch,Nord", "tag filter narrows rows: " + names());
    tag.value = ""; tag.dispatchEvent(new Event("change"));
    var show = $('select[aria-label="Show"]'); show.value = "fav"; show.dispatchEvent(new Event("change"));
    ok(names() === "Gta Vi,Ubuntu", "show Favorites: " + names());
    show.value = "all"; show.dispatchEvent(new Event("change"));

    var mode = function (n) { return $('.cdx-modes [aria-label="' + n + '"]'); };
    var pressed = function () { return $$('.cdx-modes [aria-pressed="true"]').map(function (b) { return b.getAttribute("aria-label"); }).join(); };
    ok($$(".cdx-modes button").length === 3 && pressed() === "System", "the mode switcher starts on System: " + pressed());
    mode("Dark").click(); await sleep(50);
    ok(pressed() === "Dark" && JSON.parse(localStorage.getItem("LSS-userThemeMode")).value === "dark", "Dark is stored the way claude.ai stores it");
    ok(JSON.stringify(window.__events) === '[["LSS-userThemeMode","dark"]]' && window.__modes.join() === "dark", "claude.ai and the desktop app are told");
    mode("System").click(); await sleep(50);
    ok(window.__modes.join() === "dark,system" && JSON.parse(localStorage.getItem("LSS-userThemeMode")).value === "auto", "System is auto to claude.ai, system to the app");

    var optBtn = $$("button").filter(function (b) { return b.textContent === "Options"; })[0];
    optBtn.click(); await sleep(100);
    var sel = $('select[aria-label="Backdrop"]');
    ok(sel && [].map.call(sel.options, function (o) { return o.value; }).join() === ",off,aurora", "backdrop offers the theme's own, off and scenes");
    calls.length = 0; sel.value = "off"; sel.dispatchEvent(new Event("change")); await sleep(150);
    ok(called("options", { backdrop: "off" }), "backdrop choice is saved");
    var had = window.__state.scenes, note = function () { var n = $(".cdx-scnote"); return n && !n.hidden ? n.textContent : ""; };
    window.__state.scenes = [{ id: "koi", title: "Koi", mode: "light" }, { id: "aurora", title: "Aurora", mode: "dark" }, { id: "dawn", twin: "dusk", title: "Dawn", mode: "both" }];
    window.__state.options.backdrop = "dusk"; window.__state.backdropHidden = { title: "<b>Aurora</b>", mode: "dark" };
    var reopen = async function () { $(".cdx-crumb").click(); await sleep(50); [].filter.call(panel.querySelectorAll("button"), function (b) { return b.textContent === "Options"; })[0].click(); await sleep(150); sel = $('select[aria-label="Backdrop"]'); };
    await reopen();
    var groups = [].map.call(sel.querySelectorAll("optgroup"), function (g) { return g.label + ":" + [].map.call(g.children, function (o) { return o.value; }).join(); }).join(" | ");
    ok(groups === "Light and dark:dawn | Dark mode only:aurora | Light mode only:koi", "scenes are grouped by the modes they draw: " + groups);
    ok([].map.call(sel.options, function (o) { return o.value; }).join() === ",off,dawn,aurora,koi" && ![].some.call(sel.options, function (o) { return o.disabled || o.hidden; }), "every scene stays choosable");
    ok(sel.value === "dawn", "a saved twin shows as its pair: " + sel.value);
    ok(note() === "<b>Aurora</b> shows only in dark mode, so nothing is drawn right now." && !$(".cdx-scnote b"), "a scene that draws nothing is said to: " + note());
    sel.focus();
    ok([].every.call(sel.querySelectorAll("optgroup"), function (g) { return g.style.backgroundColor && g.style.color; }), "group labels get the popup colors");
    window.__state.backdropHidden = { title: "Koi", mode: "light" }; window.dispatchEvent(new Event("focus")); await sleep(150);
    ok(note() === "Koi shows only in light mode, so nothing is drawn right now.", "and it follows a refetch: " + note());
    delete window.__state.backdropHidden; await reopen();
    ok(note() === "", "no line when it draws");
    window.__state.scenes = had; window.__state.options.backdrop = "off"; await reopen();
    calls.length = 0; $('[role="switch"][aria-label="Animations"]').click(); await sleep(150);
    ok(called("options", { animations: false }) && $('[role="switch"][aria-label="Animations"]').getAttribute("aria-checked") === "false", "animations switch is saved");
    ok($('[role="switch"][aria-label="Frost the message panel"]') && $('[role="switch"][aria-label="Frost the input field"]'), "both frost switches");
    $(".cdx-crumb").click(); await sleep(100);

    window.__state.missing = "claude/gone"; window.__state.active = ""; item.click(); await sleep(300);
    panel = document.querySelector(".cdbx-panel");
    ok(/claude\/gone/.test(panel.textContent), "a missing active theme is named");

    window.__state.missing = null; window.__state.themes = []; window.__state.sources = [{ id: "claude", title: "Claude Extended", installed: null, error: "net::ERR" }];
    item.click(); await sleep(300);
    ok(/You need an internet connection to download themes/.test(panel.textContent), "offline text");
    ok(names() === "Claude default", "Claude default stays available");
    calls.length = 0; $$("button").filter(function (b) { return b.textContent === "Retry"; })[0].click(); await sleep(150);
    ok(called("sync"), "Retry calls sync");

    // ---------- sources, source filter, duplicate names ----------
    var src = function (id, title, extra) { return Object.assign({ id: id, title: title, on: true, installed: "v1", update: false, removable: false, url: "", error: null }, extra); };
    var th = function (id, title) { return Object.assign({}, window.__base, { id: id, title: title, tags: [] }); };
    var S = window.__state;
    Object.assign(S, { active: "", missing: "", favorites: [], sources: [
      src("claude", "Claude Extended"), src("tinted", "tinted-theming", { update: true, url: "https://github.com/tinted-theming/schemes" }),
      src("noctalia", "Noctalia", { on: false, installed: null, url: "https://github.com/noctalia-dev/community-palettes" }),
      src("schemes", "a/schemes", { removable: true, url: "https://github.com/a/schemes" })],
      themes: [th("claude/gruvbox", "Gruvbox"), th("schemes/zed", "Zed"), th("tinted/apple", "Apple"), th("tinted/gruvbox", "Gruvbox")] });
    var open = async function () { document.querySelectorAll(".cdbx-item button")[0].click(); await sleep(300); item.click(); await sleep(300); panel = document.querySelector(".cdbx-panel"); };
    var btn = function (t, root) { return [].slice.call((root || panel).querySelectorAll("button")).filter(function (b) { return b.textContent === t; })[0]; };
    var heads = function () { return $$(".cdx-lgroup").map(function (n) { return n.textContent; }).join(); };
    await open();
    var srcNames = function () { return $$(".cdx-lrow").map(function (r) { var n = r.querySelector(".cdx-tsrc"); return r.querySelector(".cdx-tname").textContent + (n ? "@" + n.textContent : ""); }).join(); };
    ok(srcNames() === "Claude default,Gruvbox@Claude Extended,Gruvbox@tinted-theming,Apple,Zed", "duplicates sort together, ours first, and only they name their source: " + srcNames());
    ok(heads() === "Claude Extended,tinted-theming,a/schemes", "themes are grouped by source: " + heads());
    var filter = $('select[aria-label="Source"]');
    ok([].map.call(filter.options, function (o) { return o.value; }).join() === ",claude,tinted,schemes", "the source filter lists the sources that have themes");
    filter.value = "tinted"; filter.dispatchEvent(new Event("change"));
    ok(srcNames() === "Apple,Gruvbox@tinted-theming" && heads() === "tinted-theming", "the source filter narrows rows: " + srcNames());
    filter.value = ""; filter.dispatchEvent(new Event("change"));

    btn("Sources").click(); await sleep(100);
    var line = function (id) { return $('[data-source="' + id + '"]'); };
    var sw = function (id) { return line(id).querySelector('[role="switch"]'); };
    ok($(".cdx-crumbcur").textContent === "Sources" && !$(".cdx-trow"), "Sources has its own view");
    ok($$('[role="switch"]').length === 4 && sw("claude").getAttribute("aria-checked") === "true" && sw("noctalia").getAttribute("aria-checked") === "false", "one switch per source");
    ok($$("[data-source]").filter(function (r) { return btn("Remove", r); }).map(function (r) { return r.getAttribute("data-source"); }).join() === "schemes", "Remove only on added repos");
    ok(btn("Update", line("tinted")) && !btn("Update", line("claude")), "an Update button where there is one");
    calls.length = 0; btn("Update", line("tinted")).click(); await sleep(150);
    ok(called("update", "tinted") && !btn("Update", line("tinted")), "Update updates that source");
    calls.length = 0; sw("noctalia").click(); await sleep(150);
    ok(called("source", "noctalia", true) && sw("noctalia").getAttribute("aria-checked") === "true", "the switch turns a source on");
    var link = $('input[aria-label="Add a repo or theme link"]');
    link.value = "nope"; link.dispatchEvent(new Event("input")); btn("Add").click(); await sleep(150);
    ok(/^that is not a GitHub repo link/.test(document.querySelector(".cdbx-toast-bad").textContent) && $('input[aria-label="Add a repo or theme link"]').value === "nope", "a refusal is shown and the link kept");
    link = $('input[aria-label="Add a repo or theme link"]'); link.value = "https://github.com/b/more"; link.dispatchEvent(new Event("input"));
    calls.length = 0; btn("Add").click(); await sleep(150);
    ok(called("add", "https://github.com/b/more") && line("more") && $('input[aria-label="Add a repo or theme link"]').value === "", "Add adds the repo and clears the field");
    calls.length = 0; btn("Remove", line("more")).click(); await sleep(150);
    ok(called("removeRepo", "more") && !line("more"), "Remove removes it");

    Object.assign(S.sources[2], { installed: null, error: "fetch failed" });
    S.sources[3].error = "the themes index has no source schemes"; S.sources[3].installed = null;
    await open(); btn("Sources").click(); await sleep(100);
    ok(/You need an internet connection to download themes/.test(line("noctalia").textContent), "offline text beside the switch");
    ok(/no source schemes/.test(line("schemes").textContent) && !/internet/.test(line("schemes").textContent), "other errors are shown as they are");
    S.sources[2].error = null;
    await open();
    ok(/no source schemes/.test(panel.textContent) && !/internet connection/.test(panel.textContent), "the list does not call every error offline");
    S.sources[3].error = null;

    S.active = "tinted/nord"; S.themes = [th("claude/gruvbox", "Gruvbox")];
    await open();
    var gone = $('[role="radio"][aria-checked="true"]');
    ok(gone && gone.getAttribute("data-theme") === "tinted/nord" && /off or removed/.test(gone.closest(".cdx-lrow").textContent), "an applied theme whose source is off still has a checked row");
    calls.length = 0; gone.closest(".cdx-lrow").click(); gone.click(); await sleep(150);
    ok(!called("apply") && !$(".cdx-crumb") && !gone.closest(".cdx-lrow").querySelector("button.cdx-eye"), "which has nothing to apply, open or preview");

    S.active = ""; S.themes = []; for (var i = 0; i < 700; i++) S.themes.push(th((i % 2 ? "tinted/t" : "claude/c") + i, "Theme " + i));
    await open();
    q = $("input.cdx-search"); q.value = "theme 69"; q.dispatchEvent(new Event("input")); q.value = ""; q.dispatchEvent(new Event("input"));
    ok($$(".cdx-trow").length === 701 && getComputedStyle($$(".cdx-trow")[500]).contentVisibility === "auto", "700 themes are listed, off-screen rows are not painted");

    // ---------- your own themes ----------
    var locals = [src("own", "Added by you", { local: true, installed: null }), src("added", "Added by you", { local: true, installed: null })];
    Object.assign(S, { active: "added/zip", favorites: ["own/gone"], errors: [{ file: "<b>bad</b>.json", message: "line 3: <i>no</i>" }, { file: "two.json", message: "@import" }], overlays: [],
      sources: [src("claude", "Claude Extended")].concat(locals),
      themes: [th("claude/gruvbox", "Gruvbox"), Object.assign(th("own/mine", "Mine"), { removable: true }), Object.assign(th("added/zip", "Zip"), { removable: true, update: true })] });
    await open();
    var banners = $$(".cdx-banner");
    ok(banners.length === 2 && banners[0].querySelector("span").textContent === "<b>bad</b>.json: line 3: <i>no</i>" && !$(".cdx-banner b") && !$(".cdx-banner i"), "each broken theme file is named, as text");
    calls.length = 0; btn("Open themes folder", banners[0]).click(); await sleep(150);
    ok(called("openFolder"), "with a way to the folder");
    ok([].map.call($('select[aria-label="Source"]').options, function (o) { return o.textContent; }).join() === "All sources,Claude Extended,Added by you", "your themes are one source");
    var mine = $('select[aria-label="Show"]'); mine.value = "mine"; mine.dispatchEvent(new Event("change"));
    ok(names() === "Zip,Mine" && heads() === "Added by you", "show Added by you: " + names() + " / " + heads());
    var row = function (n) { return nameOf(n).closest(".cdx-lrow"); };
    var rm = function (n) { return row(n).querySelector('[aria-label="Remove ' + n + '"]'); };
    mine.value = "all"; mine.dispatchEvent(new Event("change"));
    ok(rm("Mine") && rm("Zip") && !rm("Gruvbox"), "only your themes have Remove");
    calls.length = 0; btn("Update", row("Zip")).click(); await sleep(150);
    ok(called("update", "added/zip") && !btn("Update", row("Zip")) && !$(".cdx-crumb"), "Update updates the theme");
    calls.length = 0; rm("Zip").click(); await sleep(100);
    ok(!called("removeTheme") && /The app will go back to Claude default\./.test($(".cdx-confirm").textContent) && !$(".cdx-crumb"), "Remove asks first, and says what happens to the applied theme");
    btn("Cancel", $(".cdx-confirm")).click(); await sleep(100);
    ok(!$(".cdx-confirm") && !called("removeTheme"), "Cancel keeps it");
    rm("Mine").click(); await sleep(100);
    ok(!/Claude default/.test($(".cdx-confirm").textContent), "no such warning for another theme");
    btn("Remove", $(".cdx-confirm")).click(); await sleep(150);
    ok(called("removeTheme", "own/mine") && !nameOf("Mine") && !$(".cdx-confirm"), "one confirmation removes it");
    nameOf("Zip").click(); await sleep(100);
    calls.length = 0; $('[aria-label="Remove Zip"]').click(); await sleep(100);
    btn("Remove", $(".cdx-confirm")).click(); await sleep(150);
    ok(called("removeTheme", "added/zip") && !$(".cdx-crumb"), "details have Remove too, and the list comes back");

    mine = $('select[aria-label="Show"]'); mine.value = "mine"; mine.dispatchEvent(new Event("change"));
    var field = function () { return $('input[aria-label="Add a repo or theme link"]'); };
    ok(field() && btn("Add a zip") && btn("Open themes folder") && !/No themes match/.test(panel.textContent) && !$(".cdx-lrows .cdx-in"), "with none of your own, the list offers to add some");
    calls.length = 0; btn("Add a zip").click(); await sleep(150);
    ok(called("addZip"), "Add a zip");
    field().value = "https://github.com/a/t"; field().dispatchEvent(new Event("input"));
    calls.length = 0; field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await sleep(150);
    ok(called("add", "https://github.com/a/t") && !called("addRepo"), "the field takes a link");
    mine = $('select[aria-label="Show"]'); mine.value = "all"; mine.dispatchEvent(new Event("change"));
    ok(!field(), "and is gone with the filter");

    S.sources = [src("claude", "Claude Extended")].concat(locals);
    await open(); btn("Sources").click(); await sleep(100);
    ok($$("[data-source]").length === 1 && $$('[role="switch"]').length === 1, "no switch for your own themes");
    ok($$("input").length === 1 && field() && btn("Add") && btn("Add a zip") && btn("Open themes folder"), "one link field, a zip button and the folder");
    calls.length = 0; btn("Open themes folder").click(); await sleep(150);
    ok(called("openFolder"), "Open themes folder");

    await open(); btn("Options").click(); await sleep(100);
    var over = function () { return $('select[aria-label="Colors from wallpaper"]'); };
    var folderHint = "To use your wallpaper's colors, have your tool write a theme with \"hidden\": true into the themes folder.";
    ok(over() && over().options.length === 1 && over().value === "" && panel.textContent.indexOf(folderHint) >= 0, "no overlay yet: Off, and how to get one");
    S.overlays = [{ id: "own/wall", title: "<b>Wall</b>" }]; S.options.overlay = "own/deleted";
    await open(); btn("Options").click(); await sleep(100);
    ok(over().options.length === 2 && over().value === "" && !$("option b") && panel.textContent.indexOf(folderHint) < 0, "a chosen overlay that is gone shows as Off");
    calls.length = 0; over().value = "own/wall"; over().dispatchEvent(new Event("change")); await sleep(150);
    ok(called("options", { overlay: "own/wall" }) && over().value === "own/wall", "choosing an overlay");
    // a file fixed in another app: the banner goes when the window is back
    S.errors = [{ file: "x.json", message: "bad" }]; await open();
    var shown = /x\.json: bad/.test(panel.textContent);
    var search = $(".cdx-search"); window.dispatchEvent(new Event("focus")); await sleep(150);
    ok($(".cdx-search") === search, "focus with nothing new does not redraw");
    S.errors = []; window.dispatchEvent(new Event("focus")); await sleep(150);
    ok(shown && !/x\.json: bad/.test(panel.textContent), "coming back to the window refreshes the banner");
    delete S.errors; delete S.overlays;

    // ---------- the custom CSS question ----------
    var ask = { id: "schemes/evil", title: "Evil", css: "body{display:none} /* <img src=x> */" };
    S.themes = [th("claude/gruvbox", "Gruvbox"), th("schemes/evil", "Evil")]; S.active = "claude/gruvbox"; S.ask = ask;
    await open();
    ok($(".cdx-css").textContent === ask.css && !$(".cdx-css img") && !$(".cdx-trow") && /Evil/.test($("h1").textContent), "the question shows the CSS as text, in place of the list");
    ok(document.activeElement && document.activeElement.textContent === "Apply without CSS", "with the safe answer focused: " + (document.activeElement || {}).textContent);
    calls.length = 0; btn("Allow CSS").click(); await sleep(150);
    ok(called("approveCss", "schemes/evil", true, ask.css) && !$(".cdx-css"), "Allow approves it");
    S.ask = ask; await open(); calls.length = 0; btn("Apply without CSS").click(); await sleep(150);
    ok(called("approveCss", "schemes/evil", false), "the other answer declines");
    S.ask = ask; S.active = "claude/gruvbox"; await open(); calls.length = 0; btn("Cancel").click(); await sleep(150);
    ok(called("apply", "claude/gruvbox"), "Cancel keeps the theme there was");
    S.ask = ask; S.active = "schemes/evil"; await open();
    ok(!btn("Cancel"), "no Cancel when the applied theme is the one asking");
    delete S.ask;

    document.querySelectorAll(".cdbx-item button")[0].click(); await sleep(300);
    item.click(); await sleep(100);
    document.querySelectorAll(".cdbx-item button")[0].click(); await sleep(400);
    ok(/Extensions/.test(document.querySelector(".cdbx-panel h1").textContent), "switching pages leaves no stale Themes content");
  } catch (e) { out.push("FAIL threw: " + (e && e.stack || e)); }
  var pre = document.createElement("pre");
  pre.textContent = "CDB-BEGIN\n" + out.join("\n") + "\nCDB-END";
  document.body.appendChild(pre);
})();
`;

const FAKE = String.raw`
window.__calls = [];
window.__modes = []; window.__events = [];
localStorage.removeItem("LSS-userThemeMode");
window.addEventListener("storage", function (e) { window.__events.push([e.key, JSON.parse(e.newValue).value]); });
window["claude.web"] = { WindowControl: { setThemeMode: function (m) { window.__modes.push(m); return Promise.resolve(); } } };
var T = function (id, title, tags, extra) { return Object.assign({ id: "claude/" + id, title: title, tags: tags, version: "1.2.0", author: "Ann",
  light: ["#f4f1ea", "#222222", "#c05030", "#6040c0", "#b02020", "#906000", "#207020"], dark: ["#141821", "#e8e8f0", "#7aa2f7", "#b090ff", "#ff6060", "#e0a000", "#60c060"], description: "The " + title + " look", info: "javascript:alert(1)", repository: "https://github.com/x/y" }, extra); };
window.__base = T("x", "X", []);
window.__state = { active: "claude/gta-vi", previous: "", missing: null, favorites: ["claude/ubuntu"],
  options: { backdrop: "", animations: true, frostPanel: false, frostField: false }, scenes: [{ id: "aurora", title: "Aurora" }],
  sources: [{ id: "claude", title: "Claude Extended", installed: "abc", error: null }],
  themes: [T("arch", "Arch", ["linux"], { info: "https://x.test/arch", changelog: "## 1.2.0\n- First <b>release</b>", backdrop: "aurora" }), T("gta-vi", "Gta Vi", ["gaming"]), T("nord", "Nord", ["linux"], { description: "" }), T("ubuntu", "Ubuntu", ["linux"])] };
window.cdx = { invoke: function (ext, ch) {
  var a = [].slice.call(arguments, 2), s = window.__state;
  if (ext !== "themes") return Promise.resolve(ch === "list" ? { extensions: [] } : ch === "catalog" ? [] : {});
  window.__calls.push([ch].concat(a));
  if (ch === "approveCss") delete s.ask;
  if (ch === "apply") { s.previous = s.active; s.active = a[0]; }
  if (ch === "back") { var p = s.previous; s.previous = s.active; s.active = p; }
  if (ch === "favorite") s.favorites = a[1] ? s.favorites.concat(a[0]) : s.favorites.filter(function (x) { return x !== a[0]; });
  if (ch === "options") Object.assign(s.options, a[0]);
  var one = function () { return s.sources.filter(function (x) { return x.id === a[0]; })[0]; };
  if (ch === "source") one().on = a[1];
  if (ch === "update" && one()) one().update = false;
  if (ch === "removeRepo") s.sources = s.sources.filter(function (x) { return x.id !== a[0]; });
  if (ch === "removeTheme") { s.themes = s.themes.filter(function (x) { return x.id !== a[0]; }); if (s.active === a[0]) s.active = ""; }
  if (ch === "update" && s.themes.some(function (x) { return x.id === a[0]; })) s.themes.forEach(function (x) { if (x.id === a[0]) x.update = false; });
  if (ch === "add") {
    if (!/^https:\/\/github\.com\//.test(a[0])) return Promise.reject(new Error("Error invoking remote method 'cdx:invoke': Error: that is not a GitHub repo link"));
    var name = a[0].split("/").pop();
    s.sources.push({ id: name, title: name, on: true, installed: "v1", update: false, removable: true, url: a[0], error: null });
  }
  return Promise.resolve(JSON.parse(JSON.stringify(s)));
} };
`;

const script = (s) => "<script>" + s.replace(/<\/script>/g, "<\\/script>") + "</script>";
// themes first: the fixture dialog is already open, and in the app both run before it can be
const page = (extra) => "<!doctype html><meta charset=utf-8><style>" + STYLE + read("settings-panel/page.css") + read("themes/page.css") + "</style><body>" + FIXTURE +
  [FAKE + (extra || ""), "window.__modeScript=" + read("themes/mode.js"), read("themes/page.js"), read("settings-panel/page.js"), DRIVER].map(script).join("") + "</body>";
const dir = arg("--shot") || mkdtempSync(join(tmpdir(), "cdx-themes-"));
const chrome = (name, html, flags) => {
  const file = join(dir, name + ".html");
  writeFileSync(file, html, "utf8");
  return execFileSync(CHROME, ["--headless", "--disable-gpu", "--no-sandbox", "--window-size=1000,700", "--virtual-time-budget=60000", ...flags, "file:///" + file.replace(/\\/g, "/")],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
};

// the quick picker draws the same swatches
const PICKER_FAKE = "window.cdxThemes={state:function(){return Promise.resolve({active:'',themes:[{id:'claude/x',title:'X',light:['#fff','#000','#111','#222','#333','#444','#555'],dark:['#000','#fff','#111','#222','#333','#444','#555']}],sources:[]})},sync:function(){return this.state()},apply:function(){},close:function(){}};";
const PICKER_CHECK = "setTimeout(function(){var s=[].slice.call(document.querySelectorAll('.strip'));var p=document.createElement('pre');p.textContent='PICK '+s.length+' '+s.every(function(x){return x.querySelectorAll('b').length===1&&x.querySelectorAll('i').length===5&&x.scrollWidth<=x.clientWidth})+' END';document.body.appendChild(p)},500);";
const picker = read("themes/picker.html").replace("<script>", () => script(PICKER_FAKE) + "<script>").replace("</body>", () => script(PICKER_CHECK) + "</body>");
const pick = chrome("picker", picker, ["--dump-dom"]).match(/PICK (\d+) (\w+) END/);
const pickOk = !!pick && pick[1] === "4" && pick[2] === "true";

// duplicate names carry their source, a real error is shown, a gone active theme is still there
const picker2 = (state, check, name) => {
  const fake = "window.__calls=[];window.__s=" + JSON.stringify(state) + ";var done=function(){return Promise.resolve(JSON.parse(JSON.stringify(window.__s)))};" +
    "window.cdxThemes={state:done,sync:done,apply:function(id){window.__calls.push(['apply',id]);return done()},close:function(){}};";
  const run = "setTimeout(async function(){var out=[];var ok=function(c,m){out.push((c?'PASS ':'FAIL ')+m)};var text=function(s){return [].map.call(document.querySelectorAll(s),function(n){return n.textContent})};try{" + check +
    "}catch(e){out.push('FAIL threw '+e.stack)}var p=document.createElement('pre');p.textContent='OUT-BEGIN\\n'+out.join('\\n')+'\\nOUT-END';document.body.appendChild(p)},500);";
  const html = read("themes/picker.html").replace("<script>", () => script(fake) + "<script>").replace("</body>", () => script(run) + "</body>");
  const found = chrome(name, html, ["--dump-dom"]).match(/OUT-BEGIN\r?\n([\s\S]*?)\r?\nOUT-END/);
  return found ? found[1].split(/\r?\n/) : ["FAIL " + name + ": no result"];
};
const col = ["#fff", "#000", "#111", "#222", "#333", "#444", "#555"];
const pt = (id, title) => ({ id, title, light: col, dark: col });
const src = (id, title, extra) => ({ id, title, on: true, installed: "v1", error: null, ...extra });
const pickerLines = picker2({ active: "noctalia/nord", missing: "", sources: [src("claude", "Claude Extended"), src("tinted", "tinted-theming"), src("schemes", "a/schemes", { installed: null, error: "no usable themes" })],
  themes: [pt("claude/gruvbox", "Gruvbox"), pt("schemes/zed", "Zed"), pt("tinted/apple", "Apple"), pt("tinted/gruvbox", "Gruvbox")] },
  "var cards=text('.card .title');ok(cards.join()==='Claude default,Apple,Gruvbox,Gruvbox,nord,Zed','the picker sorts by name, ours first: '+cards.join());" +
  "ok(text('.card .from').join()==='Claude Extended,tinted-theming,its source is off or removed','and names the source on clashes: '+text('.card .from').join());" +
  "ok(/no usable themes/.test(document.getElementById('note').textContent)&&!/internet/.test(document.getElementById('note').textContent),'the picker shows a real error');" +
  "var gone=document.querySelectorAll('.card')[4];ok(gone.getAttribute('aria-pressed')==='true','the gone theme is marked');gone.click();ok(!window.__calls.length,'and does nothing');", "picker-clash");

if (arg("--shot")) { // screenshots of the list and a details page, for a look at the layout
  chrome("list", page("window.__shot=1;"), ["--screenshot=" + join(dir, "list.png")]);
  chrome("details", page("window.__shot=1;setTimeout(function(){document.querySelector('.cdx-tname').click()},1500);"), ["--screenshot=" + join(dir, "details.png")]);
  process.exit(0);
}
const m = chrome("themes", page(), ["--dump-dom"]).match(/CDB-BEGIN\r?\n([\s\S]*?)\r?\nCDB-END/);
if (!m) { console.error("no result: the page script or driver threw"); process.exit(1); }
const lines = m[1].split(/\r?\n/).filter(Boolean);
lines.push((pickOk ? "PASS " : "FAIL ") + "quick picker swatches have the line and five dots: " + (pick && pick[0]));
lines.push(...pickerLines);
lines.push(...picker2({ active: "", missing: "", sources: [], themes: [pt("schemes/evil", "Evil")], ask: { id: "schemes/evil", title: "Evil", css: "a{}<img src=x>" } },
  "var q=document.getElementById('ask');ok(!q.hidden&&document.getElementById('grid').hidden&&document.querySelector('#ask pre').textContent==='a{}<img src=x>'&&!q.querySelector('img'),'the picker asks, CSS as text');" +
  "ok(document.activeElement.textContent==='Apply without CSS','safe answer focused');window.cdxThemes.approveCss=function(i,y,c){window.__calls.push(['approveCss',i,y,c]);delete window.__s.ask;return window.cdxThemes.state()};" +
  "document.activeElement.click();await new Promise(function(r){setTimeout(r,100)});ok(JSON.stringify(window.__calls)==='[[\"approveCss\",\"schemes/evil\",false,\"a{}<img src=x>\"]]'&&q.hidden&&!document.getElementById('grid').hidden,'and answers: '+JSON.stringify(window.__calls));", "picker-ask"));
lines.push(...picker2({ active: "", missing: "", sources: [src("own", "Added by you"), src("added", "Added by you")], themes: [pt("own/mine", "Mine"), pt("added/zip", "Zip")], errors: [{ file: "a.json", message: "x" }, { file: "b.json", message: "y" }] },
  "ok(text('.card .title').join()==='Claude default,Mine,Zip','the picker lists your own themes');var l=document.getElementById('problems');ok(!l.hidden&&l.textContent==='2 theme files have problems','and counts broken files: '+l.textContent);", "picker-own"));
const bad = lines.filter((l) => l.startsWith("FAIL"));
console.log("[themes] " + (lines.length - bad.length) + "/" + lines.length + (bad.length ? "\n" + bad.join("\n") : ""));
process.exit(bad.length ? 1 : 0);
