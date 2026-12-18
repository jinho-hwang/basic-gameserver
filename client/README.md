# Othello AIR Client

An AIR client that connects to the server one level up. Written in pure AS3 (no Starling or Flex), portrait 720×1280.
It runs on desktop (adl), Android and iOS.

## Requirements

- AIR SDK 51.5 or later (default path `D:\SDK\AIR\AIRSDK_51.5.1`)
- JDK 17 (default path `D:\SDK\jdk-17`)

If yours are elsewhere, pass `-AirSdk` and `-JavaHome`.

## Build and run

```powershell
.\build.ps1
```

This compiles and opens a desktop window, which connects to the Basic server by default.

```powershell
.\build.ps1 -NoRun
```

```powershell
.\build.ps1 -AppArgs "--host","127.0.0.1","--port","9000"   # point at a local server
```

The default server address is the Basic server, `117.52.74.208:9000` (`Main.DEFAULT_SERVER`). To test against a server on this PC, change it on the login screen to `127.0.0.1:9000` (`10.0.2.2:9000` on the Android emulator).

### Android APK

```powershell
.\build.ps1 -Apk -Cert D:\keys\dev.p12 -StorePass <password>
```

Add `-Release` to bundle the runtime (captive runtime). To make a development certificate:

```powershell
D:\SDK\AIR\AIRSDK_51.5.1\bin\adt.bat -certificate -cn OthelloDev 2048-RSA D:\keys\dev.p12 <password>
```

Change `<id>` in `Othello-app.xml` to the real package name.

## Layout

| File | Role |
|---|---|
| `src/Main.as` | Entry point. Screen changes, routing server messages, toast/confirm/reconnecting overlay |
| `src/othello/net/OthelloClient.as` | TCP socket, packet framing, automatic reconnection |
| `src/othello/screens/LoginScreen.as` | Nickname and server address (remembered in SharedObject) |
| `src/othello/screens/LobbyScreen.as` | Quick match, create room, room list (refreshes every 3 seconds) |
| `src/othello/screens/GameScreen.as` | Waiting room and game: board, turn timer, pass notices, result, rematch |
| `src/othello/game/BoardView.as` | Board, legal-move hints, last-move marker, tap handling |
| `src/othello/game/StoneView.as` | Place and flip animations |
| `src/othello/ui/*` | Colors, buttons, input fields |

The server judges all rules. The client only draws the `board`, `legalMoves` and `flips` the server sends and forwards taps on legal squares.

## Automated test (bot mode)

Launched with the arguments below, the client logs in on its own, joins a quick match and plays random legal moves. When the game ends it saves a screenshot to a PNG and quits.

```
adl Othello-app.xml bin -- --bot <name> --port 9000 --shot D:\out.png [--drop-at 10]
```

- `--shot`: also saves `-mid.png` at move 20
- `--drop-at N`: drops the connection once after N moves, to test automatic reconnection

adl runs only one instance per app ID. For two bots, copy `Othello-app.xml`, change its `<id>`, and use the copy for the second one.
