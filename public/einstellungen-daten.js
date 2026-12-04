window.ANIMA_EINSTELLUNGEN = [
 {
  "id": "general",
  "titel": "Agenten & Modelle",
  "unter": "Chat- und Gesprächsmodelle, Stimme, Darstellung",
  "karten": [
   {
    "titel": "Aktiver Agent & Kasten",
    "unter": "Schnellauswahl für das aktuelle Gespräch",
    "felder": [
     {
      "label": "Agent",
      "art": "auswahl",
      "optionen": []
     },
     {
      "label": "🛠 Agenten anlegen & verwalten → Entwicklung",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Darstellung & Figur",
    "unter": "Wissenskugel oder 3D-Human",
    "felder": [
     {
      "label": "Visuelle Darstellung",
      "art": "auswahl",
      "optionen": [
       "Knowledge-Kugel",
       "Human · Dashboard-Figur"
      ]
     },
     {
      "label": "Knowledge-Design",
      "art": "auswahl",
      "optionen": []
     },
     {
      "label": "Human-Figur",
      "art": "auswahl",
      "optionen": [
       "Männlich",
       "Weiblich"
      ]
     }
    ]
   },
   {
    "titel": "Chat & Delegation",
    "unter": "Arbeitsmodell, Denktiefe & Sub-Agenten",
    "felder": [
     {
      "label": "Standardmodell · Chat & Multi-Chat",
      "art": "auswahl",
      "optionen": [
       "Modelle werden geladen …"
      ]
     },
     {
      "label": "Denktiefe · Chat",
      "art": "auswahl",
      "optionen": [
       "Standard (hoch)",
       "Aus – am schnellsten",
       "Minimal",
       "Niedrig",
       "Mittel",
       "Hoch – gründlich, deutlich langsamer",
       "Sehr hoch",
       "Maximal",
       "Ultra",
       "Wie im Kästchen eingestellt"
      ]
     },
     {
      "label": "Sub-Agent-Modell · Hintergrund & Delegation",
      "art": "auswahl",
      "optionen": [
       "Modelle werden geladen …"
      ]
     }
    ]
   },
   {
    "titel": "Sprache & Gespräch",
    "unter": "STT-Erkennung, Antwortmodell & Stimme",
    "felder": [
     {
      "label": "Spracherkennung · Modell",
      "art": "auswahl",
      "optionen": [
       "Groq · whisper-large-v3 · Cloud, schnellste",
       "VoiceStudio · faster-whisper · lokal (B60)",
       "VoiceStudio · parakeet-openvino · lokal (B60)",
       "Lokal · large-v3-turbo · CPU",
       "Lokal · small · CPU, sparsam"
      ]
     },
     {
      "label": "Gesprächsmodell (Geschwindigkeit)",
      "art": "auswahl",
      "optionen": [
       "Modelle werden geladen …"
      ]
     },
     {
      "label": "Denktiefe · Gespräch",
      "art": "auswahl",
      "optionen": [
       "Standard (niedrig)",
       "Aus – am schnellsten",
       "Minimal",
       "Niedrig",
       "Mittel",
       "Hoch – gründlich, deutlich langsamer",
       "Sehr hoch",
       "Maximal",
       "Ultra",
       "Wie im Kästchen eingestellt"
      ]
     },
     {
      "label": "Sprachausgabe",
      "art": "auswahl",
      "optionen": [
       "Edge-Stimmen (Microsoft)",
       "ElevenLabs (Helmut)",
       "VoiceStudio (Jarvis)",
       "Anima-eigene Stimmen (bald)",
       "Piper lokal",
       "OpenAI TTS (bald)"
      ]
     },
     {
      "label": "Stimme",
      "art": "auswahl",
      "optionen": []
     }
    ]
   }
  ]
 },
 {
  "id": "chat",
  "titel": "Chat & Design",
  "unter": "Design, Eingabe und Energie",
  "karten": [
   {
    "titel": "Farben & Oberfläche",
    "unter": "Tag-/Nachtmodus, Akzent und Layout",
    "felder": [
     {
      "label": "☀ Helles Design",
      "art": "aktion"
     },
     {
      "label": "Akzentfarbe",
      "art": "auswahl",
      "optionen": [
       "Blau (Standard)",
       "Cyan",
       "Violett",
       "Grün",
       "Orange"
      ]
     },
     {
      "label": "Chat-Hintergrund",
      "art": "auswahl",
      "optionen": [
       "Weltraum",
       "Verlauf",
       "Einfarbig"
      ]
     },
     {
      "label": "Ansicht der Chat-Leiste",
      "art": "auswahl",
      "optionen": [
       "Einzeilig",
       "Zweizeilig",
       "Dreizeilig"
      ]
     }
    ]
   },
   {
    "titel": "Nachrichten & Eingabe",
    "unter": "Lesbarkeit und Tastaturverhalten",
    "felder": [
     {
      "label": "Textgröße der Nachrichten",
      "art": "bereich",
      "min": "12",
      "max": "22",
      "step": "1",
      "wert": "15 px"
     },
     {
      "label": "Nachrichtenecken",
      "art": "bereich",
      "min": "4",
      "max": "24",
      "step": "1",
      "wert": "16 px"
     },
     {
      "label": "Enter-Taste",
      "art": "auswahl",
      "optionen": [
       "Enter = Senden (Umschalt+Enter = neue Zeile)",
       "Enter = neue Zeile (Senden per Pfeil)"
      ]
     },
     {
      "label": "Eingabezeile wächst mit (bis 5 Zeilen)",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Nachrichten per Wischen links/rechts löschen",
      "art": "schalter",
      "wert": false
     }
    ]
   },
   {
    "titel": "Energie & Effekte",
    "unter": "Effekte und Animationen steuern",
    "felder": [
     {
      "label": "Avatar animieren (aus = Human/Kugel wird nicht gerendert)",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Kreisen/Bewegung der Wissenskugel",
      "art": "schalter",
      "wert": true
     },
     {
      "label": "Sprachpegel im Gespräch",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Chat-Effekte (Einblenden, Übergänge)",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Farbverlauf hinter der Gesprächsfläche",
      "art": "schalter",
      "wert": false
     }
    ]
   }
  ]
 },
 {
  "id": "huelle-runtime",
  "titel": "Laufzeit & Tresor",
  "unter": "Limits, Secrets und Zugänge",
  "karten": [
   {
    "titel": "Tresor (API-Keys, Tokens & Logins)",
    "unter": "Verschlüsselt gespeichert. Der Agent sieht nur Platzhalter wie {{tresor:name}} und Env-Namen, nie die Werte.",
    "felder": [
     {
      "label": "Name",
      "art": "text",
      "platzhalter": "z. B. github"
     },
     {
      "label": "Art",
      "art": "auswahl",
      "optionen": [
       "API-Key",
       "Token",
       "Login (Benutzer & Passwort)"
      ]
     },
     {
      "label": "URL (http oder https)",
      "art": "text",
      "platzhalter": "https://…"
     },
     {
      "label": "Wert",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Env-Name (optional)",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Benutzer",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Passwort",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Notiz (für den Agenten sichtbar)",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Speichern",
      "art": "aktion"
     },
     {
      "label": "Zurücksetzen",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Laufzeit & Grenzen",
    "unter": "Gespeichert in lauf/huelle.json & lauf/kaestchen.grenze",
    "felder": [
     {
      "label": "Max. gleichzeitige Kästchen",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Standard-Timeout (Sek.)",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Max. Werkzeug-Schritte",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Kontext-Kompression ab (%)",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Letzte Nachrichten schützen",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Subsession Max-Tiefe",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Automatische Kontext-Kompression aktiv",
      "art": "schalter",
      "wert": true
     },
     {
      "label": "Context-Budget-Warnungen ausgeben",
      "art": "schalter",
      "wert": true
     },
     {
      "label": "Harter Stopp bei Budget-Überschreitung",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Native Subsessions & Delegation aktiv",
      "art": "schalter",
      "wert": true
     },
     {
      "label": "Laufzeit-Konfiguration speichern",
      "art": "aktion"
     }
    ]
   }
  ]
 },
 {
  "id": "huelle-automation",
  "titel": "Cron · Webhooks · Kanäle",
  "unter": "Zeitplan, Trigger und Adapter",
  "karten": [
   {
    "titel": "Cronjob anlegen",
    "unter": "Wird automatisch im Hintergrund ausgeführt",
    "felder": [
     {
      "label": "Ziel-Agent",
      "art": "auswahl",
      "optionen": []
     },
     {
      "label": "Bezeichnung",
      "art": "text",
      "platzhalter": "z. B. Tagescheck"
     },
     {
      "label": "Startdatum",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Uhrzeit",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Wiederholen",
      "art": "auswahl",
      "optionen": [
       "Einmalig (Datum & Uhrzeit)",
       "Stündlich",
       "Täglich",
       "Werktags (Mo–Fr)",
       "Wöchentlich (Wochentage)",
       "Monatlich",
       "Benutzerdefiniert (Intervall)"
      ]
     },
     {
      "label": "Intervall in Sekunden (min. 60)",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Auftrag",
      "art": "textlang",
      "platzhalter": "Was soll der Agent pünktlich ausführen?",
      "wert": ""
     },
     {
      "label": "Thema / Kanal",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Max. Ausführungen",
      "art": "text",
      "platzhalter": "Unbegrenzt"
     },
     {
      "label": "Enddatum (optional)",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Bei verpasstem Lauf",
      "art": "auswahl",
      "optionen": [
       "Überspringen (nächster Termin)",
       "Sofort nachholen"
      ]
     },
     {
      "label": "Zeitplan sofort aktiv schalten",
      "art": "schalter",
      "wert": true
     },
     {
      "label": "Cronjob speichern",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Eingehende Webhooks",
    "unter": "Auslöser per HTTP POST an /api/webhooks/eingang/{id}",
    "felder": [
     {
      "label": "Webhook-Name",
      "art": "text",
      "platzhalter": "z. B. Forgejo Push"
     },
     {
      "label": "Ziel-Agent",
      "art": "auswahl",
      "optionen": []
     },
     {
      "label": "Thema",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Webhook + Secret generieren",
      "art": "aktion"
     }
    ]
   }
  ]
 },
 {
  "id": "huelle-extensions",
  "titel": "Skills · Plugins · MCP",
  "unter": "Fähigkeiten, Lexikon und Werkzeuge",
  "karten": [
   {
    "titel": "Skill erstellen / bearbeiten",
    "unter": "Speichert nativ als skills/<slug>/SKILL.md",
    "felder": [
     {
      "label": "Slug",
      "art": "text",
      "platzhalter": "z. B. code-review"
     },
     {
      "label": "Titel",
      "art": "text",
      "platzhalter": "Anzeigename"
     },
     {
      "label": "Kurzbeschreibung",
      "art": "text",
      "platzhalter": "Wann soll der Skill verwendet werden?"
     },
     {
      "label": "Anweisung (Markdown)",
      "art": "textlang",
      "platzhalter": "# Ablauf\n1. ...",
      "wert": ""
     },
     {
      "label": "Skill speichern",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Installierte Skills & Zuweisung",
    "unter": "Pro Agent in agenten/<name>/skills.json",
    "felder": [
     {
      "label": "Agenten-Zuweisung",
      "art": "auswahl",
      "optionen": []
     },
     {
      "label": "Zuweisung speichern",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Werkzeug-Lexikon",
    "unter": "Benannte Tool-Sets in lexikon.json",
    "felder": [
     {
      "label": "Listenname",
      "art": "text",
      "platzhalter": "z. B. analyse"
     },
     {
      "label": "Lexikon-Liste speichern",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "MCP-Schnittstellen",
    "unter": "Interne Endpunkte & optionale externe MCP-Registry",
    "felder": [
     {
      "label": "Externer MCP Name",
      "art": "text",
      "platzhalter": "z. B. github"
     },
     {
      "label": "Endpunkt-URL",
      "art": "text",
      "platzhalter": "https://..."
     },
     {
      "label": "Externen MCP-Endpunkt eintragen",
      "art": "aktion"
     }
    ]
   }
  ]
 },
 {
  "id": "huelle-ops",
  "titel": "Kanban · System · Doku",
  "unter": "Boards, Diagnose und Zielliste",
  "karten": [
   {
    "titel": "Kanban · Aufgabenboard",
    "unter": "Aufgaben planen und direkt an Agenten starten",
    "felder": [
     {
      "label": "Aufgabentitel",
      "art": "text",
      "platzhalter": "Was soll erledigt werden?"
     },
     {
      "label": "Zuständiger Agent",
      "art": "auswahl",
      "optionen": []
     },
     {
      "label": "Priorität",
      "art": "auswahl",
      "optionen": [
       "Niedrig",
       "Normal",
       "Hoch"
      ]
     },
     {
      "label": "Beschreibung",
      "art": "text",
      "platzhalter": "Kurzer Kontext für den Agenten"
     },
     {
      "label": "Aufgabe ins Board legen",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Systemstatus & Kästen",
    "unter": "Laufende Prozesse, Binaries und Modellanbieter",
    "felder": [
     {
      "label": "↻ Status aktualisieren",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Dokumentation · Plans",
    "unter": "Direkter Blick in die Architektur-Dokumente",
    "felder": [
     {
      "label": "Dokument auswählen",
      "art": "auswahl",
      "optionen": [
       "Zielbild (Plans/Zielbild.md)",
       "Phasenplan (Plans/Phasen.md)",
       "Fortschritt (Plans/Fortschritt.md)"
      ]
     }
    ]
   }
  ]
 },
 {
  "id": "knowledge",
  "titel": "Wissen & Auto-Scan",
  "unter": "Regeln, Pfade und Zeitplan",
  "karten": [
   {
    "titel": "Wissenskarte & Notizen",
    "unter": "Anima-Darstellung & manuelle Aktualisierung",
    "felder": [
     {
      "label": "Wissensbereiche anzeigen",
      "art": "schalter",
      "wert": true
     },
     {
      "label": "Wissenspunkte im Kopf anzeigen (Gehirn & OMA)",
      "art": "schalter",
      "wert": true
     },
     {
      "label": "Wissensnotizen öffnen",
      "art": "aktion"
     },
     {
      "label": "Wissenskarte aktualisieren",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Automatischer Wissens-Scan",
    "unter": "Zeitplan & geschützte Projektpfade",
    "felder": [
     {
      "label": "Auto-Scan einschalten",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "＋ Ordnerpfad hinzufügen",
      "art": "aktion"
     },
     {
      "label": "Agenten-History mit Projektordnern abgleichen",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Scan-Einstellungen speichern",
      "art": "aktion"
     },
     {
      "label": "← Eine Ebene zurück",
      "art": "aktion"
     }
    ]
   }
  ]
 },
 {
  "id": "privacy",
  "titel": "Privatsphäre & Keys",
  "unter": "Schlüssel und Rechte",
  "karten": [
   {
    "titel": "MCP-Schlüssel · Knowledge-MCP",
    "unter": "Zugang für externe Clients & Agenten zu Anima (/anima/mcp)",
    "felder": [
     {
      "label": "Neuen Schlüssel erstellen",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "App-Berechtigungen & Sitzung",
    "unter": "Gerätespezifische Zugriffsrechte",
    "felder": [
     {
      "label": "Mikrofon",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Kamera",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Dateien & Fotos",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Standort",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Hintergrund-Zuhören (Android-App)",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Darf Anrufer bedienen (vorbereitet)",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Auf diesem Gerät abmelden",
      "art": "aktion"
     }
    ]
   }
  ]
 },
 {
  "id": "account",
  "titel": "Profil & Konto",
  "unter": "Profil, Sprache, Geräte",
  "karten": [
   {
    "titel": "Benutzerprofil",
    "unter": "Anzeigename, Kontakt & Bio",
    "felder": [
     {
      "label": "Name",
      "art": "text",
      "platzhalter": "Dein Name"
     },
     {
      "label": "Nummer",
      "art": "text",
      "platzhalter": "+49 …"
     },
     {
      "label": "Benutzername",
      "art": "text",
      "platzhalter": "@name"
     },
     {
      "label": "Bio",
      "art": "textlang",
      "platzhalter": "Ein paar Worte über dich",
      "wert": ""
     },
     {
      "label": "Geburtsdatum",
      "art": "text",
      "platzhalter": ""
     },
     {
      "label": "Profil speichern",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Passwort ändern",
    "unter": "Zugangspasswort für Anima aktualisieren (mind. 12 Zeichen)",
    "felder": [
     {
      "label": "Aktuelles Passwort",
      "art": "text",
      "platzhalter": "Aktuelles Passwort"
     },
     {
      "label": "Neues Passwort",
      "art": "text",
      "platzhalter": "Mindestens 12 Zeichen"
     },
     {
      "label": "Neues Passwort bestätigen",
      "art": "text",
      "platzhalter": "Neues Passwort wiederholen"
     },
     {
      "label": "Passwort ändern",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Sprache & Zeitzone",
    "unter": "Oberfläche und Zeitangaben",
    "felder": [
     {
      "label": "Sprache",
      "art": "auswahl",
      "optionen": [
       "Deutsch",
       "English"
      ]
     },
     {
      "label": "Zeitzone",
      "art": "auswahl",
      "optionen": []
     }
    ]
   },
   {
    "titel": "Benachrichtigungen",
    "unter": "Hinweise, Töne & Vibration",
    "felder": [
     {
      "label": "Einzelkontakte benachrichtigen",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Gruppenchats benachrichtigen",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Sonstiges (Freigaben, fertige Hintergrund-Aufträge)",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Vibration",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Töne",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Systembenachrichtigungen erlauben",
      "art": "aktion"
     }
    ]
   }
  ]
 },
 {
  "id": "developer",
  "titel": "Entwicklung",
  "unter": "Agentenraum, Avatar-Labor",
  "karten": [
   {
    "titel": "Avatar & 3D-Labor",
    "unter": "Test- und Prüfumgebung für Gesten & Mundbewegungen",
    "felder": [
     {
      "label": "🚀 Avatar Dev Lab (Test-Umgebung) öffnen ↗",
      "art": "aktion"
     },
     {
      "label": "👁️ Original-Vorschau (human-preview.html) ↗",
      "art": "aktion"
     }
    ]
   },
   {
    "titel": "Auto-Modus & App-Wartung",
    "unter": "Audio-Diagnose und Cache",
    "felder": [
     {
      "label": "Auto-/Freisprech-Modus (A2DP)",
      "art": "schalter",
      "wert": false
     },
     {
      "label": "Auto-Audio-Diagnose",
      "art": "aktion"
     },
     {
      "label": "App-Cache zurücksetzen",
      "art": "aktion"
     }
    ]
   }
  ]
 }
];
