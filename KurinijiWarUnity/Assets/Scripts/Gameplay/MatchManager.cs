using System;
using System.Collections.Generic;
using KurinijiWar.AR;
using KurinijiWar.Core;
using KurinijiWar.Networking;
using UnityEngine;

namespace KurinijiWar.Gameplay
{
    public class FeedMessage
    {
        public string text;
        public Color color;
        public float expireAt;
    }

    public class MatchSummaryData
    {
        public bool victory;
        public GameMode mode;
        public int kills;
        public int deaths;
        public int score;
        public int waveReached;
        public int xpEarned;
        public int creditsEarned;
        public bool crateAwarded;
        public string bannerText;
    }

    /// <summary>
    /// Orchestrates matches for Solo Drones, Free-For-All, and 3v3 Team Battle.
    /// </summary>
    public class MatchManager : MonoBehaviour
    {
        public static MatchManager Instance { get; private set; }

        public event Action<string> OnCountdownTick;
        public event Action<MatchSummaryData> OnMatchEnded;
        public event Action OnFeedUpdated;

        public GameMode ActiveMode { get; private set; } = GameMode.SoloDrones;
        public ArenaMode ActiveArena { get; private set; } = ArenaMode.VirtualArena;
        public bool IsMatchActive { get; private set; }
        public bool IsPaused { get; private set; }
        public bool InCountdown { get; private set; }

        public float TimeRemaining { get; private set; }
        public int LocalKills { get; private set; }
        public int LocalDeaths { get; private set; }
        public int LocalScore { get; private set; }
        public int TeamAlphaScore { get; private set; }
        public int TeamBravoScore { get; private set; }
        public int TopBotScore { get; private set; }
        public string ActiveRoomCode { get; set; } = "";

        public readonly List<FeedMessage> Feed = new List<FeedMessage>();
        public MatchSummaryData LastSummary { get; private set; }

        private float _countdownTimer;
        private int _lastBeepSec = -1;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
        }

        public void StartMatch(GameMode mode, ArenaMode arena, bool fillBots = true)
        {
            ActiveMode = mode;
            ActiveArena = arena;
            IsPaused = false;
            Time.timeScale = 1f;
            LocalKills = 0;
            LocalDeaths = 0;
            LocalScore = 0;
            TeamAlphaScore = 0;
            TeamBravoScore = 0;
            TopBotScore = 0;
            Feed.Clear();

            TimeRemaining = mode == GameMode.TeamBattle ? GameConfig.MatchSecondsTeam :
                            mode == GameMode.FreeForAll ? GameConfig.MatchSecondsFFA : 999f;

            BlasterPreviewStage.Instance?.SetVisible(false);
            ArenaEnvironment.Instance?.SetVisible(arena == ArenaMode.VirtualArena);
            ARCameraController.Instance?.SetMode(arena);
            ARCameraController.Instance?.ResetPlayerPose(new Vector3(0f, 0f, -16f), 0f);
            ARCameraController.Instance.IsControlEnabled = true;

            CombatController.Instance?.AttachToCamera();
            CombatController.Instance?.ResetPlayerVitals();

            DroneWaveManager.Instance?.StopWaves();
            BotAIController.Instance?.StopBots();

            if (mode == GameMode.SoloDrones)
                DroneWaveManager.Instance?.StartWaves();
            else if (fillBots)
                BotAIController.Instance?.SpawnBotsForMode(mode, 1 + (P2PMeshTransport.Instance != null ? P2PMeshTransport.Instance.PeerCount : 0));

            InCountdown = true;
            IsMatchActive = false;
            _countdownTimer = 3.2f;
            _lastBeepSec = 4;
        }

        public void SetPaused(bool paused)
        {
            IsPaused = paused;
            Time.timeScale = paused ? 0f : 1f;
            if (ARCameraController.Instance != null)
                ARCameraController.Instance.IsControlEnabled = !paused && (IsMatchActive || InCountdown);
        }

        public void LeaveMatchToHome()
        {
            Time.timeScale = 1f;
            IsPaused = false;
            IsMatchActive = false;
            InCountdown = false;
            DroneWaveManager.Instance?.StopWaves();
            BotAIController.Instance?.StopBots();
            CombatController.Instance?.DetachAndHide();
            if (ARCameraController.Instance != null)
            {
                ARCameraController.Instance.IsControlEnabled = false;
                ARCameraController.Instance.SetMode(ArenaMode.VirtualArena);
            }
            ArenaEnvironment.Instance?.SetVisible(false);
            BlasterPreviewStage.Instance?.SetVisible(true);
        }

        public void PushFeed(string text, Color color)
        {
            Feed.Insert(0, new FeedMessage { text = text, color = color, expireAt = Time.time + 3.5f });
            if (Feed.Count > 4) Feed.RemoveAt(Feed.Count - 1);
            OnFeedUpdated?.Invoke();
        }

        public void AddLocalDroneKill(int pts, string droneName, bool headshot)
        {
            LocalKills++;
            LocalScore += pts;
            PushFeed($"YOU {(headshot ? "[CRIT] " : "")}DESTROYED {droneName} (+{pts})", headshot ? GameConfig.Gold : GameConfig.Cyan);
        }

