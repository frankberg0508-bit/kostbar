import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const androidDir = join(root, 'android');
const settingsFile = join(androidDir, 'capacitor.settings.gradle');
const vendorDir = join(androidDir, 'vendor');
const vendorSettingsFile = join(androidDir, 'capacitor.vendor.settings.gradle');

const settings = await readFile(settingsFile, 'utf8');
const projects = [];
const includePattern = /include\s+':([^']+)'/g;
const projectDirPattern = /project\(':([^']+)'\)\.projectDir\s*=\s*new File\('([^']+)'\)/g;
const projectDirs = new Map();
for (const match of settings.matchAll(projectDirPattern)) {
  projectDirs.set(match[1], match[2]);
}
for (const match of settings.matchAll(includePattern)) {
  const name = match[1];
  if (!projectDirs.has(name)) continue;
  projects.push({ name, source: resolve(androidDir, projectDirs.get(name)) });
}

await mkdir(vendorDir, { recursive: true });
const overrides = ['// Automatisch erzeugt von scripts/vendor-capacitor-android.mjs.', ''];
for (const project of projects) {
  const target = join(vendorDir, project.name.replace(/^:/, ''));
  await rm(target, { recursive: true, force: true });
  await cp(project.source, target, { recursive: true });
  overrides.push(`project(':${project.name}').projectDir = new File(rootDir, 'vendor/${project.name}')`);
}
overrides.push('');
await writeFile(vendorSettingsFile, overrides.join('\n'), 'utf8');
console.log(`Capacitor-Android-Module lokal eingebunden: ${projects.map((project) => project.name).join(', ')}`);
