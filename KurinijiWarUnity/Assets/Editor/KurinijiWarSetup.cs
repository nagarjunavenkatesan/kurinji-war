#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace KurinijiWar.EditorTools
{
    public static class KurinijiWarSetup
    {
        private const string MainScenePath = "Assets/Scenes/Main.unity";

        [MenuItem("Kuriniji War/1. Generate Clean Main Scene")]
        public static void GenerateMainScene()
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            if (Camera.main != null)
            {
                Camera.main.clearFlags = CameraClearFlags.SolidColor;
                Camera.main.backgroundColor = new Color(0.031f, 0.055f, 0.114f, 1f);
                Camera.main.nearClipPlane = 0.05f;
                Camera.main.farClipPlane = 260f;
                Camera.main.fieldOfView = 65f;
            }
            Directory.CreateDirectory("Assets/Scenes");
            EditorSceneManager.SaveScene(scene, MainScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(MainScenePath, true) };
            Debug.Log("[KurinijiWar] Main scene generated and registered in Build Settings: " + MainScenePath);
        }

        [MenuItem("Kuriniji War/2. Setup Android & Project Settings")]
        public static void SetupAndroidSettings()
        {
            PlayerSettings.companyName = "Kuriniji Studio";
            PlayerSettings.productName = "Kuriniji War";
            PlayerSettings.bundleVersion = "1.0.0";
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.LandscapeLeft;
            PlayerSettings.allowedAutorotateToLandscapeLeft = true;
            PlayerSettings.allowedAutorotateToLandscapeRight = true;
            PlayerSettings.allowedAutorotateToPortrait = false;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;

            PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.Android, "com.kuriniji.war.ar");
            PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel26;
            PlayerSettings.Android.targetSdkVersion = AndroidSdkVersions.AndroidApiLevelAuto;
            PlayerSettings.Android.bundleVersionCode = 1;
            PlayerSettings.SetScriptingBackend(BuildTargetGroup.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64 | AndroidArchitecture.ARMv7;

            // Ensure app icon is imported cleanly
            Texture2D icon = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Resources/Branding/app_icon.png");
            if (icon != null)
            {
                PlayerSettings.SetIconsForTargetGroup(BuildTargetGroup.Unknown, new[] { icon });
            }

            // Ensure sprite imports for UI branding
            SetSpriteImport("Assets/Resources/Branding/app_icon.png");
            SetSpriteImport("Assets/Resources/Branding/splash.png");

            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(MainScenePath, true) };
            AssetDatabase.SaveAssets();
            Debug.Log("[KurinijiWar] Android & Project settings applied successfully!");
        }

        [MenuItem("Kuriniji War/3. Build Android APK")]
        public static void BuildAndroidApk()
        {
            SetupAndroidSettings();
            if (!File.Exists(MainScenePath)) GenerateMainScene();

            Directory.CreateDirectory("Builds");
            string apkPath = "Builds/KurinijiWar-Unity.apk";

            var opts = new BuildPlayerOptions
            {
                scenes = new[] { MainScenePath },
                locationPathName = apkPath,
                target = BuildTarget.Android,
                options = BuildOptions.None
            };

            BuildReport report = BuildPipeline.BuildPlayer(opts);
            if (report.summary.result == BuildResult.Succeeded)
                Debug.Log($"[KurinijiWar] APK built successfully: {apkPath} ({report.summary.totalSize / (1024f * 1024f):0.0} MB)");
            else
                Debug.LogError($"[KurinijiWar] Build failed: {report.summary.result}");
        }

        private static void SetSpriteImport(string path)
        {
            var importer = AssetImporter.GetAtPath(path) as TextureImporter;
            if (importer == null) return;
            importer.textureType = TextureImporterType.Sprite;
            importer.alphaIsTransparency = true;
            importer.SaveAndReimport();
        }
    }
}
#endif
