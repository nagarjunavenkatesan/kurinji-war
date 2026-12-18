# Kuriniji War — Build Report, Verification Evidence, and P2P Feasibility

Date: 2026-12-17
Workspace: `C:\Users\HP\Music\kuriniji war`

---

## 1. Source provenance

- Source package: official **Light Wars AR 8.0.0** XAPK (Uptodown), saved as `work\LightWarsAR-8.0.0-original.xapk`
  - Size: 415,119,164 bytes
  - SHA-256: `780111d976e1f9584c7f02111b85feef333cdd1dc0fd8a24c34faad292995853`
  - Entries (3 split APKs, no manifest.json/icon): `UnityDataAssetPack.apk`, `com.lasertag.lightwars.apk`, `config.arm64_v8a.apk`
- Extracted to `work\original\`:
  - `com.lasertag.lightwars.apk` — base APK: 694 entries
  - `config.arm64_v8a.apk` — 34 entries (arm64-v8a native libraries only)
  - `UnityDataAssetPack.apk` — asset pack split (305.1 MB `datapack.unity3d`, 17.4 MB `resources.resource`, configs)
- `aapt2 dump badging` (original base): package `com.lasertag.lightwars`, versionCode 65, versionName 8.0.0, targetSdk 36, minSdk 34, label `Light Wars AR`, native code `arm64-v8a`.
- Original signer: Google/Android release cert `c83cb35794935c02962163de1370ce64e8632dee727379b6739c2c908f7a759c` (v1+v2+v3, SourceStamp present).

## 2. Reverse-engineering findings relevant to rebrand and P2P

- **Engine:** Unity `6000.6.11f1`, IL2CPP, ARM64 only.
- **Managed metadata:** `assets/bin/Data/Managed/Metadata/global-metadata.dat` is 15,406,510 bytes, SHA-256 prefix `ddd907faaf864f2721e8...`, fully encrypted/high entropy (entropy ~7.997 throughout, zero runs ≥16 bytes, no valid IL2CPP header). Static Il2CppDumper-style parsing and string-literal patching are not possible without decryption.
- **Scripting assemblies (202 total)** include `LightWars.Pure.dll`, `LightWars.Runtime.dll`, `LightWars.Store.UnityIap.dll`, `LightWars.Native.*`, Firebase (App/Auth/Firestore/Functions/Messaging/RemoteConfig/Analytics/AppCheck/Crashlytics), Google Mobile Ads, Unity Purchasing, gameplay framework assemblies, ARCore subsystems. **No P2P library** (no Photon, Mirror, Netcode, Unity Transport, WebRTC, LiteNetLib, Colyseus, SignalR, or managed Coherence assembly).
- **Networking model:** Firebase-backed cloud rooms. `google-services-desktop.json` project `light-wars-ar` (project number `604409491401`, app id `1:604409491401:android:9d1e11bab718d66c58c218`). Public game description confirms "each match gets its own private server room". App classes include `LightWars.AR.RoomEngine`, `RoomMemory`, `RoomOpenAir`, `LightWars.Data.LobbyRoster`, `CallablePolicy`, `MatchModels`, `LightWars.Battlefield.BattlefieldMatch`, `LightWars.UI.LobbyLocation`.
- **Unity assets:** `data.unity3d` (4.09 MB, 4,727 objects, 4,514 MonoScripts, 4 GameObjects) and `datapack.unity3d` (305.1 MB, 9,464 objects, 875 Texture2D, 581 Sprites, 841 AudioClips, 175 TextAssets, 5 Canvases) were scanned with UnityPy 1.25.4. No Light Wars title/wordmark texture or sprite exists in the asset packs; the runtime UI text is produced from encrypted IL2CPP code. `Shaka`/`Shaka-Tablet` splash sprites exist in `data.unity3d`. Raw string scans found only `LightWars/` paths and `https://lightwarsar.com/`.
- **Android branding resources:** launcher label controlled by `res/values/strings.xml` `app_name`; app icon by `@mipmap/app_icon` adaptive XML (`ic_launcher_background` + `ic_launcher_foreground` per density, legacy `mipmap-mdpi/app_icon.png`); Android startup splash by `res/drawable/unity_static_splash.png` (2340×1080). Theme `BaseUnityTheme` sets splash background `@color/staticSplashScreenBackgroundColor` = `#ff080e1d`.
- **Anti-tamper note:** base APK contained `stamp-cert-sha256` source stamp and v1 `META-INF` signatures; these were removed for re-signing (including from splits) so no stale SourceStamp signature causes install rejection.

## 3. Changes applied (base APK decoded with apktool 2.12.0 `-s`)

