using System;
using System.Collections.Generic;
using UnityEngine;

namespace KurinijiWar.Core
{
    public enum GameMode
    {
        SoloDrones = 0,
        FreeForAll = 1,
        TeamBattle = 2
    }

    public enum ArenaMode
    {
        ARCamera = 0,
        VirtualArena = 1
    }

    public enum TeamId
    {
        None = 0,
        AlphaCyan = 1,
        BravoOrange = 2
    }

    public enum Rarity
    {
        Common = 0,
        Rare = 1,
        Epic = 2,
        Legendary = 3
    }

    public enum WeaponId
    {
        PulsePistol,
        VectorRifle,
        ArcSMG,
        ScatterShotgun,
        LongshotSniper,
        SiegeLauncher
    }

    public enum PowerUpId
    {
        CooldownDevice,
        FlashBang,
        HoloShield
    }

    public enum AttachmentSlot
    {
        Sight,
        Laser,
        Flashlight
    }

    public enum AppScreen
    {
        Permissions,
        Home,
        Lobby,
        Loadout,
        Loot,
        Store,
        Leaderboard,
        Playing,
        Summary
    }

    [Serializable]
    public class WeaponSpec
    {
        public WeaponId id;
        public string code;
        public string displayName;
        public string category;
        public string description;
        public bool fullAuto;
        public float rpm;
        public float damage;
        public float headMultiplier;
        public int pellets;
        public float spreadDeg;
        public float range;
        public int magSize;
        public float reloadSeconds;
        public float heatPerShot;
        public float coolPerSecond;
        public float recoilKick;
        public float zoomFov;
        public float adsSpreadScale;
        public float splashDamage;
        public float splashRadius;
        public Color accent;
        public int statDmg, statRof, statAcc, statRng, statCap;
        public bool unlockedByDefault;
        public int unlockCostCredits;
    }

    [Serializable]
    public class SkinSpec
    {
        public string id;
        public string displayName;
        public Rarity rarity;
        public Color primary;
        public Color secondary;
        public Color glow;
        public float metallic;
        public float smoothness;
        public bool unlockedByDefault;
        public int costCredits;
        public int costGems;
    }

    [Serializable]
    public class AttachmentSpec
    {
        public string id;
        public string displayName;
        public AttachmentSlot slot;
        public Rarity rarity;
        public string bonusText;
        public float spreadMult;
        public bool enablesLaser;
        public bool enablesFlashlight;
        public bool enablesReflex;
        public bool unlockedByDefault;
        public int costCredits;
    }

    [Serializable]
    public class PowerUpSpec
    {
        public PowerUpId id;
        public string displayName;
        public string shortName;
        public string description;
        public float cooldownSeconds;
        public Color color;
        public int refillPackCostCredits;
        public int refillPackAmount;
    }

    [Serializable]
    public class RankTier
    {
        public string name;
        public int minXp;
        public Color badgeColor;
    }

    /// <summary>
    /// Central static catalog for Kuriniji War — inspired by Light Wars AR: Laser Tag Party.
    /// </summary>
    public static class GameConfig
    {
        public const string AppName = "KURINJI WAR";
        public const string AppTagline = "TACTICAL AR LASER TAG";
        public const string AppVersion = "1.0.0";
        public const int MinPlayersMultiplayer = 2;
        public const int MaxPlayersFFA = 10;
        public const int MaxPlayersTeam = 10;
        public const int MatchSecondsFFA = 180;
        public const int MatchSecondsTeam = 210;
        public const int ScoreLimitFFA = 15;
        public const int ScoreLimitTeam = 25;
        public const float RespawnSeconds = 3.0f;

        // Tactical Sci-Fi Palette (Light Wars AR inspired)
        public static readonly Color BgNavy = Hex("#080E1D");
        public static readonly Color PanelSlate = Hex("#0E182B");
        public static readonly Color PanelLight = Hex("#162540");
        public static readonly Color BorderSubtle = Hex("#243B61");
        public static readonly Color Cyan = Hex("#00E5FF");
        public static readonly Color CyanDim = Hex("#0B7E94");
        public static readonly Color Orange = Hex("#FF6A3D");
        public static readonly Color Gold = Hex("#FFB347");
        public static readonly Color Emerald = Hex("#22C55E");
        public static readonly Color Violet = Hex("#A855F7");
        public static readonly Color Danger = Hex("#FF3B5C");
        public static readonly Color TextPrimary = Hex("#F2F7FF");
        public static readonly Color TextMuted = Hex("#8BA3C7");

