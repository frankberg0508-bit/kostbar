import '../src/env.js';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { seedRecipes } from '../src/seed.js';
// fileURLToPath statt URL.pathname: unter Windows ergibt .pathname "/X:/…" und bricht mkdir.
const dir = process.env.DATA_DIR ?? fileURLToPath(new URL('../data', import.meta.url));
mkdirSync(dir, { recursive: true });
const db = openDb(join(dir, 'kostbar-alt.db'));
console.log(seedRecipes(db));
