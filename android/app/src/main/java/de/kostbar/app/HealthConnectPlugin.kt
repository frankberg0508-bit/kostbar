package de.kostbar.app

import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Mass
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

@CapacitorPlugin(name = "HealthConnect")
class HealthConnectPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var pendingPermissionType: String? = null
    private var lastWeightVersion = 0L

    private fun client(): HealthConnectClient? = try {
        if (HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE) {
            HealthConnectClient.getOrCreate(context)
        } else null
    } catch (_: Exception) {
        null
    }

    private fun statusText(): String = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "provider_update_required"
        else -> "unavailable"
    }

    private fun permissionsFor(type: String): Set<String> = when (type) {
        "steps" -> setOf(HealthPermission.getReadPermission(StepsRecord::class))
        "active_calories" -> setOf(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class))
        "weight" -> setOf(
            HealthPermission.getReadPermission(WeightRecord::class),
            HealthPermission.getWritePermission(WeightRecord::class),
        )
        "weight_read" -> setOf(HealthPermission.getReadPermission(WeightRecord::class))
        "weight_write" -> setOf(HealthPermission.getWritePermission(WeightRecord::class))
        "workouts" -> setOf(HealthPermission.getReadPermission(ExerciseSessionRecord::class))
        else -> emptySet()
    }

    private fun dayRange(dateText: String?): Pair<Instant, Instant>? = try {
        val zone = ZoneId.systemDefault()
        val day = LocalDate.parse(dateText ?: LocalDate.now(zone).toString())
        day.atStartOfDay(zone).toInstant() to day.plusDays(1).atStartOfDay(zone).toInstant()
    } catch (_: Exception) {
        null
    }

    private suspend fun grantedPermissions(): Set<String> = try {
        client()?.permissionController?.getGrantedPermissions() ?: emptySet()
    } catch (_: Exception) {
        emptySet()
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val status = statusText()
        call.resolve(JSObject().put("status", status).put("available", status == "available").put("weight_sync", true))
    }

    @PluginMethod
    fun permissions(call: PluginCall) {
        scope.launch {
            val granted = grantedPermissions()
            call.resolve(JSObject()
                .put("steps", granted.contains(HealthPermission.getReadPermission(StepsRecord::class)))
                .put("active_calories", granted.contains(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class)))
                .put("weight", granted.containsAll(permissionsFor("weight")))
                .put("weight_read", granted.contains(HealthPermission.getReadPermission(WeightRecord::class)))
                .put("weight_write", granted.contains(HealthPermission.getWritePermission(WeightRecord::class)))
                .put("workouts", granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class))))
        }
    }

    @PluginMethod
    @Synchronized
    fun requestPermission(call: PluginCall) {
        val type = call.getString("type") ?: ""
        val requested = permissionsFor(type)
        if (requested.isEmpty()) {
            call.resolve(JSObject().put("granted", false).put("type", type).put("message", "Unbekannte Health-Connect-Datenart"))
            return
        }
        if (pendingPermissionType != null) {
            call.resolve(JSObject().put("granted", false).put("type", type).put("status", "request_pending")
                .put("message", "Eine Health-Connect-Freigabe ist bereits geöffnet"))
            return
        }
        val health = client()
        if (health == null) {
            call.resolve(JSObject().put("granted", false).put("type", type).put("status", statusText())
                .put("message", "Health Connect ist auf diesem Gerät nicht verfügbar"))
            return
        }
        val contract = PermissionController.createRequestPermissionResultContract()
        val intent = contract.createIntent(context, requested)
        pendingPermissionType = type
        try {
            startActivityForResult(call, intent, "permissionResult")
        } catch (_: Exception) {
            pendingPermissionType = null
            call.resolve(JSObject().put("granted", false).put("type", type).put("message", "Freigabe konnte nicht geöffnet werden"))
        }
    }

    @ActivityCallback
    @Synchronized
    private fun permissionResult(call: PluginCall, result: ActivityResult) {
        val type = pendingPermissionType ?: call.getString("type") ?: ""
        pendingPermissionType = null
        scope.launch {
            val granted = grantedPermissions()
            val requested = permissionsFor(type)
            val ok = requested.isNotEmpty() && granted.containsAll(requested)
            call.resolve(JSObject().put("granted", ok).put("type", type)
                .put("message", if (ok) "freigegeben" else "nicht freigegeben"))
        }
    }

    @PluginMethod
    fun readSteps(call: PluginCall) {
        readDay(call, "steps") { health, start, end ->
            val granted = health.permissionController.getGrantedPermissions()
            if (!granted.contains(HealthPermission.getReadPermission(StepsRecord::class))) {
                return@readDay JSObject().put("granted", false).put("steps", 0).put("status", "not_granted")
            }
            val result = health.aggregate(AggregateRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(start, end),
            ))
            JSObject().put("granted", true).put("steps", result[StepsRecord.COUNT_TOTAL] ?: 0L)
        }
    }

    @PluginMethod
    fun readActiveCalories(call: PluginCall) {
        readDay(call, "active_calories") { health, start, end ->
            val granted = health.permissionController.getGrantedPermissions()
            if (!granted.contains(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class))) {
                return@readDay JSObject().put("granted", false).put("kcal", 0.0).put("status", "not_granted")
            }
            val result = health.aggregate(AggregateRequest(
                metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(start, end),
            ))
            val kcal = result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories ?: 0.0
            JSObject().put("granted", true).put("kcal", kcal)
        }
    }

    @PluginMethod
    fun readWeight(call: PluginCall) {
        readDay(call, "weight_read") { health, start, end ->
            val granted = health.permissionController.getGrantedPermissions()
            if (!granted.contains(HealthPermission.getReadPermission(WeightRecord::class))) {
                return@readDay JSObject().put("granted", false).put("weight_kg", null).put("status", "not_granted")
            }
            val records = health.readRecords(ReadRecordsRequest(
                recordType = WeightRecord::class,
                timeRangeFilter = TimeRangeFilter.between(start, end),
                ascendingOrder = false,
            )).records
            val latest = records.maxByOrNull { it.time }
            JSObject().put("granted", true)
                .put("weight_kg", latest?.weight?.inKilograms)
                .put("measured_at", latest?.time?.toString())
                .put("origin", latest?.metadata?.dataOrigin?.packageName)
                .put("is_own", latest?.metadata?.dataOrigin?.packageName == context.packageName)
                .put("client_record_id", latest?.metadata?.clientRecordId)
                .put("client_record_version", latest?.metadata?.clientRecordVersion)
                .put("modified_at", latest?.metadata?.lastModifiedTime?.toString())
        }
    }

    @PluginMethod
    fun readWorkouts(call: PluginCall) {
        readDay(call, "workouts") { health, start, end ->
            val granted = health.permissionController.getGrantedPermissions()
            if (!granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class))) {
                return@readDay JSObject().put("granted", false).put("workouts", com.getcapacitor.JSArray()).put("status", "not_granted")
            }
            val records = health.readRecords(ReadRecordsRequest(
                recordType = ExerciseSessionRecord::class,
                timeRangeFilter = TimeRangeFilter.between(start, end),
                ascendingOrder = false,
            )).records
            val list = com.getcapacitor.JSArray()
            for (record in records) {
                list.put(JSObject()
                    .put("exercise_type", record.exerciseType)
                    .put("sport", exerciseLabel(record.exerciseType))
                    .put("title", record.title)
                    .put("start", record.startTime.toString())
                    .put("end", record.endTime.toString())
                    .put("duration_min", (record.endTime.epochSecond - record.startTime.epochSecond) / 60.0))
            }
            JSObject().put("granted", true).put("workouts", list)
        }
    }

    @PluginMethod
    fun writeWeight(call: PluginCall) {
        val kg = call.getDouble("kg") ?: run {
            call.reject("Gewicht in Kilogramm fehlt")
            return
        }
        if (!kg.isFinite() || kg < 20.0 || kg > 400.0) {
            call.reject("Gewicht muss zwischen 20 und 400 kg liegen")
            return
        }
        val zone = ZoneId.systemDefault()
        val now = Instant.now()
        val day: LocalDate
        val measuredAt: Instant
        try {
            day = LocalDate.parse(call.getString("date") ?: LocalDate.now(zone).toString())
            val timestamp = call.getString("measured_at")
            measuredAt = if (timestamp != null) Instant.parse(timestamp)
                else if (day == now.atZone(zone).toLocalDate()) now
                else day.atTime(12, 0).atZone(zone).toInstant()
            require(measuredAt.atZone(zone).toLocalDate() == day)
        } catch (_: Exception) {
            call.reject("Gültiges Datum JJJJ-MM-TT und Messzeitpunkt im lokalen Tag erwartet")
            return
        }
        val suppliedVersion = (call.data.opt("version") as? Number)?.toDouble()
        if (call.data.has("version") && (suppliedVersion == null || !suppliedVersion.isFinite()
                || suppliedVersion < 0 || suppliedVersion > 9007199254740991.0 || suppliedVersion % 1.0 != 0.0)) {
            call.reject("Version muss eine nichtnegative sichere Ganzzahl sein")
            return
        }
        val version = suppliedVersion?.toLong() ?: synchronized(this) {
            lastWeightVersion = maxOf(now.toEpochMilli(), lastWeightVersion + 1)
            lastWeightVersion
        }
        val recordId = "kostbar:weight:$day"
        val health = client()
        if (health == null) {
            call.resolve(JSObject().put("written", false).put("status", statusText()).put("message", "Health Connect ist nicht verfügbar"))
            return
        }
        scope.launch {
            try {
                val granted = health.permissionController.getGrantedPermissions()
                if (!granted.contains(HealthPermission.getWritePermission(WeightRecord::class))) {
                    call.resolve(JSObject().put("written", false).put("granted", false).put("status", "not_granted"))
                    return@launch
                }
                val record = WeightRecord(
                    time = measuredAt,
                    zoneOffset = zone.rules.getOffset(measuredAt),
                    weight = Mass.kilograms(kg),
                    metadata = Metadata.manualEntry(clientRecordId = recordId, clientRecordVersion = version),
                )
                health.insertRecords(listOf(record))
                call.resolve(JSObject().put("written", true).put("granted", true).put("kg", kg)
                    .put("date", day.toString()).put("measured_at", measuredAt.toString())
                    .put("client_record_id", recordId).put("client_record_version", version))
            } catch (error: SecurityException) {
                call.resolve(JSObject().put("written", false).put("granted", false).put("status", "not_granted"))
            } catch (error: Exception) {
                call.reject(error.message ?: "Gewicht konnte nicht geschrieben werden")
            }
        }
    }

    private fun readDay(call: PluginCall, type: String, action: suspend (HealthConnectClient, Instant, Instant) -> JSObject) {
        val health = client()
        if (health == null) {
            call.resolve(JSObject().put("granted", false).put("status", statusText()).put("type", type))
            return
        }
        val dates = dayRange(call.getString("date"))
        if (dates == null) {
            call.reject("Datum JJJJ-MM-TT erwartet")
            return
        }
        scope.launch {
            try {
                val out = action(health, dates.first, dates.second)
                call.resolve(out.put("date", call.getString("date") ?: LocalDate.now().toString()))
            } catch (error: SecurityException) {
                call.resolve(JSObject().put("granted", false).put("status", "not_granted").put("type", type))
            } catch (error: Exception) {
                call.reject(error.message ?: "Health-Connect-Abfrage fehlgeschlagen")
            }
        }
    }

    // Die Konstanten für Sportarten ändern sich zwischen Health-Connect-Versionen.
    // Reflection hält den Build stabil und liefert trotzdem deutsche Namen, wo vorhanden.
    private fun exerciseLabel(type: Int): String {
        val namen = listOf(
            "EXERCISE_TYPE_WALKING" to "Gehen",
            "EXERCISE_TYPE_RUNNING" to "Laufen",
            "EXERCISE_TYPE_RUNNING_TREADMILL" to "Laufband",
            "EXERCISE_TYPE_BIKING" to "Radfahren",
            "EXERCISE_TYPE_BIKING_STATIONARY" to "Fahrrad ergometer",
            "EXERCISE_TYPE_SWIMMING_POOL" to "Schwimmen (Becken)",
            "EXERCISE_TYPE_SWIMMING_OPEN_WATER" to "Schwimmen (Freiwasser)",
            "EXERCISE_TYPE_STRENGTH_TRAINING" to "Krafttraining",
            "EXERCISE_TYPE_WEIGHTLIFTING" to "Gewichtheben",
            "EXERCISE_TYPE_HIKING" to "Wandern",
            "EXERCISE_TYPE_YOGA" to "Yoga",
            "EXERCISE_TYPE_PILATES" to "Pilates",
            "EXERCISE_TYPE_DANCING" to "Tanzen",
            "EXERCISE_TYPE_ELLIPTICAL" to "Crosstrainer",
            "EXERCISE_TYPE_ROWING" to "Rudern",
            "EXERCISE_TYPE_ROWING_MACHINE" to "Ruderergometer",
            "EXERCISE_TYPE_STAIR_CLIMBING" to "Treppensteigen",
            "EXERCISE_TYPE_STAIR_CLIMBING_MACHINE" to "Treppensteiger",
            "EXERCISE_TYPE_SOCCER" to "Fußball",
            "EXERCISE_TYPE_TENNIS" to "Tennis",
            "EXERCISE_TYPE_BADMINTON" to "Badminton",
            "EXERCISE_TYPE_BASKETBALL" to "Basketball",
            "EXERCISE_TYPE_VOLLEYBALL" to "Volleyball",
            "EXERCISE_TYPE_HANDBALL" to "Handball",
            "EXERCISE_TYPE_MARTIAL_ARTS" to "Kampfsport",
            "EXERCISE_TYPE_OTHER_WORKOUT" to "Sonstige Sportart",
        )
        return namen.firstNotNullOfOrNull { (feld, label) ->
            try {
                val wert = ExerciseSessionRecord::class.java.getField(feld).getInt(null)
                if (wert == type) label else null
            } catch (_: Exception) {
                null
            }
        } ?: "Sportart $type"
    }
}
