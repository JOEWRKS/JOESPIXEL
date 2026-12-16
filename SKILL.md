---
name: joespixel
description: "Generate, edit and verify pixel artwork from the user's concept and references. Use for pixel characters, portraits, props, icons, environments and sprites requiring a fixed grid, palette, one-dot contours and direct saved-image review; not ordinary UI layout or general illustration."
metadata:
  version: "2.26.0"
---

# JOESPIXEL

Before starting work, read the [production procedure](references/workflow.md); when building an execution file, check the [input contract](references/input-contract.md).

## Rule 1 — Do not rationalize a defect into approval

**If damage to a required form is visible, the verdict is `FAIL`; if the evidence for judging whether a requirement is met is insufficient, it is `UNVERIFIED`. Check counter-evidence before evidence for passing, and do not offset it with the success of other checks.**

- Before looking at the result, define from the user's conditions and the source the **forms and relations to keep, the details that may be omitted, and the failure conditions**. Do not lower the criteria to fit the result or widen the allowed omissions after the fact.
- Judge technical specification, form fidelity to the source, and whether saving changed nothing, separately. The presence of a color is not form preservation, and zero changes is not proof of quality. Overall approval requires every required item to pass.
- For eyes, hands and outlines, compare not only the presence of the parts but their **size, proportion, position, connection, gaps and relations to one another**. For occluded limbs, compare the planes running from the shoulder/pelvis to the joints and hands/feet, and their front-back order. Do not cover a local defect with success in one area, an average score, or its being less visible at full-body view. Do not turn the source's intended asymmetry into forced symmetry either.
- ‘It's pixel art, so it can't be helped’, ‘it still reads’ and ‘acceptable simplification’ are not grounds for approval. Even a detail designated in advance for omission is a failure if it changes a required form, expression, gaze or grip relation.
- Compare the actual concept image, grid draft and saved PNG at corresponding positions and at the same display scale. Look at both the whole and the enlarged areas. If the generated concept image has changed, do not reuse an earlier capacity test or another character's success as evidence that the new concept image's form passes.
- For each required item, record separately **observed difference → applied criterion → reason for the verdict → corresponding comparison evidence**. Do not copy numbers or the same PASS sentence across several items to make them look like independent review. Do not adjust scores or tolerances after the fact to fit the result either.
- If visual damage conflicts with an automatic PASS, that visual item is FAIL. Identify the first-loss stage and compound causes, then fix and re-verify. Do not protect, lock or deliver a draft in which required damage remains.
- Work time, tokens, iteration count and previous completion reports are not approval criteria. If a defect is found in a result already passed, withdraw the verdict and leave a correction record that does not overwrite the previous record. Do not re-approve before rechecking the fixed result and the affected adjacent areas.

This rule is the agent's duty of judgment. Do not report that an image quality check or automatic blocking has been implemented merely because the rule was written down or a review form was filled in.

## First-time installation setup

