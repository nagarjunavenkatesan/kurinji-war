using KurinijiWar.Core;
using UnityEngine;
using UnityEngine.UI;

namespace KurinijiWar.UI.Screens
{
    /// <summary>
    /// Main Hub screen styled after Light Wars AR:
    /// Live rotating 3D blaster on left, bold mode cards & Private Room CTA on right.
    /// </summary>
    public static class HomeScreen
    {
        private static ArenaMode _selectedArena = ArenaMode.VirtualArena;
        private static Button _arBtn, _virtBtn;

        public static GameObject Build(Transform parent, UIManager ui)
        {
            GameObject root = UIKit.CreateRect("HomeScreen", parent, Vector2.zero, Vector2.one, new Vector2(0, 82), new Vector2(0, -88)).gameObject;

            if (PlayerProfile.Instance != null)
                _selectedArena = PlayerProfile.Instance.Data.settings.preferredArena;

            // Left title overlay floating above live 3D blaster stage
            Text brand = UIKit.CreateText("Brand", root.transform, GameConfig.AppName, 56, GameConfig.TextPrimary, TextAnchor.UpperLeft, true);
            brand.rectTransform.anchorMin = new Vector2(0, 1);
            brand.rectTransform.anchorMax = new Vector2(0.55f, 1);
            brand.rectTransform.offsetMin = new Vector2(60, -135);
            brand.rectTransform.offsetMax = new Vector2(0, -52);

            Text sub = UIKit.CreateText("Tagline", root.transform, GameConfig.AppTagline + "  //  SEASON 01", 22, GameConfig.Cyan, TextAnchor.UpperLeft, true);
            sub.rectTransform.anchorMin = new Vector2(0, 1);
            sub.rectTransform.anchorMax = new Vector2(0.55f, 1);
            sub.rectTransform.offsetMin = new Vector2(62, -172);
            sub.rectTransform.offsetMax = new Vector2(0, -132);

            // Arena mode switch (AR Live Camera vs Virtual Tactical Arena)
            _arBtn = UIKit.CreateButton("ARModeBtn", root.transform, "◉ AR LIVE CAMERA", GameConfig.PanelSlate, GameConfig.Cyan, GameConfig.Cyan, 20, () =>
            {
                _selectedArena = ArenaMode.ARCamera;
                SaveArena();
                RefreshArenaToggle();
                ui.ShowToast("AR CAMERA MODE: Move your phone to aim in real space!", GameConfig.Cyan);
            });
            _arBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0, 0);
            _arBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0, 0);
            _arBtn.GetComponent<RectTransform>().anchoredPosition = new Vector2(190, 56);
            _arBtn.GetComponent<RectTransform>().sizeDelta = new Vector2(260, 58);

