# Update one PC Power from a compendium

Use Foundry 14 and WoD20 7.6.x in the dev world (localhost:33333). Use two
Gamemaster sessions in separate browser profiles, plus an Assistant GM,
a Player Owner and a Player Observer. Give the Assistant GM and Player Owner
ownership of the test PC.

## Icon on the Powers tab

1. Open a PC with a Splat installed, so that it has splat-installed Powers
   (for example a Vampire with Disciplines and their powers, or a Werewolf
   with Gifts and Rites).
2. As Gamemaster, check the Powers tab. Every Power row has the rotate icon,
   including main powers (Disciplines, Arts and so on), their sub-powers,
   Gifts, Rites and Charms. The icon is shown both when the sheet is locked and when it is unlocked.
3. A splat-installed Power is active (its source is in
   `system.settings.itemuuid`). Create a new Power by hand on the sheet. Its
   icon is dimmed, cannot be clicked and shows the tooltip
   "No compendium source".
4. Rotes on the same tab have no icon.
5. Log in as Assistant GM. The icons are the same as for the Gamemaster.
   Log in as Player Owner and Player Observer. No sync icon is shown.

## Source after a drop

1. Drag a Power from a system Item pack onto the PC, and drag a Power from a
   writable world Item pack onto it. Reload the client. Read the stored source:

   ```js
   game.actors.get("ACTOR_ID").items.get("ITEM_ID").toObject(true)._stats.compendiumSource
   ```

   Each copy must point to the exact document dragged, including its pack.
2. Drag a world Item (from the Items sidebar) onto the PC. Its icon is dimmed
   unless the world Item itself came from a compendium.

## Compare and apply

1. On a copy from the world pack, change the name, level and category. Set
   difficulty to 6, write a local house rule in System and change the dice
   pool (another attribute, bonus 0, not rollable). Put a public note and an
   unrevealed secret in the local Description. Give the source Description
   bold text, its own secret, a valid @UUID link and an inline roll such as
   [[1d10]], and make it long enough to scroll.
2. Click the icon. The dialog shows the source UUID and one group each for
   Description, System, Difficulty and Dice pool. All checkboxes start empty.
   - Description is rendered on both sides (link and roll are clickable,
     secrets are visible to the GM). "Show raw HTML" opens the raw markup.
     A warning line stands above the Description checkbox.
   - Dice pool shows one line per side, for example "Wits + Glory + 1", and
     "Rollable" or "Not rollable".
3. Try Cancel, closing the window and applying with no selection. Nothing
   changes.
4. Apply only Difficulty. Reload. Difficulty is 7 and the local note is still
   there. Apply only Dice pool. Dice 1, Dice 2, bonus and rollable now match
   the source; name, level, category and System do not change. Apply only
   Description. The raw field now equals the source, and the local note and
   secret are gone. Open the dialog again: only System differs.
5. On a sub-power of a Discipline (or another hierarchical power), apply all
   groups. It stays under its main power (parentid is unchanged).
6. Hekau or another Power with "use secondary ability" as Dice 2: apply the
   pool from a source that does not use it. The secondary ability is cleared.
   A source that uses a secondary ability does not offer the pool at all.

## Concurrent edits and access

1. Open a comparison with an outstanding difference. In the second GM
   session, change the source in the world pack and save. Apply in the first
   session. It stops with "The power or its source changed". Repeat with an
   edit to the embedded copy. The newer edit survives.
2. Try a source that was deleted and a source changed to another Power
   subtype. Each reports that no accessible source of the same type exists.
3. As Gamemaster, check a legacy actor sheet. It has no sync icon.
