import { describe, it, before } from "node:test";
import assert from "node:assert/strict";

import { installFoundryEnv } from "./helpers/foundry-env.mjs";
import { createPcActor, actorDocument } from "./helpers/fake-actor.mjs";

describe("AspectHelper", () => {
	/** @type {typeof import("../module/scripts/aspect-helpers.js").default} */
	let AspectHelper;

	before(async () => {
		installFoundryEnv();
		AspectHelper = (await import("../module/scripts/aspect-helpers.js")).default;
	});

	function shapeform(id, { isactive = false } = {}) {
		return {
			_id: id,
			id,
			type: "Trait",
			name: `Form ${id}`,
			system: {
				type: "wod.types.shapeform",
				isactive,
				label: `Form ${id}`,
				bonuslist: []
			}
		};
	}

	function aspect(id, { parentid = "", isactive = false, bonusActive = false } = {}) {
		return {
			_id: id,
			id,
			type: "Trait",
			name: `Aspect ${id}`,
			system: {
				type: "wod.types.aspect",
				parentid,
				isactive,
				placement: "power",
				bonuslist: [
					{ name: "Strength", type: "attribute_buff", settingtype: "strength", value: 1, isactive: bonusActive }
				]
			}
		};
	}

	it("shouldBonusesBeActive requires aspect on and linked active form", () => {
		const form = shapeform("form1", { isactive: true });
		const inactiveForm = shapeform("form2", { isactive: false });
		const on = aspect("a1", { parentid: "form1", isactive: true });
		const off = aspect("a2", { parentid: "form1", isactive: false });

		assert.equal(AspectHelper.shouldBonusesBeActive(on, form), true);
		assert.equal(AspectHelper.shouldBonusesBeActive(off, form), false);
		assert.equal(AspectHelper.shouldBonusesBeActive(on, inactiveForm), false);
		assert.equal(AspectHelper.shouldBonusesBeActive(on, null), false);
		assert.equal(AspectHelper.shouldBonusesBeActive(on, undefined), false);
	});

	it("buildFormAspectBonusUpdates toggles isactive and bonuslist with the form", () => {
		const form = shapeform("form1", { isactive: true });
		const aOn = aspect("a1", { parentid: "form1", isactive: true, bonusActive: false });
		const aOff = aspect("a2", { parentid: "form1", isactive: false, bonusActive: true });
		const aEmpty = {
			_id: "a4",
			id: "a4",
			type: "Trait",
			name: "Empty",
			system: {
				type: "wod.types.aspect",
				parentid: "form1",
				isactive: false,
				placement: "power",
				bonuslist: []
			}
		};
		const other = aspect("a3", { parentid: "form2", isactive: true, bonusActive: true });
		const actor = createPcActor({ items: [form, aOn, aOff, aEmpty, other] });

		const activate = AspectHelper.buildFormAspectBonusUpdates(actor, "form1", true);
		assert.equal(activate.length, 3);
		const byId = Object.fromEntries(activate.map(u => [u._id, u]));
		assert.equal(byId.a1["system.isactive"], true);
		assert.equal(byId.a1["system.bonuslist"][0].isactive, true);
		assert.equal(byId.a2["system.isactive"], true);
		assert.equal(byId.a2["system.bonuslist"][0].isactive, true);
		assert.equal(byId.a4["system.isactive"], true);
		assert.equal(byId.a4["system.bonuslist"], undefined);

		const deactivate = AspectHelper.buildFormAspectBonusUpdates(actor, "form1", false);
		assert.equal(deactivate.length, 2);
		assert.equal(deactivate.every(u => u["system.isactive"] === false), true);
	});

	it("resolveBonusActiveAfterToggle respects parent form state", () => {
		const form = shapeform("form1", { isactive: true });
		const inactive = shapeform("form2", { isactive: false });
		const linked = aspect("a1", { parentid: "form1", isactive: false });
		const unlinked = aspect("a2", { parentid: "", isactive: false });
		const actorActive = createPcActor({ items: [form, linked, unlinked] });
		const actorInactive = createPcActor({ items: [inactive, { ...linked, system: { ...linked.system, parentid: "form2" } }] });

		assert.equal(AspectHelper.resolveBonusActiveAfterToggle(actorActive, linked, true), true);
		assert.equal(AspectHelper.resolveBonusActiveAfterToggle(actorActive, linked, false), false);
		assert.equal(AspectHelper.resolveBonusActiveAfterToggle(actorActive, unlinked, true), false);
		assert.equal(
			AspectHelper.resolveBonusActiveAfterToggle(
				actorInactive,
				{ ...linked, system: { ...linked.system, parentid: "form2" } },
				true
			),
			false
		);
	});

	it("setAspectFormLink updates parentid and bonuslist flags", async () => {
		const form = shapeform("form1", { isactive: true });
		const a1 = aspect("a1", { parentid: "", isactive: true, bonusActive: false });
		const updates = [];
		const actor = actorDocument(createPcActor({ items: [form, a1] }));
		a1.update = async (data) => {
			updates.push(data);
			if (data["system.parentid"] !== undefined) a1.system.parentid = data["system.parentid"];
			if (data["system.bonuslist"] !== undefined) a1.system.bonuslist = data["system.bonuslist"];
			return a1;
		};

		const ok = await AspectHelper.setAspectFormLink(a1, actor, "form1");
		assert.equal(ok, true);
		assert.equal(updates[0]["system.parentid"], "form1");
		assert.equal(updates[0]["system.isactive"], true);
		assert.equal(updates[0]["system.bonuslist"][0].isactive, true);

		const okUnlink = await AspectHelper.setAspectFormLink(a1, actor, "");
		assert.equal(okUnlink, true);
		assert.equal(updates[1]["system.parentid"], "");
		assert.equal(updates[1]["system.isactive"], false);
		assert.equal(updates[1]["system.bonuslist"][0].isactive, false);
	});

	it("getParentForm and getLinkedAspects resolve by parentid", () => {
		const form = shapeform("form1", { isactive: true });
		const a1 = aspect("a1", { parentid: "form1", isactive: true });
		const a2 = aspect("a2", { parentid: "form1", isactive: false });
		const a3 = aspect("a3", { parentid: "", isactive: true });
		const actor = actorDocument(createPcActor({ items: [form, a1, a2, a3] }));

		assert.equal(AspectHelper.getParentForm(actor, a1)?._id, "form1");
		assert.equal(AspectHelper.getParentForm(actor, a3), null);
		assert.deepEqual(
			AspectHelper.getLinkedAspects(actor, "form1").map(i => i._id),
			["a1", "a2"]
		);
		assert.equal(AspectHelper.getAllAspects(actor).length, 3);
		assert.deepEqual(Object.keys(AspectHelper.buildAspectsByFormId(actor)), ["form1"]);
	});
});
