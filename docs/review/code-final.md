# Code review (GPT), final round

1. CONFIRMED — [src/ui/main.js:123–124](src/ui/main.js:123), [src/ui/store.js:30–33](src/ui/store.js:30). Hiding or closing a tab while the dynamic imports are still loading overwrites the existing save with JSON `null`. I reproduced the loss with an existing solved level. Guard `persist()` until `initSave()` has completed.

2. CONFIRMED — [src/ui/inspector.js:182–191](src/ui/inspector.js:182), [src/ui/level.js:115](src/ui/level.js:115). The inspector locks every starting synapse, including the eight editable ones in 4-4 and both editable ones in 4-7. Both reference solutions require changing their learning rules. Reconstructing the solutions with the editor's restrictions failed all four tests in 4-4 and three in 4-7. Check the starting edge's `fixed` flag in both places.

3. CONFIRMED — [src/ui/main.js:122–124](src/ui/main.js:122), [src/ui/store.js:29–34](src/ui/store.js:29). Opening two tabs, completing a level in one and closing the older tab loses the newer progress and notebook entries. The older tab writes its entire stale snapshot even without edits. Flush only dirty saves, handle storage events, and reconcile concurrent changes before overwriting.

4. CONFIRMED — [src/ui/store.js:122–130](src/ui/store.js:122). Undo and redo leave results marked current. I ran a passing 1-1 build, undid its only synapse and obtained an empty circuit with `out.pass === true` and `stale === false`. Redo reproduces the inverse problem after a failed run. Invalidate results on both history operations, as `commit()` does.

5. CONFIRMED — [src/ui/store.js:67–73](src/ui/store.js:67). Saved options override the current level's fixed-node parameters. In 6-2, an old save with `snc.opts = {}` removes the required 85% population loss. I verified that the resulting circuit passes without any drug. Restore fixed nodes from the level definition, preserving coordinates and explicitly editable channels only.

6. CONFIRMED — [src/game/save.js:62–76](src/game/save.js:62). Browsers that deny access to localStorage can fail during startup because accessing the storage getter happens outside the `try`. I reproduced the exception with a throwing getter. Move storage acquisition inside the exception handlers and fall back to an in-memory save.

7. CONFIRMED — [src/ui/store.js:30–34](src/ui/store.js:30), [src/ui/debrief.js:70–72](src/ui/debrief.js:70). Storage quota errors and other failed writes are silently ignored. Players still see “Saved to your notebook” and can lose the entire session on reload. Check `writeSave()`'s return value and display a persistent warning when saving fails.

8. CONFIRMED — [src/ui/store.js:62–89](src/ui/store.js:62), [src/ui/canvas.js:113](src/ui/canvas.js:113), [src/ui/ruler.js:16–19](src/ui/ruler.js:16). The saved-build repair leaves malformed channel lists, non-array drugs and edges missing receptors intact. For example, `channels: {}` in 1-3 or `drugs: {}` in 6-2 throws while drawing the ruler. A missing receptor can throw while drawing an edge label. Normalise these arrays and discard malformed edges before mounting the level.

9. CONFIRMED — [src/ui/canvas.js:64–85](src/ui/canvas.js:64). Different receptors connecting the same two nodes have identical paths and hit areas. The later synapse intercepts clicks meant for the earlier one. This occurs in the reference circuits for 2-1 and 2-4. Give parallel edges separate curve offsets or provide a chooser for overlapping synapses.

10. CONFIRMED — [src/ui/level.js:195–204](src/ui/level.js:195), [src/ui/debrief.js:36–47](src/ui/debrief.js:36). Solve a level, change the circuit, fail a run and reopen “Reveal and notebook”. The modal announces “All tests passed” alongside the failed circuit's score. Use the current score only when the result passes and is fresh. Otherwise show the saved best score, labelled accordingly.

11. CONFIRMED — [src/ui/level.js:155–157](src/ui/level.js:155), [src/ui/level.js:238–253](src/ui/level.js:238). Give a drug in chapter 6, then undo or Clear. The top switches update, but the left palette still shows the drug as active. Refresh the palette's drug states on every build change.

12. CONFIRMED — [src/engine/rate.js:476](src/engine/rate.js:476), [src/engine/rate.js:553–558](src/engine/rate.js:553). Rate-engine noise comes from one shared random stream assigned in node-array order. Swapping the first two nodes of the 6-1 reference build changed the noisy-night result from one switch to three, turning a pass into a failure. Give each population a seeded noise stream keyed by its stable ID.

13. CONFIRMED — [src/engine/spiking.js:179–184](src/engine/spiking.js:179). Repeated addition of fractional interspike intervals emits extra spikes at exclusive endpoints. Both 300 Hz, 100 ms reward trains used by 4-5 produce 31 spikes instead of 30, with the last timestamp rounding to the excluded endpoint. Calculate times from an integer spike index and apply an endpoint tolerance.

14. CONFIRMED — [src/engine/spiking.js:495–513](src/engine/spiking.js:495). Independent `drive` trains are seeded by destination ID alone. In 3-4, adding an NMDA projection beside an existing AMPA projection gives both edges exactly the same random train. I reproduced 462 duplicate input timestamps. Include the receptor or stable edge identity in the random-stream key for both simulation and recording.

15. CONFIRMED — [src/ui/level.js:223–229](src/ui/level.js:223), [src/ui/store.js:170–174](src/ui/store.js:170). A first successful run immediately simulates the entire reference circuit again on the main thread. The two 4-4 simulations took approximately 1.63 seconds combined in Node here, before rendering. Precompute reference scores or calculate them asynchronously outside the interactive run.

