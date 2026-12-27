// Runs before "npm install" (see package.json). The database is built into Node, but only from version 22.13.
// Without this, an older Node installs fine and then stops with "No such built-in module: node:sqlite".
const [major, minor] = process.versions.node.split('.').map(Number);

if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Vouchy needs Node.js 22.13 or later. This is ${process.versions.node}. Get a newer one at https://nodejs.org and run "npm install" again.`);
  process.exit(1);
}