| Resource | Original | New |
|---|---|---|
| `res/values/strings.xml` → `app_name` | `Light Wars AR` | `Kuriniji War` (all locales resolve to it) |
| `res/drawable/unity_static_splash.png` | 2340×1080 RGB, 1,706,218 bytes, "LIGHT WARS AR" | 2340×1080 RGB, 1,276,130 bytes, SHA-256 `3332a024b221d433...`, left-side original gloved hand + new navy/cyan panel "KURINIJI WAR / TACTICAL AR COMBAT" |
| `res/mipmap-{ldpi,mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher_foreground.png` | Gloved hand cutout | Cyan reticle ring + white-cyan angular "K" monogram + orange accent (108dp adaptive canvas, 81–432 px) |
| `res/mipmap-{...}/ic_launcher_background.png` | Cyan radiating dotted background | Dark navy gradient with subtle rays, dots and vignette (81–432 px) |
| `res/mipmap-mdpi/app_icon.png` | 96×96 legacy icon | 96×96 rounded composite of new foreground/background |
| `res/values/colors.xml` | `staticSplashScreenBackgroundColor #ff080e1d` | Unchanged (already matches new dark splash) |

**Unchanged (byte-identical inside rebuilt base APK):** `assets/bin/Data/Managed/Metadata/global-metadata.dat` (hash `ddd907faaf864f27...`), `assets/bin/Data/data.unity3d` (`4f3b1fdc6aab5965...`), `classes.dex`, `classes2.dex`, Firebase config/assets, all Unity game assets; in the splits, `libil2cpp.so` (`3676e481196afbdb...`), all `.so` files and `datapack.unity3d` are unchanged in content (only signatures/source-stamp entries were stripped and the APKs re-signed). `AndroidManifest.xml` binary encoding was reserialized by apktool; manifest semantics (package, label ref, icon ref, permissions, activities) are unchanged.

