using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using KurinijiWar.Core;
using KurinijiWar.Gameplay;
using UnityEngine;

namespace KurinijiWar.Networking
{
    public class MeshPeerInfo
    {
        public string id;
        public string name;
        public string colorHex;
        public string weapon;
        public bool ready;
        public int team;
        public IPEndPoint endpoint;
        public float lastSeenTime;
        public TargetEntity avatar;
    }

    [Serializable]
    public class MeshEnvelope
    {
        public string t;        // hello | data | route | ack | state
        public string mid;      // dedupe id
        public string src;
        public string dst;
        public int ttl = 6;
        public int hops = 0;
        public string topic;
        public string payload;  // JSON string
    }

    [Serializable]
    public class HelloPayload
    {
        public string name;
        public string colorHex;
        public string weapon;
        public bool ready;
        public int team;
        public int port;
    }

    [Serializable]
    public class PosePayload
    {
        public float x, y, z, yaw;
    }

    [Serializable]
    public class HitPayload
    {
        public string weapon;
        public float dmg;
        public bool headshot;
        public string attackerName;
    }

    /// <summary>
    /// Hostless, serverless, encrypted UDP LAN P2P mesh transport for Kuriniji War.
    /// Joins multicast 239.255.77.88:42421 (same group/port as the workspace p2p-mesh prototype),
    /// isolates rooms via room-code PBKDF2-SHA256 derived keys + AES-256-CBC + HMAC-SHA256 ("KWP2"),
    /// and supports controlled flood dedupe, peer liveness, lobby sync, pose/hit/flashbang relays.
    /// </summary>
    public class P2PMeshTransport : MonoBehaviour
    {
        public static P2PMeshTransport Instance { get; private set; }

        public const string MulticastGroup = "239.255.77.88";
        public const int MulticastPort = 42421;
        private static readonly byte[] HeaderMagic = Encoding.ASCII.GetBytes("KWP2");

        public event Action OnPeersChanged;
        public event Action<GameMode> OnRemoteMatchStart;

        public bool IsConnected { get; private set; }
        public string RoomCode { get; private set; } = "";
        public int PeerCount => _peers.Count;
        public bool LocalReady { get; set; }
        public IReadOnlyDictionary<string, MeshPeerInfo> Peers => _peers;

        private UdpClient _udp;
        private IPEndPoint _multicastEp;
        private Thread _recvThread;
        private volatile bool _running;
        private int _localPort;
        private byte[] _encKey;
        private byte[] _macKey;

        private readonly Dictionary<string, MeshPeerInfo> _peers = new Dictionary<string, MeshPeerInfo>();
        private readonly Dictionary<string, float> _seenMids = new Dictionary<string, float>();
        private readonly ConcurrentQueue<MeshEnvelopeWithSender> _inbox = new ConcurrentQueue<MeshEnvelopeWithSender>();
        private float _nextHeartbeatTime;
        private float _nextPoseTime;
        private string _selfId = "";

        private struct MeshEnvelopeWithSender
        {
            public MeshEnvelope env;
            public IPEndPoint sender;
        }

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
        }

