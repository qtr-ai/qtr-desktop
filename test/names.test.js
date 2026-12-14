const test = require("node:test");
const assert = require("node:assert");
const pkg = require("../package.json");

// What people see (the app, the installer files, the Linux package) says QTR on every system, never the repo's name.
test("the build names everything QTR, and the repo's name only addresses the update feed", () => {
  const { publish, ...build } = pkg.build;
  assert.strictEqual(build.productName, "QTR");
  assert.strictEqual(build.deb.packageName, "qtr");
  assert.strictEqual(build.linux.executableName, "qtr");
  for (const file of [build.win.artifactName, build.linux.artifactName]) assert.match(file, /^QTR-/);
  assert.doesNotMatch(JSON.stringify(build), /qtr-(mac|desktop)/i);
  assert.strictEqual(publish[0].repo, "qtr-mac"); // shortcut: the repo's old name until it is renamed to qtr-desktop, after a release that points at the new one
});
