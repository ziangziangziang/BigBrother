import {getVersions} from './versioning.mjs';

const versions = getVersions();
const expected = versions[0]?.value;
const mismatches = versions.filter((entry) => entry.value !== expected);

if (mismatches.length === 0) {
  console.log(`Version check passed: all targets are ${expected}`);
  process.exit(0);
}

console.error(`Version mismatch detected. Expected ${expected} across targets.`);
for (const mismatch of mismatches) {
  console.error(`- ${mismatch.path}: ${mismatch.value}`);
}
process.exit(1);