        public bool JoinRoom(string rawCode)
        {
            LeaveRoom();
            string code = GameConfig.SanitizeRoomCode(rawCode);
            if (code.Length != 4) return false;

            RoomCode = code;
            _selfId = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data.playerId : ("p" + Guid.NewGuid().ToString("N").Substring(0, 8));
            DeriveRoomKeys(code);

            try
            {
                _udp = new UdpClient();
                _udp.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
                _udp.Client.Bind(new IPEndPoint(IPAddress.Any, MulticastPort));
                _localPort = ((IPEndPoint)_udp.Client.LocalEndPoint).Port;
                _multicastEp = new IPEndPoint(IPAddress.Parse(MulticastGroup), MulticastPort);
                try { _udp.JoinMulticastGroup(IPAddress.Parse(MulticastGroup)); }
                catch (Exception e) { Debug.LogWarning("[KurinijiMesh] Multicast join warning: " + e.Message); }

                _running = true;
                IsConnected = true;
                _recvThread = new Thread(ReceiveLoop) { IsBackground = true };
                _recvThread.Start();
                SendHello();
                return true;
            }
            catch (Exception)
            {
                // Fallback to ephemeral port (when testing multiple instances on same PC)
                try
                {
                    _udp?.Close();
                    _udp = new UdpClient(0);
                    _localPort = ((IPEndPoint)_udp.Client.LocalEndPoint).Port;
                    _multicastEp = new IPEndPoint(IPAddress.Parse(MulticastGroup), MulticastPort);
                    try { _udp.JoinMulticastGroup(IPAddress.Parse(MulticastGroup)); } catch { }
                    _running = true;
                    IsConnected = true;
                    _recvThread = new Thread(ReceiveLoop) { IsBackground = true };
                    _recvThread.Start();
                    SendHello();
                    return true;
                }
                catch (Exception e2)
                {
                    Debug.LogWarning("[KurinijiMesh] Failed to start UDP mesh: " + e2.Message);
                    IsConnected = false;
                    return false;
                }
            }
        }

        public void LeaveRoom()
        {
            _running = false;
            IsConnected = false;
            RoomCode = "";
            LocalReady = false;
            try { _udp?.Close(); } catch { }
            _udp = null;
            foreach (var kv in _peers)
                if (kv.Value.avatar != null) Destroy(kv.Value.avatar.gameObject);
            _peers.Clear();
            _seenMids.Clear();
            OnPeersChanged?.Invoke();
        }

        public void BroadcastMatchStart(GameMode mode)
        {
            Broadcast("match/start", ((int)mode).ToString());
        }

        public void BroadcastFlashBang()
        {
            Broadcast("fx/flashbang", "1");
        }

        public void SendHit(string targetPeerId, string weaponCode, float dmg, bool headshot)
        {
            var p = new HitPayload
            {
                weapon = weaponCode,
                dmg = dmg,
                headshot = headshot,
                attackerName = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data.callsign : "OP"
            };
            SendEnvelope(new MeshEnvelope
            {
                t = "route",
                mid = MakeMid(),
                src = _selfId,
                dst = targetPeerId,
                topic = "laser/hit",
                payload = JsonUtility.ToJson(p)
            });
        }

        public void Broadcast(string topic, string payload)
        {
            if (!IsConnected) return;
            SendEnvelope(new MeshEnvelope
            {
                t = "data",
                mid = MakeMid(),
                src = _selfId,
                topic = topic,
                payload = payload
            });
        }

        private void SendHello()
        {
            if (!IsConnected || PlayerProfile.Instance == null) return;
            var d = PlayerProfile.Instance.Data;
            var hp = new HelloPayload
            {
                name = d.callsign,
                colorHex = "#" + ColorUtility.ToHtmlStringRGB(PlayerProfile.Instance.PlayerColor),
                weapon = d.equippedWeapon.ToString(),
                ready = LocalReady,
                team = 1,
                port = _localPort
            };
            SendEnvelope(new MeshEnvelope
            {
                t = "hello",
                mid = MakeMid(),
                src = _selfId,
                topic = "hello",
                payload = JsonUtility.ToJson(hp)
            });
        }

        private void SendEnvelope(MeshEnvelope env)
        {
            if (!IsConnected || _udp == null) return;
            try
            {
                byte[] pkt = Seal(JsonUtility.ToJson(env));
                _udp.Send(pkt, pkt.Length, _multicastEp);
                foreach (var kv in _peers)
                {
                    if (kv.Value.endpoint != null)
                        _udp.Send(pkt, pkt.Length, kv.Value.endpoint);
                }
            }
            catch { }
        }

