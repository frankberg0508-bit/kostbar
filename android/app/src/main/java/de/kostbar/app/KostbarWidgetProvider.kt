package de.kostbar.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.SweepGradient
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.webkit.CookieManager
import android.widget.RemoteViews
import androidx.core.graphics.ColorUtils
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.math.RoundingMode
import java.net.HttpURLConnection
import java.net.URL
import java.text.NumberFormat
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale
import kotlin.math.min
import kotlin.math.roundToInt

private const val BASE_URL = "https://beispiel.de"
private const val PREFS = "kostbar_widget"
private const val SNAPSHOT_KEY = "snapshot"
private const val WATER_REVISION = "water_revision"
private const val FARBEN_KEY = "app_farben"
private const val ACTION_WASSER_PLUS = "de.kostbar.app.widget.WASSER_PLUS"
private const val ACTION_WASSER_MINUS = "de.kostbar.app.widget.WASSER_MINUS"
private const val WATER_TARGET_ML = 2000
private const val MAX_ML = 5000
private const val WIDGET_TAP_ML = 250
private val BERLIN = ZoneId.of("Europe/Berlin")

private data class Snapshot(
    val date: String = "",
    val kcal: Double = 0.0,
    val kcalTarget: Double = 0.0,
    val protein: Double = 0.0,
    val proteinTarget: Double = 0.0,
    val fiber: Double = 0.0,
    val fiberTarget: Double = 0.0,
    val fat: Double = 0.0,
    val fatTarget: Double = 0.0,
    val carbs: Double = 0.0,
    val carbsTarget: Double = 0.0,
    val salt: Double? = null,
    val saltTarget: Double = 0.0,
    val waterMl: Int = 0,
    val waterTarget: Int = WATER_TARGET_ML,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("date", date)
        put("kcal", kcal)
        put("kcalTarget", kcalTarget)
        put("protein", protein)
        put("proteinTarget", proteinTarget)
        put("fiber", fiber)
        put("fiberTarget", fiberTarget)
        put("fat", fat)
        put("fatTarget", fatTarget)
        put("carbs", carbs)
        put("carbsTarget", carbsTarget)
        put("salt", salt ?: JSONObject.NULL)
        put("saltTarget", saltTarget)
        put("waterMl", waterMl)
        put("waterTarget", waterTarget)
    }

    companion object {
        fun fromJson(raw: String?): Snapshot {
            if (raw.isNullOrBlank()) return Snapshot()
            return try {
                val json = JSONObject(raw)
                Snapshot(
                    date = json.optString("date", ""),
                    kcal = json.optDouble("kcal", 0.0),
                    kcalTarget = json.optDouble("kcalTarget", 0.0),
                    protein = json.optDouble("protein", 0.0),
                    proteinTarget = json.optDouble("proteinTarget", 0.0),
                    fiber = json.optDouble("fiber", 0.0),
                    fiberTarget = json.optDouble("fiberTarget", 0.0),
                    fat = json.optDouble("fat", 0.0),
                    fatTarget = json.optDouble("fatTarget", 0.0),
                    carbs = json.optDouble("carbs", 0.0),
                    carbsTarget = json.optDouble("carbsTarget", 0.0),
                    salt = json.optDouble("salt").takeIf { it.isFinite() },
                    saltTarget = json.optDouble("saltTarget", 0.0),
                    waterMl = json.optInt("waterMl", 0),
                    waterTarget = json.optInt("waterTarget", WATER_TARGET_ML),
                )
            } catch (_: JSONException) {
                Snapshot()
            }
        }
    }
}

private data class WidgetFarben(
    val karte: Int,
    val hintergrund: Int,
    val text: Int,
    val leise: Int,
    val akzent: Int,
    val akzent2: Int,
    val warnung: Int,
    val wasser: Int,
    val kartenRaster: IntArray? = null,
) {
    companion object {
        private val standard = WidgetFarben(
            0xFF1A1B20.toInt(), 0xFF0F1013.toInt(), 0xFFECECF0.toInt(), 0xFFA9ABB4.toInt(),
            0xFF3DDC97.toInt(), 0xFF27D3F5.toInt(), 0xFFFF8290.toInt(), 0xFF84DBE5.toInt(),
        )

        fun lesen(json: String?): WidgetFarben = try {
            val farben = JSONArray(json ?: "[]")
            fun rgb(i: Int, fallback: Int): Int {
                val wert = farben.optInt(i, -1)
                return if (wert in 0..0xFFFFFF) wert or 0xFF000000.toInt() else fallback
            }
            val raster = farben.optJSONArray(8)?.takeIf { it.length() == 16 * 16 }?.let { pixel ->
                IntArray(pixel.length()) { index -> pixel.getInt(index).coerceIn(0, 0xFFFFFF) or 0xFF000000.toInt() }
            }
            WidgetFarben(rgb(0, standard.karte), rgb(1, standard.hintergrund), rgb(2, standard.text),
                rgb(3, standard.leise), rgb(4, standard.akzent), rgb(5, standard.akzent2),
                rgb(6, standard.warnung), rgb(7, standard.wasser), raster)
        } catch (_: JSONException) {
            standard
        }
    }
}

