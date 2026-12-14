# Eye construction placement design (2026-11-21)

Status: first pass implemented (`scripts/eye-construction.cjs`, `placement: "source-construction"`, opt-in). Decisions are recorded in section 10 below. It has not yet been visually adopted.

## 0. Summary of implementation results

- These results were measured in a 64-phase test (horizontal and vertical 0~7px) (`handoff/mechanic-eyes/phase-stats.cjs`, `scripts/test-eye-construction.cjs`). Iris structure means the cell counts of iris, dark iris, pupil, and highlight.

| Method | Aborts | Large-eye iris structure | Small-eye iris structure |
| --- | --- | --- | --- |
| `source-partitions` | 4/64 | 20 variants | 10 variants |
| `source-construction` | 0/64 | 2 variants (49/64 identical; in the other 15 the slanted eyelid covers 1 dark-iris cell) | 1 variant (64/64) |

- Eyelid and sclera cell counts still vary by 1~2 cells with phase. This comes from per-column rounding of the curved edges.
- Full mechanic runs:
  - run-13 (`.6`): the large eye has 1 sclera column on the left. Because the opening extent was rounded separately, the concept image's 6px column was dropped.
  - run-15 (`.7`): both eyes have 2 sclera columns (concept image about 1.9 cells). The large eye has 3 iris columns (top dark row, highlight and pupil, bottom 2 green rows), a black contour on the right, and the eyelid covers down over the top of the sclera. Because it is based on concept-image area, the eyelid is thin at 1 row (concept-image band about 1.1 cells).
- Design changes made during implementation:
  1. Vertical structure is anchored to the eyelid. Starting directly below the eyelid, it uses the row count obtained by rounding "the visible height below the eyelid". When rounded separately, the overlap between the two rows varied by phase.
  2. The pupil and highlight are placed inside the iris box at their measured positions relative to the iris center.
  3. Measurement uses only the connected main body. For the eyelid and iris this is the largest component; for the sclera, components of 1/4 cell or more.
  4. Horizontal structure is anchored to the iris box. The sclera column count on each side is the rounded width measured from the iris edge to the outer end of the sclera (`scleraColumns`). A side with 0 columns is closed with a contour if there is ink within two cells.
  4-1. The upper eyelid covers every open column. Open columns outside the measured range use the nearest measured band. This prevents the top of the sclera from being left empty in columns where the eyelid end droops.
  5. In construction mode, fill roles also compete by color in the default region outside the pieces. The material around the eye stays assigned to that material across the whole eye.

## 1. Why change

The current `source-partitions` method works in two stages. It attaches an eye role (eyelid, sclera, iris, dark iris, pupil, highlight) to each concept-image pixel. Then each cell votes by role area.

On an 8px grid the mechanic's eyes are 6~7 cells. One cell is about 15% of the eye. So when the classification of a few pixels changes, a cell flips, and when one cell flips, the eye's structure changes.

**Evidence — grid phase experiment.** The concept image and the observation input were left unchanged, and only the concept image was shifted by a few px relative to the grid. The subject was the condensed mechanic face (`handoff/mechanic-eyes`), and the code was e39721b. Reproduce: `node handoff/mechanic-eyes/phase-probe.cjs <concept image 1024x1536 PNG>`.

| Shift (px) | Large eye | Small eye |
| --- | --- | --- |
| 0,0 | 2 eyelid rows, highlight left of the pupil, contour on the right | 2 sclera cells, highlight, 3 green cells |
| 2,0 | The dark column on the left of the iris turns into sclera (the iris narrows by one column) | Sclera shrinks to 1 column |
| 0,4 | The top iris row is a `D D D` dark band, highlight one row lower | Dark cell below the sclera |
| 3,3 | **Run aborted**: the left eye's iris is erased | — |
| 5,5 | Top row `D D D`, eyelid 1 row + partial | Highlight one row lower, 4 sclera rows |

Done correctly, a shift should produce the same structure. Cell positions may move as a whole by at most one cell. Currently the structure changes with every shift.

The last five reinforcements (5ea6b5c, 9754748, e39721b, and two rejected rules) all fixed pixel classification at specific phases. Fixing one phase breaks another.

## 2. Principles

- **Do not vote pixels into cells; measure the concept image and construct.** Role classification is done as now, but its results are used only as aggregate values such as area, center, and boundary. Aggregate values barely change even when a few pixels change.
- Measured values are placed into cells by fixed rounding and priority rules. The same measurement yields the same cells.
- What the observer provides is the same as now: polygons in concept-image coordinates, roles, and samples. Output cell coordinates are not inputs (the ban on specifying destination dots stays).
- There is no branching by character name. The same rules apply to every eye.
- Eyes produced by construction are also subject to visual review. A measurement report is not grounds for approval.

## 3. Input

The eye policy newly accepts `placement: "source-construction"`. The rest of the structure (`roles`, `partitions`, `sourcePolygon`) is the same as `source-partitions`. Existing inputs and the Rapi reproduction stay on `source-partitions` unchanged (opt-in).

Role families are fixed as follows. Any of these roles that is absent may be omitted.

| Family | Example roles | Required |
| --- | --- | --- |
| lid | Upper eyelid (line + thickness) | Required for visible eyes |
| white | Sclera | Optional |
| iris | Light side of the iris, dark side (`iris-dark`) | Optional |
| pupil | Pupil | Optional |
| light | Highlight | Optional |

## 4. Measurement (concept-image px, recorded as-is in the report)

