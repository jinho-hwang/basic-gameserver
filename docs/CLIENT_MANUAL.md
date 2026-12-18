# 오델로 서버 연동 매뉴얼 (AIR 클라이언트 작업자용)

이 문서는 AIR(AS3) 클라이언트가 오델로 서버에 접속하는 방법과, 서버가 보내 주는 데이터를 화면에 쓰는 방법을 설명합니다.
예시 메시지는 모두 실서버(`basic-games.com:9443`)에서 실제로 받은 응답입니다.

- 참고 코드: `client/src/othello/net/OthelloClient.as` (접속·패킷·재접속 처리), `client/src/Main.as` (메시지별 화면 처리)
- 서버 코드: `src/server.js`, 프로토콜 요약표: 저장소 루트 `README.md`

---

## 1. 접속 정보

| 용도 | 주소 | 연결 방식 |
|---|---|---|
| **실서비스 (기본)** | `basic-games.com:9443` | TLS (`SecureSocket`) |
| 예전 버전 호환용 | `117.52.74.208:9000` | 평문 (`Socket`). 모두 새 버전으로 바꾸면 닫을 예정 |
| 로컬 개발 | `127.0.0.1:9000` | 평문 (`Socket`) |

- 실서비스는 **반드시 도메인 이름으로** 접속합니다. 인증서가 `basic-games.com` / `www.basic-games.com` 이름으로 발급되어 있어서, IP로 TLS 접속하면 인증서 검증에 실패합니다.
- 릴리스 빌드(`build.ps1 -Release`)는 로그인 화면에 주소 입력칸이 없고 `Main.DEFAULT_SERVER`로만 접속합니다. 개발용 빌드는 "서버 주소 (개발용)" 칸에서 주소를 바꿀 수 있습니다.
- AIR 앱은 Flash 정책 파일(crossdomain)이 필요 없습니다.

### 로컬 서버 띄우기

```powershell
cd D:\Workspace\basic-server
npm start
```

Node.js 20 이상이 필요하고, 외부 패키지는 없습니다. `127.0.0.1:9000`에서 평문으로 열립니다.

---

## 2. 빠른 시작: `OthelloClient` 사용

패킷 처리, TLS 선택, 자동 재접속이 이미 `OthelloClient`에 들어 있으므로 이 클래스를 그대로 쓰는 것을 권장합니다.

```actionscript
import flash.events.Event;
import flash.events.IOErrorEvent;
import othello.net.OthelloClient;
import othello.net.OthelloMessageEvent;

var client:OthelloClient = new OthelloClient();

// 연결되면 로그인 (재접속 중이면 OthelloClient가 이미 reconnect를 보냈으므로 보내지 않는다)
client.addEventListener(Event.CONNECT, function (e:Event):void {
    if (!client.isReconnecting) client.send({ type: "login", name: "홍길동" });
});

// 서버 메시지는 모두 여기로 온다
client.addEventListener(OthelloClient.MESSAGE, function (e:OthelloMessageEvent):void {
    var m:Object = e.data;            // JSON이 이미 Object로 풀려 있다
    switch (m.type) {
        case "login_ok":   /* 로비로 */ break;
        case "game_start": /* 판 그리기 */ break;
        case "moved":      /* 판 갱신 */ break;
        case "game_over":  /* 결과 */ break;
        case "error":      trace(m.code, m.message); break;
    }
});

client.addEventListener(IOErrorEvent.IO_ERROR, function (e:Event):void { /* 접속 실패 */ });
client.addEventListener(OthelloClient.RECONNECTING, function (e:Event):void { /* "다시 접속하는 중..." 표시 */ });
client.addEventListener(OthelloClient.RECONNECT_FAILED, function (e:Event):void { /* 로그인 화면으로 */ });

client.connect("basic-games.com", 9443);   // 도메인 → TLS 자동
```

### `OthelloClient` API