private object WidgetCache {
    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun farben(context: Context): WidgetFarben = WidgetFarben.lesen(prefs(context).getString(FARBEN_KEY, null))

    fun farbenSpeichern(context: Context, json: String?): Boolean {
        if (json == null || json.length > 3000 || !json.startsWith('[')) return false
        val prefs = prefs(context)
        if (json == prefs.getString(FARBEN_KEY, null)) return false
        prefs.edit().putString(FARBEN_KEY, json).apply()
        return true
    }

    @Synchronized
    fun read(context: Context): Snapshot = Snapshot.fromJson(prefs(context).getString(SNAPSHOT_KEY, null))

    @Synchronized
    fun write(context: Context, snapshot: Snapshot) {
        prefs(context).edit().putString(SNAPSHOT_KEY, snapshot.toJson().toString()).commit()
    }

    @Synchronized
    fun adjustWater(context: Context, date: String, delta: Int): Int {
        var snapshot = read(context)
        if (snapshot.date != date) snapshot = snapshot.copy(date = date, kcal = 0.0, protein = 0.0, fiber = 0.0, fat = 0.0, carbs = 0.0, salt = null, waterMl = 0)
        val alt = snapshot.waterMl
        val neu = (alt + delta).coerceIn(0, MAX_ML)
        val tatsaechlich = neu - alt
        if (tatsaechlich == 0) return 0
        val key = "pending:$date"
        val prefs = prefs(context)
        val vorgemerkt = (prefs.getInt(key, 0) + tatsaechlich).coerceIn(-MAX_ML, MAX_ML)
        val neuerStand = snapshot.copy(waterMl = neu, waterTarget = snapshot.waterTarget.takeIf { it > 0 } ?: WATER_TARGET_ML)
        val gespeichert = prefs.edit()
            .putInt(key, vorgemerkt)
            .putString(SNAPSHOT_KEY, neuerStand.toJson().toString())
            .commit()
        return if (gespeichert) tatsaechlich else 0
    }

    @Synchronized
    fun writeDiary(context: Context, date: String, json: JSONObject) {
        val totals = json.optJSONObject("totals") ?: JSONObject()
        val targets = json.optJSONObject("targets") ?: JSONObject()
        val alt = read(context)
        val neuerTag = alt.date != date
        write(
            context,
            alt.copy(
                date = date,
                kcal = totals.optDouble("kcal", 0.0),
                kcalTarget = targets.optDouble("kcal", 0.0),
                protein = totals.optDouble("protein", 0.0),
                proteinTarget = targets.optDouble("protein", 0.0),
                fiber = totals.optDouble("fiber", 0.0),
                fiberTarget = targets.optDouble("fiber", 0.0),
                fat = totals.optDouble("fat", 0.0),
                fatTarget = targets.optDouble("fat", 0.0),
                carbs = totals.optDouble("carbs", 0.0),
                carbsTarget = targets.optDouble("carbs", 0.0),
                salt = totals.optDouble("salt").takeIf { it.isFinite() },
                saltTarget = targets.optDouble("salt", 0.0),
                waterMl = if (neuerTag) 0 else alt.waterMl,
                waterTarget = alt.waterTarget.takeIf { it > 0 } ?: WATER_TARGET_ML,
            ),
        )
    }

