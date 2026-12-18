/*
 * Kuriniji War — ar.js (AR Core, Camera Stream & Device Orientation Engine)
 *
 * Manages the environment (rear) camera feed via getUserMedia, handles device
 * orientation sensors (DeviceOrientation API / AbsoluteOrientationSensor) with
 * landscape transformation, dt-based exponential smoothing, unsmoothed heading calibration/recentering,
 * video scale zooming on ADS, and seamless fallback to touch drag-to-aim when orientation sensors are absent.
 */
(function (root) {
  'use strict';
  const THREE = root.THREE;

  const AR_FOV = 62; // Calibrated vertical FOV for mobile camera alignment

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  // Exponential low-pass filter for angles with delta-time
  function smoothAngle(current, target, factor) {
    let diff = target - current;
    while (diff < -Math.PI) diff += Math.PI * 2;
    while (diff > Math.PI) diff -= Math.PI * 2;
    return current + diff * clamp(factor, 0.001, 1.0);
  }

  const state = {
    active: false,
    mode: 'virtual', // 'virtual' | 'ar'
    cameraStream: null,
    videoEl: null,
    hasCamera: false,
    hasSensor: false,
    lastT: performance.now(),

    // Raw unsmoothed sensor angles in radians
    sensorAlpha: 0, // Z (compass yaw 0..2pi)
    sensorBeta: 0,  // X (pitch -pi..pi)
    sensorGamma: 0, // Y (roll -pi/2..pi/2)
    lastRawYaw: 0,  // Last unsmoothed yaw from quaternion Euler

    // Filtered / smoothed camera orientation (Euler order 'YXZ')
    yaw: 0,
    pitch: 0,
    roll: 0,

    // Calibration heading offset (in radians)
    headingOffset: 0,

    // Touch fallback look deltas when sensor is absent
    touchYaw: 0,
    touchPitch: 0,

    // Video ADS zoom scale
    videoZoomScale: 1.0,

    // Temporary math objects
    _qSensor: new THREE.Quaternion(),
    _qWorld: new THREE.Quaternion(),
    _qScreen: new THREE.Quaternion(),
    _eResult: new THREE.Euler(0, 0, 0, 'YXZ'),
    _degToRad: Math.PI / 180
  };

  // ------------------------------------------------------------------ camera stream (STRICT REAR CAMERA)
  async function startCamera(videoEl) {
    state.videoEl = videoEl || document.getElementById('ar-video');
    if (!state.videoEl) return false;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;

    async function attachStream(stream) {
      stopCamera();
      state.cameraStream = stream;
      state.videoEl.setAttribute('playsinline', '');
      state.videoEl.setAttribute('autoplay', '');
      state.videoEl.muted = true;
      state.videoEl.srcObject = stream;
      await state.videoEl.play();
      state.hasCamera = true;
      document.body.classList.add('ar-camera-active');
      return true;
    }

    // 1. Strict rear camera request (never accidentally picks selfie camera)
    try {
      const s1 = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { exact: 'environment' },
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
          frameRate: { ideal: 30, max: 60 }
        }
      });
      return await attachStream(s1);
    } catch (e1) {
      console.info('[KWAr] exact environment camera unavailable, trying enumerateDevices', e1);
    }

    // 2. Enumerate devices to pick back/rear/environment camera explicitly by deviceId
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const rear = devices.find(function (d) {
        return d.kind === 'videoinput' && /back|rear|environment|world|camera\s*0/i.test(d.label || '');
      });
      if (rear && rear.deviceId) {
        const s2 = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { deviceId: { exact: rear.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        });
        return await attachStream(s2);
      }
    } catch (e2) {
      console.info('[KWAr] enumerateDevices rear lookup failed', e2);
    }

    // 3. Ideal environment fallback
    try {
      const s3 = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      return await attachStream(s3);
    } catch (e3) {
      console.warn('[KWAr] ideal environment failed, final basic fallback', e3);
      try {
        const s4 = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        return await attachStream(s4);
      } catch (e4) {
        console.error('[KWAr] Rear camera failed completely', e4);
        state.hasCamera = false;
        return false;
      }
    }
  }

  function stopCamera() {
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach(function (track) { track.stop(); });
      state.cameraStream = null;
    }
    if (state.videoEl) {
      state.videoEl.srcObject = null;
      state.videoEl.style.transform = '';
    }
    state.hasCamera = false;
    document.body.classList.remove('ar-camera-active');
  }

  // ------------------------------------------------------------------ single orientation listener
  let _orientationBound = false;
  let _absListener = null;
  let _stdListener = null;

  function initSensors() {
    if (_orientationBound) return;
    _orientationBound = true;

    function processOrientationEvent(e) {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      state.hasSensor = true;

      const alpha = (e.alpha || 0) * state._degToRad;
      const beta = (e.beta || 0) * state._degToRad;
      const gamma = (e.gamma || 0) * state._degToRad;

      state.sensorAlpha = alpha;
      state.sensorBeta = beta;
      state.sensorGamma = gamma;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - state.lastT) / 1000));
      state.lastT = now;

      computeOrientationFromDevice(alpha, beta, gamma, dt);
    }

    _absListener = function (e) {
      if (e.alpha !== null) {
        // If deviceorientationabsolute works, unbind standard deviceorientation to maintain ONE listener
        if (_stdListener) {
          window.removeEventListener('deviceorientation', _stdListener, true);
          _stdListener = null;
        }
        processOrientationEvent(e);
      }
    };

    _stdListener = function (e) {
      processOrientationEvent(e);
    };

    if (window.DeviceOrientationEvent) {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission().then(function (response) {
          if (response === 'granted') {
            window.addEventListener('deviceorientation', _stdListener, true);
          }
        }).catch(function (err) { console.warn('[KWAr] DeviceOrientation permission error', err); });
      } else {
        // Try absolute listener first
        window.addEventListener('deviceorientationabsolute', _absListener, true);
        window.addEventListener('deviceorientation', _stdListener, true);
      }
    }

    setTimeout(function () {
      if (!state.hasSensor) {
        console.info('[KWAr] Device orientation sensor not detected; using touch-drag orientation fallback');
        state.hasSensor = false;
      }
    }, 600);
  }

  function getScreenOrientationAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
      return window.screen.orientation.angle;
    }
    if (typeof window.orientation === 'number') {
      return window.orientation;
    }
    return 90; // Default landscape assumption for gaming
  }

  function computeOrientationFromDevice(alpha, beta, gamma, dt) {
    const orientAngle = getScreenOrientationAngle() * state._degToRad;

    // Device orientation quaternion math
    const ze = state._eResult;
    ze.set(beta, alpha, -gamma, 'YXZ'); // Device frame

    const q = state._qSensor;
    q.setFromEuler(ze);

    // Adjust for world frame (minus Z points north, X points east, Y points up)
    const qWorld = state._qWorld;
    qWorld.set(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -90 deg X rotation
    q.multiply(qWorld);

    // Screen orientation adjustment (landscape left vs landscape right)
    const qScreen = state._qScreen;
    qScreen.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -orientAngle);
    q.multiply(qScreen);

    // Extract Euler yaw/pitch/roll
    const finalEuler = state._eResult;
    finalEuler.setFromQuaternion(q, 'YXZ');

    // Store unsmoothed raw yaw for recenter()
    const rawYaw = finalEuler.y;
    state.lastRawYaw = rawYaw;

    let targetYaw = rawYaw - state.headingOffset;
    let targetPitch = clamp(finalEuler.x, -1.45, 1.45);
    let targetRoll = finalEuler.z;

    // dt-based exponential smoothing filter (lambda = 14)
    const factor = 1 - Math.exp(-14 * dt);
    state.yaw = smoothAngle(state.yaw, targetYaw, factor);
    state.pitch = smoothAngle(state.pitch, targetPitch, factor);
    state.roll = smoothAngle(state.roll, targetRoll, factor);
  }

  // ------------------------------------------------------------------ recenter (Item 4)
  function recenter() {
    if (state.hasSensor) {
      // Offset = last UNSMOOTHED yaw from quaternion Euler
      state.headingOffset = state.lastRawYaw;
      state.yaw = 0;
    } else {
      state.touchYaw = 0;
      state.touchPitch = 0;
      state.yaw = 0;
      state.pitch = 0;
    }
  }

  // ------------------------------------------------------------------ touch look (Item 5)
  // Works both as full touch-aim (when no gyro sensor) AND smooth heading trim (when gyro is active!)
  function addTouchLook(dx, dy, sens) {
    const scale = (sens || 1.0) * 0.0028;
    if (!state.hasSensor) {
      state.touchYaw -= dx * scale;
      state.touchPitch = clamp(state.touchPitch - dy * scale, -1.42, 1.42);
      state.yaw = state.touchYaw;
      state.pitch = state.touchPitch;
    } else {
      state.headingOffset += dx * scale;
      state.yaw = state.lastRawYaw - state.headingOffset;
    }
  }

  // ------------------------------------------------------------------ video ADS scaling (Item 9)
  function setFovZoom(currentFov) {
    if (!state.videoEl) return;
    const targetFov = currentFov || AR_FOV;
    const scale = Math.max(1.0, AR_FOV / targetFov);
    state.videoZoomScale = scale;
    state.videoEl.style.transform = scale > 1.01 ? 'scale(' + scale.toFixed(3) + ')' : '';
  }

  // ------------------------------------------------------------------ API
  function setMode(mode) {
    state.mode = mode === 'ar' ? 'ar' : 'virtual';
    state.active = state.mode === 'ar';
    if (state.active) {
      document.body.classList.add('mode-ar');
      document.body.classList.remove('mode-virtual');
    } else {
      document.body.classList.add('mode-virtual');
      document.body.classList.remove('mode-ar');
      stopCamera();
    }
  }

  async function init(videoEl) {
    initSensors();
    if (videoEl) {
      await startCamera(videoEl);
    }
  }

  function getQuaternion(out) {
    const q = out || new THREE.Quaternion();
    const e = state._eResult;
    e.set(state.pitch, state.yaw, state.roll, 'YXZ');
    q.setFromEuler(e);
    return q;
  }

  function getEuler(out) {
    const e = out || new THREE.Euler(0, 0, 0, 'YXZ');
    e.set(state.pitch, state.yaw, state.roll, 'YXZ');
    return e;
  }

  // Auto-stop camera when app is hidden / minimized (Item 7)
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && state.active) {
        stopCamera();
      }
    });
  }

  root.KWAr = {
    state: state,
    AR_FOV: AR_FOV,
    init: init,
    startCamera: startCamera,
    stopCamera: stopCamera,
    recenter: recenter,
    addTouchLook: addTouchLook,
    setFovZoom: setFovZoom,
    setMode: setMode,
    getQuaternion: getQuaternion,
    getEuler: getEuler,
    hasSensor: function () { return state.hasSensor; },
    hasCamera: function () { return state.hasCamera; },
    isArActive: function () { return state.active && state.mode === 'ar' && state.hasCamera; }
  };

})(typeof self !== 'undefined' ? self : window);
