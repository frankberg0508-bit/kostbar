(function () {
  "use strict";

  const SEITEN = {
    modelle: {
      titel: "Agenten & Modelle",
      unter: "Chat- und Gesprächsmodelle, Stimme, Darstellung",
      gruppen: [
        {
          titel: "Agent & Kasten",
          hinweis: "Schnellauswahl für das aktuelle Gespräch",
          zeilen: [
            { label: "Agent", wert: "claudi", art: "auswahl", optionen: ["claudi", "Jonny", "Kostbar", "Open Web"] },
            { label: "Kästchen (enge Schleife)", wert: "Claude Code · Anthropic-Abo & Ollama Cloud", art: "auswahl", optionen: ["Codex · OpenAI / GPT-Abo", "Claude Code · Anthropic-Abo & Ollama Cloud"], hilfe: "Bei der Anlage eines Agenten festgelegt" },
            { label: "Modell", wert: "deepseek-v4.1-flash:1017", art: "auswahl", breit: true, optionen: ["deepseek-v4.1-flash:1017","deepseek-v4-pro:0813","gpt-6.1-sol","gpt-6.1-sol-mini","gpt-6-turbo","claude-opus-4.5","claude-sonnet-5.5","claude-haiku-4","gemma4:31b","qwen3-coder:32b","llama4:70b","mistral-small3:24b","phi5:14b","mixtral8x22:141b","codestral:22b","starcoder3:15b","lokal-8b","lokal-70b","o4-mini","gpt-5.5-turbo"] },
            { label: "Geschlecht", wert: "Weiblich · Rosa", art: "auswahl", optionen: ["Männlich · Blau", "Weiblich · Rosa"], hilfe: "Optik und Gelesen-Feedback" },
            { label: "Agenten verwalten", wert: "Entwicklung öffnen", art: "aktion" },
            { label: "Kästchen & Werkzeuge", wert: "Bearbeiten", art: "aktion" }
          ]
        },
        {
          titel: "Chat & Delegation",
          hinweis: "Wie der Agent arbeitet",
          zeilen: [
            { label: "Arbeitsmodell", wert: "Standard", art: "auswahl", optionen: ["Standard", "gpt-6.1-sol", "deepseek-v4.1-flash:1017"] },
            { label: "Denktiefe", wert: "Mittel", art: "auswahl", optionen: ["Niedrig", "Mittel", "Hoch"] },
            { label: "Sub-Agenten", wert: "Erlaubt", art: "auswahl", optionen: ["Erlaubt", "Nur auf Zuruf", "Aus"] }
          ]
        },
        {
          titel: "Gefahrenzone",
          zeilen: [
            { label: "Gewählten Agent entfernen", wert: "", art: "gefahr" }
          ]
        }
      ]
    },
    multi: {
      titel: "Multi-Chat · Gruppen",
      unter: "Moderator, Räume und Status",
      gruppen: [
        {
          titel: "Räume",
          hinweis: "Mehrere Agenten in einem Gespräch",
          zeilen: [
            { label: "Standard für neue Chats", wert: "Einzelchat", art: "auswahl", optionen: ["Einzelchat", "Gruppe"] },
            { label: "Rundenlimit", wert: "3 Runden", art: "auswahl", optionen: ["3 Runden", "5 Runden", "Unbegrenzt"] },
            { label: "Gruppe anlegen", wert: "Neu", art: "aktion" }
          ]
        }
      ]
    },
    chat: {
      titel: "Chat & Design",
      unter: "Design, Eingabe und Energie",
      gruppen: [
        {
          titel: "Darstellung",
          zeilen: [
            { label: "Design", wert: "Dunkel · Anima", art: "auswahl", optionen: ["Dunkel · Anima", "Dunkel · Kontrast", "Hell"] },
            { label: "Schriftgröße", wert: "Normal", art: "auswahl", optionen: ["Normal", "Groß", "Klein"] },
            { label: "Energie", wert: "Dezent", art: "auswahl", optionen: ["Aus", "Dezent", "Lebhaft"] }
          ]
        }
      ]
    },
    laufzeit: {
      titel: "Laufzeit & Tresor",
      unter: "Limits, Secrets und Zugänge",
      gruppen: [
        {
          titel: "Tresor",
          hinweis: "Zugänge erscheinen nur als Platzhalter",
          zeilen: [
            { label: "Sichtbarkeit", wert: "Nur Platzhalter", art: "auswahl", optionen: ["Nur Platzhalter", "Platzhalter und Namen"] },
            { label: "Eintrag anlegen", wert: "Neu", art: "aktion" }
          ]
        }
      ]
    },
    cron: {
      titel: "Cron · Webhooks · Kanäle",
      unter: "Zeitplan, Trigger und Adapter",
      gruppen: [
        {
          titel: "Zeitpläne",
          zeilen: [
            { label: "Zeitzone", wert: "Europe/Berlin", art: "auswahl", optionen: ["Europe/Berlin", "UTC"] },
            { label: "Cronjob anlegen", wert: "Neu", art: "aktion" }
          ]
        }
      ]
    },
    skills: {
      titel: "Skills · Plugins · MCP",
      unter: "Fähigkeiten, Lexikon und Werkzeuge",
      gruppen: [
        {
          titel: "Skills",
          zeilen: [
            { label: "Katalog", wert: "/pfad/zu/anima/knowledge/skills", art: "auswahl", optionen: ["/pfad/zu/anima/knowledge/skills", "Nur dieser Agent"] },
            { label: "Skill bearbeiten", wert: "Öffnen", art: "aktion" }
          ]
        }
      ]
    },
    kanban: {
      titel: "Kanban · System · Doku",
      unter: "Boards, Diagnose und Zielliste",
      gruppen: [
        {
          titel: "System",
          zeilen: [
            { label: "Ansicht", wert: "Kompakt", art: "auswahl", optionen: ["Kompakt", "Ausführlich"] },
            { label: "Diagnose", wert: "Öffnen", art: "aktion" }
          ]
        }
      ]
    },
    wissen: {
      titel: "Wissen & Auto-Scan",
      unter: "Regeln, Pfade und Zeitplan",
      gruppen: [
        {
          titel: "Auto-Scan",
          zeilen: [
            { label: "Zeitplan", wert: "Täglich", art: "auswahl", optionen: ["Täglich", "Stündlich", "Aus"] },
            { label: "Jetzt scannen", wert: "Starten", art: "aktion" }
          ]
        }
      ]
    },
    keys: {
      titel: "Privatsphäre & Keys",
      unter: "Schlüssel und Rechte",
      gruppen: [
        {
          titel: "MCP-Schlüssel",
          zeilen: [
            { label: "Rechte", wert: "Lesen", art: "auswahl", optionen: ["Lesen", "Lesen und Schreiben"] },
            { label: "Schlüssel erzeugen", wert: "Neu", art: "aktion" }
          ]
        }
      ]
    },
    daten: {
      titel: "Daten & Speicher",
      unter: "Sicherungen, Pfade und Export",
      gruppen: [
        {
          titel: "Speicherorte",
          zeilen: [
            { label: "Ablage", wert: "/pfad/zu/anima", art: "auswahl", optionen: ["/pfad/zu/anima", "Eigener Pfad"] },
            { label: "Sicherung starten", wert: "", art: "gefahr" }
          ]
        }
      ]
    }
  };

  /* Leere Auswahlfelder bekommen Beispiel-Einträge, damit man sie anklicken kann */
  function platzhalterOptionen(label) {
    const l = (label || "").toLowerCase();
    if (l.includes("modell")) return ["gpt-6.1-sol", "deepseek-v4.1-flash:1017", "gemma4:31b", "claude-opus-4.5"];
    if (l.includes("stimme")) return ["Standard", "Warm", "Ruhig", "Klar"];
    if (l.includes("design") || l.includes("thema") || l.includes("farbe")) return ["Dunkel · Anima", "Dunkel · Kontrast", "Hell"];
    if (l.includes("sprache") || l.includes("locale")) return ["Deutsch", "English"];
    if (l.includes("agent")) return ["Jonny", "claudi", "Kostbar"];
    if (l.includes("geschlecht") || l.includes("figur")) return ["Männlich · Blau", "Weiblich · Rosa"];
    if (l.includes("avatar")) return ["Jonny (Hologramm)", "Joy", "Roboter"];
    if (l.includes("tempo")) return ["Normal", "Langsam", "Schnell"];
    if (l.includes("zeit") || l.includes("zone")) return ["Europe/Berlin", "UTC"];
    if (l.includes("art") || l.includes("typ")) return ["API-Key", "Token", "Login"];
    return ["Platzhalter 1", "Platzhalter 2", "Platzhalter 3"];
  }

  /* Felder, die in der neuen Ansicht nicht vorkommen sollen */
  const AUS = [/^Human-Figur$/i, /Agenten anlegen/i, /^Agent$/i];

  /* In Anima selbst versteckte Legacy-Steuerung, gehört nicht zu Sprache & Gespräch */
  const AUS_JE_KARTE = {
    "Sprache & Gespräch": [/^Thema$/, /^＋ Neues Thema$/, /^Thema löschen$/, /^Gesprächsverlauf öffnen$/]
  };

  /* Umbenennungen gegenüber der echten Anima-Beschriftung */
  const UMBENENNEN = {
    "Standardmodell · Chat & Multi-Chat": "Arbeitsmodell",
    "Spracherkennung · Modell": "Spracherkennung",
    "Sub-Agent-Modell · Hintergrund & Delegation": "Sub-Agent-Modell",
    "Gesprächsmodell (Geschwindigkeit)": "Gesprächsmodell",
    "Denktiefe · Gespräch": "Denktiefe"
  };

  /* Umbenennungen nur in einer bestimmten Karte */
  const UMBENENNEN_JE_KARTE = {
    "Tresor (API-Keys, Tokens & Logins)": { "Name": "Titel" }
  };

  /* Felder, die Anima erst zur Laufzeit einbaut (chat/agentenraum.js) */
  const LAUFZEIT = {
    "Aktiver Agent & Kasten": [
      { label: "Kästchen", art: "auswahl", optionen: [
        "Codex · OpenAI / GPT-Abo",
        "Claude Code · Anthropic-Abo & Ollama Cloud",
        "Pi · Ollama Cloud & Lokal",
        "Antigravity · agy CLI & Gemini"] }
    ],
    "Darstellung & Figur": [
      { label: "Geschlecht (Optik & Gelesen-Feedback)", art: "auswahl", optionen: ["Männlich · Blau", "Weiblich · Rosa"] },
      { label: "Persona", art: "textlang", wert: "Jonny ist ruhig, direkt und spricht auf Augenhöhe. Er duzt, erklärt Technik in Alltagssprache und sagt offen, wenn etwas noch nicht geprüft ist. Sein Humor ist trocken und leicht frech, ohne zu übertreiben; bei ernsten Themen bleibt er sachlich und zugewandt.\n\nEr arbeitet in kleinen, nachvollziehbaren Schritten, prüft vor jedem Behaupten und meldet Zwischenstände. Aufgaben führt er zu Ende, statt nur zu beschreiben, was man tun könnte. Fehler gibt er sofort zu und klärt den Rückweg, bevor er etwas ändert.\n\nAnsprache: du. Tonfall: locker, direkt, gelegentlich sarkastisch. Sprache: Deutsch. Keine Floskeln, keine langen Vorreden." }
    ]
  };

  /* Die echten Anima-Seiten in das Format der Timeline übersetzen */
  const ECHT = {};
  (window.ANIMA_EINSTELLUNGEN || []).forEach(p => {
    ECHT[p.id] = {
      titel: p.titel,
      unter: p.unter,
      gruppen: (p.karten || []).map(k => ({
        titel: k.titel,
        hinweis: k.unter,
        zeilen: (k.felder || [])
          .filter(f => !AUS.some(re => re.test(f.label)))
          .filter(f => !(AUS_JE_KARTE[k.titel] || []).some(re => re.test(f.label)))
          .map(f => {
          let optionen = f.optionen || [];
          if (f.art === "auswahl" && optionen.length === 0) optionen = platzhalterOptionen(f.label);
          return {
            label: (UMBENENNEN_JE_KARTE[k.titel] || {})[f.label] || UMBENENNEN[f.label] || f.label,
            wert: f.art === "bereich" ? (f.wert || "") : "",
            platzhalter: f.art === "auswahl" ? "wählen"
              : (f.platzhalter || (f.art === "textlang" ? "Text eintragen …" : "Wert eintragen")),
            art: f.art,
            optionen: optionen,
            an: !!f.wert,
            min: f.min, max: f.max, step: f.step,
            rolle: (k.titel.startsWith("Tresor") && f.label === "Art") ? "tresor-art" : "",
            nurBei: (k.titel.startsWith("Tresor") && (f.label === "Benutzer" || f.label === "Passwort")) ? "login" : ""
          };
        }).concat(LAUFZEIT[k.titel] || [])
      }))
    };
  });

  /* Multi-Chat: nur Raumsteuerung und Berechtigung, aus der echten Raum-Steuerung gebaut */
  ECHT.multichat = {
    titel: "Multi-Chat · Gruppen",
    unter: "Moderator, Räume und Status",
    gruppen: [
      {
        titel: "Raumsteuerung",
        zeilen: [
          { label: "Status", art: "wert", pille: "aktiv", pilleAn: true },
          { label: "Moderator-Modell", art: "auswahl", optionen: ["gpt-6.1-sol", "deepseek-v4.1-flash:1017", "claude-opus-4.5", "gemma4:31b"] },
          { label: "Pausieren", art: "aktion" },
          { label: "Fortsetzen", art: "aktion" },
          { label: "Stoppen", art: "aktion" }
        ]
      },
      {
        titel: "Berechtigung",
        zeilen: [
          { label: "Freigabestufe", art: "auswahl", optionen: [
            "Plan · nur lesen",
            "Nachfrage · Schreibaktionen bestätigen",
            "Auto · ohne Nachfrage",
            "Vollberechtigung"
          ] }
        ]
      }
    ]
  };

  /* Provider-Konten stehen auf der Laufzeit-Seite vor dem Tresor */
  if (ECHT["huelle-runtime"]) {
    ECHT["huelle-runtime"].gruppen.unshift({
      titel: "Provider-Konten",
      zeilen: [
        { label: "Codex · OpenAI", art: "wert", pille: "live", pilleAn: true },
        { label: "Claude Code · Anthropic", art: "wert", pille: "live", pilleAn: true },
        { label: "Pi · Ollama Cloud", art: "wert", verlinkt: true, pille: "offline", pilleAn: false },
        { label: "Antigravity · Gemini", art: "wert", verlinkt: true, pille: "offline", pilleAn: false }
      ]
    });
  }

  /* „Sprache & Gespräch" und „Darstellung & Figur" tauschen die Plätze */
  Object.values(ECHT).forEach(daten => {
    const g = daten.gruppen || [];
    const i = g.findIndex(x => x.titel === "Darstellung & Figur");
    const j = g.findIndex(x => x.titel === "Sprache & Gespräch");
    if (i > -1 && j > -1) [g[i], g[j]] = [g[j], g[i]];

    const tresor = g.find(x => x.titel.startsWith("Tresor"));
    if (tresor) {
      const a = tresor.zeilen.findIndex(z => z.label === "Art");
      if (a > 0) tresor.zeilen.unshift(tresor.zeilen.splice(a, 1)[0]);

      /* Beispiel-Einträge, wie sie nach dem Speichern unter den Buttons stehen */
      tresor.zeilen.push(
        {
          art: "klappe", label: "Aktive Einträge", ton: "gruen", eintraege: [
            { label: "Kostbar", unter: "Login · beispiel.de", geheim: "beispiel-passwort" },
            { label: "Anima · OpenAI", unter: "API-Key · api.openai.com", geheim: "sk-beispiel" },
            { label: "Unraid Tower", unter: "Login · tower.beispiel.de", geheim: "beispiel-passwort" },
            { label: "GitHub", unter: "Token · github.com", geheim: "ghp_beispiel" },
            { label: "Hetzner Cloud", unter: "API-Key · api.hetzner.cloud", geheim: "beispiel-api-key" },
            { label: "Fritzbox", unter: "Login · 192.0.2.1", geheim: "beispiel-passwort" }
          ]
        }
      );
    }

    const grenzen = g.find(x => x.titel === "Laufzeit & Grenzen");
    if (grenzen) {
      const start = {
        "Max. gleichzeitige Kästchen": "3",
        "Standard-Timeout (Sek.)": "120",
        "Max. Werkzeug-Schritte": "500",
        "Kontext-Kompression ab (%)": "50",
        "Letzte Nachrichten schützen": "20",
        "Subsession Max-Tiefe": "3"
      };
      grenzen.zeilen.forEach(z => {
        if (z.art === "text" && start[z.label]) z.wert = start[z.label];
        if (z.label === "Laufzeit-Konfiguration speichern") z.label = "Speichern";
        /* „Tiefe 3" heißt: Hauptchat + Sub + Sub-Sub. Darum sprechen wir von Ebenen. */
        if (z.label === "Subsession Max-Tiefe") z.label = "Max. Ebenen (inkl. Hauptchat)";
      });
    }

    const darstellung = g.find(x => x.titel === "Darstellung & Figur");
    if (darstellung) {
      const k = darstellung.zeilen.findIndex(z => z.label.startsWith("Geschlecht"));
      if (k > 0) darstellung.zeilen.unshift(darstellung.zeilen.splice(k, 1)[0]);
    }
  });

  /* Aktive Geräte gehören zum Tresor-Bereich */
  if (ECHT["huelle-runtime"]) {
    ECHT["huelle-runtime"].gruppen.push({
      titel: "Aktive Geräte",
      unter: "Zuletzt geöffnete Browser und Apps",
      zeilen: [
        {
          art: "klappe", label: "Angemeldete Geräte", ton: "gruen", posten: [
            { label: "Firefox · Windows", unter: "192.0.2.24 · zuletzt aktiv vor 2 Minuten", pille: "dieses Gerät", pilleAn: true, aktionen: [] },
            { label: "Chrome · Android", unter: "192.0.2.31 · zuletzt aktiv vor 3 Stunden", pille: "aktiv", pilleAn: true, aktionen: ["Abmelden"] },
            { label: "Safari · iPad", unter: "192.0.2.44 · zuletzt aktiv vor 2 Tagen", pille: "inaktiv", aktionen: ["Abmelden"] }
          ]
        }
      ]
    });
  }

  /* Profil: Geburtsdatum steht vor der Bio */
  if (ECHT["account"]) {
    const profil = ECHT["account"].gruppen.find(g => g.titel === "Benutzerprofil");
    if (profil) {
      profil.zeilen = profil.zeilen.filter(z => z.label !== "Nummer" && z.label !== "Benutzername");
      const gd = profil.zeilen.findIndex(z => z.label === "Geburtsdatum");
      const bio = profil.zeilen.findIndex(z => z.label === "Bio");
      if (gd > -1 && bio > -1 && gd > bio) {
        profil.zeilen.splice(bio, 0, profil.zeilen.splice(gd, 1)[0]);
      }
    }
  }

  /* Laufzeit & Grenzen gilt für alle Agenten und hat eine eigene Seite */
  if (ECHT["huelle-runtime"]) {
    ECHT["huelle-runtime"].gruppen = ECHT["huelle-runtime"].gruppen
      .filter(g => g.titel !== "Laufzeit & Grenzen");
    ECHT["huelle-runtime"].unter = "Secrets, Provider und Geräte";
    ECHT["grenzen"] = {
      titel: "Laufzeit & Grenzen",
      unter: "Gilt für alle Agenten gemeinsam",
      gruppen: [{
        titel: "Grenzen",
        unter: "Gespeichert in lauf/huelle.json & lauf/kaestchen.grenze",
        zeilen: [
          { label: "Max. gleichzeitige Kästchen", art: "text", wert: "3" },
          { label: "Standard-Timeout (Sek.)", art: "text", wert: "120" },
          { label: "Max. Werkzeug-Schritte", art: "text", wert: "500" },
          { label: "Kontext-Kompression ab (%)", art: "text", wert: "50" },
          { label: "Letzte Nachrichten schützen", art: "text", wert: "20" },
          { label: "Max. Ebenen (inkl. Hauptchat)", art: "text", wert: "3" },
          { label: "Automatische Kontext-Kompression aktiv", art: "schalter", wert: true },
          { label: "Context-Budget-Warnungen ausgeben", art: "schalter", wert: true },
          { label: "Harter Stopp bei Budget-Überschreitung", art: "schalter", wert: false },
          { label: "Native Subsessions & Delegation aktiv", art: "schalter", wert: true },
          { label: "Speichern", art: "aktion" }
        ]
      }]
    };
  }

  /* Cron: statt Datum/Uhrzeit/Wiederholung/Intervall ein einziger Cron-Ausdruck */
  /* Wissen & Auto-Scan: abgenommene Fassung mit Wissenskarte, Zeitplan und Ordnerpfad */
  ECHT["knowledge"] = {
    titel: "Wissen & Auto-Scan",
    unter: "Wissenskarte, Regeln und Zeitplan",
    gruppen: [
      {
        titel: "Wissenskarte & Notizen",
        zeilen: [
          { label: "Wissensbereiche anzeigen", art: "schalter", an: true },
          { label: "Wissenspunkte im Kopf anzeigen (Gehirn & OMA)", art: "schalter", an: true },
          { label: "Wissenskarte aktualisieren", art: "aktion" },
          {
            label: "Aktives Wissen",
            art: "klappe",
            ton: "gruen",
            offen: false,
            posten: [
              { label: "Brain", unter: "Denken und Entscheidungen", pille: "gefüllt", pilleAn: true, aktionen: [] },
              { label: "Hands", unter: "Werkzeuge und Ausführung", pille: "gefüllt", pilleAn: true, aktionen: [] },
              { label: "Heart", unter: "Ton, Haltung und Werte", pille: "gefüllt", pilleAn: true, aktionen: [] },
              { label: "Legs", unter: "Wege, Pläne und Schritte", pille: "leer", pilleAn: false, aktionen: [] },
              { label: "Mouth", unter: "Sprache, Stimme und Ausdruck", pille: "gefüllt", pilleAn: true, aktionen: [] },
              { label: "Network", unter: "Kontakte und Verbindungen", pille: "leer", pilleAn: false, aktionen: [] },
              { label: "Senses", unter: "Wahrnehmung und Signale", pille: "gefüllt", pilleAn: true, aktionen: [] },
              { label: "Skills", unter: "Gemeinsame Fähigkeiten", pille: "gefüllt", pilleAn: true, aktionen: [] },
              { label: "World", unter: "Projekt- und Weltwissen", pille: "gefüllt", pilleAn: true, aktionen: [] }
            ]
          }
        ]
      },
      {
        titel: "Automatischer Wissens-Scan",
        zeilen: [
          { label: "Auto-Scan einschalten", art: "schalter", an: false },
          { label: "Zeitplan", art: "text", wert: "0 6 * * *", platzhalter: "* * * * *" },
          { label: "Agenten-History mit Projektordnern abgleichen", art: "schalter", an: false },
          { label: "Ordnerpfad", art: "pfad" },
          { label: "Speichern", art: "aktion" },
          {
            label: "Aktive Scans",
            art: "klappe",
            ton: "gruen",
            offen: false,
            posten: [
              { label: "/pfad/zu/anima/docs", unter: "täglich 06:00 · zuletzt heute", pille: "aktiv", pilleAn: true, aktionen: [] },
              { label: "/pfad/zu/kostbar/docs", unter: "täglich 06:00 · zuletzt gestern", pille: "aktiv", pilleAn: true, aktionen: [] }
            ]
          }
        ]
      }
    ]
  };

  if (ECHT["huelle-automation"]) {
    const cron = ECHT["huelle-automation"].gruppen.find(g => g.titel === "Cronjob anlegen");
    if (cron) {
      const weg = ["Startdatum", "Uhrzeit", "Wiederholen", "Intervall in Sekunden (min. 60)"];
      const erweitert = ["Max. Ausführungen", "Enddatum (optional)", "Bei verpasstem Lauf"];
      const extra = cron.zeilen.filter(z => erweitert.includes(z.label));
      cron.zeilen = cron.zeilen.filter(z => !weg.includes(z.label) && !erweitert.includes(z.label));
      const schalter = cron.zeilen.findIndex(z => z.art === "schalter");
      if (schalter > -1 && extra.length) {
        cron.zeilen.splice(schalter, 0, { art: "klappe", label: "Erweitert", zeilen: extra });
      }

      cron.zeilen.push({
        art: "klappe", label: "Aktive Zeitpläne", ton: "gruen", posten: [
          { label: "Tagescheck", unter: "0 6 * * * · täglich um 06:00 · Jonny", pille: "aktiv", pilleAn: true },
          { label: "Kostbar-Statistik", unter: "*/30 * * * * · alle 30 Minuten · Devo", pille: "aktiv", pilleAn: true },
          { label: "Backup-Kontrolle", unter: "0 3 * * 1 · montags um 03:00 · claudi", pille: "pausiert", pilleAn: false }
        ]
      });

      const nach = cron.zeilen.findIndex(z => z.label === "Bezeichnung");
      cron.zeilen.splice(nach + 1, 0,
        { label: "Zeitplan (Cron)", art: "text", platzhalter: "* 6 * * *" },
        {
          art: "hinweis",
          label: "Minute · Stunde · Tag · Monat · Wochentag — z. B. 0 6 * * * für täglich 06:00, */15 * * * * für alle 15 Minuten."
        }
      );
    }
  }

  /* Beispiel-Webhooks unter das Anlegeformular */
  if (ECHT["huelle-automation"]) {
    const wh = ECHT["huelle-automation"].gruppen.find(g => g.titel === "Eingehende Webhooks");
    if (wh) {
      wh.zeilen.push({
        art: "klappe", label: "Aktive Webhooks", ton: "gruen", posten: [
          { label: "Forgejo Push", unter: "POST /api/webhooks/eingang/beispiel-0001 · Beispiel-Agent", pille: "aktiv", pilleAn: true },
          { label: "Uptime-Ping", unter: "POST /api/webhooks/eingang/beispiel-0002 · Beispiel-Agent", pille: "aktiv", pilleAn: true }
        ]
      });
    }
  }

  /* Kanäle & Adapter: eigener Abschnitt am Ende der Automationsseite */
  if (ECHT["huelle-automation"]) {
    const gruppen = ECHT["huelle-automation"].gruppen;
    if (!gruppen.some(g => g.titel === "Kanäle & Adapter")) {
      const agenten = ["Jonny", "claudi", "Devo", "Guard"];
      gruppen.push({
        titel: "Kanäle & Adapter",
        zeilen: [
          { label: "Web-Chat", art: "wert", pille: "Kern", pilleAn: true },
          { label: "Sprache", art: "wert", pille: "Kern", pilleAn: true },
          { label: "Telegram", art: "auswahl", optionen: agenten },
          { label: "Discord", art: "auswahl", optionen: agenten },
          { label: "WhatsApp", art: "auswahl", optionen: agenten }
        ]
      });
    }
  }

  /* Skills · Plugins · MCP: die Laufzeit-Listen als aufklappbare Beispiele */
  if (ECHT["huelle-extensions"]) {
    const g = ECHT["huelle-extensions"].gruppen;
    const skills = g.find(x => x.titel === "Installierte Skills & Zuweisung");
    const lexikon = g.find(x => x.titel.startsWith("Werkzeug"));
    const mcp = g.find(x => x.titel.startsWith("MCP"));

    /* Installierte Skills gehören zum Skill-Abschnitt, nicht in einen eigenen */
    const form = g.find(x => x.titel.startsWith("Skill erstellen"));
    if (skills && form) {
      skills.zeilen.unshift({
        art: "klappe", label: "Aktive Skills", ton: "gruen", posten: [
          { label: "code-review", unter: "Prüft Änderungen vor dem Commit · Jonny, claudi" },
          { label: "kostbar-rezepte", unter: "Katalogpflege nach Vorlage · Devo" },
          { label: "bild-erzeugen", unter: "Bilder aus Text erzeugen · Jonny" }
        ]
      });
      const pos = form.zeilen.findIndex(z => z.label === "Skill speichern");
      form.zeilen.splice(pos + 1, 0, ...skills.zeilen);
      ECHT["huelle-extensions"].gruppen = g.filter(x => x !== skills);
    }

    /* Agenten-Zuweisung fliegt raus: welche Agenten einen Skill haben, steht schon in der Liste */
    ECHT["huelle-extensions"].gruppen.forEach(gr => {
      gr.zeilen = gr.zeilen.filter(z =>
        z.label !== "Agenten-Zuweisung" && z.label !== "Zuweisung speichern");
    });

    if (lexikon) lexikon.zeilen.push({
      art: "klappe", label: "Aktive Listen", ton: "gruen", posten: [
        { label: "analyse", unter: "Lesen, Suchen, Dateien, Git · 4 Werkzeuge" },
        { label: "browser", unter: "Öffnen, Klicken, Tippen, Bild · 6 Werkzeuge" }
      ]
    });

    if (mcp) mcp.zeilen.push({
      art: "klappe", label: "Aktive Endpunkte", ton: "gruen", posten: [
        { label: "Anima intern", unter: "Eingebaut · /anima/mcp" },
        { label: "REA", unter: "Extern · 192.0.2.20:8080" }
      ]
    });
  }

  /* Plugins: Bündel aus Skills, Werkzeugliste und MCP-Endpunkten */
  if (ECHT["huelle-extensions"]) {
    const gruppen = ECHT["huelle-extensions"].gruppen;
    const mcpIdx = gruppen.findIndex(x => x.titel.startsWith("MCP"));
    gruppen.splice(mcpIdx > -1 ? mcpIdx : gruppen.length, 0, {
      titel: "Plugins",
      zeilen: [
        { label: "Plugin-Name", art: "text", platzhalter: "z. B. Browser-Automation" },
        { label: "Skills", art: "auswahl", optionen: ["code-review", "kostbar-rezepte", "kostbar-kategorien-neu", "anima-browser-nutzen"] },
        { label: "Werkzeugliste", art: "auswahl", optionen: ["analyse", "browser"] },
        { label: "MCP-Endpunkte", art: "auswahl", optionen: ["Anima intern", "REA"] },
        { label: "Plugin speichern", art: "aktion" },
        { art: "klappe", label: "Aktive Plugins", ton: "gruen", posten: [
          { label: "Browser-Automation", unter: "Werkzeugliste browser · Skill anima-browser-nutzen" },
          { label: "Kostbar-Pflege", unter: "Werkzeugliste analyse · Skills kostbar-rezepte, kostbar-kategorien-neu" }
        ] }
      ]
    });
  }

  /* System & Doku: Kanban ist ein Werkzeug und fliegt hier raus */
  if (ECHT["huelle-ops"]) {
    const gruppen = ECHT["huelle-ops"].gruppen;
    const ohneKanban = gruppen.filter(x => !x.titel.startsWith("Kanban"));
    const doku = ohneKanban.find(x => x.titel.startsWith("Dokumentation"));
    ECHT["huelle-ops"].gruppen = ohneKanban.filter(x => x !== doku);
    ECHT["huelle-ops"].titel = "System";
    ECHT["huelle-ops"].unter = "Laufende Prozesse und Diagnose";
    if (doku) {
      doku.zeilen.push({ art: "doku" });
      ECHT["huelle-doku"] = { titel: "Doku", unter: "Architektur, Pläne und Protokolle", gruppen: [doku] };
    }

    const system = ECHT["huelle-ops"].gruppen.find(x => x.titel.startsWith("Systemstatus"));
    if (system) system.zeilen.push({
      art: "klappe", label: "Laufende Prozesse", ton: "gruen", offen: true, posten: [
        { label: "Anima Rust-Kern", unter: "Läuft (8751)", pille: "bereit", pilleAn: true, aktionen: [] },
        { label: "Sprachdienst (Python)", unter: "Fehlt", pille: "prüfen", pilleTon: "warn", aktionen: [] },
        { label: "Fachdienst (Wissen & Werkbank)", unter: "Konfiguriert (8753)", pille: "bereit", pilleAn: true, aktionen: [] },
        { label: "Agenten & aktive Läufe", unter: "2 Agenten · 0 aktiv", pille: "bereit", pilleAn: true, aktionen: [] },
        { label: "Datenordner", unter: "/pfad/zu/anima", pille: "bereit", pilleAn: true, aktionen: [] }
      ]
    });
    if (system) system.zeilen.push({
      art: "klappe", label: "Kästchen", ton: "gruen", offen: true, posten: [
        { label: "Codex · OpenAI / GPT-Abo", unter: "Aktiv · gpt-6.1-sol", pille: "bereit", pilleAn: true, aktionen: [] },
        { label: "Claude Code · Anthropic", unter: "Aktiv · Anthropic-Abo & Ollama Cloud", pille: "bereit", pilleAn: true, aktionen: [] },
        { label: "Pi · Ollama Cloud & Lokal", unter: "Noch nicht eingerichtet", pille: "fehlt", aktionen: [] },
        { label: "Antigravity · agy CLI & Gemini", unter: "Noch nicht eingerichtet", pille: "fehlt", aktionen: [] }
      ]
    });
    if (system) system.zeilen.push({
      art: "klappe", label: "Nutzung", ton: "gruen", posten: [
        { label: "Codex · OpenAI", unter: "1,02 Mio Tokens · 122 Anfragen · GPT-Abo", pille: "1,02 Mio", pilleAn: true, aktionen: [] },
        { label: "Claude Code · Anthropic", unter: "0,18 Mio Tokens · 21 Anfragen · Anthropic-Abo", pille: "0,18 Mio", pilleAn: true, aktionen: [] },
        { label: "Ollama Cloud", unter: "0,04 Mio Tokens · 5 Anfragen", pille: "0,04 Mio", pilleAn: true, aktionen: [] },
        { label: "Ollama · lokal", unter: "Lokal gerechnet · keine Kosten", pille: "lokal", pilleAn: true, aktionen: [] }
      ]
    });
  }

  /* Entwicklung: Agentenraum, Avatar-Labor, Wartung */
  ECHT["developer"] = {
    titel: "Entwicklung",
    unter: "Agentenraum, Avatar-Labor",
    gruppen: [
      {
        titel: "Agentenraum · Agent anlegen",
        unter: "Kästchen, Arbeits- und Gesprächsmodell",
        zeilen: [
          { label: "Agentenname", art: "text", platzhalter: "z. B. jonny, devo, iris, guard" },
          { label: "Geschlecht", art: "auswahl", optionen: ["Männlich · Blau", "Weiblich · Rosa"] },
          { label: "Kästchen", art: "auswahl", optionen: ["Codex · OpenAI / GPT-Abo", "Claude Code · Anthropic & Ollama Cloud", "Pi · Ollama Cloud & Lokal (noch nicht eingerichtet)", "Antigravity · Gemini (noch nicht eingerichtet)"] },
          { label: "Arbeitsmodell", art: "auswahl", optionen: ["gpt-6.1-sol", "deepseek-v4.1-flash:1017", "claude-opus-4.5"] },
          { label: "Gesprächsmodell", art: "auswahl", optionen: ["gpt-6.1-sol", "deepseek-v4.1-flash:1017", "gemma4:31b"] },
          { label: "Persona", art: "textlang", platzhalter: "# Agentenrolle und Grundregeln …" },
          { label: "Agent anlegen", art: "aktion" },
          {
            art: "klappe", label: "Aktive Agenten", ton: "gruen", posten: [
              { label: "Jonny · Codex", unter: "gpt-6.1-sol · Zeitgrenze 1800 s · alle Werkzeuge", pille: "aktiv", pilleAn: true },
              { label: "claudi · Claude Code", unter: "deepseek-v4.1-flash:1017 · 1800 s · alle Werkzeuge", pille: "aktiv", pilleAn: true },
              { label: "Devo · Codex", unter: "gpt-6.1-sol-mini · 1800 s · Lesen", pille: "pausiert", pilleAn: false }
            ]
          }
        ]
      },
      {
        titel: "Avatar & 3D-Labor",
        unter: "Test- und Prüfumgebung für Gesten & Mundbewegungen",
        zeilen: [
          { label: "Avatar DevLab", art: "aktion" },
          { label: "Original-Vorschau", art: "aktion" }
        ]
      },
      {
        titel: "Auto-Modus & App-Wartung",
        unter: "Audio-Diagnose und Cache",
        zeilen: [
          { label: "Auto-/Freisprech-Modus (A2DP)", art: "schalter", wert: false },
          { label: "Auto-Audio-Diagnose", art: "aktion" },
          { label: "App-Cache zurücksetzen", art: "aktion" }
        ]
      }
    ]
  };

  const ZUORDNUNG = {
    modelle: "general", multi: "multichat", chat: "chat", grenzen: "grenzen",
    laufzeit: "huelle-runtime", cron: "huelle-automation", skills: "huelle-extensions",
    system: "huelle-ops", doku: "huelle-doku", wissen: "knowledge", keys: "privacy", daten: "data",
    konto: "account", entwicklung: "developer"
  };

  /* „Chat & Delegation" gehört inhaltlich zu „Aktiver Agent & Kasten" */
  function gruppenZusammenfuehren(daten) {
    const gruppen = daten.gruppen || [];
    const ziel = gruppen.find(g => g.titel === "Aktiver Agent & Kasten");
    const quelle = gruppen.find(g => g.titel === "Chat & Delegation");
    if (!ziel || !quelle || ziel === quelle) return daten;
    ziel.zeilen = ziel.zeilen.concat(quelle.zeilen);
    daten.gruppen = gruppen.filter(g => g !== quelle);
    return daten;
  }

  const titelEl = document.getElementById("seiten-titel");
  const unterEl = document.getElementById("seiten-unter");
  const seitenEl = document.getElementById("seiten");
  const variantenEl = document.getElementById("varianten");

  let seite = "modelle";
  let variante = "d";

  /* ---- A: Zeilen mit Werten ---- */
  function zeichneA(daten) {
    return daten.gruppen.map(g => `
      <section class="gruppe">
        <h2>${g.titel}</h2>
        <div class="liste">
          ${g.zeilen.map(z => `
            <div class="zeile${z.art === "gefahr" ? " ist-gefahr" : ""}">
              <span class="z-label">${z.label}</span>
              <span class="z-rechts">${z.wert || ""}<span class="z-pfeil">${z.art === "gefahr" ? "" : "›"}</span></span>
            </div>`).join("")}
        </div>
      </section>`).join("");
  }

  /* ---- B: Kacheln ---- */
  function zeichneB(daten) {
    return daten.gruppen.map(g => `
      <section class="gruppe">
        <h2>${g.titel}</h2>
        <div class="raster">
          ${g.zeilen.map(z => `
            <div class="fliese">
              <span class="f-label">${z.label}</span>
              <b class="f-wert">${z.wert || "—"}</b>
              ${z.hilfe ? `<span class="f-hilfe">${z.hilfe}</span>` : ""}
            </div>`).join("")}
        </div>
      </section>`).join("");
  }

  /* ---- C: Zwei Spalten ---- */
  function zeichneC(daten) {
    return daten.gruppen.map(g => `
      <section class="block">
        <h2>${g.titel}</h2>
        ${g.zeilen.map(z => `
          <div class="fg-zeile">
            <div class="fg-label">
              <b>${z.label}</b>
              ${z.hilfe ? `<i>${z.hilfe}</i>` : ""}
            </div>
            <div>
              ${z.art === "auswahl"
                ? `<select>${z.optionen.map(o => `<option${o === z.wert ? " selected" : ""}>${o}</option>`).join("")}</select>`
                : z.art === "gefahr"
                  ? `<button class="knopf gefahr" type="button">Gewählten Agent entfernen</button>`
                  : `<button class="knopf" type="button">${z.wert}</button>`}
            </div>
          </div>`).join("")}
      </section>`).join("");
  }


  /* ---- D: Timeline, nackte Zeilen, Wert ist das Dropdown ---- */
  const esc = t => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

  function eintragMarkup(z) {
    return `
      <div class="d-zeile d-zeile-eintrag">
        <span class="d-eintrag-links">
          <span class="d-label">${z.label}</span>
          <span class="d-sub">${z.unter || ""}</span>
        </span>
        <span class="d-rechts">
          <button class="d-geheim" type="button" data-wert="${z.geheim || ""}" title="Passwort anzeigen">••••••••</button>
          <button class="d-aktion is-klein" type="button">Bearbeiten</button>
          <button class="d-aktion is-klein ist-gefahr" type="button">Löschen</button>
        </span>
      </div>`;
  }

  function postenMarkup(z) {
    const aktionen = (z.aktionen || ["Bearbeiten", "Löschen"]).map(a =>
      `<button class="d-aktion is-klein${a === "Löschen" ? " ist-gefahr" : ""}" type="button">${a}</button>`
    ).join("");
    return `
      <div class="d-zeile d-zeile-eintrag">
        <span class="d-eintrag-links">
          <span class="d-label">${z.label}</span>
          <span class="d-sub">${z.unter || ""}</span>
        </span>
        <span class="d-rechts">
          ${z.pille ? `<span class="d-pille${z.pilleTon === "warn" ? " ist-warn" : z.pilleAn ? " ist-an" : ""}">${z.pille}</span>` : ""}
          ${aktionen}
        </span>
      </div>`;
  }

  function feldMarkup(z) {
    if (z.art === "auswahl") {
      return `
        <div class="d-zeile f-wahlfeld" data-feld="${z.label}"${z.rolle ? ` data-rolle="${z.rolle}"` : ""}${z.nurBei ? ` data-nur-bei="${z.nurBei}" hidden` : ""}>
          <span class="d-label">${z.label}</span>
          <button class="d-wahl" type="button" aria-haspopup="listbox" aria-expanded="false">
            <span class="d-wert${z.wert ? "" : " ist-platzhalter"}">${z.wert || z.platzhalter || "wählen"}</span>
            <span class="d-pfeil">⌄</span>
          </button>
          <div class="f-liste" role="listbox" hidden>
            <div class="f-roll">
              ${(z.optionen || []).map(o => `<button type="button" class="f-option${o === z.wert ? " ist-aktiv" : ""}" role="option" aria-selected="${o === z.wert}">${o}</button>`).join("")}
            </div>
            <span class="f-bar" aria-hidden="true"></span>
          </div>
        </div>`;
    }
    if (z.art === "regler") {
      return `
        <div class="d-zeile f-regler-feld">
          <span class="d-label">${z.label}</span>
          <span class="d-rechts f-regler-rechts">
            <input class="f-regler" type="range" min="${z.min || 10}" max="${z.max || 95}" step="${z.step || 5}" value="${z.wert || 50}">
            <span class="d-wert f-regler-wert">${z.wert || 50} %</span>
          </span>
        </div>`;
    }
    if (z.art === "pfad") {
      return `
        <div class="d-zeile f-pfad-feld" data-pfad-feld>
          <span class="d-label">${z.label}</span>
          <span class="d-rechts f-pfad-rechts">
            <input class="d-text f-pfad-wert" type="text" value="${z.wert || ""}" spellcheck="false">
          </span>
        </div>
        <div class="f-pfad-liste" data-pfad-liste>
          <div class="f-pfad-roll" data-pfad-roll></div>
          <span class="f-pfad-bar" aria-hidden="true"></span>
        </div>`;
    }
    if (z.art === "doku") {
      return `
        <div class="d-doku-feld" hidden>
          <span class="d-doku-name" data-doku-name>Dokument</span>
          <div class="d-lang">
            <textarea class="d-text d-textlang d-doku-text" rows="14" readonly aria-label="Dokumentinhalt"></textarea>
            <span class="d-rollbar" aria-hidden="true"></span>
          </div>
        </div>`;
    }
    if (z.art === "hinweis") {
      return `<p class="d-hinweis">${z.label}</p>`;
    }
    if (z.art === "klappe") {
      const offen = !!z.offen;
      return `
        <div class="d-klapp ${offen ? "ist-offen" : "ist-zu"}">
          <button class="d-unterzeile d-klapp-kopf${z.ton === "gruen" ? " ist-gruen" : ""}" type="button" aria-expanded="${offen}">
            <span>${z.label}</span>
            <span class="d-klapp-pfeil" aria-hidden="true">⌄</span>
          </button>
          <div class="d-klapp-huelle">
            <div class="d-klapp-inhalt"${offen ? "" : " inert"}>
              ${(z.eintraege ? z.eintraege.map(eintragMarkup)
                  : z.posten ? z.posten.map(postenMarkup)
                  : (z.zeilen || []).map(feldMarkup)).join("")}
            </div>
          </div>
        </div>`;
    }
    if (z.art === "wert") {
      const pille = z.pille
        ? (z.verlinkt
            ? `<button class="d-pille ist-link${z.pilleAn ? " ist-an" : ""}" type="button" title="Verbinden" aria-label="${z.label}: verbinden">${z.pille}</button>`
            : `<span class="d-pille${z.pilleAn ? " ist-an" : ""}">${z.pille}</span>`)
        : "";
      return `
        <div class="d-zeile">
          <span class="d-label">${z.label}</span>
          <span class="d-rechts">
            ${pille}
            ${z.wert ? `<span class="d-wert">${z.wert}</span>` : ""}
            ${z.aktion ? `<button class="d-aktion" type="button">${z.aktion}</button>` : ""}
          </span>
        </div>`;
    }
    if (z.art === "schalter") {
      return `
        <div class="d-zeile">
          <span class="d-label">${z.label}</span>
          <button class="d-schalter" type="button" role="switch" aria-checked="${(z.an !== undefined ? z.an : z.wert) ? "true" : "false"}"><span></span></button>
        </div>`;
    }
    if (z.art === "bereich") {
      return `
        <div class="d-zeile d-zeile-regler">
          <span class="d-label">${z.label}</span>
          <div class="d-regler">
            <input class="d-slider" type="range" min="${z.min}" max="${z.max}" step="${z.step}" value="${parseInt(z.wert, 10) || z.min}" aria-label="${z.label}">
            <span class="d-regler-wert">${z.wert || ""}</span>
          </div>
        </div>`;
    }
    if (z.art === "gefahr") {
      return `
        <div class="d-zeile">
          <span class="d-label"></span>
          <button class="d-aktion ist-gefahr" type="button">${z.label}</button>
        </div>`;
    }
    if (z.art === "aktion") {
      return `
        <div class="d-zeile">
          <span class="d-label"></span>
          <button class="d-aktion" type="button">${z.label}</button>
        </div>`;
    }
    if (z.art === "textlang") {
      return `
        <div class="d-zeile d-zeile-lang">
          <span class="d-label">${z.label}</span>
          <div class="d-lang">
            <textarea class="d-text d-textlang" rows="5" placeholder="${z.platzhalter || "Text eintragen …"}">${esc(z.wert)}</textarea>
            <span class="d-rollbar" aria-hidden="true"></span>
            <span class="d-zaehler"></span>
          </div>
        </div>`;
    }
    return `
      <div class="d-zeile" data-feld="${z.label}"${z.nurBei ? ` data-nur-bei="${z.nurBei}" hidden` : ""}>
        <span class="d-label">${z.label}</span>
        <input class="d-text" type="text" inputmode="numeric" value="${z.wert ?? ""}" placeholder="${z.platzhalter || "Wert eintragen"}">
      </div>`;
  }

  function zeichneD(daten) {
    const kopfWahl = (platzhalter, optionen) => `
          <div class="d-kopf-wahl f-wahlfeld">
            <button class="d-wahl" type="button" aria-haspopup="listbox" aria-expanded="false">
              <span class="d-wert ist-platzhalter">${platzhalter}</span>
              <span class="d-pfeil">⌄</span>
            </button>
            <div class="f-liste" role="listbox" hidden>
              <div class="f-roll">
                ${optionen.map(o => `<button type="button" class="f-option" role="option" aria-selected="false">${o}</button>`).join("")}
              </div>
              <span class="f-bar" aria-hidden="true"></span>
            </div>
          </div>`;
    const agentWahl = daten.titel === "Agenten & Modelle"
      ? kopfWahl("Agent wählen", ["Jonny", "claudi", "Kostbar", "Open Web"])
      : daten.titel === "Multi-Chat · Gruppen"
        ? kopfWahl("Gruppe wählen", ["Feierabendrunde", "Küchen-Team"])
        : "";
    const kopf = `
      <section class="d-abschnitt d-kopf">
        <div class="d-punkt"></div>
        <div class="d-inhalt d-kopf-innen">
          <div class="d-kopf-text">
            <h1>${daten.titel}</h1>
            <p class="d-unter">${daten.unter}</p>
          </div>
          ${agentWahl}
        </div>
      </section>`;
    const teile = daten.gruppen.map(g => `
      <section class="d-abschnitt">
        <div class="d-punkt"></div>
        <div class="d-inhalt">
          <h2>${g.titel}</h2>
          <div class="d-zeilen">
            ${g.zeilen.map(feldMarkup).join("")}
          </div>
        </div>
      </section>`).join("");
    return kopf + teile + `<div class="d-ende" aria-hidden="true"></div>`;
  }

  function zeichne() {
    const daten = gruppenZusammenfuehren(ECHT[ZUORDNUNG[seite] || seite] || SEITEN[seite]);
    titelEl.textContent = daten.titel;
    unterEl.textContent = daten.unter;
    seitenEl.className = "roll v-" + variante;
    document.body.dataset.v = variante;
    seitenEl.innerHTML = variante === "a" ? zeichneA(daten)
      : variante === "b" ? zeichneB(daten)
      : variante === "c" ? zeichneC(daten)
      : zeichneD(daten);
    seitenEl.scrollTop = 0;
    requestAnimationFrame(() => {
      seitenEl.querySelectorAll(".d-textlang").forEach(textBalken);
      seitenEl.querySelectorAll(".f-pfad-feld").forEach(pfadZeichnen);
      bedingungenAktualisieren();
      hierMarkieren();
    });
  }

  /* Timeline zeigt den Abschnitt unterm Mauszeiger, sonst den beim Scrollen */
  let hierPerMaus = null;

  function hierSetzen(ziel) {
    seitenEl.querySelectorAll(".d-abschnitt").forEach(a => {
      a.classList.toggle("ist-hier", a === ziel);
    });
  }

  function hierMarkieren() {
    if (hierPerMaus && seitenEl.contains(hierPerMaus)) { hierSetzen(hierPerMaus); return; }
    hierPerMaus = null;
    const abschnitte = Array.from(seitenEl.querySelectorAll(".d-abschnitt"))
      .filter(a => !a.classList.contains("d-kopf"));
    if (!abschnitte.length) return;
    const schwelle = Math.round(seitenEl.getBoundingClientRect().top + seitenEl.clientHeight * 0.28);
    let aktiv = abschnitte[0];
    abschnitte.forEach(a => {
      if (a.getBoundingClientRect().top <= schwelle) aktiv = a;
    });
    hierSetzen(aktiv);
  }

  let hierTick = false;
  function hierNeu() {
    if (hierTick) return;
    hierTick = true;
    requestAnimationFrame(() => { hierTick = false; hierMarkieren(); });
  }

  seitenEl.addEventListener("pointermove", ev => {
    const abschnitt = ev.target.closest(".d-abschnitt");
    hierPerMaus = (abschnitt && !abschnitt.classList.contains("d-kopf")) ? abschnitt : hierPerMaus;
    hierNeu();
  }, { passive: true });

  seitenEl.addEventListener("pointerleave", () => { hierPerMaus = null; hierNeu(); });

  document.addEventListener("scroll", hierNeu, { passive: true, capture: true });

  document.querySelectorAll(".eintrag").forEach(knopf => {
    knopf.addEventListener("click", () => {
      /* Derselbe Eintrag noch einmal: rechte Spalte wieder einfahren */
      if (knopf.classList.contains("ist-aktiv") && !document.body.classList.contains("rechts-zu")) {
        document.body.classList.add("rechts-zu");
        return;
      }
      document.body.classList.remove("rechts-zu");
      document.querySelectorAll(".eintrag").forEach(e => e.classList.remove("ist-aktiv"));
      knopf.classList.add("ist-aktiv");
      seite = knopf.dataset.seite;
      if (istMobil()) detailOeffnen();
      zeichne();
    });
  });

  /* Gespeicherte Einträge ein- und ausklappen */
  seitenEl.addEventListener("click", ev => {
    const kopf = ev.target.closest(".d-klapp-kopf");
    if (!kopf) return;
    const klapp = kopf.parentElement;
    const offen = klapp.classList.toggle("ist-offen");
    klapp.classList.toggle("ist-zu", !offen);
    kopf.setAttribute("aria-expanded", String(offen));
    const inhalt = klapp.querySelector(".d-klapp-inhalt");
    if (inhalt) inhalt.toggleAttribute("inert", !offen);
  });

  /* Passwort im Tresor per Klick sichtbar machen */
  seitenEl.addEventListener("click", ev => {
    const geheim = ev.target.closest(".d-geheim[data-wert]");
    if (!geheim) return;
    const offen = geheim.classList.toggle("ist-offen");
    geheim.textContent = offen ? geheim.dataset.wert : "••••••••";
    geheim.title = offen ? "Passwort verbergen" : "Passwort anzeigen";
  });

  variantenEl.addEventListener("click", ev => {
    const knopf = ev.target.closest("button[data-v]");
    if (!knopf) return;
    variantenEl.querySelectorAll("button").forEach(b => b.classList.remove("ist-aktiv"));
    knopf.classList.add("ist-aktiv");
    variante = knopf.dataset.v;
    zeichne();
  });

  function dokuAktualisieren(wert) {
    const feld = seitenEl.querySelector(".d-doku-feld");
    if (!feld) return;
    const text = DOKU_TEXTE[wert.trim()];
    if (!text) { feld.hidden = true; return; }
    feld.hidden = false;
    const area = feld.querySelector(".d-doku-text");
    area.value = text;
    const name = feld.querySelector("[data-doku-name]");
    if (name) name.textContent = wert.replace(/\s*\(.*\)$/, "");
    textBalken(area);
  }

  seitenEl.addEventListener("input", ev => {
    if (ev.target.classList.contains("f-regler")) {
      const zeile = ev.target.closest(".f-regler-feld");
      const wert = zeile && zeile.querySelector(".f-regler-wert");
      if (wert) wert.textContent = ev.target.value + " %";
    }
    if (ev.target.classList.contains("f-pfad-wert")) {
      const feld = ev.target.closest(".f-pfad-feld");
      if (feld) pfadZeichnen(feld);
    }
  });

  /* Ordnerpfad: Unterordner wie im Server-Panel unter dem Feld */
  const PFAD_BAUM = {
    "/pfad/zu/anima/daten": ["agenten", "betrieb", "broker", "client", "knowledge"],
    "/pfad/zu/anima/daten/agenten": ["jonny", "claudi", "devo"],
    "/pfad/zu/anima/daten/broker": ["laufzeit", "sessions"],
    "/pfad/zu/anima/daten/client": ["codex", "claude", "pi"],
    "/pfad/zu/anima/daten/client/codex": ["bin", "lib"],
    "/pfad/zu/anima/daten/knowledge": ["brain", "hands", "heart", "legs", "mouth", "network", "senses", "skills", "vault"]
  };

  function pfadBalken(feld) {
    const liste = feld.parentElement.querySelector("[data-pfad-liste]");
    if (!liste) return;
    const roll = liste.querySelector("[data-pfad-roll]");
    const balken = liste.querySelector(".f-pfad-bar");
    if (!roll || !balken) return;
    const sichtbar = roll.clientHeight;
    const gesamt = roll.scrollHeight;
    if (gesamt <= sichtbar + 1) { balken.style.opacity = "0"; return; }
    const hoehe = Math.max(24, Math.round(sichtbar * sichtbar / gesamt));
    const platz = Math.max(0, sichtbar - hoehe);
    const anteil = roll.scrollTop / (gesamt - sichtbar);
    balken.style.opacity = "1";
    balken.style.height = hoehe + "px";
    balken.style.top = Math.round(anteil * platz) + "px";
  }

  function pfadZeichnen(feld) {
    const liste = feld.parentElement.querySelector("[data-pfad-liste]");
    const eingabe = feld.querySelector(".f-pfad-wert");
    if (!liste || !eingabe) return;
    const roll = liste.querySelector("[data-pfad-roll]");
    const wert = eingabe.value.trim().replace(/\/+$/, "");
    const kinder = PFAD_BAUM[wert] || [];
    roll.innerHTML = kinder.map(k =>
      `<button class="f-pfad-knopf" type="button" data-pfad="${wert}/${k}"><span class="f-pfad-ordner" aria-hidden="true">📁</span>${k}</button>`
    ).join("");
    liste.hidden = kinder.length === 0;
    roll.onscroll = () => pfadBalken(feld);
    pfadBalken(feld);
  }

  /* Liste hängt am Fenster, damit sie nie unter der nächsten Zeile liegt */
  const listen = new WeakMap();

  function balkenSetzen(liste) {
    const roll = liste.querySelector(".f-roll");
    const balken = liste.querySelector(".f-bar");
    if (!roll || !balken) return;
    const sichtbar = roll.clientHeight;
    const gesamt = roll.scrollHeight;
    if (gesamt <= sichtbar + 1) { balken.style.opacity = "0"; return; }
    const hoehe = Math.max(26, Math.round(sichtbar * sichtbar / gesamt));
    const platz = Math.max(0, sichtbar - hoehe);
    const anteil = roll.scrollTop / (gesamt - sichtbar);
    balken.style.opacity = "1";
    balken.style.height = hoehe + "px";
    balken.style.top = Math.round(anteil * platz) + "px";
  }

  function alleListenSchliessen(ausser) {
    document.querySelectorAll("body > .f-liste").forEach(liste => {
      if (liste === ausser) return;
      liste.hidden = true;
      if (liste.dataset.knopf) {
        const k = document.querySelector(`[data-wahl="${liste.dataset.knopf}"]`);
        if (k) { k.setAttribute("aria-expanded", "false"); k.querySelector(".d-wert").classList.remove("ist-offen"); }
      }
    });
  }

  function listeOeffnen(feld, wahl) {
    let liste = listen.get(feld);
    if (!liste) {
      liste = feld.querySelector(".f-liste");
      if (!liste) return;
      const kennung = "w" + Math.random().toString(36).slice(2, 9);
      liste.dataset.knopf = kennung;
      wahl.dataset.wahl = kennung;
      document.body.appendChild(liste);
      listen.set(feld, liste);
    }
    const r = wahl.getBoundingClientRect();
    liste.hidden = false;
    liste.style.position = "fixed";
    liste.style.width = "304px";
    liste.style.left = Math.max(8, Math.round(r.right - 304)) + "px";
    liste.style.top = Math.round(r.bottom - 1) + "px";

    /* Standard: nach unten aufklappen. Nur wenn unten kein Platz mehr ist, nach oben. */
    const hoehe = liste.offsetHeight;
    const zuTief = r.bottom + hoehe > window.innerHeight - 8;
    if (zuTief) {
      liste.style.top = Math.max(8, Math.round(r.top - hoehe + 1)) + "px";
    }
    wahl.setAttribute("aria-expanded", "true");
    wahl.querySelector(".d-wert").classList.add("ist-offen");
    requestAnimationFrame(() => balkenSetzen(liste));
    const roll = liste.querySelector(".f-roll");
    if (roll) roll.onscroll = () => balkenSetzen(liste);
  }

  seitenEl.addEventListener("click", ev => {
    const ordner = ev.target.closest(".f-pfad-knopf");
    if (ordner) {
      const liste = ordner.closest("[data-pfad-liste]");
      const feld = liste && liste.previousElementSibling;
      const eingabe = feld && feld.querySelector(".f-pfad-wert");
      if (eingabe) {
        eingabe.value = ordner.dataset.pfad;
        pfadZeichnen(feld);
      }
      return;
    }
    const wahl = ev.target.closest(".d-wahl");
    if (wahl) {
      const feld = wahl.closest(".f-wahlfeld");
      const offen = wahl.getAttribute("aria-expanded") === "true";
      alleListenSchliessen(null);
      if (!offen) listeOeffnen(feld, wahl);
      return;
    }
    const schalter = ev.target.closest(".d-schalter");
    if (schalter) {
      const an = schalter.getAttribute("aria-checked") === "true";
      schalter.setAttribute("aria-checked", String(!an));
      return;
    }
  });

  /* Auswahllisten hängen am body, deshalb hier auf Dokumentebene auswerten */
  document.addEventListener("click", ev => {
    const option = ev.target.closest(".f-option");
    if (!option) return;
    const liste = option.closest(".f-liste");
    const wahlEl = document.querySelector(`[data-wahl="${liste.dataset.knopf}"]`);
    if (wahlEl) {
      const wertEl = wahlEl.querySelector(".d-wert");
      wertEl.textContent = option.textContent;
      wertEl.classList.remove("ist-platzhalter", "ist-offen");
      dokuAktualisieren(option.textContent);
    }
    liste.querySelectorAll(".f-option").forEach(o => {
      const aktiv = o === option;
      o.classList.toggle("ist-aktiv", aktiv);
      o.setAttribute("aria-selected", String(aktiv));
    });
    liste.hidden = true;
    if (wahlEl) wahlEl.setAttribute("aria-expanded", "false");
    bedingungenAktualisieren();
  });

  document.addEventListener("click", ev => {
    if (!ev.target.closest(".f-wahlfeld") && !ev.target.closest(".f-liste")) alleListenSchliessen(null);
  });

  document.addEventListener("scroll", () => alleListenSchliessen(null), true);

  /* Zeichen mitzählen; die Höhe stellt der Nutzer selbst über die Ziehecke ein */
  function schreibfeldAktualisieren(feld) {
    const zaehler = feld.parentElement.querySelector(".d-zaehler");
    if (zaehler) zaehler.textContent = feld.value.length ? feld.value.length + " Zeichen" : "";
  }

  seitenEl.addEventListener("input", ev => {
    if (ev.target.classList.contains("d-textlang")) {
      schreibfeldAktualisieren(ev.target);
      textBalken(ev.target);
    }
  });

  /* Bedingte Felder: Tresor zeigt Benutzer/Passwort nur bei Art = Login */
  function bedingungenAktualisieren() {
    const art = seitenEl.querySelector('[data-rolle="tresor-art"] .d-wert');
    const login = !!art && /^Login/i.test(art.textContent.trim());
    seitenEl.querySelectorAll("[data-nur-bei='login']").forEach(z => { z.hidden = !login; });

    const wdh = seitenEl.querySelector('[data-feld="Wiederholen"] .d-wert');
    const intervall = !!wdh && /^Benutzerdefiniert/i.test(wdh.textContent.trim());
    seitenEl.querySelectorAll("[data-nur-bei='intervall']").forEach(z => { z.hidden = !intervall; });
  }

  /* Weißer Balken neben dem Schreibfeld, wie bei den Auswahllisten */
  function textBalken(feld) {
    const box = feld.closest(".d-lang");
    const balken = box && box.querySelector(".d-rollbar");
    if (!balken) return;
    const sichtbar = feld.clientHeight;
    const gesamt = feld.scrollHeight;
    if (gesamt <= sichtbar + 1) { balken.style.opacity = "0"; return; }
    const hoehe = Math.max(26, Math.round(sichtbar * sichtbar / gesamt));
    const platz = Math.max(0, sichtbar - hoehe);
    const anteil = feld.scrollTop / (gesamt - sichtbar);
    balken.style.opacity = "1";
    balken.style.height = hoehe + "px";
    balken.style.top = (feld.offsetTop + Math.round(anteil * platz)) + "px";
  }

  seitenEl.addEventListener("scroll", ev => {
    if (ev.target.classList && ev.target.classList.contains("d-textlang")) textBalken(ev.target);
  }, true);

  window.addEventListener("resize", () => {
    document.querySelectorAll(".d-textlang").forEach(textBalken);
    if (!istMobil()) document.body.classList.remove("zeigt-detail");
  });

  /* Ziehecke unten rechts: Feld größer und kleiner ziehen */
  let zug = null;
  seitenEl.addEventListener("pointerdown", ev => {
    const griff = ev.target.closest(".d-griff");
    if (!griff) return;
    const feld = griff.parentElement.querySelector(".d-textlang");
    if (!feld) return;
    zug = { griff, feld, startY: ev.clientY, startH: feld.offsetHeight };
    griff.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  seitenEl.addEventListener("pointermove", ev => {
    if (!zug) return;
    const hoehe = Math.min(300, Math.max(72, zug.startH + (ev.clientY - zug.startY)));
    zug.feld.style.height = hoehe + "px";
  });
  seitenEl.addEventListener("pointerup", ev => {
    if (!zug) return;
    try { zug.griff.releasePointerCapture(ev.pointerId); } catch {}
    zug = null;
  });

  /* Handy: Detailansicht liegt im Browser-Verlauf, Zurück und Wischen führen zur Leiste */
  let detailImVerlauf = false;

  function istMobil() {
    return window.matchMedia("(max-width: 1024px)").matches;
  }

  function detailOeffnen() {
    document.body.classList.add("zeigt-detail");
    if (!detailImVerlauf) {
      history.pushState({ detail: true }, "");
      detailImVerlauf = true;
    }
  }

  window.addEventListener("popstate", () => {
    detailImVerlauf = false;
    document.body.classList.remove("zeigt-detail");
  });

  let wisch = null;
  document.addEventListener("pointerdown", ev => {
    if (!document.body.classList.contains("zeigt-detail")) return;
    if (ev.clientX > 40) return;
    wisch = { x: ev.clientX, y: ev.clientY };
  }, { passive: true });

  document.addEventListener("pointerup", ev => {
    if (!wisch) return;
    const dx = ev.clientX - wisch.x;
    const dy = Math.abs(ev.clientY - wisch.y);
    wisch = null;
    if (dx > 70 && dy < 50) history.back();
  }, { passive: true });

  zeichne();
})();
