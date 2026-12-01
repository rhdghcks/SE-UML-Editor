# 양방향 편집 클래스·시퀀스 다이어그램

[소프트웨어 요구사항 명세서](https://app.notion.com/p/2e269c9c218383dfb5380180743be5ea)의 UC-01(코드 작성)과 UC-02(GUI 배치 조정)를 기준으로, [공통 편집 구조](ARCHITECTURE.md)를 두 장으로 정리했다. 구현 기준은 검증된 통합 main `89761ff`(v1.0.0)이다. [릴리스 기준](RELEASE_BASELINE.md)

## 클래스 다이어그램

`DiagramStore`는 원문·모델·배치를 함께 관리한다. 생성자에서 파싱·배치·스냅 인터페이스를 받고, [App.tsx](../src/ui/App.tsx)가 실제 구현을 연결한다.

```mermaid
classDiagram
    direction LR

    class DiagramStore {
        +updateSource(source)
        +moveNode(id, x, y)
        +openSource(source)
        +getPersistedSource() string
        +getSnapshot() EditorSnapshot
        +subscribe(listener)
    }
    class IParser {
        <<interface>>
        +parse(source) DiagramModel
    }
    class ILayoutEngine {
        <<interface>>
        +layout(model, previous) LayoutMap
    }
    class ISnapStrategy {
        <<interface>>
        +snap(point, id, layout) LayoutChange
    }
    class EditorSnapshot {
        <<interface>>
        source
        model
        layout
        error
        origin
        revision
    }

    DiagramStore --> IParser : 코드 해석 요청
    DiagramStore --> ILayoutEngine : 기본 배치 요청
    DiagramStore --> ISnapStrategy : 드래그 좌표 보정
    DiagramStore --> EditorSnapshot : 현재 상태와 마지막 정상 상태 관리

    MermaidParser ..|> IParser
    GridLayout ..|> ILayoutEngine
    AlignmentSnap ..|> ISnapStrategy
```

`App`과 `DiagramCanvas`는 React 함수 컴포넌트다. 화면의 역할은 아래 시퀀스에서 보여준다. [편집 계약](../src/core/contracts.ts)

## 시퀀스 다이어그램

```mermaid
sequenceDiagram
    actor User as 사용자
    participant App as App · 코드 편집기
    participant Store as DiagramStore
    participant Parser as MermaidParser
    participant Grid as GridLayout
    participant Canvas as DiagramCanvas

    User->>App: Mermaid 코드 입력 또는 오류 수정
    App->>Store: updateSource(source)
    Store->>Parser: 배치 주석을 분리한 코드 파싱

    alt 정상 입력
        Parser-->>Store: 다이어그램 모델
        Store->>Grid: 모델과 기존 배치 전달
        Grid-->>Store: 기존 수동 위치를 유지하고 새 객체 배치
        Store-->>App: 새 스냅샷 게시
        App->>Canvas: 갱신된 다이어그램 표시
        Note over Store,Canvas: 클래스 신규 노드는 최신 리비전일 때 비동기 ELK 결과 반영
    else 문법 오류
        Parser-->>Store: 오류
        Store-->>App: 입력 원문과 오류 게시
        Note over App,Canvas: 오류를 표시하고 마지막 정상 다이어그램 유지
    end

    opt 정상 상태에서 객체를 옮김
        User->>Canvas: 객체를 드래그하고 놓음
        Canvas->>App: onMove(id, x, y)
        App->>Store: moveNode(id, x, y)
        Store->>Store: 스냅 좌표 확정 후 배치 주석 갱신
        Store-->>App: 갱신된 원문과 배치 게시
        App->>Canvas: 옮긴 위치 표시
        Note over App: 코드 영역에도 배치 주석 반영
    end
```

- **UC-01 / FR-1·3·12**에서 요구하는 새 객체 자동 배치와 기존 수동 위치 보존은 `GridLayout`이 담당한다. 클래스는 기본 위치를 먼저 표시한다. 비동기 계산 결과가 여전히 최신이면 새 클래스의 위치만 추가로 조정한다. [배치 테스트](../tests/integration/adapters/m2-layout.test.ts)
- **UC-02 / FR-2·3**의 드래그는 배치 주석을 갱신한다. 클래스 이름과 관계 같은 Mermaid의 의미 구조는 유지된다. [오류·수동 위치 보존 테스트](../tests/unit/core/diagram-store.test.ts)

## 파일 관리 및 이미지 출력 흐름

```mermaid
sequenceDiagram
    actor User as 사용자
    participant App
    participant Store as DiagramStore
    participant Files as LocalFileManager
    participant Export as SvgImageExporter
    participant Render as CanvasSvgRenderer
    User->>App: 파일 저장
    App->>Store: getPersistedSource()
    Store-->>App: 코드와 배치 주석
    App->>Files: write(source)
    Files-->>App: 새 파일 저장 완료
    User->>App: 파일 열기
    App->>Files: read(file)
    Files-->>App: 원문
    alt 최신 요청이고 사용자 편집 없음
        App->>Store: openSource(source)
        Store-->>App: 복원된 스냅샷
    else 읽는 중 사용자 편집 또는 새 요청
        Note over App: 오래된 읽기 결과 폐기
    end
    User->>App: 이미지 출력 형식 및 색상 선택
    App->>Export: export(snapshot, format)
    Export->>Render: render(document)
    Render-->>Export: SVG
    Export-->>App: PNG 또는 JPEG Blob
    opt 흑백 선택
        App->>App: grayscaleBlob(blob)
    end
    App-->>User: 이미지 저장
```

`grayscaleBlob`은 UI에서 호출하는 함수이며 IImageExporter의 인수는 변경하지 않는다. 파일 읽기 실패와 이미지 변환 실패는 UI 오류로 전달하고 기존 편집 상태를 유지한다.