Branding generator: `%LOCALAPPDATA%\Temp\opencode\lw\make_branding.py` (Python 3 + Pillow 13.0.0 in `%LOCALAPPDATA%\Temp\opencode\lw\venv`). Windows fonts used: `impact.ttf`, `bahnschrift.ttf`, `segoeuib.ttf`. Masters/previews saved under `work\branding\`.

## 4. Build and signing pipeline

Tools (not on PATH; invoked via absolute paths):
- Java/JDK: `C:\Users\HP\.jdks\jbr-21.0.11\bin\java.exe`
- apktool 2.12.0: `%LOCALAPPDATA%\Temp\opencode\lw\apktool.jar`
- Android SDK build-tools 36.1.0: `aapt2.exe`, `zipalign.exe`, `apksigner.bat` (and `lib\apksigner.jar`)

Steps:
1. Decode base with `apktool d -s -o work\base-decoded work\original\com.lasertag.lightwars.apk`.
2. Apply strings edit and branding assets (`make_branding.py` writes directly into decoded `res\`).
3. Rebuild base: `java -Xmx3g -jar apktool.jar b work\base-decoded -o work\build\base-unsigned.apk` → 97,120,261 bytes.
4. Strip old signing residue from clean splits (`strip_splits.py`): remove `stamp-cert-sha256`, `META-INF/MANIFEST.MF`, `META-INF/BNDLTOOL.SF`, `META-INF/BNDLTOOL.RSA`, preserving entry names/compression → `work\build\config.arm64_v8a-unsigned.apk` (44,762,960 B), `work\build\UnityDataAssetPack-unsigned.apk` (322,525,117 B).
5. Align each with `zipalign -p -f 4` → `work\build\aligned\{base,config.arm64_v8a,UnityDataAssetPack}.apk`.
6. Sign each with the project keystore:
   - Keystore `work\kuriniji-war.keystore` (PKCS12), alias `kuriniji`, store/key password `kurinijiwar`
   - `apksigner sign --ks ... --ks-key-alias kuriniji --ks-pass pass:kurinijiwar --key-pass pass:kurinijiwar --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --v4-signing-enabled false --out work\build\signed\<name>.apk work\build\aligned\<name>.apk`
   - Result files: `work\build\signed\base.apk`, `config.arm64_v8a.apk`, `UnityDataAssetPack.apk`.
   - Note: apksigner prints v2/v3 blocks in all three APKs (inspected manually in the APK Signing Block: v2 id `0x7109871a`, v3 id `0xf05368c0`). Because base/config declare minSdk 34, `apksigner verify` reports v3 as the verified scheme for them (v1/v2 not needed); the asset pack (no minSdk in its split manifest) verifies under v1+v2+v3. All three report `Verifies` with the same signer.
7. Copy final signed splits to `dist\KurinijiWar-8.0.0-splits\` using original XAPK entry names.
8. Package `KurinijiWar-8.0.0.xapk` with Python `zipfile` (deflate level 6, streaming), entries in original XAPK order: `UnityDataAssetPack.apk`, `com.lasertag.lightwars.apk`, `config.arm64_v8a.apk`.

## 5. Verification evidence

### XAPK

- File: `KurinijiWar-8.0.0.xapk`
- Size: 422,031,434 bytes (402.48 MiB)
- SHA-256: `2b0be36f68749b6d1b471d80acf2b7c4536e4bd76a836a30c3ce35c0d9221ec3`
- `zipfile.testzip()` → `None` (no corrupt entries)
- Entries and per-entry SHA-256 match the signed files in `work\build\signed\` and `dist\KurinijiWar-8.0.0-splits\`:

| Entry | Bytes | SHA-256 |
|---|---|---|
| `com.lasertag.lightwars.apk` (base) | 97,187,790 | `07dbad0ee92fe02ed56f974d4c4d59b5df09535d55679744b761fef877353d7a` |
| `config.arm64_v8a.apk` | 44,772,205 | `346aca2a552ca8a2fb3f514edb5d3e1244ac3807ba06979c8e7104f98a73ae0b` |
| `UnityDataAssetPack.apk` | 322,531,944 | `e39f65536283dbd4f78d580e536fd4997d5cf407dd1000c624eb662d7a77581f` |

### Manifest / label (`aapt2 dump badging` on signed base)

```
package: name='com.lasertag.lightwars' versionCode='65' versionName='8.0.0' ... compileSdkVersion='36'
targetSdkVersion:'36'
application-label:'Kuriniji War'
application-icon-120..65534:'res/mipmap-anydpi/app_icon.xml'
launchable-activity: name='com.google.firebase.MessagingUnityPlayerActivity'
```

### Signatures (`apksigner verify --verbose --print-certs`)

All three signed APKs: `Verifies`, `Number of signers: 1`, certificate DN `CN=Kuriniji War, OU=Local Mod, O=Kuriniji War, L=Local, ST=Local, C=IN`, certificate SHA-256 `2638646360113dd99f857a23377d1fa5e0ef7b14803e26bd688119387422bccb`.
Base and config: v3 verified true (minSdk 34); asset pack: v1/v2/v3 verified true. No SourceStamp residue (`stamp-cert-sha256` absent from all splits).

### Content checks inside final base APK

- `res/drawable/unity_static_splash.png`: 1,276,130 bytes, SHA-256 prefix `3332a024b221d433eb78...` (new art)
- `res/mipmap-xxxhdpi/ic_launcher_foreground.png`: 76,915 bytes, prefix `817f8e97a3b90c04...`
- `res/mipmap-xxxhdpi/ic_launcher_background.png`: 55,122 bytes, prefix `cfa243f058d7f1d3...`
- `res/mipmap-mdpi/app_icon.png`: 16,038 bytes, prefix `f6b89d061916cacf...`
- `global-metadata.dat`, `data.unity3d`: unchanged hashes (above)

## 6. P2P mesh feasibility outcome

- Static evidence: the APK contains no usable P2P transport or moddable matchmaking code; Firebase cloud rooms are compiled into encrypted-metadata IL2CPP code. A real in-game P2P mesh cannot be produced by APK resource patching alone.
- Delivered instead: a tested standalone prototype in `p2p-mesh\` (`mesh.js`, `test.js`, `demo.js`, `README.md`) implementing a hostless, serverless, room-code-encrypted UDP mesh with LAN multicast discovery, gossip membership (split horizon), controlled flooding + dedupe, acknowledged multi-hop routing, and LWW CRDT state with anti-entropy sync.
- Test result: **5 passed, 0 failed** (`node test.js`). Live LAN discovery verified between two local processes (`alpha` → `bravo` via multicast `239.255.77.88:42421`, direct unicast links established).
- Architecture, wire protocol, limits, and Unity integration roadmap (WebRTC/Unity Transport, native Android bridge, mapping of game events/AR anchors, permissions) are documented in `p2p-mesh\README.md`.
- Clear caveat: in-game multiplayer in the rebranded APK still uses the original cloud/Firebase flow; the mesh is not active inside the game.

## 7. Known limitations and next steps

1. **Runtime on-device test not performed:** the only local AVD (`Pixel_10`, x86_64 API 36.1) cannot execute the arm64-v8a-only native libraries. Install `KurinijiWar-8.0.0.xapk` on an arm64 Android 14+ device and verify launcher label/icon, splash, and that online rooms still work with the original Firebase backend.
2. **In-game branding:** runtime menus/title still read "Light Wars AR". Rebranding them requires either the original Unity project or decryption/hooking of the IL2CPP metadata (not attempted; may also conflict with integrity protections/terms).
3. **In-game P2P:** requires Unity source/netcode replacement (or a full custom reimplementation) using the mesh design in `p2p-mesh\README.md`; production needs WebRTC/ICE for NAT traversal, binary MTU-safe framing, rate limiting, and AR world-origin alignment (QR/NFC/landmark).
4. **Firebase keys/config** were intentionally left untouched to preserve backend compatibility; replacing the backend is a separate decision.
5. **Short room codes** are weak secrets if used on untrusted networks; prefer 8+ character invite secrets/QR/NFC exchange in production.