| 멤버 | 설명 |
|---|---|
| `connect(host, port)` | 접속. 도메인이면 `SecureSocket`(TLS), IP·`localhost`면 평문 `Socket`을 씁니다 |
| `send(msg:Object)` | 메시지 전송. 연결이 없으면 조용히 무시합니다 |
| `close()` | 사용자가 직접 끊을 때 씁니다. 자동 재접속하지 않습니다 |
| `connected` | 지금 연결되어 있는지 |
| `secure` | 지금 연결이 TLS인지 |
| `isReconnecting` | `Event.CONNECT` 시점에 true면 재접속 중(이미 `reconnect`를 보냄) |
| `autoReconnect` | 자동 재접속 사용 여부 (기본 true) |
| `OthelloClient.useTls(host)` | 해당 주소에 TLS를 쓸지 판단하는 규칙 |

| 이벤트 | 언제 |
|---|---|
| `Event.CONNECT` | 연결됨 (처음 접속과 재접속 모두) |
| `OthelloClient.MESSAGE` | 서버 메시지 도착 (`OthelloMessageEvent.data`) |
| `Event.CLOSE` / `IOErrorEvent.IO_ERROR` / `SecurityErrorEvent.SECURITY_ERROR` | 끊김·접속 실패 |
| `OthelloClient.RECONNECTING` | 로그인 후 끊겨서 재접속을 시도함 (2초마다, 최대 15번) |
| `OthelloClient.RECONNECT_FAILED` | 재접속 포기, 또는 세션 만료(`BAD_TOKEN`) |

---

## 3. 패킷 형식

```
[길이 2바이트, big-endian uint16][UTF-8 JSON 본문]
```

- AS3 `socket.writeUTF(JSON.stringify(obj))` / `socket.readUTF()`와 형식이 같습니다.
- 모든 메시지는 `type` 필드를 가진 JSON 객체입니다.
- 패킷 본문은 최대 65,535바이트입니다(길이 헤더가 2바이트). 한글은 1글자에 3바이트입니다.

직접 소켓을 다룬다면 다음을 지켜야 합니다. (`OthelloClient.onData`가 이미 처리합니다.)
- `ProgressEvent.SOCKET_DATA` 한 번에 패킷이 **여러 개 붙어서** 오거나, **반쪽만** 올 수 있습니다. 길이 헤더를 먼저 읽고, `bytesAvailable`이 본문 길이 이상일 때만 본문을 읽으세요.
- 보낸 뒤에는 `socket.flush()`를 호출하세요.

---

## 4. 전체 흐름

```
접속 ──▶ login ──▶ login_ok ──▶ [로비]
                                  │ room_list / room_create / room_join / quick_match / play_ai
                                  ▼
                              room_joined ──▶ [방에서 대기]
                                  │ 상대 입장: player_joined  (혼자면 play_ai로 AI를 부를 수 있음)
                                  ▼
                              game_start ──▶ [대국]
                                  │ move ──▶ moved (양쪽에게) … 반복
                                  ▼
                              game_over ──▶ [결과]
                                  │ rematch (양쪽 다 보내면) ──▶ game_start (흑백 바뀜)
                                  │ room_leave ──▶ room_left ──▶ [로비]
```

- 요청 하나에 응답이 꼭 하나씩 오는 구조가 **아닙니다**. 상대의 행동(입장, 착수, 끊김)도 메시지로 옵니다. 모든 처리를 `type`별 핸들러 하나에서 하세요.
- 서버가 오류를 돌려줄 때는 `error` 메시지가 오고, 어떤 요청에 대한 오류인지는 들어 있지 않습니다. 직전에 보낸 요청으로 판단하세요.

---

## 5. 데이터 사용법

### 5-1. 좌표와 색

- `x` = 가로(열, 0~7, 왼쪽→오른쪽), `y` = 세로(행, 0~7, 위→아래).
- 판 배열은 **`board[y][x]`** 순서입니다. (`board[x][y]`가 아닙니다.)
- 칸/색 값: `0` = 빈칸, `1` = 흑, `2` = 백. 흑이 먼저 둡니다.
- 시작할 때는 `board[3][3]=2, board[3][4]=1, board[4][3]=1, board[4][4]=2`입니다.
  실제 응답의 4번째 줄: `board[3] = [0,0,0,2,1,0,0,0]`

