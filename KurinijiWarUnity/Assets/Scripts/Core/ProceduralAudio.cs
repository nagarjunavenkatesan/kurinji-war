using System.Collections.Generic;
using UnityEngine;

namespace KurinijiWar.Core
{
    /// <summary>
    /// Procedural sci-fi sound synthesizer. Generates crisp laser-tag SFX in pure C#
    /// so the project works immediately without external audio asset files.
    /// </summary>
    public class ProceduralAudio : MonoBehaviour
    {
        public static ProceduralAudio Instance { get; private set; }

        private AudioSource _sfx;
        private readonly Dictionary<string, AudioClip> _clips = new Dictionary<string, AudioClip>();
        private const int SampleRate = 22050;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            DontDestroyOnLoad(gameObject);
            _sfx = gameObject.AddComponent<AudioSource>();
            _sfx.playOnAwake = false;
            PrebakeClips();
        }

        private void PrebakeClips()
        {
            _clips["pistol"] = MakeLaser(0.11f, 920f, 210f, 0.45f, 0.08f);
            _clips["rifle"] = MakeLaser(0.095f, 1180f, 260f, 0.42f, 0.12f);
            _clips["smg"] = MakeLaser(0.065f, 1480f, 440f, 0.34f, 0.10f);
            _clips["shotgun"] = MakeLaser(0.20f, 520f, 90f, 0.60f, 0.45f);
            _clips["sniper"] = MakeLaser(0.28f, 2100f, 140f, 0.65f, 0.18f);
            _clips["launcher"] = MakeExplosion(0.38f, 190f, 0.55f);
            _clips["hit"] = MakeTone(0.055f, 1320f, 1580f, 0.30f);
            _clips["headshot"] = MakeDoubleTone(0.14f, 1520f, 2240f, 0.38f);
            _clips["damage"] = MakeLaser(0.12f, 240f, 80f, 0.42f, 0.30f);
            _clips["explosion"] = MakeExplosion(0.45f, 120f, 0.65f);
            _clips["cooldown"] = MakeTone(0.28f, 440f, 1280f, 0.35f);
            _clips["flashbang"] = MakeExplosion(0.55f, 2800f, 0.52f);
            _clips["shield"] = MakeDoubleTone(0.32f, 380f, 760f, 0.36f);
            _clips["overheat"] = MakeLaser(0.35f, 680f, 190f, 0.40f, 0.55f);
            _clips["ui"] = MakeTone(0.04f, 820f, 980f, 0.18f);
            _clips["loot"] = MakeFanfare();
            _clips["beep"] = MakeTone(0.09f, 880f, 880f, 0.28f);
            _clips["go"] = MakeTone(0.22f, 1320f, 1760f, 0.36f);
            _clips["boss"] = MakeLaser(0.65f, 180f, 95f, 0.50f, 0.12f);
        }

        public void Play(string key, float volumeScale = 1f, float pitchJitter = 0.04f)
        {
            if (!_clips.TryGetValue(key, out AudioClip clip)) return;
            float vol = volumeScale;
            if (PlayerProfile.Instance != null)
                vol *= PlayerProfile.Instance.Data.settings.masterVolume * PlayerProfile.Instance.Data.settings.sfxVolume;
            if (vol <= 0.001f) return;
            _sfx.pitch = 1f + Random.Range(-pitchJitter, pitchJitter);
            _sfx.PlayOneShot(clip, Mathf.Clamp01(vol));
        }

        public void PlayWeapon(WeaponId id)
        {
            Play(GameConfig.GetWeapon(id).code, 0.9f, 0.05f);
        }

