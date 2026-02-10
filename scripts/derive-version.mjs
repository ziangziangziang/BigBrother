import {execSync} from 'node:child_process';

function safeExec(command) {
  try {
    return execSync(command, {encoding: 'utf8'}).trim();
  } catch {
    return '';
  }
}

function parseDescribe(raw) {
  const longMatch = /^v(\d+\.\d+\.\d+)-(\d+)-g([0-9a-f]+)(-dirty)?$/i.exec(raw);
  if (longMatch) {
    const [, base, distanceRaw, sha, dirtyRaw] = longMatch;
    const distance = Number(distanceRaw);
    const dirty = Boolean(dirtyRaw);

    if (distance === 0 && !dirty) {
      return base;
    }

    return `${base}-dev.${distance}+g${sha}${dirty ? '.dirty' : ''}`;
  }

  const tagMatch = /^v(\d+\.\d+\.\d+)(-dirty)?$/i.exec(raw);
  if (tagMatch) {
    const [, base, dirtyRaw] = tagMatch;
    const dirty = Boolean(dirtyRaw);
    return dirty ? `${base}-dev.0+dirty` : base;
  }

  const shaMatch = /^([0-9a-f]{7,})(-dirty)?$/i.exec(raw);
  if (shaMatch) {
    const [, sha, dirtyRaw] = shaMatch;
    return `0.0.0-dev.0+g${sha}${dirtyRaw ? '.dirty' : ''}`;
  }

  return '0.0.0-dev.0+unknown';
}

const described = safeExec('git describe --tags --long --dirty --match "v[0-9]*" --always');
const version = parseDescribe(described || '');
process.stdout.write(`${version}\n`);