### 5-2. 상태 필드 (`game_start`, `moved`, `reconnect_ok.game`에 공통)

| 필드 | 형태 | 화면에서 쓰는 법 |
|---|---|---|
| `board` | 8×8 숫자 배열 | **이 값으로 판 전체를 다시 그리세요.** 클라이언트에서 뒤집기를 계산할 필요가 없습니다 |
| `turn` | 1 / 2 / 0 | 지금 둘 차례인 색. 0이면 대국 종료 |
| `yourColor` | 1 / 2 | 내 색. `turn == yourColor`면 내 차례 |
| `legalMoves` | `[[x,y], ...]` | 내가 지금 둘 수 있는 칸. 내 차례가 아니면 빈 배열. 착수 가능 표시와 입력 허용에 그대로 쓰세요 |
| `score` | `{black, white}` | 돌 개수 |
| `lastMove` | `[x,y]` 또는 null | 마지막으로 둔 칸 (강조 표시용) |
| `turnTimeLeft` | ms | 현재 차례의 남은 시간 |
| `clockRunning` | true/false | false면 상대가 끊겨서 시계가 멈춘 상태. 카운트다운을 멈추세요 |

이 값들은 **받는 사람 기준**으로 만들어집니다. 같은 `moved`라도 나와 상대가 받는 `yourColor`와 `legalMoves`가 다릅니다.

### 5-3. 착수 애니메이션: `moved`

```json
{"type":"moved","color":1,"x":3,"y":2,"flips":[[3,3]],"passed":null,
 "board":[[...]],"turn":2,"yourColor":1,"legalMoves":[],
 "score":{"black":4,"white":1},"lastMove":[3,2],"turnTimeLeft":30000,"clockRunning":true}
```

- `color`가 `(x, y)`에 두었고, `flips`의 칸들이 뒤집혔습니다. 뒤집기 애니메이션에 쓰세요.
- 애니메이션이 끝나면 `board`로 최종 상태를 맞추세요. `board`가 기준입니다.
- **패스:** 상대가 둘 곳이 없으면 서버가 알아서 패스 처리합니다. 이때 `passed`에 패스한 색(1/2)이 들어 있고, `turn`이 같은 사람에게 그대로 남습니다. "백이 둘 곳이 없어 패스합니다" 같은 안내를 띄우세요. 클라이언트가 패스를 보낼 필요는 없습니다.
- 대국이 끝나는 수라면 `moved` 바로 뒤에 `game_over`가 옵니다.

### 5-4. 턴 시간

- 한 수에 `timeLimit`(기본 30000ms)이 주어지고, 수를 둘 때마다 다시 가득 찹니다.
- 화면 카운트다운은 `turnTimeLeft`를 받은 시각부터 `getTimer()`로 줄여서 표시하세요.
- 시간 판정은 **서버가 합니다.** 0초가 되어도 클라이언트는 아무것도 보내지 않아도 되고, 서버가 `game_over`(`reason: "timeout"`)를 보냅니다.

### 5-5. 플레이어 정보

```json
{"id":15,"name":"매뉴얼"}                                  // 사람
{"id":16,"name":"컴퓨터","ai":true,"level":"easy"}          // AI
```

- `ai`가 true이면 AI입니다. `level`은 `easy` / `normal` / `hard`입니다.
- 방 정보(`room_joined`, `room_list`)의 `players`에는 `connected`(연결 여부)도 들어 있습니다.

---

## 6. 메시지 레퍼런스

### 6-1. 클라이언트 → 서버