        private AudioClip MakeLaser(float dur, float fStart, float fEnd, float amp, float noiseMix)
        {
            int n = Mathf.Max(64, Mathf.RoundToInt(SampleRate * dur));
            float[] data = new float[n];
            float phase = 0f;
            System.Random rng = new System.Random((int)(fStart + dur * 1000));
            for (int i = 0; i < n; i++)
            {
                float t = (float)i / n;
                float env = Mathf.Pow(1f - t, 1.55f);
                float freq = Mathf.Lerp(fStart, fEnd, Mathf.Pow(t, 0.7f));
                phase += (2f * Mathf.PI * freq) / SampleRate;
                float tone = Mathf.Sin(phase) * 0.7f + Mathf.Sign(Mathf.Sin(phase)) * 0.2f;
                float noise = (float)(rng.NextDouble() * 2.0 - 1.0);
                data[i] = Mathf.Clamp((tone * (1f - noiseMix) + noise * noiseMix) * env * amp, -1f, 1f);
            }
            return BuildClip("laser", data);
        }

        private AudioClip MakeTone(float dur, float fStart, float fEnd, float amp)
        {
            int n = Mathf.Max(64, Mathf.RoundToInt(SampleRate * dur));
            float[] data = new float[n];
            float phase = 0f;
            for (int i = 0; i < n; i++)
            {
                float t = (float)i / n;
                float env = Mathf.Sin(Mathf.PI * t);
                float freq = Mathf.Lerp(fStart, fEnd, t);
                phase += (2f * Mathf.PI * freq) / SampleRate;
                data[i] = Mathf.Sin(phase) * env * amp;
            }
            return BuildClip("tone", data);
        }

        private AudioClip MakeDoubleTone(float dur, float f1, float f2, float amp)
        {
            int n = Mathf.Max(64, Mathf.RoundToInt(SampleRate * dur));
            float[] data = new float[n];
            float phase = 0f;
            for (int i = 0; i < n; i++)
            {
                float t = (float)i / n;
                float freq = t < 0.45f ? f1 : f2;
                float env = Mathf.Pow(1f - t, 0.9f);
                phase += (2f * Mathf.PI * freq) / SampleRate;
                data[i] = Mathf.Sin(phase) * env * amp;
            }
            return BuildClip("double", data);
        }

        private AudioClip MakeExplosion(float dur, float lowFreq, float amp)
        {
            int n = Mathf.Max(64, Mathf.RoundToInt(SampleRate * dur));
            float[] data = new float[n];
            System.Random rng = new System.Random((int)lowFreq + 7);
            float lp = 0f;
            for (int i = 0; i < n; i++)
            {
                float t = (float)i / n;
                float env = Mathf.Pow(1f - t, 1.35f);
                float noise = (float)(rng.NextDouble() * 2.0 - 1.0);
                lp = Mathf.Lerp(lp, noise, Mathf.Lerp(0.35f, 0.04f, t));
                float sub = Mathf.Sin(2f * Mathf.PI * lowFreq * (1f - t * 0.6f) * t * dur) * 0.5f;
                data[i] = Mathf.Clamp((lp * 0.85f + sub) * env * amp, -1f, 1f);
            }
            return BuildClip("boom", data);
        }

        private AudioClip MakeFanfare()
        {
            float[] notes = { 523.25f, 659.25f, 783.99f, 1046.50f };
            float dur = 0.56f;
            int n = Mathf.RoundToInt(SampleRate * dur);
            float[] data = new float[n];
            float phase = 0f;
            for (int i = 0; i < n; i++)
            {
                float t = (float)i / n;
                int ni = Mathf.Min(notes.Length - 1, Mathf.FloorToInt(t * notes.Length));
                float localT = (t * notes.Length) - ni;
                float env = Mathf.Sin(Mathf.PI * Mathf.Clamp01(localT)) * (1f - t * 0.35f);
                phase += (2f * Mathf.PI * notes[ni]) / SampleRate;
                data[i] = (Mathf.Sin(phase) * 0.7f + Mathf.Sin(phase * 2f) * 0.2f) * env * 0.36f;
            }
            return BuildClip("fanfare", data);
        }

        private static AudioClip BuildClip(string name, float[] samples)
        {
            AudioClip clip = AudioClip.Create(name, samples.Length, 1, SampleRate, false);
            clip.SetData(samples, 0);
            return clip;
        }
    }
}