    @Synchronized
    fun writeWaterIfClean(context: Context, date: String, ml: Int, targetMl: Int) {
        if (prefs(context).getInt("pending:$date", 0) != 0) return
        val alt = read(context)
        val neuerTag = alt.date != date
        write(
            context,
            alt.copy(
                date = date,
                kcal = if (neuerTag) 0.0 else alt.kcal,
                protein = if (neuerTag) 0.0 else alt.protein,
                fiber = if (neuerTag) 0.0 else alt.fiber,
                fat = if (neuerTag) 0.0 else alt.fat,
                carbs = if (neuerTag) 0.0 else alt.carbs,
                salt = if (neuerTag) 0.0 else alt.salt,
                waterMl = ml.coerceIn(0, MAX_ML),
                waterTarget = targetMl.takeIf { it > 0 } ?: WATER_TARGET_ML,
            ),
        )
    }

    @Synchronized
    fun pendingDates(context: Context): List<String> =
        prefs(context).all.keys.filter { it.startsWith("pending:") }.map { it.removePrefix("pending:") }.sorted()

    @Synchronized
    fun pending(context: Context, date: String): Int = prefs(context).getInt("pending:$date", 0)

    fun waterRevision(context: Context): Long = prefs(context).getLong(WATER_REVISION, 0)

    @Synchronized
    fun consumePending(context: Context, date: String, delta: Int): Int {
        val key = "pending:$date"
        val rest = prefs(context).getInt(key, 0) - delta
        val editor = prefs(context).edit()
        if (rest == 0) editor.remove(key) else editor.putInt(key, rest.coerceIn(-MAX_ML, MAX_ML))
        if (delta != 0) editor.putLong(WATER_REVISION, waterRevision(context) + 1)
        editor.commit()
        return rest.coerceIn(-MAX_ML, MAX_ML)
    }
}

private data class WaterState(val ml: Int, val targetMl: Int)

private class ApiException(val code: Int, message: String) : IOException(message)

private object WidgetApi {
    fun diary(cookie: String, date: String): JSONObject = json(get("/api/diary?date=$date", cookie))

    fun water(cookie: String, date: String): WaterState {
        val json = json(get("/api/water?date=$date", cookie))
        return WaterState(json.optInt("ml", 0), json.optInt("target_ml", WATER_TARGET_ML))
    }

    fun addWater(cookie: String, date: String, ml: Int): WaterState {
        val body = JSONObject().put("date", date).put("ml", ml)
        val json = json(request("/api/water", "POST", cookie, body))
        return WaterState(json.optInt("ml", 0), json.optInt("target_ml", WATER_TARGET_ML))
    }

    private fun get(path: String, cookie: String): String = request(path, "GET", cookie, null)

    private fun json(text: String): JSONObject = try {
        JSONObject(text)
    } catch (_: JSONException) {
        throw IOException("Ungültige Antwort")
    }

    private fun request(path: String, method: String, cookie: String, body: JSONObject?): String {
        val verbindung = (URL(BASE_URL + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 6000
            readTimeout = 9000
            instanceFollowRedirects = true
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Cookie", cookie)
        }
        try {
            if (body != null) {
                verbindung.doOutput = true
                verbindung.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                verbindung.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = verbindung.responseCode
            val typ = verbindung.contentType.orEmpty()
            if (code in 200..299 && typ.contains("text/html", ignoreCase = true)) {
                throw ApiException(401, "Anmeldung erforderlich")
            }
            val strom = if (code in 200..299) verbindung.inputStream else verbindung.errorStream
            val text = strom?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) throw ApiException(code, "HTTP $code")
            return text
        } finally {
            verbindung.disconnect()
        }
    }
}

private fun widgetIds(context: Context, provider: Class<out AppWidgetProvider>): IntArray =
    AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, provider))

private object WidgetWork {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mutex = Mutex()
    private val renderLock = Any()

    fun renderCurrent(context: Context, authenticated: Boolean) {
        synchronized(renderLock) {
            WidgetRenderer.renderAll(context, WidgetCache.read(context), authenticated)
        }
    }

    fun refresh(context: Context, danach: Runnable? = null) {
        val app = context.applicationContext
        if (widgetIds(app, KostbarWidgetProvider::class.java).isEmpty() &&
            widgetIds(app, KostbarKompaktWidgetProvider::class.java).isEmpty()) return
        scope.launch {
            try {
                sync(app)
            } catch (_: Exception) {
                // Ein einzelner fehlgeschlagener Lauf darf den nächsten nicht blockieren.
            } finally {
                if (danach != null) withContext(Dispatchers.Main) { danach.run() }
            }
        }
    }