| type | 필드 | 응답 / 설명 |
|---|---|---|
| `login` | `name` (공백 제외 1~20자, 넘치면 잘림) | `login_ok`. 접속 후 **10초 안에** 보내야 합니다 |
| `reconnect` | `token` | `reconnect_ok` 또는 `error BAD_TOKEN` |
| `room_list` | | `room_list` |
| `room_create` | `title?` (최대 30자, 없으면 "닉네임의 방") | `room_joined` |
| `room_join` | `roomId` | `room_joined`. 2명이 되면 바로 `game_start` |
| `quick_match` | | 기다리는 빠른 대전 방에 들어가거나 새로 만듦 → `room_joined` |
| `play_ai` | `level?` (`easy`/`normal`/`hard`, 기본 `normal`) | 로비에서 보내면 새 AI 방 → `room_joined`, `player_joined`, `game_start`. 혼자 기다리는 방에서 보내면 그 방에 AI가 들어옴 |
| `room_leave` | | `room_left`. 대국 중에 나가면 기권 처리되어 `game_over`(`reason: "resign"`)가 먼저 오고, 그다음 `room_left`가 옵니다 |
| `move` | `x`, `y` | 양쪽에 `moved` |
| `resign` | | 양쪽에 `game_over` (`reason: "resign"`) |
| `rematch` | | 대국 종료 후. 한 명이 보내면 상대에게 `rematch_requested`, 둘 다 보내면 `game_start`(흑백 바뀜). AI는 바로 수락합니다 |
| `chat` | `text` (최대 200자) | 방 전원에게 `chat` |
| `ping` | `t?` | `pong` (`t`를 그대로 돌려줌). 지연 측정용이며 필수는 아닙니다 |

### 6-2. 서버 → 클라이언트 (실제 응답)

**login_ok**: `token`은 재접속에 쓰니 보관하세요.
```json
{"type":"login_ok","playerId":15,"name":"매뉴얼","token":"6d1888394cee1d48b314cd654d5eefba"}
```

**room_list**: `status`는 `waiting` / `full` / `playing`입니다. AI 방은 목록에 나오지 않습니다.
```json
{"type":"room_list","rooms":[{"roomId":3,"title":"홍길동의 방","status":"waiting","players":[{"id":7,"name":"홍길동","connected":true}]}]}
```

**room_joined**
```json
{"type":"room_joined","roomId":10,"title":"AI 대전","status":"waiting","players":[{"id":15,"name":"매뉴얼","connected":true}]}
```

**player_joined**
```json
{"type":"player_joined","player":{"id":16,"name":"컴퓨터","ai":true,"level":"easy"}}
```

**game_start**: `players`로 누가 흑이고 누가 백인지, `yourColor`로 내 색을 확인합니다.
```json
{"type":"game_start","roomId":10,
 "players":{"black":{"id":15,"name":"매뉴얼"},"white":{"id":16,"name":"컴퓨터","ai":true,"level":"easy"}},
 "timeLimit":30000,"board":[[...]],"turn":1,"yourColor":1,
 "legalMoves":[[3,2],[2,3],[5,4],[4,5]],"score":{"black":2,"white":2},
 "lastMove":null,"turnTimeLeft":29999,"clockRunning":true}
```

**moved**: 5-3절을 보세요.

**game_over**: `winner`는 1=흑, 2=백, 0=무승부입니다. `winnerName`은 `black`/`white`/`draw`이고, 사람 이름이 아닙니다. `reason`은 `normal`(끝까지 둠) / `resign` / `disconnect`(재접속 시간 초과) / `timeout`(턴 시간 초과)입니다.
```json
{"type":"game_over","winner":2,"winnerName":"white","reason":"resign","score":{"black":3,"white":3}}
```

**rematch_requested**: 내가 보낸 경우에도 옵니다. `player.id`가 내 `playerId`인지 보고 "상대를 기다리는 중"과 "상대가 재대국을 원합니다"를 구분하세요.
```json
{"type":"rematch_requested","player":{"id":15,"name":"매뉴얼"}}
```

**chat**: 내가 보낸 채팅도 돌아옵니다.
```json
{"type":"chat","from":{"id":15,"name":"매뉴얼"},"text":"안녕"}
```

**player_left**: `reason`은 `leave` / `disconnect`입니다.
```json
{"type":"player_left","player":{"id":7,"name":"홍길동"},"reason":"leave"}
```

**player_disconnected / player_reconnected**: 대국 중 상대가 끊겼을 때와 돌아왔을 때 옵니다. 8장을 보세요.
```json
{"type":"player_disconnected","player":{"id":7,"name":"홍길동"},"reconnectTimeLimit":30000}
{"type":"player_reconnected","player":{"id":7,"name":"홍길동"},"turnTimeLeft":21000,"clockRunning":true}
```

