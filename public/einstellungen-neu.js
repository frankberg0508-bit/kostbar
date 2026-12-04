(function () {
  "use strict";

  const karte = (ico, klasse, titel, unter, inhalt) => `
    <section class="karte">
      <div class="karte-kopf">
        <span class="ico ${klasse}">${ico}</span>
        <span><b>${titel}</b><i>${unter}</i></span>
      </div>
      ${inhalt || ""}
    </section>`;

  const feld = (label, optionen, gewaehlt) => `
    <label class="label">${label}</label>
    <select>${optionen.map(o => `<option${o === gewaehlt ? " selected" : ""}>${o}</option>`).join("")}</select>`;

  const knopf = (text, extra = "") => `<button class="knopf ${extra}" type="button">${text}</button>`;

  const SEITEN = {
    modelle: {
      titel: "Agenten & Modelle",
      unter: "Chat- und Gesprächsmodelle, Stimme, Darstellung",
      tabs: ["Modelle & Agent", "Sprache & Stimme", "Darstellung & Figur", "Alle"],
      inhalt: () => [
        karte("🤖", "i-blau", "Aktiver Agent & Kasten", "Schnellauswahl für das aktuelle Gespräch",
          feld("Agent", ["claudi", "Jonny", "Kostbar", "Open Web"], "claudi") +
          knopf("🛠 Agenten anlegen & verwalten → Entwicklung") +
          `<p class="hinweis">claude · deepseek-v4.1-flash:1017</p>` +
          feld("Kästchen (enge Schleife)", ["Codex · OpenAI / GPT-Abo", "Claude Code · Anthropic-Abo & Ollama Cloud"], "Claude Code · Anthropic-Abo & Ollama Cloud") +
          feld("Geschlecht (Optik & Gelesen-Feedback)", ["Männlich · Blau", "Weiblich · Rosa"], "Weiblich · Rosa") +
          knopf("✎ Kästchen & Werkzeuge") +
          knopf("＋ Neuer Agent") +
          knopf("🗑 Gewählten Agent entfernen", "gefahr")),
        karte("💬", "i-orange", "Chat & Delegation", "Arbeitsmodell, Denktiefe und Sub-Agenten",
          feld("Arbeitsmodell", ["Standard", "gpt-6.1-sol", "deepseek-v4.1-flash:1017"], "Standard") +
          feld("Denktiefe", ["Niedrig", "Mittel", "Hoch"], "Mittel") +
          feld("Sub-Agenten", ["Erlaubt", "Nur auf Zuruf", "Aus"], "Erlaubt"))
      ].join("")
    },
    multi: {
      titel: "Multi-Chat · Gruppen",
      unter: "Moderator, Räume und Status",
      tabs: ["Räume", "Moderator", "Status", "Alle"],
      inhalt: () => karte("👥", "i-violett", "Gruppenräume", "Mehrere Agenten in einem Gespräch",
        feld("Standard für neue Chats", ["Einzelchat", "Gruppe"], "Einzelchat") +
        feld("Rundenlimit", ["3 Runden", "5 Runden", "Unbegrenzt"], "3 Runden") +
        knopf("＋ Gruppe anlegen"))
    },
    chat: {
      titel: "Chat & Design",
      unter: "Design, Eingabe und Energie",
      tabs: ["Farben & Thema", "Eingabe & Leistung", "Alle"],
      inhalt: () => karte("◍", "i-orange", "Darstellung", "Aussehen der Unterhaltung",
        feld("Design", ["Dunkel · Anima", "Dunkel · Kontrast", "Hell"], "Dunkel · Anima") +
        feld("Schriftgröße", ["Normal", "Groß", "Klein"], "Normal") +
        feld("Energie", ["Aus", "Dezent", "Lebhaft"], "Dezent"))
    },
    laufzeit: {
      titel: "Laufzeit & Tresor",
      unter: "Limits, Secrets und Zugänge",
      tabs: ["Tresor (Logins & Secrets)", "Laufzeit & Grenzen", "Alle"],
      inhalt: () => karte("⛨", "i-tuerkis", "Tresor", "Gespeicherte Zugänge, nie im Klartext",
        feld("Sichtbarkeit", ["Nur Platzhalter", "Platzhalter und Namen"], "Nur Platzhalter") +
        knopf("＋ Eintrag anlegen"))
    },
    cron: {
      titel: "Cron · Webhooks · Kanäle",
      unter: "Zeitplan, Trigger und Adapter",
      tabs: ["Cronjobs", "Webhooks", "Kanäle & Adapter", "Alle"],
      inhalt: () => karte("◷", "i-rot", "Zeitpläne", "Geplante Aufträge",
        feld("Zeitzone", ["Europe/Berlin", "UTC"], "Europe/Berlin") +
        knopf("＋ Cronjob anlegen"))
    },
    skills: {
      titel: "Skills · Plugins · MCP",
      unter: "Fähigkeiten, Lexikon und Werkzeuge",
      tabs: ["Skills (SKILL.md)", "Plugins", "MCP & Lexikon", "Alle"],
      inhalt: () => karte("✧", "i-lila", "Skills", "Anleitungen im gemeinsamen Katalog",
        feld("Katalog", ["/pfad/zu/anima/knowledge/skills", "Nur dieser Agent"], "/pfad/zu/anima/knowledge/skills") +
        knopf("✎ Skill bearbeiten"))
    },
    kanban: {
      titel: "Kanban · System · Doku",
      unter: "Boards, Diagnose und Zielliste",
      tabs: ["System & Kästen", "Kanban-Board", "Zielbild & Doku", "Alle"],
      inhalt: () => karte("▤", "i-gruen", "System", "Zustand der Dienste",
        feld("Ansicht", ["Kompakt", "Ausführlich"], "Kompakt") +
        knopf("Diagnose öffnen"))
    },
    wissen: {
      titel: "Wissen & Auto-Scan",
      unter: "Regeln, Pfade und Zeitplan",
      tabs: ["Wissenskarte & Notizen", "Auto-Scan & Pfade", "Alle"],
      inhalt: () => karte("◎", "i-violett", "Auto-Scan", "Neue Notizen selbst einsammeln",
        feld("Zeitplan", ["Täglich", "Stündlich", "Aus"], "Täglich") +
        knopf("Jetzt scannen"))
    },
    keys: {
      titel: "Privatsphäre & Keys",
      unter: "Schlüssel und Rechte",
      tabs: ["Schlüssel", "Rechte", "Alle"],
      inhalt: () => karte("⚿", "i-gruen", "MCP-Schlüssel", "Zugang für externe Clients",
        feld("Rechte", ["Lesen", "Lesen und Schreiben"], "Lesen") +
        knopf("＋ Schlüssel erzeugen"))
    },
    daten: {
      titel: "Daten & Speicher",
      unter: "Sicherungen, Pfade und Export",
      tabs: ["Speicher", "Sicherungen", "Export", "Alle"],
      inhalt: () => karte("▣", "i-blau", "Speicherorte", "Wo die Daten liegen",
        feld("Ablage", ["/pfad/zu/anima", "Eigener Pfad"], "/pfad/zu/anima") +
        knopf("Sicherung starten", "gefahr"))
    }
  };

  const titelEl = document.getElementById("seiten-titel");
  const unterEl = document.getElementById("seiten-unter");
  const tabsEl = document.getElementById("untertabs");
  const seitenEl = document.getElementById("seiten");
  let aktuelleSeite = "modelle";
  let aktiverTab = 0;

  function zeichne() {
    const seite = SEITEN[aktuelleSeite];
    titelEl.textContent = seite.titel;
    unterEl.textContent = seite.unter;
    tabsEl.innerHTML = seite.tabs
      .map((t, i) => `<button class="untertab${i === aktiverTab ? " ist-aktiv" : ""}" role="tab" aria-selected="${i === aktiverTab}" data-tab="${i}">${t}</button>`)
      .join("");
    seitenEl.innerHTML = seite.inhalt();
    seitenEl.scrollTop = 0;
  }

  document.querySelectorAll(".eintrag").forEach(knopf => {
    knopf.addEventListener("click", () => {
      document.querySelectorAll(".eintrag").forEach(e => e.classList.remove("ist-aktiv"));
      knopf.classList.add("ist-aktiv");
      aktuelleSeite = knopf.dataset.seite;
      aktiverTab = 0;
      zeichne();
    });
  });

  tabsEl.addEventListener("click", ev => {
    const knopf = ev.target.closest(".untertab");
    if (!knopf) return;
    aktiverTab = Number(knopf.dataset.tab);
    zeichne();
  });

  zeichne();
})();
