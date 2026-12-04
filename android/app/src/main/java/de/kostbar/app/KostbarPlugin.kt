package de.kostbar.app

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.webkit.CookieManager
import androidx.core.content.pm.PackageInfoCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

// Native Funktionen für den Kostbar-WebView.
@CapacitorPlugin(name = "Kostbar")
class KostbarPlugin : Plugin() {

    @PluginMethod
    fun appInfo(call: PluginCall) {
        try {
            @Suppress("DEPRECATION")
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            call.resolve(JSObject().apply {
                put("versionName", info.versionName)
                put("versionCode", PackageInfoCompat.getLongVersionCode(info).toString())
            })
        } catch (e: PackageManager.NameNotFoundException) {
            call.reject("Installierte App-Version konnte nicht gelesen werden", e)
        }
    }

    @PluginMethod
    fun openExternal(call: PluginCall) {
        val url = call.getString("url")
        if (url.isNullOrBlank()) {
            call.reject("url fehlt")
            return
        }
        val uri = Uri.parse(url)
        if (uri.scheme == "https" && uri.host == "beispiel.de" && uri.path == "/api/konto/google/start") {
            val hauptfenster = activity as? MainActivity
            if (hauptfenster == null) {
                call.reject("Das App-Fenster ist nicht verfügbar")
                return
            }
            hauptfenster.runOnUiThread {
                try {
                    hauptfenster.openGoogleLogin(uri)
                    call.resolve()
                } catch (e: Exception) {
                    call.reject("Konnte die Google-Anmeldung nicht öffnen", e)
                }
            }
            return
        }
        try {
            val absicht = Intent(Intent.ACTION_VIEW, uri)
            absicht.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(absicht)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Konnte die Seite nicht oeffnen", e)
        }
    }

    // Die WebView schreibt Cookie-Loeschungen verzoegert auf die Platte. Ohne Flush
    // ueberlebt ein Logout das Beenden der App.
    // Google-Login im Android-Auth-Tab starten (kein Chrome-Vollbild, kein Install-Pop-up).
    @PluginMethod
    fun loginMitGoogle(call: PluginCall) {
        val url = call.getString("url")
        if (url.isNullOrBlank()) {
            call.reject("url fehlt")
            return
        }
        val haupt = activity as? MainActivity
        if (haupt == null) {
            call.reject("Keine Activity")
            return
        }
        haupt.runOnUiThread { haupt.openGoogleLogin(Uri.parse(url)) }
        call.resolve()
    }

    @PluginMethod
    fun abmelden(call: PluginCall) {
        val hauptfenster = activity as? MainActivity
        if (hauptfenster == null) {
            call.reject("Das App-Fenster ist nicht verfügbar")
            return
        }
        hauptfenster.runOnUiThread {
            try {
                hauptfenster.abmeldungMerken()
                val manager = CookieManager.getInstance()
                val namen = listOf("kostbar_konto", "kostbar_zugang", "kostbar_oauth")
                var offen = namen.size
                var erfolgreich = true
                for (name in namen) {
                    manager.setCookie("https://beispiel.de",
                        "$name=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure; HttpOnly; SameSite=Lax") { angenommen ->
                        erfolgreich = erfolgreich && angenommen
                        offen--
                        if (offen == 0) {
                            if (!erfolgreich) {
                                call.reject("Sitzungscookies konnten nicht gelöscht werden")
                            } else {
                                try {
                                    manager.flush()
                                    call.resolve()
                                } catch (e: Exception) {
                                    call.reject("Abmeldung konnte nicht gesichert werden", e)
                                }
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                call.reject("Abmeldung konnte nicht abgeschlossen werden", e)
            }
        }
    }

    @PluginMethod
    fun flushCookies(call: PluginCall) {
        try {
            CookieManager.getInstance().flush()
            call.resolve()
        } catch (e: Exception) {
            call.reject("Cookies konnten nicht gesichert werden", e)
        }
    }

    @PluginMethod
    fun exit(call: PluginCall) {
        activity?.finish()
        call.resolve()
    }
}
