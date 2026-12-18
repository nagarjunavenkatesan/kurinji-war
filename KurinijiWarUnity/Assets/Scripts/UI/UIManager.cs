using System.Collections.Generic;
using KurinijiWar.Core;
using KurinijiWar.Gameplay;
using KurinijiWar.Networking;
using KurinijiWar.UI.Screens;
using UnityEngine;
using UnityEngine.UI;

namespace KurinijiWar.UI
{
    /// <summary>
    /// Root UI orchestrator hosting the persistent top bar, bottom tab bar,
    /// Light Wars AR-inspired screens, live gameplay HUD, settings modal, and toasts.
    /// </summary>
    public class UIManager : MonoBehaviour
    {
        public static UIManager Instance { get; private set; }

        public Canvas RootCanvas { get; private set; }
        public RectTransform ContentRoot { get; private set; }
        public AppScreen CurrentScreen { get; private set; } = AppScreen.Home;

        private GameObject _topBar;
        private GameObject _bottomNav;
        private Text _topName, _topRank, _topLevel, _topCredits, _topGems, _lootBadge;
        private Image _topAvatar, _topXpFill;
        private GameObject _settingsModal;
        private GameObject _toastObj;
        private Text _toastText;
        private float _toastHideAt;

        private readonly Dictionary<AppScreen, GameObject> _screens = new Dictionary<AppScreen, GameObject>();
        private MatchHUD _hud;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            UIKit.LoadAssets();
            BuildRootCanvas();
        }

        private void Start()
        {
            if (PlayerProfile.Instance != null)
                PlayerProfile.Instance.OnProfileChanged += RefreshTopBar;
            if (MatchManager.Instance != null)
                MatchManager.Instance.OnMatchEnded += HandleMatchEnded;
            if (P2PMeshTransport.Instance != null)
                P2PMeshTransport.Instance.OnRemoteMatchStart += HandleRemoteMatchStart;

            BuildAllScreens();
            RefreshTopBar();

            bool needsPerms = PlayerProfile.Instance != null && !PlayerProfile.Instance.Data.settings.permissionsGranted;
            ShowScreen(needsPerms ? AppScreen.Permissions : AppScreen.Home);
        }

        private void OnDestroy()
        {
            if (PlayerProfile.Instance != null)
                PlayerProfile.Instance.OnProfileChanged -= RefreshTopBar;
            if (MatchManager.Instance != null)
                MatchManager.Instance.OnMatchEnded -= HandleMatchEnded;
            if (P2PMeshTransport.Instance != null)
                P2PMeshTransport.Instance.OnRemoteMatchStart -= HandleRemoteMatchStart;
        }

