// Real-browser regression for the weapon attack dialog: an edit followed directly by a click
// (no Tab) must not lose the click. Runs the production dialog and template in Chromium.
//
// Not part of `npm test` (needs a browser). Run: node tests/browser/weapon-dialog-click.mjs
// Needs `playwright` with a Chromium and `handlebars` resolvable (e.g. npm i --no-save handlebars),
// or HANDLEBARS_JS=/path/to/handlebars.min.js. Exits 0 with SKIP when either is missing.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(process.cwd(), "noop.js"));

let chromium, handlebarsJs;
try {
    ({ chromium } = require("playwright"));
    handlebarsJs = process.env.HANDLEBARS_JS ?? require.resolve("handlebars/dist/handlebars.min.js");
} catch (error) {
    console.log(`SKIP: ${error.message.split("\n")[0]}`);
    process.exit(0);
}

const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".hbs": "text/plain", ".html": "text/html" };
const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    if (url === "/") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end(`<!doctype html><meta charset="utf-8"><script src="/__handlebars.js"></script><script type="module" src="/tests/browser/harness.js"></script>`);
        return;
    }
    const file = url === "/__handlebars.js" ? handlebarsJs : path.join(root, url);
    if (!file.startsWith(root) && file !== handlebarsJs || !fs.existsSync(file)) {
        res.writeHead(404); res.end(); return;
    }
    res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const results = [];

async function scenario(name, steps, check) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base);
    await page.waitForFunction(() => window.harnessReady === true);
    await page.evaluate(() => window.harness.open());
    await steps(page);
    await page.waitForTimeout(300);
    const state = await page.evaluate(() => ({
        rolls: window.harness.rolls,
        lastRoll: window.harness.lastRoll(),
        preview: window.harness.preview(),
        weaponState: window.harness.dialog.weaponState,
        modename: window.harness.dialog.object.modename,
        scopeTicked: window.harness.dialog.object.localBonuses?.[0]?.checked ?? null,
        renders: window.harness.renders,
        headline: window.harness.headline(),
        previewText: document.querySelector("[data-preview]")?.innerText.replace(/\s+/g, " ").trim()
    }));
    state.dom = await page.evaluate(() => window.harness.compareWithFullRender());
    const failure = errors.length ? `page error: ${errors.join("; ")}` : check(state);
    results.push({ name, ok: !failure, failure, state });
    await page.close();
}

const typeFive = async page => {
    await page.click('[name="bonus"]');
    await page.keyboard.press("Control+A");
    await page.keyboard.press("5");
};
// A human click: mousedown, ~80 ms, mouseup on the same spot.
const click = (page, selector) => page.click(selector, { delay: 80 });

await scenario("Bonus 4 -> 5, no Tab, one click on Roll rolls 5 dice",
    async page => { await typeFive(page); await click(page, '[data-action="roll"]'); },
    s => (s.rolls === 1 && s.lastRoll?.dice === 5 && s.lastRoll?.difficulty === 5) ? null
        : `expected one roll 5/5, got ${s.rolls} roll(s) ${JSON.stringify(s.lastRoll)}`);

await scenario("control: Bonus 4 -> 5, Tab, Roll rolls 5 dice",
    async page => { await typeFive(page); await page.keyboard.press("Tab"); await click(page, '[data-action="roll"]'); },
    s => (s.rolls === 1 && s.lastRoll?.dice === 5) ? null : `expected one roll of 5, got ${s.rolls} ${JSON.stringify(s.lastRoll)}`);

await scenario("Bonus 4 -> 5, no Tab, one click on the scope ticks it; preview 7/5",
    async page => { await typeFive(page); await click(page, '[data-localbonus="0"]'); },
    s => (s.scopeTicked === true && s.preview === "7/5" && s.rolls === 0)
        ? (s.dom.equal ? null : `differs from a full render:\n  live:  ${s.dom.live}\n  fresh: ${s.dom.fresh}`)
        : `expected scope ticked and 7/5, got ticked=${s.scopeTicked} preview=${s.preview}`);

await scenario("Bonus 4 -> 5, no Tab, one click on Burst selects burst",
    async page => { await typeFive(page); await click(page, '[data-action="setMode"][value="burst"]'); },
    // setMode sets Bonus to Accuracy + 3 (7.4.0 behaviour), so the typed 5 becomes 7: 7 dice, 6 + 1 - 1.
    s => (s.modename === "burst" && s.preview === "7/6") ? null
        : `expected burst and 7/6, got mode=${s.modename} preview=${s.preview}`);

await scenario("ticking Willpower shows its line without a re-render; preview unchanged",
    async page => {
        await page.evaluate(() => { window.harness.rendersBefore = window.harness.renders; });
        await click(page, '[name="useWillpower"]');
    },
    s => (s.preview === "4/5" && s.renders === 1)
        ? (s.dom.equal ? null : `differs from a full render:\n  live:  ${s.dom.live}\n  fresh: ${s.dom.fresh}`)
        : `expected 4/5 and no re-render, got ${s.preview}, renders=${s.renders}`);

// The in-place update must leave the same visible text as a full render of the same state.
const sameAsFullRender = (s, extra) => s.dom.equal ? extra(s) : `differs from a full render:\n  live:  ${s.dom.live}\n  fresh: ${s.dom.fresh}`;

await scenario("Bonus 4 -> 5 and Tab: headline shows + 5, preview 5; same text as a full render",
    async page => { await typeFive(page); await page.keyboard.press("Tab"); await page.waitForTimeout(100); },
    s => sameAsFullRender(s, s => (/\+ 5$/.test(s.headline) && s.preview === "5/5") ? null : `headline=${s.headline} preview=${s.preview}`));

await scenario("Bonus 4 -> 0 and Tab: the headline hides the zero Bonus; same text as a full render",
    async page => {
        await page.click('[name="bonus"]'); await page.keyboard.press("Control+A"); await page.keyboard.press("0");
        await page.keyboard.press("Tab"); await page.waitForTimeout(100);
    },
    s => sameAsFullRender(s, s => (!/\+ ?0/.test(s.headline) && s.preview === "0/5") ? null : `headline=${s.headline} preview=${s.preview}`));

await scenario("GM sets wound -1 on the open dialog, player ticks the scope: note shows -1, 5 dice; same as a full render",
    async page => { await page.evaluate(() => window.harness.setWoundPenalty(-1)); await click(page, '[data-localbonus="0"]'); },
    s => sameAsFullRender(s, s => (s.preview === "5/5" && /wod.dialog.weapon.previewwounds -1/.test(s.previewText)) ? null : `preview=${s.preview} text=${s.previewText}`));

await scenario("dialog shown with wound -1, GM heals to 0, then a tick: the wound note disappears; same as a full render",
    async page => {
        await page.evaluate(async () => { window.harness.setWoundPenalty(-1); await window.harness.dialog.render(); });
        await click(page, '[data-localbonus="0"]');
        await page.evaluate(() => window.harness.setWoundPenalty(0));
        await click(page, '[data-localbonus="0"]');
    },
    s => sameAsFullRender(s, s => (s.preview === "4/5" && !/previewwounds/.test(s.previewText)) ? null : `preview=${s.preview} text=${s.previewText}`));

await browser.close();
server.close();

for (const r of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : ` -> ${r.failure}`}`);
}
const failed = results.filter(r => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
