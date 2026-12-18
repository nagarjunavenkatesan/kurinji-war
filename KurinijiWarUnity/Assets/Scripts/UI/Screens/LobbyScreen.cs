using KurinijiWar.Core;
using KurinijiWar.Gameplay;
using KurinijiWar.Networking;
using UnityEngine;
using UnityEngine.UI;

namespace KurinijiWar.UI.Screens
{
    /// <summary>
    /// Private Room Lobby using 4-letter room codes over Kuriniji War's hostless P2P LAN Mesh.
    /// Matches Light Wars AR's room code flow while adding zero-server mesh discovery.
    /// </summary>
    public static class LobbyScreen
    {
        private static InputField _codeInput;
        private static Text _roomCodeBig, _statusText, _modeLabel;
        private static Transform _slotsContainer;
        private static GameMode _lobbyMode = GameMode.FreeForAll;
        private static UIManager _ui;

        public static GameObject Build(Transform parent, UIManager ui)
        {
            _ui = ui;
            Image bg = UIKit.CreatePanel("LobbyScreen", parent, new Color(0.03f, 0.055f, 0.114f, 0.96f));
            RectTransform rt = bg.rectTransform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = new Vector2(0, 82);
            rt.offsetMax = new Vector2(0, -88);

            // Header
            Text title = UIKit.CreateText("Title", rt, "PRIVATE ROOM  //  P2P MESH LOBBY", 34, GameConfig.Emerald, TextAnchor.MiddleLeft, true);
            title.rectTransform.anchorMin = new Vector2(0.04f, 0.87f);
            title.rectTransform.anchorMax = new Vector2(0.75f, 0.97f);
            title.rectTransform.offsetMin = Vector2.zero;
            title.rectTransform.offsetMax = Vector2.zero;

            Button back = UIKit.CreateButton("Back", rt, "← BACK", GameConfig.PanelSlate, GameConfig.TextPrimary, GameConfig.BorderSubtle, 20, () =>
            {
                P2PMeshTransport.Instance?.LeaveRoom();
                ui.ShowScreen(AppScreen.Home);
            });
            back.GetComponent<RectTransform>().anchorMin = new Vector2(0.84f, 0.88f);
            back.GetComponent<RectTransform>().anchorMax = new Vector2(0.96f, 0.96f);
            back.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            back.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            // Left panel: Create / Join 4-letter Room Code
            Image left = UIKit.CreatePanel("CodeCard", rt, GameConfig.PanelSlate, GameConfig.Emerald, 2f);
            left.rectTransform.anchorMin = new Vector2(0.04f, 0.06f);
            left.rectTransform.anchorMax = new Vector2(0.42f, 0.83f);
            left.rectTransform.offsetMin = Vector2.zero;
            left.rectTransform.offsetMax = Vector2.zero;

            Text codeLbl = UIKit.CreateText("CodeLbl", left.transform, "ACTIVE 4-LETTER ROOM CODE", 20, GameConfig.TextMuted, TextAnchor.MiddleCenter, true);
            codeLbl.rectTransform.anchorMin = new Vector2(0, 0.86f);
            codeLbl.rectTransform.anchorMax = new Vector2(1, 0.96f);
            codeLbl.rectTransform.offsetMin = Vector2.zero;
            codeLbl.rectTransform.offsetMax = Vector2.zero;

            Image codeBox = UIKit.CreatePanel("CodeBox", left.transform, GameConfig.BgNavy, GameConfig.Cyan, 2f);
            codeBox.rectTransform.anchorMin = new Vector2(0.10f, 0.68f);
            codeBox.rectTransform.anchorMax = new Vector2(0.90f, 0.85f);
            codeBox.rectTransform.offsetMin = Vector2.zero;
            codeBox.rectTransform.offsetMax = Vector2.zero;

            _roomCodeBig = UIKit.CreateText("CodeBig", codeBox.transform, "----", 58, GameConfig.Cyan, TextAnchor.MiddleCenter, true);
            UIKit.Stretch(_roomCodeBig.rectTransform);

            Button createBtn = UIKit.CreateButton("CreateBtn", left.transform, "+ HOST NEW ROOM", new Color(0.05f, 0.25f, 0.20f, 1f), GameConfig.Emerald, GameConfig.Emerald, 22, () =>
            {
                string code = GameConfig.GenerateRoomCode();
                bool ok = P2PMeshTransport.Instance != null && P2PMeshTransport.Instance.JoinRoom(code);
                ui.ShowToast(ok ? $"ROOM {code} CREATED • WAITING FOR LAN PEERS" : "Could not bind UDP socket", ok ? GameConfig.Emerald : GameConfig.Danger);
                Refresh();
            });
            createBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0.08f, 0.52f);
            createBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0.92f, 0.63f);
            createBtn.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            createBtn.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            _codeInput = UIKit.CreateInput("JoinInput", left.transform, "ENTER 4-LETTER CODE...", 4, 28);
            _codeInput.GetComponent<RectTransform>().anchorMin = new Vector2(0.08f, 0.36f);
            _codeInput.GetComponent<RectTransform>().anchorMax = new Vector2(0.62f, 0.47f);
            _codeInput.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            _codeInput.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            Button joinBtn = UIKit.CreateButton("JoinBtn", left.transform, "JOIN", GameConfig.Cyan, GameConfig.BgNavy, Color.white, 22, () =>
            {
                string code = GameConfig.SanitizeRoomCode(_codeInput.text);
                if (code.Length != 4)
                {
                    ui.ShowToast("Enter a valid 4-letter room code (e.g. K7Q2)", GameConfig.Gold);
                    return;
                }
                bool ok = P2PMeshTransport.Instance != null && P2PMeshTransport.Instance.JoinRoom(code);
                ui.ShowToast(ok ? $"JOINED ENCRYPTED MESH ROOM {code}" : "Mesh join failed", ok ? GameConfig.Cyan : GameConfig.Danger);
                Refresh();
            });
            joinBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0.65f, 0.36f);
            joinBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0.92f, 0.47f);
            joinBtn.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            joinBtn.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            _modeLabel = UIKit.CreateText("ModeLbl", left.transform, "MODE: FREE-FOR-ALL (MAX 4)", 20, GameConfig.Gold, TextAnchor.MiddleCenter, true);
            _modeLabel.rectTransform.anchorMin = new Vector2(0.06f, 0.22f);
            _modeLabel.rectTransform.anchorMax = new Vector2(0.94f, 0.31f);
            _modeLabel.rectTransform.offsetMin = Vector2.zero;
            _modeLabel.rectTransform.offsetMax = Vector2.zero;

            Button ffaBtn = UIKit.CreateButton("BtnFFA", left.transform, "FFA (4)", GameConfig.PanelLight, GameConfig.Gold, GameConfig.Gold, 19, () =>
            {
                _lobbyMode = GameMode.FreeForAll;
                Refresh();
            });
            ffaBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0.08f, 0.11f);
            ffaBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0.48f, 0.21f);
            ffaBtn.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            ffaBtn.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            Button teamBtn = UIKit.CreateButton("BtnTeam", left.transform, "TEAM 3v3 (6)", GameConfig.PanelLight, GameConfig.Orange, GameConfig.Orange, 19, () =>
            {
                _lobbyMode = GameMode.TeamBattle;
                Refresh();
            });
            teamBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0.52f, 0.11f);
            teamBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0.92f, 0.21f);
            teamBtn.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            teamBtn.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            _statusText = UIKit.CreateText("Status", left.transform, "Hostless UDP Mesh: 239.255.77.88:42421", 17, GameConfig.TextMuted, TextAnchor.MiddleCenter);
            _statusText.rectTransform.anchorMin = new Vector2(0.04f, 0.02f);
            _statusText.rectTransform.anchorMax = new Vector2(0.96f, 0.09f);
            _statusText.rectTransform.offsetMin = Vector2.zero;
            _statusText.rectTransform.offsetMax = Vector2.zero;

            // Right panel: Connected Squad / Peer Roster + Launch
            Image right = UIKit.CreatePanel("RosterCard", rt, GameConfig.PanelSlate, GameConfig.BorderSubtle, 2f);
            right.rectTransform.anchorMin = new Vector2(0.45f, 0.06f);
            right.rectTransform.anchorMax = new Vector2(0.96f, 0.83f);
            right.rectTransform.offsetMin = Vector2.zero;
            right.rectTransform.offsetMax = Vector2.zero;

            Text rTitle = UIKit.CreateText("RTitle", right.transform, "ROOM OPERATORS (BOTS AUTO-FILL EMPTY SLOTS)", 20, GameConfig.Cyan, TextAnchor.MiddleLeft, true);
            rTitle.rectTransform.anchorMin = new Vector2(0.04f, 0.88f);
            rTitle.rectTransform.anchorMax = new Vector2(0.96f, 0.96f);
            rTitle.rectTransform.offsetMin = Vector2.zero;
            rTitle.rectTransform.offsetMax = Vector2.zero;

            _slotsContainer = UIKit.CreateRect("Slots", right.transform, new Vector2(0.04f, 0.20f), new Vector2(0.96f, 0.86f), Vector2.zero, Vector2.zero);

            Button readyBtn = UIKit.CreateButton("ReadyBtn", right.transform, "TOGGLE READY", GameConfig.PanelLight, GameConfig.Cyan, GameConfig.Cyan, 22, () =>
            {
                if (P2PMeshTransport.Instance != null) P2PMeshTransport.Instance.LocalReady = !P2PMeshTransport.Instance.LocalReady;
                Refresh();
            });
            readyBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0.04f, 0.05f);
            readyBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0.40f, 0.16f);
            readyBtn.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            readyBtn.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            Button launchBtn = UIKit.CreateButton("LaunchBtn", right.transform, "▶ LAUNCH MATCH", GameConfig.Gold, GameConfig.BgNavy, Color.white, 26, () =>
            {
                P2PMeshTransport.Instance?.BroadcastMatchStart(_lobbyMode);
                var arena = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data.settings.preferredArena : ArenaMode.VirtualArena;
                ui.StartMatchFromUI(_lobbyMode, arena);
            });
            launchBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0.44f, 0.05f);
            launchBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0.96f, 0.16f);
            launchBtn.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            launchBtn.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            if (P2PMeshTransport.Instance != null)
                P2PMeshTransport.Instance.OnPeersChanged += Refresh;

            return bg.gameObject;
        }

        public static void Refresh()
        {
            if (_slotsContainer == null) return;
            var mesh = P2PMeshTransport.Instance;
            bool connected = mesh != null && mesh.IsConnected;
            _roomCodeBig.text = connected ? mesh.RoomCode : "----";
            _modeLabel.text = _lobbyMode == GameMode.TeamBattle ? "MODE: TEAM BATTLE 3v3 (MAX 6)" : "MODE: FREE-FOR-ALL (MAX 4)";
            _statusText.text = connected
                ? $"ENCRYPTED MESH ONLINE  •  {mesh.PeerCount + 1} PLAYER(S) IN {mesh.RoomCode}"
                : "Hostless UDP Mesh: 239.255.77.88:42421  (AES-256 + HMAC)";

            UIKit.ClearChildren(_slotsContainer);

            int maxSlots = _lobbyMode == GameMode.TeamBattle ? 6 : 4;
            int idx = 0;

            // Local player slot
            var prof = PlayerProfile.Instance;
            AddSlot(idx++, prof != null ? prof.Data.callsign + " (YOU)" : "YOU",
                prof != null ? prof.PlayerColor : GameConfig.Cyan,
                prof != null ? prof.Data.equippedWeapon.ToString().ToUpperInvariant() : "RIFLE",
                mesh != null && mesh.LocalReady ? "READY" : "ONLINE", GameConfig.Emerald);

            // Connected mesh peers
            if (mesh != null)
            {
                foreach (var kv in mesh.Peers)
                {
                    if (idx >= maxSlots) break;
                    var p = kv.Value;
                    AddSlot(idx++, p.name, GameConfig.Hex(string.IsNullOrEmpty(p.colorHex) ? "#FF6A3D" : p.colorHex),
                        (p.weapon ?? "BLASTER").ToUpperInvariant(), p.ready ? "READY" : "LAN PEER", GameConfig.Cyan);
                }
            }

            // Remaining bot fill slots
            while (idx < maxSlots)
            {
                AddSlot(idx, $"AI BOT — {GameConfig.BotNames[idx % GameConfig.BotNames.Length]}", GameConfig.TextMuted, "AUTO-FILL", "BOT", GameConfig.BorderSubtle);
                idx++;
            }
        }

        private static void AddSlot(int index, string name, Color accent, string weapon, string badge, Color badgeColor)
        {
            float h = 1f / 6f;
            Image row = UIKit.CreatePanel("Slot_" + index, _slotsContainer, GameConfig.BgNavy, accent, 1.4f);
            row.rectTransform.anchorMin = new Vector2(0, 1f - (index + 1) * h);
            row.rectTransform.anchorMax = new Vector2(1, 1f - index * h);
            row.rectTransform.offsetMin = new Vector2(0, 5);
            row.rectTransform.offsetMax = new Vector2(0, -5);

            Image dot = UIKit.CreatePanel("Dot", row.transform, accent);
            dot.rectTransform.anchorMin = new Vector2(0, 0.5f);
            dot.rectTransform.anchorMax = new Vector2(0, 0.5f);
            dot.rectTransform.anchoredPosition = new Vector2(28, 0);
            dot.rectTransform.sizeDelta = new Vector2(18, 18);

            Text nt = UIKit.CreateText("Name", row.transform, name, 22, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true);
            nt.rectTransform.anchorMin = new Vector2(0, 0);
            nt.rectTransform.anchorMax = new Vector2(0.55f, 1);
            nt.rectTransform.offsetMin = new Vector2(56, 0);
            nt.rectTransform.offsetMax = Vector2.zero;

            Text wt = UIKit.CreateText("Weapon", row.transform, weapon, 18, GameConfig.TextMuted, TextAnchor.MiddleCenter);
            wt.rectTransform.anchorMin = new Vector2(0.55f, 0);
            wt.rectTransform.anchorMax = new Vector2(0.78f, 1);
            wt.rectTransform.offsetMin = Vector2.zero;
            wt.rectTransform.offsetMax = Vector2.zero;

            Text bt = UIKit.CreateText("Badge", row.transform, badge, 18, badgeColor, TextAnchor.MiddleCenter, true);
            bt.rectTransform.anchorMin = new Vector2(0.78f, 0);
            bt.rectTransform.anchorMax = new Vector2(0.98f, 1);
            bt.rectTransform.offsetMin = Vector2.zero;
            bt.rectTransform.offsetMax = Vector2.zero;
        }
    }
}