The repository root is the skill, and the folder name is `joespixel`. The execution tool decides the install location (Codex: `~/.codex/skills/joespixel`, Claude Code: `~/.claude/skills/joespixel` or the project's `.claude/skills/joespixel`). Pass `--path . --name joespixel` to the Codex installer. Do not make the user rename the folder or operate the terminal directly. Install the locked dependencies with `npm ci --ignore-scripts` in the skill folder; installation is complete only when `node scripts/check-install.cjs` prints `READY`. If it prints `NOT READY`, do not report completion until the printed cause is resolved. Given the same concept image and inputs, the dots the scripts produce are the same on any tool or OS (CI confirms this by reproducing real cases). Image generation and visual review are handled by the execution tool's image tool and model, so their quality may differ from tool to tool; if there is no image tool, get the source from the user.

## Top-priority judgment

Use the user's concept, the source and the current fixed conditions as the basis. Past successful outputs are comparison material and do not replace the inputs of a new generation. Do not force a specific character, chibi proportion or color count as a default.

Trace a defect to **how the design of the source/draft, the grid's representational capacity, coordinate placement, color roles, the spatial collision of lines and planes, and saving/enlargement acted together**. Find the first-loss stage and contrasting evidence, and distinguish observed facts, hypotheses and confirmed causes. Do not accumulate corrections without new evidence or widen the investigation into unrelated scope.

Do not cut review short by a fixed per-stage token allocation or attempt count. Put work into the observation and comparison that the evidence and pass conditions require. Do not claim to have changed system execution limits or reasoning settings.

## Production order

1. Request/source analysis: Distinguish proportion, pose and material, and separate required forms from omittable details. Turn the subject into a character only when requested.
2. Non-pixel concept image creation and review: Make a concept image of smooth planes and curves and check it against the source. Do not generate fake dots or stairs first. The concept image's outlines must actually be drawn. Do not use a line-less reference such as a photo, 3D render or painted picture as the concept image as-is; make a concept image with outlines drawn in the same form, proportion and material. The converter blocks it if the silhouette's line ink ratio is below 60%.
3. Material and boundary role assignment: Distinguish the ownership and occlusion order of planes such as hair, skin and eyes, and distinguish outlines, contact lines and decorative lines. Leave an executable observation table and a separation PNG.
4. Grid capacity selection: If a size is specified, test that grid; if not, compare candidates. Check whether the required lines and the planes and gaps on both sides of them coexist, then fix the grid. Measure every pair of neighbouring features that must stay apart (brow/lash, lash/glasses rim, moustache/mouth, finger gaps) with `scripts/separation-capacity.cjs`. A `LIMIT` cannot pass: at a fixed size, stop and report the measured gaps with the options (larger grid, closer crop, proportion change on request) instead of drafting and retrying. Every side of each visible eye, of each `formPolicy` region, of the required `mouthRegion` and of each closed lens rim that has a dark neighbour within two cells must be crossed by a declared pair; `prepare` refuses a side that is skipped, and only a measured empty band exempts it. Then show the user the one table from `separation-capacity.cjs --packet CONTRACT.json` and ask once. Continue only if the user accepts every merge in it (`acceptedSeparationLimits`).
5. Joint line/plane placement design: Secure space for required lines first, but reject any placement that eliminates connecting planes, ends, gaps or eyes. Distinguish in the concept image the lines that are needed from the fine lines to omit, and leave evidence of the executed placement.
6. Grid draft rendering: Render the assignments of stages 3–5 once with `source-region-area/joint-source-band`. Do not overlay new lines on existing lines or reclassify protected planes afterward.
7. Visual review against the concept image: Compare the whole, the parts, actual size and integer enlargement. If there is a defect, return to the first-loss stage and run again. Do not paint over at this stage. For each `shade-tone@` finding in the review record (a wide plane brighter than the line but classified as ink), decide by looking at the concept image. If it is that material's shadow, add a shadow color to the palette and run again. If it is a truly black mass, resolve it by recording the observation evidence. This item cannot be deleted from the review record.
8. Finalization and save review: Lock the reviewed grid PNG and copy it as-is. Reopen the saved file and confirm the grid, palette, lines and dot array, and that the enlarged version is identical.

A new concept image is `illustration`. Stages 2–5 use the same concept image. The test arrays of stage 4 are for capacity comparison; stage 6 produces the production draft. When the concept image changes, redo the later checks. Do not reconvert a file that already has an exact native grid.

## Conditions that cannot be changed

- One logical cell is one color of the fixed palette. Use the same grid for all parts and enlarge by integer nearest-neighbor. Partial alpha, interpolation, gradients and arbitrary dithering are forbidden.
- Do not confuse dot size with line width. Do not group cells into 2×2 to make a 1-dot line look thicker, and do not use a smaller grid only for the eyes or hands. Distinguish normal pupils, shading and fill planes from line clumping.
- Split line/plane ownership, using `source-stroke-fill` for eyes and `source-path` for interior lines such as the mouth, and place them on the same grid. Protected areas are also subject to the line check on the actual saved file. Do not misclassify a wide black pattern in the source as a border and thin it.
- Check the actual width, connection and stair flow of the existing and new lines combined, in the saved RGB. Joints and protected areas are also subject to review. Bulk deletion of dark colors, forced connection of bright gaps and duplicate lines over existing lines are forbidden.
- Skin is at most 3 colors among the observed light/base/dark, and the base plane is preserved. Blush uses an appropriate color as a separate role or is omitted. Do not arbitrarily change the shading placement or the light source.
- Eyes follow the composition and relations present in the source. Observe the contact/proximity/separation of eyebrows, eyelashes and eye rims; do not force white gaps or widen spacing on the grounds that their roles differ. Do not change the eye's proportion, tilt or upper shape for the sake of highlights or line separation. Judge the form and shading of the nose/mouth, and the hand's skin planes/bending/gaps/contact, together as well.
- The iris partition starts below the eyelid band. If the iris color differs from the eyelid color, give the dark pupil and iris rim the `pupil` role (and `iris-dark` if needed). If the iris partition allows only an eyelid of a different color, the pupil is classified as eyelid and a small eye becomes a black band, and the run blocks it. When moving an approved eye setting to another face, measure the colors and band position again ([input contract](references/input-contract.md)).
- Destination dot specification, manual painting over, character-specific branches and swapping the sampler mid-run are forbidden. Only observation regions in source coordinates are allowed. Changing a user-fixed condition requires a separate instruction.
- A material's allowed colors and an object's connecting planes are separate things. Keep the allowed colors regardless of the observation piece ID, and list in `surfaces` only the connecting planes that need a shared contour. In a partial edit, bind `preserveOutside` to the baseline and run record of the same concept image, and do not use write protection as a geometric obstacle or as an exemption from line checks.
- Decide color planes once, under the material constraints. Fills around the eyes and mouth and after line moves also use this result and are not repainted with source RGB. If line placement moves a plane, leave the actual boundary assignment record together with color and connection checks. If a later stage covers a required feature assigned earlier, stop at that stage.
- For fill planes of joints, clothing and shading that overlap the outline color, assign `geometry: fill` to the region confirmed in the source. Do not turn a plane into a line because it is narrow. Keep both the plane's color/connection review and the review of the surrounding 1-dot line.
- Before material assignment, check object ownership and occlusion order in the source. A draft that mistook a foreground structure for an arm guard is not fixed with color-plane protection; fix it in the generated concept image. Preservation outside the scope of a partial concept image edit is allowed only by a new contract that has verified actual pixel identity between the previous and current concept images.

## Completion conditions

Image generation and generative editing use the currently available image tools and the actual source. This skill's code alone cannot generate original art or automatically recognize semantic regions.

The official save path is `run-pixel-workflow.cjs prepare → lock → finalize → verify`. Before `lock`, review the loss from concept image to grid draft and the actual line width. After locking, line re-extraction, re-placement and resizing are forbidden. Do not hide that a 10px line in the concept image was placed as 8px and report it as preservation success. Unrun or missing checks are `UNVERIFIED`, and if there is a defect, return to the cause stage. Low-level output and past runs without a lock cannot bypass the delivery path.

Technical specification pass, visual quality and user adoption are separate. Do not claim form restoration from changed-cell counts or code tests. Report only confirmed partial improvement as partial improvement, and do not submit a result in which required defects remain as a finished version. When stopping incomplete, the intermediate result to show is the latest `prepare` output that has gone through line placement. Plane, capacity and eye exploration images from before line placement are drafts with broken outlines, so do not present them instead, even if a later stage has other defects. State which run the output comes from, together with the remaining defects. If there are actual tool, permission or input constraints, state the incomplete scope precisely.

In the result, present the actual image, the changes confirmed, the verification scope and the remaining limits. Write reports to the user in the language the user writes in. Do not infer permission for new packages, external services or GitHub operations from this skill.
