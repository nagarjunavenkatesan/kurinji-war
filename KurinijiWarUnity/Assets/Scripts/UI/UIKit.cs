using System;
using KurinijiWar.Core;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace KurinijiWar.UI
{
    /// <summary>
    /// Reusable sci-fi UI factory for Kuriniji War (Light Wars AR tactical aesthetic).
    /// </summary>
    public static class UIKit
    {
        public static Font DisplayFont;
        public static Font BodyFont;
        public static Font BodyBoldFont;
        public static Sprite AppIconSprite;
        public static Sprite SplashSprite;

        public static void LoadAssets()
        {
            if (DisplayFont == null) DisplayFont = Resources.Load<Font>("Fonts/Orbitron");
            if (BodyFont == null) BodyFont = Resources.Load<Font>("Fonts/Rajdhani-SemiBold");
            if (BodyBoldFont == null) BodyBoldFont = Resources.Load<Font>("Fonts/Rajdhani-Bold");
            if (DisplayFont == null) DisplayFont = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (BodyFont == null) BodyFont = DisplayFont;
            if (BodyBoldFont == null) BodyBoldFont = DisplayFont;

            if (AppIconSprite == null) AppIconSprite = Resources.Load<Sprite>("Branding/app_icon");
            if (SplashSprite == null) SplashSprite = Resources.Load<Sprite>("Branding/splash");
        }

        public static RectTransform CreateRect(string name, Transform parent, Vector2 anchorMin, Vector2 anchorMax, Vector2 offsetMin, Vector2 offsetMax)
        {
            GameObject go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            RectTransform rt = go.GetComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.offsetMin = offsetMin;
            rt.offsetMax = offsetMax;
            return rt;
        }

        public static Image CreatePanel(string name, Transform parent, Color fill, Color? border = null, float borderWidth = 1.5f)
        {
            GameObject go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            Image img = go.GetComponent<Image>();
            img.color = fill;
            if (border.HasValue)
            {
                Outline ol = go.AddComponent<Outline>();
                ol.effectColor = border.Value;
                ol.effectDistance = new Vector2(borderWidth, -borderWidth);
            }
            return img;
        }

        public static void Stretch(RectTransform rt, float pad = 0f)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = new Vector2(pad, pad);
            rt.offsetMax = new Vector2(-pad, -pad);
        }

        public static Text CreateText(string name, Transform parent, string text, int size, Color color,
            TextAnchor align = TextAnchor.MiddleLeft, bool display = false, bool bold = false)
        {
            GameObject go = new GameObject(name, typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            Text t = go.GetComponent<Text>();
            t.text = text;
            t.font = display ? DisplayFont : (bold ? BodyBoldFont : BodyFont);
            t.fontSize = size;
            t.color = color;
            t.alignment = align;
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            return t;
        }

        public static Button CreateButton(string name, Transform parent, string label, Color bg, Color fg, Color border,
            int fontSize, UnityAction onClick, bool display = true)
        {
            Image panel = CreatePanel(name, parent, bg, border, 1.8f);
            Button btn = panel.gameObject.AddComponent<Button>();
            ColorBlock cb = btn.colors;
            cb.normalColor = Color.white;
            cb.highlightedColor = new Color(1.12f, 1.12f, 1.12f, 1f);
            cb.pressedColor = new Color(0.80f, 0.85f, 0.90f, 1f);
            cb.disabledColor = new Color(0.5f, 0.5f, 0.5f, 0.5f);
            btn.colors = cb;
            btn.onClick.AddListener(() =>
            {
                ProceduralAudio.Instance?.Play("ui", 0.7f);
                onClick?.Invoke();
            });

            Text txt = CreateText("Label", panel.transform, label, fontSize, fg, TextAnchor.MiddleCenter, display, !display);
            Stretch(txt.rectTransform, 6f);
            return btn;
        }

        public static Image CreateBar(string name, Transform parent, Color bg, Color fill, out Image fillImg)
        {
            Image track = CreatePanel(name, parent, bg, GameConfig.BorderSubtle, 1f);
            fillImg = CreatePanel("Fill", track.transform, fill);
            RectTransform frt = fillImg.rectTransform;
            frt.anchorMin = Vector2.zero;
            frt.anchorMax = Vector2.one;
            frt.offsetMin = Vector2.zero;
            frt.offsetMax = Vector2.zero;
            return track;
        }

        public static void SetBarValue(Image fillImg, float ratio01)
        {
            if (fillImg == null) return;
            RectTransform rt = fillImg.rectTransform;
            rt.anchorMax = new Vector2(Mathf.Clamp01(ratio01), 1f);
            rt.offsetMax = Vector2.zero;
        }

        public static InputField CreateInput(string name, Transform parent, string placeholder, int charLimit, int fontSize = 26)
        {
            Image bg = CreatePanel(name, parent, GameConfig.BgNavy, GameConfig.BorderSubtle, 1.5f);
            InputField field = bg.gameObject.AddComponent<InputField>();
            field.characterLimit = charLimit;

            Text ph = CreateText("Placeholder", bg.transform, placeholder, fontSize, GameConfig.TextMuted, TextAnchor.MiddleLeft, false, false);
            Stretch(ph.rectTransform, 14f);
            ph.fontStyle = FontStyle.Italic;

            Text txt = CreateText("Text", bg.transform, "", fontSize, GameConfig.TextPrimary, TextAnchor.MiddleLeft, true, false);
            Stretch(txt.rectTransform, 14f);
            txt.supportRichText = false;

            field.placeholder = ph;
            field.textComponent = txt;
            return field;
        }

        public static Slider CreateSlider(string name, Transform parent, float min, float max, float value, UnityAction<float> onChanged)
        {
            GameObject go = new GameObject(name, typeof(RectTransform), typeof(Slider));
            go.transform.SetParent(parent, false);
            Slider slider = go.GetComponent<Slider>();
            slider.minValue = min;
            slider.maxValue = max;
            slider.value = value;

            Image bg = CreatePanel("Background", go.transform, GameConfig.BgNavy, GameConfig.BorderSubtle, 1f);
            bg.rectTransform.anchorMin = new Vector2(0, 0.3f);
            bg.rectTransform.anchorMax = new Vector2(1, 0.7f);
            bg.rectTransform.offsetMin = Vector2.zero;
            bg.rectTransform.offsetMax = Vector2.zero;

            RectTransform fillArea = CreateRect("Fill Area", go.transform, new Vector2(0, 0.3f), new Vector2(1, 0.7f), Vector2.zero, Vector2.zero);
            Image fill = CreatePanel("Fill", fillArea, GameConfig.Cyan);
            Stretch(fill.rectTransform);
            slider.fillRect = fill.rectTransform;

            RectTransform handleArea = CreateRect("Handle Slide Area", go.transform, Vector2.zero, Vector2.one, new Vector2(12, 0), new Vector2(-12, 0));
            Image handle = CreatePanel("Handle", handleArea, GameConfig.Gold, Color.white, 1.5f);
            handle.rectTransform.sizeDelta = new Vector2(28, 32);
            slider.handleRect = handle.rectTransform;
            slider.targetGraphic = handle;

            slider.onValueChanged.AddListener(onChanged);
            return slider;
        }

        public static void AddPressHoldEvents(GameObject target, Action onDown, Action onUp)
        {
            EventTrigger et = target.GetComponent<EventTrigger>();
            if (et == null) et = target.AddComponent<EventTrigger>();

            var down = new EventTrigger.Entry { eventID = EventTriggerType.PointerDown };
            down.callback.AddListener(_ => onDown?.Invoke());
            et.triggers.Add(down);

            var up = new EventTrigger.Entry { eventID = EventTriggerType.PointerUp };
            up.callback.AddListener(_ => onUp?.Invoke());
            et.triggers.Add(up);

            var exit = new EventTrigger.Entry { eventID = EventTriggerType.PointerExit };
            exit.callback.AddListener(_ => onUp?.Invoke());
            et.triggers.Add(exit);
        }

        public static void AddDragEvent(GameObject target, Action<Vector2> onDrag)
        {
            EventTrigger et = target.GetComponent<EventTrigger>();
            if (et == null) et = target.AddComponent<EventTrigger>();
            var drag = new EventTrigger.Entry { eventID = EventTriggerType.Drag };
            drag.callback.AddListener(data =>
            {
                if (data is PointerEventData ped) onDrag?.Invoke(ped.delta);
            });
            et.triggers.Add(drag);
        }

        public static void ClearChildren(Transform t)
        {
            for (int i = t.childCount - 1; i >= 0; i--)
                UnityEngine.Object.Destroy(t.GetChild(i).gameObject);
        }
    }
}
