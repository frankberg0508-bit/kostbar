import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
const db = new DatabaseSync('/app/User/user.db');
try {
  const t = randomBytes(12).toString('hex');
  db.prepare("INSERT INTO einladungen (token, name, gueltig_bis) VALUES (?, NULL, datetime('now','+30 days'))").run(t);
  const basis = (process.env.PUBLIC_URL || 'https://beispiel.de').replace(/\/$/, '');
  console.log(basis + '/registrieren.html?token=' + t);
} catch (e) { console.log('FEHLER', e.message); }
db.close();