        public static readonly Color[] PlayerSwatches =
        {
            Hex("#00E5FF"), Hex("#FF6A3D"), Hex("#22C55E"), Hex("#FFB347"),
            Hex("#A855F7"), Hex("#FF4D8D"), Hex("#FFE066"), Hex("#54E6C4"),
            Hex("#60A5FA"), Hex("#F87171")
        };

        public static readonly string[] BotNames =
        {
            "VEX", "ROOK", "NYX", "KAITO", "SABLE", "ONYX", "ZARA", "DREX", "MIRA", "VOLT"
        };

        public static readonly RankTier[] Ranks =
        {
            new RankTier { name = "ROOKIE", minXp = 0, badgeColor = Hex("#94A3B8") },
            new RankTier { name = "STRIKER", minXp = 500, badgeColor = Hex("#22C55E") },
            new RankTier { name = "VANGUARD", minXp = 1400, badgeColor = Hex("#00E5FF") },
            new RankTier { name = "PHANTOM", minXp = 3000, badgeColor = Hex("#A855F7") },
            new RankTier { name = "APEX", minXp = 5500, badgeColor = Hex("#FFB347") }
        };

        public static readonly WeaponSpec[] Weapons =
        {
            new WeaponSpec
            {
                id = WeaponId.PulsePistol, code = "pistol", displayName = "PULSE PISTOL", category = "SIDEARM",
                description = "Crisp semi-auto laser sidearm. Low heat buildup and fast cooling.",
                fullAuto = false, rpm = 360, damage = 26, headMultiplier = 1.8f, pellets = 1, spreadDeg = 0.9f,
                range = 70, magSize = 14, reloadSeconds = 1.1f, heatPerShot = 9f, coolPerSecond = 34f,
                recoilKick = 0.042f, zoomFov = 54f, adsSpreadScale = 0.45f, accent = Hex("#FFB347"),
                statDmg = 46, statRof = 52, statAcc = 80, statRng = 64, statCap = 42,
                unlockedByDefault = true, unlockCostCredits = 0
            },
            new WeaponSpec
            {
                id = WeaponId.VectorRifle, code = "rifle", displayName = "VECTOR RIFLE", category = "ASSAULT BLASTER",
                description = "Balanced full-auto laser rifle built for AR arena duels.",
                fullAuto = true, rpm = 620, damage = 20, headMultiplier = 1.6f, pellets = 1, spreadDeg = 1.4f,
                range = 95, magSize = 30, reloadSeconds = 1.75f, heatPerShot = 5.6f, coolPerSecond = 29f,
                recoilKick = 0.026f, zoomFov = 48f, adsSpreadScale = 0.50f, accent = Hex("#00E5FF"),
                statDmg = 60, statRof = 74, statAcc = 72, statRng = 80, statCap = 72,
                unlockedByDefault = true, unlockCostCredits = 0
            },
            new WeaponSpec
            {
                id = WeaponId.ArcSMG, code = "smg", displayName = "ARC SMG", category = "RAPID SMG",
                description = "Blistering fire rate for tight room flanks. Watch the barrel heat!",
                fullAuto = true, rpm = 880, damage = 13, headMultiplier = 1.45f, pellets = 1, spreadDeg = 2.3f,
                range = 52, magSize = 40, reloadSeconds = 1.55f, heatPerShot = 4.4f, coolPerSecond = 30f,
                recoilKick = 0.020f, zoomFov = 56f, adsSpreadScale = 0.62f, accent = Hex("#22C55E"),
                statDmg = 38, statRof = 96, statAcc = 54, statRng = 46, statCap = 88,
                unlockedByDefault = true, unlockCostCredits = 0
            },
            new WeaponSpec
            {
                id = WeaponId.ScatterShotgun, code = "shotgun", displayName = "SCATTER PULSE", category = "SHOTGUN",
                description = "Eight-beam plasma spread that clears close threats in one blast.",
                fullAuto = false, rpm = 88, damage = 12, headMultiplier = 1.25f, pellets = 8, spreadDeg = 5.8f,
                range = 34, magSize = 6, reloadSeconds = 2.1f, heatPerShot = 22f, coolPerSecond = 26f,
                recoilKick = 0.095f, zoomFov = 60f, adsSpreadScale = 0.72f, accent = Hex("#FF6A3D"),
                statDmg = 94, statRof = 24, statAcc = 34, statRng = 28, statCap = 32,
                unlockedByDefault = false, unlockCostCredits = 450
            },
            new WeaponSpec
            {
                id = WeaponId.LongshotSniper, code = "sniper", displayName = "LONGSHOT RAIL", category = "RAIL SNIPER",
                description = "High-energy precision beam. Scope in for pinpoint crits.",
                fullAuto = false, rpm = 48, damage = 90, headMultiplier = 2.1f, pellets = 1, spreadDeg = 1.8f,
                range = 180, magSize = 5, reloadSeconds = 2.35f, heatPerShot = 30f, coolPerSecond = 25f,
                recoilKick = 0.11f, zoomFov = 24f, adsSpreadScale = 0.05f, accent = Hex("#A855F7"),
                statDmg = 98, statRof = 14, statAcc = 96, statRng = 100, statCap = 24,
                unlockedByDefault = false, unlockCostCredits = 700
            },
            new WeaponSpec
            {
                id = WeaponId.SiegeLauncher, code = "launcher", displayName = "SIEGE CANNON", category = "PLASMA LAUNCHER",
                description = "Explosive plasma burst built for drone swarms and bosses.",
                fullAuto = false, rpm = 52, damage = 78, headMultiplier = 1.0f, pellets = 1, spreadDeg = 1.0f,
                range = 120, magSize = 4, reloadSeconds = 2.6f, heatPerShot = 34f, coolPerSecond = 24f,
                recoilKick = 0.125f, zoomFov = 50f, adsSpreadScale = 0.55f,
                splashDamage = 60f, splashRadius = 6.0f, accent = Hex("#FF3B5C"),
                statDmg = 100, statRof = 16, statAcc = 60, statRng = 72, statCap = 20,
                unlockedByDefault = false, unlockCostCredits = 950
            }
        };

