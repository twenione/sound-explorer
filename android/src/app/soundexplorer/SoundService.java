package app.soundexplorer;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import java.util.Locale;

/** 화면이 잠겨도 센서와 위치를 받아 소리 페이지에 넣어 주는 포그라운드 서비스. */
public class SoundService extends Service implements SensorEventListener, LocationListener {
    private static final String STOP = "app.soundexplorer.STOP";
    private static final int FRAME_MS = 50;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final StringBuilder samples = new StringBuilder();
    private final StringBuilder fixes = new StringBuilder();
    private SensorManager sensors;
    private LocationManager locations;
    private PowerManager power;
    private PowerManager.WakeLock wakeLock;
    private boolean running;
    private int sensorCount, fixCount;
    private long beatAt;

    private final Runnable frame = new Runnable() {
        @Override public void run() {
            Web.eval("window.__frame&&__frame([" + samples + "],[" + fixes + "])");
            samples.setLength(0);
            fixes.setLength(0);
            long now = SystemClock.elapsedRealtime();
            if (now - beatAt >= 30000) {
                beatAt = now;
                Web.eval("window.__beat&&__beat(" + sensorCount + "," + fixCount + ","
                        + power.isInteractive() + "," + MainActivity.front + ")");
                sensorCount = fixCount = 0;
            }
            handler.postDelayed(this, FRAME_MS);
        }
    };

    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            note(Intent.ACTION_SCREEN_OFF.equals(intent.getAction()) ? "화면 꺼짐" : "화면 켜짐");
        }
    };

    private void note(String text) {
        Web.eval("window.appNote&&appNote('" + text + "')");
    }

    @Override public void onCreate() {
        super.onCreate();
        sensors = (SensorManager) getSystemService(SENSOR_SERVICE);
        locations = (LocationManager) getSystemService(LOCATION_SERVICE);
        power = (PowerManager) getSystemService(POWER_SERVICE);
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (intent != null && STOP.equals(intent.getAction())) {
            Web.eval("document.getElementById('go').click()");
            return START_NOT_STICKY;
        }
        boolean located = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    | (located ? ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0));
        } else {
            startForeground(1, notification());
        }
        if (running) return START_NOT_STICKY;
        running = true;

        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "soundexplorer:run");
        wakeLock.acquire();
        Sensor accelerometer = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        if (accelerometer != null) sensors.registerListener(this, accelerometer, 16666, 0, handler);
        try {
            if (located) listen(); else note("위치 권한이 없음. 앱 설정에서 위치를 허용해 주세요.");
        } catch (SecurityException e) {
            note("정확한 위치 권한이 없음. 앱 설정에서 정확한 위치를 허용해 주세요.");
        }

        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        registerReceiver(screen, filter);
        beatAt = SystemClock.elapsedRealtime();
        handler.post(frame);
        note("앱 서비스 시작 (안드로이드 " + Build.VERSION.RELEASE + ", " + Build.MODEL.replace("'", "") + ")");
        return START_NOT_STICKY;
    }

    @SuppressWarnings("MissingPermission")
    private void listen() {
        boolean fused = Build.VERSION.SDK_INT >= 31 && locations.getAllProviders().contains("fused");
        String[] providers = fused ? new String[]{"fused"}
                : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER};
        for (String p : providers) {
            if (!locations.getAllProviders().contains(p)) continue;
            if (Build.VERSION.SDK_INT >= 31) {
                locations.requestLocationUpdates(p, new android.location.LocationRequest.Builder(1000)
                        .setQuality(android.location.LocationRequest.QUALITY_HIGH_ACCURACY).build(),
                        getMainExecutor(), this);
            } else {
                locations.requestLocationUpdates(p, 1000, 0, this, Looper.getMainLooper());
            }
        }
    }

    private Notification notification() {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        manager.createNotificationChannel(
                new NotificationChannel("run", "소리 재생", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1,
                new Intent(this, SoundService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, "run")
                .setSmallIcon(R.drawable.icon)
                .setContentTitle("소리 탐험")
                .setContentText("움직임에 맞춰 소리를 내는 중")
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "멈추기", stop).build())
                .build();
    }

    @Override public void onSensorChanged(SensorEvent e) {
        sensorCount++;
        if (samples.length() > 20000) samples.setLength(0);
        if (samples.length() > 0) samples.append(',');
        samples.append('[').append(e.timestamp / 1e9).append(',').append(e.values[0]).append(',')
                .append(e.values[1]).append(',').append(e.values[2]).append(']');
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {
    }

    @Override public void onLocationChanged(Location l) {
        fixCount++;
        if (fixes.length() > 0) fixes.append(',');
        fixes.append(String.format(Locale.US, "[%.7f,%.7f,%.1f,%s,%s,%s]",
                l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? l.getAccuracy() : 9999f,
                l.hasSpeed() ? String.valueOf(l.getSpeed()) : "null",
                l.hasAltitude() ? String.valueOf(l.getAltitude()) : "null",
                l.hasVerticalAccuracy() ? String.valueOf(l.getVerticalAccuracyMeters()) : "null"));
    }

    @Override public void onStatusChanged(String provider, int status, Bundle extras) {
    }

    @Override public void onProviderEnabled(String provider) {
    }

    @Override public void onProviderDisabled(String provider) {
        note("위치 기능이 꺼짐 (" + provider + ")");
    }

    @Override public void onDestroy() {
        if (running) {
            running = false;
            handler.removeCallbacks(frame);
            sensors.unregisterListener(this);
            locations.removeUpdates(this);
            unregisterReceiver(screen);
            wakeLock.release();
            note("앱 서비스 멈춤");
        }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) {
        return null;
    }
}
