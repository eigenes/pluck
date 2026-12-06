// Builds both browser packages from the shared source — no dependencies.
//   dist/firefox/                     unpacked Firefox / Zen build (MV2, sidebar_action)
//   dist/chromium/                    unpacked Chrome / Edge / Brave / Opera / Vivaldi / Arc build (MV3, side_panel)
//   dist/pluck-firefox-<version>.xpi
//   dist/pluck-chromium-<version>.zip
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const { makeZip } = await import(pathToFileURL(path.join(root, 'panel/lib/zip.js')).href);

const SHARED = ['content', 'panel', 'icons', 'LICENSE'];
const TARGETS = {
  firefox: { manifest: 'manifest.json', background: 'background.js', out: (v) => `pluck-firefox-${v}.xpi` },
  chromium: { manifest: 'platform/chromium/manifest.json', background: 'platform/chromium/background.js', out: (v) => `pluck-chromium-${v}.zip` }
};

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const version = readJson('manifest.json').version;

function listFiles(rel) {
  const abs = path.join(root, rel);
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((d) => listFiles(path.posix.join(rel, d.name)));
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

for (const [name, t] of Object.entries(TARGETS)) {
  const manifest = readJson(t.manifest);
  if (manifest.version !== version) {
    throw new Error(`${t.manifest} has version ${manifest.version}, expected ${version} (from manifest.json)`);
  }
  const files = SHARED.flatMap(listFiles).map((rel) => ({ name: rel, data: fs.readFileSync(path.join(root, rel)) }));
  files.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) + '\n' });
  files.push({ name: 'background.js', data: fs.readFileSync(path.join(root, t.background)) });

  const outDir = path.join(dist, name);
  for (const f of files) {
    const dest = path.join(outDir, f.name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, f.data);
  }
  const zip = await makeZip(files.map((f) => ({ name: f.name, data: f.data instanceof Buffer ? new Uint8Array(f.data) : f.data })));
  const out = path.join(dist, t.out(version));
  fs.writeFileSync(out, Buffer.from(await zip.arrayBuffer()));
  console.log(`${name.padEnd(9)} ${files.length} files → ${path.relative(root, out)}`);
}
