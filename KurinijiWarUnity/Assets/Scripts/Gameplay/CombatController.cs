using System;
using System.Collections.Generic;
using KurinijiWar.AR;
using KurinijiWar.Core;
using UnityEngine;

namespace KurinijiWar.Gameplay
{
    public struct HitFeedbackEvent
    {
        public bool isHeadshot;
        public bool isKill;
        public float damage;
        public Vector3 worldPoint;
    }

    public class LaserTracer
    {
        public LineRenderer line;
        public float expireAt;
    }

    public class SparkBurst
    {
        public GameObject go;
        public Vector3 vel;
        public float expireAt;
    }

    /// <summary>
    /// Handles first-person blaster viewmodel, shooting, barrel heat/overheat,
    /// reload, ADS zoom, laser beams, power-ups (Cooldown Device, Flash Bang, Holo Shield),
    /// and player health/shield/damage feedback.
    /// </summary>
    public class CombatController : MonoBehaviour
    {
        public static CombatController Instance { get; private set; }

        public event Action<HitFeedbackEvent> OnHitFeedback;
        public event Action<float> OnPlayerDamaged;
        public event Action OnPlayerEliminated;
        public event Action<float> OnFlashBlindTriggered;

        public WeaponId ActiveWeapon { get; private set; } = WeaponId.VectorRifle;
        public int CurrentAmmo { get; private set; } = 30;
        public float HeatPercent { get; private set; } = 0f; // 0..100
        public bool IsOverheated { get; private set; }
        public bool IsReloading { get; private set; }
        public bool IsAds { get; private set; }
        public bool IsFiringHeld { get; set; }
        public bool TargetLocked { get; private set; }

        public float PlayerHp { get; private set; } = 100f;
        public float PlayerMaxHp { get; private set; } = 100f;
        public float PlayerShield { get; private set; } = 25f;
        public float PlayerMaxShield { get; private set; } = 85f;
        public bool IsPlayerDead { get; private set; }
        public float RespawnTimer { get; private set; }

        public float Slot1CooldownRatio { get; private set; }
        public float Slot2CooldownRatio { get; private set; }

        private float _nextFireTime;
        private float _reloadDoneTime;
        private float _slot1ReadyTime;
        private float _slot2ReadyTime;
        private float _recoilOffsetZ;
        private float _recoilRotX;
        private float _weaponBobT;
        private float _shieldRegenDelay;

        private Transform _fpMount;
        private BlasterRig _fpRig;
        private readonly List<LaserTracer> _tracers = new List<LaserTracer>();
        private readonly List<SparkBurst> _sparks = new List<SparkBurst>();
        private readonly List<TargetEntity> _enemyProjectiles = new List<TargetEntity>();

        private static readonly Vector3 HipPos = new Vector3(0.24f, -0.22f, 0.42f);
        private static readonly Vector3 AdsPos = new Vector3(0.0f, -0.15f, 0.36f);

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
        }

        public void AttachToCamera()
        {
            Camera cam = Camera.main;
            if (cam == null) return;
            if (_fpMount == null)
            {
                _fpMount = new GameObject("FirstPersonBlasterMount").transform;
            }
            _fpMount.SetParent(cam.transform, false);
            _fpMount.localPosition = HipPos;
            _fpMount.localRotation = Quaternion.identity;
            _fpMount.gameObject.SetActive(true);

            EquipWeapon(PlayerProfile.Instance != null ? PlayerProfile.Instance.Data.equippedWeapon : WeaponId.VectorRifle);
        }

        public void DetachAndHide()
        {
            IsFiringHeld = false;
            IsAds = false;
            if (_fpMount != null) _fpMount.gameObject.SetActive(false);
        }

        public void ResetPlayerVitals()
        {
            PlayerHp = PlayerMaxHp;
            PlayerShield = 25f;
            HeatPercent = 0f;
            IsOverheated = false;
            IsReloading = false;
            IsPlayerDead = false;
            RespawnTimer = 0f;
            _slot1ReadyTime = 0f;
            _slot2ReadyTime = 0f;
            Slot1CooldownRatio = 0f;
            Slot2CooldownRatio = 0f;
            var w = GameConfig.GetWeapon(ActiveWeapon);
            CurrentAmmo = w.magSize;
        }