        public static readonly SkinSpec[] Skins =
        {
            new SkinSpec { id = "standard", displayName = "TACTICAL SLATE", rarity = Rarity.Common, primary = Hex("#1F2937"), secondary = Hex("#475569"), glow = Hex("#00E5FF"), metallic = 0.55f, smoothness = 0.55f, unlockedByDefault = true },
            new SkinSpec { id = "arctic_pulse", displayName = "ARCTIC PULSE", rarity = Rarity.Common, primary = Hex("#E2E8F0"), secondary = Hex("#64748B"), glow = Hex("#38BDF8"), metallic = 0.35f, smoothness = 0.72f, costCredits = 220 },
            new SkinSpec { id = "neon_cyan", displayName = "NEON OVERDRIVE", rarity = Rarity.Rare, primary = Hex("#082F49"), secondary = Hex("#0E7490"), glow = Hex("#00F5FF"), metallic = 0.65f, smoothness = 0.80f, costCredits = 420 },
            new SkinSpec { id = "emerald_ops", displayName = "EMERALD OPS", rarity = Rarity.Rare, primary = Hex("#064E3B"), secondary = Hex("#047857"), glow = Hex("#34D399"), metallic = 0.60f, smoothness = 0.72f, costCredits = 450 },
            new SkinSpec { id = "crimson_viper", displayName = "CRIMSON VIPER", rarity = Rarity.Epic, primary = Hex("#2A0A14"), secondary = Hex("#881337"), glow = Hex("#FF3B5C"), metallic = 0.75f, smoothness = 0.82f, costCredits = 780, costGems = 30 },
            new SkinSpec { id = "violet_phantom", displayName = "VOID PHANTOM", rarity = Rarity.Epic, primary = Hex("#1E1033"), secondary = Hex("#581C87"), glow = Hex("#C084FC"), metallic = 0.78f, smoothness = 0.85f, costCredits = 820, costGems = 35 },
            new SkinSpec { id = "solar_gold", displayName = "SOLAR APEX", rarity = Rarity.Legendary, primary = Hex("#292524"), secondary = Hex("#D97706"), glow = Hex("#FFE066"), metallic = 0.92f, smoothness = 0.90f, costCredits = 1400, costGems = 60 }
        };

        public static readonly AttachmentSpec[] Attachments =
        {
            new AttachmentSpec { id = "sight_iron", displayName = "OPEN RAIL", slot = AttachmentSlot.Sight, rarity = Rarity.Common, bonusText = "Base Aim", spreadMult = 1.0f, unlockedByDefault = true },
            new AttachmentSpec { id = "sight_reflex", displayName = "REFLEX HOLO", slot = AttachmentSlot.Sight, rarity = Rarity.Rare, bonusText = "-18% Spread", spreadMult = 0.82f, enablesReflex = true, costCredits = 320 },
            new AttachmentSpec { id = "laser_off", displayName = "NO LASER", slot = AttachmentSlot.Laser, rarity = Rarity.Common, bonusText = "Standard", spreadMult = 1.0f, unlockedByDefault = true },
            new AttachmentSpec { id = "laser_tactical", displayName = "LASER POINTER", slot = AttachmentSlot.Laser, rarity = Rarity.Rare, bonusText = "Live Beam + -12% Spread", spreadMult = 0.88f, enablesLaser = true, costCredits = 380 },
            new AttachmentSpec { id = "light_off", displayName = "NO LIGHT", slot = AttachmentSlot.Flashlight, rarity = Rarity.Common, bonusText = "Standard", spreadMult = 1.0f, unlockedByDefault = true },
            new AttachmentSpec { id = "light_tac", displayName = "TAC FLASHLIGHT", slot = AttachmentSlot.Flashlight, rarity = Rarity.Epic, bonusText = "Spotlight Cone", spreadMult = 0.95f, enablesFlashlight = true, costCredits = 420 }
        };

