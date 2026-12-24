<div align="center">

![Kurinji War Hero Banner](images/banner.jpg)

# KURINJI WAR — AR Laser Tag Combat

**Turn any room, backyard, or open arena into a real-world laser tag battlefield using your Android or iPhone — no extra hardware, no central server required.**

[![Direct Download APK](https://img.shields.io/badge/ANDROID%20APK-v1.0.0%20(7.95%20MB)-00E5FF?style=for-the-badge&logo=android&logoColor=080E1D)](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/Kurinji-War.apk)
[![Direct Download IPA](https://img.shields.io/badge/iPHONE%20IPA-v1.0.0%20(1.48%20MB)-A78BFA?style=for-the-badge&logo=apple&logoColor=FFFFFF)](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/Kurinji-War.ipa)
[![Players](https://img.shields.io/badge/Players-2%E2%80%9310%20Friends-22C55E?style=for-the-badge)](#game-modes)
[![Connectivity](https://img.shields.io/badge/4G%2F5G%20%2B%20LAN-Dual--Broker%20Relay-FFB347?style=for-the-badge)](#decentralized-p2p-lan-mesh)
[![Range](https://img.shields.io/badge/Nearby%20Scan-%E2%89%A4%2025%20m-FF6A3D?style=for-the-badge)](#guest-login--private-rooms)

### [⬇ Direct Download Android APK — Kurinji-War.apk (7.95 MB)](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/Kurinji-War.apk)
### [⬇ Direct Download iPhone IPA — Kurinji-War.ipa (1.48 MB)](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/Kurinji-War.ipa)

</div>

---

## Download & Install

- **Direct APK Download Link:** https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/Kurinji-War.apk
- **Raw Mirror Link:** https://raw.githubusercontent.com/nagarjunavenkatesan/kurinji-war/main/Kurinji-War.apk
- **File:** `Kurinji-War.apk` · **Size:** `7.95 MB` (`8,335,932` bytes) · **Signed:** v1 / v2 / v3 · **Android 7.0+**
- **SHA-256:** `16ac7785b1099ae338d43493303361264d1cc19d83710d14285cfb5383653880`

### Install on Android Phone
1. Tap the **[Direct Download Link](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/Kurinji-War.apk)** above to download the APK straight to your phone.
2. Open the downloaded file (enable *Install unknown apps* if prompted).
3. Grant **Camera** and **Location** permissions when asked for rear-camera AR and 25 m nearby discovery.

Or install via ADB:
```powershell
adb install -r Kurinji-War.apk
```

### iPhone / iOS Clone App (Cross-Play with Android)

The iPhone app is a **1:1 clone** of the Android UI, UX, sculpted 3D guns, 3D Armory, realistic quadcopter drones, rear-camera AR, and **Android ↔ iPhone cross-play** over the same `wss://` dual-broker Cloud Relay & room codes.

- **Direct IPA Download Link:** https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/Kurinji-War.ipa
- **Raw Mirror Link:** https://raw.githubusercontent.com/nagarjunavenkatesan/kurinji-war/main/Kurinji-War.ipa
- **GitHub Release Mirror:** https://github.com/nagarjunavenkatesan/kurinji-war/releases/latest/download/Kurinji-War.ipa
- **File:** `Kurinji-War.ipa` · **Size:** `1.48 MB` (`1,555,616` bytes) · **Unsigned iOS App** · **iOS 15.0+**
- **SHA-256:** `40079124ba6243bce62d3319f57c52c1192f8b0452d5062f31d88e5193089acf`

#### Install on iPhone
1. Tap the **[Direct Download iPhone IPA](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/Kurinji-War.ipa)** link above to download `Kurinji-War.ipa`.
2. Because Apple requires a signed app on iPhone, install it using **AltStore**, **Sideloadly**, or sign it in **Xcode** with your Apple ID.
3. Grant **Camera**, **Location**, and **Motion** permissions when asked for rear-camera AR and 25 m nearby discovery.

#### Alternative: Instant iPhone Safari Web App (Zero Sideloading)
1. Host `game/www/` (from the `source` branch) over **HTTPS** (e.g., GitHub Pages / Vercel / Cloudflare Pages).
2. Open it in iPhone **Safari → Share → Add to Home Screen**.
3. Launches fullscreen in landscape with offline caching (`manifest.json` + `sw.js`), rear-camera AR, gyro aiming, real GPS `≤ 25 m` nearby discovery, and cross-play with Android phones.

---

## Live App Screenshot

<div align="center">
  <img src="images/home-screen.jpg" alt="Kurinji War v1.0.0 Home Screen — AR Tag Friends, Solo Drones, Solo Virtual, 25m Nearby Players" width="90%" />
</div>

> *Live in-app screenshot of **Kurinji War v1.0.0** showing Guest Login callsign, 10-color swatches, 6 weapon quick-equip chips, **AR Tag Friends (2–10)**, **Solo Drones**, **Solo Virtual**, **Create / Join Room (2–10)**, Armory, Settings, and fast **≤ 25 m Nearby Players** scanner with real-time **● Online** status.*

---

## Game Preview

<div align="center">
  <img src="images/ar-gameplay.jpg" alt="Kurinji War AR Tag Concept Preview" width="76%" />
  <img src="images/logo.png" alt="Kurinji War App Icon" width="21%" />
</div>

> *Concept art illustrating real-world rear-camera AR laser tag gameplay alongside the official Kurinji War app icon.*

---

## Game Modes

| Mode | Players | How It Plays |
|---|---|---|
| **AR Tag Friends** | **2–10** (Real World) | Clean, full-screen **rear-camera viewfinder** (no colored border frame) with reliable 3-tier hit detection: 3D AR opponent ring targets + exact `P01`–`P10` 2-hue optical tag + 2-player back-of-phone person lock. Uses the **exact same battle-tested hit/ACK pipeline as Virtual mode**. Supports selectable **`1` / `3` / `5` / `7` rounds**. |
| **Solo Drones (AR)** | Solo (1) | Close-to-mid-range **realistic carbon-fiber 3D quadcopters** with ducted counter-rotating rotors, camera gimbal, nav LEDs, selectable **`EASY` / `MEDIUM` / `HARD`** difficulty, per-wave **gun-based power damage** (`+5%` to `+25%/wave`), and an **APEX BOSS** every 3rd wave. |
| **Virtual Arena (VR)** | **2–10** Friends *(or Solo)* | Full 3D tactical arena featuring a **golden-hour twilight sky dome**, starfield, **4 stadium floodlight towers**, cover barriers, selectable **`1` / `3` / `5` / `7` rounds**, smooth movement joystick, jump, and instant respawns. |

---

## Graphics & Performance

- **Selectable Graphics Presets** *(Settings → Graphics)*: **`AUTO` / `LOW` / `MEDIUM` / `HIGH` / `ULTRA`** (saved locally).
- **3-Tier WebGL Fallback & Context Recovery:** Automatically falls back cleanly on older or low-RAM phones (`Mali-4xx`, `Adreno 3xx`, `PowerVR SGX`, software renderers) and recovers from `webglcontextlost`.
- **Smooth 60 FPS Mobile Tuning:** Smart mobile pixel-ratio scaling, shadows disabled by default on `AUTO`–`HIGH` (`ULTRA` optional), throttled `~18 Hz` HUD DOM updates, cached 3D references, and lightweight `960×540` AR camera capture.

---

## Realistic 3D Arsenal & Interactive Armory (6 Weapons)

All 6 weapons are sculpted with beveled `ExtrudeGeometry` profiles, open trigger guards, `LatheGeometry` scopes, mechanical blowback slides/bolts/pumps, and procedural PBR materials (brushed titanium, gunmetal, polished chrome, copper barrel accents, sand-tan polymer, pearl grips, carbon weave, stippled rubber).

- **Full-Screen 3D Armory:** Touch/mouse 360° rotatable 3D showcase, segmented cyan stats (`DAMAGE`, `RUN PWR`, `FIRE RATE`, `MAG`, `RELOAD`, `AIM`), **`▶ TRY`** button, and rarity-colored carousel with live 3D weapon renders.
- **Lobby 3D Gun Cards:** Every player in the room lobby appears on a card showing a real 3D render of their equipped gun, **`P01`–`P10` 2-hue badge**, name, and `HOST` / `READY` / `WAIT` status.
- **Ballistic Firing FX & Step-by-Step HP Drop:** 6-point star muzzle flashes, dynamic barrel `PointLight`, spinning brass casings, smoke puffs, dual-layer tracers, layered WebAudio SFX, and strict **per-click `FIRE` step-down HP reduction** with smooth trailing bar transitions.

| Weapon | Armory Codename | Rarity | Mode | DMG | Headshot | RPM | Mag | Range |
|---|---|---|---|---:|---:|---:|---:|---:|
| **Pulse Pistol** | **VIPER** | Uncommon | Semi | 26 | 1.8× | 340 | 12 | 65 m |
| **Vector Rifle** | **RATTLER** | Rare | Auto | 19 | 1.6× | 640 | 30 | 95 m |
| **Arc SMG** | **ECHO** | Uncommon | Auto | 12 | 1.45× | 880 | 40 | 48 m |
| **Scatter Shotgun** | **VEGA** | Rare | Semi | 11 × 8 | 1.25× | 82 | 6 | 30 m |
| **Longshot Sniper** | **NOVA** | Epic | Semi | 88 | 2.1× | 44 | 5 | 200 m |
| **Siege Launcher** | **HALCYON** | Legendary | Semi | 72 + Splash | 1.0× | 48 | 4 | 120 m |

---

## Controls & Tactical HUD

| Control | Function |
|---|---|
| **`FIRE`** *(large red button)* | Fire blaster (1 click = 1 clean HP step; hold for full-auto; bulletproof pointer-release guards) |
| **`SCOPE`** *(left side)* | Aim down sights / Sniper scope zoom |
| **`VENT`** | Reload / vent weapon |
| **`⇄ GUN`** & Bottom Bar | Cycle or jump directly to any of the 6 weapons |
| **`JUMP`** | Jump in Virtual Arena |
| **`COOL`** *(Cooldown Device)* | Instantly reset blaster heat to `0%` and refill magazine |
| **`FLASH`** *(Flash Bang)* | Stun pulse that blinds nearby AR drones for `4.5 s` |
| **`⌖ RECENTER`** | Recenter AR camera heading |
| **`MOVE ON / WALK AR`** | Toggle between thumbstick movement and pure physical walk-around AR |
| **`←` Back Button** | Clean in-app back navigation across Home, Lobby, Armory, Match, and Results |

**HUD Indicators:** Live **`R 1/3`** rounds badge, vertical HP & Ammo segmented gauges, live blaster Heat %, dynamic crosshair with red target-lock brackets, hitmarker X (gold on headshots/kills), floating damage popups, live Squad HP strip, killer/victim killfeed pills, hurt vignette, and 360° drone direction arrows.

---

## Guest Login, Rounds & Private Rooms

- **1-Tap Guest Login:** Enter a custom callsign or tap **Quick Guest Login** (`Guest_XXXX`) — no account or password required. Switch profiles anytime via **`⇄ GUEST`**.
- **25 Meter Fast Nearby Discovery (4G/5G + Wi-Fi):** Uses **Geohash-5 + 8 neighbor buckets** over **dual-broker TLS WebSocket MQTT (`wss://`)** combined with local **LAN UDP multicast/broadcast** (`800 ms` beacon interval), strictly filtered to **`5 m – 25 m`** via Haversine distance with instant **`● Online` / `○ Offline`** detection.
- **Create / Join Room (2–10 Players Required):** Share your generated room code (`K7Q2X`). Connects simultaneously over **EMQX + HiveMQ dual-broker Cloud Relay** (zero split-brain for 3–10 players!) + **Offline LAN UDP Mesh** with deduplication.
- **Selectable Rounds (`1` / `3` / `5` / `7`):** Host picks the round count in the Lobby (synced automatically to every friend). Multi-round matches run **`5` kills** (or `2 min`) per round and rank Results by **Round Wins → Kills → Deaths**.

---

## Decentralized P2P LAN Mesh

- **No central server / no host:** Every phone is an equal peer connected over encrypted UDP multicast (`239.255.77.88:42421`) + subnet broadcast fallback (`42422`/`42423`) with `WifiManager.MulticastLock`.
- **Room-code encryption:** 4–8 character room code derives a 256-bit room key (AES-256-GCM authenticated encryption in the Java/Node mesh).
- **Victim-authoritative damage with auto-retry & ACK:** Shooters send hit claims (`hitId`, `w` / `weapon`, `bodyHits`, `headHits`, `splashDist`) with **4× retry (`180 ms`)**; victims validate against the weapon table, dedupe strictly by `hitId`, update HP, and return `game/hit_ack` with live **RTT ms**. Simultaneous fire and early-countdown shots are buffered and processed symmetrically on both sides.

---

## Automated Verification

| Suite | Result | What It Verifies |
|---|---|---|
| `ghost_move_and_hp_seq.test.js` | **5 / 5 PASS** | VR deterministic spawn index (no spawn-on-top drift), monotonic `hpSeq` blocking stale HP bounce-back, 5 cm idle deadzone, `seq` codec preservation, `hudLoop` duplicate guard & stuck-joystick resets |
| `ar_vr_parity.test.js` | **3 / 3 PASS** | AR Tag Friends spawns 3D opponent targets on close `5.5m`/`6.5m` ring, pose sync preserves ring & HP, VR raycast + back-of-phone person lock |
| `sync_3p_and_dual_fire.test.js` | **5 / 5 PASS** | 3-player split-brain room join (EMQX + HiveMQ dual-broker fanout), 3rd-player auto-start guard (`2.8 s`), simultaneous fire w/ dropped packet, simultaneous fatal trade (both `0 HP`), component smoke |
| `ten_player_id.test.js` | **5 / 5 PASS** | 10 unique `P01`–`P10` 2-hue optical tags, dim/warm HSV pair lock, left-edge anti-hijack, ambiguity guard, dropped-packet hit retry/ACK + RTT |
| `kill_and_vision.test.js` | **6 / 6 PASS** | Killer/victim/spectator name banners, blank wall & white glare rejection, cyan beacon lock, vertical person (skin + torso) detection, off-center rejection, whip-pan rejection |
| `bidirectional_hp.test.js` | **3 / 3 PASS** | `wireMatchNet` direct-callback regression, bidirectional `100 → 0` HP drop + `game/hit_ack`, 3-player AR Tag strict routing |
| `logic.test.js` | **10 / 10 PASS** | Weapons, room codes, 10-player roster cap, haversine distance, damage caps, scores, spawns |
| `combat_hp.test.js` | **6 / 6 PASS** | `MatchNet` hit→HP decrease regression (`w` key), all 6 weapons killing at `0` HP, headshots, rocket splash, `AR TAG` hit delivery |
| `room_50m.test.js` | **3 / 3 PASS** | Nearby filter, Create Room → Guest Join → roster sync → match start, `parseRoomInvite` (`CODE` & `CODE@IP:PORT`) |
| `relay_hybrid.test.js` | **6 / 6 PASS** | CGNAT detection (`100.103.169.74`), MQTT v3.1.1 binary codec, geohash-5 overlap, 4G/5G room join, LAN/Cloud dedupe, HiveMQ broker failover |
| `friends_e2e.test.js` | **1 / 1 PASS** | Full Play With Friends lifecycle incl. `MIN_PLAYERS = 2` enforcement, AR mode sync, combat, leave & rejoin |
| `net.test.js` | **6 / 6 PASS** | 11-peer cap, all-ready start, coordinator rules, 1-player start blocked, poses/shots/hits/deaths/respawns |

---

## Repository Structure

| Branch | Contents |
|---|---|
| **`main`** *(this page)* | Ready-to-install **`Kurinji-War.apk`** (Android), **`Kurinji-War.ipa`** (iPhone/iOS), live screenshot & preview images, and documentation |
| **`source`** | Complete source code: `game/` (Android Java + WebView + Three.js + Rear-Camera AR + PWA + tests + build script), `ios/` (native Swift `WKWebView` iPhone clone + XcodeGen spec), `.github/workflows/build-ios.yml` (`macos-latest` IPA builder), `KurinijiWarUnity/` (Unity 6 / 2022.3 LTS project), `p2p-mesh/` (standalone Node.js P2P mesh prototype), and `docs/` |

<div align="center">
  <sub>Built for fast, local, real-world AR laser tag with friends on Android &amp; iPhone.</sub>
</div>