        public void EquipWeapon(WeaponId id)
        {
            ActiveWeapon = id;
            var w = GameConfig.GetWeapon(id);
            CurrentAmmo = w.magSize;
            IsReloading = false;
            HeatPercent = Mathf.Min(HeatPercent, 40f);
            IsOverheated = false;

            if (_fpMount == null) return;
            if (_fpRig != null && _fpRig.root != null) Destroy(_fpRig.root);

            var d = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data : new PlayerProfileData();
            _fpRig = ProceduralModels.BuildBlaster(id, d.equippedSkinId, d.equippedSightId, d.equippedLaserId, d.equippedLightId, _fpMount);
            _fpRig.root.transform.localPosition = Vector3.zero;
            _fpRig.root.transform.localRotation = Quaternion.identity;
        }

        public void ToggleAds() => IsAds = !IsAds;
        public void SetAds(bool ads) => IsAds = ads;

        public void TriggerReload()
        {
            var w = GameConfig.GetWeapon(ActiveWeapon);
            if (IsReloading || (CurrentAmmo == w.magSize && HeatPercent <= 2f)) return;
            IsReloading = true;
            _reloadDoneTime = Time.time + w.reloadSeconds;
            ProceduralAudio.Instance?.Play("cooldown", 0.55f);
        }

        public void TriggerSingleShot()
        {
            TryFire();
        }

        public bool ActivatePowerUpSlot(int slot)
        {
            if (PlayerProfile.Instance == null || IsPlayerDead) return false;
            var d = PlayerProfile.Instance.Data;
            PowerUpId pid = slot == 1 ? d.slot1PowerUp : d.slot2PowerUp;
            float ready = slot == 1 ? _slot1ReadyTime : _slot2ReadyTime;
            if (Time.time < ready) return false;
            if (!PlayerProfile.Instance.ConsumePowerUpCharge(pid)) return false;

            PowerUpSpec spec = GameConfig.GetPowerUp(pid);
            if (slot == 1) _slot1ReadyTime = Time.time + spec.cooldownSeconds;
            else _slot2ReadyTime = Time.time + spec.cooldownSeconds;

            switch (pid)
            {
                case PowerUpId.CooldownDevice:
                    HeatPercent = 0f;
                    IsOverheated = false;
                    IsReloading = false;
                    CurrentAmmo = GameConfig.GetWeapon(ActiveWeapon).magSize;
                    ProceduralAudio.Instance?.Play("cooldown", 1f);
                    MatchManager.Instance?.PushFeed("COOLDOWN DEVICE ACTIVATED", GameConfig.Cyan);
                    break;

                case PowerUpId.FlashBang:
                    ProceduralAudio.Instance?.Play("flashbang", 1f);
                    OnFlashBlindTriggered?.Invoke(0.45f);
                    ARCameraController.Instance?.AddShake(0.18f);
                    ApplyFlashBangInRadius(22f, 4.5f);
                    MatchManager.Instance?.PushFeed("FLASH BANG DEPLOYED!", GameConfig.Gold);
                    Networking.P2PMeshTransport.Instance?.BroadcastFlashBang();
                    break;

                case PowerUpId.HoloShield:
                    PlayerShield = Mathf.Min(PlayerMaxShield, PlayerShield + 60f);
                    ProceduralAudio.Instance?.Play("shield", 1f);
                    MatchManager.Instance?.PushFeed("HOLO SHIELD +60", GameConfig.Emerald);
                    break;
            }
            return true;
        }

        private void ApplyFlashBangInRadius(float radius, float duration)
        {
            Vector3 origin = Camera.main != null ? Camera.main.transform.position : Vector3.zero;
            TargetEntity[] all = FindObjectsByType<TargetEntity>(FindObjectsSortMode.None);
            foreach (var t in all)
            {
                if (t == null || t.isDead) continue;
                if (t.team != TeamId.None && MatchManager.Instance != null && MatchManager.Instance.ActiveMode == GameMode.TeamBattle && t.team == TeamId.AlphaCyan)
                    continue;
                if (Vector3.Distance(origin, t.transform.position) <= radius)
                {
                    t.Blind(duration);
                    SpawnSparks(t.transform.position + Vector3.up, GameConfig.Gold, 8);
                }
            }
        }

        public void ReceiveEnemyDamage(float dmg, string attackerName)
        {
            if (IsPlayerDead || MatchManager.Instance == null || !MatchManager.Instance.IsMatchActive) return;
            _shieldRegenDelay = Time.time + 3.2f;
            float rem = dmg;
            if (PlayerShield > 0f)
            {
                float ab = Mathf.Min(PlayerShield, rem);
                PlayerShield -= ab;
                rem -= ab;
            }
            PlayerHp = Mathf.Max(0f, PlayerHp - rem);
            OnPlayerDamaged?.Invoke(dmg);
            ProceduralAudio.Instance?.Play("damage", 0.8f);
            ARCameraController.Instance?.AddShake(0.11f);

            if (PlayerHp <= 0f)
            {
                IsPlayerDead = true;
                RespawnTimer = GameConfig.RespawnSeconds;
                OnPlayerEliminated?.Invoke();
                MatchManager.Instance?.OnLocalPlayerDied(attackerName);
            }
        }

