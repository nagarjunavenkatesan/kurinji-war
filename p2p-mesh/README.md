# Kuriniji War — Decentralized P2P Mesh Multiplayer Prototype

A hostless, serverless, encrypted peer-to-peer mesh transport written in plain Node.js (zero npm dependencies, built-ins only). It is the concrete networking prototype for the requested **decentralized P2P mesh architecture** for *Kuriniji War* (rebranded *Light Wars AR*).

> **Status and honest scope**
>
> - This mesh transport is **implemented and tested** (`node test.js` → 5/5 passing; live UDP multicast discovery verified between two processes on this machine).
> - It is **not yet integrated inside the game APK**. The shipped *Light Wars AR* 8.0.0 is a compiled Unity 6000.6.11f1 IL2CPP app whose `global-metadata.dat` is encrypted and whose multiplayer is built on Firebase cloud rooms (`LightWars.AR.RoomEngine`, `RoomMemory`, `LobbyRoster`, `MatchModels`, Firestore/Auth/Functions). There is no P2P transport library in the app to swap a setting for, so wiring this mesh into the actual gameplay requires original Unity source/netcode or a replacement match layer plus a native/WebRTC transport bridge. See [Integration path](#integration-path-for-kuriniji-war-unity) below.

---

## Quick start

```powershell
cd "C:\Users\HP\Music\kuriniji war\p2p-mesh"

# Run the automated test suite (5 tests: crypto, 5-node line mesh, redundant triangle,
# partition/LWW convergence, wrong-room isolation)
node test.js

# Self-contained 4-node demo: line topology A — B — C — D, hostless membership,
# encrypted relayed messages, acknowledged routing, LWW state sync, node failure
node demo.js
```

### Try real LAN discovery (2–6 devices/processes on the same network)

```powershell
node demo.js --lan K7Q2 --id alpha
node demo.js --lan K7Q2 --id bravo
```

Each process binds UDP on all interfaces, joins multicast group `239.255.77.88:42421`, and discovers peers that use the same room code. Peers can also be bootstrapped manually with `node.addSeed({ host, port })` when multicast is unavailable (some Wi-Fi networks block multicast; use a mobile hotspot or VPN/LAN with broadcast enabled).

---

## Architecture

```
      partial physical mesh (LAN / UDP)          logical mesh (every peer reachable)

        A ───────── B ───────── C ───────── D
        │  direct link   direct link   direct link
        └──────── flooded broadcast / routed unicast over relays ────────┘
```

- **No central server, no dedicated host.** Every node is equal. Any node can leave and the remaining peers keep communicating along any still-connected path (controlled flooding with TTL and duplicate suppression).
- **Room-code private mesh.** The room code (e.g. the game's 4-letter room code) is stretched with `scrypt` (N=16384, r=8, p=1) into a 256-bit key. Every datagram is sealed with **AES-256-GCM** and carries a truncated room hash and protocol version. Devices with a different room code cannot decrypt, join, or inject traffic.
- **Discovery and bootstrap.**
  - LAN: UDP multicast `HELLO` announcements on `239.255.77.88:42421` (room-encrypted), answered with unicast `HELLO_ACK`.
  - Manual seeds: `addSeed({ host, port })` for networks without multicast.
- **Membership gossip with split horizon.** Neighbours advertise their direct links and learned peers. Routes are stored per `(peer, via)` and a neighbour is never told a route back that it was the one to advertise; direct links expire after `peerTimeoutMs`, indirect members after `memberTimeoutMs`. This prevents stale membership from circulating in a loop after a peer disconnects (found and fixed during testing).
- **Flooded events (unreliable broadcast).** `broadcast(topic, payload)` floods to all neighbours except the sender, decrementing TTL (default 8) and incrementing a hop count. An 8-byte message id plus a 60 s seen-cache guarantees exactly-once delivery per node, including in redundant/cyclic topologies.
- **Routed messages with acknowledgements.** `sendTo(peerId, topic, payload, { timeoutMs })` sends a `route` packet. The destination emits `message` and returns an `ack`; the origin's promise resolves `true` on ack or `false` on timeout. Works across multiple relays when the destination is not a direct neighbour.
- **Replicated state without a server (CRDT).** Last-writer-wins registers keyed by `(Lamport clock, peerId)`: equal clocks are broken deterministically by the lexicographically greater owner id, so partitions merge to the same state everywhere. Anti-entropy `sync_req(digest)` / `sync_resp(entries)` runs when a link appears and every `syncIntervalMs`, repairing missed updates.
- **Liveness.** Heartbeats refresh direct links; dead neighbours are detected after `peerTimeoutMs` (`peer:leave` event) and their routes are dropped.

### Wire format

```
UDP datagram = "KWP1" (4B) | nonce (12B) | GCM tag (16B) | AES-256-GCM(JSON envelope)
```

| Envelope `t` | Purpose | Key fields | Forwarding |
|---|---|---|---|
| `hello` | Heartbeat / LAN announce | `id, port, known[]` | Not flooded (direct / multicast only) |
| `hello_ack` | Handshake reply + gossip | `id, port, known[]` | Unicast reply |
| `data` | Broadcast event | `mid, src, topic, payload, ttl, hops` | Flood with split horizon + dedupe |
| `route` | Addressed message | `mid, src, dst, topic, payload, ttl, hops` | Flood until `dst`, then ack |
| `ack` | Delivery confirmation | `mid, src, dst, ref, ttl, hops` | Flood/unicast back to origin |
| `sync_req` | Anti-entropy digest request | `mid, src, digest{key: "clock:owner"}` | Flooded, limited fan-out |
| `sync_resp` | Missing/newer state entries | `mid, src, dst, entries[]` | Routed back to requester |

Reserved topics/keys starting with `__` (`__state`) are internal. All other topics are app-defined (`laser/hit`, `pose`, `match/event`, ...).

### Security properties and limits

- Confidentiality/integrity per room: AES-256-GCM with room-derived key; tampered, replayed-shaped, or foreign-room packets are dropped (covered by tests).
- Duplicate/loop suppression via random 8-byte message ids.
- The room code is the only shared secret. A 4-letter code is convenient like the shipped game, but for hostile networks prefer an 8+ character invite code or NFC/QR-exchanged secret; the scrypt derivation slows brute force but does not make short codes strong.
- Current prototype has no forward secrecy, no per-device identity signatures, and no NAT traversal. It is designed for same-LAN/hotspot/VPN play, which suits AR laser-tag sessions (all players physically in the same arena).

### API sketch

```js
const { MeshNode } = require('./mesh');

const node = new MeshNode({ room: 'K7Q2', id: 'alpha', discovery: true });
node.on('peer:join', (p) => console.log('joined', p.id));
node.on('data', (e) => console.log('broadcast', e.topic, e.payload, 'hops', e.hops));
node.on('message', (m) => console.log('to me', m.from, m.topic, m.payload));
node.on('state', (s) => console.log('state', s.key, s.value, s.local ? 'local' : 'remote'));

await node.start();
node.setState('match/mode', 'TEAMS');                 // replicated LWW register
node.broadcast('match/event', { type: 'round-start' }); // flooded event
const delivered = await node.sendTo('bravo', 'laser/hit', { damage: 25 }); // routed + ack
```

Options: `room`, `id`, `host`, `port`, `seeds`, `allowedIds`, `discovery`, `ttl`, `heartbeatMs`, `peerTimeoutMs`, `memberTimeoutMs`, `syncIntervalMs`.
Events: `listening`, `discovery:ready`, `peer:join`, `peer:leave`, `data`, `message`, `delivered`, `state`, `warning`.

### Test coverage (`node test.js`)

1. AES-256-GCM round-trip, wrong-room rejection, tamper rejection.
2. 5-node line mesh `A—B—C—D—E`: transitive membership gossip, flooded broadcast exactly-once with hop counts, routed+acknowledged `A→E` and `E→A` across 3 relays, unknown-destination timeout, multi-node LWW state convergence, peer-leave detection.
3. Redundant triangle topology: no duplicate deliveries, no routing loops, origin suppresses its own returning broadcast.
4. Partitioned peers writing the same key concurrently, then merging: deterministic tie-break convergence and later-write-wins.
5. Different room codes pointing at each other never join or exchange data.

---

## Integration path for Kuriniji War (Unity)

The APK cannot be given working in-game netcode by resource edits alone:

- Unity `6000.6.11f1`, IL2CPP, ARM64; `assets/bin/Data/Managed/Metadata/global-metadata.dat` (15.4 MB) is fully encrypted/high-entropy, so managed classes/strings cannot be patched statically.
- `ScriptingAssemblies.json` lists no P2P library (no Photon, Mirror, Netcode for GameObjects, Unity Transport, WebRTC, LiteNetLib, Colyseus, SignalR, or managed Coherence assembly; the stray `libunitycoherencenative.so` is not used by a listed managed Coherence assembly).
- Shipped online play is cloud/Firebase room based with "private server rooms" per match. Offline/AR local play and the Firebase room flow live in `LightWars.Runtime` classes such as `LightWars.AR.RoomEngine`, `RoomMemory`, `RoomOpenAir`, `LightWars.Data.LobbyRoster`, `CallablePolicy`, `MatchModels`, and `BattlefieldMatch`.

To put this mesh into the actual game, one of these paths is needed:

1. **Preferred — original Unity source or collaboration with the rights holder.** Add a custom transport implementing the same room/lobby/match interfaces (`RoomEngine` etc.) backed by this mesh:
   - **Transport in Unity:** WebRTC DataChannels (e.g. a maintained WebRTC plugin or a custom Android native library), or Unity Transport (UDP) + the gossip/CRDT logic ported from `mesh.js` to C#.
   - **Discovery/rendezvous:** Android NSD/mDNS or UDP multicast for LAN; 4-letter room code maps to a room key. Optional external rendezvous (DHT/WebTorrent-style tracker) only for finding peers, never authoritative for game state.
   - **Gameplay mapping:**
     - `pose/*`, `shot/*`, `laser/hit`: unreliable routed/broadcast topics, 15–30 Hz, with interpolation and local prediction.
     - Match phase, scores, teams: LWW registers or rule-based merge; use the deterministic lowest-peer-id as tie-breaker only, not as a privileged host.
     - AR world alignment: shared origin via QR/NFC/landmark; ARCore pose frames are local per device, so a common anchor/origin calibration must be exchanged over the mesh.
   - **Android packaging:** native `.so` (C/C++) or Kotlin foreground service exposing UDP/multicast and WebRTC to Unity via P/Invoke; declare `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE` as needed. (The current manifest already has `INTERNET` and `ACCESS_NETWORK_STATE`, but not the Wi-Fi multicast permission.)
2. **Reimplementation route.** Rebuild the match/lobby layer as a new Unity project using the existing public/Uptodown assets only if legally permitted, then use this mesh transport directly. This is a netcode rewrite, not an APK mod.

### Prototype limits before production

- UDP over LAN only; no ICE/STUN/TURN traversal across NATs or the public internet. A real cross-internet "join a friend anywhere" mode needs WebRTC ICE with a signaling channel (QR/NFC/manual exchange or lightweight rendezvous) and/or TURN relays; mesh relays among peers can then reduce server reliance.
- JSON over UDP is fine for 2–6 peers on a LAN; production should use binary messages, cap payloads near the path MTU (~1.1 KB) and add fragmentation/reassembly for larger payloads.
- `broadcast` is intentionally unreliable (state anti-entropy repairs missed events); gameplay-critical events should use `sendTo` with retry or be represented as replicated state.
- No congestion control or rate limiting yet; enforce per-topic rate caps when porting to Unity.
