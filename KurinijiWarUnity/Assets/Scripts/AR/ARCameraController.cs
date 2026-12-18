using KurinijiWar.Core;
using UnityEngine;
using UnityEngine.UI;
#if UNITY_ANDROID
using UnityEngine.Android;
#endif

namespace KurinijiWar.AR
{
    /// <summary>
    /// Dual-mode AR camera engine:
    /// - ARCamera mode: live Android/device WebCamTexture passthrough + Gyroscope attitude tracking.
    /// - VirtualArena mode: smooth FPS arena camera (WASD + Mouse / Touch drag + Virtual Joystick).
    /// Seamlessly falls back to VirtualArena in Unity Editor or on devices without camera/gyro.
    /// </summary>
    public class ARCameraController : MonoBehaviour
    {
        public static ARCameraController Instance { get; private set; }

        public ArenaMode ActiveMode { get; private set; } = ArenaMode.VirtualArena;
        public bool IsControlEnabled { get; set; } = false;
        public bool HasCameraFeed { get; private set; }
        public bool HasGyro { get; private set; }
        public Vector2 VirtualMoveInput { get; set; }
        public Vector2 TouchLookDelta { get; set; }

        public Transform PlayerRig { get; private set; }
        public Camera MainCam { get; private set; }

        private WebCamTexture _webcam;
        private RawImage _bgImage;
        private Canvas _bgCanvas;
        private Gyroscope _gyro;
        private float _yaw;
        private float _pitch;
        private Quaternion _gyroZeroOffset = Quaternion.identity;
        private Vector3 _shakeOffset;
        private float _shakeIntensity;
        private const float EyeHeight = 1.65f;
        private const float ArenaHalfBound = 24.5f;

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;

            MainCam = Camera.main;
            PlayerRig = new GameObject("PlayerRig").transform;
            PlayerRig.position = Vector3.zero;
            if (MainCam != null)
            {
                MainCam.transform.SetParent(PlayerRig, false);
                MainCam.transform.localPosition = new Vector3(0f, EyeHeight, 0f);
                MainCam.transform.localRotation = Quaternion.identity;
            }

            CreateBackgroundCameraCanvas();
            CheckSensors();
        }

        private void CheckSensors()
        {
            HasGyro = SystemInfo.supportsGyroscope;
            if (HasGyro)
            {
                _gyro = Input.gyro;
                _gyro.enabled = true;
            }
        }

        private void CreateBackgroundCameraCanvas()
        {
            GameObject go = new GameObject("ARBackgroundCanvas");
            DontDestroyOnLoad(go);
            _bgCanvas = go.AddComponent<Canvas>();
            _bgCanvas.renderMode = RenderMode.ScreenSpaceCamera;
            _bgCanvas.worldCamera = MainCam;
            _bgCanvas.planeDistance = 240f;
            _bgCanvas.sortingOrder = -100;

            GameObject rawGo = new GameObject("CameraFeed");
            rawGo.transform.SetParent(go.transform, false);
            _bgImage = rawGo.AddComponent<RawImage>();
            _bgImage.color = Color.white;
            RectTransform rt = _bgImage.rectTransform;
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = Vector2.zero;
            _bgCanvas.enabled = false;
        }

