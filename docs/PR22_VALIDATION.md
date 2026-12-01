# PR #22 유지보수 검증 (2026-12-02)

기준: `fix/edge-editing-and-arrow-styles`의 `b94a2ac`.

기존 CI에서는 단위·통합 291개와 시스템·인수 테스트가 통과했지만 core 문장·줄 94.74%, 함수 93.33%로 95% 하한선에 미달했다. 하한선을 변경하지 않고 끝점 기하와 저장 데이터 검증을 추가했다.

- `tests/unit/core/diagram-geometry.test.ts`: 네 방향 끝점, 가장 가까운 테두리와 모서리 제한, 시작·도착점 독립 적용, 이동·크기 변경 후 상대 위치 유지, 누락 노드 처리.
- `tests/unit/core/route-editing.test.ts`: CRLF·주석·다른 경로·꺾임점·메시지 높이 보존, 동일 입력, 끝점 초기화, 새 경로, 손상된 끝점 데이터 거부.
- 로컬 `npm run test:coverage`: 302개 통과. core 문장·줄 98.02%, 분기 94.71%, 함수 100%. 실행 환경 Node 24.22.3 / Windows이며 GitHub CI는 Node 22 / Linux다.
- `npm run build`: 타입 검사와 빌드 통과.
- 브라우저 전체 검사 첫 실행(6 workers): 45개 통과, 클래스 30개 1초 성능 검사 1개 실패(3.96초). 동일 기준으로 `npm run test:e2e -- --workers=1` 재실행: 46개 전체 통과. 로컬 동시 실행 시 성능 변동은 남아 있다.
- `npm run test:trace`: 348개 테스트, 요구사항 19개 추적표 생성 통과.
- 실제 빌드를 `http://127.0.0.1:4174/`에서 실행하고 브라우저에서 편집 캔버스·코드 입력·예제 버튼 표시를 확인했다.

## 프리뷰 분리

저장소 API의 `has_pages`는 false다. `.github/workflows/deploy.yml`은 `workflow_dispatch` 전용이며 `dist` 전체를 `github-pages` 환경에 배포한다. `vite.config.ts`의 `base: './'`는 로컬 `/`와 Pages `/SE-UML-Editor/`의 상대 자산 경로를 지원한다. 현재 워크플로에는 PR별 경로 분리 또는 기존 배포 보존 로직이 없으므로 PR 브랜치에서 이 워크플로를 실행해도 안전한 별도 프리뷰가 되지 않는다.

프로덕션 Pages 설정·배포 워크플로와 main은 변경하지 않는다. 실제 PR 빌드의 `dist`만 별도 루프백 포트에서 제공한다. 로컬 주소는 이 컴퓨터에서 서버가 실행 중일 때 GUI 테스트에 사용할 수 있으며 외부 공유 URL은 아니다.

## 남은 기능 범위

간선 종류의 GUI 선택 변경은 이번 PR에 구현되지 않았다. 종류별 화살표는 Mermaid 코드로 지정한다. 시퀀스 끝점은 생명선에 붙이고 메시지 전체를 수직 이동하는 기존 설계를 유지한다.