        public static readonly PowerUpSpec[] PowerUps =
        {
            new PowerUpSpec
            {
                id = PowerUpId.CooldownDevice, displayName = "COOLDOWN DEVICE", shortName = "COOL",
                description = "Instantly vents blaster heat to 0% and refills energy.",
                cooldownSeconds = 12f, color = Hex("#00E5FF"),
                refillPackCostCredits = 160, refillPackAmount = 3
            },
            new PowerUpSpec
            {
                id = PowerUpId.FlashBang, displayName = "FLASH BANG", shortName = "FLASH",
                description = "Emits a dazzling stun pulse that blinds nearby enemies & drones.",
                cooldownSeconds = 16f, color = Hex("#FFE066"),
                refillPackCostCredits = 200, refillPackAmount = 3
            },
            new PowerUpSpec
            {
                id = PowerUpId.HoloShield, displayName = "HOLO SHIELD", shortName = "SHIELD",
                description = "Projects a temporary +60 energy shield absorbing incoming hits.",
                cooldownSeconds = 20f, color = Hex("#22C55E"),
                refillPackCostCredits = 220, refillPackAmount = 3
            }
        };

        public static WeaponSpec GetWeapon(WeaponId id)
        {
            for (int i = 0; i < Weapons.Length; i++)
                if (Weapons[i].id == id) return Weapons[i];
            return Weapons[1];
        }

        public static SkinSpec GetSkin(string id)
        {
            for (int i = 0; i < Skins.Length; i++)
                if (Skins[i].id == id) return Skins[i];
            return Skins[0];
        }

        public static AttachmentSpec GetAttachment(string id)
        {
            for (int i = 0; i < Attachments.Length; i++)
                if (Attachments[i].id == id) return Attachments[i];
            return Attachments[0];
        }

        public static PowerUpSpec GetPowerUp(PowerUpId id)
        {
            for (int i = 0; i < PowerUps.Length; i++)
                if (PowerUps[i].id == id) return PowerUps[i];
            return PowerUps[0];
        }

        public static List<AttachmentSpec> GetAttachmentsForSlot(AttachmentSlot slot)
        {
            var list = new List<AttachmentSpec>();
            for (int i = 0; i < Attachments.Length; i++)
                if (Attachments[i].slot == slot) list.Add(Attachments[i]);
            return list;
        }

        public static Color RarityColor(Rarity r)
        {
            switch (r)
            {
                case Rarity.Rare: return Hex("#00D4FF");
                case Rarity.Epic: return Hex("#C084FC");
                case Rarity.Legendary: return Hex("#FFB347");
                default: return Hex("#94A3B8");
            }
        }

        public static string RarityLabel(Rarity r)
        {
            switch (r)
            {
                case Rarity.Rare: return "RARE";
                case Rarity.Epic: return "EPIC";
                case Rarity.Legendary: return "LEGENDARY";
                default: return "COMMON";
            }
        }

        public static RankTier GetRankForXp(int xp)
        {
            RankTier best = Ranks[0];
            for (int i = 0; i < Ranks.Length; i++)
                if (xp >= Ranks[i].minXp) best = Ranks[i];
            return best;
        }

        public static int LevelFromXp(int xp)
        {
            return Mathf.Max(1, 1 + Mathf.FloorToInt(Mathf.Sqrt(Mathf.Max(0, xp) / 75f)));
        }

        public static int XpForLevel(int level)
        {
            int l = Mathf.Max(0, level - 1);
            return l * l * 75;
        }

        public static Color Hex(string hex)
        {
            if (ColorUtility.TryParseHtmlString(hex, out Color c)) return c;
            return Color.white;
        }

        public static string GenerateRoomCode()
        {
            const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
            char[] buf = new char[4];
            for (int i = 0; i < 4; i++)
                buf[i] = alphabet[UnityEngine.Random.Range(0, alphabet.Length)];
            return new string(buf);
        }

        public static string SanitizeRoomCode(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            var chars = new List<char>(4);
            foreach (char ch in raw.ToUpperInvariant())
            {
                if ((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9'))
                {
                    chars.Add(ch);
                    if (chars.Count == 4) break;
                }
            }
            return new string(chars.ToArray());
        }
    }
}
