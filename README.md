# Bastion Afterdark for Android

**The night shift never ends.** Hold your ground, feed the streak, bring a friend.

Bastion Afterdark is a top-down, endless arena survival shooter. This is the Android edition of the
browser game from the [MAGGA arcade](https://ds4cc.com/magga/) ("After Hours" collection), rebuilt for
phones, tablets and controllers. Same rooms, same horde, same numbers; new twin-stick touch controls,
lighting, haptics and a proper mobile shell.

![Solo survival, mid-wave](docs/solo.png)

| Title | Local co-op | Shift over |
| --- | --- | --- |
| ![Title screen](docs/title.png) | ![Two players on one phone](docs/coop.png) | ![Game over screen](docs/game-over.png) |

## Install

**[Download bastion-afterdark-1.0.0.apk](https://github.com/VeigaPunk/bastion-afterdark/raw/main/release/bastion-afterdark-1.0.0.apk)**
and open it on your device (Android 7.0 or newer). You may need to allow installs from your browser
or file manager. The signed APK also lives in [`release/`](release/) with its checksum, and on the
[Releases](../../releases) page.

The game needs no account, no network and no permissions beyond vibration.

## How to play

Waves of husks, runners, ember casters and brutes come through the gates. Quick kills build your
multiplier; the multiplier unlocks the arsenal (Sidearm, Scattergun, Needler, Grenadier, Lance,
Siegebreaker). Getting hit drops the streak back to ×1.

- **Solo survival**: one defender, endless waves.
- **Local co-op**: two defenders on one screen (or two controllers). A fallen partner returns when the wave is cleared.
- **Deathmatch**: first to five kills, three minutes, sudden death on a tie.

Three rooms: **Freight Yard**, **The Foundry**, **Switchback**. Gold crates hold 32 rounds, green kits
restore 25 health, and orange fuel drums chain-explode (they hurt defenders too).

### Controls

| | Move | Aim and fire | Weapon | Pause |
| --- | --- | --- | --- | --- |
| **Touch (solo)** | Left thumb, stick appears where you touch | Right thumb, or hold **AUTO** to fire at the nearest threat | Tap the weapon plate | Pause button or Back |
| **Touch (two players)** | Each player's stick, P1 left and P2 right | **FIRE** aims for you | Weapon plate | Pause button or Back |
| **Controller** | Left stick or D-pad | Right stick; R2 / ✕ fires where you face | L1 / R1 | Options / Start |
| **Keyboard** | WASD or arrows (P2: arrows) | Mouse or Space (P2: I J K L, Num 0) | Q, 1-6 (P2: Num .) | Esc |

Controller 1 is player one, controller 2 is player two. Touch controls hide for a player as soon as
they pick up a controller. Settings cover volume, music, screen shake, haptics, a left-handed layout
and an optional auto-fire assist.

## iPhone and iPad

The same game runs on iOS 16 and newer from `ios/`: a small Swift app around the web files the Android app bundles.
It is not on the App Store. Install the `.ipa` with [SideStore](https://sidestore.io), AltStore or Sideloadly, which
sign it with your own Apple ID. With a free Apple ID the signature lasts 7 days, and SideStore and AltStore renew it.

The `iOS` workflow builds the `.ipa` on a GitHub Mac (artifact `bastion-afterdark-ipa`), checks it and plays the game in an iPhone
simulator. It has not been tried on a physical iPhone yet.

## Build

Requirements: JDK 17+, the Android SDK (platform 36), and Node 22+ for the tests.

```sh
./gradlew assembleDebug            # app/build/outputs/apk/debug/app-debug.apk
./gradlew assembleRelease          # unsigned unless signing.properties is present
```

Release signing is read from a `signing.properties` file that is never committed:

```properties
storeFile=my-release.jks
storePassword=...
keyAlias=...
keyPassword=...
```

Put it in the project root, or pass `-PsigningProps=/path/to/signing.properties`.
`storeFile` is resolved relative to that file.

To publish a version: commit the signed APK as `release/bastion-afterdark-<version>.apk` with its
line in `release/SHA256SUMS` and a `release/NOTES-<version>.md`, then run the **Release** workflow
from the Actions tab with that version. It creates the tag and the GitHub Release.

## How it is put together

The game itself is plain HTML5 Canvas and ES modules with no framework, no bundler and no
network access. A small Kotlin shell hosts it in a full-screen WebView.

```
app/src/main/assets/game/
  index.html, css/game.css   DOM shell, menus and HUD styling
  js/data.js                 rooms, weapons and enemy tables (the original game's numbers)
  js/sim.js                  pure, deterministic simulation: no DOM, fixed 60 Hz step, seeded RNG
  js/render.js               device-pixel canvas renderer, baked floor and sprite atlases, lighting
  js/audio.js                synthesised sound effects and music (WebAudio, nothing sampled)
  js/input.js                floating touch sticks, gamepads, keyboard and mouse
  js/ui.js                   menus, HUD and screen layout for every aspect ratio
  js/platform.js             bridge to the Android shell (no-ops in a browser)
  js/main.js                 state machine, game loop, lifecycle
  fonts/                     JetBrains Mono and Inter (SIL Open Font License)
app/src/main/java/.../MainActivity.kt   WebView host: offline asset loader, immersive mode, back, lifecycle
app/src/main/java/.../HostBridge.kt     haptics, keep-screen-on, version
```

Every graphic is drawn in code and every sound is synthesised at runtime. Requests to anything
other than the packaged assets are refused by the shell, and the manifest declares no INTERNET
permission.

Because the simulation is pure, the game also runs in any desktop browser for development:

```sh
node tests/server.mjs 8080         # then open http://localhost:8080
```

## Tests

```sh
node --test tests/*.test.mjs       # simulation invariants in all modes and rooms
PLAYWRIGHT=/path/to/node_modules/playwright node tests/e2e.mjs
```

- `tests/sim.test.mjs` plays every mode headlessly with a bot and checks the invariants.
- `tests/parity.test.mjs` runs the original browser game's source next to this port with identical
  inputs and compares their state step by step. Point `ORIG_GAME` at the original `game.js`;
  the test skips itself when the file is absent.
- `tests/e2e.mjs` drives the real page in headless Chromium at phone and tablet sizes with
  multi-touch, a fake gamepad, keyboard and mouse, and audits the layout for overlaps and clipping.

## Credits

Game design, name and world: the original Bastion Afterdark from the MAGGA "After Hours" collection.
Fonts: [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) and
[Inter](https://github.com/rsms/inter), both under the SIL Open Font License 1.1
(license texts in `app/src/main/assets/game/fonts/`).
