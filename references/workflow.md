# 8-stage production contract — 2.26.0

New production follows the order below. The number of stages and the check figures do not guarantee visual quality. If a required form is damaged, return to the first-loss stage. User instructions take precedence over form; report separately, with evidence, any part that is impossible on the specified grid.

| Stage | Input → output | Pass condition |
| --- | --- | --- |
| 1. Request/source analysis | Actual source → conditions and required/omittable list | Proportion, pose, expression, object relations and failure conditions are stated |
| 2. Non-pixel concept image | Source and conditions → smooth concept image | Eyes, mouth, occlusion and material are checked directly against the source |
| 3. Material/boundary assignment | Same concept image → observation table and ownership map | Plane ownership, outline/contact/decorative lines and protected features are distinguished |
| 4. Grid selection | Concept image and roles → comparison of actual candidates | Required lines, planes and gaps coexist; a specified size is not changed arbitrarily |
| 5. Joint line/plane placement | Ownership and grid → executed placement record | Required lines are assigned together with connecting planes, ends and spacing, and collisions are resolved |
| 6. Grid draft | Finalized assignment → native PNG | The assignment is reflected in the rendering and does not invade prior ownership such as the eyes and mouth |
| 7. Visual review | Concept image and draft → per-part comparison verdict | The form actually improves in the whole and enlarged views, and other parts do not regress |
| 8. Finalization/save | Locked draft → saved PNG and receipt | The PNG is reread before and after copying to confirm the array, grid, palette and actual lines |

## 1–2. Analysis and concept image

Do not add characterization, chibi conversion or proportion changes without a request. The roles of the character source and the new concept image are separate. Do not cover wrong object ownership or occlusion that originates in the concept image with converted lines. For an occluded arm, check the visible segments on both sides, the occluding object, and the position where the boundary disappears behind it.

The concept image is an illustration. Do not generate fake pixels first and then fit them back to the grid. Distinguish preservation and integer enlargement of an exact native-grid file from this reconversion path.

## 3. Material/boundary observation

Even the same RGB can have different roles: line, shading or fill. Distinguish similar colors of skin and hair, and the overlap of eyes and bangs, by the coordinates and samples of the current concept image. Do not assign a whole observation rectangle to the eye or skin. Skin is at most 3 colors; judge blush, highlights and nose shading separately.

materialPlan is bound by hash to the concept image/palette/grid/feature policy. Compile the observation map from the execution plan and check it against the concept image. Do not claim that the code automatically recognizes meaning. source roleWitnesses detect omissions of known hair/skin ownership, but they are not approval of the overall form.

## 4. Grid capacity

If the size is user-specified, actually test that size as user-fixed. If unspecified, compare at least two sizes with the same concept image, canvas, occupancy and palette. Save the native image, the integer enlargement and the actual line mask. For each candidate, check the overall contour, 1-dot width, open/closed gaps, required facial features and fidelity to the concept image.

A candidate in which only the lines remain and the planes disappear does not pass. Distinguish a global resolution shortage, wrong ownership and a placement collision. Do not generalize a capacity shortage for some fine parallel lines into the cause of damage to the entire bangs.

Measure separations between neighbouring features from the source before drafting: `node scripts/separation-capacity.cjs SOURCE.png REQUEST.json --cell N`. A `LIMIT` means the source gap is narrower than the grid can keep without moving a feature; later placement, review and retries cannot fix it. At a fixed size, stop at this stage and report each limited pair with its gap and cell size and the user options: a larger grid, a closer crop, or a proportion change if requested. Do not draft and retry. Pairs that touch in the source (`sourceTouching`) are not a grid problem: report them as faithful merges for the user to accept.

Declare `mouthRegion` when the eyes are visible. Then declare a pair on every side of each visible eye, of each `formPolicy` region and the mouth region, and of each closed lens rim (`overlayObjects`) that has a dark neighbour; `prepare` names any side you skipped. Then run `separation-capacity.cjs --packet CONTRACT.json` and ask the user once with that table: accept all the listed merges at this grid, or choose a grid, crop or proportion change. Do not ask pair by pair, and do not decide for the user.

Declare small shapes through their gaps: a ring's centre between its sides, and a star's notch between two arms with `polarity: "dark-gap"`.

After a draft, a pair that fits the grid but merged is a conversion loss (`LOST` in `run.json`). A pair that fits but whose features disappeared is `VANISHED`: re-derive the material regions, add `lineMarks` if a thin mark is still missing (a thin line inside an area-placed eye is `EYE_AREA` instead, a review finding); trace it with `--trace` to the first stage that merged it and return there. Do not review it away.

## 5. Joint line/plane placement

Assign required lines first, but do not promote every black sample to a required line. Distinguish outlines, object contacts and main strand boundaries from decorative/highlight/fine duplicate lines. Record omission decisions first, from observation of the concept image.

In lineLayouts, record the region in source coordinates, the path and the connecting planes. Each plane's axis is an observation of the direction from the body toward the tip, not destination pixels. The shared placer evaluates path candidates within half a dot together with the adjacent planes. Reject a candidate if a required plane is broken, a skin gap is erased, a protected feature is invaded, or 2×2 line clumping occurs. If no valid candidate exists, record the failure; do not change the grid or create lines that are not in the concept image.

Pass the placement result to the renderer as line/fill ownership. Replace the existing lines in that region, and do not let later line restoration or curve cleanup cover it. Keep the actual corners, joints and gaps outside the region, and the existing rules. Duplicate ownership between surfaces and lineLayouts is blocked.

For work that needs source observation paths, state that fact in the result. Do not add character names, destination dot coordinates or dedicated correction branches to the code.

## 6. Rendering

On the fixed grid, keep the material constraints and feature ownership, and composite lines and planes with joint-source-band. Use anchored-source-curve only for candidates that keep the actual corners, joints and gaps. In the saved RGB of the existing and new lines combined, check width, omissions, residual ink, external exposure and plane connection.

Distinguish the line replacement range from the object's occupied range. Keep wide black materials and joint shading as geometry: fill. Fill vacated line cells with the material of the same side; do not cover them with another plane or by reclassifying source RGB. Do not exempt fill, eye and mouth protection from the actual line check either.

## 7. Direct comparison and return to the cause stage

Compare the source/concept image, the grid draft and the existing version at the same position and display scale. Look at the whole, actual size and integer enlargement. For each item, record the observed difference, criterion, reason and evidence separately.

- Bangs: connection of strand planes, tip direction, skin gaps, relation to the eyes.
- Eyes: each eye's proportion, tilt, gaze, iris plane, highlight, contact relation of the upper line.
- Skin/mouth: base plane, shading ownership, light/shade of the nose, overall mouth curve and expression.
- Hands/clothing: finger planes, bending, gaps, object contact, occlusion order, normal highlights.
- Outline: actual width, omissions, stair flow, corners, joints, external protrusion.

Zero changes is evidence of preservation, not evidence of improvement. If visual damage conflicts with an automatic check, the visual item is FAIL. Stage 7 does not edit the image. Fix the cause in stages 2–6 and rerun everything after it.

## 8. Saving

Use prepare → direct review → lock → finalize → verify. lock reproduces the draft from the concept image and the placement record and compares it with the reviewed PNG. finalize only copies the locked PNG and leaves the stage 8 save review record. verify rechecks the binding between the saved file, inputs, code and review record, and the actual dot array.

Unrun or missing checks are UNVERIFIED and block the lock. Do not lock a result in which required visual defects remain. Report technical pass, visual judgment and user adoption separately.
