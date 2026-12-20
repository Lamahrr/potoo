// Converts uBlock Origin's scriptlets and redirect resources plus Brave's own
// resources into the JSON format adblock-rust loads.
// Usage: node build-resources.mjs <uBlock checkout> <brave/adblock-resources checkout> <out.json>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [ubo, brave, out] = process.argv.slice(2).map(p => path.resolve(p));
const load = p => import(pathToFileURL(path.join(ubo, p)).href);
const b64 = data => Buffer.from(data).toString('base64');
const TRUSTED = 1;
const resources = new Map();

const { builtinScriptlets } = await load('src/js/resources/scriptlets.js');
for (const s of builtinScriptlets) {
    resources.set(s.name, {
        name: s.name,
        aliases: s.aliases ?? [],
        kind: { mime: s.name.endsWith('.fn') ? 'fn/javascript' : 'application/javascript' },
        content: b64(s.fn.toString()),
        dependencies: s.dependencies ?? [],
        ...(s.requiresTrust ? { permission: TRUSTED } : {}),
    });
}

const MIME = {
    '.css': 'text/css', '.gif': 'image/gif', '.html': 'text/html', '.js': 'application/javascript',
    '.json': 'application/json', '.mp3': 'audio/mp3', '.mp4': 'video/mp4', '.png': 'image/png',
    '.txt': 'text/plain', '.xml': 'text/xml',
};
const { default: redirects } = await load('src/js/redirect-resources.js');
for (const [name, details] of redirects) {
    const file = path.join(ubo, 'src/web_accessible_resources', name);
    if (!fs.existsSync(file)) { console.error(`missing: ${name}`); continue; }
    resources.set(name, {
        name,
        aliases: [details.alias ?? []].flat(),
        kind: { mime: MIME[path.extname(name)] ?? 'application/octet-stream' },
        content: b64(fs.readFileSync(file)),
    });
}

for (const r of JSON.parse(fs.readFileSync(path.join(brave, 'dist/resources.json'), 'utf8'))) {
    if (!resources.has(r.name)) resources.set(r.name, r);
}
fs.writeFileSync(out, JSON.stringify([...resources.values()]));
console.log(`${resources.size} resources -> ${out}`);
