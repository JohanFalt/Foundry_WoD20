/**
 * Helpers for Exalted aspects linked to shapeforms (PC Actor).
 *
 * Aspects follow their linked shapeform: when the form turns on/off, linked
 * aspects get system.isactive (and bonuslist) synced so the sheet checkboxes
 * reflect the active form. Manual toggles still go through OnItemActive;
 * bonuslist stays off unless the parent form is active.
 */

export default class AspectHelper {
	static isAspect(item) {
		return item?.type === "Trait" && item.system?.type === "wod.types.aspect";
	}

	static isShapeform(item) {
		return item?.type === "Trait" && item.system?.type === "wod.types.shapeform";
	}

	/**
	 * Whether an aspect's bonuslist entries should be active right now.
	 * @param {Item|object} aspect
	 * @param {Item|object|null|undefined} parentForm - Linked shapeform, if any
	 */
	static shouldBonusesBeActive(aspect, parentForm) {
		if (!aspect?.system?.isactive) {
			return false;
		}
		if (!parentForm || !this.isShapeform(parentForm)) {
			return false;
		}
		return parentForm.system?.isactive === true;
	}

	/**
	 * Resolve the shapeform linked by aspect.system.parentid.
	 * @param {Actor|object} actor
	 * @param {Item|object} aspect
	 */
	static getParentForm(actor, aspect) {
		const parentId = aspect?.system?.parentid;
		if (!parentId || !actor?.items) {
			return null;
		}
		const parent = typeof actor.items.get === "function"
			? actor.items.get(parentId)
			: (actor.items.find?.(i => i._id === parentId || i.id === parentId) ?? null);
		return this.isShapeform(parent) ? parent : null;
	}

	/**
	 * Aspects linked to a given shapeform id.
	 * @param {Actor|object} actor
	 * @param {string} formId
	 */
	static getLinkedAspects(actor, formId) {
		if (!formId || !actor?.items) {
			return [];
		}
		const items = typeof actor.items.filter === "function"
			? actor.items.filter(i => this.isAspect(i) && i.system?.parentid === formId)
			: [];
		return items.sort((a, b) => {
			const orderA = a.system?.order !== undefined ? Number(a.system.order) : 999;
			const orderB = b.system?.order !== undefined ? Number(b.system.order) : 999;
			if (orderA !== orderB) return orderA - orderB;
			return String(a.name || "").localeCompare(String(b.name || ""));
		});
	}

	/**
	 * All aspects on the actor (for Power tab listing).
	 * @param {Actor|object} actor
	 */
	static getAllAspects(actor) {
		if (!actor?.items?.filter) {
			return [];
		}
		return actor.items
			.filter(i => this.isAspect(i))
			.sort((a, b) => {
				const orderA = a.system?.order !== undefined ? Number(a.system.order) : 999;
				const orderB = b.system?.order !== undefined ? Number(b.system.order) : 999;
				if (orderA !== orderB) return orderA - orderB;
				return String(a.name || "").localeCompare(String(b.name || ""));
			});
	}

	/**
	 * Set every bonuslist entry's isactive flag on a plain item data object.
	 * @param {object} itemData - duplicated item data
	 * @param {boolean} active
	 */
	static setBonuslistActive(itemData, active) {
		const list = itemData?.system?.bonuslist;
		if (!Array.isArray(list) || list.length === 0) {
			return itemData;
		}
		for (const bonus of list) {
			if (bonus) {
				bonus.isactive = active;
			}
		}
		return itemData;
	}

	/**
	 * Build embedded update payloads when a shapeform turns on or off.
	 * Linked aspects are toggled with the form (checkbox + bonuslist).
	 * @param {Actor|object} actor
	 * @param {string} formId
	 * @param {boolean} formIsActive
	 * @returns {object[]}
	 */
	static buildFormAspectBonusUpdates(actor, formId, formIsActive) {
		const updates = [];
		for (const aspect of this.getLinkedAspects(actor, formId)) {
			const wantActive = formIsActive === true;
			const list = Array.isArray(aspect.system?.bonuslist) ? aspect.system.bonuslist : [];
			const needsIsactive = aspect.system?.isactive !== wantActive;
			const needsBonus = list.some(bonus => bonus && bonus.isactive !== wantActive);
			if (!needsIsactive && !needsBonus) {
				continue;
			}

			const update = {
				_id: aspect._id ?? aspect.id,
				"system.isactive": wantActive
			};
			if (list.length > 0) {
				update["system.bonuslist"] = list.map(bonus => {
					if (!bonus) {
						return bonus;
					}
					return { ...bonus, isactive: wantActive };
				});
			}
			updates.push(update);
		}
		return updates;
	}

	/**
	 * Bonuslist isactive value after the user toggles aspect.system.isactive.
	 * @param {Actor|object} actor
	 * @param {Item|object} aspect
	 * @param {boolean} newIsActive - intended aspect.isactive after toggle
	 */
	static resolveBonusActiveAfterToggle(actor, aspect, newIsActive) {
		if (!newIsActive) {
			return false;
		}
		const parent = this.getParentForm(actor, aspect);
		return this.shouldBonusesBeActive({ system: { isactive: true } }, parent);
	}

	/**
	 * Map form id → linked aspects for template rendering.
	 * @param {Actor|object} actor
	 */
	static buildAspectsByFormId(actor) {
		const map = {};
		for (const aspect of this.getAllAspects(actor)) {
			const parentId = aspect.system?.parentid;
			if (!parentId) {
				continue;
			}
			if (!map[parentId]) {
				map[parentId] = [];
			}
			map[parentId].push(aspect);
		}
		return map;
	}

	/**
	 * Link or unlink an aspect to a shapeform and sync bonuslist isactive flags.
	 * @param {Item} aspect
	 * @param {Actor} actor
	 * @param {string} formId - Shapeform id, or "" to unlink
	 * @returns {Promise<boolean>}
	 */
	static async setAspectFormLink(aspect, actor, formId) {
		if (!this.isAspect(aspect)) {
			return false;
		}

		const parentId = formId || "";
		const form = parentId ? actor.items.get(parentId) : null;
		if (parentId && !this.isShapeform(form)) {
			return false;
		}

		// Newly linked aspects follow the form: on if the form is active, otherwise off.
		const wantActive = parentId !== "" && form?.system?.isactive === true;
		const list = Array.isArray(aspect.system?.bonuslist) ? aspect.system.bonuslist : [];
		const update = {
			"system.parentid": parentId,
			"system.placement": "power",
			"system.isactive": wantActive
		};
		if (list.length > 0) {
			update["system.bonuslist"] = list.map(bonus => {
				if (!bonus) {
					return bonus;
				}
				return { ...bonus, isactive: wantActive };
			});
		}

		await aspect.update(update);

		return true;
	}
}
