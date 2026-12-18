using KurinijiWar.AR;
using KurinijiWar.Gameplay;
using KurinijiWar.Networking;
using KurinijiWar.UI;
using UnityEngine;
using UnityEngine.EventSystems;

namespace KurinijiWar.Core
{
    /// <summary>
    /// Zero-setup runtime bootstrapper. Ensures the entire Kuriniji War AR game
    /// spawns cleanly the moment Unity hits Play on any scene.
    /// </summary>
    public static class GameBootstrapper
    {
        private static bool _booted;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void Boot()
        {
            if (_booted || GameObject.Find("KurinijiWarSystems") != null) return;
            _booted = true;

            Application.targetFrameRate = 60;
            Screen.sleepTimeout = SleepTimeout.NeverSleep;

            EnsureLightingAndCamera();
            EnsureEventSystem();

            GameObject systems = new GameObject("KurinijiWarSystems");
            Object.DontDestroyOnLoad(systems);

            systems.AddComponent<PlayerProfile>();
            systems.AddComponent<ProceduralAudio>();
            systems.AddComponent<P2PMeshTransport>();
            systems.AddComponent<ARCameraController>();
            systems.AddComponent<ArenaEnvironment>();
            systems.AddComponent<BlasterPreviewStage>();
            systems.AddComponent<CombatController>();
            systems.AddComponent<DroneWaveManager>();
            systems.AddComponent<BotAIController>();
            systems.AddComponent<MatchManager>();
            systems.AddComponent<UIManager>();
        }

        private static void EnsureLightingAndCamera()
        {
            Camera cam = Camera.main;
            if (cam == null)
            {
                GameObject camGo = new GameObject("Main Camera");
                camGo.tag = "MainCamera";
                cam = camGo.AddComponent<Camera>();
                camGo.AddComponent<AudioListener>();
            }
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = GameConfig.BgNavy;
            cam.nearClipPlane = 0.05f;
            cam.farClipPlane = 260f;
            cam.fieldOfView = 65f;
            cam.transform.position = new Vector3(0f, 1.65f, -6f);

            if (Object.FindFirstObjectByType<Light>() == null)
            {
                GameObject lightGo = new GameObject("Directional Light");
                Light l = lightGo.AddComponent<Light>();
                l.type = LightType.Directional;
                l.color = new Color(0.75f, 0.90f, 1.0f);
                l.intensity = 1.25f;
                lightGo.transform.rotation = Quaternion.Euler(48f, -32f, 0f);
            }

            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogColor = GameConfig.BgNavy;
            RenderSettings.fogDensity = 0.012f;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = new Color(0.24f, 0.34f, 0.50f);
        }

        private static void EnsureEventSystem()
        {
            if (Object.FindFirstObjectByType<EventSystem>() != null) return;
            GameObject es = new GameObject("EventSystem");
            es.AddComponent<EventSystem>();
            es.AddComponent<StandaloneInputModule>();
            Object.DontDestroyOnLoad(es);
        }
    }
}
