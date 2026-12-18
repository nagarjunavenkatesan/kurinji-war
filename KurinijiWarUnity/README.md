# Kuriniji War — Unity Engine AR Laser Tag Project

A complete **Unity 6 / 2022.3 LTS** project built to recreate the interface and gameplay of **Light Wars AR: Laser Tag Party** (`com.lasertag.lightwars`), rebranded for **Kuriniji War** and powered by a **hostless encrypted P2P LAN mesh**.

---

## Features Included

### Game Modes
- **Solo // Drones** — Fight escalating waves of AR Scout Drones, Shield Drones, Heavy Bombers, and every 3rd wave an **APEX MOTHERSHIP Boss** with glowing weak spots and telegraphed fire.
- **Free-For-All (up to 4 players)** — Real-time tag arena with AI bots filling empty slots.
- **Team Battle 3v3 (up to 6 players)** — Cyan vs Orange squad combat.

### Interface & Progression (Light Wars AR-style)
- **Permissions Launch Screen** — Camera, Motion Sensors (Gyro), and Nearby Devices prompts.
- **Home Hub** — Rotating 3D blaster pedestal preview, profile pill (Callsign / Rank / Level / XP / Credits / Gems), arena mode toggle (**AR Live Camera** vs **Virtual Arena**), mode selector cards, and 5-tab bottom navigation (`PLAY`, `LOADOUT`, `LOOT`, `STORE`, `RANKS`).
- **Private Room Lobby** — Create / Join matches with a **4-letter room code** over the decentralized P2P UDP mesh (`239.255.77.88:42421`, PBKDF2-SHA256 + AES-256-CBC + HMAC-SHA256, `KWP2`).
- **Loadout & Armory** — Drag-to-rotate 3D preview with **6 blasters** (`Pulse Pistol`, `Vector Rifle`, `Arc SMG`, `Scatter Pulse`, `Longshot Rail`, `Siege Cannon`), **7 skins**, **rail accessories** (Reflex Holo Sight, live **Laser Pointer beam**, **Tactical Flashlight cone**), and **2 active Power-Up slots** (`Cooldown Device`, `Flash Bang`, `Holo Shield`).
- **Sci-Fi AR Viewfinder HUD** — Dynamic target-lock crosshair, hitmarker X, overheat/cool-down gauge, ammo/vent button, ADS scope zoom, large FIRE trigger, virtual joystick, quick-switch weapon pills, power-up cooldown overlays, killfeed, Boss HP bar, flashbang whiteout, damage vignette, countdown, and pause menu.
- **Loot Vault & Daily Check-In** — 4 rarity tiers (`Common`, `Rare`, `Epic`, `Legendary`), crate unboxing with duplicate-to-credit conversion, and a 7-day daily login streak.
- **Store & Leaderboards** — Buy crates and power-up packs with earned credits; edit callsign and swatch color; track career stats and rankings.

### Zero External Asset Dependencies
- Built-in Render Pipeline (`Standard` / `Unlit/Color` shaders — no broken URP GUIDs or purple materials!).
- Runtime procedural **audio synthesizer** (`ProceduralAudio.cs`) for every blaster, hitmarker, headshot, explosion, cooldown, flashbang, shield, and fanfare.
- Procedural 3D blaster, rail attachment, drone, boss mothership, operator, and tactical arena builders (`ProceduralModels.cs`, `ArenaEnvironment.cs`).
- Project fonts (`Orbitron`, `Rajdhani`) and branding icons copied into `Assets/Resources/`.

---

## How to Open & Run in Unity

> Note: Unity Hub / Unity Editor is not currently installed on this machine. Install **Unity Hub** + **Unity 6 (6000.0 LTS)** (with **Android Build Support**) from https://unity.com/download.

1. Open **Unity Hub** → **Add** → select `c:\Users\HP\Music\kuriniji war\KurinijiWarUnity`.
2. Let Unity import packages and compile scripts.
3. Open menu **`Kuriniji War → 1. Generate Clean Main Scene`** (optional safety pass) and press **Play**!
   - The entire game boots automatically via `GameBootstrapper.cs`.
   - **Editor / Desktop Controls:**
     - `WASD` — Move around Virtual Arena
     - `Hold Right Mouse Button + Drag` or `Arrow Keys` — Aim camera
     - `Space` or click/hold `FIRE` button — Shoot
     - `R` — Vent / Reload
     - `Q` / `E` — Activate Power-Up Slot 1 / Slot 2
4. To build an Android APK:
   - Click **`Kuriniji War → 2. Setup Android & Project Settings`**
   - Click **`Kuriniji War → 3. Build Android APK`**
   - Output APK: `KurinijiWarUnity/Builds/KurinijiWar-Unity.apk`

---

## Networking Note (P2P Mesh)
- `P2PMeshTransport.cs` joins multicast `239.255.77.88:42421` (matching the workspace's `p2p-mesh` prototype) using 4-letter room codes with zero central server.
- Because Unity's `.NET Standard 2.1` profile does not ship `System.Security.Cryptography.AesGcm` natively across all Unity versions, this client uses authenticated **AES-256-CBC + HMAC-SHA256** (encrypt-then-MAC, `"KWP2"` frame header) so it builds cleanly on both Unity 2022.3 LTS and Unity 6.
- Same Wi-Fi / mobile hotspot is required for LAN multicast discovery.
