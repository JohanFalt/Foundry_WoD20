# Update one PC Gift from a compendium

Use Foundry 14.371 with this branch in a test world. Log in as a Gamemaster.
A writable world Item compendium is useful for changing the source during the test.

1. Create a rollable Gift (Item type Power, subtype Gift) with a dice pool and
   difficulty 6. Give it a description and System text. Put it in the test
   compendium and drag it from that pack onto a PC with Gifts enabled.
2. On the character, rename the copy, set a category and rank, add a roll bonus
   and write a house rule in System. Record the embedded Item ID and the raw
   values. As GM, selecting the actor and Item by ID in the browser console
   gives a read-only reference:

   ```js
   game.actors.get("ACTOR_ID").items.get("ITEM_ID").toObject(true)
   ```

3. In the pack, correct the description and set difficulty to 7. Include bold
   text, an unrevealed secret, a valid @UUID link and an inline roll such as
   [[1d10]] in the new description. Record the raw source HTML after saving.
4. Click **Update Gift from compendium** on that Gift's PC Powers row. Check
   both columns for Description, System and Difficulty. The text shows raw
   markup, the inline roll stays literal, and all checkboxes start empty.
   Try Cancel, closing the window, and applying with no selection. In each
   case the copy should match step 2.
5. Reopen, select only Description and Difficulty, and apply. Reload the
   client. The raw description should match the saved source exactly; the
   local System text, name, category, rank, bonus and ID should match step 2.
   With no difficulty modifiers, open the Gift roll dialog and check for 7.
   Reopen the comparison: only System should remain. Check the source and a
   second actor's copy to confirm that neither was updated.
6. In a second GM session, edit the pack Gift while the first GM has a
   comparison open. Apply in the first session after the edit has saved. The
   update must stop and request a new comparison. Repeat with an edit to the
   embedded copy. The newer edit must survive both attempts.
7. Try a Gift created directly on the actor, then a linked Gift whose source
   was deleted or changed to another Power subtype. Each should report that
   there is no accessible Gift source. Creating a same-named Gift elsewhere
   should not reconnect it. No Item should be added, removed or renamed.
8. Sign in as a Player Owner, then as an Observer. Neither should see the
   action. As GM, also check a Rite and a legacy sheet for the absence of the
   action. The Node suite additionally exercises revoked access between preview
   and confirmation.
