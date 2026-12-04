package de.kostbar.app

import android.app.AlertDialog
import android.text.InputType
import android.widget.EditText
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(name = "OllamaCloud")
class OllamaCloudPlugin : Plugin() {
    private val executor = Executors.newSingleThreadExecutor()
    private val keyName = "ollama_api_key"
    private val prefsName = "kostbar_ki_secure"
    private val endpoint = "https://ollama.com/v1/chat/completions"

    private fun prefs() = EncryptedSharedPreferences.create(
        context,
        prefsName,
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )

    private fun hasKey(): Boolean = try {
        !prefs().getString(keyName, null).isNullOrBlank()
    } catch (_: Exception) {
        false
    }

    @PluginMethod
    fun hasKey(call: PluginCall) {
        call.resolve(JSObject().put("hasKey", hasKey()))
    }

    @PluginMethod
    fun clearKey(call: PluginCall) {
        try {
            prefs().edit().remove(keyName).apply()
            call.resolve(JSObject().put("hasKey", false))
        } catch (error: Exception) {
            call.reject("KI-Schlüssel konnte nicht gelöscht werden")
        }
    }

    @PluginMethod
    fun promptKey(call: PluginCall) {
        activity.runOnUiThread {
            val feld = EditText(context).apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                hint = "Ollama-Cloud-Schlüssel"
                setSingleLine(true)
            }
            val beantwortet = AtomicBoolean(false)
            val dialog = AlertDialog.Builder(context)
                .setTitle("KI-Schlüssel hinterlegen")
                .setMessage("Der Schlüssel bleibt verschlüsselt im Android-Keystore und wird nicht an die Web-Oberfläche zurückgegeben.")
                .setView(feld)
                .setNegativeButton("Abbrechen", null)
                .setPositiveButton("Speichern", null)
                .create()
            dialog.setOnCancelListener {
                if (beantwortet.compareAndSet(false, true)) call.resolve(JSObject().put("hasKey", hasKey()))
            }
            dialog.setOnDismissListener {
                if (beantwortet.compareAndSet(false, true)) call.resolve(JSObject().put("hasKey", hasKey()))
            }
            dialog.setOnShowListener {
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                    val schluessel = feld.text.toString().trim()
                    if (schluessel.length < 20) {
                        feld.error = "Der Schlüssel ist zu kurz."
                        return@setOnClickListener
                    }
                    try {
                        prefs().edit().putString(keyName, schluessel).apply()
                        if (beantwortet.compareAndSet(false, true)) {
                            call.resolve(JSObject().put("hasKey", true))
                        }
                        dialog.dismiss()
                    } catch (_: Exception) {
                        feld.error = "Der Schlüssel konnte nicht gespeichert werden."
                    }
                }
                dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener {
                    if (beantwortet.compareAndSet(false, true)) call.resolve(JSObject().put("hasKey", hasKey()))
                    dialog.dismiss()
                }
            }
            dialog.show()
            feld.requestFocus()
        }
    }

    @PluginMethod
    fun chat(call: PluginCall) {
        val key = try { prefs().getString(keyName, null) } catch (_: Exception) { null }
        if (key.isNullOrBlank()) {
            call.reject("Kein KI-Schlüssel hinterlegt")
            return
        }
        val messages = sanitizeMessages(call.getArray("messages"))
        if (messages.length() == 0) {
            call.reject("Bitte zuerst eine Nachricht schreiben")
            return
        }
        val model = call.getString("model")?.trim()?.takeIf { it.matches(Regex("^[A-Za-z0-9._:-]{1,80}$")) } ?: "gpt-oss:20b"
        executor.execute {
            try {
                val system = JSONObject().put("role", "system").put("content",
                    "Du bist der optionale Text-Assistent von Kostbar. Antworte auf Deutsch, knapp und ohne Diagnosen. " +
                        "Wenn du Lebensmittelvorschläge machst, darfst du zusätzlich ein JSON-Objekt mit schemaVersion=1 und " +
                        "suggestions=[{title,role,ingredients:[{name,amount,unit}],nutrition:{kcal,carbs,protein,fat,fiber}}] liefern. " +
                        "Die App prüft und validiert alles lokal; erfasse nichts ohne Bestätigung.")
                val nachrichten = JSONArray().put(system)
                for (i in 0 until messages.length()) nachrichten.put(messages.getJSONObject(i))
                val body = JSONObject()
                    .put("model", model)
                    .put("messages", nachrichten)
                    .put("stream", false)
                val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 20000
                    readTimeout = 90000
                    doOutput = true
                    setRequestProperty("content-type", "application/json")
                    setRequestProperty("accept", "application/json")
                    setRequestProperty("authorization", "Bearer $key")
                }
                try {
                    conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                    val status = conn.responseCode
                    if (status == 401 || status == 403) {
                        call.reject("KI-Schlüssel wurde abgelehnt")
                        return@execute
                    }
                    if (status !in 200..299) {
                        call.reject("Ollama Cloud antwortet mit $status")
                        return@execute
                    }
                    val text = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                    val antwort = JSONObject(text).getJSONArray("choices").getJSONObject(0)
                        .getJSONObject("message").optString("content", "").trim().take(20000)
                    if (antwort.isBlank()) {
                        call.reject("Ollama Cloud hat keine Textantwort geliefert")
                        return@execute
                    }
                    call.resolve(JSObject().put("text", antwort))
                } finally {
                    conn.disconnect()
                }
            } catch (_: Exception) {
                call.reject("Ollama Cloud ist nicht erreichbar")
            }
        }
    }

    private fun sanitizeMessages(roh: JSArray?): JSONArray {
        val out = JSONArray()
        if (roh == null) return out
        val start = maxOf(0, roh.length() - 20)
        for (i in start until roh.length()) {
            val item = roh.optJSONObject(i) ?: continue
            val role = item.optString("role")
            val content = item.optString("content").trim()
            if ((role != "user" && role != "assistant") || content.isBlank()) continue
            out.put(JSONObject().put("role", role).put("content", content.take(4000)))
        }
        return out
    }

    override fun handleOnDestroy() {
        executor.shutdownNow()
        super.handleOnDestroy()
    }
}
