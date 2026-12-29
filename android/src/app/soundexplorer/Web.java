package app.soundexplorer;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.util.ArrayList;
import org.json.JSONArray;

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

        // 너무 커지면 오래된 실행 덩어리부터 지운다
        private void trim() {
            String all = readLog();
            int half = all.length() / 2;
            int start = all.indexOf(" 버전 ", half);
            int cut = start >= 0 ? all.lastIndexOf('\n', start) : all.indexOf('\n', half);
            String kept = all.substring(cut + 1);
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

        /** [[파일 이름, 내용], ...] 를 .txt 파일로 만들어 공유 창에 넘긴다. */
        @JavascriptInterface public void share(String json) {
            try {
                File dir = LogProvider.dir(app);
                File[] old = dir.listFiles();
                if (old != null) {
                    for (File f : old) {
                        if (System.currentTimeMillis() - f.lastModified() > 86400000L) f.delete();
                    }
                }
                JSONArray files = new JSONArray(json);
                ArrayList<Uri> uris = new ArrayList<Uri>();
                ClipData clip = null;
                for (int i = 0; i < files.length(); i++) {
                    JSONArray file = files.getJSONArray(i);
                    String name = new File(file.getString(0)).getName();
                    try (FileOutputStream out = new FileOutputStream(new File(dir, name))) {
                        out.write(file.getString(1).getBytes("UTF-8"));
                    }
                    Uri uri = LogProvider.uri(name);
                    uris.add(uri);
                    if (clip == null) clip = ClipData.newRawUri(name, uri);
                    else clip.addItem(new ClipData.Item(uri));
                }
                if (uris.isEmpty()) return;
                Intent send = new Intent(uris.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE);
                send.setType("text/plain");
                if (uris.size() == 1) send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                send.setClipData(clip);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                app.startActivity(Intent.createChooser(send, "기록 보내기")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION));
            } catch (Exception e) {
                appendLog("00:00:00 기록 보내기 실패: " + e.getClass().getSimpleName());
            }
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
