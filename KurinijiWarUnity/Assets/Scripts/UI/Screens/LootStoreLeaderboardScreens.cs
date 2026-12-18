using KurinijiWar.Core;
using KurinijiWar.Gameplay;
using UnityEngine;
using UnityEngine.UI;

namespace KurinijiWar.UI.Screens
{
    public static class LootScreen
    {
        private static Transform _crateList;
        private static Text _dailyText, _revealTitle, _revealSub, _revealRarity;
        private static Image _revealCard;
        private static Button _claimBtn;
        private static UIManager _ui;

        public static GameObject Build(Transform parent, UIManager ui)
        {
            _ui = ui;
            Image bg = UIKit.CreatePanel("LootScreen", parent, new Color(0.03f, 0.055f, 0.114f, 0.96f));
            RectTransform rt = bg.rectTransform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = new Vector2(0, 82);
            rt.offsetMax = new Vector2(0, -88);

            Text title = UIKit.CreateText("Title", rt, "LOOT VAULT  &  DAILY CHECK-IN", 34, GameConfig.Gold, TextAnchor.MiddleLeft, true);
            title.rectTransform.anchorMin = new Vector2(0.04f, 0.88f);
            title.rectTransform.anchorMax = new Vector2(0.96f, 0.97f);
            title.rectTransform.offsetMin = Vector2.zero;
            title.rectTransform.offsetMax = Vector2.zero;

            // Daily reward banner
            Image daily = UIKit.CreatePanel("DailyBanner", rt, GameConfig.PanelSlate, GameConfig.Gold, 1.8f);
            daily.rectTransform.anchorMin = new Vector2(0.04f, 0.72f);
            daily.rectTransform.anchorMax = new Vector2(0.96f, 0.86f);
            daily.rectTransform.offsetMin = Vector2.zero;
            daily.rectTransform.offsetMax = Vector2.zero;

            _dailyText = UIKit.CreateText("DailyText", daily.transform, "7-DAY LOGIN STREAK", 22, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true);
            _dailyText.rectTransform.anchorMin = new Vector2(0.03f, 0);
            _dailyText.rectTransform.anchorMax = new Vector2(0.72f, 1);
            _dailyText.rectTransform.offsetMin = Vector2.zero;
            _dailyText.rectTransform.offsetMax = Vector2.zero;

            _claimBtn = UIKit.CreateButton("ClaimBtn", daily.transform, "CLAIM REWARD", GameConfig.Gold, GameConfig.BgNavy, Color.white, 21, () =>
            {
                string msg = PlayerProfile.Instance?.ClaimDailyReward();
                ProceduralAudio.Instance?.Play("loot", 0.95f);
                ui.ShowToast(msg, GameConfig.Gold);
                Refresh();
            });
            _claimBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0.74f, 0.16f);
            _claimBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0.97f, 0.84f);
            _claimBtn.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            _claimBtn.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            // Owned loot crates (left)
            Image left = UIKit.CreatePanel("CratesPanel", rt, GameConfig.PanelSlate, GameConfig.BorderSubtle, 1.6f);
            left.rectTransform.anchorMin = new Vector2(0.04f, 0.06f);
            left.rectTransform.anchorMax = new Vector2(0.56f, 0.68f);
            left.rectTransform.offsetMin = Vector2.zero;
            left.rectTransform.offsetMax = Vector2.zero;

            _crateList = UIKit.CreateRect("CrateList", left.transform, new Vector2(0.04f, 0.04f), new Vector2(0.96f, 0.94f), Vector2.zero, Vector2.zero);

            // Reveal chamber (right)
            _revealCard = UIKit.CreatePanel("RevealCard", rt, GameConfig.BgNavy, GameConfig.Cyan, 2.5f);
            _revealCard.rectTransform.anchorMin = new Vector2(0.59f, 0.06f);
            _revealCard.rectTransform.anchorMax = new Vector2(0.96f, 0.68f);
            _revealCard.rectTransform.offsetMin = Vector2.zero;
            _revealCard.rectTransform.offsetMax = Vector2.zero;

