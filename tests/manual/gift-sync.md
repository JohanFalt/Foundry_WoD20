# Update one PC Gift from a compendium

Use Foundry 14.371 and WoD20 7.6.0 in an isolated test world. Use two
Gamemaster accounts in separate browser profiles, plus an Assistant GM,
a Player Owner and a Player Observer. Give the Assistant GM and Player Owner
ownership of the test PC.

## Check the source after a normal drop

1. Use a rollable Gift (Power, subtype Gift) in a system Item pack. If the
   installed system packs contain no Gift, add a test Gift to a pack in
   this disposable installation. Give it a dice pool and difficulty 7.
2. Import that Gift into a writable world Item pack. Record each source
   document's UUID using Foundry's Copy UUID action. Give the world version
   distinctive System text so that picking the wrong source is visible.
3. Drag the system Gift from its pack onto one PC and the world Gift from its
   pack onto another PC. Reload the client. On each character, read the
   stored source UUID from the embedded Item:

   ```js
   game.actors.get("ACTOR_ID").items.get("ITEM_ID").toObject(true)._stats.compendiumSource
   ```

   Each copy must point to the exact document dragged, including its pack.
   Stop if either comparison fails. Leave the provenance field untouched.

## Compare and apply

1. On the copy from the world pack, change the name, rank, category and roll
   bonus. Set difficulty to 6. Write a local house rule in System. Include a
   public note and an unrevealed secret unique to the local Description.
   Make the source Description long enough to scroll, with bold text, its
   own secret, a valid @UUID link and an inline roll such as [[1d10]].
   Save the embedded Item ID and the raw documents before the comparison.
2. On the PC Powers tab, open **Update Gift from compendium**. Check the
   source UUID and both columns for Description, System and Difficulty.
   All checkboxes should start empty. Check that the button is readable
   on the sheet. Scroll to the end of both long descriptions and back.
   The raw markup, field labels, checkboxes and dialog actions should
   remain readable and reachable.
3. Try Cancel, closing the window and applying with no selection. Compare
   the raw copy with the saved baseline after each operation.
4. Apply only Difficulty. Reload and make a roll with no difficulty modifiers.
   Expect difficulty 7. Both the local note and local secret should still be
   present. Next apply only Description and reload. The entire raw field
   should now equal the source, including its formatting, secret, link and
   roll. The local-only note and secret should be gone. The local house rule,
   name, ID, category, rank and bonus should still match the baseline.
   Open the preview again. Only System should differ. Check the source and
   the other PC's copy as controls.

## Concurrent edits and access

1. Open a comparison with an outstanding difference. In the second GM
   session, change the world pack source and save. Try applying the stale
   comparison in the first session. It should stop and request a new
   comparison. Repeat with a concurrent edit to the embedded copy. Verify
   the newer edit survives.
2. Try a locally created Gift, a deleted source and a source changed to
   another Power subtype. Each should report an unavailable source. A
   same-named Gift elsewhere must not reconnect the copy.
3. Check the PC as Assistant GM, Player Owner and Player Observer. None
   should see the action. As Gamemaster, check a Rite and a legacy Werewolf
   sheet. Neither should offer the action. The Node suite also tests
   revoking access after the preview opens.
