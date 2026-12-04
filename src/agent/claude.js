// Claude Code über das Agent SDK: Modell von Ollama Cloud, Werkzeuge nur über MCP.
// Die Sitzung wird pro Konto fortgesetzt (options.resume); nur der neue Turn geht mit.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '@anthropic-ai/claude-agent-sdk';

const CLI = process.env.KOSTBAR_CLAUDE_BIN || '/usr/local/bin/claude';
const MCP = fileURLToPath(new URL('./mcp.js', import.meta.url));

export const ERLAUBTE_WERKZEUGE = [
  'Skill',
  'mcp__kostbar__profil_lesen',
  'mcp__kostbar__werte_lesen',
  'mcp__kostbar__rezepte_suchen',
  'mcp__kostbar__produkte_suchen',
  'mcp__kostbar__web_suchen',
  'mcp__kostbar__vorrat_lesen',
  'mcp__kostbar__vorrat_aendern',
  'mcp__kostbar__einkauf_aendern',
  'mcp__kostbar__notiz_schreiben',
  'mcp__kostbar__eintrag_vorschlagen',
  'mcp__kostbar__gericht_vorschlagen',
];

const GESPERRT = [
  'Bash', 'BashOutput', 'KillShell', 'Read', 'Write', 'Edit', 'NotebookEdit', 'Glob', 'Grep',
  'Task', 'Agent', 'Workflow', 'ScheduleWakeup', 'CronCreate', 'CronList', 'WebSearch', 'WebFetch',
];

// Bildformate, die Claude Code als Content-Block annimmt.
const BILD_TYPEN = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export const claudeVerfuegbar = () => existsSync(CLI);

// Ein String-Prompt ist reiner Text. Bilder gehen als Content-Block in eine
// Streaming-Eingabe (SDKUserMessage); das SDK reicht sie an das Modell weiter.
export async function* eingabe(prompt, bilder) {
  const inhalt = [{ type: 'text', text: prompt }];
  for (const bild of (Array.isArray(bilder) ? bilder : bilder ? [bilder] : [])) {
    inhalt.push({ type: 'image', source: { type: 'base64', media_type: bild.typ, data: bild.base64 } });
  }
  yield {
    type: 'user',
    message: { role: 'user', content: inhalt },
    parent_tool_use_id: null,
    session_id: '',
  };
}

// Nur die Skills aus dem Kontoordner; keine gebündelten Claude-Code-Skills.
function skillNamen(ordner) {
  const ordnerSkills = join(ordner, 'agent', 'skills');
  try {
    return readdirSync(ordnerSkills, { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(join(ordnerSkills, e.name, 'SKILL.md')))
      .map((e) => e.name)
      .filter((n) => /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(n));
  } catch { return []; }
}

// Nur die Umgebung, die Claude Code zum Starten braucht; keine App-Geheimnisse.
const UMWELT = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE',
  'TMPDIR', 'TEMP', 'TMP', 'TERM', 'SystemRoot', 'ComSpec', 'PATHEXT', 'WINDIR',
  'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'APPDATA', 'LOCALAPPDATA',
  'ProgramFiles', 'ProgramData', 'HOMEDRIVE', 'HOMEPATH', 'USERPROFILE'];

function umgebungFuer(ordner, token) {
  const env = {};
  for (const name of UMWELT) if (process.env[name] != null) env[name] = process.env[name];
  return {
    ...env,
    CLAUDE_CONFIG_DIR: join(ordner, 'agent'),
    ANTHROPIC_BASE_URL: 'https://ollama.com',
    ANTHROPIC_AUTH_TOKEN: token,
    ANTHROPIC_API_KEY: '',
    CLAUDE_CODE_OAUTH_TOKEN: '',
  };
}

