# SE-UML-Editor

Mermaid 코드와 캔버스를 양방향으로 동기화하는 클래스·시퀀스 다이어그램 편집기

**v1.0.0 — 개발 완료 기준 버전 (2026-12-01).** 클래스·시퀀스 편집기의 합의된 구현 범위를 동결하고 이후 변경은 유지보수 절차를 따릅니다. [릴리스 기준 및 알려진 제한](docs/RELEASE_BASELINE.md)을 참고하세요.

## 실행

Node.js 20.19+ 또는 22.12+ 환경에서 실행합니다.

```bash
npm ci
npm run dev
```

터미널에 표시되는 로컬 주소(보통 `http://localhost:5173`)로 접속하면 됩니다.

```bash
npm run typecheck
npm test
npm run build
```

## 주요 기능

- Mermaid 클래스·시퀀스 코드 입력 및 붙여넣기/파일 가져오기, 새 문서 생성
- `classDiagram` / `sequenceDiagram` 지원 문법을 내부 모델로 변환
- 코드 수정 시 모델 및 캔버스 갱신. 파싱 오류 시 마지막 정상 다이어그램 유지
- 새 객체 이름을 입력하고 **객체 추가**를 누르면 클래스 또는 참여자 선언이 원문에 추가됩니다.
- **Mermaid 미리보기**는 별도의 읽기 전용 SVG를 그립니다. 수동 좌표 편집은 편집 캔버스를 사용합니다.
- 노드 이동·크기·색상, 간선 경로·시퀀스 메시지 높이를 Mermaid 주석 메타데이터에 저장
- 정렬 스냅 및 가이드, 캔버스 확대·축소·화면 이동, 중첩 시퀀스 블록 렌더링
- 코드에서 객체 추가 시 기존 노드의 수동 배치 유지
- 최대 30개 노드 및 최근 5단계 실행 취소/다시 실행
- `.mmd` 텍스트 파일 열기 및 저장 (Ctrl/Cmd+S. 저장할 때마다 덮어쓰지 않고 `diagram.mmd`, `diagram(1).mmd`, `diagram(2).mmd` … 새 파일로 저장. Chromium 계열은 매번 OS 저장 창에 이 이름을 미리 채움)
- 저장하지 않은 변경이 있으면 열기·예제 전환·페이지 닫기 전에 확인
- Ctrl/Cmd+Z 실행 취소, Ctrl/Cmd+Shift+Z·Ctrl+Y 다시 실행
- **내보내기**로 편집 캔버스(수동 배치·색상 반영)를 PNG·JPG 이미지로 저장 (컬러·흑백 선택, 2배 해상도, JPG는 흰 배경, Chromium 계열은 OS 저장 창에서 위치 선택)
- 모듈별 교체를 위한 Parser / Serializer / Layout / Renderer / Editor 계약

## 지원 문법과 제한

- 클래스: `class`, `class A { ... }`, 인라인 멤버 `A : +save()`, 클래스 관계 `A --> B`, `A <|-- B` 등의 기본 표기
- 시퀀스: `participant`, `actor`, 기본 메시지 4종, `activate` / `deactivate`, 중첩 `alt` / `else` / `opt` / `loop`, `critical` / `option`
- **그 외 Mermaid 문법은 의도적으로 오류 처리합니다.** 지원하지 않는 구문을 무시해 다이어그램을 손상시키지 않도록 한 설계입니다.
- 편집 캔버스는 클래스 구획·관계선 마커, 시퀀스 활성화·중첩 블록 및 분기, 배치와 스타일을 SVG로 표시합니다. 공식 Mermaid 미리보기와 편집 캔버스의 배치는 서로 다를 수 있습니다.
- 클래스 관계 끝점 다중성, 독립 연결점 편집, 전체 GUI CRUD는 지원 범위 확인 또는 유지보수 대상입니다. 전체 Mermaid 문법 호환을 보장하지 않습니다.

## 검증 기준

2026-12-01의 [통합 CI](https://github.com/rhdghcks/SE-UML-Editor/actions/runs/46557914871)에서 단위 182개, 통합 105개, 시스템 40개, 팀 내부 인수 3개(총 330개)가 통과했습니다. 요구사항 추적표는 기능명세 19개 항목을 대상으로 생성되었습니다. 설치 이후 로컬 실행에는 외부 CDN이나 백엔드가 필요하지 않습니다.

```bash
npm run typecheck
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:trace
```

## 문서

- [릴리스 기준 및 유지보수 정책](docs/RELEASE_BASELINE.md)

- [아키텍처·데이터 계약](docs/ARCHITECTURE.md)
- [양방향 편집 클래스·시퀀스 다이어그램](docs/EDITING_DIAGRAMS.md)
- [팀원 개발 가이드 및 코딩 도구 프롬프트](docs/TEAM_DEVELOPMENT.md)
- [프로젝트 요구사항 명세서](https://app.notion.com/p/2e269c9c218383dfb5380180743be5ea)
- [소프트웨어 테스트 계획 및 테스트 케이스 명세서](https://app.notion.com/p/42369c9c21838147a203fe2c5e588a5a)

유지보수 시 각 팀원은 본인 모듈의 변경을 `src/adapters` 또는 새 기능 디렉터리에서 작성하고, `src/core`의 계약 변경이 필요한 경우 먼저 팀 전체에 공유해 주세요.