        private void ReceiveLoop()
        {
            IPEndPoint remote = new IPEndPoint(IPAddress.Any, 0);
            while (_running && _udp != null)
            {
                try
                {
                    byte[] data = _udp.Receive(ref remote);
                    string json = Open(data);
                    if (string.IsNullOrEmpty(json)) continue;
                    MeshEnvelope env = JsonUtility.FromJson<MeshEnvelope>(json);
                    if (env == null || string.IsNullOrEmpty(env.src) || env.src == _selfId) continue;
                    _inbox.Enqueue(new MeshEnvelopeWithSender { env = env, sender = remote });
                }
                catch (SocketException)
                {
                    if (!_running) break;
                }
                catch { }
            }
        }

        private void Update()
        {
            if (!IsConnected) return;

            while (_inbox.TryDequeue(out MeshEnvelopeWithSender item))
                HandleEnvelope(item.env, item.sender);

            if (Time.time >= _nextHeartbeatTime)
            {
                _nextHeartbeatTime = Time.time + 1.5f;
                SendHello();
            }

            if (MatchManager.Instance != null && MatchManager.Instance.IsMatchActive && Camera.main != null && Time.time >= _nextPoseTime)
            {
                _nextPoseTime = Time.time + 0.08f;
                Transform t = Camera.main.transform;
                var pp = new PosePayload { x = t.position.x, y = 0f, z = t.position.z, yaw = t.eulerAngles.y };
                Broadcast("pose", JsonUtility.ToJson(pp));
            }

            // Expire dead peers & old dedupe IDs
            List<string> stale = null;
            foreach (var kv in _peers)
            {
                if (Time.time - kv.Value.lastSeenTime > 7.5f)
                {
                    if (stale == null) stale = new List<string>();
                    stale.Add(kv.Key);
                }
            }
            if (stale != null)
            {
                foreach (var id in stale)
                {
                    if (_peers[id].avatar != null) Destroy(_peers[id].avatar.gameObject);
                    _peers.Remove(id);
                }
                OnPeersChanged?.Invoke();
            }
        }

        private void HandleEnvelope(MeshEnvelope env, IPEndPoint sender)
        {
            if (!string.IsNullOrEmpty(env.mid))
            {
                if (_seenMids.ContainsKey(env.mid)) return;
                _seenMids[env.mid] = Time.time;
                if (_seenMids.Count > 512) _seenMids.Clear();
            }

            if (env.t == "hello")
            {
                HelloPayload hp = JsonUtility.FromJson<HelloPayload>(env.payload);
                if (hp == null) return;
                bool isNew = !_peers.TryGetValue(env.src, out MeshPeerInfo peer);
                if (isNew)
                {
                    peer = new MeshPeerInfo { id = env.src };
                    _peers[env.src] = peer;
                }
                peer.name = hp.name;
                peer.colorHex = hp.colorHex;
                peer.weapon = hp.weapon;
                peer.ready = hp.ready;
                peer.team = hp.team;
                peer.endpoint = new IPEndPoint(sender.Address, hp.port > 0 ? hp.port : sender.Port);
                peer.lastSeenTime = Time.time;
                if (isNew) OnPeersChanged?.Invoke();
            }
            else if (env.t == "data")
            {
                if (env.topic == "pose" && _peers.TryGetValue(env.src, out MeshPeerInfo p))
                {
                    PosePayload pp = JsonUtility.FromJson<PosePayload>(env.payload);
                    if (pp != null) UpdatePeerAvatar(p, pp);
                }
                else if (env.topic == "match/start")
                {
                    if (int.TryParse(env.payload, out int m))
                        OnRemoteMatchStart?.Invoke((GameMode)m);
                }
                else if (env.topic == "fx/flashbang")
                {
                    CombatController.Instance?.ReceiveEnemyDamage(4f, "FLASH BANG");
                    MatchManager.Instance?.PushFeed("ENEMY FLASH BANG!", GameConfig.Gold);
                }
            }
            else if (env.t == "route" && env.dst == _selfId && env.topic == "laser/hit")
            {
                HitPayload hp = JsonUtility.FromJson<HitPayload>(env.payload);
                if (hp != null) CombatController.Instance?.ReceiveEnemyDamage(hp.dmg, hp.attackerName);
            }
        }

