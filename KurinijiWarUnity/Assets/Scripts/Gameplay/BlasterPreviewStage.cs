using KurinijiWar.Core;
using UnityEngine;

namespace KurinijiWar.Gameplay
{
    /// <summary>
    /// Rotating holographic 3D blaster pedestal displayed behind the Home Hub and Loadout screens.
    /// </summary>
    public class BlasterPreviewStage : MonoBehaviour
    {
        public static BlasterPreviewStage Instance { get; private set; }

        private GameObject _stageRoot;
        private Transform _turntable;
        private BlasterRig _previewRig;
        private float _spinAngle;
        private bool _visible;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            BuildStage();
        }

        private void Start()
        {
            if (PlayerProfile.Instance != null)
                PlayerProfile.Instance.OnProfileChanged += RefreshWeapon;
            RefreshWeapon();
            SetVisible(true);
        }

        private void OnDestroy()
        {
            if (PlayerProfile.Instance != null)
                PlayerProfile.Instance.OnProfileChanged -= RefreshWeapon;
        }

        private void BuildStage()
        {
            _stageRoot = new GameObject("BlasterPreviewStage");
            _stageRoot.transform.position = new Vector3(0f, 100f, 0f); // isolated sky studio

            _turntable = new GameObject("Turntable").transform;
            _turntable.SetParent(_stageRoot.transform, false);
            _turntable.localPosition = new Vector3(0.0f, 0.25f, 0f);

            // Glowing holo pedestal rings
            Material mRing = ProceduralModels.MakeMaterial(GameConfig.Cyan, 0.2f, 0.9f, GameConfig.Cyan, 2.0f);
            Material mBase = ProceduralModels.MakeMaterial(GameConfig.PanelSlate, 0.7f, 0.55f);

            GameObject baseDisk = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            Destroy(baseDisk.GetComponent<Collider>());
            baseDisk.transform.SetParent(_stageRoot.transform, false);
            baseDisk.transform.localPosition = new Vector3(0f, -0.35f, 0f);
            baseDisk.transform.localScale = new Vector3(1.8f, 0.08f, 1.8f);
            baseDisk.GetComponent<Renderer>().sharedMaterial = mBase;

            GameObject ring = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            Destroy(ring.GetComponent<Collider>());
            ring.transform.SetParent(_stageRoot.transform, false);
            ring.transform.localPosition = new Vector3(0f, -0.26f, 0f);
            ring.transform.localScale = new Vector3(1.55f, 0.015f, 1.55f);
            ring.GetComponent<Renderer>().sharedMaterial = mRing;

            Light fill = new GameObject("PreviewLight").AddComponent<Light>();
            fill.transform.SetParent(_stageRoot.transform, false);
            fill.transform.localPosition = new Vector3(-1.4f, 1.8f, -1.8f);
            fill.type = LightType.Point;
            fill.range = 10f;
            fill.intensity = 3.2f;
            fill.color = new Color(0.75f, 0.94f, 1f);
        }

        public void RefreshWeapon()
        {
            if (PlayerProfile.Instance == null || _turntable == null) return;
            var d = PlayerProfile.Instance.Data;
            if (_previewRig != null && _previewRig.root != null)
                Destroy(_previewRig.root);

            _previewRig = ProceduralModels.BuildBlaster(d.equippedWeapon, d.equippedSkinId, d.equippedSightId, d.equippedLaserId, d.equippedLightId, _turntable);
            _previewRig.root.transform.localScale = Vector3.one * 1.45f;
            _previewRig.root.transform.localPosition = new Vector3(0f, 0f, -0.18f);
            if (_previewRig.laserBeam != null) _previewRig.laserBeam.enabled = false;
        }

        public void RotateDrag(float deltaX)
        {
            _spinAngle -= deltaX * 0.6f;
        }

        public void SetVisible(bool visible, bool centerOffset = false)
        {
            _visible = visible;
            if (_stageRoot != null) _stageRoot.SetActive(visible);
            if (visible && Camera.main != null)
            {
                Camera.main.transform.SetParent(null);
                Camera.main.transform.position = _stageRoot.transform.position + new Vector3(centerOffset ? 0f : -0.15f, 0.52f, -2.05f);
                Camera.main.transform.LookAt(_stageRoot.transform.position + new Vector3(centerOffset ? 0f : 0.12f, 0.16f, 0f));
                Camera.main.fieldOfView = 45f;
                Camera.main.clearFlags = CameraClearFlags.SolidColor;
                Camera.main.backgroundColor = GameConfig.BgNavy;
            }
        }

        private void Update()
        {
            if (!_visible || _turntable == null) return;
            _spinAngle += Time.deltaTime * 28f;
            float bob = Mathf.Sin(Time.time * 2.0f) * 0.04f;
            _turntable.localPosition = new Vector3(0f, 0.25f + bob, 0f);
            _turntable.localRotation = Quaternion.Euler(6f, _spinAngle + 115f, 0f);
        }
    }
}