    suspend fun sync(context: Context) = mutex.withLock {
        val cookie = withContext(Dispatchers.Main) { leseCookie() }
        if (cookie.isNullOrBlank()) {
            renderCurrent(context, false)
            return@withLock
        }

        var angemeldet = true
        try {
            flushPending(context, cookie)
        } catch (fehler: ApiException) {
            if (fehler.code == 401 || fehler.code == 403) angemeldet = false
        } catch (_: IOException) {
            // Offline: der optimistische Stand bleibt sichtbar.
        }
        if (!angemeldet) {
            renderCurrent(context, false)
            return@withLock
        }

        val date = heute()
        if (WidgetCache.pending(context, date) == 0) {
            try {
                val wasser = WidgetApi.water(cookie, date)
                WidgetCache.writeWaterIfClean(context, date, wasser.ml, wasser.targetMl)
            } catch (fehler: ApiException) {
                if (fehler.code == 401 || fehler.code == 403) angemeldet = false
            } catch (_: IOException) {
                // Cache behalten.
            }
        }

        if (angemeldet) {
            try {
                WidgetCache.writeDiary(context, date, WidgetApi.diary(cookie, date))
            } catch (fehler: ApiException) {
                if (fehler.code == 401 || fehler.code == 403) angemeldet = false
            } catch (_: IOException) {
                // Cache behalten.
            }
        }

        renderCurrent(context, angemeldet)
    }

    private suspend fun flushPending(context: Context, cookie: String) {
        for (date in WidgetCache.pendingDates(context)) {
            val delta = WidgetCache.pending(context, date)
            if (delta == 0) {
                WidgetCache.consumePending(context, date, 0)
                continue
            }
            val wasser = WidgetApi.addWater(cookie, date, delta)
            val rest = WidgetCache.consumePending(context, date, delta)
            if (rest == 0 && date == heute()) {
                WidgetCache.writeWaterIfClean(context, date, wasser.ml, wasser.targetMl)
            }
        }
    }
}

private object WidgetRenderer {
    private const val BITMAP_SIZE = 384

    fun renderAll(context: Context, snapshot: Snapshot, authenticated: Boolean) {
        val manager = AppWidgetManager.getInstance(context)
        val widgets = widgetIds(context, KostbarWidgetProvider::class.java).map { it to false } +
            widgetIds(context, KostbarKompaktWidgetProvider::class.java).map { it to true }
        if (widgets.isEmpty()) return

        val heute = heute()
        val frisch = authenticated && snapshot.date == heute
        val stand = if (frisch) snapshot else snapshot.copy(date = heute, kcal = 0.0, protein = 0.0, fiber = 0.0, fat = 0.0, carbs = 0.0, salt = null, waterMl = 0)

        val farben = WidgetCache.farben(context)
        val ring = ringBitmap(stand, frisch, farben)
        val kartenhintergrund = farben.kartenRaster?.let { Bitmap.createBitmap(it, 16, 16, Bitmap.Config.ARGB_8888) }
        for ((id, kompakt) in widgets) {
            val optionen: Bundle = manager.getAppWidgetOptions(id)
            val breite = optionen.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, if (kompakt) 100 else 320)
            val hoehe = optionen.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110)
            val kompaktSeite = min(breite, hoehe).takeIf { it > 0 }?.toFloat() ?: 100f
            val skalierung = if (kompakt) (kompaktSeite / 155f).coerceAtLeast(0.65f)
                else breiteWidgetSkalierung(breite, hoehe)
            val layout = if (kompakt) R.layout.kostbar_widget_kompakt else R.layout.kostbar_widget