export async function claudeAntwort({
  frage, fallbackFrage = null, ctx, modell, bilder = null, bild = null, sessionId = null,
  werkzeuge = null, maxRunden = null, direkt = false, queryFn = query,
}) {
  const ordner = ctx.pfade?.ordner;
  if (!ordner) throw new Error('Kein Kontoordner');
  const token = process.env.OLLAMA_API_KEY || process.env.CHAT_TOKEN || process.env.LABEL_SCAN_TOKEN || '';
  const prompt = String(frage ?? '');
  const fallback = String(fallbackFrage ?? frage ?? '');
  if (!prompt.trim() || !fallback.trim()) throw new Error('Leere Frage');
  const bildBloecke = (Array.isArray(bilder) ? bilder : bild ? [bild] : [])
    .filter(b => b && typeof b.base64 === 'string' && b.base64 && BILD_TYPEN.has(b.typ));
  const katalog = process.env.KATALOG_DB
    || (process.env.DATA_DIR ? join(process.env.DATA_DIR, 'katalog.db') : join(ordner, '..', '..', 'data', 'katalog.db'));
  const mcpAlle = ERLAUBTE_WERKZEUGE.filter((n) => n.startsWith('mcp__kostbar__'));
  const aktiveMcp = werkzeuge == null
    ? mcpAlle
    : mcpAlle.filter((n) => werkzeuge.includes(n.slice('mcp__kostbar__'.length)));
  const erlaubte = ['Skill', ...aktiveMcp];
  const gesperrt = [...GESPERRT, ...mcpAlle.filter((n) => !aktiveMcp.includes(n))];
  const skills = skillNamen(ordner);
  const env = umgebungFuer(ordner, token);

  const optionen = (resume) => ({
    model: modell || process.env.CHAT_MODEL || 'deepseek-v4.1-flash:1017',
    cliPath: CLI,
    cwd: ordner,
    // Skills liegen unter User/<slug>/agent/skills/ (CLAUDE_CONFIG_DIR).
    // Ohne den user-Quellordner lädt das SDK keine Skills.
    settingSources: ['user'],
    skills,
    permissionMode: 'default',
    // Nur das Skill-Werkzeug als eingebautes Werkzeug; alles andere kommt über MCP.
    tools: ['Skill'],
    allowedTools: erlaubte,
    disallowedTools: gesperrt,
    ...(maxRunden ? { maxTurns: Math.max(1, Math.min(10, Number(maxRunden) || 5)) } : {}),
    ...(resume ? { resume } : {}),
    mcpServers: {
      kostbar: {
        type: 'stdio',
        command: process.execPath,
        args: [MCP],
        env: {
          KOSTBAR_ORDNER: ordner,
          KOSTBAR_DB: join(ordner, 'daten.db'),
          KOSTBAR_KATALOG: katalog,
          KOSTBAR_DATUM: String(ctx?.date ?? ctx?.today ?? ''),
          KOSTBAR_DIREKT: direkt ? '1' : '0',
          KOSTBAR_WERKZEUGE: aktiveMcp.map((n) => n.slice('mcp__kostbar__'.length)).join(','),
          ...(werkzeuge == null || werkzeuge.includes('web_suchen') ? {
            SUCHE_URL: process.env.SUCHE_URL || '',
            SUCHE_TOKEN: process.env.SUCHE_TOKEN || '',
            SUCHE_ART: process.env.SUCHE_ART || '',
          } : {}),
        },
      },
    },
    env,
  });

  async function lauf(text, resume) {
    let antwort = '';
    let neuerSitzungsId = null;
    let fehler = null;
    try {
      const lauf = queryFn({
        prompt: bildBloecke.length ? eingabe(text, bildBloecke) : text,
        options: optionen(resume),
      });
      for await (const nachricht of lauf) {
        if (nachricht?.type === 'system' && nachricht.subtype === 'init' && nachricht.session_id) {
          neuerSitzungsId = nachricht.session_id;
        }
        if (nachricht?.type === 'assistant' && Array.isArray(nachricht.message?.content)) {
          for (const teil of nachricht.message.content) if (teil?.type === 'text') antwort += teil.text;
        }
        if (nachricht?.type === 'result') {
          if (nachricht.session_id) neuerSitzungsId = nachricht.session_id;
          if (nachricht.subtype && nachricht.subtype !== 'success') {
            fehler = new Error(`Claude: ${nachricht.subtype}`);
          }
        }
      }
    } catch (e) {
      fehler = e;
    }
    return { text: antwort.trim(), sessionId: neuerSitzungsId, fehler };
  }

  if (sessionId) {
    const erst = await lauf(prompt, sessionId);
    if (!erst.fehler) return { text: erst.text, sessionId: erst.sessionId || sessionId };
    // Ungültige oder abgelaufene Sitzung: genau einmal ohne resume neu starten.
    const neu = await lauf(fallback, null);
    if (neu.fehler) throw neu.fehler;
    return { text: neu.text, sessionId: neu.sessionId };
  }

  const neu = await lauf(fallback, null);
  if (neu.fehler) throw neu.fehler;
  return { text: neu.text, sessionId: neu.sessionId };
}