            _virtBtn = UIKit.CreateButton("VirtModeBtn", root.transform, "◫ VIRTUAL ARENA", GameConfig.PanelSlate, GameConfig.Gold, GameConfig.Gold, 20, () =>
            {
                _selectedArena = ArenaMode.VirtualArena;
                SaveArena();
                RefreshArenaToggle();
                ui.ShowToast("VIRTUAL ARENA: Play anywhere with joystick / WASD + mouse!", GameConfig.Gold);
            });
            _virtBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0, 0);
            _virtBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0, 0);
            _virtBtn.GetComponent<RectTransform>().anchoredPosition = new Vector2(468, 56);
            _virtBtn.GetComponent<RectTransform>().sizeDelta = new Vector2(260, 58);

            // Right Mode Selector Stack (Light Wars AR core modes!)
            RectTransform stack = UIKit.CreateRect("ModeStack", root.transform, new Vector2(0.58f, 0.08f), new Vector2(0.96f, 0.92f), Vector2.zero, Vector2.zero);

            BuildModeCard(stack, 0, "SOLO  //  DRONES", "Battle waves of Scout, Shield, Bomber drones & Boss Motherships", GameConfig.Cyan,
                () => ui.StartMatchFromUI(GameMode.SoloDrones, _selectedArena));

            BuildModeCard(stack, 1, "FREE-FOR-ALL", "Up to 4 players • Last / top tagged operator wins the arena", GameConfig.Gold,
                () => ui.StartMatchFromUI(GameMode.FreeForAll, _selectedArena));

            BuildModeCard(stack, 2, "TEAM BATTLE  3v3", "Cyan vs Orange squad clash • Up to 6 operators", GameConfig.Orange,
                () => ui.StartMatchFromUI(GameMode.TeamBattle, _selectedArena));

            Button roomBtn = UIKit.CreateButton("RoomBtn", stack, "⚡  CREATE / JOIN PRIVATE ROOM (4-LETTER CODE)",
                new Color(0.06f, 0.17f, 0.28f, 0.95f), GameConfig.Emerald, GameConfig.Emerald, 22, () => ui.ShowScreen(AppScreen.Lobby));
            RectTransform rrt = roomBtn.GetComponent<RectTransform>();
            rrt.anchorMin = new Vector2(0, 0.04f);
            rrt.anchorMax = new Vector2(1, 0.18f);
            rrt.offsetMin = Vector2.zero;
            rrt.offsetMax = Vector2.zero;

            // Quick Daily Reward shortcut pill on top-left corner below title
            Button dailyBtn = UIKit.CreateButton("DailyBtn", root.transform, "★ DAILY LOGIN REWARDS", GameConfig.PanelSlate, GameConfig.Gold, GameConfig.Gold, 18, () => ui.ShowScreen(AppScreen.Loot));
            dailyBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0, 1);
            dailyBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0, 1);
            dailyBtn.GetComponent<RectTransform>().anchoredPosition = new Vector2(205, -220);
            dailyBtn.GetComponent<RectTransform>().sizeDelta = new Vector2(290, 48);

            RefreshArenaToggle();
            return root;
        }

        private static void BuildModeCard(Transform parent, int index, string title, string desc, Color accent, System.Action onClick)
        {
            float top = 0.98f - index * 0.265f;
            float bot = top - 0.23f;

            Button btn = UIKit.CreateButton("Mode_" + index, parent, "", new Color(0.055f, 0.098f, 0.18f, 0.93f), Color.white, accent, 18, () => onClick?.Invoke());
            RectTransform rt = btn.GetComponent<RectTransform>();
            rt.anchorMin = new Vector2(0, bot);
            rt.anchorMax = new Vector2(1, top);
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = Vector2.zero;

            Image strip = UIKit.CreatePanel("AccentStrip", rt, accent);
            strip.rectTransform.anchorMin = new Vector2(0, 0);
            strip.rectTransform.anchorMax = new Vector2(0, 1);
            strip.rectTransform.offsetMin = Vector2.zero;
            strip.rectTransform.offsetMax = new Vector2(12, 0);

            Text t = UIKit.CreateText("Title", rt, title, 31, accent, TextAnchor.MiddleLeft, true);
            t.rectTransform.anchorMin = new Vector2(0, 0.45f);
            t.rectTransform.anchorMax = new Vector2(0.84f, 0.96f);
            t.rectTransform.offsetMin = new Vector2(30, 0);
            t.rectTransform.offsetMax = Vector2.zero;

            Text d = UIKit.CreateText("Desc", rt, desc, 20, GameConfig.TextMuted, TextAnchor.MiddleLeft);
            d.rectTransform.anchorMin = new Vector2(0, 0.08f);
            d.rectTransform.anchorMax = new Vector2(0.84f, 0.50f);
            d.rectTransform.offsetMin = new Vector2(30, 0);
            d.rectTransform.offsetMax = Vector2.zero;

            Text play = UIKit.CreateText("PlayArrow", rt, "▶", 38, accent, TextAnchor.MiddleCenter, true);
            play.rectTransform.anchorMin = new Vector2(0.84f, 0);
            play.rectTransform.anchorMax = new Vector2(1, 1);
            play.rectTransform.offsetMin = Vector2.zero;
            play.rectTransform.offsetMax = Vector2.zero;
        }

        private static void SaveArena()
        {
            if (PlayerProfile.Instance != null)
            {
                PlayerProfile.Instance.Data.settings.preferredArena = _selectedArena;
                PlayerProfile.Instance.Save();
            }
        }

        private static void RefreshArenaToggle()
        {
            if (_arBtn != null)
                _arBtn.GetComponent<Image>().color = _selectedArena == ArenaMode.ARCamera ? new Color(0f, 0.36f, 0.46f, 1f) : GameConfig.PanelSlate;
            if (_virtBtn != null)
                _virtBtn.GetComponent<Image>().color = _selectedArena == ArenaMode.VirtualArena ? new Color(0.36f, 0.25f, 0.08f, 1f) : GameConfig.PanelSlate;
        }
    }
}