            val views = RemoteViews(context.packageName, layout)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                views.setColorStateList(R.id.widget_flaeche, "setBackgroundTintList", ColorStateList.valueOf(farben.karte))
                if (kompakt) {
                    views.setViewLayoutWidth(R.id.widget_flaeche, kompaktSeite, TypedValue.COMPLEX_UNIT_DIP)
                    views.setViewLayoutHeight(R.id.widget_flaeche, kompaktSeite, TypedValue.COMPLEX_UNIT_DIP)
                }
            } else {
                views.setInt(R.id.widget_flaeche, "setBackgroundColor", farben.karte)
            }
            views.setImageViewBitmap(R.id.widget_kartenhintergrund, kartenhintergrund)
            views.setImageViewBitmap(R.id.widget_ring, ring)
            views.setContentDescription(
                R.id.widget_ring,
                if (frisch) "Kalorien ${gram(stand.kcal)} von ${gram(stand.kcalTarget)}" else "Kalorienverlauf",
            )

            if (!kompakt) {
                val werte = mapOf(
                    R.id.widget_wert_protein to macro(stand.protein, stand.proteinTarget),
                    R.id.widget_wert_fiber to macro(stand.fiber, stand.fiberTarget),
                    R.id.widget_wert_fat to macro(stand.fat, stand.fatTarget),
                    R.id.widget_wert_carbs to macro(stand.carbs, stand.carbsTarget),
                    R.id.widget_wert_salt to macro(stand.salt, stand.saltTarget, 2),
                    R.id.widget_wert_water to "${liter(stand.waterMl, 2)} / ${liter(stand.waterTarget, 1)} l",
                )
                for ((wertId, wert) in werte) {
                    views.setTextViewText(wertId, if (frisch) wert else "—")
                    views.setTextColor(wertId, farben.text)
                    views.setTextViewTextSize(wertId, TypedValue.COMPLEX_UNIT_SP, 17f * skalierung)
                }
                val beschriftungSp = seitenBeschriftungSp(context, breite, 16.5f * skalierung)
                for (label in intArrayOf(R.id.widget_label_protein, R.id.widget_label_fiber, R.id.widget_label_fat,
                    R.id.widget_label_carbs, R.id.widget_label_salt, R.id.widget_label_water)) {
                    views.setTextColor(label, farben.leise)
                    views.setTextViewTextSize(label, TypedValue.COMPLEX_UNIT_SP, beschriftungSp)
                }
                views.setProgressBar(R.id.widget_protein_balken, 100, fortschritt(stand.protein, stand.proteinTarget), false)
                views.setProgressBar(R.id.widget_fiber_balken, 100, fortschritt(stand.fiber, stand.fiberTarget), false)
                views.setProgressBar(R.id.widget_fat_balken, 100, fortschritt(stand.fat, stand.fatTarget), false)
                views.setProgressBar(R.id.widget_carbs_balken, 100, fortschritt(stand.carbs, stand.carbsTarget), false)
                views.setProgressBar(R.id.widget_salt_balken, 100, fortschritt(stand.salt, stand.saltTarget), false)
                val wasserAnteil = if (frisch) (stand.waterMl.toDouble() / stand.waterTarget.coerceAtLeast(1) * 100).roundToInt() else 0
                views.setProgressBar(R.id.widget_wasser_balken, 100, wasserAnteil.coerceIn(0, 100), false)
            }

            views.setTextColor(R.id.widget_wasser_label, farben.leise)
            views.setTextColor(R.id.widget_wasser_ziel, farben.leise)
            views.setTextColor(R.id.widget_wasser_wert, farben.text)
            views.setTextViewText(R.id.widget_wasser_label, context.getString(R.string.widget_wasser))
            if (authenticated) {
                views.setTextViewText(R.id.widget_wasser_wert, if (frisch) "${liter(stand.waterMl, 2)} l" else "0,00 l")
                views.setTextViewText(R.id.widget_wasser_ziel, "von ${liter(stand.waterTarget, 1)} l")
                views.setViewVisibility(R.id.widget_wasser_ziel, View.VISIBLE)
            } else {
                views.setTextViewText(R.id.widget_wasser_wert, context.getString(R.string.widget_bitte_app))
                views.setViewVisibility(R.id.widget_wasser_ziel, View.GONE)
            }

            val wasserLabelSp = if (kompakt) 8f else 13f
            val wasserWertSp = if (!authenticated) 9.2f else if (kompakt) 17f else 22.5f
            val wasserZielSp = if (kompakt) 8.3f else 12f
            views.setTextViewTextSize(R.id.widget_wasser_label, TypedValue.COMPLEX_UNIT_SP, wasserLabelSp * skalierung)
            views.setTextViewTextSize(R.id.widget_wasser_wert, TypedValue.COMPLEX_UNIT_SP, wasserWertSp * skalierung)
            views.setTextViewTextSize(R.id.widget_wasser_ziel, TypedValue.COMPLEX_UNIT_SP, wasserZielSp * skalierung)

            val appIntent = appPending(context)
            val plusIntent = if (authenticated) broadcastPending(context, ACTION_WASSER_PLUS, 11) else appIntent
            val minusIntent = if (authenticated) broadcastPending(context, ACTION_WASSER_MINUS, 12) else appIntent
            views.setOnClickPendingIntent(R.id.widget_zone_plus, plusIntent)
            // Mitte und, beim breiten Widget, die Makrospalten oeffnen die App.
            views.setOnClickPendingIntent(R.id.widget_zone_mitte, appIntent)
            if (!kompakt) {
                views.setOnClickPendingIntent(R.id.widget_makros_links, appIntent)
                views.setOnClickPendingIntent(R.id.widget_makros_rechts, appIntent)
            }
            views.setOnClickPendingIntent(R.id.widget_zone_minus, minusIntent)
            views.setContentDescription(R.id.widget_zone_plus, context.getString(R.string.widget_zone_plus))
            views.setContentDescription(R.id.widget_zone_mitte, context.getString(R.string.widget_zone_mitte))
            views.setContentDescription(R.id.widget_zone_minus, context.getString(R.string.widget_zone_minus))

            manager.updateAppWidget(id, views)
        }
    }

    private fun breiteWidgetSkalierung(breite: Int, hoehe: Int): Float {
        // Bis zur bisherigen großen Darstellung bleibt die Textgröße erhalten.
        val relativZurReferenz = min(breite / 587f, hoehe / 262f).coerceAtLeast(1f)
        val obergrenze = 1.35f * (1f + (relativZurReferenz - 1f) * 0.65f)
        return min(breite / 320f, hoehe / 125f).coerceIn(0.72f, obergrenze)
    }

    private fun seitenBeschriftungSp(context: Context, breiteDp: Int, wunschSp: Float): Float {
        val metrics = context.resources.displayMetrics
        val schrift = Paint().apply {
            textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, wunschSp, metrics)
        }
        val textBreite = schrift.measureText(context.getString(R.string.widget_carbs))
        // Je ein Viertel der Innenbreite für links und rechts. Platz für den Farbpunkt abziehen.
        val platzPx = (((breiteDp - 22f) / 4f) - 9f).coerceAtLeast(1f) * metrics.density
        return wunschSp * min(1f, platzPx / textBreite)
    }

    private fun fortschritt(ist: Double?, ziel: Double): Int =
        if (ist == null || ziel <= 0.0) 0 else (ist / ziel).coerceIn(0.0, 1.0).times(100).roundToInt()

    private fun ringBitmap(snapshot: Snapshot, frisch: Boolean, farben: WidgetFarben): Bitmap {
        val bitmap = Bitmap.createBitmap(BITMAP_SIZE, BITMAP_SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        val mitte = BITMAP_SIZE / 2f
        val strich = BITMAP_SIZE * 0.055f
        val kugelRadius = BITMAP_SIZE * 0.4125f
        val radius = kugelRadius + strich / 2f

        val spur = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = strich
            color = ColorUtils.blendARGB(farben.karte, farben.text, 0.18f)
        }
        canvas.drawCircle(mitte, mitte, radius, spur)

        val kcal = if (frisch) snapshot.kcal else 0.0
        val ziel = if (frisch) snapshot.kcalTarget else 0.0
        val anteil = if (ziel > 0) (kcal / ziel).coerceIn(0.0, 1.0) else 0.0
        if (anteil > 0.001) {
            val ueber = ziel > 0 && kcal > ziel
            val verlauf = if (ueber) {
                intArrayOf(farben.warnung, ColorUtils.blendARGB(farben.warnung, farben.text, 0.24f), farben.warnung)
            } else {
                intArrayOf(farben.akzent, farben.akzent2, farben.akzent)
            }
            val bogen = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = strich
                strokeCap = Paint.Cap.ROUND
                shader = SweepGradient(mitte, mitte, verlauf, null)
            }
            val rect = RectF(mitte - radius, mitte - radius, mitte + radius, mitte + radius)
            canvas.save()
            canvas.rotate(-90f, mitte, mitte)
            canvas.drawArc(rect, 0f, (360f * anteil).toFloat(), false, bogen)
            canvas.restore()
        }

        canvas.save()
        canvas.clipPath(Path().apply { addCircle(mitte, mitte, kugelRadius, Path.Direction.CW) })
        val kugel = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = RadialGradient(
                mitte, mitte - kugelRadius * 0.35f, kugelRadius * 1.5f,
                intArrayOf(farben.karte, farben.hintergrund), null, Shader.TileMode.CLAMP,
            )
        }
        canvas.drawCircle(mitte, mitte, kugelRadius, kugel)

        val wasserAnteil = if (frisch) {
            (snapshot.waterMl.toDouble() / snapshot.waterTarget.coerceAtLeast(1)).coerceIn(0.0, 1.0)
        } else {
            0.0
        }
        if (wasserAnteil > 0.0) {
            val oben = mitte + kugelRadius - (2f * kugelRadius * wasserAnteil).toFloat()
            val wasser = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    0f, oben, 0f, mitte + kugelRadius,
                    intArrayOf(ColorUtils.setAlphaComponent(farben.wasser, 45), ColorUtils.setAlphaComponent(farben.wasser, 110)),
                    null, Shader.TileMode.CLAMP,
                )
            }
            canvas.drawRect(mitte - kugelRadius, oben, mitte + kugelRadius, mitte + kugelRadius, wasser)
            val kante = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 1.4f
                color = ColorUtils.setAlphaComponent(farben.wasser, 140)
            }
            canvas.drawLine(mitte - kugelRadius, oben, mitte + kugelRadius, oben, kante)
        }
        canvas.restore()

        return bitmap
    }
}

