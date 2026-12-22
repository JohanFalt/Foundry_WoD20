/**
 * A Splat compendium in the shape of `packs/splats`, and the register the system builds from it.
 * Call `installFoundryEnv()` before the import, and again before each test through `installEnvWithRegister()`.
 */
import { installFoundryEnv } from "./foundry-env.mjs";
import { loadAdvantageTraits } from "../../module/scripts/wodsetup.js";

const VIRTUES = "wod.advantages.virtue.";
const RENOWN = "wod.advantages.";

function advantages(group, prefix, ids) {
    return ids.map(id => ({ type: "Advantage", name: id, system: { id, group, label: prefix + id, settings: {} } }));
}

export function splat(game, group, prefix, ids) {
    return { type: "Splat", system: { settings: { game }, advantages: advantages(group, prefix, ids) } };
}

export const SPLATS = [
    splat("vampire", "virtue", VIRTUES, ["conscience", "selfcontrol", "courage"]),
    splat("demon", "virtue", VIRTUES, ["conscience", "conviction", "courage"]),
    splat("werewolf", "renown", RENOWN, ["glory", "honor", "wisdom", "rank"]),
    splat("werewolf", "renown", RENOWN, ["ferocity", "cunning", "honor", "rank"]),
    splat("hunter", "huntervirtue", VIRTUES, ["mercy", "vision", "zeal"])
];

/** Loads the register with the system's own loader from a pack with the given documents. */
export async function registerFrom(documents) {
    game.packs = new Map([["worldofdarkness.splats", { getDocuments: async () => documents }]]);
    return loadAdvantageTraits();
}

installFoundryEnv();
const advantageTraits = await registerFrom(SPLATS);

/** `installFoundryEnv` with the register in place, as after `ready`. */
export function installEnvWithRegister(options) {
    const env = installFoundryEnv(options);
    game.worldofdarkness = { advantageTraits };
    return env;
}
