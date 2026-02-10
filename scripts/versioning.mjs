import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

export const VERSION_TARGETS = [
  {path: 'package.json', field: 'version'},
  {path: 'client/package.json', field: 'version'},
  {path: 'mcp/package.json', field: 'version'},
  {path: 'extension/manifest.json', field: 'version'}
];

export function validateReleaseVersion(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Invalid release version "${version}". Expected format: X.Y.Z`);
  }
}

export function readJson(relativePath) {
  const absolutePath = path.join(ROOT, relativePath);
  return JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
}

export function writeJson(relativePath, value) {
  const absolutePath = path.join(ROOT, relativePath);
  fs.writeFileSync(absolutePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export function getVersions() {
  return VERSION_TARGETS.map((target) => {
    const doc = readJson(target.path);
    return {
      ...target,
      value: doc[target.field]
    };
  });
}

export function syncVersion(version) {
  validateReleaseVersion(version);
  const changes = [];
  for (const target of VERSION_TARGETS) {
    const doc = readJson(target.path);
    const current = doc[target.field];
    if (current !== version) {
      doc[target.field] = version;
      writeJson(target.path, doc);
      changes.push({path: target.path, from: current, to: version});
    }
  }
  return changes;
}

export function bumpVersion(version, kind) {
  validateReleaseVersion(version);
  const [major, minor, patch] = version.split('.').map(Number);

  if (kind === 'major') {
    return `${major + 1}.0.0`;
  }
  if (kind === 'minor') {
    return `${major}.${minor + 1}.0`;
  }
  if (kind === 'patch') {
    return `${major}.${minor}.${patch + 1}`;
  }

  throw new Error(`Unsupported bump kind "${kind}". Use patch|minor|major.`);
}
