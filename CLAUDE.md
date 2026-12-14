# JOESPIXEL — Claude handoff

The current work is **code diagnosis and fixes for the 8-stage revision**. Codex handles image generation, and the user adopts the final form. The game project and the installed existing skill are outside the scope of this work.

1. Read the [handoff and work history](references/claude-handoff.md).
2. Check the current contract in `SKILL.md`, `references/workflow.md` and `references/input-contract.md`.
3. Directly compare and reproduce the concept image, the existing candidates and the fixed saved files in `handoff/rapi-fringe/`.

The user's current instructions take precedence. 8px is the condition of this case, not an absolute value for every generation. Do not apply chibi conversion, proportion changes or grid changes without a request. Manual painting over, destination dot specification and code branches by character name are forbidden.

Distinguish passing technical checks from the user's visual adoption. Zero changes is only preservation, not improvement. Existing candidates do not automatically become the correct baseline either. Separate observation input errors, grid capacity, line/plane ownership collisions, later overwriting and saving problems to find the first-loss stage.

After a fix, verify the before and after saved files of the same concept image and the other affected cases. Hand Codex the **commit/branch, changed contract, required source observations, reproduction commands, direct comparison evidence and unresolved scope**. Do not mark an unreviewed result as finished.
