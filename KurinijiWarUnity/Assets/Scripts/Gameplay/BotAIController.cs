using System.Collections.Generic;
using KurinijiWar.Core;
using UnityEngine;

namespace KurinijiWar.Gameplay
{
    public class BotActor
    {
        public TargetEntity entity;
        public Vector3 moveTarget;
        public float nextRepathTime;
        public float nextShotTime;
        public int kills;
        public int deaths;
    }

    /// <summary>
    /// AI Operator bots for Free-For-All (up to 4 total) and 3v3 Team Battle (up to 6 total).
    /// Also used cleanly to fill empty slots in private P2P lobbies.
    /// </summary>
    public class BotAIController : MonoBehaviour
    {
        public static BotAIController Instance { get; private set; }
        public readonly List<BotActor> Bots = new List<BotActor>();

        private bool _active;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
        }

        public void SpawnBotsForMode(GameMode mode, int humanCount = 1)
        {
            ClearBots();
            _active = true;

            int targetTotal = mode == GameMode.TeamBattle ? GameConfig.MaxPlayersTeam : GameConfig.MaxPlayersFFA;
            int botCount = Mathf.Max(0, targetTotal - humanCount);

            for (int i = 0; i < botCount; i++)
            {
                TeamId team = TeamId.None;
                Color col;
                if (mode == GameMode.TeamBattle)
                {
                    // Local player is AlphaCyan (slot 0); fill Alpha first up to 3, then Bravo
                    team = (i < 2) ? TeamId.AlphaCyan : TeamId.BravoOrange;
                    col = team == TeamId.AlphaCyan ? GameConfig.Cyan : GameConfig.Orange;
                }
                else
                {
                    col = GameConfig.PlayerSwatches[(i + 1) % GameConfig.PlayerSwatches.Length];
                }

                string botName = GameConfig.BotNames[i % GameConfig.BotNames.Length];
                GameObject go = ProceduralModels.BuildOperator(botName, col, team, out TargetEntity entity);
                entity.entityId = "bot_" + i;
                entity.OnEliminated += HandleBotEliminated;
                Vector3 spawn = PickSpawn(team);
                go.transform.position = spawn;

                Bots.Add(new BotActor
                {
                    entity = entity,
                    moveTarget = PickRoamPoint(),
                    nextRepathTime = Time.time + Random.Range(1.5f, 3.5f),
                    nextShotTime = Time.time + Random.Range(1.6f, 3.5f)
                });
            }
        }

        public void StopBots()
        {
            _active = false;
            ClearBots();
        }

        public void ClearBots()
        {
            foreach (var b in Bots)
                if (b.entity != null) Destroy(b.entity.gameObject);
            Bots.Clear();
        }

        private void HandleBotEliminated(TargetEntity victim, string attackerId, bool isHeadshot)
        {
            BotActor va = Bots.Find(b => b.entity == victim);
            if (va != null) va.deaths++;

            CombatController.Instance?.SpawnSparks(victim.transform.position + Vector3.up, victim.accentColor, 18);
            victim.respawnAtTime = Time.time + GameConfig.RespawnSeconds;
            victim.gameObject.SetActive(false);

            if (attackerId == "local")
                MatchManager.Instance?.OnLocalEliminatedTarget(victim.displayName, isHeadshot);
            else
                MatchManager.Instance?.OnBotScore(attackerId, victim.displayName, victim.team);
        }

        private void Update()
        {
            if (!_active || MatchManager.Instance == null || !MatchManager.Instance.IsMatchActive) return;

            Transform playerCam = Camera.main != null ? Camera.main.transform : null;

            foreach (var b in Bots)
            {
                if (b.entity == null) continue;
                if (b.entity.isDead)
                {
                    if (Time.time >= b.entity.respawnAtTime)
                        b.entity.Revive(PickSpawn(b.entity.team));
                    continue;
                }

                if (b.entity.IsBlinded)
                {
                    b.entity.transform.Rotate(Vector3.up, 220f * Time.deltaTime);
                    continue;
                }

                // Strafe / move around arena
                Vector3 pos = b.entity.transform.position;
                Vector3 toTarget = b.moveTarget - pos;
                toTarget.y = 0f;
                if (toTarget.magnitude < 1.2f || Time.time >= b.nextRepathTime)
                {
                    b.moveTarget = PickRoamPoint();
                    b.nextRepathTime = Time.time + Random.Range(2.0f, 4.5f);
                }
                else
                {
                    pos += toTarget.normalized * (4.1f * Time.deltaTime);
                    b.entity.transform.position = pos;
                }

                // Find nearest opposing target
                Transform aimTarget = FindNearestEnemy(b, playerCam, out TargetEntity enemyBot);
                if (aimTarget != null)
                {
                    Vector3 look = aimTarget.position;
                    look.y = pos.y;
                    b.entity.transform.LookAt(look);

                    if (Time.time >= b.nextShotTime)
                    {
                        b.nextShotTime = Time.time + Random.Range(1.25f, 2.65f);
                        Vector3 muz = b.entity.transform.position + Vector3.up * 1.25f + b.entity.transform.forward * 0.55f;
                        Vector3 end = aimTarget.position + Vector3.up * (enemyBot != null ? 1.15f : -0.1f) + Random.insideUnitSphere * 0.55f;
                        CombatController.Instance?.SpawnTracer(muz, end, b.entity.accentColor, 0.03f, 0.09f);

                        if (enemyBot != null && Random.value < 0.34f)
                        {
                            enemyBot.ApplyDamage(18f, b.entity.displayName, false);
                        }
                        else if (enemyBot == null && Random.value < 0.24f)
                        {
                            CombatController.Instance?.ReceiveEnemyDamage(9f, b.entity.displayName);
                        }
                    }
                }
            }
        }

        private Transform FindNearestEnemy(BotActor self, Transform playerCam, out TargetEntity botTarget)
        {
            botTarget = null;
            Transform best = null;
            float bestDist = 45f;
            bool isTeam = MatchManager.Instance.ActiveMode == GameMode.TeamBattle;

            if (playerCam != null && (!isTeam || self.entity.team != TeamId.AlphaCyan))
            {
                if (CombatController.Instance == null || !CombatController.Instance.IsPlayerDead)
                {
                    bestDist = Vector3.Distance(self.entity.transform.position, playerCam.position);
                    best = playerCam;
                }
            }

            foreach (var other in Bots)
            {
                if (other == self || other.entity == null || other.entity.isDead) continue;
                if (isTeam && other.entity.team == self.entity.team) continue;
                float d = Vector3.Distance(self.entity.transform.position, other.entity.transform.position);
                if (d < bestDist)
                {
                    bestDist = d;
                    best = other.entity.transform;
                    botTarget = other.entity;
                }
            }
            return best;
        }

        private static Vector3 PickSpawn(TeamId team)
        {
            if (team == TeamId.AlphaCyan) return new Vector3(Random.Range(-10f, 10f), 0f, Random.Range(-21f, -15f));
            if (team == TeamId.BravoOrange) return new Vector3(Random.Range(-10f, 10f), 0f, Random.Range(15f, 21f));
            return new Vector3(Random.Range(-18f, 18f), 0f, Random.Range(-18f, 18f));
        }

        private static Vector3 PickRoamPoint()
        {
            return new Vector3(Random.Range(-19f, 19f), 0f, Random.Range(-19f, 19f));
        }
    }
}
