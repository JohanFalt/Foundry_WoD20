// A bonus on a power can follow the rating of its Discipline (or other main power)
// instead of having a fixed value, e.g. Celerity giving one extra die per dot.
// No imports, so bonus-helpers.js and advantage-dice-bonus.js can both use it.

/** Power types that have a rating of their own. */
export const MAIN_POWER_TYPES = [
	"wod.types.discipline",
	"wod.types.art",
	"wod.types.edge",
	"wod.types.lore",
	"wod.types.arcanoi",
	"wod.types.hekau",
	"wod.types.numina"
];

/** Bonus types where one point per dot is meaningful. */
export const FOLLOW_RATING_BONUS_TYPES = [
	"attribute_buff",
	"attribute_dice_buff",
	"attribute_auto_buff",
	"ability_buff",
	"advantage_dice_buff",
	"soak_buff",
	"health_buff",
	"initiative_buff",
	"attack_buff",
	"frenzy_buff"
];

export function isMainPower(item) {
	return item?.type === "Power" && MAIN_POWER_TYPES.includes(item.system?.type);
}

/** Whether a bonus on this item has a rating it can follow. */
export function canFollowRating(item) {
	if (item?.type !== "Power") return false;
	const type = item.system?.type ?? "";
	return MAIN_POWER_TYPES.includes(type) || MAIN_POWER_TYPES.includes(type.replace(/power$/, ""));
}

/**
 * The value of an entry in an item's bonuslist. Works on documents and on plain actor data.
 * A following entry is 0 until its item is placed under a main power.
 */
export function bonusValue(actor, item, entry) {
	if (!entry?.followrating || !FOLLOW_RATING_BONUS_TYPES.includes(entry.type)) return entry?.value;

	let source = item;
	if (!isMainPower(item)) {
		const parentid = item?.system?.parentid;
		source = parentid ? [...(actor?.items ?? [])].find(other => (other._id ?? other.id) === parentid) : undefined;
	}

	return isMainPower(source) ? parseInt(source.system.value) || 0 : 0;
}

/**
 * The activation of an entry. "always" counts regardless of the item, "inactive" only while
 * the item is not active and "item" together with the item. A main power entry without a
 * choice is "always", so a bonus is never off without someone having chosen it.
 * Other items use "" for following the item.
 */
export function bonusActivation(entry, item) {
	if (isMainPower(item)) return entry?.activation || "always";
	return ["always", "inactive"].includes(entry?.activation) ? entry.activation : "";
}

/** Whether a bonuslist entry counts. */
export function isEntryActive(entry, item) {
	const activation = bonusActivation(entry, item);
	if (activation === "always") return true;
	if (activation === "inactive") return !item?.system?.isactive;
	// A main power's own box decides; other items keep the state stored on the entry.
	if (activation === "item") return !!item?.system?.isactive;
	return !!entry?.isactive;
}

/**
 * Whether a change to these items can change stored totals (soak, initiative, attributes)
 * through a bonus on a main power or a bonus that follows a rating.
 */
export function affectsRatingTotals(documents) {
	return [...(documents ?? [])].some(item => isMainPower(item)
		|| (Array.isArray(item?.system?.bonuslist) && item.system.bonuslist.some(entry => entry?.followrating)));
}
