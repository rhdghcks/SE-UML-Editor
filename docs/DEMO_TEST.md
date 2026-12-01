# 발표용 웹 시연

실행한 웹 편집기의 **Mermaid 코드** 입력창에 아래 코드 전체를 붙여 넣는다. 조작은 **편집 캔버스**에서 한다. 붙여 넣은 뒤 **보기 초기화**를 눌러 전체 그림을 맞춘다.

파일로 열기: [클래스 예제](demo/class.mmd) · [시퀀스 예제](demo/sequence.mmd). GitHub에서 파일을 내려받아 **.mmd 열기**로 불러와도 된다.

## 1. 클래스 다이어그램

```mermaid
classDiagram
  class User {
    -id: int
    -name: string
    +login()
  }
  class Customer {
    +placeOrder()
  }
  class Order {
    -total: double
    +calculateTotal()
  }
  class Product {
    -price: double
    +updatePrice()
  }
  User <|-- Customer : 상속
  Customer --> Order : 주문
  Customer *-- Cart : 합성
  Order *-- OrderItem : 합성
  OrderItem --> Product : 상품
  Category o-- Product : 집합
  Order --> Payment : 결제
  CardPayment ..|> Payment : 구현
  Order ..> Inventory : 의존
  Cart -- Product : 연결
```

1. User 이동 → 크기·색상 변경 → Undo / Redo.
2. 이름이 붙은 직선의 **라벨 밖 선 부분**을 드래그 → 꺾임점이 하나만 생기는지 확인.
3. 선 선택 → 양 끝 원형 핸들을 각각 드래그 → 연결 위치 변경.
4. 들여쓴 코드 줄 끝에서 Enter → 다음 줄의 들여쓰기 유지.
5. 코드 마지막에 아래 내용을 추가 → 기존 객체 배치 유지, Coupon만 추가.

```mermaid
  class Coupon {
    -code: string
    +applyDiscount()
  }
  Order --> Coupon : 쿠폰 적용
```

관계선: 상속 `<|--` · 연관 `-->` · 합성 `*--` · 집합 `o--` · 구현 `..|>` · 의존 `..>` · 실선 `--`.

## 2. 시퀀스 다이어그램

저장할 작업이 있으면 먼저 **파일 저장**. 코드 입력창 전체를 아래 예제로 바꾼다.

```mermaid
sequenceDiagram
  actor Customer
  participant Web
  participant Order
  participant Payment
  participant DB

  Customer->>Web: 주문 요청
  Web->>Order: 주문 생성
  activate Order
  Order->>Order: 주문 금액 계산
  Order->>Payment: 결제 요청

  alt 결제 성공
    Payment-->>Order: 승인
    Order->>DB: 주문 저장
    DB-->>Order: 저장 완료
    Order-)Web: 비동기 완료 알림
  else 결제 실패
    Payment-->>Order: 결제 거부
    Order--xWeb: 전송 실패 표시
  end

  deactivate Order
  Web-->>Customer: 결과 표시
```

1. 동기 호출·점선 반환·비동기·X 끝 화살표, 자기 호출, 활성화, alt/else 확인.
2. 메시지 선 드래그 → 생명선에 붙은 채 위아래 이동 → Undo.
3. `주문 요청`을 `새 주문 요청`으로 수정 → 라벨 반영 확인.

## 3. 저장·출력·오류 복구

1. **파일 저장** → 다른 예제로 전환 → 저장한 `.mmd`를 **.mmd 열기**로 재열기 → 배치·색상·경로 복원.
2. **내보내기** → PNG/JPG, 컬러/흑백 선택 → 이미지 확인.
3. 코드 맨 아래 `invalid syntax` 추가 → 오류와 마지막 정상 그림 확인 → Ctrl+Z로 복구.

간선 종류 변경은 Mermaid 코드에서 한다. GUI 메뉴에서 종류를 선택하는 기능은 없다.
