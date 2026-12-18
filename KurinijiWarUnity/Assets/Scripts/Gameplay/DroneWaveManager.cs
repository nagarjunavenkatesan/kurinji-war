using System.Collections.Generic;
using KurinijiWar.Core;
using UnityEngine;

namespace KurinijiWar.Gameplay
{
    public class ActiveDrone
    {
        public TargetEntity entity;
        public float orbitAngle;
        public float orbitRadius;
        public float baseHeight;
        public float orbitSpeed;
        public float nextShotTime;
        public Vector3 anchorOffset;
    }

    /// <summary>
    /// Solo vs Drones wave spawner matching Light Wars AR's signature solo mode.
    /// Includes Scout swarms, Shield drones, Heavy Bombers, and every 3rd wave an APEX MOTHERSHIP Boss!
    /// </summary>
    public class DroneWaveManager : MonoBehaviour
    {
        public static DroneWaveManager Instance { get; private set; }

        public int CurrentWave { get; private set; }
        public int DronesRemaining => _drones.Count;
        public TargetEntity ActiveBoss { get; private set; }

        private readonly List<ActiveDrone> _drones = new List<ActiveDrone>();
        private bool _running;
        private float _nextWaveTime;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
        }

        public void StartWaves()
        {
            ClearAll();
            _running = true;
            CurrentWave = 0;
            _nextWaveTime = Time.time + 0.6f;
        }

        public void StopWaves()
        {
            _running = false;
            ClearAll();
        }

        public void ClearAll()
        {
            foreach (var d in _drones)
            {
                if (d.entity != null) Destroy(d.entity.gameObject);
            }
            _drones.Clear();
            ActiveBoss = null;
        }

        private void SpawnWave(int wave)
        {
            CurrentWave = wave;
            bool isBossWave = (wave % 3 == 0);
            int count = isBossWave ? 2 + (wave / 3) : Mathf.Min(10, 3 + wave);

            if (isBossWave)
            {
                ProceduralAudio.Instance?.Play("boss", 1f);
                MatchManager.Instance?.PushFeed($"WAVE {wave}  •  APEX MOTHERSHIP INCOMING!", GameConfig.Danger);
                SpawnDrone(DroneKind.Boss, 0f, 15f, 4.6f);
            }
            else
            {
                MatchManager.Instance?.PushFeed($"WAVE {wave}  •  {count} DRONES DETECTED", GameConfig.Cyan);
            }

            for (int i = 0; i < count; i++)
            {
                float angle = (360f / count) * i + Random.Range(-15f, 15f);
                DroneKind kind = DroneKind.Scout;
                if (wave >= 2 && i % 3 == 1) kind = DroneKind.Shield;
                if (wave >= 3 && i % 4 == 2) kind = DroneKind.Bomber;
                SpawnDrone(kind, angle, Random.Range(9f, 16f), Random.Range(1.8f, 3.8f));
            }
        }

        private void SpawnDrone(DroneKind kind, float angleDeg, float radius, float height)
        {
            GameObject go = ProceduralModels.BuildDrone(kind, TeamId.BravoOrange, out TargetEntity entity);
            entity.entityId = "drone_" + System.Guid.NewGuid().ToString("N").Substring(0, 6);
            entity.OnEliminated += HandleDroneDestroyed;

            var ad = new ActiveDrone
            {
                entity = entity,
                orbitAngle = angleDeg * Mathf.Deg2Rad,
                orbitRadius = radius,
                baseHeight = height,
                orbitSpeed = kind == DroneKind.Boss ? 0.35f : Random.Range(0.45f, 0.95f) * (Random.value > 0.5f ? 1f : -1f),
                nextShotTime = Time.time + Random.Range(1.5f, 3.2f),
                anchorOffset = Vector3.zero
            };

            if (kind == DroneKind.Boss) ActiveBoss = entity;
            _drones.Add(ad);
            PositionDrone(ad, Time.time);
        }

        private void HandleDroneDestroyed(TargetEntity entity, string attackerId, bool isHeadshot)
        {
            ProceduralAudio.Instance?.Play("explosion", 0.9f);
            CombatController.Instance?.SpawnSparks(entity.transform.position, entity.accentColor, entity.droneKind == DroneKind.Boss ? 32 : 16);

            int pts = entity.droneKind == DroneKind.Boss ? 500 : entity.droneKind == DroneKind.Bomber ? 180 : 100;
            MatchManager.Instance?.AddLocalDroneKill(pts, entity.displayName, isHeadshot);

            if (ActiveBoss == entity) ActiveBoss = null;
            _drones.RemoveAll(d => d.entity == entity);
            Destroy(entity.gameObject);

            if (_drones.Count == 0 && _running)
            {
                _nextWaveTime = Time.time + 2.2f;
                MatchManager.Instance?.PushFeed($"WAVE {CurrentWave} CLEARED!", GameConfig.Emerald);
            }
        }

        private void PositionDrone(ActiveDrone d, float t)
        {
            Vector3 center = Camera.main != null ? new Vector3(Camera.main.transform.position.x, 0f, Camera.main.transform.position.z) : Vector3.zero;
            float x = center.x + Mathf.Cos(d.orbitAngle) * d.orbitRadius;
            float z = center.z + Mathf.Sin(d.orbitAngle) * d.orbitRadius;
            float y = d.baseHeight + Mathf.Sin(t * 2.1f + d.orbitAngle) * 0.45f;
            d.entity.transform.position = new Vector3(x, y, z);
            if (Camera.main != null) d.entity.transform.LookAt(Camera.main.transform.position);
        }

        private void Update()
        {
            if (!_running || MatchManager.Instance == null || !MatchManager.Instance.IsMatchActive) return;

            if (_drones.Count == 0 && Time.time >= _nextWaveTime)
                SpawnWave(CurrentWave + 1);

            for (int i = _drones.Count - 1; i >= 0; i--)
            {
                ActiveDrone d = _drones[i];
                if (d.entity == null) { _drones.RemoveAt(i); continue; }
                if (d.entity.IsBlinded)
                {
                    d.entity.transform.Rotate(Vector3.up, 260f * Time.deltaTime);
                    continue;
                }

                d.orbitAngle += d.orbitSpeed * Time.deltaTime;
                PositionDrone(d, Time.time);

                if (Time.time >= d.nextShotTime && Camera.main != null)
                {
                    float cd = d.entity.droneKind == DroneKind.Boss ? 1.8f : Random.Range(2.8f, 4.8f);
                    d.nextShotTime = Time.time + cd;
                    Vector3 target = Camera.main.transform.position + Random.insideUnitSphere * 0.65f;
                    CombatController.Instance?.SpawnTracer(d.entity.transform.position, target, d.entity.accentColor, d.entity.droneKind == DroneKind.Boss ? 0.09f : 0.04f, 0.16f);

                    float hitChance = d.entity.droneKind == DroneKind.Boss ? 0.52f : 0.28f;
                    if (Random.value < hitChance)
                        CombatController.Instance?.ReceiveEnemyDamage(d.entity.droneKind == DroneKind.Boss ? 16f : 8f, d.entity.displayName);
                }
            }
        }
    }
}
