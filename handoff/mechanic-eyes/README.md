# mechanic-eyes — face crop of an actual generated concept image

Concept image: an original review character (Higgsfield `gpt_image_2_6`, 2026-11-20). Generated at 1360×2048 and fitted to a 1024×1536 canvas (0.75 area reduction, 2px margins left and right). `face.png` is x384–576, y128–256 of that canvas (aligned to 8px cells).

The two eye inputs in `case.json`:

- `rimInBase`: an input that puts the whole iris in one partition, so the ink rim stays in the eyelid base role. At 77e9247 the left eye was placed as a black mass. The current code stops with `erased an observed plane`.
- `rimInRing`: an input that puts the rim in the iris ring piece and the pupil in the center piece. All observed planes remain.

`scripts/test-eye-hardening.cjs` uses this crop. The observation coordinates are specific to this concept image and are not a branch in the shared code.
