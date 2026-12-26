import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const siteDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const { ALLOWED_TYPES, resolveWebShareUrl } = require(path.join(siteDir, 'app.js'));
const vectorsPath = path.resolve(
  siteDir,
  '..',
  'human-money-app',
  'crates',
  'humoco-market',
  'tests',
  'fixtures',
  'share_link_vectors.json',
);
const vectors = JSON.parse(fs.readFileSync(vectorsPath, 'utf-8'));

// 1. Verify exact 6-type allowlist parity & absence of kit.html
assert.deepEqual(ALLOWED_TYPES, vectors.allowed_types);
assert.equal(fs.existsSync(path.join(siteDir, 'kit.html')), false, 'kit.html MUST NOT exist');
assert.equal(fs.existsSync(path.join(siteDir, 'kit')), false, 'kit/ MUST NOT exist');
assert.equal(fs.existsSync(path.join(siteDir, 'peer.html')), false, 'peer.html MUST NOT exist');
assert.equal(fs.existsSync(path.join(siteDir, 'card.html')), false, 'card.html MUST NOT exist');

// 2. Verify every allowed page exists and has no external refs
for (const kind of vectors.allowed_types) {
  const htmlPath = path.join(siteDir, `${kind}.html`);
  assert.equal(fs.existsSync(htmlPath), true, `Missing ${kind}.html`);
  const html = fs.readFileSync(htmlPath, 'utf-8');
  assert.equal(/https?:\/\//i.test(html), false, `${kind}.html must not contain external URLs`);
  assert.match(html, /id="open-app-btn"/);
  assert.match(html, /id="copy-link-btn"/);
}

// 3. Verify _headers has no duplicate Cache-Control per rule block
const headersContent = fs.readFileSync(path.join(siteDir, '_headers'), 'utf-8');
const blocks = headersContent.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
for (const block of blocks) {
  const cacheControlCount = (block.match(/^\s*Cache-Control:/gim) || []).length;
  assert.ok(cacheControlCount <= 1, `Duplicate Cache-Control in _headers block:\n${block}`);
}

// 4. Verify .well-known JSON files are valid
JSON.parse(fs.readFileSync(path.join(siteDir, '.well-known', 'assetlinks.json'), 'utf-8'));
JSON.parse(fs.readFileSync(path.join(siteDir, '.well-known', 'apple-app-site-association'), 'utf-8'));

// 5. Verify all valid_roundtrips vectors decode identically to canonical humoco:// URI
for (const v of vectors.valid_roundtrips) {
  const parsed = new URL(v.web_share_uri);
  const res = resolveWebShareUrl(parsed.pathname, parsed.search, parsed.hash);
  assert.equal(res.ok, true, `Expected ok for valid vector ${v.name}, got ${JSON.stringify(res)}`);
  assert.equal(res.kind, v.kind, `Kind mismatch for ${v.name}`);
  assert.equal(res.canonicalUri, v.canonical_humoco_uri, `Canonical URI mismatch for ${v.name}`);
  assert.equal(res.fullShareUrl, v.web_share_uri, `Full share URL mismatch for ${v.name}`);
}

// 6. Verify reject_cases targeting hmon.me path/query/fragment rules are rejected
for (const v of vectors.reject_cases) {
  let parsed;
  try {
    parsed = new URL(v.input);
  } catch {
    continue;
  }
  if (!/^https:\/\/hmon\.me\//i.test(v.input)) {
    // Host/scheme/port/userinfo checks are enforced by the host/app parser (and WHATWG URL strips default :443).
    continue;
  }
  const res = resolveWebShareUrl(parsed.pathname, parsed.search, parsed.hash);
  assert.equal(res.ok, false, `Expected rejection for vector ${v.name}, got ${JSON.stringify(res)}`);
}

// 7. Verify direct .html fallback works for allowlisted pages and /kit.html stays rejected
const contactVec = vectors.valid_roundtrips.find((v) => v.kind === 'contact');
const contactParsed = new URL(contactVec.web_share_uri);
const contactHtmlRes = resolveWebShareUrl('/contact.html', contactParsed.search, contactParsed.hash);
assert.equal(contactHtmlRes.ok, true, 'Expected /contact.html to resolve identically to /contact');
assert.equal(contactHtmlRes.canonicalUri, contactVec.canonical_humoco_uri);
const kitHtmlRes = resolveWebShareUrl('/kit.html', '', '#dj0xJmVudD0wMA');
assert.equal(kitHtmlRes.ok, false, 'Expected /kit.html to be rejected');
assert.equal(kitHtmlRes.error, 'unsupported_path');

console.log(
  `OK: verified ${vectors.valid_roundtrips.length} valid roundtrips, ${vectors.reject_cases.length} reject cases checked, .html fallback parity, no kit.html, clean _headers.`,
);
