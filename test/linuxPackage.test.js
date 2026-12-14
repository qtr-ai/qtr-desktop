const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const metainfo = fs.readFileSync(path.join(root, "build/linux/ai.qtr.desktop.metainfo.xml"), "utf8");
const tag = name => metainfo.match(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`))?.[1];

test("the AppStream file names the app the way the package does", () => {
  assert.equal(tag("id"), pkg.build.appId);
  assert.equal(tag("name"), pkg.build.productName);
  assert.equal(tag("summary"), pkg.build.linux.synopsis);
  assert.equal(tag("binary"), pkg.build.linux.executableName);
  assert.match(metainfo, new RegExp(`<launchable type="desktop-id">${pkg.build.linux.executableName}\\.desktop</launchable>`));
  assert.match(metainfo, new RegExp(`<icon type="stock">${pkg.build.linux.executableName}</icon>`));
  assert.equal(tag("project_license"), "LicenseRef-proprietary");
});

test("every link in the AppStream file is a web address (a mailto: link fails AppStream's own validator)", () => {
  const urls = [...metainfo.matchAll(/<url type="[^"]+">([^<]*)<\/url>/g)].map(m => m[1]);
  assert.ok(urls.length > 0);
  for (const url of urls) assert.match(url, /^https?:\/\//);
});

test("the package ships the icon at the sizes an icon theme reads, and installs the AppStream file", () => {
  const dir = path.join(root, pkg.build.linux.icon);
  const sizes = fs.readdirSync(dir).map(f => Number(f.split("x")[0])).sort((a, b) => a - b);
  assert.deepEqual(sizes, [16, 24, 32, 48, 64, 128, 256, 512]);
  const [source, target] = pkg.build.deb.fpm[0].split("=");
  assert.ok(fs.existsSync(path.join(root, source)));
  assert.equal(target, `/usr/share/metainfo/${path.basename(source)}`);
  assert.equal(pkg.license, "Proprietary");
});
