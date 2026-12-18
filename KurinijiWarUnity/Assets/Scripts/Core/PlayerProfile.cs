using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

namespace KurinijiWar.Core
{
    [Serializable]
    public class LootBoxEntry
    {
        public string id;
        public Rarity rarity;
    }

    [Serializable]
    public class LeaderboardEntry
    {
        public string name;
        public int score;
        public int wins;
        public int bestWave;
        public string colorHex;
        public bool isSelf;
    }

    [Serializable]
    public class PlayerSettings
    {
        public float masterVolume = 0.85f;
        public float sfxVolume = 0.90f;
        public float gyroSensitivity = 1.0f;
        public float touchSensitivity = 1.0f;
        public bool aimAssist = true;
        public bool showFps = false;
        public ArenaMode preferredArena = ArenaMode.VirtualArena;
        public bool permissionsGranted = false;
    }

    [Serializable]
    public class PlayerProfileData
    {
        public string playerId;
        public string callsign = "OPERATOR";
        public int swatchIndex = 0;
        public int xp = 120;
        public int credits = 650;
        public int gems = 40;
        public int totalKills = 0;
        public int totalDeaths = 0;
        public int matchesPlayed = 0;
        public int wins = 0;
        public int bestDroneWave = 0;
        public int shotsFired = 0;
        public int shotsHit = 0;

        public WeaponId equippedWeapon = WeaponId.VectorRifle;
        public string equippedSkinId = "standard";
        public string equippedSightId = "sight_iron";
        public string equippedLaserId = "laser_off";
        public string equippedLightId = "light_off";
        public PowerUpId slot1PowerUp = PowerUpId.CooldownDevice;
        public PowerUpId slot2PowerUp = PowerUpId.FlashBang;

        public List<WeaponId> unlockedWeapons = new List<WeaponId> { WeaponId.PulsePistol, WeaponId.VectorRifle, WeaponId.ArcSMG };
        public List<string> unlockedSkins = new List<string> { "standard" };
        public List<string> unlockedAttachments = new List<string> { "sight_iron", "laser_off", "light_off" };

        public int cooldownCharges = 5;
        public int flashBangCharges = 4;
        public int holoShieldCharges = 3;

        public List<LootBoxEntry> lootBoxes = new List<LootBoxEntry>();
        public int dailyStreak = 0;
        public string lastDailyClaimDate = "";
        public List<LeaderboardEntry> leaderboard = new List<LeaderboardEntry>();
        public PlayerSettings settings = new PlayerSettings();
    }

    public class LootRewardResult
    {
        public Rarity crateRarity;
        public string title;
        public string subtitle;
        public Rarity itemRarity;
        public Color accent;
        public int bonusCredits;
        public int bonusGems;
        public bool wasDuplicate;
    }

    /// <summary>
    /// Local JSON persistence for player profile, inventory, loot crates, daily streak, and ranks.
    /// </summary>
    public class PlayerProfile : MonoBehaviour
    {
        public static PlayerProfile Instance { get; private set; }
        public event Action OnProfileChanged;

        public PlayerProfileData Data { get; private set; }
        private string _savePath;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            DontDestroyOnLoad(gameObject);
            _savePath = Path.Combine(Application.persistentDataPath, "kuriniji_profile.json");
            Load();
        }

