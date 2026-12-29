package app.soundexplorer;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;

/** 소리를 내는 웹 화면. 화면(Activity)이 닫혀도 살아 있도록 앱 전체에서 하나만 둔다. */
final class Web {
    static WebView view;

    static WebView get(Context context) {
        if (view != null) return view;
        final Context app = context.getApplicationContext();
        view = new WebView(app) {
            // 화면이 잠겨도 페이지는 계속 보이는 것으로 알게 해 속도 제한을 피한다
            @Override protected void onWindowVisibilityChanged(int visibility) {
                super.onWindowVisibilityChanged(View.VISIBLE);
            }
        };
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setMediaPlaybackRequiresUserGesture(false);
        view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        view.addJavascriptInterface(new Bridge(app), "App");
        String page = read(app, "index.html").replaceFirst("<script>",
                java.util.regex.Matcher.quoteReplacement("<script>" + read(app, "bridge.js") + "</script>\n<script>"));
        view.loadDataWithBaseURL("https://app.soundexplorer.invalid/", page, "text/html", "utf-8", null);
        return view;
    }

    static void eval(String js) {
        if (view != null) view.evaluateJavascript(js, null);
    }

    private static String read(Context c, String name) {
        try (InputStream in = c.getAssets().open(name)) {
            return text(in);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String text(InputStream in) throws java.io.IOException {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, "UTF-8"));
        StringBuilder s = new StringBuilder();
        char[] buf = new char[8192];
        for (int n; (n = r.read(buf)) > 0; ) s.append(buf, 0, n);
        return s.toString();
    }

    public static final class Bridge {
        private final Context app;
        private final File log;

        Bridge(Context app) {
            this.app = app;
            log = new File(app.getFilesDir(), "log.txt");
            if (log.length() > 1500000) trim();
        }

        // 너무 커지면 지우지 않고 뒤쪽만 남긴다
        private void trim() {
            String all = readLog();
            String kept = all.substring(all.indexOf('\n', all.length() / 2) + 1);
            try (FileOutputStream out = new FileOutputStream(log, false)) {
                out.write(kept.getBytes("UTF-8"));
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface public void start() {
            app.startForegroundService(new Intent(app, SoundService.class));
        }

        @JavascriptInterface public void stop() {
            app.stopService(new Intent(app, SoundService.class));
        }

        @JavascriptInterface public void copy(String text) {
            ((ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE))
                    .setPrimaryClip(ClipData.newPlainText("소리 탐험 기록", text));
        }

        @JavascriptInterface public synchronized void appendLog(String line) {
            try (FileOutputStream out = new FileOutputStream(log, true)) {
                out.write((line + "\n").getBytes("UTF-8"));
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface public synchronized String readLog() {
            try (InputStream in = new FileInputStream(log)) {
                return text(in);
            } catch (Exception e) {
                return "";
            }
        }
    }
}