1. **Eye opening**: the union of sclera-family and iris-family pixels. For each concept-image column, measure the top end and the bottom end.
2. **Eyelid**: for each column, measure the top and bottom ends of the eyelid band. Thickness is the median over columns. Components of the eyelid band that extend outside the opening (lash tails) are kept separately.
3. **Iris**: the bounding box and center of iris-family (iris, dark iris, pupil, highlight) pixels. Also measure the height of the top part covered by the eyelid.
4. **Iris shading**: for each column, the height at which dark iris changes to light iris. From the median of these, derive the dark ratio relative to iris height.
5. **Pupil**: bounding box and center.
6. **Highlight**: center and count of components of 3px or more.
7. **Sclera sides**: the visible sclera width to the left and right of the iris (median over rows).
8. **Contour**: at the inner end, outer end, and bottom of the eye-opening boundary, the ratio of boundary length that has ink within 2px.

## 5. Construction (cells)

Cell coordinates are computed as continuous values obtained by dividing concept-image coordinates by the cell size (u = x/cell). Anything that covers half or more of a cell is placed in that cell. Exactly half follows the tie rule in section 6 below.

1. **Eyelid**: in each column, rows where the eyelid covers half or more of the cell become eyelid cells. Minimum 1 row. If the thickness jumps by more than one row between columns, it is matched to the median of the neighboring columns (no notches). Lash tails use the existing stroke-path placement (`planSourceStroke`).
2. **Eye-opening cells**: cells below the eyelid that the opening covers by half or more.
3. **Iris box**: width = max(1, round(iris width/cell)). Height = max(1, round(visible iris height/cell)), clipped to the opening rows. Its position is the integer position nearest the measured center. On a side where the measured sclera width is half a cell or more, leave 1 sclera column. If the opening is not wide enough, reduce the iris width (minimum 1). On a side under half a cell, the iris may touch the contour.
4. **Iris shading**: from the top, dark rows = round(dark ratio × iris height). If the concept image's light iris is half a cell or more, keep at least 1 light row.
5. **Pupil**: width = max(1, round(pupil width/cell)), and height by the same formula. Place it at the position inside the iris box nearest the measured center. If in the concept image the iris is visible on both sides of the pupil and the iris width is 3 cells or more, the pupil does not take up the full iris width.
6. **Highlight**: place it in the cell inside the iris box, other than pupil cells, nearest the measured center. On a tie, follow the direction in which the highlight lies relative to the pupil in the concept image. If there is no room, omit it and report the reason.
7. **Sclera**: opening cells that are not iris.
8. **Contour**: on a side whose measured ratio is 1/2 or more, the cells directly outside the opening become ink. This applies only when the concept image's ink in that cell is 1/4 cell or more. The rest is left to the outline stage.
9. **Priority**: eyelid > pupil > highlight > iris > sclera > contour. As now, cells owned by the eye policy are not overwritten by later stages.

## 6. Ties and capacity

- At exactly half, choose the side that shows the structure. On the sclera side choose sclera, for a light iris row choose keeping it, and for the highlight choose showing it. This rule is based on structure, not position, so it is independent of phase.
- If the opening is smaller than 2×2 cells, switch to an **abbreviated eye**. Keep only the eyelid and 1 cell of iris or pupil, and report it.
- Eyes that do not fit the model in section 4, such as closed eyes, stylized eyes without pupils, and profile views, use `source-partitions` or the feature path `omitted`. The construction method stops when measurement fails on such eyes. It does not fill them in instead.

## 7. Test plan (no image generation needed)

1. **Phase stability** (core acceptance criterion): run the mechanic's two eyes at 64 phases (dx, dy ∈ 0..7). The structure descriptions must all be identical. The structure description is the eyelid row count, iris width×height, dark row count, pupil size, highlight presence and its direction relative to the pupil, and the sclera sides. For cell positions, only a whole shift (at most one cell) is allowed. In the same test, the current method fails as shown in section 1.
2. **Synthetic eyes**: build eyes of 3~10 cells in size, a closed eye, an eye with no pupil, an eye with no highlight, and an eye whose iris touches the contour. Check that each is placed according to the rules, or stops.
3. **Rapi reproduction**: because the method is opt-in, the result must differ from the record by 0 cells.
4. **Full mechanic run**: put run-11 and the concept image side by side and get the user's visual review.

## 8. Risks and limits

- This method enforces a structural model of upper eyelid, sclera, iris, pupil, and highlight. Eyes outside the model are handled as in section 6 and are not switched to the construction method.
- When the half threshold falls exactly on a boundary in the concept image, the eyelid may switch between 1 and 2 rows depending on phase. This is reduced with the column median and the section 6 tie rule, and the actual frequency is measured with the phase test.
- Lower eyelids, double-eyelid lines, and multiple lash strands are outside the first-pass scope. Only lash tails are kept, via the existing stroke path.
- This is independent of Codex's 'pixel-fitted characterization' work. A flatter and larger concept image only makes measurement easier. However, if that work sets eye-size or structure rules, they must be aligned with the criteria in sections 4~5.

## 9. Implementation scope (after agreement)

- New file `scripts/eye-construction.cjs`: measurement + construction + report. Expected to be about 300 lines.
- Wire up the `applyEyePolicy` branch in `eye-plane-policy.cjs`, and input checks in `assertEyePolicy`.
- `scripts/test-eye-construction.cjs`: items 1 and 2 of section 7.
- The eye section of `references/input-contract.md`, and a record in `references/claude-handoff.md`.

## 10. Decisions

1. **Structural model scope**: upper eyelid, sclera, iris (light/dark), pupil, highlight, contour. This proceeded as the design default. It is not an explicit user decision.
2. **Eyelid thickness**: based on concept-image area (user decision, 2026-11-21; confirmed to keep after seeing run-15's 1-row eyelid). In each column, the measured band thickness is rounded (minimum 1 row). The mechanic's large eye comes out as 1 row.
3. **Scope of application**: opt-in (`placement: "source-construction"`). This is the design default, and existing inputs and the Rapi reproduction do not change.
