package de.kostbar.app

import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class PermissionsRationaleActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val text = TextView(this).apply {
            text = "Kostbar liest Health-Connect-Daten nur nach einer eigenen, einzeln erteilten Freigabe. " +
                "Schritte und Aktivitätskalorien dienen ausschließlich deinem lokalen Tagesbudget. " +
                "Gewicht und Workouts werden nur angezeigt, wenn du sie freigibst. " +
                "Gewicht schreibt die App nur nach deiner ausdrücklichen Eingabe. " +
                "Gesundheitsdaten verlassen das Gerät nicht. Du kannst jede Freigabe in Health Connect jederzeit widerrufen."
            textSize = 17f
            setPadding(48, 48, 48, 48)
        }
        setContentView(ScrollView(this).apply { addView(text) })
    }
}
