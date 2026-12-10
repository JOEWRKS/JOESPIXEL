# JOESPIXEL

원본 이미지를 픽셀 아트로 만드는 에이전트 스킬입니다. Codex, Claude Code 등 `SKILL.md`를 읽는 도구에서 씁니다.

이 브랜치는 8단계 개정판입니다. 비픽셀 원안을 만든 뒤 선·면을 함께 배치합니다. 기존 설치본은 자동으로 교체되지 않습니다.

## 설치

쓰는 도구에 아래 문장을 보내세요. 도구가 스킬 폴더(`joespixel`)에 받고, 잠긴 의존성을 설치하고, 설치 점검까지 합니다.

```text
https://github.com/JOEWRKS/JOESPIXEL 의 codex/single-grid-revision-20261119 브랜치 스킬을 설치하고 실행 준비까지 해줘.
```

| 도구 | 설치 위치 |
| --- | --- |
| Codex | `~/.codex/skills/joespixel` |
| Claude Code | `~/.claude/skills/joespixel` (프로젝트 전용이면 `.claude/skills/joespixel`) |
| 그 밖의 에이전트 | 아무 폴더. `SKILL.md`를 먼저 읽게 하세요. |

필요한 것은 Node.js 20 이상뿐입니다. 스킬 폴더에서 다음 두 줄이 끝나고 `READY`가 나오면 준비된 것입니다.

```text
npm ci --ignore-scripts
node scripts/check-install.cjs
```

같은 원본과 입력이면 스크립트가 만드는 도트는 도구와 OS에 관계없이 같습니다. CI가 Linux·Windows, Node 20·26에서 실제 사례를 도트 단위로 재현해 확인합니다. 원안 이미지 생성과 눈으로 하는 검수는 각 도구의 모델이 하므로, 그 부분의 품질은 도구마다 다를 수 있습니다.

## 사용

설치 후 원본 이미지를 첨부하고 요청하세요.

```text
$joespixel 이 이미지로 픽셀 아트 만들어줘.
```

[이 버전 다운로드](https://github.com/JOEWRKS/JOESPIXEL/archive/refs/heads/codex/single-grid-revision-20261119.zip)

코드 문제 해결을 이어받는 Claude는 [인수인계](CLAUDE.md)부터 읽으면 됩니다.
