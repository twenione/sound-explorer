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
import android.telephony.CellInfo;
import android.telephony.CellInfoGsm;
import android.telephony.CellInfoLte;
import android.telephony.CellInfoNr;
import android.telephony.CellInfoWcdma;
import android.telephony.CellIdentityNr;
import android.telephony.TelephonyManager;
import java.util.List;
import java.util.Locale;

/** 화면이 잠겨도 센서와 위치를 받아 소리 페이지에 넣어 주는 포그라운드 서비스. */
public class SoundService extends Service implements SensorEventListener, LocationListener {
    private static final String STOP = "app.soundexplorer.STOP";
    private static final String TOGGLE = "app.soundexplorer.TOGGLE";
    private static final int FRAME_MS = 50;
    private static final int CELL_MS = 10000;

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

    // 기지국 번호와 신호 세기는 기록에만 남긴다 (판정과 소리에는 쓰지 않는다)
    private final Runnable cellTick = new Runnable() {
        @Override public void run() {
            readCells();
            handler.postDelayed(this, CELL_MS);
        }
    };

    @SuppressWarnings("MissingPermission")
    private void readCells() {
        try {
            TelephonyManager phone = (TelephonyManager) getSystemService(TELEPHONY_SERVICE);
            if (Build.VERSION.SDK_INT >= 29) {
                // 화면이 꺼지면 저장된 값이 오래되므로 새로 달라고 요청한다
                phone.requestCellInfoUpdate(getMainExecutor(), new TelephonyManager.CellInfoCallback() {
                    @Override public void onCellInfo(List<CellInfo> cells) {
                        noteCells(cells);
                    }

                    @Override public void onError(int code, Throwable detail) {
                        if (running) note("기지국: 읽지 못함 (" + code + ")");
                    }
                });
            } else {
                noteCells(phone.getAllCellInfo());
            }
        } catch (RuntimeException e) {
            note("기지국: 읽지 못함 (" + e.getClass().getSimpleName() + ")");
        }
    }

    private void noteCells(List<CellInfo> cells) {
        if (!running) return;
        StringBuilder used = new StringBuilder();
        StringBuilder near = new StringBuilder();
        int others = 0;
        long newest = 0;
        if (cells != null) {
            for (CellInfo c : cells) {
                long at = Build.VERSION.SDK_INT >= 30 ? c.getTimestampMillis() : c.getTimeStamp() / 1000000;
                newest = Math.max(newest, at);
                if (c.isRegistered()) {
                    used.append(used.length() > 0 ? " / " : "").append(describe(c, true));
                } else if (++others <= 3) {
                    near.append(others > 1 ? ", " : "").append(describe(c, false));
                }
            }
        }
        if (used.length() == 0) used.append("연결 없음");
        String age = newest > 0 ? (SystemClock.elapsedRealtime() - newest) / 1000 + "초 전 값" : "값 없음";
        note("기지국: " + used + " · 주변 " + others + (others > 0 ? " [" + near + "]" : "")
                + " · " + age + (power.isInteractive() ? "" : " · 화면 꺼짐"));
    }

    /** 연결된 기지국은 고유 번호까지, 주변은 구분 번호(pci)와 세기만. */
    private static String describe(CellInfo c, boolean full) {
        if (c instanceof CellInfoLte) {
            android.telephony.CellIdentityLte id = ((CellInfoLte) c).getCellIdentity();
            int dbm = ((CellInfoLte) c).getCellSignalStrength().getDbm();
            return "LTE " + (full ? "ci " + number(id.getCi()) + " tac " + number(id.getTac()) + " " : "")
                    + "pci " + number(id.getPci()) + " " + number(dbm) + "dBm";
        }
        if (Build.VERSION.SDK_INT >= 29 && c instanceof CellInfoNr) {
            CellIdentityNr id = (CellIdentityNr) ((CellInfoNr) c).getCellIdentity();
            int dbm = ((CellInfoNr) c).getCellSignalStrength().getDbm();
            String nci = id.getNci() == Long.MAX_VALUE ? "?" : String.valueOf(id.getNci());
            return "5G " + (full ? "nci " + nci + " tac " + number(id.getTac()) + " " : "")
                    + "pci " + number(id.getPci()) + " " + number(dbm) + "dBm";
        }
        if (c instanceof CellInfoWcdma) {
            android.telephony.CellIdentityWcdma id = ((CellInfoWcdma) c).getCellIdentity();
            return "3G " + (full ? "cid " + number(id.getCid()) + " lac " + number(id.getLac()) + " " : "")
                    + "psc " + number(id.getPsc()) + " "
                    + number(((CellInfoWcdma) c).getCellSignalStrength().getDbm()) + "dBm";
        }
        if (c instanceof CellInfoGsm) {
            android.telephony.CellIdentityGsm id = ((CellInfoGsm) c).getCellIdentity();
            return "2G " + (full ? "cid " + number(id.getCid()) + " lac " + number(id.getLac()) + " " : "")
                    + number(((CellInfoGsm) c).getCellSignalStrength().getDbm()) + "dBm";
        }
        return "기타";
    }

    private static String number(int value) {
        return value == Integer.MAX_VALUE ? "?" : String.valueOf(value);
    }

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
        if (intent != null && TOGGLE.equals(intent.getAction())) {
            Web.eval("window.appToggle&&appToggle()");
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
        if (located) handler.postDelayed(cellTick, 1000);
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
        PendingIntent toggle = PendingIntent.getService(this, 2,
                new Intent(this, SoundService.class).setAction(TOGGLE), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, "run")
                .setSmallIcon(R.drawable.icon)
                .setContentTitle("소리 탐험")
                .setContentText("움직임에 맞춰 소리를 내는 중")
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "소리 바꾸기", toggle).build())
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
            handler.removeCallbacks(cellTick);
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