        private void Update()
        {
            UpdateVFX();

            if (MatchManager.Instance == null || !MatchManager.Instance.IsMatchActive) return;

            var d = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data : null;
            if (d != null)
            {
                float cd1 = GameConfig.GetPowerUp(d.slot1PowerUp).cooldownSeconds;
                float cd2 = GameConfig.GetPowerUp(d.slot2PowerUp).cooldownSeconds;
                Slot1CooldownRatio = Mathf.Clamp01((_slot1ReadyTime - Time.time) / cd1);
                Slot2CooldownRatio = Mathf.Clamp01((_slot2ReadyTime - Time.time) / cd2);
            }

            if (IsPlayerDead)
            {
                RespawnTimer -= Time.deltaTime;
                if (RespawnTimer <= 0f)
                {
                    IsPlayerDead = false;
                    PlayerHp = PlayerMaxHp;
                    PlayerShield = 25f;
                    HeatPercent = 0f;
                    IsOverheated = false;
                    ARCameraController.Instance?.ResetPlayerPose(new Vector3(UnityEngine.Random.Range(-10f, 10f), 0f, -18f), 0f);
                }
                return;
            }

            WeaponSpec w = GameConfig.GetWeapon(ActiveWeapon);

            // Cooling mechanic (Light Wars AR signature!)
            float coolRate = IsOverheated ? w.coolPerSecond * 1.15f : w.coolPerSecond;
            HeatPercent = Mathf.Max(0f, HeatPercent - coolRate * Time.deltaTime);
            if (IsOverheated && HeatPercent <= 18f)
                IsOverheated = false;

            // Slow shield recharge when out of combat
            if (Time.time > _shieldRegenDelay && PlayerShield < 25f)
                PlayerShield = Mathf.Min(25f, PlayerShield + 8f * Time.deltaTime);

            // Reload completion
            if (IsReloading && Time.time >= _reloadDoneTime)
            {
                IsReloading = false;
                CurrentAmmo = w.magSize;
                HeatPercent = Mathf.Min(HeatPercent, 15f);
            }

            // Desktop keyboard shortcuts
#if UNITY_EDITOR || UNITY_STANDALONE
            if (Input.GetKeyDown(KeyCode.R)) TriggerReload();
            if (Input.GetKeyDown(KeyCode.Q)) ActivatePowerUpSlot(1);
            if (Input.GetKeyDown(KeyCode.E)) ActivatePowerUpSlot(2);
            if (Input.GetKey(KeyCode.Space)) TryFire();
#endif

            if (IsFiringHeld) TryFire();

            // Target lock-on check for reticle glow
            UpdateLockOnAndLaser();

            // Animate first-person blaster viewmodel
            if (_fpMount != null)
            {
                _weaponBobT += Time.deltaTime * (ARCameraController.Instance != null && ARCameraController.Instance.VirtualMoveInput.sqrMagnitude > 0.1f ? 10f : 2.2f);
                Vector3 targetPos = IsAds ? AdsPos : HipPos;
                targetPos.y += Mathf.Sin(_weaponBobT) * (IsAds ? 0.002f : 0.006f);
                targetPos.z -= _recoilOffsetZ;
                _fpMount.localPosition = Vector3.Lerp(_fpMount.localPosition, targetPos, Time.deltaTime * 14f);
                _fpMount.localRotation = Quaternion.Lerp(_fpMount.localRotation, Quaternion.Euler(_recoilRotX, 0f, 0f), Time.deltaTime * 14f);
                _recoilOffsetZ = Mathf.Lerp(_recoilOffsetZ, 0f, Time.deltaTime * 16f);
                _recoilRotX = Mathf.Lerp(_recoilRotX, 0f, Time.deltaTime * 16f);

                if (Camera.main != null)
                {
                    float targetFov = IsAds ? w.zoomFov : 65f;
                    Camera.main.fieldOfView = Mathf.Lerp(Camera.main.fieldOfView, targetFov, Time.deltaTime * 12f);
                }
            }
        }

