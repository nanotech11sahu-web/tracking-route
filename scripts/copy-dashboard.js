const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'apps', 'dashboard', 'dist');
const dest = path.join(__dirname, '..', 'apps', 'api', 'public', 'app');
if (!fs.existsSync(src)) {
  console.log('No dashboard build found; serving the test pages only.');
  process.exit(0);
}
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, { recursive: true });
console.log('Copied dashboard build to apps/api/public/app');
