// Claude Code über das Agent SDK: Modell von Ollama Cloud, Werkzeuge nur über MCP.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '@anthropic-ai/claude-agent-sdk';

const CLI = '/usr/local/bin/claude';
const MCP = fileURLToPath(new URL('./mcp.js', import.meta.url));

export const ERLAUBTE_WERKZEUGE = [
  'mcp__kostbar__rezepte_suchen',
  'mcp__kostbar__produkte_suchen',
  'mcp__kostbar__web_suchen',
  'mcp__kostbar__vorrat_aendern',
  'mcp__kostbar__einkauf_aendern',
  'mcp__kostbar__gericht_vorschlagen',
  'mcp__kostbar__merken',
];

const GESPERRT = [
  'Bash', 'BashOutput', 'KillShell', 'Read', 'Write', 'Edit', 'NotebookEdit', 'Glob', 'Grep',
  'Task', 'Workflow', 'ScheduleWakeup', 'CronCreate', 'CronList', 'WebSearch', 'WebFetch',
];

export const claudeVerfuegbar = () => existsSync(CLI);

export async function claudeAntwort({ frage, ctx, modell }) {
  const ordner = ctx.pfade?.ordner;
  if (!ordner) throw new Error('Kein Kontoordner');
  const token = process.env.OLLAMA_API_KEY || process.env.CHAT_TOKEN || process.env.LABEL_SCAN_TOKEN || '';
  const prompt = String(frage ?? '').slice(0, 6000);
  if (!prompt.trim()) throw new Error('Leere Frage');
  let antwort = '';
  const lauf = query({
    prompt,
    options: {
      model: modell || process.env.CHAT_MODEL || 'deepseek-v4.1-flash:1017',
      cliPath: CLI,
      cwd: ordner,
      settingSources: [],
      permissionMode: 'default',
      allowedTools: ERLAUBTE_WERKZEUGE,
      disallowedTools: GESPERRT,
      mcpServers: {
        kostbar: {
          type: 'stdio',
          command: process.execPath,
          args: [MCP],
          env: {
            KOSTBAR_ORDNER: ordner,
            KOSTBAR_DB: join(ordner, 'daten.db'),
            KOSTBAR_KATALOG: process.env.KATALOG_DB || '',
          },
        },
      },
      env: {
        ...process.env,
        // Skills und Konfiguration liegen im Agent-Ordner: User/<slug>/agent/skills/
        CLAUDE_CONFIG_DIR: join(ordner, 'agent'),
        ANTHROPIC_BASE_URL: 'https://ollama.com',
        ANTHROPIC_AUTH_TOKEN: token,
        ANTHROPIC_API_KEY: '',
        CLAUDE_CODE_OAUTH_TOKEN: '',
      },
    },
  });
  for await (const nachricht of lauf) {
    if (nachricht?.type === 'assistant' && Array.isArray(nachricht.message?.content)) {
      for (const teil of nachricht.message.content) if (teil?.type === 'text') antwort += teil.text;
    }
  }
  return antwort.trim();
}
