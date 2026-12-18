using KurinijiWar.AR;
using KurinijiWar.Core;
using KurinijiWar.Gameplay;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace KurinijiWar.UI
{
    /// <summary>
    /// Sci-fi AR Viewfinder Gameplay HUD inspired by Light Wars AR:
    /// Dynamic reticle + target lock bracket + hitmarker X, top timer/score/Boss HP,
    /// HP/Shield bars, virtual movement joystick, circular FIRE trigger, ADS, Reload/Vent,
    /// blaster heat bar, 2 active Power-Up buttons (Cooldown / Flashbang / Shield),
    /// quick-switch weapon pills, flashbang whiteout, damage vignette, killfeed & pause menu.
    /// </summary>
    public class MatchHUD : MonoBehaviour
    {
        private GameObject _root;
        private Text _timerText, _scoreText, _ammoText, _heatText, _waveText, _countdownText, _feedText;
        private Text _p1Label, _p2Label, _p1Qty, _p2Qty, _bossName;
        private Image _hpFill, _shieldFill, _heatFill, _bossBarBg, _bossBarFill;
        private Image _hitmarker, _dmgVignette, _flashOverlay, _reticleDot, _reticleRing;
        private Image _p1Cd, _p2Cd;
        private GameObject _pauseOverlay, _respawnOverlay;
        private Text _respawnText;
        private RectTransform _joyKnob;
        private Vector2 _joyCenter;

        private float _hitMarkerAlpha;
        private float _dmgAlpha;
        private float _flashAlpha;
        private float _countdownHideAt;
        private UIManager _ui;

        public void Initialize(Transform parent, UIManager ui)
        {
            _ui = ui;
            _root = UIKit.CreateRect("MatchHUD", parent, Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero).gameObject;

            // Touch-drag aim surface covering upper/center arena behind buttons
            Image aimPad = UIKit.CreatePanel("AimDragSurface", _root.transform, new Color(0, 0, 0, 0.004f));
            UIKit.Stretch(aimPad.rectTransform);
            UIKit.AddDragEvent(aimPad.gameObject, d =>
            {
                if (ARCameraController.Instance != null)
                    ARCameraController.Instance.TouchLookDelta += d;
            });

            // Damage vignette & Flashbang whiteout overlays
            _dmgVignette = UIKit.CreatePanel("DamageVignette", _root.transform, new Color(1f, 0.1f, 0.2f, 0f));
            _dmgVignette.raycastTarget = false;
            UIKit.Stretch(_dmgVignette.rectTransform);

            _flashOverlay = UIKit.CreatePanel("FlashOverlay", _root.transform, new Color(1f, 1f, 0.94f, 0f));
            _flashOverlay.raycastTarget = false;
            UIKit.Stretch(_flashOverlay.rectTransform);

            // Dynamic Center Reticle + Hitmarker X
            RectTransform ret = UIKit.CreateRect("Reticle", _root.transform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
            _reticleRing = UIKit.CreatePanel("RetRing", ret, new Color(0, 0, 0, 0), GameConfig.Cyan, 2.2f);
            _reticleRing.raycastTarget = false;
            _reticleRing.rectTransform.sizeDelta = new Vector2(54, 54);

            _reticleDot = UIKit.CreatePanel("RetDot", ret, GameConfig.Cyan);
            _reticleDot.raycastTarget = false;
            _reticleDot.rectTransform.sizeDelta = new Vector2(8, 8);

            _hitmarker = UIKit.CreatePanel("HitMarker", ret, new Color(1, 1, 1, 0));
            _hitmarker.raycastTarget = false;
            _hitmarker.rectTransform.sizeDelta = new Vector2(36, 36);
            _hitmarker.rectTransform.localEulerAngles = new Vector3(0, 0, 45);
            Outline hmo = _hitmarker.gameObject.AddComponent<Outline>();
            hmo.effectColor = new Color(1, 1, 1, 0);

            // Top HUD Strip: Score | Timer | Pause
            Image topBox = UIKit.CreatePanel("TopStrip", _root.transform, new Color(0.03f, 0.055f, 0.114f, 0.80f), GameConfig.Cyan, 1.4f);
            topBox.rectTransform.anchorMin = new Vector2(0.5f, 1);
            topBox.rectTransform.anchorMax = new Vector2(0.5f, 1);
            topBox.rectTransform.anchoredPosition = new Vector2(0, -48);
            topBox.rectTransform.sizeDelta = new Vector2(560, 68);

            _scoreText = UIKit.CreateText("ScoreTxt", topBox.transform, "0  —  0", 28, GameConfig.TextPrimary, TextAnchor.MiddleCenter, true);
            _scoreText.rectTransform.anchorMin = new Vector2(0, 0);
            _scoreText.rectTransform.anchorMax = new Vector2(0.60f, 1);
            _scoreText.rectTransform.offsetMin = Vector2.zero;
            _scoreText.rectTransform.offsetMax = Vector2.zero;

            _timerText = UIKit.CreateText("TimerTxt", topBox.transform, "3:00", 28, GameConfig.Gold, TextAnchor.MiddleCenter, true);
            _timerText.rectTransform.anchorMin = new Vector2(0.60f, 0);
            _timerText.rectTransform.anchorMax = new Vector2(1, 1);
            _timerText.rectTransform.offsetMin = Vector2.zero;
            _timerText.rectTransform.offsetMax = Vector2.zero;

            _waveText = UIKit.CreateText("WaveTxt", _root.transform, "", 20, GameConfig.Cyan, TextAnchor.MiddleCenter, true);
            _waveText.rectTransform.anchorMin = new Vector2(0.5f, 1);
            _waveText.rectTransform.anchorMax = new Vector2(0.5f, 1);
            _waveText.rectTransform.anchoredPosition = new Vector2(0, -104);
            _waveText.rectTransform.sizeDelta = new Vector2(400, 32);

            // Boss HP bar
            _bossBarBg = UIKit.CreateBar("BossBar", _root.transform, GameConfig.BgNavy, GameConfig.Danger, out _bossBarFill);
            _bossBarBg.rectTransform.anchorMin = new Vector2(0.30f, 1);
            _bossBarBg.rectTransform.anchorMax = new Vector2(0.70f, 1);
            _bossBarBg.rectTransform.anchoredPosition = new Vector2(0, -142);
            _bossBarBg.rectTransform.sizeDelta = new Vector2(0, 22);
            _bossName = UIKit.CreateText("BossName", _bossBarBg.transform, "APEX MOTHERSHIP", 15, Color.white, TextAnchor.MiddleCenter, true);
            UIKit.Stretch(_bossName.rectTransform);
            _bossBarBg.gameObject.SetActive(false);

            // Top-left Pause & Recenter buttons
            Button pauseBtn = UIKit.CreateButton("PauseBtn", _root.transform, "❚❚", new Color(0.04f, 0.08f, 0.16f, 0.85f), GameConfig.TextPrimary, GameConfig.BorderSubtle, 24, () =>
            {
                bool p = MatchManager.Instance != null && !MatchManager.Instance.IsPaused;
                MatchManager.Instance?.SetPaused(p);
                _pauseOverlay.SetActive(p);
            });
            pauseBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0, 1);
            pauseBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0, 1);
            pauseBtn.GetComponent<RectTransform>().anchoredPosition = new Vector2(56, -48);
            pauseBtn.GetComponent<RectTransform>().sizeDelta = new Vector2(68, 56);

            Button recenterBtn = UIKit.CreateButton("RecenterBtn", _root.transform, "⌖", new Color(0.04f, 0.08f, 0.16f, 0.85f), GameConfig.Cyan, GameConfig.Cyan, 26, () =>
            {
                ARCameraController.Instance?.RecenterGyro();
                _ui.ShowToast("AR VIEW RECENTERED", GameConfig.Cyan);
            });
            recenterBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0, 1);
            recenterBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0, 1);
            recenterBtn.GetComponent<RectTransform>().anchoredPosition = new Vector2(138, -48);
            recenterBtn.GetComponent<RectTransform>().sizeDelta = new Vector2(68, 56);

            // Top-right Killfeed toast stack
            _feedText = UIKit.CreateText("KillFeed", _root.transform, "", 19, GameConfig.TextPrimary, TextAnchor.UpperRight, false, true);
            _feedText.rectTransform.anchorMin = new Vector2(0.64f, 1);
            _feedText.rectTransform.anchorMax = new Vector2(0.98f, 1);
            _feedText.rectTransform.offsetMin = new Vector2(0, -180);
            _feedText.rectTransform.offsetMax = new Vector2(0, -24);

            // Bottom-left: HP + Shield + Virtual Joystick
            Image vitals = UIKit.CreatePanel("Vitals", _root.transform, new Color(0.03f, 0.055f, 0.114f, 0.78f), GameConfig.BorderSubtle, 1.4f);
            vitals.rectTransform.anchorMin = new Vector2(0, 0);
            vitals.rectTransform.anchorMax = new Vector2(0, 0);
            vitals.rectTransform.anchoredPosition = new Vector2(175, 290);
            vitals.rectTransform.sizeDelta = new Vector2(290, 74);

            Image hpBar = UIKit.CreateBar("HPBar", vitals.transform, GameConfig.BgNavy, GameConfig.Emerald, out _hpFill);
            hpBar.rectTransform.anchorMin = new Vector2(0.06f, 0.16f);
            hpBar.rectTransform.anchorMax = new Vector2(0.94f, 0.46f);
            hpBar.rectTransform.offsetMin = Vector2.zero;
            hpBar.rectTransform.offsetMax = Vector2.zero;

            Image shBar = UIKit.CreateBar("SHBar", vitals.transform, GameConfig.BgNavy, GameConfig.Cyan, out _shieldFill);
            shBar.rectTransform.anchorMin = new Vector2(0.06f, 0.56f);
            shBar.rectTransform.anchorMax = new Vector2(0.94f, 0.84f);
            shBar.rectTransform.offsetMin = Vector2.zero;
            shBar.rectTransform.offsetMax = Vector2.zero;

            BuildJoystick(_root.transform);

            // Bottom-center: Quick-switch weapons strip
            RectTransform qstrip = UIKit.CreateRect("WeaponStrip", _root.transform, new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(-340, 18), new Vector2(340, 68));
            for (int i = 0; i < GameConfig.Weapons.Length; i++)
            {
                var spec = GameConfig.Weapons[i];
                Button wb = UIKit.CreateButton("QS_" + spec.code, qstrip, spec.code.ToUpperInvariant(), new Color(0.04f, 0.08f, 0.16f, 0.86f), spec.accent, spec.accent, 14, () =>
                {
                    if (PlayerProfile.Instance != null && PlayerProfile.Instance.IsWeaponUnlocked(spec.id))
                        CombatController.Instance?.EquipWeapon(spec.id);
                    else
                        _ui.ShowToast($"Unlock {spec.displayName} in Loadout!", GameConfig.Gold);
                });
                RectTransform wrt = wb.GetComponent<RectTransform>();
                float w = 1f / GameConfig.Weapons.Length;
                wrt.anchorMin = new Vector2(i * w, 0);
                wrt.anchorMax = new Vector2((i + 1) * w, 1);
                wrt.offsetMin = new Vector2(3, 0);
                wrt.offsetMax = new Vector2(-3, 0);
            }

            // Bottom-right: Heat/Ammo card + FIRE + ADS + RELOAD + 2 Power-Up Buttons
            Image ammoBox = UIKit.CreatePanel("AmmoCard", _root.transform, new Color(0.03f, 0.055f, 0.114f, 0.82f), GameConfig.Cyan, 1.5f);
            ammoBox.rectTransform.anchorMin = new Vector2(1, 0);
            ammoBox.rectTransform.anchorMax = new Vector2(1, 0);
            ammoBox.rectTransform.anchoredPosition = new Vector2(-175, 290);
            ammoBox.rectTransform.sizeDelta = new Vector2(290, 88);

            _ammoText = UIKit.CreateText("AmmoTxt", ammoBox.transform, "30 / 30", 30, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true);
            _ammoText.rectTransform.anchorMin = new Vector2(0.06f, 0.44f);
            _ammoText.rectTransform.anchorMax = new Vector2(0.65f, 0.96f);
            _ammoText.rectTransform.offsetMin = Vector2.zero;
            _ammoText.rectTransform.offsetMax = Vector2.zero;

            _heatText = UIKit.CreateText("HeatTxt", ammoBox.transform, "HEAT 0%", 16, GameConfig.Cyan, TextAnchor.MiddleRight, true);
            _heatText.rectTransform.anchorMin = new Vector2(0.55f, 0.44f);
            _heatText.rectTransform.anchorMax = new Vector2(0.94f, 0.96f);
            _heatText.rectTransform.offsetMin = Vector2.zero;
            _heatText.rectTransform.offsetMax = Vector2.zero;

            Image hTrack = UIKit.CreateBar("HeatBar", ammoBox.transform, GameConfig.BgNavy, GameConfig.Orange, out _heatFill);
            hTrack.rectTransform.anchorMin = new Vector2(0.06f, 0.16f);
            hTrack.rectTransform.anchorMax = new Vector2(0.94f, 0.40f);
            hTrack.rectTransform.offsetMin = Vector2.zero;
            hTrack.rectTransform.offsetMax = Vector2.zero;

            // Big Circular-feel FIRE trigger
            Image firePad = UIKit.CreatePanel("FIRE_BTN", _root.transform, new Color(0.92f, 0.25f, 0.16f, 0.88f), Color.white, 3f);
            firePad.rectTransform.anchorMin = new Vector2(1, 0);
            firePad.rectTransform.anchorMax = new Vector2(1, 0);
            firePad.rectTransform.anchoredPosition = new Vector2(-128, 134);
            firePad.rectTransform.sizeDelta = new Vector2(174, 174);
            Text ft = UIKit.CreateText("FT", firePad.transform, "FIRE", 32, Color.white, TextAnchor.MiddleCenter, true);
            UIKit.Stretch(ft.rectTransform);
            UIKit.AddPressHoldEvents(firePad.gameObject,
                () => { if (CombatController.Instance != null) { CombatController.Instance.IsFiringHeld = true; CombatController.Instance.TriggerSingleShot(); } },
                () => { if (CombatController.Instance != null) CombatController.Instance.IsFiringHeld = false; });

            Button adsBtn = UIKit.CreateButton("ADS_BTN", _root.transform, "SCOPE", new Color(0.05f, 0.12f, 0.24f, 0.86f), GameConfig.Cyan, GameConfig.Cyan, 19, () => CombatController.Instance?.ToggleAds());
            adsBtn.GetComponent<RectTransform>().anchorMin = new Vector2(1, 0);
            adsBtn.GetComponent<RectTransform>().anchorMax = new Vector2(1, 0);
            adsBtn.GetComponent<RectTransform>().anchoredPosition = new Vector2(-286, 178);
            adsBtn.GetComponent<RectTransform>().sizeDelta = new Vector2(108, 72);

            Button relBtn = UIKit.CreateButton("REL_BTN", _root.transform, "VENT [R]", new Color(0.05f, 0.12f, 0.24f, 0.86f), GameConfig.Gold, GameConfig.Gold, 16, () => CombatController.Instance?.TriggerReload());
            relBtn.GetComponent<RectTransform>().anchorMin = new Vector2(1, 0);
            relBtn.GetComponent<RectTransform>().anchorMax = new Vector2(1, 0);
            relBtn.GetComponent<RectTransform>().anchoredPosition = new Vector2(-286, 94);
            relBtn.GetComponent<RectTransform>().sizeDelta = new Vector2(108, 72);

            // Power-up Slot 1 & Slot 2 buttons
            BuildPowerUpButton(1, new Vector2(-416, 178), out _p1Label, out _p1Qty, out _p1Cd);
            BuildPowerUpButton(2, new Vector2(-416, 94), out _p2Label, out _p2Qty, out _p2Cd);

            // Countdown text
            _countdownText = UIKit.CreateText("Countdown", _root.transform, "", 128, GameConfig.Gold, TextAnchor.MiddleCenter, true);
            UIKit.Stretch(_countdownText.rectTransform);
            _countdownText.gameObject.SetActive(false);

            // Respawn overlay
            Image ro = UIKit.CreatePanel("Respawn", _root.transform, new Color(0.18f, 0.02f, 0.06f, 0.65f));
            UIKit.Stretch(ro.rectTransform);
            _respawnText = UIKit.CreateText("RT", ro.transform, "TAGGED! RESPAWNING...", 48, GameConfig.Danger, TextAnchor.MiddleCenter, true);
            UIKit.Stretch(_respawnText.rectTransform);
            _respawnOverlay = ro.gameObject;
            _respawnOverlay.SetActive(false);

            BuildPauseOverlay();

            // Subscribe events
            if (CombatController.Instance != null)
            {
                CombatController.Instance.OnHitFeedback += ev => { _hitMarkerAlpha = ev.isKill ? 1.4f : 1.0f; _hitmarker.color = ev.isHeadshot || ev.isKill ? GameConfig.Gold : Color.white; };
                CombatController.Instance.OnPlayerDamaged += _ => _dmgAlpha = 0.62f;
                CombatController.Instance.OnFlashBlindTriggered += dur => _flashAlpha = 0.72f;
            }
            if (MatchManager.Instance != null)
            {
                MatchManager.Instance.OnCountdownTick += txt =>
                {
                    _countdownText.text = txt;
                    _countdownText.gameObject.SetActive(true);
                    _countdownHideAt = Time.unscaledTime + 0.9f;
                };
            }
        }

        private void BuildPowerUpButton(int slot, Vector2 anchoredPos, out Text label, out Text qty, out Image cdOverlay)
        {
            Button b = UIKit.CreateButton("PU_" + slot, _root.transform, "", new Color(0.06f, 0.14f, 0.25f, 0.92f), GameConfig.Cyan, GameConfig.Cyan, 16, () =>
            {
                bool ok = CombatController.Instance != null && CombatController.Instance.ActivatePowerUpSlot(slot);
                if (!ok) _ui.ShowToast("Power-up cooling down or out of charges!", GameConfig.Gold);
            });
            RectTransform rt = b.GetComponent<RectTransform>();
            rt.anchorMin = new Vector2(1, 0);
            rt.anchorMax = new Vector2(1, 0);
            rt.anchoredPosition = anchoredPos;
            rt.sizeDelta = new Vector2(118, 72);

            label = UIKit.CreateText("L", rt, slot == 1 ? "COOL" : "FLASH", 17, GameConfig.Cyan, TextAnchor.MiddleCenter, true);
            label.rectTransform.anchorMin = new Vector2(0, 0.42f);
            label.rectTransform.anchorMax = new Vector2(1, 0.95f);
            label.rectTransform.offsetMin = Vector2.zero;
            label.rectTransform.offsetMax = Vector2.zero;

            qty = UIKit.CreateText("Q", rt, "x5", 15, GameConfig.TextPrimary, TextAnchor.MiddleCenter, false, true);
            qty.rectTransform.anchorMin = new Vector2(0, 0.06f);
            qty.rectTransform.anchorMax = new Vector2(1, 0.45f);
            qty.rectTransform.offsetMin = Vector2.zero;
            qty.rectTransform.offsetMax = Vector2.zero;

            cdOverlay = UIKit.CreatePanel("CD", rt, new Color(0, 0, 0, 0.65f));
            cdOverlay.raycastTarget = false;
            UIKit.Stretch(cdOverlay.rectTransform);
            cdOverlay.rectTransform.anchorMax = new Vector2(1, 0);
        }

        private void BuildJoystick(Transform parent)
        {
            Image pad = UIKit.CreatePanel("JoystickBase", parent, new Color(0.05f, 0.12f, 0.22f, 0.55f), GameConfig.Cyan, 2f);
            RectTransform prt = pad.rectTransform;
            prt.anchorMin = new Vector2(0, 0);
            prt.anchorMax = new Vector2(0, 0);
            prt.anchoredPosition = new Vector2(150, 134);
            prt.sizeDelta = new Vector2(174, 174);

            Image knob = UIKit.CreatePanel("Knob", prt, new Color(0f, 0.9f, 1f, 0.85f), Color.white, 2f);
            _joyKnob = knob.rectTransform;
            _joyKnob.sizeDelta = new Vector2(64, 64);

            EventTrigger et = pad.gameObject.AddComponent<EventTrigger>();
            var drag = new EventTrigger.Entry { eventID = EventTriggerType.Drag };
            drag.callback.AddListener(data =>
            {
                if (data is PointerEventData ped && RectTransformUtility.ScreenPointToLocalPointInRectangle(prt, ped.position, null, out Vector2 lp))
                {
                    Vector2 clamped = Vector2.ClampMagnitude(lp, 62f);
                    _joyKnob.anchoredPosition = clamped;
                    if (ARCameraController.Instance != null)
                        ARCameraController.Instance.VirtualMoveInput = clamped / 62f;
                }
            });
            et.triggers.Add(drag);

            var up = new EventTrigger.Entry { eventID = EventTriggerType.PointerUp };
            up.callback.AddListener(_ =>
            {
                _joyKnob.anchoredPosition = Vector2.zero;
                if (ARCameraController.Instance != null) ARCameraController.Instance.VirtualMoveInput = Vector2.zero;
            });
            et.triggers.Add(up);
        }

        private void BuildPauseOverlay()
        {
            Image p = UIKit.CreatePanel("PauseOverlay", _root.transform, new Color(0.02f, 0.04f, 0.09f, 0.86f));
            UIKit.Stretch(p.rectTransform);

            Image card = UIKit.CreatePanel("PCard", p.transform, GameConfig.PanelSlate, GameConfig.Cyan, 2f);
            card.rectTransform.anchorMin = new Vector2(0.32f, 0.28f);
            card.rectTransform.anchorMax = new Vector2(0.68f, 0.72f);
            card.rectTransform.offsetMin = Vector2.zero;
            card.rectTransform.offsetMax = Vector2.zero;

            Text t = UIKit.CreateText("T", card.transform, "MATCH PAUSED", 34, GameConfig.Cyan, TextAnchor.MiddleCenter, true);
            t.rectTransform.anchorMin = new Vector2(0, 0.70f);
            t.rectTransform.anchorMax = new Vector2(1, 0.94f);
            t.rectTransform.offsetMin = Vector2.zero;
            t.rectTransform.offsetMax = Vector2.zero;

            Button res = UIKit.CreateButton("Resume", card.transform, "RESUME", GameConfig.Cyan, GameConfig.BgNavy, Color.white, 24, () =>
            {
                MatchManager.Instance?.SetPaused(false);
                _pauseOverlay.SetActive(false);
            });
            res.GetComponent<RectTransform>().anchorMin = new Vector2(0.14f, 0.42f);
            res.GetComponent<RectTransform>().anchorMax = new Vector2(0.86f, 0.62f);
            res.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            res.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            Button leave = UIKit.CreateButton("Leave", card.transform, "LEAVE MATCH", new Color(0.32f, 0.08f, 0.12f, 1f), GameConfig.Danger, GameConfig.Danger, 22, () =>
            {
                _pauseOverlay.SetActive(false);
                MatchManager.Instance?.LeaveMatchToHome();
                _ui.ShowScreen(AppScreen.Home);
            });
            leave.GetComponent<RectTransform>().anchorMin = new Vector2(0.14f, 0.14f);
            leave.GetComponent<RectTransform>().anchorMax = new Vector2(0.86f, 0.34f);
            leave.GetComponent<RectTransform>().offsetMin = Vector2.zero;
            leave.GetComponent<RectTransform>().offsetMax = Vector2.zero;

            _pauseOverlay = p.gameObject;
            _pauseOverlay.SetActive(false);
        }

        public void SetVisible(bool visible)
        {
            if (_root != null) _root.SetActive(visible);
        }

        private void Update()
        {
            if (_root == null || !_root.activeSelf) return;
            var mm = MatchManager.Instance;
            var cc = CombatController.Instance;
            var prof = PlayerProfile.Instance;
            if (mm == null || cc == null) return;

            // Timer & Score
            if (mm.ActiveMode == GameMode.SoloDrones)
            {
                _scoreText.text = $"SCORE {mm.LocalScore}";
                _timerText.text = $"♥ {Mathf.Max(0, 3 - mm.LocalDeaths)}";
                _waveText.text = DroneWaveManager.Instance != null ? $"WAVE {DroneWaveManager.Instance.CurrentWave}  •  DRONES: {DroneWaveManager.Instance.DronesRemaining}" : "";
                var boss = DroneWaveManager.Instance?.ActiveBoss;
                _bossBarBg.gameObject.SetActive(boss != null && !boss.isDead);
                if (boss != null) UIKit.SetBarValue(_bossBarFill, boss.hp / boss.maxHp);
            }
            else if (mm.ActiveMode == GameMode.TeamBattle)
            {
                _scoreText.text = $"CYAN {mm.TeamAlphaScore} : {mm.TeamBravoScore} ORG";
                _timerText.text = FormatTime(mm.TimeRemaining);
                _waveText.text = "3v3 TEAM BATTLE  •  FIRST TO " + GameConfig.ScoreLimitTeam;
                _bossBarBg.gameObject.SetActive(false);
            }
            else
            {
                _scoreText.text = $"YOU {mm.LocalKills}  •  TOP {Mathf.Max(mm.LocalKills, mm.TopBotScore)}";
                _timerText.text = FormatTime(mm.TimeRemaining);
                _waveText.text = "FREE-FOR-ALL  •  FIRST TO " + GameConfig.ScoreLimitFFA;
                _bossBarBg.gameObject.SetActive(false);
            }

            // Vitals, Ammo & Heat
            UIKit.SetBarValue(_hpFill, cc.PlayerHp / cc.PlayerMaxHp);
            UIKit.SetBarValue(_shieldFill, cc.PlayerShield / cc.PlayerMaxShield);
            var w = GameConfig.GetWeapon(cc.ActiveWeapon);
            _ammoText.text = cc.IsReloading ? "VENTING..." : $"{cc.CurrentAmmo} / {w.magSize}";
            _heatText.text = cc.IsOverheated ? "OVERHEAT!" : $"HEAT {Mathf.RoundToInt(cc.HeatPercent)}%";
            _heatText.color = cc.IsOverheated ? GameConfig.Danger : (cc.HeatPercent > 70f ? GameConfig.Orange : GameConfig.Cyan);
            UIKit.SetBarValue(_heatFill, cc.HeatPercent / 100f);

            // Power-up labels & cooldown sweep
            if (prof != null)
            {
                var p1 = GameConfig.GetPowerUp(prof.Data.slot1PowerUp);
                var p2 = GameConfig.GetPowerUp(prof.Data.slot2PowerUp);
                _p1Label.text = p1.shortName + " [Q]";
                _p1Label.color = p1.color;
                _p1Qty.text = "x" + prof.GetPowerUpCharges(p1.id);
                _p2Label.text = p2.shortName + " [E]";
                _p2Label.color = p2.color;
                _p2Qty.text = "x" + prof.GetPowerUpCharges(p2.id);
                _p1Cd.rectTransform.anchorMax = new Vector2(1, cc.Slot1CooldownRatio);
                _p2Cd.rectTransform.anchorMax = new Vector2(1, cc.Slot2CooldownRatio);
            }

            // Target lock-on reticle feedback
            Color retCol = cc.TargetLocked ? GameConfig.Danger : GameConfig.Cyan;
            _reticleDot.color = retCol;
            _reticleRing.GetComponent<Outline>().effectColor = retCol;
            float sz = cc.TargetLocked ? 44f : (cc.IsAds ? 38f : 56f);
            _reticleRing.rectTransform.sizeDelta = Vector2.Lerp(_reticleRing.rectTransform.sizeDelta, new Vector2(sz, sz), Time.deltaTime * 14f);

            // Hitmarker, Damage & Flash fades
            _hitMarkerAlpha = Mathf.Max(0f, _hitMarkerAlpha - Time.deltaTime * 5f);
            var hmc = _hitmarker.color; hmc.a = Mathf.Clamp01(_hitMarkerAlpha); _hitmarker.color = hmc;
            _dmgAlpha = Mathf.Max(0f, _dmgAlpha - Time.deltaTime * 2.2f);
            _dmgVignette.color = new Color(1f, 0.1f, 0.18f, _dmgAlpha);
            _flashAlpha = Mathf.Max(0f, _flashAlpha - Time.deltaTime * 1.4f);
            _flashOverlay.color = new Color(1f, 1f, 0.94f, _flashAlpha);

            if (_countdownText.gameObject.activeSelf && Time.unscaledTime >= _countdownHideAt)
                _countdownText.gameObject.SetActive(false);

            _respawnOverlay.SetActive(cc.IsPlayerDead);
            if (cc.IsPlayerDead) _respawnText.text = $"TAGGED! RESPAWNING IN {Mathf.CeilToInt(cc.RespawnTimer)}...";

            // Killfeed text
            string feed = "";
            for (int i = 0; i < mm.Feed.Count; i++)
                feed += $"<color=#{ColorUtility.ToHtmlStringRGB(mm.Feed[i].color)}>{mm.Feed[i].text}</color>\n";
            _feedText.text = feed;
        }

        private static string FormatTime(float sec)
        {
            int s = Mathf.Max(0, Mathf.CeilToInt(sec));
            return $"{s / 60}:{s % 60:00}";
        }
    }
}