**room_left**: `{"type":"room_left"}`

**pong**: `{"type":"pong","t":123}`

**error**
```json
{"type":"error","code":"ILLEGAL_MOVE","message":"둘 수 없는 자리입니다"}
```

---

## 7. 오류 코드

`message`는 디버깅용입니다. 사용자에게 보여 줄 문구는 `code`를 보고 클라이언트에서 정하세요(`Main.as`의 `ERRORS` 표 참고).

| code | 뜻 | 클라이언트 처리 |
|---|---|---|
| `BAD_NAME` | 닉네임이 비어 있음 | 입력 확인 |
| `NOT_LOGGED_IN` | 로그인 전에 다른 요청을 보냄 | 순서 확인 (버그) |
| `ALREADY_LOGGED_IN` | 로그인을 두 번 보냄 | 무시 |
| `BAD_TOKEN` | 재접속 토큰 만료 | `login`부터 다시 |
| `ALREADY_IN_ROOM` | 이미 방에 있음 | 무시 또는 안내 |
| `NOT_IN_ROOM` | 방에 있지 않음 | 로비로 |
| `NO_ROOM` | 없는 방 | 방 목록 새로고침 |
| `ROOM_FULL` | 방이 가득 참 | 방 목록 새로고침 |
| `CANNOT_ADD_AI` | AI를 부를 수 없는 상태 (대국 중이거나 이미 2명) | 안내 |
| `NO_GAME` | 진행 중인 대국이 없음 | 무시 |
| `NO_FINISHED_GAME` | 끝난 대국이 없는데 재대국을 요청함 | 무시 |
| `NO_OPPONENT` | 상대가 나가서 재대국 불가 | 안내 후 로비로 |
| `NOT_YOUR_TURN` | 내 차례가 아님 | `legalMoves`로 입력을 막으면 생기지 않습니다 |
| `OUT_OF_BOARD` | 판 밖 좌표 | 버그 |
| `OCCUPIED` | 이미 돌이 있는 칸 | `legalMoves`로 막기 |
| `ILLEGAL_MOVE` | 뒤집을 돌이 없는 칸 | `legalMoves`로 막기 |
| `GAME_OVER` | 끝난 대국에 착수 | 무시 |
| `BAD_PACKET` | JSON이 깨졌거나 `type`이 없음 | 버그 (JSON이 깨진 경우 서버가 연결을 끊습니다) |
| `UNKNOWN_TYPE` | 없는 `type` | 버그 |
| `TOO_MANY_CONNECTIONS` | 같은 IP의 동시 연결이 너무 많음 (연결이 끊깁니다) | 잠시 후 재시도 |
| `RATE_LIMITED` | 메시지를 너무 빨리 보냄 (연결이 끊깁니다) | 버그. 보내는 빈도 확인 |
| `INTERNAL` | 서버 내부 오류 | 서버 담당자에게 알림 |

---

## 8. 재접속

`OthelloClient`가 자동으로 처리합니다. 화면 쪽에서 할 일만 정리하면 다음과 같습니다.

1. `login_ok`의 `token`은 `OthelloClient`가 기억합니다.
2. 대국 중에 연결이 끊기면 2초마다 재접속을 시도하고(최대 15번), 성공하면 `{type:"reconnect", token}`을 보냅니다. 이때 `RECONNECTING` 이벤트가 오니 "다시 접속하는 중..."을 표시하세요.
3. 성공하면 `reconnect_ok`가 옵니다. **이 데이터로 화면을 처음부터 다시 그리세요.**
   ```json
   {"type":"reconnect_ok","playerId":15,"name":"매뉴얼","token":"...",
    "room":{"roomId":10,"title":"...","status":"playing","players":[...]},
    "game":{"players":{"black":{...},"white":{...}},"timeLimit":30000,"result":null,
            "board":[[...]],"turn":1,"yourColor":1,"legalMoves":[...],"score":{...},
            "lastMove":[3,2],"turnTimeLeft":21000,"clockRunning":true}}
   ```
   - `room`이 null이면 로비로 갑니다.
   - `game`이 없으면 방에서 대기하는 화면입니다.
   - `game.result`가 null이 아니면 대국이 이미 끝난 상태입니다(`game_over`와 같은 형태).
