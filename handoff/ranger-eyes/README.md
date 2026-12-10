# ranger-eyes

Face crop (x440-600, y104-168 of the 1024x1536 source, 8 px cells) and the eye policy a Codex run wrote for this character at 128x192, shifted into the crop.

Before the fix every grid phase was blocked in `source-construction`:
- the 11-12 px iris rounded to one column and the pupil covered it;
- the corner white wedge under a drooping lid end rounded to zero rows;
- a reflection could take the last iris cell beside the pupil.

`scripts/test-eye-construction.cjs` requires white and iris cells in all 64 phases. Mechanics only; not artwork approval.