        public void OnLocalEliminatedTarget(string victimName, bool headshot)
        {
            LocalKills++;
            LocalScore += headshot ? 150 : 100;
            if (ActiveMode == GameMode.TeamBattle) TeamAlphaScore++;
            PushFeed($"YOU {(headshot ? "[HS] " : "")}TAGGED {victimName}", headshot ? GameConfig.Gold : GameConfig.Cyan);
            CheckScoreLimit();
        }

        public void OnBotScore(string attackerName, string victimName, TeamId victimTeam)
        {
            if (ActiveMode == GameMode.TeamBattle)
            {
                if (victimTeam == TeamId.BravoOrange) TeamAlphaScore++;
                else TeamBravoScore++;
            }
            else
            {
                TopBotScore++;
            }
            PushFeed($"{attackerName} TAGGED {victimName}", GameConfig.Orange);
            CheckScoreLimit();
        }

        public void OnLocalPlayerDied(string attackerName)
        {
            LocalDeaths++;
            if (ActiveMode == GameMode.TeamBattle) TeamBravoScore++;
            PushFeed($"TAGGED BY {attackerName}", GameConfig.Danger);

            if (ActiveMode == GameMode.SoloDrones)
            {
                // In solo drone mode 3 lives before game over
                if (LocalDeaths >= 3) EndMatch(false);
                else PushFeed($"LIVES REMAINING: {3 - LocalDeaths}", GameConfig.Gold);
            }
            else CheckScoreLimit();
        }

        private void CheckScoreLimit()
        {
            if (!IsMatchActive) return;
            if (ActiveMode == GameMode.FreeForAll)
            {
                if (LocalKills >= GameConfig.ScoreLimitFFA) EndMatch(true);
                else if (TopBotScore >= GameConfig.ScoreLimitFFA) EndMatch(false);
            }
            else if (ActiveMode == GameMode.TeamBattle)
            {
                if (TeamAlphaScore >= GameConfig.ScoreLimitTeam) EndMatch(true);
                else if (TeamBravoScore >= GameConfig.ScoreLimitTeam) EndMatch(false);
            }
        }

        public void EndMatch(bool won)
        {
            if (!IsMatchActive && !InCountdown) return;
            IsMatchActive = false;
            InCountdown = false;
            IsPaused = false;
            Time.timeScale = 1f;

            int wave = ActiveMode == GameMode.SoloDrones && DroneWaveManager.Instance != null ? DroneWaveManager.Instance.CurrentWave : 0;
            int xp = won ? 180 + LocalKills * 22 : 70 + LocalKills * 15 + wave * 35;
            int cr = won ? 190 + LocalKills * 14 : 65 + LocalKills * 10 + wave * 28;
            bool crate = won || wave >= 3 || LocalKills >= 4;

            PlayerProfile.Instance?.RecordMatchResult(won, LocalKills, LocalDeaths, xp, cr, wave, crate);

            LastSummary = new MatchSummaryData
            {
                victory = won,
                mode = ActiveMode,
                kills = LocalKills,
                deaths = LocalDeaths,
                score = LocalScore,
                waveReached = wave,
                xpEarned = xp,
                creditsEarned = cr,
                crateAwarded = crate,
                bannerText = ActiveMode == GameMode.SoloDrones ? $"WAVE {wave} REACHED" : (won ? "VICTORY" : "MATCH COMPLETE")
            };

            DroneWaveManager.Instance?.StopWaves();
            BotAIController.Instance?.StopBots();
            CombatController.Instance?.DetachAndHide();
            if (ARCameraController.Instance != null)
            {
                ARCameraController.Instance.IsControlEnabled = false;
                ARCameraController.Instance.SetMode(ArenaMode.VirtualArena);
            }
            ArenaEnvironment.Instance?.SetVisible(false);
            BlasterPreviewStage.Instance?.SetVisible(true);

            ProceduralAudio.Instance?.Play(won ? "loot" : "beep", 0.9f);
            OnMatchEnded?.Invoke(LastSummary);
        }

        private void Update()
        {
            for (int i = Feed.Count - 1; i >= 0; i--)
                if (Time.time >= Feed[i].expireAt) Feed.RemoveAt(i);

            if (IsPaused) return;

            if (InCountdown)
            {
                _countdownTimer -= Time.deltaTime;
                int sec = Mathf.CeilToInt(_countdownTimer);
                if (sec != _lastBeepSec && sec >= 1 && sec <= 3)
                {
                    _lastBeepSec = sec;
                    ProceduralAudio.Instance?.Play("beep", 0.8f);
                    OnCountdownTick?.Invoke(sec.ToString());
                }
                if (_countdownTimer <= 0f)
                {
                    InCountdown = false;
                    IsMatchActive = true;
                    ProceduralAudio.Instance?.Play("go", 0.95f);
                    OnCountdownTick?.Invoke("GO!");
                }
                return;
            }

            if (IsMatchActive && ActiveMode != GameMode.SoloDrones)
            {
                TimeRemaining -= Time.deltaTime;
                if (TimeRemaining <= 0f)
                {
                    bool won = ActiveMode == GameMode.TeamBattle ? (TeamAlphaScore >= TeamBravoScore) : (LocalKills >= TopBotScore);
                    EndMatch(won);
                }
            }
        }
    }
}