4. 30초 안에 돌아오지 못하면 대국은 `disconnect` 패배로 끝나고, 토큰이 만료됩니다. 이때 `RECONNECT_FAILED`가 옵니다.
5. 대국 중이 아닐 때(로비, 대기방) 끊기면 세션이 바로 끝납니다. 재접속하면 `BAD_TOKEN`이 오므로 `login`부터 다시 하세요.

**상대가 끊긴 경우**
- `player_disconnected`가 오면 상대 시계가 멈춥니다. "상대 연결 끊김 (30초 대기)"을 표시하고 카운트다운을 멈추세요.
- `player_reconnected`가 오면 받은 `turnTimeLeft`로 카운트다운을 다시 시작하세요.

---

## 9. AI 대전

- 로비에서 `{type:"play_ai", level:"hard"}`를 보내면 바로 AI와 대국이 시작됩니다. 사람이 흑(선공)입니다.
- 방에서 혼자 기다리는 중에 `play_ai`를 보내면 그 방으로 AI가 들어옵니다. 현재 앱은 15초 동안 상대가 없으면 난이도 선택 창을 띄워 이렇게 합니다.
- AI는 다른 플레이어와 똑같이 `moved`를 보냅니다. 0.5~1.3초 생각한 뒤 둡니다.
- 재대국을 요청하면 AI가 바로 수락하고, 흑백이 바뀐 `game_start`가 옵니다.

---

## 10. 서버 제한 (꼭 지켜야 할 것)

| 항목 | 값 | 넘으면 |
|---|---|---|
| 접속 후 로그인까지 | 10초 | 연결 끊김 |
| 메시지 전송 속도 | 연결당 초당 30개 | `RATE_LIMITED` 후 연결 끊김 |
| 같은 IP 동시 연결 | 50개 | `TOO_MANY_CONNECTIONS` 후 끊김 |
| 닉네임 / 방 제목 / 채팅 | 20 / 30 / 200자 | 잘림 |
| 패킷 크기 | 65,535바이트 | 길이 헤더가 2바이트라 형식상 보낼 수 없습니다. AS3 `writeUTF`가 `RangeError`를 던집니다 |

- `ping`을 일정 간격으로 보낼 생각이라면 5초 이상 간격을 두세요. 연결 유지는 서버의 TCP keepalive가 맡으므로 `ping`이 필수는 아닙니다.
- 화면 갱신 루프(`ENTER_FRAME`)에서 메시지를 보내지 마세요.

---

## 11. 개발·테스트 팁

- **개발용 빌드:** `.\build.ps1` (`-Release` 없이)로 빌드하면 로그인 화면에 주소칸이 보여서, 로컬 서버 `127.0.0.1:9000`에 접속할 수 있습니다.
- **자동 테스트 봇:** PC에서 봇 두 개를 띄워 끝까지 대국시킬 수 있습니다. 자세한 옵션은 `client/README.md`에 있습니다.
  ```powershell
  adl -profile extendedDesktop bin\Othello-app.xml bin -- --bot 봇1 --host 127.0.0.1 --port 9000 --mode ai --level hard --shot D:\out.png
  ```
  - `--mode quick|ai|wait`: 빠른 대전 / 로비에서 AI 대전 / 방을 만들고 15초 뒤 AI 제안 수락
  - `--drop-at N`: N수째에 연결을 끊어 재접속을 시험
- **서버 쪽에서 내 접속 확인:** 서버 담당자에게 요청하세요. 서버에서 `deploy/run.sh status`를 실행하면 접속자와 방 목록이 보입니다.
- **Node로 프로토콜 시험:** `src/protocol.js`의 `encode` / `FrameDecoder`를 쓰면 클라이언트 없이 메시지를 주고받아 볼 수 있습니다.