        public void Load()
        {
            try
            {
                if (File.Exists(_savePath))
                {
                    string json = File.ReadAllText(_savePath);
                    Data = JsonUtility.FromJson<PlayerProfileData>(json);
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("[KurinijiWar] Profile load failed, recreating: " + e.Message);
                Data = null;
            }

            if (Data == null)
            {
                Data = new PlayerProfileData();
                Data.playerId = "p" + Guid.NewGuid().ToString("N").Substring(0, 10);
                // Starter crates so the player can try Light Wars-style loot opening right away!
                Data.lootBoxes.Add(new LootBoxEntry { id = Guid.NewGuid().ToString("N"), rarity = Rarity.Common });
                Data.lootBoxes.Add(new LootBoxEntry { id = Guid.NewGuid().ToString("N"), rarity = Rarity.Rare });
                SeedLeaderboard();
                Save();
            }
            else if (string.IsNullOrEmpty(Data.playerId))
            {
                Data.playerId = "p" + Guid.NewGuid().ToString("N").Substring(0, 10);
            }

            if (Data.leaderboard == null || Data.leaderboard.Count == 0) SeedLeaderboard();
            EnsureSelfOnLeaderboard();
            Notify();
        }

        public void Save()
        {
            try
            {
                EnsureSelfOnLeaderboard();
                string json = JsonUtility.ToJson(Data, true);
                File.WriteAllText(_savePath, json);
            }
            catch (Exception e)
            {
                Debug.LogWarning("[KurinijiWar] Profile save failed: " + e.Message);
            }
        }

        public void Notify() => OnProfileChanged?.Invoke();

        public Color PlayerColor => GameConfig.PlayerSwatches[Mathf.Clamp(Data.swatchIndex, 0, GameConfig.PlayerSwatches.Length - 1)];
        public int Level => GameConfig.LevelFromXp(Data.xp);
        public RankTier Rank => GameConfig.GetRankForXp(Data.xp);
        public float LevelProgress
        {
            get
            {
                int lvl = Level;
                int start = GameConfig.XpForLevel(lvl);
                int end = GameConfig.XpForLevel(lvl + 1);
                return end > start ? Mathf.Clamp01((float)(Data.xp - start) / (end - start)) : 1f;
            }
        }

        public void SetCallsign(string name)
        {
            string clean = string.IsNullOrWhiteSpace(name) ? "OPERATOR" : name.Trim().ToUpperInvariant();
            if (clean.Length > 14) clean = clean.Substring(0, 14);
            Data.callsign = clean;
            Save();
            Notify();
        }

        public void SetSwatch(int index)
        {
            Data.swatchIndex = Mathf.Clamp(index, 0, GameConfig.PlayerSwatches.Length - 1);
            Save();
            Notify();
        }

        public bool IsWeaponUnlocked(WeaponId id) => Data.unlockedWeapons.Contains(id);
        public bool IsSkinUnlocked(string id) => Data.unlockedSkins.Contains(id);
        public bool IsAttachmentUnlocked(string id) => Data.unlockedAttachments.Contains(id);

        public int GetPowerUpCharges(PowerUpId id)
        {
            switch (id)
            {
                case PowerUpId.CooldownDevice: return Data.cooldownCharges;
                case PowerUpId.FlashBang: return Data.flashBangCharges;
                case PowerUpId.HoloShield: return Data.holoShieldCharges;
                default: return 0;
            }
        }

        public bool ConsumePowerUpCharge(PowerUpId id)
        {
            int c = GetPowerUpCharges(id);
            if (c <= 0) return false;
            AddPowerUpCharges(id, -1);
            return true;
        }

        public void AddPowerUpCharges(PowerUpId id, int delta)
        {
            switch (id)
            {
                case PowerUpId.CooldownDevice: Data.cooldownCharges = Mathf.Max(0, Data.cooldownCharges + delta); break;
                case PowerUpId.FlashBang: Data.flashBangCharges = Mathf.Max(0, Data.flashBangCharges + delta); break;
                case PowerUpId.HoloShield: Data.holoShieldCharges = Mathf.Max(0, Data.holoShieldCharges + delta); break;
            }
            Save();
            Notify();
        }

        public bool BuyWeapon(WeaponId id)
        {
            var spec = GameConfig.GetWeapon(id);
            if (IsWeaponUnlocked(id) || Data.credits < spec.unlockCostCredits) return false;
            Data.credits -= spec.unlockCostCredits;
            Data.unlockedWeapons.Add(id);
            Data.equippedWeapon = id;
            Save();
            Notify();
            return true;
        }

        public bool BuySkin(string id)
        {
            var spec = GameConfig.GetSkin(id);
            if (IsSkinUnlocked(id) || Data.credits < spec.costCredits) return false;
            Data.credits -= spec.costCredits;
            Data.unlockedSkins.Add(id);
            Data.equippedSkinId = id;
            Save();
            Notify();
            return true;
        }

        public bool BuyAttachment(string id)
        {
            var spec = GameConfig.GetAttachment(id);
            if (IsAttachmentUnlocked(id) || Data.credits < spec.costCredits) return false;
            Data.credits -= spec.costCredits;
            Data.unlockedAttachments.Add(id);
            EquipAttachment(spec);
            Save();
            Notify();
            return true;
        }

        public void EquipWeapon(WeaponId id)
        {
            if (!IsWeaponUnlocked(id)) return;
            Data.equippedWeapon = id;
            Save();
            Notify();
        }

        public void EquipSkin(string id)
        {
            if (!IsSkinUnlocked(id)) return;
            Data.equippedSkinId = id;
            Save();
            Notify();
        }

        public void EquipAttachment(AttachmentSpec spec)
        {
            if (!IsAttachmentUnlocked(spec.id)) return;
            switch (spec.slot)
            {
                case AttachmentSlot.Sight: Data.equippedSightId = spec.id; break;
                case AttachmentSlot.Laser: Data.equippedLaserId = spec.id; break;
                case AttachmentSlot.Flashlight: Data.equippedLightId = spec.id; break;
            }
            Save();
            Notify();
        }

        public void EquipPowerUpSlot(int slot, PowerUpId id)
        {
            if (slot == 1)
            {
                if (Data.slot2PowerUp == id) Data.slot2PowerUp = Data.slot1PowerUp;
                Data.slot1PowerUp = id;
            }
            else
            {
                if (Data.slot1PowerUp == id) Data.slot1PowerUp = Data.slot2PowerUp;
                Data.slot2PowerUp = id;
            }
            Save();
            Notify();
        }

        public void AddLootBox(Rarity rarity)
        {
            Data.lootBoxes.Add(new LootBoxEntry { id = Guid.NewGuid().ToString("N"), rarity = rarity });
            Save();
            Notify();
        }

        public bool BuyLootBox(Rarity rarity, int creditCost)
        {
            if (Data.credits < creditCost) return false;
            Data.credits -= creditCost;
            AddLootBox(rarity);
            return true;
        }

        public bool BuyPowerUpPack(PowerUpId id)
        {
            var spec = GameConfig.GetPowerUp(id);
            if (Data.credits < spec.refillPackCostCredits) return false;
            Data.credits -= spec.refillPackCostCredits;
            AddPowerUpCharges(id, spec.refillPackAmount);
            return true;
        }

        public LootRewardResult OpenLootBox(string boxId)
        {
            int idx = Data.lootBoxes.FindIndex(b => b.id == boxId);
            if (idx < 0) return null;
            Rarity rarity = Data.lootBoxes[idx].rarity;
            Data.lootBoxes.RemoveAt(idx);

            var res = new LootRewardResult { crateRarity = rarity };
            int roll = UnityEngine.Random.Range(0, 100);

            if (roll < 42)
            {
                // Skin drop matching crate rarity bias
                var candidates = new List<SkinSpec>();
                foreach (var s in GameConfig.Skins)
                    if (!s.unlockedByDefault && (int)s.rarity <= (int)rarity + 1) candidates.Add(s);
                if (candidates.Count == 0) candidates.Add(GameConfig.Skins[2]);
                var skin = candidates[UnityEngine.Random.Range(0, candidates.Count)];
                res.itemRarity = skin.rarity;
                res.accent = skin.glow;
                if (!IsSkinUnlocked(skin.id))
                {
                    Data.unlockedSkins.Add(skin.id);
                    res.title = skin.displayName;
                    res.subtitle = "NEW BLASTER SKIN";
                }
                else
                {
                    res.wasDuplicate = true;
                    res.bonusCredits = 120 + (int)rarity * 110;
                    Data.credits += res.bonusCredits;
                    res.title = skin.displayName;
                    res.subtitle = $"DUPLICATE  •  +{res.bonusCredits} CR";
                }
            }
            else if (roll < 70)
            {
                // Attachment drop
                var candidates = new List<AttachmentSpec>();
                foreach (var a in GameConfig.Attachments)
                    if (!a.unlockedByDefault) candidates.Add(a);
                var att = candidates[UnityEngine.Random.Range(0, candidates.Count)];
                res.itemRarity = att.rarity;
                res.accent = GameConfig.RarityColor(att.rarity);
                if (!IsAttachmentUnlocked(att.id))
                {
                    Data.unlockedAttachments.Add(att.id);
                    res.title = att.displayName;
                    res.subtitle = "RAIL ACCESSORY  •  " + att.bonusText;
                }
                else
                {
                    res.wasDuplicate = true;
                    res.bonusCredits = 140 + (int)rarity * 90;
                    Data.credits += res.bonusCredits;
                    res.title = att.displayName;
                    res.subtitle = $"DUPLICATE  •  +{res.bonusCredits} CR";
                }
            }
            else
            {
                // Power-ups + currency bundle
                PowerUpId pid = (PowerUpId)UnityEngine.Random.Range(0, 3);
                int qty = 2 + (int)rarity;
                int cr = 120 + (int)rarity * 130;
                int gm = rarity >= Rarity.Epic ? 15 + (int)rarity * 10 : 5;
                AddPowerUpCharges(pid, qty);
                Data.credits += cr;
                Data.gems += gm;
                var ps = GameConfig.GetPowerUp(pid);
                res.itemRarity = rarity;
                res.accent = ps.color;
                res.bonusCredits = cr;
                res.bonusGems = gm;
                res.title = $"{qty}x {ps.displayName}";
                res.subtitle = $"+{cr} CR  •  +{gm} GEMS";
            }

            Save();
            Notify();
            return res;
        }

        public bool CanClaimDaily => Data.lastDailyClaimDate != DateTime.UtcNow.ToString("yyyy-MM-dd");

        public string ClaimDailyReward()
        {
            if (!CanClaimDaily) return "Already claimed today.";
            string today = DateTime.UtcNow.ToString("yyyy-MM-dd");
            string yesterday = DateTime.UtcNow.AddDays(-1).ToString("yyyy-MM-dd");
            Data.dailyStreak = (Data.lastDailyClaimDate == yesterday) ? (Data.dailyStreak % 7) + 1 : 1;
            Data.lastDailyClaimDate = today;

            int cr = 100 + Data.dailyStreak * 50;
            int gm = Data.dailyStreak == 7 ? 35 : (Data.dailyStreak >= 4 ? 10 : 5);
            Data.credits += cr;
            Data.gems += gm;
            Rarity boxRarity = Data.dailyStreak >= 7 ? Rarity.Legendary : (Data.dailyStreak >= 5 ? Rarity.Epic : (Data.dailyStreak >= 3 ? Rarity.Rare : Rarity.Common));
            Data.lootBoxes.Add(new LootBoxEntry { id = Guid.NewGuid().ToString("N"), rarity = boxRarity });
            Save();
            Notify();
            return $"DAY {Data.dailyStreak}: +{cr} CR, +{gm} GEMS & {GameConfig.RarityLabel(boxRarity)} CRATE!";
        }

        public void RecordMatchResult(bool won, int kills, int deaths, int xpEarned, int creditsEarned, int waveReached, bool awardCrate)
        {
            Data.matchesPlayed++;
            if (won) Data.wins++;
            Data.totalKills += kills;
            Data.totalDeaths += deaths;
            Data.xp += xpEarned;
            Data.credits += creditsEarned;
            if (waveReached > Data.bestDroneWave) Data.bestDroneWave = waveReached;
            if (awardCrate)
            {
                Rarity r = won ? (UnityEngine.Random.value < 0.25f ? Rarity.Epic : Rarity.Rare) : Rarity.Common;
                Data.lootBoxes.Add(new LootBoxEntry { id = Guid.NewGuid().ToString("N"), rarity = r });
            }
            Save();
            Notify();
        }

        public void ResetProgress()
        {
            if (File.Exists(_savePath)) File.Delete(_savePath);
            Data = null;
            Load();
        }

        private void SeedLeaderboard()
        {
            Data.leaderboard = new List<LeaderboardEntry>
            {
                new LeaderboardEntry { name = "APEX_NYX", score = 4820, wins = 34, bestWave = 14, colorHex = "#FFB347" },
                new LeaderboardEntry { name = "KAI_VOLT", score = 3690, wins = 27, bestWave = 11, colorHex = "#00E5FF" },
                new LeaderboardEntry { name = "SABLE_X", score = 2710, wins = 19, bestWave = 9, colorHex = "#A855F7" },
                new LeaderboardEntry { name = "DREX_99", score = 1880, wins = 13, bestWave = 7, colorHex = "#FF6A3D" },
                new LeaderboardEntry { name = "MIRA_AR", score = 960, wins = 7, bestWave = 5, colorHex = "#22C55E" }
            };
        }

        private void EnsureSelfOnLeaderboard()
        {
            if (Data.leaderboard == null) Data.leaderboard = new List<LeaderboardEntry>();
            int idx = Data.leaderboard.FindIndex(e => e.isSelf);
            var selfEntry = new LeaderboardEntry
            {
                name = Data.callsign,
                score = Data.xp,
                wins = Data.wins,
                bestWave = Data.bestDroneWave,
                colorHex = "#" + ColorUtility.ToHtmlStringRGB(PlayerColor),
                isSelf = true
            };
            if (idx >= 0) Data.leaderboard[idx] = selfEntry;
            else Data.leaderboard.Add(selfEntry);
            Data.leaderboard.Sort((a, b) => b.score.CompareTo(a.score));
        }
    }
}
