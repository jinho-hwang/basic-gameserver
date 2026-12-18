# Othello AIR Client

> Server connection and message data guide: [../docs/CLIENT_MANUAL.md](../docs/CLIENT_MANUAL.md) (Korean)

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
.\build.ps1 -Apk -Release
```

The output is `bin\Othello.apk`, a release build (arm64) that connects to the Basic server by default.

- **Signing:** without `-Cert` it signs with the demo self-signed certificate `certs\demo.p12`, whose password is in `certs\demo.p12.password`. The `certs` folder is in `.gitignore` and not committed. **An already installed app can only be updated with an APK signed by the same certificate, so do not lose this folder.** For store releases, make a separate certificate and pass it with `-Cert` and `-StorePass`.
- **Architecture:** `-Arch armv8` by default (64-bit phones). Use `-Arch all` to include emulator support (the APK gets bigger).
- **Install:** with a phone connected over USB debugging, run `D:\SDK\Android\platform-tools\adb.exe install -r bin\Othello.apk`. Or copy the file to the phone and install it there (allow installing from unknown sources).
- The package name is `air.com.example.othello` (AIR adds `air.` to the front). Change `<id>` in `Othello-app.xml` for the real release.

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
| `icons/` | App icons (36–512px) |
| `src/othello/ui/*` | Colors, buttons, input fields |

The server judges all rules. The client only draws the `board`, `legalMoves` and `flips` the server sends and forwards taps on legal squares.

## Automated test (bot mode)

Launched with the arguments below, the client logs in on its own, joins a quick match and plays random legal moves. When the game ends it saves a screenshot to a PNG and quits.

```
adl Othello-app.xml bin -- --bot <name> --port 9000 --shot D:\out.png [--drop-at 10]
```

- `--shot`: also saves `-mid.png` at move 20
- `--drop-at N`: drops the connection once after N moves, to test automatic reconnection
- `--level easy|normal|hard`: AI difficulty picked automatically in AI mode (default `normal`)
- `--mode quick|ai|wait`: quick match (default) / lobby AI match / create a room and accept the AI offer after 15 seconds

adl runs only one instance per app ID. For two bots, copy `Othello-app.xml`, change its `<id>`, and use the copy for the second one.

## Connecting over TLS

- Default server: `basic-games.com:9443` (TLS, `SecureSocket`).
- **A domain name gets TLS; an IP address or `localhost` gets plain TCP** (for local development). Example: `127.0.0.1:9000` is plain.
- If the saved address is the old default `117.52.74.208:9000`, it is switched to the new default automatically.

## Server address field

- **Release build (`-Release`)**: no server address field on the login screen. The app always connects to `Main.DEFAULT_SERVER` (`basic-games.com:9443`).
- **Development build (no `-Release`)**: the "서버 주소 (개발용)" field is shown, so you can point it at a local server and so on.
- The switch is the compile-time constant `CONFIG::DEV` (`build.ps1` sets it with `-define`).
