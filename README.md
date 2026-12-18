# Kuriniji War â€” Local Rebrand Build + P2P Mesh Prototype

This workspace contains two deliverables built from the official **Light Wars AR 8.0.0** Android release (`com.lasertag.lightwars`):

1. **A locally modified, rebranded installable build** â€” `KurinijiWar-Game-1.0.0.apk (new game APK)`.
2. **A decentralized, hostless P2P mesh multiplayer prototype** â€” `p2p-mesh/` (standalone, tested; **not** injected into the compiled game â€” see the honest status below).

---

## 1. Kuriniji War rebrand build

**SHA-256:** `2b0be36f68749b6d1b471d80acf2b7c4536e4bd76a836a30c3ce35c0d9221ec3`

### What changed

| Area | Change |
|---|---|
| Launcher label | `app_name` in `res/values/strings.xml` â†’ **Kuriniji War** (applies to every locale; confirmed by `aapt2 dump badging`: `application-label:'Kuriniji War'`) |
| Android startup splash | `res/drawable/unity_static_splash.png` replaced (2340Ã—1080). Left side keeps the original gloved hand cut-out; right side is a new dark navy/cyan tactical panel reading **KURINIJI WAR** with a "TACTICAL AR COMBAT" tagline |
| Adaptive launcher icon | `ic_launcher_foreground.png` / `ic_launcher_background.png` regenerated for every density (`ldpi` 81, `mdpi` 108, `hdpi` 162, `xhdpi` 216, `xxhdpi` 324, `xxxhdpi` 432): cyan reticle ring + angular white-cyan **K** monogram with orange accent on navy ray background |
| Legacy icon | `mipmap-mdpi/app_icon.png` regenerated (96Ã—96 rounded icon) |
| Splash window color | Already `#ff080e1d` (`staticSplashScreenBackgroundColor`) â€” matches the new splash, left as is |

Previews: `work/branding/preview_splash.png`, `work/branding/preview_icon.png`, `work/branding/icon_composite_432.png`.
Generator script: `work/branding` outputs are produced by `%LOCALAPPDATA%\Temp\opencode\lw\make_branding.py` (PIL).

### What did NOT change

- Package ID remains `com.lasertag.lightwars`, versionCode `65`, versionName `8.0.0`, minSdk `34` (Android 14), targetSdk `36`, **arm64-v8a only**.
- Firebase/Google config, billing, and all game code/assets are untouched: `global-metadata.dat`, `data.unity3d`, `libil2cpp.so`, `datapack.unity3d`, scripts and Unity assemblies are byte-identical to the official APK. Backend compatibility with the original Firebase project is preserved.
- **In-game runtime branding is not rebranded.** The Unity title/menu UI is drawn at runtime by compiled IL2CPP code whose `global-metadata.dat` is encrypted (15.4 MB high-entropy blob; no plaintext header/strings). No title/logo textures exist in the asset packs to swap. Inside the running game, menus/text will still say "Light Wars AR" (and the Unity launch loader may show original art). Changing that requires decrypted metadata/source or a full runtime hook, not resource edits. The launcher, system splash, and icon **are** rebranded.

### Signing and install

All three split APKs are re-signed with the same local keystore so Android accepts them as one app:

- Keystore: `work\kuriniji-war.keystore` (PKCS12)
- Alias: `kuriniji` â€” store/key password: `kurinijiwar`
- Certificate DN: `CN=Kuriniji War, OU=Local Mod, O=Kuriniji War, L=Local, ST=Local, C=IN`
- Certificate SHA-256: `26:38:64:63:60:11:3D:D9:9F:85:7A:23:37:7D:1F:A5:E0:EF:7B:14:80:3E:26:BD:68:81:19:38:74:22:BC:CB`
- Schemes: APK Signature Scheme v2 + v3 present on all splits; `apksigner verify` reports **Verifies** for base, config split, and asset pack.

Because the signing key differs from the official release, **uninstall the official Light Wars AR first**:

```powershell
adb uninstall com.lasertag.lightwars
```

Install options:

- **- **ADB (splits already extracted):**

```powershell
adb install-multiple `
  "C:\Users\HP\Music\kuriniji war\dist\KurinijiWar-8.0.0-splits\com.lasertag.lightwars.apk" `
  "C:\Users\HP\Music\kuriniji war\dist\KurinijiWar-8.0.0-splits\config.arm64_v8a.apk" `
  "C:\Users\HP\Music\kuriniji war\dist\KurinijiWar-8.0.0-splits\UnityDataAssetPack.apk"
