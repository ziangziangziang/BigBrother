import {readJson} from './versioning.mjs';
import {bumpVersion, syncVersion} from './versioning.mjs';

const kind = process.argv[2];
if (!kind) {
  console.error('Usage: node scripts/release-version.mjs <patch|minor|major>');
  process.exit(1);
}

try {
  const rootPackage = readJson('package.json');
  const currentVersion = rootPackage.version;
  const nextVersion = bumpVersion(currentVersion, kind);
  const changes = syncVersion(nextVersion);

  console.log(`Bumped ${kind}: ${currentVersion} -> ${nextVersion}`);
  if (changes.length === 0) {
    console.log('No file changes were needed.');
  } else {
    for (const change of changes) {
      console.log(`- ${change.path}: ${change.from} -> ${change.to}`);
    }
  }
  console.log(`Next step: git commit and git tag v${nextVersion}`);
} catch (error) {
  console.error(error.message || String(error));
  process.exit(1);
}
