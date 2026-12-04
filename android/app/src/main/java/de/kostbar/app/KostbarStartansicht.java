package de.kostbar.app;

import android.app.Activity;
import android.graphics.Color;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class KostbarStartansicht {
    private static final long TEXT_SICHTBAR_AB_MS = 240;
    private static final Pattern START_STIL = Pattern.compile("<style id=\"kostbar-startstil\">.*?</style>", Pattern.DOTALL);
    private static final Pattern START_INHALT = Pattern.compile("<!-- kostbar-start-anfang -->(.*?)<!-- kostbar-start-ende -->", Pattern.DOTALL);
    private static final String ERSTE_ANSICHT = """
        (() => {
            if (location.href === 'about:blank' || document.readyState === 'loading' || !document.body) return false;
            if (window.__kostbarWidgetAbgleichBereit || document.getElementById('kostbar-start')) return false;
            const main = document.getElementById('main');
            if (location.origin !== 'https://beispiel.de' || !main) return document.readyState === 'complete';
            const ansicht = history.state?.view;
            const inhalt = ansicht === 'heute'
                ? main.querySelector('.heute-bilanz, .nv-error-card')
                : main.firstElementChild;
            return !!inhalt && inhalt.getBoundingClientRect().height > 0;
        })()
        """;

    private final WebView app;
    private final long beginn = SystemClock.uptimeMillis();
    private final Runnable pruefung = this::aufErsteAnsichtWarten;
    private final boolean warmerStart;
    private WebView startseite;

    KostbarStartansicht(Activity activity, WebView app) {
        this(activity, app, null);
    }

    KostbarStartansicht(Activity activity, WebView app, Runnable nachEinblenden) {
        this.app = app;
        warmerStart = nachEinblenden != null;
        String html = startHtml(activity);
        if (html == null) {
            if (nachEinblenden != null) nachEinblenden.run();
            return;
        }

        startseite = new WebView(activity);
        if (warmerStart) startseite.setAlpha(0f);
        startseite.setBackgroundColor(Color.rgb(15, 16, 19));
        startseite.getSettings().setBlockNetworkLoads(true);
        activity.addContentView(startseite, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        startseite.loadDataWithBaseURL("file:///android_asset/public/", html, "text/html", "UTF-8", null);
        if (warmerStart) {
            startseite.animate().alpha(1f).setDuration(120).withEndAction(() -> {
                nachEinblenden.run();
                app.post(pruefung);
            }).start();
        } else {
            app.post(pruefung);
        }
    }

    static String leseAsset(Activity activity, String pfad) {
        try (InputStreamReader reader = new InputStreamReader(
                activity.getAssets().open(pfad), StandardCharsets.UTF_8)) {
            StringBuilder dokument = new StringBuilder();
            char[] chars = new char[2048];
            for (int n; (n = reader.read(chars)) != -1;) dokument.append(chars, 0, n);
            return dokument.toString();
        } catch (IOException fehler) {
            return null;
        }
    }

    private static String startHtml(Activity activity) {
        // Die Live-WebView behält ihre Origin und ihr Konto. Die Ladeansicht kommt aus dem APK-Asset.
        String dokument = leseAsset(activity, "public/index.html");
        if (dokument == null) return null;
        Matcher stil = START_STIL.matcher(dokument);
        Matcher inhalt = START_INHALT.matcher(dokument);
        if (!stil.find() || !inhalt.find()) return null;
        return "<!doctype html><html lang=\"de\"><head><meta charset=\"utf-8\">"
            + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">"
            + stil.group() + "</head><body>" + inhalt.group(1) + "</body></html>";
    }

    private void aufErsteAnsichtWarten() {
        if (startseite == null) return;
        app.evaluateJavascript(ERSTE_ANSICHT, berechnet -> {
            if (startseite == null) return;
            if ("true".equals(berechnet)) {
                app.postVisualStateCallback(0, new WebView.VisualStateCallback() {
                    @Override
                    public void onComplete(long requestId) {
                        ausblenden();
                    }
                });
            } else {
                app.postDelayed(pruefung, 80);
            }
        });
    }

    private void ausblenden() {
        if (startseite == null) return;
        if (!warmerStart && SystemClock.uptimeMillis() - beginn < TEXT_SICHTBAR_AB_MS) {
            schliessen();
        } else {
            startseite.animate().alpha(0f).setDuration(220).withEndAction(this::schliessen).start();
        }
    }

    void schliessen() {
        app.removeCallbacks(pruefung);
        if (startseite == null) return;
        WebView overlay = startseite;
        startseite = null;
        overlay.animate().cancel();
        if (overlay.getParent() instanceof ViewGroup parent) parent.removeView(overlay);
        overlay.destroy();
    }
}
