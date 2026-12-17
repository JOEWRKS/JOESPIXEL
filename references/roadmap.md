# JOESPIXEL work roadmap — 2026-12-14

Basis: the 32-image Codex check on 2.26.0 (0 finished), replays of the recorded runs, and the open items in [claude-handoff.md](claude-handoff.md). Every number below was measured on recorded runs. Scripts and request files are in `D:/JOEWRKS/.claude-worktrees/_data/2026-12-13-px-runs-cx/diagnosis/` (local only).

## 1. Conclusion

The 0/32 result is not mainly a converter bug. Four layers act together:

| Layer | What it is | Share of the failures |
|---|---|---|
| L1 Physical capacity | Source gaps and shapes smaller than one cell | Main cause of the face merges |
| L2 Observation variance | Paths, pairs and windows typed by the agent; checks that accept text are passed with text | Decides run-to-run quality |
| L3 Converter loss | The conversion loses something the grid could hold | One confirmed case (double rim) |
| L4 Process | Stopped only at the final review; five retries per image | Cost and wrong attribution |

At a fixed 128×192 grid with source proportions, L1 cannot be fixed without user input. The tool's job is to prove the limit early, say exactly what the user can choose, and keep L2 and L3 from adding loss on top of it.

## 2. Problems, causes, decisions

| # | Problem | Measured cause | Layer | Decision | State |
|---|---|---|---|---|---|
| P1 | Neighbouring face features merge (brow/lash, lash/rim, rim top/lash, moustache/mouth) | Source gaps 2–5 px (median); the cell is 8 px. 7 of 7 flagged pairs are LIMIT; 3 controls are FITS. All are already merged at area placement, the first raster stage | L1 | Prove the limit at stage 4 and stop. The user picks a grid, a crop, a proportion change or acceptance | Done: PR #8, `881ba9f` |
| P2 | Three of those pairs touch in the source itself | No 2 px cell keeps them apart (img1 lash/rim side, img3 right rim top/lash, img4 right brow/lash) | L1 | A merge is faithful. Only acceptance resolves it; never a retry | Done: `sourceTouching` in `881ba9f` |
| P3 | Lines look 2–3× heavier than the source (dark area ×1.7–2.6 in faces) | Source strokes are 2–4 px; a one-dot line is 8 px. 86–94% of ink cells hold ≥13/64 source ink. The weight is the minimum line, not a placement error | L1 | Not a converter defect. Weight can drop only by omitting lines (P4) | Closed as a cause |
| P4 | Hair strands crossing lenses and eyes become an ink net (img1; ranger, round 4) | Upper bound measured 2026-12-16. On a diagnostic copy of img1, all 449 dark pixels right of the right lens, except the rim and the eye, were removed, and the material regions were re-derived. Dark cells in that 5×9-cell area fell only from 23 to 17; 5 cells outside it also changed. The two-column mass at the lens edge stayed, because it is the lash end and the rim inside the eye rect. The removal also deleted the hair's own outline, which real omission must keep | L1 | No omission tool. Even removing every line around the lens leaves the merge; what remains is capacity (P1, P5) | Closed |
| P5 | Thin black overlay rims are drawn twice (img1 right lens) | Not drift (corrected 2026-12-16). The declared centrelines lie on the rim colour within 1.5 px for 81–100% of samples (img1) and 92–100% (k4). The misses are where hair covers the rim. The earlier "17–36% beyond band" counted the nearest dark run, which is often a hair strand or the lash. At the right lens's outer side the rim, the hair outline and a strand fall inside one cell, so they become a two-column black mass | L1 | Capacity, like P1. Each closed overlay path is a coverage region; inside its bands the rim counts as one dark line (otherwise ink-gold-ink reads as two neighbours, and a prototype flagged every side). Measured: img1/3/4 lenses have 7/8/5 sides with a neighbour; img1's right-lens outer side measures LIMIT (0.30) | Done: coverage regions |
| P6 | Sub-cell shapes collapse (img2 star tips; mechanic chest button, knight rivets, finger joints, 4 px mouth arch) | Measured 2026-12-16. Shapes fail in two different ways. (a) Capacity: the notch between two arms of img2's large star keeps apart only at 256×384; measured as a dark gap it is LIMIT. (b) Ownership: the knight's shield rivet ring has a 14 px centre that FITS at 8 px, yet the draft drops the ring entirely (absent), because the recorded plan, from an older derivation, gave the 3 px ring to steel. Re-deriving with the current `derive-material-regions.cjs` draws it as a 3×3 ring with a light centre (KEPT), so VANISHED has a working fix path. Rings that rendered well measure FITS and KEPT: mechanic pocket button, buckle disc, img2 overall button | L1 / L2 | (a) goes through the separation gate with `polarity: "dark-gap"`. (b) is `VANISHED` after prepare, and lock refuses it | Done: R4 |
| P7 | Separation pairs depend on the agent's declaration; `[]` plus one reason passes | Same failure mode as rounds 7–9: checks filled with text are passed with text | L2 | Generate candidate pairs from the eye and form rectangles the contract already declares. Prototype: 8 LIMIT pairs found with no extra text, but wide windows are often UNVERIFIED and it missed img3 rim top/lash and img4 moustache/mouth | R1 |
| P8 | Merges counted as conversion defects; five retries per image | Stage 4 never measured separations | L4 | Stage-4 gate; `separationSurvival` in `run.json`; LOST blocks lock; accepted limits stay as review findings | Done: PR #8, `881ba9f` |
| P9 | img1 brow/lash: 0.5 → 0 at eye placement | Only 2–4 cell lines, inside a LIMIT pair (0.46) | — | Not a confirmed converter loss | Closed |
| P10 | Tone separation as a fix for P1 | In the source, the merged features are nearly the same colour: ΔL 3–31, most ≤15 | — | Tone separation would invent contrast. Opt-in stylization only (R6) | Closed as a default fix |
| P11 | Release notes say "cause under investigation" | Cause now measured | L4 | Update after R1 lands | R7 |
| P12 | Earlier open risk: observations are typed, no automatic semantic recognition | Root of L2 | L2 | Replace typed geometry with source measurement wherever a measurement exists (R1, R2, R3). Keep typing only for meaning | Ongoing direction |