        private void UpdateLockOnAndLaser()
        {
            TargetLocked = false;
            Camera cam = Camera.main;
            if (cam == null) return;
            Ray r = new Ray(cam.transform.position, cam.transform.forward);
            if (Physics.Raycast(r, out RaycastHit hit, 120f))
            {
                var hb = hit.collider.GetComponent<HitboxMarker>();
                if (hb != null && hb.entity != null && !hb.entity.isDead)
                {
                    bool friendly = MatchManager.Instance.ActiveMode == GameMode.TeamBattle && hb.entity.team == TeamId.AlphaCyan;
                    if (!friendly) TargetLocked = true;
                }
                if (_fpRig != null && _fpRig.laserBeam != null)
                {
                    _fpRig.laserBeam.SetPosition(0, _fpRig.muzzle.position);
                    _fpRig.laserBeam.SetPosition(1, hit.point);
                }
            }
            else if (_fpRig != null && _fpRig.laserBeam != null)
            {
                _fpRig.laserBeam.SetPosition(0, _fpRig.muzzle.position);
                _fpRig.laserBeam.SetPosition(1, cam.transform.position + cam.transform.forward * 65f);
            }
        }

        private void TryFire()
        {
            if (IsPlayerDead || IsOverheated || IsReloading || Time.time < _nextFireTime) return;
            Camera cam = Camera.main;
            if (cam == null) return;

            WeaponSpec w = GameConfig.GetWeapon(ActiveWeapon);
            if (CurrentAmmo <= 0)
            {
                TriggerReload();
                return;
            }

            _nextFireTime = Time.time + (60f / w.rpm);
            CurrentAmmo--;
            HeatPercent = Mathf.Min(100f, HeatPercent + w.heatPerShot);
            if (HeatPercent >= 100f)
            {
                IsOverheated = true;
                ProceduralAudio.Instance?.Play("overheat", 0.9f);
                MatchManager.Instance?.PushFeed("BLASTER OVERHEATED! USE COOLDOWN", GameConfig.Danger);
            }

            if (PlayerProfile.Instance != null) PlayerProfile.Instance.Data.shotsFired++;

            ProceduralAudio.Instance?.PlayWeapon(ActiveWeapon);
            _recoilOffsetZ = Mathf.Min(0.11f, w.recoilKick * 1.4f);
            _recoilRotX = -w.recoilKick * 110f;
            ARCameraController.Instance?.AddRecoilKick(w.recoilKick * 24f, UnityEngine.Random.Range(-0.22f, 0.22f));
            ARCameraController.Instance?.AddShake(w.recoilKick * 0.65f);

            var d = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data : new PlayerProfileData();
            float attMult = GameConfig.GetAttachment(d.equippedSightId).spreadMult * GameConfig.GetAttachment(d.equippedLaserId).spreadMult;
            float spread = w.spreadDeg * attMult * (IsAds ? w.adsSpreadScale : 1f);
            Color beamColor = GameConfig.GetSkin(d.equippedSkinId).id == "standard" ? w.accent : GameConfig.GetSkin(d.equippedSkinId).glow;
            Vector3 muzzlePos = _fpRig != null && _fpRig.muzzle != null ? _fpRig.muzzle.position : cam.transform.position + cam.transform.forward * 0.5f;

            for (int p = 0; p < w.pellets; p++)
            {
                Vector3 dir = ApplySpread(cam.transform.forward, spread);
                Vector3 endPoint = cam.transform.position + dir * w.range;
                if (Physics.Raycast(cam.transform.position, dir, out RaycastHit hit, w.range))
                {
                    endPoint = hit.point;
                    var hb = hit.collider.GetComponent<HitboxMarker>();
                    if (hb != null && hb.entity != null && !hb.entity.isDead)
                    {
                        bool friendly = MatchManager.Instance.ActiveMode == GameMode.TeamBattle && hb.entity.team == TeamId.AlphaCyan;
                        if (!friendly)
                        {
                            float dmg = w.damage * (hb.isHeadshot ? w.headMultiplier : 1f);
                            bool wasAlive = !hb.entity.isDead;
                            hb.entity.ApplyDamage(dmg, "local", hb.isHeadshot);
                            bool killed = wasAlive && hb.entity.isDead;
                            if (PlayerProfile.Instance != null) PlayerProfile.Instance.Data.shotsHit++;

                            ProceduralAudio.Instance?.Play(hb.isHeadshot ? "headshot" : "hit", 0.9f);
                            OnHitFeedback?.Invoke(new HitFeedbackEvent
                            {
                                isHeadshot = hb.isHeadshot,
                                isKill = killed,
                                damage = dmg,
                                worldPoint = hit.point
                            });

                            if (hb.entity.isRemotePlayer)
                            {
                                Networking.P2PMeshTransport.Instance?.SendHit(hb.entity.entityId, ActiveWeapon.ToString(), dmg, hb.isHeadshot);
                            }
                        }
                    }

                    if (w.splashRadius > 0f)
                        ApplySplash(hit.point, w.splashRadius, w.splashDamage, beamColor);
                    else
                        SpawnSparks(hit.point, beamColor, 5);
                }

                SpawnTracer(muzzlePos, endPoint, beamColor, w.id == WeaponId.LongshotSniper ? 0.055f : 0.025f, 0.085f);
            }

            if (CurrentAmmo <= 0) TriggerReload();
        }