16. CONFIRMED — [src/game/validate.js:30–36](src/game/validate.js:30), [src/game/run.js:74–77](src/game/run.js:74), [src/ui/store.js:178–183](src/ui/store.js:178). Both score functions count editable starting edges, while the limits exclude them. I validated a passing 4-4 circuit with 20 edges against its displayed limit of 14. Use the same definition of chargeable parts for validation and scoring, adjusting level limits if necessary.

17. CONFIRMED — [src/game/validate.js:58–89](src/game/validate.js:58), [src/game/validate.js:112–115](src/game/validate.js:112). Hand-edited builds can claim `fixed: true`, override sealed directions, supply arbitrary neuronal options or reuse a port. A passing 1-1 circuit scored zero synapses when I marked its edge fixed. Three extra fixed pyramidal cells also bypassed 2-2's two-cell limit. Derive fixed status and seals from the level, restrict options to permitted fields and reject duplicate ports.

18. CONFIRMED — [src/game/validate.js:84–127](src/game/validate.js:84). Edge IDs need not be unique, and merely matching a starting edge ID exempts a projection from multiple checks. In 4-1 I added a second edge named `us` from the sealed shock input, with NMDA, STDP, strength 3 and a 500 ms delay. Validation returned no errors. Reject duplicate IDs, compare all protected fields and apply exemptions only to the matching level-provided edge.

19. CONFIRMED — [src/game/validate.js:107–154](src/game/validate.js:107). The validator accepts unoffered maps, arbitrary initial weights, learning-rate multipliers, adaptation overrides and drug doses. I validated a negative `w0` in 5-6 and duplicate levodopa with a negative dose in 6-2. Whitelist player-editable edge fields and require unique drug IDs from the palette.

20. CONFIRMED — [src/game/validate.js:177](src/game/validate.js:177), [src/engine/rate.js:289](src/engine/rate.js:289). Omitting strength in a pasted 5-6 build passes the strength-1 rule, but the rate engine starts that synapse at strength 2. I confirmed the first recorded weight was 2. Use one shared default or require explicit strength before simulation.

21. CONFIRMED — [src/levels/ch5.js:376–383](src/levels/ch5.js:376), [src/game/validate.js:163–166](src/game/validate.js:163). A saved 5-3 build with an obsolete but registered node and an outgoing edge throws when the anatomy rule indexes `TILE_NAME[e.from][0]`. Validation fails before the player can repair the circuit through normal edits. Guard unknown endpoints in the rule or skip dependent rules when structural validation has failed.

22. CONFIRMED — [src/ui/notebook.js:36–38](src/ui/notebook.js:36), [src/game/save.js:55–57](src/game/save.js:55). Corrupted export settings can break the notebook or unexpectedly include told statements. `exportExclude: {}` throws in `new Set()`, and `exportTold: "false"` enables told cards. Normalise exclusions to an array and require `exportTold === true`.

23. CONFIRMED — [src/ui/experiment.js:116–127](src/ui/experiment.js:116). If either experiment simulation fails, the observation is still recorded and exported, and the next debrief skips the experiment. Record completion only after both simulations return usable results, and offer a retry on failure.

24. CONFIRMED — [src/ui/experiment.js:141](src/ui/experiment.js:141), [src/ui/scope.js:357–358](src/ui/scope.js:357). Experiment panels silently discard every readout after the third. This drops supplied measurements in 4-2, 4-4, 6-4 and 6-5, including the day-after-withdrawal measurement in 6-4. Render the full readout list in a scrollable region.

25. CONFIRMED — [src/ui/inspector.js:102–114](src/ui/inspector.js:102). Once a receptor is selected, pressing Enter on the focused Cancel button creates the synapse. Enter on a strength chip can also submit the previous strength before the chip's click handler runs. Let buttons handle Enter through their native click behaviour.

26. CONFIRMED — [src/ui/debrief.js:66–77](src/ui/debrief.js:66). Choose an incorrect answer and then the correct one within 320 ms. The old timeout clears the newly correct, disabled dropdown, leaving a completed statement displaying a blank. Cancel the pending reset when the answer changes or check `got[k]` before resetting.

27. CONFIRMED — [src/ui/canvas.js:168–217](src/ui/canvas.js:168), [src/ui/palette.js:146–168](src/ui/palette.js:146). Interrupted pointer gestures have no cancellation cleanup. A cancelled drag can leave a node moved outside history, a wire active or palette drag listeners waiting for another pointer release. Handle `pointercancel` and lost pointer capture, restoring the original position and removing temporary elements and listeners.

28. CONFIRMED — [src/ui/debrief.js:14–21](src/ui/debrief.js:14), [src/ui/help.js:5–9](src/ui/help.js:5). Both dialogs move focus inside but allow keyboard navigation into the underlying game. Closing them removes the focused element without restoring focus. Make the background inert while the dialog is open and restore focus to the invoking control on close.

29. SUSPECTED — [src/game/cards.js:56–63](src/game/cards.js:56). The TSV writer leaves double quotes unescaped. A future question beginning with a literal double quote can be parsed as an unterminated quoted field, consuming subsequent rows. Quote fields containing double quotes and double their internal quotes. The current 168 entries have unique IDs and questions, and the default export correctly excludes all 27 told entries.

30. SUSPECTED — [styles/level.css:94–96](styles/level.css:94), [styles/level.css:112–124](styles/level.css:112). At 1366×768, the five test buttons in 5-4 require approximately 826 pixels, exceeding the available header width. Hidden overflow can clip the last test and longer failure explanations. Allow horizontal scrolling for test buttons and vertical scrolling for readouts. This finding is based on CSS dimensions, without a browser measurement.

npm test passed — 424 tests, 0 failures, 0 skipped, 20.27 seconds.