            _revealRarity = UIKit.CreateText("RR", _revealCard.transform, "READY TO UNBOX", 20, GameConfig.Cyan, TextAnchor.MiddleCenter, true);
            _revealRarity.rectTransform.anchorMin = new Vector2(0, 0.72f);
            _revealRarity.rectTransform.anchorMax = new Vector2(1, 0.86f);
            _revealRarity.rectTransform.offsetMin = Vector2.zero;
            _revealRarity.rectTransform.offsetMax = Vector2.zero;

            _revealTitle = UIKit.CreateText("RT", _revealCard.transform, "SELECT A CRATE", 34, GameConfig.TextPrimary, TextAnchor.MiddleCenter, true);
            _revealTitle.rectTransform.anchorMin = new Vector2(0.08f, 0.40f);
            _revealTitle.rectTransform.anchorMax = new Vector2(0.92f, 0.68f);
            _revealTitle.rectTransform.offsetMin = Vector2.zero;
            _revealTitle.rectTransform.offsetMax = Vector2.zero;

            _revealSub = UIKit.CreateText("RS", _revealCard.transform, "4 rarity tiers: Common, Rare, Epic & Legendary", 20, GameConfig.TextMuted, TextAnchor.MiddleCenter);
            _revealSub.rectTransform.anchorMin = new Vector2(0.08f, 0.22f);
            _revealSub.rectTransform.anchorMax = new Vector2(0.92f, 0.40f);
            _revealSub.rectTransform.offsetMin = Vector2.zero;
            _revealSub.rectTransform.offsetMax = Vector2.zero;