## 3. Roadmap

Order: dependency first, then value. Every item is accepted only on its stated measurement. A passed test is not visual adoption; the user adopts pictures.

| Step | Work | Depends on | Accept when |
|---|---|---|---|
| R0 | PR for `881ba9f` (survival, grid suggestion, stage names) | — | CI 8/8 |
| R1 | **Side coverage with measured exemptions** (replaced automatic discovery, see below). Done on `claude/separation-coverage`. Each visible eye rect and mouth/nose region needs a declared separation on every side that has a dark neighbour within two cells. Only a measured empty band exempts a side; a reason text does not. `prepare`/`lock` refuse missing sides | R0 | Met. img1/3/4 contracts, even with the 7 known pairs declared, are blocked on 7/9/3 missing sides. The adopted mechanic and knight are blocked on 4 and 5 missing sides; their band windows include 2 and 3 LIMIT sides (a hair line or outline beside the eye). Those now go to the one-time user acceptance (decided 2026-12-15) |
| R2 | **Overlay centreline snapping — dropped (2026-12-16).** Built and measured. It moved 0–9 of 72–113 samples per path, cut no beyond-band share (img1 thin rim 17–36% before, 20–40% after), and at the right lens jumped onto a hair strand. The declared lines were already on the rim (see P5) | — | — |
| R3 | **Measured strand omission — dropped (2026-12-16).** The upper bound (P4) gains 6 of 23 cells, deletes structural lines, and leaves the merged mass. Line ink comes from the material regions, not the source pixels: editing the source alone changed 0 cells until the regions were re-derived | — | — |
| R4 | **Small shapes through separations.** Done on `claude/overlay-snap`. Separations take `polarity: "dark-gap"` for notches between light parts. `separationSurvival` marks a FITS pair whose features are missing on half or more of its cell lines `VANISHED`, and lock refuses it. Area-recall and notch-recall metrics on whole shapes were tried first and dropped: a star and a disc scored alike (0.82 vs 0.87), and colour-flood segmentation leaked out of the star | R1 | Met. img2 large-star notch is LIMIT (fits at 256×384). Knight rivet ring: FITS, then absent on the adopted draft, so VANISHED. Mechanic pocket button, buckle disc and img2 overall button: FITS and KEPT. The small star's notches were UNVERIFIED with the windows tried (redraw needed) |
| R5 | **User decision packet.** Done with R1: `separation-capacity.cjs --packet CONTRACT.json` writes one table per image with each pair's gap, `fitsAt`, `sourceTouching` and side coverage. The user answers once for all LIMIT pairs | R1 | Met. Dark-gap pairs carry their polarity. The crop option gives the source box that holds every non-touching LIMIT pair at the same native size; on img4 that is 256×384 at cell 2, and R-brow-lash stays merged because it touches in the source |
| R4b | **End-to-end replay (img4, 2026-12-16).** The recorded img4 contract was rebuilt with the current code. It got a `mouthRegion`, the 4 known pairs, and band windows for every other MISSING side; UNVERIFIED windows were redrawn by halving or shifting. Every LIMIT got a SIMULATED acceptance. `prepare` reaches `GRID_DRAFT_AWAITING_REVIEW`. The first replay showed three lock blockers, and checking them found two tool faults. (1) Painting the rim band pure black pulled the window's Otsu cut to 35 and turned the bag-flap edge (luminance 40–60) into "gap". Fixed: the band now takes the rim's darkest ink. (2) The buckle LOST and both eye-side VANISHED were each judged from one cell line. On the buckle row the source gap is 8 px, exactly one cell. Fixed: a single-line LOST or VANISHED is `SINGLE_LINE`, a review finding rather than a block. A "mid-tone line bridges the gap" rule was tried and dropped: it flipped the eye-to-eye control to LIMIT, and the tightened version left the buckle unchanged | R1–R5 | Lock gates pass. Remaining: the visual review (3 single-line findings and 7 accepted limits to name), then repeat on img1 and img3. Evidence: `diagnosis/e2e/` |
| R4c | **img1 and img3 replay (2026-12-17).** Both reach `GRID_DRAFT_AWAITING_REVIEW`. The first pass had four lock blockers. (1) img1 left eye: the 1–3 px lower-lid line under the iris is missing from the draft from area placement (02) on. This is a real loss, and `VANISHED` is right. The fix is a `lineMarks` or region re-derivation, not the gate. (2) img1 right eye below, and (3) img3 right lens below: a 9–10 px gap next to a 3 px line. The only cell that is mostly gap is also the line's centre cell, so the measure called it `FITS` and the draft merged it. Fixed: a gap cell must not be either feature's centre cell. Both pairs are now `LIMIT`, so they reach the decision packet. Of the 36 regression pairs, only the img4 replay pairs changed (eye-right-right is now LIMIT; two gold-rim bands are now UNVERIFIED and get redrawn). Cost: img3 has 4 more `LIMIT` pairs to accept, and 2 of them the draft actually keeps. (4) img3 left lens right side: the replay's band crossed the glasses bridge, which joins the lenses in the source. Placed above the bridge it is `KEPT`. The contract now says a band must avoid joins that are in the source. After the fix, img3 has no blocker. img1 keeps one `VANISHED` (the lower lid), which is real. | R4b | Remaining: add the img1 lower-lid line as a lineMark and re-run; visual review of all three drafts |
| R6 | **Opt-in stylization** (only when the user asks): face-feature proportion exaggeration, tone separation. Each records exactly which cells moved or which colours it invented | User request | Never active without the request text, enforced like `acceptedSeparationLimits` |
| R7 | **Release.** Merge, bump the version, update the release notes and the installed skills | R0–R2 at least | `check-install` READY on the exported archive |
| R8 | **Field check with Codex.** Paid; run only on approval, with the run count stated | R7 | Agents stop at stage 4 with numbers instead of retrying. R1 pairs appear without declarations. The 32-image result is the control arm |

