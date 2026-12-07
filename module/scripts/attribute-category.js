/**
 * Attribute categories for the plain attribute bonus (attribute_buff): all_physical, all_social, all_mental.
 * The categories and their Attributes are listed in CONFIG.worldofdarkness.attributeCategoryBonus.
 */

/** Attribute bonus types that need one specific Attribute; only attribute_buff accepts a category. */
export const SINGLE_ATTRIBUTE_BONUS_TYPES = ["attribute_diff", "attribute_dice_buff", "attribute_auto_buff", "attribute_fixed_value"];

/**
 * Whether the settingtype is an Attribute category.
 * @param {string} settingtype - The settingtype stored on the bonus
 * @returns {boolean}
 */
export function isAttributeCategory(settingtype) {
    return !!CONFIG.worldofdarkness.attributeCategoryBonus?.[settingtype];
}

/**
 * Whether a bonus of this type still holds a category target and needs a specific Attribute chosen,
 * e.g. after its type was changed from attribute_buff to attribute_dice_buff.
 * @param {string} type - The bonus type
 * @param {string} settingtype - The settingtype stored on the bonus
 * @returns {boolean}
 */
export function needsSingleAttribute(type, settingtype) {
    return SINGLE_ATTRIBUTE_BONUS_TYPES.includes(type) && isAttributeCategory(settingtype);
}

/**
 * Whether an attribute buff with this settingtype counts for the attribute:
 * the attribute itself, or a category that holds it.
 * @param {string} settingtype - The settingtype stored on the bonus
 * @param {string} attribute - The attribute key, e.g. "dexterity"
 * @returns {boolean}
 */
export function attributeBuffMatches(settingtype, attribute) {
    if (settingtype == attribute) {
        return true;
    }

    const category = CONFIG.worldofdarkness.attributeCategoryBonus?.[settingtype];
    return Array.isArray(category?.attributes) && category.attributes.includes(attribute);
}