open class KostbarWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetWork.renderCurrent(context, !leseCookie().isNullOrBlank())
        WidgetWork.refresh(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int, newOptions: Bundle) {
        WidgetWork.renderCurrent(context, !leseCookie().isNullOrBlank())
        WidgetWork.refresh(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_WASSER_PLUS -> wasserTipp(context, WIDGET_TAP_ML)
            ACTION_WASSER_MINUS -> wasserTipp(context, -WIDGET_TAP_ML)
            else -> super.onReceive(context, intent)
        }
    }

    private fun wasserTipp(context: Context, delta: Int) {
        if (leseCookie().isNullOrBlank()) return
        val date = heute()
        if (WidgetCache.adjustWater(context, date, delta) == 0) return
        WidgetWork.renderCurrent(context, true)
        val pending = goAsync()
        WidgetWork.scope.launch {
            try {
                WidgetWork.sync(context)
            } catch (_: Exception) {
                // Der optimistische Stand und der Puffer bleiben erhalten.
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        @JvmStatic
        fun aktualisieren(context: Context, danach: Runnable) {
            WidgetWork.renderCurrent(context, !leseCookie().isNullOrBlank())
            WidgetWork.refresh(context, danach)
        }

        @JvmStatic
        fun appVerlassen(context: Context) = WidgetWork.refresh(context)

        @JvmStatic
        fun wasserRevision(context: Context): Long = WidgetCache.waterRevision(context)

        @JvmStatic
        fun appFarbenUebernehmen(context: Context, json: String?) {
            if (WidgetCache.farbenSpeichern(context, json)) {
                WidgetWork.renderCurrent(context, !leseCookie().isNullOrBlank())
            }
        }
    }
}

class KostbarKompaktWidgetProvider : KostbarWidgetProvider()

private fun heute(): String = LocalDate.now(BERLIN).toString()

private fun leseCookie(): String? = try {
    CookieManager.getInstance().getCookie(BASE_URL)
} catch (_: Exception) {
    null
}

private fun appPending(context: Context): PendingIntent {
    val intent = Intent(context, MainActivity::class.java).apply {
        action = Intent.ACTION_MAIN
        addCategory(Intent.CATEGORY_LAUNCHER)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    return PendingIntent.getActivity(context, 10, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
}

private fun broadcastPending(context: Context, action: String, requestCode: Int): PendingIntent {
    val intent = Intent(context, KostbarWidgetProvider::class.java).setAction(action)
    return PendingIntent.getBroadcast(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
}

private fun gram(wert: Double, stellen: Int = 0): String = NumberFormat.getNumberInstance(Locale.GERMANY).apply {
    maximumFractionDigits = stellen
    roundingMode = RoundingMode.HALF_UP
}.format(wert)

private fun macro(ist: Double?, ziel: Double, stellen: Int = 0): String {
    val wert = ist?.let { gram(it, stellen) } ?: "—"
    return if (ziel > 0) "$wert / ${gram(ziel, stellen)} g" else ist?.let { "$wert g" } ?: wert
}

private fun liter(ml: Int, stellen: Int): String = String.format(Locale.GERMANY, "%.${stellen}f", ml / 1000.0)