            return bg.gameObject;
        }

        public static void Refresh()
        {
            if (_crateList == null || PlayerProfile.Instance == null) return;
            var prof = PlayerProfile.Instance;
            _dailyText.text = $"DAILY STREAK: DAY {prof.Data.dailyStreak}/7   •   " + (prof.CanClaimDaily ? "REWARD READY!" : "CLAIMED TODAY — COME BACK TOMORROW");
            _claimBtn.interactable = prof.CanClaimDaily;

            UIKit.ClearChildren(_crateList);
            if (prof.Data.lootBoxes.Count == 0)
            {
                Text empty = UIKit.CreateText("Empty", _crateList, "No crates yet.\nWin matches, claim daily rewards, or visit the Store!", 24, GameConfig.TextMuted, TextAnchor.MiddleCenter);
                UIKit.Stretch(empty.rectTransform);
                return;
            }

            int show = Mathf.Min(6, prof.Data.lootBoxes.Count);
            for (int i = 0; i < show; i++)
            {
                var box = prof.Data.lootBoxes[i];
                Color c = GameConfig.RarityColor(box.rarity);
                Button b = UIKit.CreateButton("Box_" + i, _crateList, $"OPEN  {GameConfig.RarityLabel(box.rarity)} CRATE", GameConfig.BgNavy, c, c, 22, () =>
                {
                    var res = prof.OpenLootBox(box.id);
                    if (res != null)
                    {
                        ProceduralAudio.Instance?.Play("loot", 1f);
                        _revealRarity.text = GameConfig.RarityLabel(res.itemRarity) + " DROP!";
                        _revealRarity.color = GameConfig.RarityColor(res.itemRarity);
                        _revealTitle.text = res.title;
                        _revealTitle.color = res.accent;
                        _revealSub.text = res.subtitle;
                        _revealCard.GetComponent<Outline>().effectColor = res.accent;
                    }
                    Refresh();
                });
                RectTransform brt = b.GetComponent<RectTransform>();
                brt.anchorMin = new Vector2(0, 1f - (i + 1) * (1f / 6f));
                brt.anchorMax = new Vector2(1, 1f - i * (1f / 6f));
                brt.offsetMin = new Vector2(0, 6);
                brt.offsetMax = new Vector2(0, -6);
            }
        }
    }

    public static class StoreScreen
    {
        private static Transform _grid;
        private static UIManager _ui;

        public static GameObject Build(Transform parent, UIManager ui)
        {
            _ui = ui;
            Image bg = UIKit.CreatePanel("StoreScreen", parent, new Color(0.03f, 0.055f, 0.114f, 0.96f));
            RectTransform rt = bg.rectTransform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = new Vector2(0, 82);
            rt.offsetMax = new Vector2(0, -88);

            Text title = UIKit.CreateText("Title", rt, "TACTICAL STORE  //  CRATES & REFILLS", 34, GameConfig.Violet, TextAnchor.MiddleLeft, true);
            title.rectTransform.anchorMin = new Vector2(0.04f, 0.88f);
            title.rectTransform.anchorMax = new Vector2(0.96f, 0.97f);
            title.rectTransform.offsetMin = Vector2.zero;
            title.rectTransform.offsetMax = Vector2.zero;

            _grid = UIKit.CreateRect("StoreGrid", rt, new Vector2(0.04f, 0.06f), new Vector2(0.96f, 0.85f), Vector2.zero, Vector2.zero);
            return bg.gameObject;
        }

        public static void Refresh()
        {
            if (_grid == null || PlayerProfile.Instance == null) return;
            var prof = PlayerProfile.Instance;
            UIKit.ClearChildren(_grid);

            var offers = new[]
            {
                ("COMMON CRATE", "Skins, rail gear & coins", 180, GameConfig.RarityColor(Rarity.Common), (System.Action)(() => BuyCrate(Rarity.Common, 180))),
                ("RARE CRATE", "Boosted skin & attachment odds", 360, GameConfig.RarityColor(Rarity.Rare), (System.Action)(() => BuyCrate(Rarity.Rare, 360))),
                ("EPIC CRATE", "High-tier drops + bonus gems", 650, GameConfig.RarityColor(Rarity.Epic), (System.Action)(() => BuyCrate(Rarity.Epic, 650))),
                ("LEGENDARY CRATE", "Best odds for Solar Apex & gems", 1100, GameConfig.RarityColor(Rarity.Legendary), (System.Action)(() => BuyCrate(Rarity.Legendary, 1100))),
                ("3x COOLDOWN DEVICE", "Instant blaster overheat reset", 160, GameConfig.Cyan, (System.Action)(() => BuyPower(PowerUpId.CooldownDevice))),
                ("3x FLASH BANG", "Stun & blind nearby enemies", 200, GameConfig.Gold, (System.Action)(() => BuyPower(PowerUpId.FlashBang))),
                ("3x HOLO SHIELD", "+60 temporary combat shield", 220, GameConfig.Emerald, (System.Action)(() => BuyPower(PowerUpId.HoloShield))),
                ("STARTER BOOST", "Claim free +150 CR bonus pack", 0, GameConfig.Violet, (System.Action)(() => { prof.Data.credits += 150; prof.Save(); prof.Notify(); _ui.ShowToast("+150 CREDITS ADDED!", GameConfig.Emerald); }))
            };

            for (int i = 0; i < offers.Length; i++)
            {
                int col = i % 4;
                int row = i / 4;
                var o = offers[i];

                Image card = UIKit.CreatePanel("Offer_" + i, _grid, GameConfig.PanelSlate, o.Item4, 2f);
                RectTransform crt = card.rectTransform;
                crt.anchorMin = new Vector2(col * 0.25f, row == 0 ? 0.52f : 0.02f);
                crt.anchorMax = new Vector2((col + 1) * 0.25f, row == 0 ? 0.98f : 0.48f);
                crt.offsetMin = new Vector2(10, 10);
                crt.offsetMax = new Vector2(-10, -10);

                Text nt = UIKit.CreateText("N", crt, o.Item1, 22, o.Item4, TextAnchor.MiddleCenter, true);
                nt.rectTransform.anchorMin = new Vector2(0.06f, 0.62f);
                nt.rectTransform.anchorMax = new Vector2(0.94f, 0.90f);
                nt.rectTransform.offsetMin = Vector2.zero;
                nt.rectTransform.offsetMax = Vector2.zero;

                Text dt = UIKit.CreateText("D", crt, o.Item2, 17, GameConfig.TextMuted, TextAnchor.MiddleCenter);
                dt.rectTransform.anchorMin = new Vector2(0.08f, 0.34f);
                dt.rectTransform.anchorMax = new Vector2(0.92f, 0.62f);
                dt.rectTransform.offsetMin = Vector2.zero;
                dt.rectTransform.offsetMax = Vector2.zero;

                string price = o.Item3 == 0 ? "FREE" : $"{o.Item3} CR";
                Button buy = UIKit.CreateButton("Buy", crt, price, o.Item4, GameConfig.BgNavy, Color.white, 22, () => o.Item5?.Invoke());
                buy.GetComponent<RectTransform>().anchorMin = new Vector2(0.14f, 0.08f);
                buy.GetComponent<RectTransform>().anchorMax = new Vector2(0.86f, 0.30f);
                buy.GetComponent<RectTransform>().offsetMin = Vector2.zero;
                buy.GetComponent<RectTransform>().offsetMax = Vector2.zero;
            }
        }

        private static void BuyCrate(Rarity r, int cost)
        {
            if (PlayerProfile.Instance.BuyLootBox(r, cost))
                _ui.ShowToast($"{GameConfig.RarityLabel(r)} CRATE ADDED TO LOOT VAULT!", GameConfig.RarityColor(r));
            else
                _ui.ShowToast("Not enough Credits!", GameConfig.Danger);
        }

        private static void BuyPower(PowerUpId id)
        {
            if (PlayerProfile.Instance.BuyPowerUpPack(id))
                _ui.ShowToast($"+3 {GameConfig.GetPowerUp(id).displayName}!", GameConfig.Emerald);
            else
                _ui.ShowToast("Not enough Credits!", GameConfig.Danger);
        }
    }

    public static class LeaderboardScreen
    {
        private static Transform _list;
        private static InputField _nameInput;
        private static Text _statsText;

        public static GameObject Build(Transform parent, UIManager ui)
        {
            Image bg = UIKit.CreatePanel("RanksScreen", parent, new Color(0.03f, 0.055f, 0.114f, 0.96f));
            RectTransform rt = bg.rectTransform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = new Vector2(0, 82);
            rt.offsetMax = new Vector2(0, -88);

            Text title = UIKit.CreateText("Title", rt, "LEADERBOARD  &  OPERATOR PROFILE", 34, GameConfig.Emerald, TextAnchor.MiddleLeft, true);
            title.rectTransform.anchorMin = new Vector2(0.04f, 0.88f);
            title.rectTransform.anchorMax = new Vector2(0.96f, 0.97f);
            title.rectTransform.offsetMin = Vector2.zero;
            title.rectTransform.offsetMax = Vector2.zero;

            // Left: Profile Editor + Color Swatches + Career Stats
            Image left = UIKit.CreatePanel("ProfileCard", rt, GameConfig.PanelSlate, GameConfig.Cyan, 1.8f);
            left.rectTransform.anchorMin = new Vector2(0.04f, 0.06f);
            left.rectTransform.anchorMax = new Vector2(0.40f, 0.84f);
            left.rectTransform.offsetMin = Vector2.zero;
            left.rectTransform.offsetMax = Vector2.zero;

            _nameInput = UIKit.CreateInput("NameEdit", left.transform, "CALLSIGN...", 14, 24);
            _nameInput.GetComponent<RectTransform>().anchorMin = new Vector2(0.07f, 0.78f);
            _nameInput.GetComponent<RectTransform>().anchorMax = new Vector2(0.68f, 0.90f);
            _nameInput.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            _nameInput.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            Button saveName = UIKit.CreateButton("SaveName", left.transform, "SAVE", GameConfig.Cyan, GameConfig.BgNavy, Color.white, 20, () =>
            {
                PlayerProfile.Instance?.SetCallsign(_nameInput.text);
                ui.ShowToast("Callsign updated!", GameConfig.Cyan);
                Refresh();
            });
            saveName.GetComponent<RectTransform>().anchorMin = new Vector2(0.71f, 0.78f);
            saveName.GetComponent<RectTransform>().anchorMax = new Vector2(0.93f, 0.90f);
            saveName.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            saveName.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            // Color swatches
            for (int i = 0; i < GameConfig.PlayerSwatches.Length; i++)
            {
                int idx = i;
                Color c = GameConfig.PlayerSwatches[i];
                Button sw = UIKit.CreateButton("Sw_" + i, left.transform, "", c, c, Color.white, 12, () =>
                {
                    PlayerProfile.Instance?.SetSwatch(idx);
                    Refresh();
                });
                RectTransform srt = sw.GetComponent<RectTransform>();
                int row = i / 5, col = i % 5;
                srt.anchorMin = new Vector2(0.07f + col * 0.178f, row == 0 ? 0.64f : 0.54f);
                srt.anchorMax = new Vector2(0.22f + col * 0.178f, row == 0 ? 0.72f : 0.62f);
                srt.offsetMin = Vector2.zero;
                srt.offsetMax = Vector2.zero;
            }

            _statsText = UIKit.CreateText("Stats", left.transform, "", 22, GameConfig.TextPrimary, TextAnchor.UpperLeft, false, true);
            _statsText.rectTransform.anchorMin = new Vector2(0.07f, 0.06f);
            _statsText.rectTransform.anchorMax = new Vector2(0.93f, 0.48f);
            _statsText.rectTransform.offsetMin = Vector2.zero;
            _statsText.rectTransform.offsetMax = Vector2.zero;

            // Right: Ranked table
            Image right = UIKit.CreatePanel("Board", rt, GameConfig.PanelSlate, GameConfig.BorderSubtle, 1.6f);
            right.rectTransform.anchorMin = new Vector2(0.43f, 0.06f);
            right.rectTransform.anchorMax = new Vector2(0.96f, 0.84f);
            right.rectTransform.offsetMin = Vector2.zero;
            right.rectTransform.offsetMax = Vector2.zero;

            _list = UIKit.CreateRect("RankList", right.transform, new Vector2(0.04f, 0.05f), new Vector2(0.96f, 0.94f), Vector2.zero, Vector2.zero);
            return bg.gameObject;
        }

        public static void Refresh()
        {
            if (_list == null || PlayerProfile.Instance == null) return;
            var d = PlayerProfile.Instance.Data;
            _nameInput.text = d.callsign;
            float acc = d.shotsFired > 0 ? (100f * d.shotsHit / d.shotsFired) : 0f;
            _statsText.text =
                $"RANK: {PlayerProfile.Instance.Rank.name}  (LV {PlayerProfile.Instance.Level})\n" +
                $"MATCHES: {d.matchesPlayed}   WINS: {d.wins}\n" +
                $"TOTAL KILLS: {d.totalKills}\n" +
                $"DEATHS: {d.totalDeaths}\n" +
                $"ACCURACY: {acc:0.0}%\n" +
                $"BEST DRONE WAVE: {d.bestDroneWave}";

            UIKit.ClearChildren(_list);
            int max = Mathf.Min(8, d.leaderboard.Count);
            for (int i = 0; i < max; i++)
            {
                var e = d.leaderboard[i];
                Color accent = e.isSelf ? GameConfig.Cyan : GameConfig.Hex(e.colorHex);
                Image row = UIKit.CreatePanel("R_" + i, _list, e.isSelf ? new Color(0f, 0.22f, 0.30f, 0.95f) : GameConfig.BgNavy, accent, e.isSelf ? 2f : 1f);
                row.rectTransform.anchorMin = new Vector2(0, 1f - (i + 1) * (1f / 8f));
                row.rectTransform.anchorMax = new Vector2(1, 1f - i * (1f / 8f));
                row.rectTransform.offsetMin = new Vector2(0, 4);
                row.rectTransform.offsetMax = new Vector2(0, -4);

                Text pos = UIKit.CreateText("P", row.transform, $"#{i + 1}", 22, accent, TextAnchor.MiddleCenter, true);
                pos.rectTransform.anchorMin = new Vector2(0, 0);
                pos.rectTransform.anchorMax = new Vector2(0.11f, 1);
                pos.rectTransform.offsetMin = Vector2.zero;
                pos.rectTransform.offsetMax = Vector2.zero;

                Text nm = UIKit.CreateText("N", row.transform, e.name + (e.isSelf ? "  (YOU)" : ""), 22, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true);
                nm.rectTransform.anchorMin = new Vector2(0.12f, 0);
                nm.rectTransform.anchorMax = new Vector2(0.58f, 1);
                nm.rectTransform.offsetMin = Vector2.zero;
                nm.rectTransform.offsetMax = Vector2.zero;

                Text sc = UIKit.CreateText("S", row.transform, $"{e.score} XP  •  {e.wins}W", 19, GameConfig.Gold, TextAnchor.MiddleRight, true);
                sc.rectTransform.anchorMin = new Vector2(0.58f, 0);
                sc.rectTransform.anchorMax = new Vector2(0.96f, 1);
                sc.rectTransform.offsetMin = Vector2.zero;
                sc.rectTransform.offsetMax = Vector2.zero;
            }
        }
    }

    public static class SummaryScreen
    {
        private static Text _banner, _stats, _rewards;
        private static Image _card;

        public static GameObject Build(Transform parent, UIManager ui)
        {
            Image bg = UIKit.CreatePanel("SummaryScreen", parent, new Color(0.03f, 0.055f, 0.114f, 0.94f));
            UIKit.Stretch(bg.rectTransform);

            _card = UIKit.CreatePanel("SumCard", bg.transform, GameConfig.PanelSlate, GameConfig.Gold, 3f);
            _card.rectTransform.anchorMin = new Vector2(0.22f, 0.16f);
            _card.rectTransform.anchorMax = new Vector2(0.78f, 0.84f);
            _card.rectTransform.offsetMin = Vector2.zero;
            _card.rectTransform.offsetMax = Vector2.zero;

            _banner = UIKit.CreateText("Banner", _card.transform, "VICTORY", 54, GameConfig.Gold, TextAnchor.MiddleCenter, true);
            _banner.rectTransform.anchorMin = new Vector2(0, 0.72f);
            _banner.rectTransform.anchorMax = new Vector2(1, 0.94f);
            _banner.rectTransform.offsetMin = Vector2.zero;
            _banner.rectTransform.offsetMax = Vector2.zero;

            _stats = UIKit.CreateText("Stats", _card.transform, "", 26, GameConfig.TextPrimary, TextAnchor.MiddleCenter, false, true);
            _stats.rectTransform.anchorMin = new Vector2(0.08f, 0.44f);
            _stats.rectTransform.anchorMax = new Vector2(0.92f, 0.72f);
            _stats.rectTransform.offsetMin = Vector2.zero;
            _stats.rectTransform.offsetMax = Vector2.zero;

            _rewards = UIKit.CreateText("Rewards", _card.transform, "", 24, GameConfig.Cyan, TextAnchor.MiddleCenter, true);
            _rewards.rectTransform.anchorMin = new Vector2(0.08f, 0.24f);
            _rewards.rectTransform.anchorMax = new Vector2(0.92f, 0.44f);
            _rewards.rectTransform.offsetMin = Vector2.zero;
            _rewards.rectTransform.offsetMax = Vector2.zero;

            Button again = UIKit.CreateButton("Again", _card.transform, "PLAY AGAIN", GameConfig.Cyan, GameConfig.BgNavy, Color.white, 24, () =>
            {
                var mm = MatchManager.Instance;
                if (mm != null) ui.StartMatchFromUI(mm.ActiveMode, mm.ActiveArena);
            });
            again.GetComponent<RectTransform>().anchorMin = new Vector2(0.08f, 0.06f);
            again.GetComponent<RectTransform>().anchorMax = new Vector2(0.48f, 0.20f);
            again.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            again.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            Button home = UIKit.CreateButton("Home", _card.transform, "HOME HUB", GameConfig.PanelLight, GameConfig.TextPrimary, GameConfig.BorderSubtle, 24, () => ui.ShowScreen(AppScreen.Home));
            home.GetComponent<RectTransform>().anchorMin = new Vector2(0.52f, 0.06f);
            home.GetComponent<RectTransform>().anchorMax = new Vector2(0.92f, 0.20f);
            home.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            home.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            return bg.gameObject;
        }

        public static void Refresh()
        {
            var s = MatchManager.Instance?.LastSummary;
            if (s == null || _banner == null) return;
            _banner.text = s.bannerText;
            _banner.color = s.victory ? GameConfig.Gold : GameConfig.Cyan;
            _card.GetComponent<Outline>().effectColor = _banner.color;
            _stats.text = s.mode == GameMode.SoloDrones
                ? $"DRONES DESTROYED: {s.kills}   •   SCORE: {s.score}\nWAVE REACHED: {s.waveReached}"
                : $"TAGS: {s.kills}   •   DEATHS: {s.deaths}   •   SCORE: {s.score}";
            _rewards.text = $"+{s.xpEarned} XP    •    +{s.creditsEarned} CR" + (s.crateAwarded ? "\n★ LOOT CRATE EARNED!" : "");
        }
    }

    public static class SettingsModal
    {
        private static Slider _volSlider, _gyroSlider, _touchSlider;

        public static GameObject Build(Transform parent, System.Action onClose)
        {
            Image dim = UIKit.CreatePanel("SettingsModal", parent, new Color(0, 0, 0, 0.72f));
            UIKit.Stretch(dim.rectTransform);

            Image card = UIKit.CreatePanel("Card", dim.transform, GameConfig.PanelSlate, GameConfig.Cyan, 2f);
            card.rectTransform.anchorMin = new Vector2(0.28f, 0.20f);
            card.rectTransform.anchorMax = new Vector2(0.72f, 0.80f);
            card.rectTransform.offsetMin = Vector2.zero;
            card.rectTransform.offsetMax = Vector2.zero;

            Text title = UIKit.CreateText("T", card.transform, "SETTINGS", 30, GameConfig.Cyan, TextAnchor.MiddleCenter, true);
            title.rectTransform.anchorMin = new Vector2(0, 0.84f);
            title.rectTransform.anchorMax = new Vector2(1, 0.96f);
            title.rectTransform.offsetMin = Vector2.zero;
            title.rectTransform.offsetMax = Vector2.zero;

            _volSlider = AddSettingSlider(card.transform, 0, "MASTER VOLUME", 0f, 1f, v => { PlayerProfile.Instance.Data.settings.masterVolume = v; PlayerProfile.Instance.Save(); });
            _gyroSlider = AddSettingSlider(card.transform, 1, "GYRO SENSITIVITY", 0.3f, 2.2f, v => { PlayerProfile.Instance.Data.settings.gyroSensitivity = v; PlayerProfile.Instance.Save(); });
            _touchSlider = AddSettingSlider(card.transform, 2, "TOUCH / MOUSE AIM", 0.3f, 2.2f, v => { PlayerProfile.Instance.Data.settings.touchSensitivity = v; PlayerProfile.Instance.Save(); });

            Button reset = UIKit.CreateButton("ResetBtn", card.transform, "RESET PROGRESS", new Color(0.32f, 0.08f, 0.12f, 1f), GameConfig.Danger, GameConfig.Danger, 18, () =>
            {
                PlayerProfile.Instance?.ResetProgress();
                onClose?.Invoke();
            });
            reset.GetComponent<RectTransform>().anchorMin = new Vector2(0.08f, 0.08f);
            reset.GetComponent<RectTransform>().anchorMax = new Vector2(0.46f, 0.21f);
            reset.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            reset.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            Button close = UIKit.CreateButton("CloseBtn", card.transform, "DONE", GameConfig.Cyan, GameConfig.BgNavy, Color.white, 20, () => onClose?.Invoke());
            close.GetComponent<RectTransform>().anchorMin = new Vector2(0.54f, 0.08f);
            close.GetComponent<RectTransform>().anchorMax = new Vector2(0.92f, 0.21f);
            close.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            close.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            return dim.gameObject;
        }

        private static Slider AddSettingSlider(Transform parent, int idx, string label, float min, float max, UnityEngine.Events.UnityAction<float> cb)
        {
            float y = 0.68f - idx * 0.18f;
            Text l = UIKit.CreateText("L_" + idx, parent, label, 20, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true);
            l.rectTransform.anchorMin = new Vector2(0.08f, y + 0.05f);
            l.rectTransform.anchorMax = new Vector2(0.92f, y + 0.12f);
            l.rectTransform.offsetMin = Vector2.zero;
            l.rectTransform.offsetMax = Vector2.zero;

            Slider s = UIKit.CreateSlider("S_" + idx, parent, min, max, (min + max) * 0.5f, cb);
            RectTransform srt = s.GetComponent<RectTransform>();
            srt.anchorMin = new Vector2(0.08f, y);
            srt.anchorMax = new Vector2(0.92f, y + 0.06f);
            srt.offsetMin = Vector2.zero;
            srt.offsetMax = Vector2.zero;
            return s;
        }

        public static void Refresh()
        {
            if (PlayerProfile.Instance == null || _volSlider == null) return;
            var s = PlayerProfile.Instance.Data.settings;
            _volSlider.SetValueWithoutNotify(s.masterVolume);
            _gyroSlider.SetValueWithoutNotify(s.gyroSensitivity);
            _touchSlider.SetValueWithoutNotify(s.touchSensitivity);
        }
    }
}
