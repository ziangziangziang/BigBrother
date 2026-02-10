import {getVersions, syncVersion} from './versioning.mjs';

const requestedVersion = process.argv[2] || process.env.RELEASE_VERSION;
if (!requestedVersion) {
  console.error('Usage: node scripts/sync-version.mjs <X.Y.Z>');
  process.exit(1);
}

try {
  const changes = syncVersion(requestedVersion);
  if (changes.length === 0) {
    console.log(`Versions already aligned at ${requestedVersion}`);
  } else {
    console.log(`Synced version to ${requestedVersion}`);
    for (const change of changes) {
      console.log(`- ${change.path}: ${change.from} -> ${change.to}`);
    }
  }

  const versions = getVersions();
  console.log('Current versions:');
  for (const entry of versions) {
    console.log(`- ${entry.path}: ${entry.value}`);
  }
} catch (error) {
  console.error(error.message || String(error));
  process.exit(1);
}
