# JOESPIXEL

An agent skill that turns a source image into fixed-grid pixel art and checks the result. It works with any tool that reads `SKILL.md` (Codex, Claude Code, and others).

The model draws a non-pixel concept first. Scripts then lay out lines and planes on the grid together, lock the palette, and verify the saved PNG.

## Install

Send this to your agent. It downloads the skill into a `joespixel` folder, installs the locked dependencies, and runs the install check.

```text
Install the skill from https://github.com/JOEWRKS/JOESPIXEL and get it ready to run.
```

| Tool | Location |
| --- | --- |
| Codex | `~/.codex/skills/joespixel` |
| Claude Code | `~/.claude/skills/joespixel` (or `.claude/skills/joespixel` for one project) |
| Other agents | Any folder; have the agent read `SKILL.md` first |

Requires Node.js 20 or later. The skill is ready when these print `READY`:

```text
npm ci --ignore-scripts
node scripts/check-install.cjs
```

## Use

Attach a source image and ask:

```text
$joespixel make pixel art from this image.
```

## Determinism

Given the same concept and inputs, the scripts produce the same dots on every tool and OS. CI replays a recorded real case pixel for pixel on Linux and Windows with Node 20 and 26. Concept generation and visual review are done by each tool's own model, so their quality can differ between tools.

## Repository

- `SKILL.md`, `references/` — the workflow and input contract the agent follows
- `scripts/` — pipeline (`run-pixel-workflow.cjs`) and tests (`test-*.cjs`)
- `handoff/` — recorded cases used for replay and diagnosis
- `CLAUDE.md`, `references/claude-handoff.md` — notes for agents continuing code work

---

## 한국어 요약

원본 이미지를 고정 격자 픽셀 아트로 만들고 결과를 검수하는 에이전트 스킬입니다. Codex, Claude Code처럼 `SKILL.md`를 읽는 도구에서 씁니다.

- **설치:** 도구에 "https://github.com/JOEWRKS/JOESPIXEL 스킬을 설치하고 실행 준비까지 해줘."라고 보내면 됩니다. Node.js 20 이상이 필요하고, `node scripts/check-install.cjs`가 `READY`를 출력하면 준비된 것입니다.
- **사용:** 원본 이미지를 첨부하고 "`$joespixel` 이 이미지로 픽셀 아트 만들어줘."라고 요청하세요.
- **재현성:** 같은 원안과 입력이면 도트 결과는 도구·OS와 관계없이 같습니다. 원안 생성과 눈으로 하는 검수는 각 도구의 모델이 맡으므로 그 품질은 도구마다 다를 수 있습니다.
- 코드 작업을 이어받는 에이전트는 [CLAUDE.md](CLAUDE.md)부터 읽으세요.