        private void ApplySplash(Vector3 center, float radius, float dmg, Color color)
        {
            ProceduralAudio.Instance?.Play("explosion", 0.85f);
            SpawnSparks(center, color, 18);
            TargetEntity[] all = FindObjectsByType<TargetEntity>(FindObjectsSortMode.None);
            foreach (var t in all)
            {
                if (t == null || t.isDead) continue;
                float dist = Vector3.Distance(center, t.transform.position);
                if (dist <= radius)
                {
                    float falloff = 1f - (dist / radius) * 0.65f;
                    bool wasAlive = !t.isDead;
                    t.ApplyDamage(dmg * falloff, "local", false);
                    OnHitFeedback?.Invoke(new HitFeedbackEvent
                    {
                        isHeadshot = false,
                        isKill = wasAlive && t.isDead,
                        damage = dmg * falloff,
                        worldPoint = t.transform.position
                    });
                }
            }
        }

        public void SpawnTracer(Vector3 start, Vector3 end, Color color, float width = 0.03f, float duration = 0.08f)
        {
            GameObject go = new GameObject("LaserTracer");
            LineRenderer lr = go.AddComponent<LineRenderer>();
            lr.positionCount = 2;
            lr.SetPosition(0, start);
            lr.SetPosition(1, end);
            lr.startWidth = width;
            lr.endWidth = width * 0.5f;
            lr.material = ProceduralModels.MakeUnlitGlow(color);
            lr.useWorldSpace = true;
            _tracers.Add(new LaserTracer { line = lr, expireAt = Time.time + duration });
        }

        public void SpawnSparks(Vector3 pos, Color color, int count)
        {
            Material m = ProceduralModels.MakeUnlitGlow(color);
            for (int i = 0; i < count; i++)
            {
                GameObject s = GameObject.CreatePrimitive(PrimitiveType.Cube);
                Destroy(s.GetComponent<Collider>());
                s.transform.position = pos;
                s.transform.localScale = Vector3.one * UnityEngine.Random.Range(0.05f, 0.13f);
                s.GetComponent<Renderer>().sharedMaterial = m;
                _sparks.Add(new SparkBurst
                {
                    go = s,
                    vel = UnityEngine.Random.onUnitSphere * UnityEngine.Random.Range(3f, 9f) + Vector3.up * 2f,
                    expireAt = Time.time + UnityEngine.Random.Range(0.18f, 0.36f)
                });
            }
        }

        private void UpdateVFX()
        {
            for (int i = _tracers.Count - 1; i >= 0; i--)
            {
                if (Time.time >= _tracers[i].expireAt)
                {
                    if (_tracers[i].line != null) Destroy(_tracers[i].line.gameObject);
                    _tracers.RemoveAt(i);
                }
            }
            for (int i = _sparks.Count - 1; i >= 0; i--)
            {
                var sp = _sparks[i];
                if (Time.time >= sp.expireAt || sp.go == null)
                {
                    if (sp.go != null) Destroy(sp.go);
                    _sparks.RemoveAt(i);
                }
                else
                {
                    sp.go.transform.position += sp.vel * Time.deltaTime;
                    sp.vel += Vector3.down * 14f * Time.deltaTime;
                    sp.go.transform.localScale *= 0.94f;
                }
            }
        }

        private static Vector3 ApplySpread(Vector3 forward, float deg)
        {
            if (deg <= 0.01f) return forward;
            float rad = deg * Mathf.Deg2Rad;
            Vector3 offset = UnityEngine.Random.insideUnitCircle * Mathf.Tan(rad);
            return (forward + Camera.main.transform.right * offset.x + Camera.main.transform.up * offset.y).normalized;
        }
    }
}
