package app.soundexplorer;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

public class MainActivity extends Activity {
    static boolean front;
    private FrameLayout root;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setFitsSystemWindows(true);
        WebView web = Web.get(this);
        if (web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
        root.addView(web);
        setContentView(root);
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                || (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else {
            askBattery();
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        askBattery();
    }

    // 절전 기능이 잠금 중의 앱을 멈추지 않도록 한 번 허용을 받는다
    private void askBattery() {
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        if (power.isIgnoringBatteryOptimizations(getPackageName())) return;
        try {
            startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + getPackageName())));
        } catch (Exception ignored) {
        }
    }

    @Override protected void onResume() {
        super.onResume();
        front = true;
    }

    @Override protected void onPause() {
        front = false;
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (Web.view != null && Web.view.getParent() == root) root.removeView(Web.view);
        super.onDestroy();
    }

    // 뒤로 가기는 닫지 않고 뒤로 보낸다
    @Override public void onBackPressed() {
        moveTaskToBack(true);
    }
}
