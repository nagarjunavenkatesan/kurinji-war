import UIKit
import WebKit
import AVFoundation
import CoreLocation

/// Native iOS WKWebView host for Kurinji War — 1:1 UI/UX/gameplay clone of the Android app.
/// Shares the exact same `www/` bundle, 3D sculpted guns, 3D Armory, AR drones, AR Tag Friends,
/// and cross-platform 4G/5G Cloud Relay (Android <-> iPhone play in the exact same room!).
final class GameViewController: UIViewController, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate, CLLocationManagerDelegate {
    private var webView: WKWebView!
    private let locationManager = CLLocationManager()
    private let haptics = UIImpactFeedbackGenerator(style: .medium)
    private var lastLocation: CLLocation?
    private var eventQueue: [String] = []
    private let queueLock = NSLock()

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var preferredInterfaceOrientationForPresentation: UIInterfaceOrientation { .landscapeRight }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.031, green: 0.055, blue: 0.114, alpha: 1.0)
        UIApplication.shared.isIdleTimerDisabled = true
        haptics.prepare()

        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyBest

        let contentController = WKUserContentController()
        contentController.add(self, name: "kuriniji")
        let bridgeScript = WKUserScript(source: Self.nativeBridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: false)
        contentController.addUserScript(bridgeScript)

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")
        config.setValue(true, forKey: "allowUniversalAccessFromFileURLs")

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.uiDelegate = self
        webView.navigationDelegate = self
        view.addSubview(webView)

        requestCameraPermission()
        loadGame()
    }

    private func loadGame() {
        guard let wwwURL = Bundle.main.url(forResource: "www", withExtension: nil) else {
            return
        }
        let indexURL = wwwURL.appendingPathComponent("index.html")
        webView.loadFileURL(indexURL, allowingReadAccessTo: wwwURL)
    }

    private func enqueueEvent(_ obj: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: obj),
              let str = String(data: data, encoding: .utf8) else { return }
        queueLock.lock()
        if eventQueue.count < 500 { eventQueue.append(str) }
        queueLock.unlock()
    }

    private func requestCameraPermission() {
        AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
            self?.enqueueEvent(["type": "camera_permission", "granted": granted])
        }
    }

    // MARK: - WKUIDelegate (inline WebRTC rear camera permission on iOS 15+)
    @available(iOS 15.0, *)
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        decisionHandler(type == .camera ? .grant : .prompt)
    }

    // MARK: - WKScriptMessageHandler (native bridge from JS)
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "vibrate":
            let ms = (body["ms"] as? Int) ?? 20
            let style: UIImpactFeedbackGenerator.FeedbackStyle = ms >= 40 ? .heavy : (ms >= 20 ? .medium : .light)
            UIImpactFeedbackGenerator(style: style).impactOccurred()
        case "keepScreenOn":
            let on = (body["on"] as? Bool) ?? true
            UIApplication.shared.isIdleTimerDisabled = on
        case "requestCameraPermission":
            requestCameraPermission()
        case "requestLocationPermission":
            locationManager.requestWhenInUseAuthorization()
        case "getLocation":
            locationManager.requestLocation()
            if let loc = lastLocation {
                enqueueEvent([
                    "type": "location_update",
                    "lat": loc.coordinate.latitude,
                    "lon": loc.coordinate.longitude,
                    "acc": loc.horizontalAccuracy,
                    "ts": Int(loc.timestamp.timeIntervalSince1970 * 1000)
                ])
            }
        case "poll":
            queueLock.lock()
            let drained = eventQueue
            eventQueue.removeAll()
            queueLock.unlock()
            if !drained.isEmpty {
                let json = "[" + drained.joined(separator: ",") + "]"
                let escaped = json
                    .replacingOccurrences(of: "\\", with: "\\\\")
                    .replacingOccurrences(of: "'", with: "\\'")
                    .replacingOccurrences(of: "\n", with: "\\n")
                    .replacingOccurrences(of: "\r", with: "\\r")
                    .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
                    .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
                DispatchQueue.main.async { [weak self] in
                    self?.webView.evaluateJavaScript("window.__kwIosPush && window.__kwIosPush('\(escaped)')", completionHandler: nil)
                }
            }
        default:
            break
        }
    }

    // MARK: - CLLocationManagerDelegate
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        let granted = (status == .authorizedWhenInUse || status == .authorizedAlways)
        enqueueEvent(["type": "location_permission", "granted": granted])
        if granted { manager.requestLocation() }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last else { return }
        lastLocation = loc
        enqueueEvent([
            "type": "location_update",
            "lat": loc.coordinate.latitude,
            "lon": loc.coordinate.longitude,
            "acc": loc.horizontalAccuracy,
            "ts": Int(loc.timestamp.timeIntervalSince1970 * 1000)
        ])
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        enqueueEvent(["type": "location_problem", "reason": error.localizedDescription])
    }

    /// Injects a lightweight `window.KurinijiIOS` shim matching Android's bridge capabilities.
    /// Multiplayer runs over the exact same TLS WebSocket MQTT Cloud Relay (cross-play Android <-> iPhone!).
    private static let nativeBridgeJS = """
    (function(){
      var q = [];
      window.__kwIosPush = function(json){
        try {
          var arr = JSON.parse(json);
          if (Array.isArray(arr)) q = q.concat(arr);
        } catch(e){}
      };
      function post(msg){
        try { window.webkit.messageHandlers.kuriniji.postMessage(msg); } catch(e){}
      }
      window.KurinijiIOS = {
        isIOS: true,
        vibrate: function(ms){ post({ action: 'vibrate', ms: ms | 0 }); },
        keepScreenOn: function(on){ post({ action: 'keepScreenOn', on: !!on }); },
        requestCameraPermission: function(){ post({ action: 'requestCameraPermission' }); return true; },
        requestLocationPermission: function(){ post({ action: 'requestLocationPermission' }); return true; },
        getLocation: function(){ post({ action: 'getLocation' }); return '{}'; },
        poll: function(){
          post({ action: 'poll' });
          if (!q.length) return '[]';
          var out = JSON.stringify(q); q = []; return out;
        }
      };
    })();
    """
}
