using KurinijiWar.Core;
using UnityEngine;
using UnityEngine.UI;

namespace KurinijiWar.UI.Screens
{
    public static class PermissionsScreen
    {
        public static GameObject Build(Transform parent, System.Action onContinue)
        {
            Image bg = UIKit.CreatePanel("PermissionsScreen", parent, GameConfig.BgNavy);
            UIKit.Stretch(bg.rectTransform);

            Image card = UIKit.CreatePanel("Card", bg.transform, GameConfig.PanelSlate, GameConfig.Cyan, 2.5f);
            card.rectTransform.anchorMin = new Vector2(0.5f, 0.5f);
            card.rectTransform.anchorMax = new Vector2(0.5f, 0.5f);
            card.rectTransform.sizeDelta = new Vector2(960, 620);

            if (UIKit.AppIconSprite != null)
            {
                Image logo = new GameObject("Logo", typeof(RectTransform), typeof(Image)).GetComponent<Image>();
                logo.transform.SetParent(card.transform, false);
                logo.sprite = UIKit.AppIconSprite;
                logo.rectTransform.anchorMin = new Vector2(0.5f, 1);
                logo.rectTransform.anchorMax = new Vector2(0.5f, 1);
                logo.rectTransform.anchoredPosition = new Vector2(0, -88);
                logo.rectTransform.sizeDelta = new Vector2(110, 110);
            }

            Text title = UIKit.CreateText("Title", card.transform, GameConfig.AppName, 44, GameConfig.Cyan, TextAnchor.MiddleCenter, true);
            title.rectTransform.anchorMin = new Vector2(0, 1);
            title.rectTransform.anchorMax = new Vector2(1, 1);
            title.rectTransform.anchoredPosition = new Vector2(0, -172);
            title.rectTransform.sizeDelta = new Vector2(0, 56);

            Text sub = UIKit.CreateText("Sub", card.transform, "ENABLE AR SENSORS TO TRANSFORM YOUR SPACE INTO A LASER TAG ARENA", 20, GameConfig.TextMuted, TextAnchor.MiddleCenter);
            sub.rectTransform.anchorMin = new Vector2(0, 1);
            sub.rectTransform.anchorMax = new Vector2(1, 1);
            sub.rectTransform.anchoredPosition = new Vector2(0, -218);
            sub.rectTransform.sizeDelta = new Vector2(-80, 40);

            var items = new[]
            {
                ("CAMERA ACCESS", "Live AR passthrough viewfinder for targeting drones & opponents.", GameConfig.Cyan),
                ("MOTION SENSORS", "Gyroscope & spatial tracking for real-world 360° aiming.", GameConfig.Gold),
                ("NEARBY DEVICES", "Hostless P2P LAN mesh discovery using 4-letter room codes.", GameConfig.Emerald)
            };

            for (int i = 0; i < items.Length; i++)
            {
                Image row = UIKit.CreatePanel("Perm_" + i, card.transform, GameConfig.BgNavy, items[i].Item3, 1.5f);
                row.rectTransform.anchorMin = new Vector2(0.08f, 1);
                row.rectTransform.anchorMax = new Vector2(0.92f, 1);
                row.rectTransform.offsetMin = new Vector2(0, -330 - i * 76);
                row.rectTransform.offsetMax = new Vector2(0, -266 - i * 76);

                Text h = UIKit.CreateText("H", row.transform, items[i].Item1, 20, items[i].Item3, TextAnchor.MiddleLeft, true);
                h.rectTransform.anchorMin = new Vector2(0, 0.45f);
                h.rectTransform.anchorMax = new Vector2(1, 1);
                h.rectTransform.offsetMin = new Vector2(20, 0);
                h.rectTransform.offsetMax = new Vector2(-20, 0);

                Text d = UIKit.CreateText("D", row.transform, items[i].Item2, 18, GameConfig.TextMuted, TextAnchor.MiddleLeft);
                d.rectTransform.anchorMin = new Vector2(0, 0);
                d.rectTransform.anchorMax = new Vector2(1, 0.52f);
                d.rectTransform.offsetMin = new Vector2(20, 4);
                d.rectTransform.offsetMax = new Vector2(-20, 0);
            }

            Button goBtn = UIKit.CreateButton("GrantBtn", card.transform, "GRANT ACCESS & ENTER ARENA", GameConfig.Cyan, GameConfig.BgNavy, Color.white, 24, () => onContinue?.Invoke());
            goBtn.GetComponent<RectTransform>().anchorMin = new Vector2(0.18f, 0);
            goBtn.GetComponent<RectTransform>().anchorMax = new Vector2(0.82f, 0);
            goBtn.GetComponent<RectTransform>().offsetMin = new Vector2(0, 34);
            goBtn.GetComponent<RectTransform>().offsetMax = new Vector2(0, 102);

            return bg.gameObject;
        }
    }
}