### R1 automatic discovery, measured and dropped (2026-12-15)

Three prototypes were run on the recorded img1/3/4 contracts. The pairs and controls are the ones in §2.

| Prototype | Result |
|---|---|
| One window per side of each eye | 8 LIMIT found with no declarations, but 4 of 8 sides UNVERIFIED in img3. Missed img3 left rim top/lash and img4 moustache/mouth |
| Sliding windows, 3 cells wide, along each side | 45–48% UNVERIFIED in img1/3. Found nothing for img3's two pairs. Every window over the img4 eye-to-eye control was LIMIT: a wide window picks up whichever gap is narrowest, not the intended pair |
| Dark-component pairs closer than 1.5 cells | Depends on the threshold: three settings gave three different pair sets. At the Otsu cut, hair, brow and lash join into one component. With erosion, img3's left pair and img4's moustache vanish |

Which two dark runs form a pair is a matter of meaning ("brow" and "lash"), and pixels alone do not fix it. So R1 keeps the declaration and closes the gap instead: a missing side must be measured empty, not explained. Limit closed (2026-12-16): coverage took only regions named mouth or nose, so the knight's `frown` and the mechanic's `smile` were skipped, and img4 had no mouth region at all. Now every `formPolicy` region is covered, and visible eyes require `selection.mouthRegion`. On img4 the mouth region's top side is MISSING until moustache-mouth is declared. The adopted frown and smile have four EMPTY sides.

## 4. Do not repeat

| Approach | Why it was dropped |
|---|---|
| Moving a line one cell away from an eye within source evidence (eye-contact clearance, 2026-12-13) | It needs a source gap of at least one cell, which is exactly what is missing. Moved 2–6 cells and notched the brow and rim |
| Capacity verdict from colour sets (`measure-capacity` prototype) | The verdict flipped with the colour list. Replaced by an Otsu split inside the window plus a window-shift stability check |
| `interiorShade` for strands near the face (round 4) | Changed 2 hair cells and cost 530 structural cells |
| Stop and observation checks satisfied by text (rounds 7–9) | Agents passed them with text; picture quality did not move |
| Overlay band check by colour share | Anti-aliased rims score low even when the band is right; it cannot tell controls apart. Use the ridge offset instead (R2) |
| Automatic separation-pair discovery from pixels (R1 prototypes) | Recall and controls change with threshold and window size; see §3 |
| Snapping overlay centrelines to the nearest colour ridge (R2) | The lines were already on the rim; snapping moved onto hair strands. The double rim is capacity (P5) |
| Omitting hair strands near lenses and eyes (R3) | Upper bound: 23→17 dark cells, the merged mass stays, real outlines lost (P4) |
| Whole-shape area or hull metrics for small shapes (R4 prototypes) | A star and a disc scored alike; flood segmentation leaked. Declare the gaps instead |
| A mid-tone bridge rule inside separation gaps (R4b) | It flipped the eye-to-eye control to LIMIT (shading between the eyes); tightened to whole-gap runs, it changed nothing that mattered |
| Tone separation as the default fix | The source has no contrast to keep (ΔL ≤15 for most pairs) |
