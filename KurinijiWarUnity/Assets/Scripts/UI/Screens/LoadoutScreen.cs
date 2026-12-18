using KurinijiWar.Core;
using KurinijiWar.Gameplay;
using UnityEngine;
using UnityEngine.UI;

namespace KurinijiWar.UI.Screens
{
    /// <summary>
    /// Light Wars AR-inspired Loadout & Armory screen:
    /// Interactive rotating 3D blaster preview, Weapons, Skins, Rail Accessories, and Power-Ups.
    /// </summary>
    public static class LoadoutScreen
    {
        private enum Tab { Weapons, Skins, Rail, PowerUps }
        private static Tab _tab = Tab.Weapons;
        private static Transform _listContent;
        private static Text _detailTitle, _detailCat, _detailDesc;
        private static Image _barDmg, _barRof, _barAcc, _barRng, _barCap;
        private static UIManager _ui;

        public static GameObject Build(Transform parent, UIManager ui)
        {
            _ui = ui;
            GameObject root = UIKit.CreateRect("LoadoutScreen", parent, Vector2.zero, Vector2.one, new Vector2(0, 82), new Vector2(0, -88)).gameObject;

            // Invisible drag pad in center over the 3D preview weapon
            Image dragZone = UIKit.CreatePanel("PreviewDragPad", root.transform, new Color(0, 0, 0, 0.004f));
            dragZone.rectTransform.anchorMin = new Vector2(0.28f, 0.22f);
            dragZone.rectTransform.anchorMax = new Vector2(0.70f, 0.90f);
            dragZone.rectTransform.offsetMin = Vector2.zero;
            dragZone.rectTransform.offsetMax = Vector2.zero;
            UIKit.AddDragEvent(dragZone.gameObject, d => BlasterPreviewStage.Instance?.RotateDrag(d.x));

            Text dragHint = UIKit.CreateText("DragHint", root.transform, "◄  DRAG TO ROTATE BLASTER  ►", 16, GameConfig.TextMuted, TextAnchor.MiddleCenter, true);
            dragHint.rectTransform.anchorMin = new Vector2(0.30f, 0.03f);
            dragHint.rectTransform.anchorMax = new Vector2(0.68f, 0.09f);
            dragHint.rectTransform.offsetMin = Vector2.zero;
            dragHint.rectTransform.offsetMax = Vector2.zero;

            // Left category tabs + scrollable item list
            Image left = UIKit.CreatePanel("ArmoryLeft", root.transform, new Color(0.045f, 0.08f, 0.16f, 0.92f), GameConfig.BorderSubtle, 1.5f);
            left.rectTransform.anchorMin = new Vector2(0.02f, 0.04f);
            left.rectTransform.anchorMax = new Vector2(0.34f, 0.96f);
            left.rectTransform.offsetMin = Vector2.zero;
            left.rectTransform.offsetMax = Vector2.zero;

            var tabs = new[] { ("GUNS", Tab.Weapons), ("SKINS", Tab.Skins), ("RAIL", Tab.Rail), ("GEAR", Tab.PowerUps) };
            for (int i = 0; i < tabs.Length; i++)
            {
                Tab t = tabs[i].Item2;
                Button b = UIKit.CreateButton("LTab_" + tabs[i].Item1, left.transform, tabs[i].Item1, GameConfig.PanelSlate, GameConfig.Cyan, GameConfig.BorderSubtle, 17, () =>
                {
                    _tab = t;
                    Refresh();
                });
                RectTransform brt = b.GetComponent<RectTransform>();
                brt.anchorMin = new Vector2(i * 0.25f, 0.90f);
                brt.anchorMax = new Vector2((i + 1) * 0.25f, 0.99f);
                brt.offsetMin = new Vector2(4, 2);
                brt.offsetMax = new Vector2(-4, -4);
            }

            _listContent = UIKit.CreateRect("ItemList", left.transform, new Vector2(0.03f, 0.03f), new Vector2(0.97f, 0.88f), Vector2.zero, Vector2.zero);

            // Right weapon stats & equip summary
            Image right = UIKit.CreatePanel("StatsCard", root.transform, new Color(0.045f, 0.08f, 0.16f, 0.92f), GameConfig.Cyan, 1.6f);
            right.rectTransform.anchorMin = new Vector2(0.70f, 0.04f);
            right.rectTransform.anchorMax = new Vector2(0.98f, 0.96f);
            right.rectTransform.offsetMin = Vector2.zero;
            right.rectTransform.offsetMax = Vector2.zero;

            _detailCat = UIKit.CreateText("Cat", right.transform, "ASSAULT BLASTER", 17, GameConfig.Cyan, TextAnchor.MiddleLeft, true);
            _detailCat.rectTransform.anchorMin = new Vector2(0.07f, 0.89f);
            _detailCat.rectTransform.anchorMax = new Vector2(0.93f, 0.95f);
            _detailCat.rectTransform.offsetMin = Vector2.zero;
            _detailCat.rectTransform.offsetMax = Vector2.zero;

            _detailTitle = UIKit.CreateText("WTitle", right.transform, "VECTOR RIFLE", 30, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true);
            _detailTitle.rectTransform.anchorMin = new Vector2(0.07f, 0.81f);
            _detailTitle.rectTransform.anchorMax = new Vector2(0.93f, 0.89f);
            _detailTitle.rectTransform.offsetMin = Vector2.zero;
            _detailTitle.rectTransform.offsetMax = Vector2.zero;

            _detailDesc = UIKit.CreateText("WDesc", right.transform, "", 19, GameConfig.TextMuted, TextAnchor.UpperLeft);
            _detailDesc.rectTransform.anchorMin = new Vector2(0.07f, 0.67f);
            _detailDesc.rectTransform.anchorMax = new Vector2(0.93f, 0.80f);
            _detailDesc.rectTransform.offsetMin = Vector2.zero;
            _detailDesc.rectTransform.offsetMax = Vector2.zero;

            _barDmg = AddStatBar(right.transform, 0, "DMG", GameConfig.Orange);
            _barRof = AddStatBar(right.transform, 1, "ROF", GameConfig.Gold);
            _barAcc = AddStatBar(right.transform, 2, "ACC", GameConfig.Cyan);
            _barRng = AddStatBar(right.transform, 3, "RNG", GameConfig.Violet);
            _barCap = AddStatBar(right.transform, 4, "CAP", GameConfig.Emerald);

            return root;
        }