```

Requirements: **arm64 Android 14+ device**. The available AVD (`Pixel_10`, x86_64 API 36.1) cannot run arm64-only native libraries, so on-device launch was not runtime-tested; static verification (manifest, label, icons/splash inside the APK, signatures, zip integrity) passed. See `docs/BUILD_REPORT.md` for the full evidence.

---

## 2. Decentralized P2P mesh multiplayer

> **Honest status:** The shipped game has **no working P2P mesh** and its multiplayer is cloud-backed Firebase private rooms. Full in-game integration is not achievable by editing this compiled APK: it is IL2CPP with encrypted metadata and no P2P transport library. What is delivered instead is a **working, tested, standalone P2P mesh transport prototype + architecture and Unity integration plan** in `p2p-mesh/`.

### What was built (`p2p-mesh/`)

A zero-dependency Node.js UDP mesh transport implementing the requested architecture:

- **No central server / no host** â€” every peer is equal, partial-mesh relay works across multiple hops.
- **Room-code encrypted** â€” 4-letter room code â†’ scrypt 256-bit key â†’ AES-256-GCM on every datagram; different room codes cannot read/inject/join; tamper rejected.
- **LAN discovery + manual seeds** â€” UDP multicast `239.255.77.88:42421` (verified working between two local processes) plus `addSeed(host, port)` bootstrap.
- **Controlled flooding for broadcasts** â€” TTL, split horizon, 8-byte message-id dedupe â†’ exactly-once per peer even with cycles.
- **Routed + acknowledged messages** â€” `sendTo(peerId, topic, payload)` returns a promise resolving on ack or timeout, works over relays.
- **Hostless replicated state** â€” LWW registers `(Lamport clock, peerId)` with deterministic tie-break and anti-entropy sync; partitions merge to identical state.
- **Membership gossip** â€” split-horizon route table so stale membership cannot circulate loops; dead peers detected and routed around.

### Verified results

```
Kuriniji War P2P mesh test suite (5 tests)

PASS  room encryption: AES-256-GCM round-trip, room isolation and tamper rejection
PASS  5-node line mesh: membership gossip, flooded broadcast, relayed messaging and state sync
PASS  redundant links (triangle) do not duplicate or loop messages
PASS  partitioned peers converge deterministically via LWW tie-break after merging
PASS  different room codes never join or exchange data

5 passed, 0 failed
```

`node demo.js` runs a 4-node line `Aâ€”Bâ€”Câ€”D` and shows hostless membership, LWW state convergence, acknowledged `Aâ†’D` delivery across 2 relays, deduplicated broadcast, and partition detection after stopping relay `B`. LAN multicast discovery was also verified live with two processes (`alpha`, `bravo`).

### Run it

```powershell
cd "C:\Users\HP\Music\kuriniji war\p2p-mesh"
node test.js
node demo.js
# LAN mode on multiple devices/processes in the same room:
node demo.js --lan K7Q2 --id alpha
node demo.js --lan K7Q2 --id bravo
```

### Why it is not inside the APK yet

- Unity `6000.6.11f1` IL2CPP, `global-metadata.dat` encrypted â†’ no static managed-code patching.
- No Photon / Mirror / Netcode / Unity Transport / WebRTC / LiteNetLib / Coherence managed assembly to reconfigure.
- Multiplayer room flow is compiled into `LightWars.Runtime` (`LightWars.AR.RoomEngine`, `RoomMemory`, `RoomOpenAir`, `LightWars.Data.LobbyRoster`, `MatchModels`, `BattlefieldMatch`) backed by Firebase Auth/Firestore/Functions/private server rooms.
- Putting the mesh into actual gameplay requires the original Unity source (or a netcode rewrite): a custom transport (WebRTC DataChannels or Unity Transport), port of `mesh.js`, mapping of pose/shots/hits/match state/AR anchors, and a native Android bridge; details, wire protocol and integration roadmap are in [`p2p-mesh/README.md`](p2p-mesh/README.md).

---

## Workspace map

| Path | Contents |
|---|---|
| `KurinijiWar-Game-1.0.0.apk (new game APK)` | Final rebranded XAPK (3 signed split APKs, same layout as original XAPK) |
| `dist\KurinijiWar-8.0.0-splits\` | The 3 final signed APKs for `adb install-multiple` |
| `dist\build-manifest.json` | Sizes, SHA-256 hashes, signer info |
| `p2p-mesh\` | `mesh.js`, `test.js`, `demo.js`, `README.md`, `package.json` |
| `docs\BUILD_REPORT.md` | Detailed RE findings, build pipeline, verification evidence, limitations |
| `work\` | Original XAPK/splits, decoded apktool project, branding previews/generator output, build intermediates, keystore |
| `work\branding\` | New splash/icon masters and previews |

Original unmodified source: `work\LightWarsAR-8.0.0-original.xapk` (SHA-256 `780111d976e1f9584c7f02111b85feef333cdd1dc0fd8a24c34faad292995853`, 415,119,164 bytes).

