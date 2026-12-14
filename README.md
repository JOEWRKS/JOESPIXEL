# JOESPIXEL

Agent skill. Converts a source image to fixed-grid pixel art and verifies the saved PNG. Runs on any agent that reads `SKILL.md` (Codex, Claude Code).

## Install

Send to the agent:

```text
Install the skill from https://github.com/JOEWRKS/JOESPIXEL and get it ready to run.
```

Requires Node.js 20+. Ready when `node scripts/check-install.cjs` prints `READY`.

## Use

Attach the source image and send:

```text
$joespixel make pixel art from this image.
```

## Output

- Same inputs, same dots, on every tool and OS. CI checks this on Linux and Windows.
- Concept and visual review come from the agent's own model. Their quality varies by tool.

## Repository

- `SKILL.md`, `references/`: workflow and input contract
- `scripts/`: pipeline and tests
- `handoff/`: recorded cases for replay
- `CLAUDE.md`: start point for code work

---

## 한국어 요약

- **용도:** 원본 이미지를 고정 격자 픽셀 아트로 변환하고 저장 결과를 검수함. `SKILL.md`를 읽는 에이전트(Codex, Claude Code)에서 동작.
- **설치:** 에이전트에 "https://github.com/JOEWRKS/JOESPIXEL 스킬을 설치하고 실행 준비까지 해줘." 전송. Node.js 20 이상 필요. `node scripts/check-install.cjs`가 `READY` 출력 시 준비 완료.
- **사용:** 원본 이미지 첨부 후 "`$joespixel` 이 이미지로 픽셀 아트 만들어줘." 전송.
- **결과:** 입력이 같으면 도구·OS와 무관하게 도트가 같음. 원안과 검수 품질은 에이전트 모델에 따라 다름.
- **코드 작업:** [CLAUDE.md](CLAUDE.md)부터 확인.
