# Vorlage für einen Benutzer

Dieser Ordner ist die Startvorlage. Beim Anlegen eines Benutzers wird sein
Ordner unter `User/<name>/` aus diesen Dateien erzeugt.

| Pfad im Benutzerordner | Inhalt |
|---|---|
| `daten.db` | persönliche Datenbank: Profil, Einstellungen, Agent-Flags, Persona, Tagebuch, Gewicht, Wasser, Blutzucker, eigene Lebensmittel, Bewertungen, Vorrat, Einkauf (entsteht beim Anlegen aus dem Schema) |
| `agent/skills/` | Skills des Agenten (aus `src/agent/skills-vorlage/`, entsteht beim Anlegen) |
| `agent/chat.db` | Chatverlauf und Verdichtung (entsteht beim ersten Chat) |
| `agent/session.json` | Transportzustand für die Claude-Sitzung |
| `eingang/` | Bilder, die der Agent bei der nächsten Chat-Runde mitlesen soll |
| `medien/` | Bilder, die der Benutzer selbst im Chat hochlädt |

Regeln:
- Profil und Einstellungen stehen in `daten.db`, nicht mehr in `profil.json` oder `einstellungen.json`.
- Es gibt kein KI-Memory (`CLAUDE.md`, `gedaechtnis.md`, `merken.json`, `memory_notes`).
- Persönliche Daten bleiben im Benutzerordner, nie in der Vorlage.
- Die Vorlage wird nicht verändert, wenn ein Benutzer angelegt wird — sie wird kopiert.