        private void BuildRootCanvas()
        {
            GameObject cgo = new GameObject("KurinijiWarCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            DontDestroyOnLoad(cgo);
            RootCanvas = cgo.GetComponent<Canvas>();
            RootCanvas.renderMode = RenderMode.ScreenSpaceOverlay;
            RootCanvas.sortingOrder = 10;

            CanvasScaler cs = cgo.GetComponent<CanvasScaler>();
            cs.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            cs.referenceResolution = new Vector2(1920f, 1080f);
            cs.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            cs.matchWidthOrHeight = 0.5f;

            ContentRoot = UIKit.CreateRect("ContentRoot", cgo.transform, Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero);

            BuildTopBar(cgo.transform);
            BuildBottomNav(cgo.transform);
            BuildToast(cgo.transform);
        }

        private void BuildTopBar(Transform parent)
        {
            Image bar = UIKit.CreatePanel("TopBar", parent, new Color(0.03f, 0.055f, 0.114f, 0.92f), GameConfig.BorderSubtle, 1f);
            RectTransform rt = bar.rectTransform;
            rt.anchorMin = new Vector2(0, 1);
            rt.anchorMax = new Vector2(1, 1);
            rt.offsetMin = new Vector2(0, -88);
            rt.offsetMax = Vector2.zero;
            _topBar = bar.gameObject;

            // Left: Avatar + Callsign + Rank + XP bar
            _topAvatar = UIKit.CreatePanel("Avatar", rt, GameConfig.Cyan, Color.white, 2f);
            _topAvatar.rectTransform.anchorMin = new Vector2(0, 0.5f);
            _topAvatar.rectTransform.anchorMax = new Vector2(0, 0.5f);
            _topAvatar.rectTransform.anchoredPosition = new Vector2(56, 0);
            _topAvatar.rectTransform.sizeDelta = new Vector2(56, 56);
            if (UIKit.AppIconSprite != null) _topAvatar.sprite = UIKit.AppIconSprite;

            _topName = UIKit.CreateText("Name", rt, "OPERATOR", 26, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true);
            _topName.rectTransform.anchorMin = new Vector2(0, 0.5f);
            _topName.rectTransform.anchorMax = new Vector2(0, 0.5f);
            _topName.rectTransform.anchoredPosition = new Vector2(260, 14);
            _topName.rectTransform.sizeDelta = new Vector2(320, 32);

            _topRank = UIKit.CreateText("Rank", rt, "ROOKIE", 17, GameConfig.Cyan, TextAnchor.MiddleLeft, false, true);
            _topRank.rectTransform.anchorMin = new Vector2(0, 0.5f);
            _topRank.rectTransform.anchorMax = new Vector2(0, 0.5f);
            _topRank.rectTransform.anchoredPosition = new Vector2(162, -16);
            _topRank.rectTransform.sizeDelta = new Vector2(120, 24);

            _topLevel = UIKit.CreateText("Level", rt, "LV 1", 17, GameConfig.Gold, TextAnchor.MiddleLeft, true);
            _topLevel.rectTransform.anchorMin = new Vector2(0, 0.5f);
            _topLevel.rectTransform.anchorMax = new Vector2(0, 0.5f);
            _topLevel.rectTransform.anchoredPosition = new Vector2(260, -16);
            _topLevel.rectTransform.sizeDelta = new Vector2(90, 24);

            Image xpTrack = UIKit.CreateBar("XpBar", rt, GameConfig.BgNavy, GameConfig.Cyan, out _topXpFill);
            xpTrack.rectTransform.anchorMin = new Vector2(0, 0.5f);
            xpTrack.rectTransform.anchorMax = new Vector2(0, 0.5f);
            xpTrack.rectTransform.anchoredPosition = new Vector2(390, -16);
            xpTrack.rectTransform.sizeDelta = new Vector2(180, 10);

            // Right: Credits + Gems + Settings
            Image crBox = UIKit.CreatePanel("CreditsPill", rt, GameConfig.PanelSlate, GameConfig.Gold, 1.4f);
            crBox.rectTransform.anchorMin = new Vector2(1, 0.5f);
            crBox.rectTransform.anchorMax = new Vector2(1, 0.5f);
            crBox.rectTransform.anchoredPosition = new Vector2(-360, 0);
            crBox.rectTransform.sizeDelta = new Vector2(178, 48);
            _topCredits = UIKit.CreateText("CrText", crBox.transform, "650 CR", 22, GameConfig.Gold, TextAnchor.MiddleCenter, true);
            UIKit.Stretch(_topCredits.rectTransform);

            Image gmBox = UIKit.CreatePanel("GemsPill", rt, GameConfig.PanelSlate, GameConfig.Violet, 1.4f);
            gmBox.rectTransform.anchorMin = new Vector2(1, 0.5f);
            gmBox.rectTransform.anchorMax = new Vector2(1, 0.5f);
            gmBox.rectTransform.anchoredPosition = new Vector2(-180, 0);
            gmBox.rectTransform.sizeDelta = new Vector2(142, 48);
            _topGems = UIKit.CreateText("GmText", gmBox.transform, "40 G", 22, GameConfig.Violet, TextAnchor.MiddleCenter, true);
            UIKit.Stretch(_topGems.rectTransform);

            Button gear = UIKit.CreateButton("SettingsBtn", rt, "⚙", GameConfig.PanelSlate, GameConfig.TextPrimary, GameConfig.BorderSubtle, 28, ToggleSettings, false);
            gear.GetComponent<RectTransform>().anchorMin = new Vector2(1, 0.5f);
            gear.GetComponent<RectTransform>().anchorMax = new Vector2(1, 0.5f);
            gear.GetComponent<RectTransform>().anchoredPosition = new Vector2(-56, 0);
            gear.GetComponent<RectTransform>().sizeDelta = new Vector2(56, 48);
        }

        private void BuildBottomNav(Transform parent)
        {
            Image bar = UIKit.CreatePanel("BottomNav", parent, new Color(0.03f, 0.055f, 0.114f, 0.94f), GameConfig.BorderSubtle, 1f);
            RectTransform rt = bar.rectTransform;
            rt.anchorMin = new Vector2(0, 0);
            rt.anchorMax = new Vector2(1, 0);
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = new Vector2(0, 82);
            _bottomNav = bar.gameObject;

            var tabs = new[]
            {
                ("PLAY", AppScreen.Home, GameConfig.Cyan),
                ("LOADOUT", AppScreen.Loadout, GameConfig.Cyan),
                ("LOOT", AppScreen.Loot, GameConfig.Gold),
                ("STORE", AppScreen.Store, GameConfig.Violet),
                ("RANKS", AppScreen.Leaderboard, GameConfig.Emerald)
            };

            float w = 1f / tabs.Length;
            for (int i = 0; i < tabs.Length; i++)
            {
                var tab = tabs[i];
                Button b = UIKit.CreateButton("Tab_" + tab.Item1, rt, tab.Item1, GameConfig.PanelSlate, GameConfig.TextPrimary, tab.Item3, 21, () => ShowScreen(tab.Item2));
                RectTransform brt = b.GetComponent<RectTransform>();
                brt.anchorMin = new Vector2(i * w, 0);
                brt.anchorMax = new Vector2((i + 1) * w, 1);
                brt.offsetMin = new Vector2(6, 10);
                brt.offsetMax = new Vector2(-6, -10);

                if (tab.Item2 == AppScreen.Loot)
                {
                    Image badge = UIKit.CreatePanel("LootBadge", brt, GameConfig.Danger, Color.white, 1f);
                    badge.rectTransform.anchorMin = new Vector2(1, 1);
                    badge.rectTransform.anchorMax = new Vector2(1, 1);
                    badge.rectTransform.anchoredPosition = new Vector2(-18, -14);
                    badge.rectTransform.sizeDelta = new Vector2(30, 30);
                    _lootBadge = UIKit.CreateText("Cnt", badge.transform, "2", 16, Color.white, TextAnchor.MiddleCenter, true);
                    UIKit.Stretch(_lootBadge.rectTransform);
                }
            }
        }

        private void BuildToast(Transform parent)
        {
            Image p = UIKit.CreatePanel("Toast", parent, new Color(0.05f, 0.09f, 0.18f, 0.96f), GameConfig.Cyan, 2f);
            p.rectTransform.anchorMin = new Vector2(0.5f, 1);
            p.rectTransform.anchorMax = new Vector2(0.5f, 1);
            p.rectTransform.anchoredPosition = new Vector2(0, -135);
            p.rectTransform.sizeDelta = new Vector2(680, 58);
            _toastText = UIKit.CreateText("Msg", p.transform, "", 22, GameConfig.TextPrimary, TextAnchor.MiddleCenter, false, true);
            UIKit.Stretch(_toastText.rectTransform, 10f);
            _toastObj = p.gameObject;
            _toastObj.SetActive(false);
        }

        private void BuildAllScreens()
        {
            _screens[AppScreen.Permissions] = PermissionsScreen.Build(ContentRoot, () =>
            {
                if (PlayerProfile.Instance != null)
                {
                    PlayerProfile.Instance.Data.settings.permissionsGranted = true;
                    PlayerProfile.Instance.Save();
                }
                AR.ARCameraController.Instance?.RequestMobilePermissions();
                ShowScreen(AppScreen.Home);
            });
            _screens[AppScreen.Home] = HomeScreen.Build(ContentRoot, this);
            _screens[AppScreen.Lobby] = LobbyScreen.Build(ContentRoot, this);
            _screens[AppScreen.Loadout] = LoadoutScreen.Build(ContentRoot, this);
            _screens[AppScreen.Loot] = LootScreen.Build(ContentRoot, this);
            _screens[AppScreen.Store] = StoreScreen.Build(ContentRoot, this);
            _screens[AppScreen.Leaderboard] = LeaderboardScreen.Build(ContentRoot, this);
            _screens[AppScreen.Summary] = SummaryScreen.Build(ContentRoot, this);

            _hud = RootCanvas.gameObject.AddComponent<MatchHUD>();
            _hud.Initialize(ContentRoot, this);
            _hud.SetVisible(false);

            _settingsModal = SettingsModal.Build(RootCanvas.transform, () => _settingsModal.SetActive(false));
            _settingsModal.SetActive(false);
        }

        public void ShowScreen(AppScreen screen)
        {
            CurrentScreen = screen;
            foreach (var kv in _screens)
                if (kv.Value != null) kv.Value.SetActive(kv.Key == screen);

            bool playing = screen == AppScreen.Playing;
            bool chrome = !playing && screen != AppScreen.Permissions;
            _topBar.SetActive(chrome);
            _bottomNav.SetActive(chrome);
            _hud?.SetVisible(playing);

            if (BlasterPreviewStage.Instance != null)
            {
                bool showPreview = (screen == AppScreen.Home || screen == AppScreen.Loadout);
                BlasterPreviewStage.Instance.SetVisible(showPreview, screen == AppScreen.Loadout);
                if (showPreview) BlasterPreviewStage.Instance.RefreshWeapon();
            }

            if (screen == AppScreen.Loadout) LoadoutScreen.Refresh();
            if (screen == AppScreen.Loot) LootScreen.Refresh();
            if (screen == AppScreen.Store) StoreScreen.Refresh();
            if (screen == AppScreen.Leaderboard) LeaderboardScreen.Refresh();
            if (screen == AppScreen.Lobby) LobbyScreen.Refresh();
            if (screen == AppScreen.Summary) SummaryScreen.Refresh();
            RefreshTopBar();
        }

        public void StartMatchFromUI(GameMode mode, ArenaMode arena)
        {
            MatchManager.Instance?.StartMatch(mode, arena, true);
            ShowScreen(AppScreen.Playing);
        }

        public void ToggleSettings()
        {
            if (_settingsModal == null) return;
            bool next = !_settingsModal.activeSelf;
            _settingsModal.SetActive(next);
            if (next) SettingsModal.Refresh();
        }

        public void ShowToast(string msg, Color? border = null)
        {
            if (_toastObj == null) return;
            _toastText.text = msg;
            Outline ol = _toastObj.GetComponent<Outline>();
            if (ol != null) ol.effectColor = border ?? GameConfig.Cyan;
            _toastObj.SetActive(true);
            _toastHideAt = Time.unscaledTime + 2.8f;
        }

        public void RefreshTopBar()
        {
            if (PlayerProfile.Instance == null || _topName == null) return;
            var d = PlayerProfile.Instance.Data;
            _topName.text = d.callsign;
            _topRank.text = PlayerProfile.Instance.Rank.name;
            _topRank.color = PlayerProfile.Instance.Rank.badgeColor;
            _topLevel.text = "LV " + PlayerProfile.Instance.Level;
            UIKit.SetBarValue(_topXpFill, PlayerProfile.Instance.LevelProgress);
            _topCredits.text = d.credits + " CR";
            _topGems.text = d.gems + " G";
            if (_lootBadge != null)
            {
                int cnt = d.lootBoxes.Count;
                _lootBadge.transform.parent.gameObject.SetActive(cnt > 0);
                _lootBadge.text = cnt.ToString();
            }
        }

        private void HandleMatchEnded(MatchSummaryData summary)
        {
            ShowScreen(AppScreen.Summary);
        }

        private void HandleRemoteMatchStart(GameMode mode)
        {
            if (CurrentScreen == AppScreen.Lobby)
            {
                var arena = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data.settings.preferredArena : ArenaMode.VirtualArena;
                StartMatchFromUI(mode, arena);
            }
        }

        private void Update()
        {
            if (_toastObj != null && _toastObj.activeSelf && Time.unscaledTime >= _toastHideAt)
                _toastObj.SetActive(false);
        }
    }
}