        private static Image AddStatBar(Transform parent, int idx, string label, Color color)
        {
            float y = 0.56f - idx * 0.095f;
            Text l = UIKit.CreateText("SL_" + label, parent, label, 18, GameConfig.TextMuted, TextAnchor.MiddleLeft, true);
            l.rectTransform.anchorMin = new Vector2(0.07f, y);
            l.rectTransform.anchorMax = new Vector2(0.26f, y + 0.06f);
            l.rectTransform.offsetMin = Vector2.zero;
            l.rectTransform.offsetMax = Vector2.zero;

            Image track = UIKit.CreateBar("SB_" + label, parent, GameConfig.BgNavy, color, out Image fill);
            track.rectTransform.anchorMin = new Vector2(0.28f, y + 0.015f);
            track.rectTransform.anchorMax = new Vector2(0.93f, y + 0.045f);
            track.rectTransform.offsetMin = Vector2.zero;
            track.rectTransform.offsetMax = Vector2.zero;
            return fill;
        }

        public static void Refresh()
        {
            if (_listContent == null || PlayerProfile.Instance == null) return;
            var prof = PlayerProfile.Instance;
            var d = prof.Data;
            var w = GameConfig.GetWeapon(d.equippedWeapon);

            _detailCat.text = w.category;
            _detailTitle.text = w.displayName;
            _detailDesc.text = w.description + $"\n\nSKIN: {GameConfig.GetSkin(d.equippedSkinId).displayName}\nSLOT 1 [Q]: {GameConfig.GetPowerUp(d.slot1PowerUp).shortName}   SLOT 2 [E]: {GameConfig.GetPowerUp(d.slot2PowerUp).shortName}";
            UIKit.SetBarValue(_barDmg, w.statDmg / 100f);
            UIKit.SetBarValue(_barRof, w.statRof / 100f);
            UIKit.SetBarValue(_barAcc, w.statAcc / 100f);
            UIKit.SetBarValue(_barRng, w.statRng / 100f);
            UIKit.SetBarValue(_barCap, w.statCap / 100f);

            UIKit.ClearChildren(_listContent);

            if (_tab == Tab.Weapons)
            {
                for (int i = 0; i < GameConfig.Weapons.Length; i++)
                {
                    var spec = GameConfig.Weapons[i];
                    bool unlocked = prof.IsWeaponUnlocked(spec.id);
                    bool equipped = d.equippedWeapon == spec.id;
                    string tag = equipped ? "EQUIPPED" : (unlocked ? "EQUIP" : $"{spec.unlockCostCredits} CR");
                    AddRow(i, GameConfig.Weapons.Length, spec.displayName, spec.category, tag, equipped ? GameConfig.Emerald : spec.accent, () =>
                    {
                        if (equipped) return;
                        if (unlocked) prof.EquipWeapon(spec.id);
                        else if (prof.BuyWeapon(spec.id)) _ui.ShowToast($"UNLOCKED {spec.displayName}!", GameConfig.Gold);
                        else _ui.ShowToast("Not enough Credits! Play matches or open loot crates.", GameConfig.Danger);
                        BlasterPreviewStage.Instance?.RefreshWeapon();
                        Refresh();
                    });
                }
            }
            else if (_tab == Tab.Skins)
            {
                for (int i = 0; i < GameConfig.Skins.Length; i++)
                {
                    var spec = GameConfig.Skins[i];
                    bool unlocked = prof.IsSkinUnlocked(spec.id);
                    bool equipped = d.equippedSkinId == spec.id;
                    string tag = equipped ? "EQUIPPED" : (unlocked ? "EQUIP" : $"{spec.costCredits} CR");
                    AddRow(i, GameConfig.Skins.Length, spec.displayName, GameConfig.RarityLabel(spec.rarity), tag, spec.glow, () =>
                    {
                        if (unlocked) prof.EquipSkin(spec.id);
                        else if (prof.BuySkin(spec.id)) _ui.ShowToast($"UNLOCKED {spec.displayName}!", spec.glow);
                        else _ui.ShowToast("Not enough Credits!", GameConfig.Danger);
                        BlasterPreviewStage.Instance?.RefreshWeapon();
                        Refresh();
                    });
                }
            }
            else if (_tab == Tab.Rail)
            {
                for (int i = 0; i < GameConfig.Attachments.Length; i++)
                {
                    var spec = GameConfig.Attachments[i];
                    bool unlocked = prof.IsAttachmentUnlocked(spec.id);
                    bool equipped = d.equippedSightId == spec.id || d.equippedLaserId == spec.id || d.equippedLightId == spec.id;
                    string tag = equipped ? "ON RAIL" : (unlocked ? "EQUIP" : $"{spec.costCredits} CR");
                    AddRow(i, GameConfig.Attachments.Length, spec.displayName, spec.slot.ToString().ToUpperInvariant() + " • " + spec.bonusText, tag, GameConfig.RarityColor(spec.rarity), () =>
                    {
                        if (unlocked) prof.EquipAttachment(spec);
                        else if (prof.BuyAttachment(spec.id)) _ui.ShowToast($"INSTALLED {spec.displayName}!", GameConfig.Cyan);
                        else _ui.ShowToast("Not enough Credits!", GameConfig.Danger);
                        BlasterPreviewStage.Instance?.RefreshWeapon();
                        Refresh();
                    });
                }
            }
            else
            {
                for (int i = 0; i < GameConfig.PowerUps.Length; i++)
                {
                    var spec = GameConfig.PowerUps[i];
                    int charges = prof.GetPowerUpCharges(spec.id);
                    bool isS1 = d.slot1PowerUp == spec.id;
                    bool isS2 = d.slot2PowerUp == spec.id;
                    string tag = isS1 ? "SLOT 1 [Q]" : (isS2 ? "SLOT 2 [E]" : "SET SLOT 1");
                    AddRow(i, GameConfig.PowerUps.Length, $"{spec.displayName} (x{charges})", spec.description, tag, spec.color, () =>
                    {
                        if (isS1) prof.EquipPowerUpSlot(2, spec.id);
                        else prof.EquipPowerUpSlot(1, spec.id);
                        _ui.ShowToast($"EQUIPPED {spec.shortName}!", spec.color);
                        Refresh();
                    });
                }
            }
        }

