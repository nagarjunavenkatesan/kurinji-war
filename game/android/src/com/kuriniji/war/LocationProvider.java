package com.kuriniji.war;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Small GPS/network location helper built only on platform APIs (no Play Services).
 * One-shot updates are used so the radio is not kept awake when the player is not
 * searching for nearby games.
 */
public final class LocationProvider {
    public interface Callback {
        void onLocation(Map<String, Object> info);
    }

    private final Context context;
    private final LocationManager manager;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile Map<String, Object> last = null;
    private volatile long lastRequestAt = 0;
    private volatile boolean requestInFlight = false;

    public LocationProvider(Context context) {
        this.context = context.getApplicationContext();
        this.manager = (LocationManager) this.context.getSystemService(Context.LOCATION_SERVICE);
    }

    public boolean hasPermission() {
        if (Build.VERSION.SDK_INT < 23) return true;
        boolean fine = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        return fine || coarse;
    }

    private boolean fineGranted() {
        return Build.VERSION.SDK_INT < 23
                || context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    public Map<String, Object> getCached() {
        Map<String, Object> info = new LinkedHashMap<>();
        if (!hasPermission()) {
            info.put("ok", false);
            info.put("reason", "permission");
            return info;
        }
        Location best = bestLastKnown();
        if (best != null) {
            Map<String, Object> m = describe(best);
            long age = System.currentTimeMillis() - best.getTime();
            // Only hand back reasonably fresh fixes; otherwise request a new one.
            if (age < 30000) {
                last = m;
                info.putAll(m);
                info.put("ok", true);
                return info;
            }
        }
        if (last != null) {
            info.putAll(last);
            info.put("ok", true);
            info.put("stale", true);
            return info;
        }
        info.put("ok", false);
        info.put("reason", "pending");
        return info;
    }

    private Location bestLastKnown() {
        if (manager == null) return null;
        Location best = null;
        try {
            List<String> providers = manager.getProviders(true);
            for (String p : providers) {
                if ("passive".equals(p)) continue;
                Location l = manager.getLastKnownLocation(p);
                if (l == null) continue;
                if (best == null || l.getTime() > best.getTime()) best = l;
            }
        } catch (SecurityException ignored) {
        } catch (Exception ignored) {
        }
        return best;
    }

    private Map<String, Object> describe(Location l) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("lat", l.getLatitude());
        m.put("lon", l.getLongitude());
        m.put("acc", l.hasAccuracy() ? (double) l.getAccuracy() : -1.0);
        m.put("ts", l.getTime());
        m.put("provider", l.getProvider() == null ? "" : l.getProvider());
        return m;
    }

    /** Request a single fresh fix on a background handler thread. */
    public void requestSingle(final Callback callback) {
        if (!hasPermission()) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("ok", false);
            err.put("reason", "permission");
            if (callback != null) callback.onLocation(err);
            return;
        }
        if (manager == null) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("ok", false);
            err.put("reason", "unavailable");
            if (callback != null) callback.onLocation(err);
            return;
        }
        long now = System.currentTimeMillis();
        synchronized (this) {
            if (requestInFlight && now - lastRequestAt < 15000) return;
            requestInFlight = true;
            lastRequestAt = now;
        }
        main.post(() -> {
            boolean done = false;
            final boolean[] gotGps = {false};
            String[] order = fineGranted()
                    ? new String[]{LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER}
                    : new String[]{LocationManager.NETWORK_PROVIDER};
            // Query BOTH Network (fast indoors!) and GPS (precise outdoors!) in parallel.
            for (final String provider : order) {
                try {
                    if (!manager.isProviderEnabled(provider)) continue;
                    final LocationListener listener = new LocationListener() {
                        @Override
                        public void onLocationChanged(Location location) {
                            if (LocationManager.GPS_PROVIDER.equals(provider)) gotGps[0] = true;
                            else if (gotGps[0]) return; // don't overwrite a fresh GPS fix with coarser network fix
                            requestInFlight = false;
                            Map<String, Object> m = describe(location);
                            last = m;
                            Map<String, Object> out = new LinkedHashMap<>(m);
                            out.put("ok", true);
                            if (callback != null) callback.onLocation(out);
                        }

                        @Override
                        public void onStatusChanged(String provider, int status, Bundle extras) {
                        }

                        @Override
                        public void onProviderEnabled(String provider) {
                        }

                        @Override
                        public void onProviderDisabled(String provider) {
                        }
                    };
                    manager.requestSingleUpdate(provider, listener, Looper.getMainLooper());
                    done = true;
                } catch (SecurityException ignored) {
                } catch (Exception ignored) {
                }
            }
            if (done) {
                // Fallback: if neither provider replies within 10 s, return cached last-known if available.
                main.postDelayed(() -> {
                    synchronized (LocationProvider.this) {
                        if (!requestInFlight) return;
                        requestInFlight = false;
                    }
                    Location l = bestLastKnown();
                    Map<String, Object> out = new LinkedHashMap<>();
                    if (l != null) {
                        out.putAll(describe(l));
                        out.put("ok", true);
                        out.put("stale", true);
                    } else {
                        out.put("ok", false);
                        out.put("reason", "timeout");
                    }
                    if (callback != null) callback.onLocation(out);
                }, 10000);
            } else {
                requestInFlight = false;
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("ok", false);
                err.put("reason", "disabled");
                if (callback != null) callback.onLocation(err);
            }
        });
    }
}
