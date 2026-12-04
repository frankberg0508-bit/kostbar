// Nur noch die Konfiguration des Chat-Providers. Der alte API-Chatpfad
// (chatReply mit eigenem Prompt, Memory und Markdown-Verlauf) ist entfernt;
// der Agent läuft über src/agent/index.js und den MCP-Server.

export function chatFromEnv(env = process.env) {
  const url = env.CHAT_URL || env.LABEL_SCAN_URL || '';
  if (!url) return null;
  return {
    url,
    token: env.CHAT_TOKEN || env.LABEL_SCAN_TOKEN || null,
    model: env.CHAT_MODEL || env.LABEL_SCAN_MODEL || 'deepseek-v4.1-flash:1017',
  };
}