        private static void AddRow(int index, int total, string title, string sub, string actionText, Color accent, System.Action onClick)
        {
            float slotH = 1f / Mathf.Max(6, total);
            Button btn = UIKit.CreateButton("Item_" + index, _listContent, "", GameConfig.BgNavy, Color.white, accent, 16, () => onClick?.Invoke());
            RectTransform rt = btn.GetComponent<RectTransform>();
            rt.anchorMin = new Vector2(0, 1f - (index + 1) * slotH);
            rt.anchorMax = new Vector2(1, 1f - index * slotH);
            rt.offsetMin = new Vector2(0, 5);
            rt.offsetMax = new Vector2(0, -5);

            Text t = UIKit.CreateText("T", rt, title, 20, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true);
            t.rectTransform.anchorMin = new Vector2(0.04f, 0.45f);
            t.rectTransform.anchorMax = new Vector2(0.70f, 0.96f);
            t.rectTransform.offsetMin = Vector2.zero;
            t.rectTransform.offsetMax = Vector2.zero;

            Text s = UIKit.CreateText("S", rt, sub, 15, GameConfig.TextMuted, TextAnchor.MiddleLeft);
            s.rectTransform.anchorMin = new Vector2(0.04f, 0.06f);
            s.rectTransform.anchorMax = new Vector2(0.70f, 0.50f);
            s.rectTransform.offsetMin = Vector2.zero;
            s.rectTransform.offsetMax = Vector2.zero;

            Text a = UIKit.CreateText("A", rt, actionText, 16, accent, TextAnchor.MiddleCenter, true);
            a.rectTransform.anchorMin = new Vector2(0.71f, 0.14f);
            a.rectTransform.anchorMax = new Vector2(0.97f, 0.86f);
            a.rectTransform.offsetMin = Vector2.zero;
            a.rectTransform.offsetMax = Vector2.zero;
        }
    }
}
