// Browser side of weapon-dialog-click.mjs: the production DialogWeaponV2 and its template in a real DOM.
// ApplicationV2 below copies the Foundry V14 behaviour that matters for event order:
// one click listener on the application element dispatching data-action, and a re-render that
// replaces the whole template part (HandlebarsApplicationMixin#_replaceHTML: priorElement.replaceWith).
import { installFoundryEnv } from "../helpers/foundry-env.mjs";
import { createPcActor, actorDocument } from "../helpers/fake-actor.mjs";
import { installScriptedRoll } from "../helpers/scripted-roll.mjs";

const H = window.Handlebars;
H.registerHelper("localize", key => key);
H.registerHelper("isChecked", value => (value ? "checked" : ""));
H.registerHelper("eq", (a, b) => a === b);
H.registerHelper("ne", (a, b) => a !== b);
H.registerHelper("gt", (a, b) => a > b);
H.registerHelper("lt", (a, b) => a < b);
H.registerHelper("eqAny", (value, ...rest) => rest.slice(0, -1).includes(value));
H.registerHelper("numLoop", (num, options) => Array.from({ length: num }, (_, i) => options.fn(i)).join(""));
H.registerHelper("numFromLoop", (from, to, options) => {
    let out = "";
    for (let i = from; i <= to; i++) out += options.fn(i);
    return out;
});

const templateText = await (await fetch("/templates/dialogs/dialog-weaponv2.hbs")).text();
const template = H.compile(templateText);

const LOCAL = "weapon_local";
const rifle = {
    _id: "A", name: "A", type: "Ranged Weapon",
    system: {
        isnatural: false, difficulty: 6, mode: { hasburst: true },
        bonuslist: [
            { name: "Scope", type: "attack_buff", settingtype: LOCAL, value: 2, isactive: false },
            { name: "Engraving", type: "attack_diff", settingtype: LOCAL, value: -1, isactive: true }
        ],
        attack: { attribute: "", ability: "", accuracy: 4, isrollable: true },
        damage: { attribute: "", bonus: 4, type: "lethal", isrollable: true }
    }
};
const actor = actorDocument(createPcActor({ items: [rifle] }));
actor.getEmbeddedDocument = async (_type, id) => actor.items.find(item => item._id === id);
const env = installFoundryEnv({ actors: [actor] });
installScriptedRoll(Array(400).fill(2));

class ApplicationV2 {
    constructor(options = {}) {
        this.options = { ...this.constructor.DEFAULT_OPTIONS, ...options };
        this.element = null;
    }
    async _prepareContext() { return {}; }
    _onRender() {}
    async render() {
        const context = await this._prepareContext({});
        const part = document.createElement("div");
        part.dataset.applicationPart = "body";
        part.innerHTML = template(context);
        if (!this.element) {
            this.element = document.createElement(this.options.tag ?? "div");
            this.element.className = "application";
            this.element.addEventListener("click", event => this._onClickAction(event));
            this.element.append(part);
            document.body.append(this.element);
        } else {
            this.element.querySelector('[data-application-part="body"]').replaceWith(part);
        }
        window.harness.renders++;
        this._onRender(context, {});
        return this;
    }
    _onClickAction(event) {
        const target = event.target.closest("[data-action]");
        if (!target || !this.element?.contains(target)) return;
        const handler = this.options.actions?.[target.dataset.action];
        if (handler) handler.call(this, event, target);
    }
    close() {
        this.element?.remove();
        this.element = null;
    }
}
foundry.applications.api.ApplicationV2 = ApplicationV2;

const { DialogWeaponV2 } = await import("/module/dialogs/dialog-weaponv2.js");

window.harness = {
    renders: 0,
    dialog: null,
    get rolls() { return env.renderedTemplates.length; },
    lastRoll() {
        const card = env.renderedTemplates.at(-1)?.data?.data;
        if (!card) return null;
        const difficulty = card.info.find(line => String(line).startsWith("wod.labels.difficulty"));
        return { dice: card.multipleresult[0].dices.length, difficulty: parseInt(String(difficulty).split(":")[1]) };
    },
    async open() {
        this.dialog = new DialogWeaponV2(actor, structuredClone(rifle), "attack");
        await this.dialog.render(true);
    },
    setWoundPenalty(value) {
        actor.system.health.damage.woundpenalty = value;
    },
    /** Visible text of the dialog, and of a full render of the same state, whitespace-normalised. */
    async compareWithFullRender() {
        const norm = text => text.replace(/\s+/g, " ").trim();
        if (!this.dialog.element) return { live: "", fresh: "", equal: true, closed: true };
        const live = norm(this.dialog.element.innerText);
        const context = await this.dialog._prepareContext({});
        const probe = document.createElement("div");
        probe.style.cssText = "position:absolute;left:-10000px;top:0;";
        probe.innerHTML = template(context);
        document.body.append(probe);
        const fresh = norm(probe.innerText);
        probe.remove();
        return { live, fresh, equal: live === fresh };
    },
    headline() {
        // The box after the "Dice pool" headline; found by its label so the check works on older templates too.
        const box = [...document.querySelectorAll(".infobox")]
            .find(node => node.previousElementSibling?.innerText.includes("wod.dialog.dicepool"));
        return box?.innerText.replace(/\s+/g, " ").trim() ?? null;
    },
    preview() {
        const dice = document.querySelector("[data-preview-dice]")?.textContent;
        const difficulty = document.querySelector("[data-preview-difficulty]")?.textContent;
        return `${dice}/${difficulty}`;
    }
};
window.harnessReady = true;