        private void UpdatePeerAvatar(MeshPeerInfo p, PosePayload pp)
        {
            if (MatchManager.Instance == null || !MatchManager.Instance.IsMatchActive) return;
            if (p.avatar == null)
            {
                Color c = GameConfig.Hex(string.IsNullOrEmpty(p.colorHex) ? "#FF6A3D" : p.colorHex);
                GameObject go = ProceduralModels.BuildOperator(p.name, c, TeamId.BravoOrange, out TargetEntity entity);
                entity.entityId = p.id;
                entity.isRemotePlayer = true;
                p.avatar = entity;
            }
            p.avatar.transform.position = new Vector3(pp.x, pp.y, pp.z);
            p.avatar.transform.rotation = Quaternion.Euler(0f, pp.yaw, 0f);
        }

        private void DeriveRoomKeys(string roomCode)
        {
            byte[] salt = Encoding.UTF8.GetBytes("KurinijiWarMeshSalt:" + roomCode);
            using (var kdf = new Rfc2898DeriveBytes(roomCode, salt, 10000, HashAlgorithmName.SHA256))
            {
                _encKey = kdf.GetBytes(32);
                _macKey = kdf.GetBytes(32);
            }
        }

        private byte[] Seal(string json)
        {
            byte[] plain = Encoding.UTF8.GetBytes(json);
            byte[] iv = new byte[16];
            byte[] cipher;
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(iv);
            using (var aes = Aes.Create())
            {
                aes.Key = _encKey;
                aes.IV = iv;
                aes.Mode = CipherMode.CBC;
                aes.Padding = PaddingMode.PKCS7;
                using (var enc = aes.CreateEncryptor())
                    cipher = enc.TransformFinalBlock(plain, 0, plain.Length);
            }

            byte[] frame = new byte[HeaderMagic.Length + iv.Length + cipher.Length + 32];
            Buffer.BlockCopy(HeaderMagic, 0, frame, 0, 4);
            Buffer.BlockCopy(iv, 0, frame, 4, 16);
            Buffer.BlockCopy(cipher, 0, frame, 20, cipher.Length);
            using (var hmac = new HMACSHA256(_macKey))
            {
                byte[] tag = hmac.ComputeHash(frame, 0, 20 + cipher.Length);
                Buffer.BlockCopy(tag, 0, frame, 20 + cipher.Length, 32);
            }
            return frame;
        }

        private string Open(byte[] frame)
        {
            if (frame == null || frame.Length < 4 + 16 + 16 + 32) return null;
            for (int i = 0; i < 4; i++) if (frame[i] != HeaderMagic[i]) return null;

            int macOffset = frame.Length - 32;
            using (var hmac = new HMACSHA256(_macKey))
            {
                byte[] expected = hmac.ComputeHash(frame, 0, macOffset);
                int diff = 0;
                for (int i = 0; i < 32; i++) diff |= expected[i] ^ frame[macOffset + i];
                if (diff != 0) return null;
            }

            byte[] iv = new byte[16];
            Buffer.BlockCopy(frame, 4, iv, 0, 16);
            int cipherLen = macOffset - 20;
            byte[] cipher = new byte[cipherLen];
            Buffer.BlockCopy(frame, 20, cipher, 0, cipherLen);

            using (var aes = Aes.Create())
            {
                aes.Key = _encKey;
                aes.IV = iv;
                aes.Mode = CipherMode.CBC;
                aes.Padding = PaddingMode.PKCS7;
                using (var dec = aes.CreateDecryptor())
                {
                    byte[] plain = dec.TransformFinalBlock(cipher, 0, cipher.Length);
                    return Encoding.UTF8.GetString(plain);
                }
            }
        }

        private static string MakeMid() => Guid.NewGuid().ToString("N").Substring(0, 12);

        private void OnDestroy()
        {
            LeaveRoom();
        }
    }
}
