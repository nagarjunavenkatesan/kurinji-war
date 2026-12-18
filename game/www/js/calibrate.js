/*
 * Kuriniji War — calibrate.js (AR Onboarding & Room Scanner / Calibration)
 *
 * Manages the safety notice -> camera rationale -> room sweep -> compass calibration step.
 * Ensures player safety, validates camera permission, and establishes a common reference heading.
 */
(function (root) {
  'use strict';

  function $(id) { return document.getElementById(id); }

  const state = {
    step: 0, // 0: inactive, 1: safety, 2: camera, 3: sweep, 4: calibrate, 5: ready
    onComplete: null,
    scanningTimer: null,
    permUnsub: null
  };

  function showModal() {
    const el = $('overlay-calibration');
    if (el) el.style.display = 'flex';
  }

  function hideModal() {
    const el = $('overlay-calibration');
    if (el) el.style.display = 'none';
    if (state.permUnsub) {
      try { state.permUnsub(); } catch (e) {}
      state.permUnsub = null;
    }
  }

  function setStep(stepNum) {
    state.step = stepNum;
    const steps = ['step-safety', 'step-camera', 'step-sweep', 'step-calibrate', 'step-ready'];
    steps.forEach(function (id, idx) {
      const s = $(id);
      if (s) s.style.display = (idx + 1 === stepNum) ? 'block' : 'none';
    });

    if (stepNum === 3) { // Sweep room animation
      startSweepTimer();
    }
  }

  function startSweepTimer() {
    let pct = 0;
    const bar = $('sweep-progress-fill');
    const txt = $('sweep-progress-text');
    if (state.scanningTimer) clearInterval(state.scanningTimer);

    state.scanningTimer = setInterval(function () {
      pct += 4;
      if (bar) bar.style.width = pct + '%';
      if (txt) txt.textContent = pct + '%';
      if (pct >= 100) {
        clearInterval(state.scanningTimer);
        state.scanningTimer = null;
        setTimeout(function () {
          setStep(4); // Advance to Calibrate North
        }, 400);
      }
    }, 60);
  }

  function start(onComplete) {
    state.onComplete = onComplete;
    showModal();
    setStep(1); // Start at Safety Notice
  }

  function handleCameraGranted() {
    const videoEl = $('ar-video');
    if (root.KWAr) {
      root.KWAr.startCamera(videoEl).then(function (ok) {
        if (ok) {
          setStep(3);
        } else {
          console.warn('[KWCalibrate] Camera stream failed to start; falling back to virtual mode');
          skipToVirtual();
        }
      }).catch(function () {
        skipToVirtual();
      });
    } else {
      skipToVirtual();
    }
  }

  function nextStep() {
    if (state.step === 1) {
      // Safety -> Camera check
      const transport = root.KWUI && root.KWUI.state && root.KWUI.state.transport;
      if (transport && transport.hasCameraPermission && transport.hasCameraPermission()) {
        handleCameraGranted();
      } else if (root.KWAr && root.KWAr.hasCamera()) {
        setStep(3);
      } else {
        setStep(2); // Ask permission
      }
    } else if (state.step === 2) {
      // Trigger native permission request
      const transport = root.KWUI && root.KWUI.state && root.KWUI.state.transport;
      if (transport) {
        if (transport.on && !state.permUnsub) {
          state.permUnsub = transport.on(function (evt) {
            if (evt && evt.type === 'camera_permission') {
              if (evt.granted) {
                handleCameraGranted();
              } else {
                console.warn('[KWCalibrate] Camera permission denied; falling back to virtual mode');
                skipToVirtual();
              }
            }
          });
        }
        if (transport.requestCameraPermission) {
          transport.requestCameraPermission();
        } else {
          handleCameraGranted();
        }
      } else {
        handleCameraGranted();
      }
    } else if (state.step === 4) {
      // Calibrate North
      if (root.KWAr) root.KWAr.recenter();
      setStep(5);
    } else if (state.step === 5) {
      // Ready -> Complete
      hideModal();
      if (typeof state.onComplete === 'function') {
        state.onComplete('ar');
      }
    }
  }

  function skipToVirtual() {
    hideModal();
    if (root.KWAr) root.KWAr.setMode('virtual');
    if (typeof state.onComplete === 'function') {
      state.onComplete('virtual');
    }
  }

  // Bind buttons after DOM ready
  document.addEventListener('DOMContentLoaded', function () {
    const btnSafety = $('btn-calib-safety');
    if (btnSafety) btnSafety.addEventListener('click', nextStep);

    const btnCamera = $('btn-calib-camera');
    if (btnCamera) btnCamera.addEventListener('click', nextStep);

    const btnCalib = $('btn-calib-north');
    if (btnCalib) btnCalib.addEventListener('click', nextStep);

    const btnReady = $('btn-calib-ready');
    if (btnReady) btnReady.addEventListener('click', nextStep);

    const btnSkip = $('btn-calib-skip');
    if (btnSkip) btnSkip.addEventListener('click', skipToVirtual);
  });

  root.KWCalibrate = {
    start: start,
    setStep: setStep,
    nextStep: nextStep,
    skipToVirtual: skipToVirtual
  };

})(typeof self !== 'undefined' ? self : window);
