package de.kostbar.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.browser.auth.AuthTabIntent;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    private static final String HEUTE_OEFFEN = "location.origin === 'https://beispiel.de'"
            + " && !document.hidden && history.state?.view === 'heute' && !history.state.tiefe"
            + " && !document.querySelector('dialog[open], input:focus, textarea:focus, [contenteditable=true]:focus')";
    // Die Tagesbilanz entsteht erst nach dem Laden der Daten. Bis dahin liefert das
    // Farbskript null, deshalb wird es kurz nachgefasst statt nur einmal gelesen.
    private static final int FARBEN_VERSUCHE = 25;
    private static final long FARBEN_ABSTAND_MS = 400;
    private long angezeigteWidgetWasserRevision;
    // Ein Themenwechsel in der App laedt die Seite nicht neu. Damit das Widget trotzdem
    // mitzieht, wird die Kachelfarbe waehrend offener App regelmaessig nachgelesen.
    private static final long FARBEN_TAKT_MS = 3000;
    private final Handler farbenTakt = new Handler(Looper.getMainLooper());
    private final Runnable farbenTaktLauf = new Runnable() {
        @Override
        public void run() {
            if (getBridge() == null || !getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)) return;
            widgetFarbenLesen(getBridge().getWebView(), 1);
            farbenTakt.postDelayed(this, FARBEN_TAKT_MS);
        }
    };
    private boolean widgetWasserAbgleichLaeuft;
    private String widgetFarbenSkript;
    private KostbarStartansicht startansicht;
    private static final String ANMELDE_ZIEL = "https://beispiel.de/app-anmelden.html";
    private final ActivityResultLauncher<Intent> googleAnmeldung =
        AuthTabIntent.registerActivityResultLauncher(this, ergebnis -> {
            if (ergebnis.resultCode == AuthTabIntent.RESULT_OK && ergebnis.resultUri != null) {
                anmeldungPruefen(new Intent(Intent.ACTION_VIEW, ergebnis.resultUri));
            }
        });

    @Override
    public void onResume() {
        super.onResume();
        widgetFarbenLesen();
        farbenTakt.removeCallbacks(farbenTaktLauf);
        farbenTakt.postDelayed(farbenTaktLauf, FARBEN_TAKT_MS);
        widgetWasserInAppUebernehmen();
        KostbarWidgetProvider.aktualisieren(this, this::widgetWasserInAppUebernehmen);
    }

    @Override
    public void onStop() {
        farbenTakt.removeCallbacks(farbenTaktLauf);
        super.onStop();
        KostbarWidgetProvider.appVerlassen(this);
    }

    private void widgetFarbenLesen() {
        if (getBridge() != null) widgetFarbenLesen(getBridge().getWebView());
    }

    private void widgetFarbenLesen(WebView web) {
        widgetFarbenLesen(web, FARBEN_VERSUCHE);
    }

    private void widgetFarbenLesen(WebView web, int versuche) {
        if (web == null || widgetFarbenSkript == null) return;
        web.evaluateJavascript(widgetFarbenSkript, value -> {
            android.util.Log.d("KostbarWidget", "farben roh: " + (value == null ? "null" : value.substring(0, Math.min(90, value.length()))) + " len=" + (value == null ? 0 : value.length()));
            if (value != null && !"null".equals(value)) {
                KostbarWidgetProvider.appFarbenUebernehmen(this, value);
                return;
            }
            if (versuche > 1 && getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)) {
                web.postDelayed(() -> widgetFarbenLesen(web, versuche - 1), FARBEN_ABSTAND_MS);
            }
        });
    }

    private void widgetWasserInAppUebernehmen() {
        long revision = KostbarWidgetProvider.wasserRevision(this);
        if (revision == angezeigteWidgetWasserRevision || widgetWasserAbgleichLaeuft || getBridge() == null
                || !getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)) return;

        WebView web = getBridge().getWebView();
        widgetWasserAbgleichLaeuft = true;
        // Erst den Stand im Service Worker entwerten, dann die fertige Tagesansicht weich einblenden.
        web.evaluateJavascript("(() => { if (!navigator.onLine || !(" + HEUTE_OEFFEN + ")) return false;" + """
                window.__kostbarWidgetAbgleichBereit = false;
                const bereit = () => { window.__kostbarWidgetAbgleichBereit = true; };
                const worker = navigator.serviceWorker?.controller;
                if (!worker) { bereit(); return true; }
                const kanal = new MessageChannel();
                const timeout = setTimeout(bereit, 1200);
                kanal.port1.onmessage = () => {
                    clearTimeout(timeout);
                    kanal.port1.close();
                    bereit();
                };
                worker.postMessage({ type: 'CLEAR_API' }, [kanal.port2]);
                return true;
            })()
            """, result -> {
            if ("true".equals(result)) widgetWasserAbgleichWeiter(web, revision, 30);
            else widgetWasserAbgleichLaeuft = false;
        });
    }

    private void widgetWasserAbgleichWeiter(WebView web, long revision, int versuche) {
        if (versuche <= 0 || !getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)) {
            widgetWasserAbgleichLaeuft = false;
            return;
        }
        web.evaluateJavascript("(() => (" + HEUTE_OEFFEN + ") ? Boolean(window.__kostbarWidgetAbgleichBereit) : null)()", result -> {
            if ("false".equals(result)) {
                web.postDelayed(() -> widgetWasserAbgleichWeiter(web, revision, versuche - 1), 80);
            } else if ("true".equals(result)) {
                if (startansicht != null) startansicht.schliessen();
                startansicht = new KostbarStartansicht(this, web, () -> {
                    angezeigteWidgetWasserRevision = revision;
                    widgetWasserAbgleichLaeuft = false;
                    web.reload();
                });
            } else {
                widgetWasserAbgleichLaeuft = false;
            }
        });
    }

    @Override
    public void onPause() {
        widgetFarbenLesen();
        super.onPause();
        // Cookie-Loeschungen sofort sichern, sonst ist nach dem Abmelden + App-Beenden
        // das alte Cookie wieder da.
        CookieManager.getInstance().flush();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        widgetFarbenSkript = KostbarStartansicht.leseAsset(this, "widget-kartenfarben.js");
        registerPlugin(HealthConnectPlugin.class);
        registerPlugin(OllamaCloudPlugin.class);
        registerPlugin(KostbarPlugin.class);
        bridgeBuilder.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView web) {
                widgetFarbenLesen(web);
            }
        });
        super.onCreate(savedInstanceState);
        if (getBridge() != null) {
            // Sprachausgabe kommt aus dem Netz und startet nicht aus einer Geste heraus:
            // ohne diese Freigabe blockiert der WebView jedes audio.play().
            getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            KeyboardInsets.einrichten(this, getBridge().getWebView());
            startansicht = new KostbarStartansicht(this, getBridge().getWebView());
        }

        // Die Seite kennt Dialoge, Unterseiten und die aktuelle Tabwurzel.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                zurueck();
            }
        });

        // BridgeActivity.load() liefert auch den Start-Intent bereits an onNewIntent.
    }

    @Override
    public void onDestroy() {
        if (startansicht != null) startansicht.schliessen();
        super.onDestroy();
    }

    // Rueckweg der Google-Anmeldung: Chrome schickt kostbar://anmelden?code=... an die App.
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        anmeldungPruefen(intent);
    }

    public void abmeldungMerken() {
        if (!getPreferences(MODE_PRIVATE).edit().putBoolean("abgemeldet", true).commit()) {
            throw new IllegalStateException("Abmeldung konnte nicht gesichert werden");
        }
    }

    public void openGoogleLogin(Uri url) {
        if (!getPreferences(MODE_PRIVATE).edit().putBoolean("abgemeldet", false).commit()) {
            throw new IllegalStateException("Anmeldung konnte nicht gestartet werden");
        }
        Uri.Builder ziel = url.buildUpon().clearQuery()
            .appendQueryParameter("app", "1")
            .appendQueryParameter("auth", "1");
        String token = url.getQueryParameter("token");
        if (token != null) ziel.appendQueryParameter("token", token);
        new AuthTabIntent.Builder().build().launch(googleAnmeldung, ziel.build(), "kostbar");
    }

    private void anmeldungPruefen(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        if (getPreferences(MODE_PRIVATE).getBoolean("abgemeldet", false)) return;
        String code;
        try {
            Uri daten = intent.getData();
            if (!"kostbar".equals(daten.getScheme()) || !"anmelden".equals(daten.getHost())) return;
            code = daten.getQueryParameter("code");
        } catch (IllegalArgumentException | UnsupportedOperationException ungueltig) {
            return;
        }
        if (code == null || !code.matches("[A-Za-z0-9_-]{16,64}")) return;
        WebView web = getBridge() != null ? getBridge().getWebView() : null;
        if (web == null) return;
        intent.setData(null);
        String ziel = ANMELDE_ZIEL + "?code=" + Uri.encode(code);
        runOnUiThread(() -> web.loadUrl(ziel));
    }

    private void zurueck() {
        WebView web = getBridge() != null ? getBridge().getWebView() : null;
        if (web == null) {
            finish();
            return;
        }
        String frage = "(function(){"
            + "if(typeof window.__kostbarZurueck==='function'){return window.__kostbarZurueck();}"
            + "var s=history.state||{};"
            + "if(s.recht||s.dialog||s.overlay||s.tiefe>0){history.back();return 'zurueck';}"
            + "var d=Array.from(document.querySelectorAll('dialog[open]')).pop();"
            + "if(d&&typeof d.close==='function'){d.close();return 'zurueck';}"
            + "return 'fallback';})()";
        web.evaluateJavascript(frage, ergebnis -> {
            if ("\"exit\"".equals(ergebnis)) {
                finish();
            } else if ("\"fallback\"".equals(ergebnis)) {
                if (web.canGoBack()) web.goBack();
                else finish();
            }
        });
    }
}