        public void RequestMobilePermissions()
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            if (!Permission.HasUserAuthorizedPermission(Permission.Camera))
                Permission.RequestUserPermission(Permission.Camera);
            if (!Permission.HasUserAuthorizedPermission(Permission.FineLocation))
                Permission.RequestUserPermission(Permission.FineLocation);
#endif
        }

        public void SetMode(ArenaMode mode)
        {
            ActiveMode = mode;
            if (mode == ArenaMode.ARCamera)
            {
                StartCameraFeed();
                RecenterGyro();
            }
            else
            {
                StopCameraFeed();
                if (MainCam != null)
                {
                    MainCam.clearFlags = CameraClearFlags.SolidColor;
                    MainCam.backgroundColor = GameConfig.BgNavy;
                }
            }
        }

        public void ResetPlayerPose(Vector3 pos, float yawDeg)
        {
            PlayerRig.position = new Vector3(pos.x, 0f, pos.z);
            _yaw = yawDeg;
            _pitch = 0f;
            if (MainCam != null)
            {
                MainCam.transform.localPosition = new Vector3(0f, EyeHeight, 0f);
                MainCam.transform.localRotation = Quaternion.Euler(_pitch, _yaw, 0f);
            }
        }

        public void RecenterGyro()
        {
            if (!HasGyro) return;
            Quaternion raw = GyroToUnity(_gyro.attitude);
            Vector3 euler = raw.eulerAngles;
            _gyroZeroOffset = Quaternion.Euler(0f, -euler.y, 0f);
        }

        public void AddShake(float amount)
        {
            _shakeIntensity = Mathf.Clamp(_shakeIntensity + amount, 0f, 0.35f);
        }

        public void AddRecoilKick(float pitchUpDeg, float yawJitterDeg)
        {
            _pitch = Mathf.Clamp(_pitch - pitchUpDeg, -78f, 78f);
            _yaw += yawJitterDeg;
        }

        private void StartCameraFeed()
        {
            try
            {
                WebCamDevice[] devices = WebCamTexture.devices;
                if (devices == null || devices.Length == 0)
                {
                    HasCameraFeed = false;
                    _bgCanvas.enabled = false;
                    return;
                }

                string selected = devices[0].name;
                for (int i = 0; i < devices.Length; i++)
                {
                    if (!devices[i].isFrontFacing) { selected = devices[i].name; break; }
                }

                if (_webcam == null)
                    _webcam = new WebCamTexture(selected, 1280, 720, 30);

                if (!_webcam.isPlaying) _webcam.Play();
                _bgImage.texture = _webcam;
                _bgCanvas.enabled = true;
                HasCameraFeed = true;
                if (MainCam != null)
                {
                    MainCam.clearFlags = CameraClearFlags.Depth;
                    MainCam.backgroundColor = Color.clear;
                }
            }
            catch
            {
                HasCameraFeed = false;
                _bgCanvas.enabled = false;
            }
        }

        private void StopCameraFeed()
        {
            if (_webcam != null && _webcam.isPlaying) _webcam.Stop();
            if (_bgCanvas != null) _bgCanvas.enabled = false;
            HasCameraFeed = false;
        }

        private void Update()
        {
            if (HasCameraFeed && _webcam != null && _bgImage != null)
            {
                int rot = -_webcam.videoRotationAngle;
                _bgImage.rectTransform.localEulerAngles = new Vector3(0f, 0f, rot);
                float scaleY = _webcam.videoVerticallyMirrored ? -1f : 1f;
                _bgImage.rectTransform.localScale = new Vector3(1f, scaleY, 1f);
            }

            if (_shakeIntensity > 0.001f)
            {
                _shakeOffset = Random.insideUnitSphere * _shakeIntensity;
                _shakeIntensity = Mathf.Lerp(_shakeIntensity, 0f, Time.deltaTime * 14f);
            }
            else
            {
                _shakeOffset = Vector3.zero;
            }

            if (!IsControlEnabled || MainCam == null) return;

            float touchSens = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data.settings.touchSensitivity : 1f;
            float gyroSens = PlayerProfile.Instance != null ? PlayerProfile.Instance.Data.settings.gyroSensitivity : 1f;

            // Touch-drag aim
            if (TouchLookDelta.sqrMagnitude > 0.0001f)
            {
                _yaw += TouchLookDelta.x * 0.16f * touchSens;
                _pitch = Mathf.Clamp(_pitch - TouchLookDelta.y * 0.16f * touchSens, -78f, 78f);
                TouchLookDelta = Vector2.zero;
            }

#if UNITY_EDITOR || UNITY_STANDALONE
            // Desktop mouse look when holding right button or arrow keys
            if (Input.GetMouseButton(1))
            {
                _yaw += Input.GetAxis("Mouse X") * 2.8f * touchSens;
                _pitch = Mathf.Clamp(_pitch - Input.GetAxis("Mouse Y") * 2.8f * touchSens, -78f, 78f);
            }
            if (Input.GetKey(KeyCode.LeftArrow)) _yaw -= 95f * Time.deltaTime;
            if (Input.GetKey(KeyCode.RightArrow)) _yaw += 95f * Time.deltaTime;
            if (Input.GetKey(KeyCode.UpArrow)) _pitch = Mathf.Clamp(_pitch - 70f * Time.deltaTime, -78f, 78f);
            if (Input.GetKey(KeyCode.DownArrow)) _pitch = Mathf.Clamp(_pitch + 70f * Time.deltaTime, -78f, 78f);
#endif

            Quaternion targetRot;
            if (ActiveMode == ArenaMode.ARCamera && HasGyro && !Application.isEditor)
            {
                Quaternion q = _gyroZeroOffset * GyroToUnity(_gyro.attitude);
                targetRot = Quaternion.Slerp(MainCam.transform.localRotation, q, Mathf.Clamp01(Time.deltaTime * 16f * gyroSens));
                Vector3 e = targetRot.eulerAngles;
                _yaw = e.y;
                _pitch = e.x > 180f ? e.x - 360f : e.x;
            }
            else
            {
                targetRot = Quaternion.Euler(_pitch, _yaw, 0f);
            }

            MainCam.transform.localRotation = targetRot;
            MainCam.transform.localPosition = new Vector3(0f, EyeHeight, 0f) + _shakeOffset;

            // Movement (WASD + virtual joystick)
            Vector2 move = VirtualMoveInput;
#if UNITY_EDITOR || UNITY_STANDALONE
            float h = (Input.GetKey(KeyCode.D) ? 1f : 0f) - (Input.GetKey(KeyCode.A) ? 1f : 0f);
            float v = (Input.GetKey(KeyCode.W) ? 1f : 0f) - (Input.GetKey(KeyCode.S) ? 1f : 0f);
            if (Mathf.Abs(h) > 0.01f || Mathf.Abs(v) > 0.01f)
                move = new Vector2(h, v).normalized;
#endif
            if (move.sqrMagnitude > 0.001f)
            {
                float speed = 7.2f;
                Vector3 fwd = new Vector3(MainCam.transform.forward.x, 0f, MainCam.transform.forward.z).normalized;
                Vector3 right = new Vector3(MainCam.transform.right.x, 0f, MainCam.transform.right.z).normalized;
                Vector3 delta = (fwd * move.y + right * move.x) * (speed * Time.deltaTime);
                Vector3 next = PlayerRig.position + delta;
                next.x = Mathf.Clamp(next.x, -ArenaHalfBound, ArenaHalfBound);
                next.z = Mathf.Clamp(next.z, -ArenaHalfBound, ArenaHalfBound);
                PlayerRig.position = next;
            }
        }

        private static Quaternion GyroToUnity(Quaternion q)
        {
            return new Quaternion(q.x, q.y, -q.z, -q.w);
        }

        private void OnDestroy()
        {
            StopCameraFeed();
        }
    }
}
