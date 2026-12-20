<div align="center">

![Kurinji War Hero Banner](images/banner.jpg)

# KURINJI WAR — AR Laser Tag Combat

**Turn any room, backyard, or open arena into a real-world laser tag battlefield using your Android or iPhone — no extra hardware, no central server required.**

[![Direct Download APK](https://img.shields.io/badge/ANDROID%20APK-v1.0.0%20(7.95%20MB)-00E5FF?style=for-the-badge&logo=android&logoColor=080E1D)](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/KurinijiWar-Game-1.0.0.apk)
[![Direct Download IPA](https://img.shields.io/badge/iPHONE%20IPA-v1.0.0%20(1.48%20MB)-A78BFA?style=for-the-badge&logo=apple&logoColor=FFFFFF)](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/KurinijiWar-iOS-1.0.0.ipa)
[![Players](https://img.shields.io/badge/Players-2%E2%80%9310%20Friends-22C55E?style=for-the-badge)](#game-modes)
[![Connectivity](https://img.shields.io/badge/4G%2F5G%20%2B%20LAN-Hybrid%20Relay-FFB347?style=for-the-badge)](#decentralized-p2p-lan-mesh)
[![Range](https://img.shields.io/badge/Nearby%20Scan-%E2%89%A4%2025%20m-FF6A3D?style=for-the-badge)](#guest-login--private-rooms)

### [⬇ Direct Download Android APK — KurinijiWar-Game-1.0.0.apk (7.95 MB)](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/KurinijiWar-Game-1.0.0.apk)
### [⬇ Direct Download iPhone IPA — KurinijiWar-iOS-1.0.0.ipa (1.48 MB)](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/KurinijiWar-iOS-1.0.0.ipa)

</div>

---

## Download & Install

- **Direct APK Download Link:** https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/KurinijiWar-Game-1.0.0.apk
- **Raw Mirror Link:** https://raw.githubusercontent.com/nagarjunavenkatesan/kurinji-war/main/KurinijiWar-Game-1.0.0.apk
- **File:** `KurinijiWar-Game-1.0.0.apk` · **Size:** `7.95 MB` (`8,331,836` bytes) · **Signed:** v1 / v2 / v3 · **Android 7.0+**
- **SHA-256:** `a7989e5dab1f174d96e9cb22494d4c3f23c3b1e8671887c64e63c09982296201`

### Install on Android Phone
1. Tap the **[Direct Download Link](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/KurinijiWar-Game-1.0.0.apk)** above to download the APK straight to your phone.
2. Open the downloaded file (enable *Install unknown apps* if prompted).
3. Grant **Camera** and **Location** permissions when asked for rear-camera AR and 25 m nearby discovery.

Or install via ADB:
```powershell
adb install -r KurinijiWar-Game-1.0.0.apk
```

### iPhone / iOS Clone App (Cross-Play with Android)

The iPhone app is a **1:1 clone** of the Android UI, UX, sculpted 3D guns, 3D Armory, realistic quadcopter drones, rear-camera AR, and **Android ↔ iPhone cross-play** over the same `wss://` Cloud Relay & room codes.

- **Direct IPA Download Link:** https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/KurinijiWar-iOS-1.0.0.ipa
- **Raw Mirror Link:** https://raw.githubusercontent.com/nagarjunavenkatesan/kurinji-war/main/KurinijiWar-iOS-1.0.0.ipa
- **GitHub Release Mirror:** https://github.com/nagarjunavenkatesan/kurinji-war/releases/latest/download/KurinijiWar-iOS-1.0.0.ipa
- **File:** `KurinijiWar-iOS-1.0.0.ipa` · **Size:** `1.48 MB` (`1,549,125` bytes) · **Unsigned iOS App** · **iOS 15.0+**
- **SHA-256:** `32c604d1b5a437d215022d943fcc5505ec2cafa04f69395487e970f7bd2109a2`

#### Install on iPhone
1. Tap the **[Direct Download iPhone IPA](https://github.com/nagarjunavenkatesan/kurinji-war/raw/main/KurinijiWar-iOS-1.0.0.ipa)** link above to download `KurinijiWar-iOS-1.0.0.ipa`.
2. Because Apple requires a signed app on iPhone, install it using **AltStore**, **Sideloadly**, or sign it in **Xcode** with your Apple ID.
3. Grant **Camera**, **Location**, and **Motion** permissions when asked for rear-camera AR and 25 m nearby discovery.

#### Alternative: Instant iPhone Safari Web App (Zero Sideloading)
1. Host `game/www/` (from the `source` branch) over **HTTPS** (e.g., GitHub Pages / Vercel / Cloudflare Pages).
2. Open it in iPhone **Safari → Share → Add to Home Screen**.
3. Launches fullscreen in landscape with offline caching (`manifest.json` + `sw.js`), rear-camera AR, gyro aiming, real GPS `≤ 25 m` nearby discovery, and cross-play with Android phones.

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
| **AR Tag Friends** | **2–10** (Real World) | Live **rear-camera viewfinder** with optical target lock (motion silhouette + phone/team-color beacon). **Strict no-wallhack hiding:** friends behind walls or cover are never shown and cannot be hit. Requires at least 2 players (max 10) — not solo. |
| **AR Drones (Solo)** | Solo (1) | Close-to-mid-range **3D tactical drones** with selectable **`EASY` / `MEDIUM` / `HARD`** difficulty levels, per-wave **gun-based power damage** (`+5%` to `+25%/wave`), Scout/Shield/Bomber variants, and every 3rd wave an **APEX BOSS**. |
| **Virtual Arena** | **2–10** Friends *(or Solo)* | Full 3D tactical arena with cover barriers, virtual movement joystick, jump, and instant respawns. Friends lobby requires 2–10 players; Solo Virtual stays available for 1-player practice. |

---

## Realistic 3D Arsenal & Interactive Armory (6 Weapons)

All 6 weapons are sculpted with beveled `ExtrudeGeometry` profiles, open trigger guards, `LatheGeometry` scopes, mechanical blowback slides/bolts/pumps, and procedural PBR materials (brushed titanium, gunmetal, polished chrome, copper barrel accents, sand-tan polymer, pearl grips, carbon weave, stippled rubber).

- **Full-Screen 3D Armory:** Touch/mouse 360° rotatable 3D showcase on an emerald sunbeam stage, 16-tick segmented cyan stats (`DAMAGE`, `FIRE RATE`, `MAG`, `RELOAD`, `AIM`), **`▶ TRY`** instant test range button, and rarity-colored bottom carousel with live 3D weapon renders.
- **Lobby 3D Gun Cards:** Every player in the room lobby appears on a navy card displaying a real 3D render of their equipped gun, color indicator, name, and `HOST` / `READY` / `WAIT` badge.
- **Ballistic Firing FX:** 6-point star muzzle flashes, dynamic barrel `PointLight`, ejecting spinning brass casings, muzzle smoke puffs, tapered dual-layer tracers, and layered WebAudio SFX.

| Weapon | Armory Codename | Rarity | Mode | DMG | Headshot | RPM | Mag | Range |
|---|---|---|---|---:|---:|---:|---:|---:|
| **Pulse Pistol** | **VIPER** | Uncommon | Semi | 26 | 1.8× | 360 | 12 | 65 m |
| **Vector Rifle** | **RATTLER** | Rare | Auto | 19 | 1.6× | 640 | 30 | 95 m |
| **Arc SMG** | **ECHO** | Uncommon | Auto | 12 | 1.45× | 880 | 40 | 48 m |
| **Scatter Shotgun** | **VEGA** | Rare | Semi | 11 × 8 | 1.25× | 82 | 6 | 30 m |
| **Longshot Sniper** | **NOVA** | Epic | Semi | 88 | 2.1× | 44 | 5 | 200 m |
| **Siege Launcher** | **HALCYON** | Legendary | Semi | 72 + Splash | 1.0× | 48 | 4 | 120 m |

---

## Controls & Tactical Power-Ups

| Control | Function |
|---|---|
| **`FIRE`** *(large red button)* | Fire blaster (hold for full-auto weapons) |
| **`SCOPE`** *(left side)* | Aim down sights / Sniper scope zoom (left-thumb ergonomic placement) |
| **`VENT`** | Reload / vent weapon |
| **`⇄ GUN`** & Bottom Bar | Cycle or jump directly to any of the 6 weapons |
| **`JUMP`** | Jump in Virtual Arena |
| **`COOL`** *(Cooldown Device)* | Instantly reset blaster heat to `0%` and refill magazine |
| **`FLASH`** *(Flash Bang)* | Emit stun flash pulse that blinds nearby AR drones for `4.5 s` |
| **`BEACON ON/OFF`** | Lights a glowing team-color edge frame on your phone so friends' rear cameras lock onto you faster in AR Tag Friends mode |
| **`⌖ RECENTER`** | Recenter AR camera heading |
| **`MOVE ON / WALK AR`** | Toggle between thumbstick movement and pure physical walk-around AR |

**HUD Indicators:** Vertical HP & Ammo segmented gauges, live blaster Heat %, dynamic crosshair with red target-lock brackets, hitmarker X (gold on headshots/kills), floating damage popups (`-26`, `CRIT -47`, `ELIM`), killfeed pills, hurt vignette, and 360° off-screen arrows (AR Drones mode).

---

## Guest Login & Private Rooms

- **1-Tap Guest Login:** Enter a custom callsign or tap **Quick Guest Login** (auto-generates `Guest_XXXX` + unique peer ID) — no account or password required. Switch guest profiles anytime from Home via **`⇄ GUEST`**.
- **25 Meter Fast Nearby Discovery (4G/5G + Wi-Fi):** Uses **Geohash-5 + 8 neighbor buckets** over **multi-broker TLS WebSocket MQTT (`wss://`)** combined with local **LAN UDP multicast/broadcast** (`800 ms` beacon interval), then filters strictly to **`5 m – 25 m`** via GPS/Network Haversine distance. Works even when one friend is on Jio 5G and the other is on Airtel 4G!
- **Create Room / Join Room (2–10 Players Required):** Share the generated room code (`3W7H4`). Connects automatically over **Hybrid Cloud Relay** (EMQX → HiveMQ auto-failover) + **Offline LAN UDP Mesh** with message deduplication — works on **4G/5G Mobile Data, different Wi-Fi networks, AND offline hotspots**. Requires **at least 2 players (Max 10)** to start — cannot start solo.

---

## Decentralized P2P LAN Mesh

- **No central server / no host:** Every phone is an equal peer connected over encrypted UDP multicast (`239.255.77.88:42421`).
- **Room-code encryption:** 4–8 character room code derives a 256-bit room key (AES-256-GCM authenticated encryption in the Node/Java mesh; isolated per room).
- **Victim-authoritative damage:** Shooters send hit counts (`w` / `weapon`, `bodyHits`, `headHits`, `splashDist`); the target validates damage against the shared weapon table and broadcasts updated HP immediately.

---

## Honest Technical Notes

- In **AR Tag Friends** mode, detection runs completely offline on the rear camera video (`128×96` offscreen canvas at ~19 Hz) combining camera-compensated motion silhouettes and bright phone/team-color beacon highlights. Because standard phone RGB cameras lack depth/LiDAR sensors, turning **`BEACON ON`** (or wearing a vivid team color) makes locking onto stationary friends far more reliable.
- **Hybrid Connectivity:** Works across **4G/5G Mobile Data & different Wi-Fi networks** via TLS WebSocket MQTT Relay (`broker.emqx.io` → `broker.hivemq.com` auto-failover; hashed room tags, no personal data) **and** on offline **same Wi-Fi / hotspot** via native UDP multicast + broadcast mesh (`MulticastLock`).

---

## Automated Verification

| Suite | Result | What It Verifies |
|---|---|---|
| `ar_vr_parity.test.js` | **3 / 3 PASS** | AR Tag Friends spawns 3D opponent targets on close 5.5m/6.5m ring, pose sync preserves ring & HP, AR combat uses VR raycast + back-of-phone person lock |
| `sync_3p_and_dual_fire.test.js` | **5 / 5 PASS** | 3-player split-brain room join (EMQX + HiveMQ dual-broker fanout), 3rd-player auto-start guard (`2.8 s`), simultaneous fire w/ dropped packet, simultaneous fatal trade (both hit 0 HP), full component smoke |
| `ten_player_id.test.js` | **5 / 5 PASS** | 10 unique `P01`–`P10` 2-hue optical tags, dim/warm HSV pair lock, left-edge anti-hijack, ambiguity guard, dropped-packet hit retry/ACK + RTT |
| `kill_and_vision.test.js` | **6 / 6 PASS** | Killer/victim/spectator name banners, blank wall & white glare rejection, cyan beacon lock, vertical person (skin + torso) detection, off-center beacon rejection, exact roster `targetId` resolution, whip-pan rejection |
| `bidirectional_hp.test.js` | **3 / 3 PASS** | `wireMatchNet` direct-callback regression, bidirectional `100 → 0` HP drop + `game/hit_ack`, 3-player AR Tag strict routing (aiming at Bob never damages Charlie) |
| `logic.test.js` | **10 / 10 PASS** | Weapons, room codes, 10-player roster cap, haversine distance, damage caps, scores, spawns |
| `combat_hp.test.js` | **6 / 6 PASS** | `MatchNet` hit→HP decrease regression (`w` key), all 6 weapons killing at `0` HP, headshots, rocket splash, `AR TAG` hit delivery, blank wall hidden / beacon lock / zero ghost lock |
| `room_50m.test.js` | **3 / 3 PASS** | `50 m` nearby filter (`28 m` in / `85 m` & `1 km` out), Create Room → Guest Join → roster sync → match start, `parseRoomInvite` (`CODE` & `CODE@IP:PORT`) |
| `relay_hybrid.test.js` | **6 / 6 PASS** | CGNAT detection (`100.103.169.74`), MQTT v3.1.1 binary codec, geohash-5 overlap, 4G/5G 50 m nearby + room join, LAN/Cloud dedupe, HiveMQ broker failover |
| `friends_e2e.test.js` | **1 / 1 PASS** | Full Play With Friends lifecycle incl. `MIN_PLAYERS = 2` enforcement, AR mode sync, combat, leave & rejoin |
| `net.test.js` | **6 / 6 PASS** | 11-peer cap, all-ready start, coordinator rules, 1-player start blocked, poses/shots/hits/deaths/respawns |

---

## Repository Structure

| Branch | Contents |
cj|---|---|
| **`main`** *(this page)* | Ready-to-install **`KurinijiWar-Game-1.0.0.apk`** (Android), **`KurinijiWar-iOS-1.0.0.ipa`** (iPhone/iOS), preview images, and documentation |
| **`source`** | Complete source code: `game/` (Android Java + WebView + Three.js + Rear-Camera AR + PWA + tests + build script), `ios/` (native Swift `WKWebView` iPhone clone + XcodeGen spec), `.github/workflows/build-ios.yml` (`macos-latest` IPA builder), `KurinijiWarUnity/` (Unity 6 / 2022.3 LTS project), `p2p-mesh/` (standalone Node.js P2P mesh prototype), and `docs/` |

<div align="center">
  <sub>Built for fast, local, real-world AR laser tag with friends.</sub>
</div>
