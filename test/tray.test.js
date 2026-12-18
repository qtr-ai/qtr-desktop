const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { composeBitmaps, cleanAgenda, cleanNotice, trayMenu, trayTitle, setupTray } = require("../tray");

const NOW = Date.parse("2026-12-04T09:00:00Z");
const item = over => ({ id: "t1", kind: "event", title: "Standup", time: "10:00", startsAt: "2026-12-04T10:00:00Z", endsAt: "2026-12-04T10:30:00Z", ...over });

test("the title shows the next item and when it starts", () => {
  assert.equal(trayTitle({ items: [item()], recording: false, hidden: false }, NOW), "Standup • in 1 hr");
  assert.equal(trayTitle({ items: [item({ startsAt: "2026-12-04T09:05:00Z" })], recording: false, hidden: false }, NOW), "Standup • in 5 min");
  assert.equal(trayTitle({ items: [item({ startsAt: "2026-12-04T08:50:00Z" })], recording: false, hidden: false }, NOW), "Standup • now");
});

test("the title skips what has ended and untimed tasks, and clips long names", () => {
  const ended = item({ id: "a", startsAt: "2026-12-04T08:00:00Z", endsAt: "2026-12-04T08:30:00Z" });
  const untimed = item({ id: "b", kind: "task", startsAt: null, endsAt: null });
  const long = item({ id: "c", title: "Quarterly planning with the whole design team", startsAt: "2026-12-04T09:30:00Z" });
  assert.equal(trayTitle({ items: [ended, untimed, long], recording: false, hidden: false }, NOW), "Quarterly planning with… • in 30 min");
  assert.equal(trayTitle({ items: [ended, untimed], recording: false, hidden: false }, NOW), "");
});

test("only the logo shows until an hour before the next item", () => {
  assert.equal(trayTitle({ items: [item({ startsAt: "2026-12-04T13:00:00Z", endsAt: "2026-12-04T13:30:00Z" })], recording: false, hidden: false }, NOW), "");
  assert.equal(trayTitle({ items: [item({ startsAt: "2026-12-04T10:01:00Z" })], recording: false, hidden: false }, NOW), "");
  assert.equal(trayTitle({ items: [item({ startsAt: "2026-12-04T10:00:00Z" })], recording: false, hidden: false }, NOW), "Standup • in 1 hr");
});

test("hiding the next item clears the title; recording always shows", () => {
  assert.equal(trayTitle({ items: [item()], recording: false, hidden: true }, NOW), "");
  assert.match(trayTitle({ items: [item()], recording: true, hidden: true }, NOW), /Recording$/);
});

test("the agenda from the page is cleaned before use", () => {
  const got = cleanAgenda([item(), { id: "x", kind: "meeting", title: "Bad kind" }, { kind: "task", title: "No id" }, item({ id: "y", startsAt: "soon", time: 5 }), null]);
  assert.deepEqual(got.map(i => i.id), ["t1", "y"]);
  assert.equal(got[1].startsAt, null);
  assert.equal(got[1].time, null);
  assert.deepEqual(cleanAgenda("nope"), []);
  assert.equal(cleanAgenda(Array.from({ length: 50 }, (_, n) => item({ id: `t${n}` }))).length, 20);
});

test("the menu lists today's items in time order, each with its kind's icon, then the notetaker, QTR, hiding and quitting", () => {
  const opened = [];
  const act = { open: id => opened.push(id), notetaker() {}, show() {}, toggleHidden() {}, quit() {} };
  const items = [
    item({ id: "t3", kind: "routine", title: "Gym", time: "18:00", startsAt: "2026-12-04T18:00:00Z", endsAt: "2026-12-04T19:00:00Z" }),
    item(),
    item({ id: "t2", kind: "task", title: "Send the deck", time: null, startsAt: null, endsAt: null }),
    item({ id: "t4", kind: "task", title: "Call the bank", time: "09:30", startsAt: "2026-12-04T09:30:00Z", endsAt: null }),
  ];
  const icons = { event: "E", task: "T", routine: "R" };
  const menu = trayMenu({ items, recording: false, hidden: false, notetaker: true }, act, i => icons[i.kind]);
  assert.deepEqual(menu.map(m => m.label ?? "—"), ["Send the deck", "09:30   Call the bank", "10:00   Standup", "18:00   Gym", "—", "Record a meeting", "Open QTR", "Hide next item", "—", "Quit QTR"]);
  assert.deepEqual(menu.slice(0, 4).map(m => m.icon), ["T", "T", "E", "R"]);
  assert.equal(menu.some(m => m.label === "Events" || m.label === "Tasks" || m.label === "Routines"), false);
  menu[2].click();
  assert.deepEqual(opened, ["t1"]);
  assert.equal(trayMenu({ items: [], recording: true, hidden: true }, act)[0].label, "Nothing else today");
  assert.equal(trayMenu({ items: [], recording: true, hidden: true, notetaker: false }, act).some(m => m.label === "Open Notetaker"), true);
  assert.equal(trayMenu({ items, recording: false, hidden: false, notetaker: false }, act).some(m => /Notetaker|Record a meeting/.test(m.label ?? "")), false);
});

test("setupTray draws a template icon on a Mac and keeps the hidden choice", () => {
  const calls = { title: [], saved: [] };
  const loaded = [];
  let template = false;
  class Tray {
    setTitle(t) { calls.title.push(t); }
    setImage() {}
    setToolTip() {}
    setContextMenu() {}
    destroy() {}
  }
  const image = { setTemplateImage: on => { template = on; }, resize: () => image };
  const menus = [];
  const tray = setupTray({
    Tray,
    Menu: { buildFromTemplate: t => { menus.push(t); return t; } },
    nativeImage: { createFromPath: p => { loaded.push(path.basename(p)); return image; } },
    iconPath: "trayTemplate.png",
    platform: "darwin",
    readHidden: () => false,
    writeHidden: hidden => calls.saved.push(hidden),
    act: { open() {}, notetaker() {}, show() {}, quit() {} },
    now: () => NOW,
  });
  tray.setAgenda({ items: [item()], notetaker: true });
  assert.equal(template, true);
  assert.deepEqual(loaded.slice(1).sort(), ["eventTemplate.png", "routineTemplate.png", "taskTemplate.png"]);
  assert.equal(menus.at(-1)[0].icon, image);
  assert.equal(calls.title.at(-1), "Standup • in 1 hr");
  menus.at(-1).find(m => m.label === "Hide next item").click();
  assert.deepEqual(calls.saved, [true]);
  assert.equal(calls.title.at(-1), "");
  tray.destroy();
});

test("only events with a join link count as starting, from a minute before to five minutes after", () => {
  const { startingNow, startKey } = require("../tray");
  const call = item({ joinable: true, startsAt: "2026-12-04T09:00:30Z" });
  assert.deepEqual(startingNow([call, item({ startsAt: "2026-12-04T09:00:30Z" })], NOW, new Set()).map(i => i.title), ["Standup"]);
  assert.equal(startingNow([call], Date.parse("2026-12-04T08:59:00Z") - 1, new Set()).length, 0);
  assert.equal(startingNow([call], Date.parse("2026-12-04T09:05:30Z") + 1, new Set()).length, 0);
  assert.equal(startingNow([call], NOW, new Set([startKey(call)])).length, 0);
  assert.equal(cleanAgenda([{ ...call, kind: "task" }])[0].joinable, false);
});

test("a joinable event starting asks once, and not while recording or with the notetaker off", () => {
  const started = [];
  let at = Date.parse("2026-12-04T08:59:30Z");
  class Tray { setTitle() {} setImage() {} setToolTip() {} setContextMenu() {} destroy() {} }
  const image = { setTemplateImage() {}, resize: () => image };
  const tray = setupTray({
    Tray, Menu: { buildFromTemplate: t => t }, nativeImage: { createFromPath: () => image }, iconPath: "trayTemplate.png", platform: "darwin",
    readHidden: () => false, writeHidden() {}, act: { open() {}, notetaker() {}, show() {}, quit() {}, meetingStarting: i => started.push(i.id) }, now: () => at,
  });
  const agenda = { items: [item({ id: "e1", joinable: true, startsAt: "2026-12-04T09:00:00Z" })], notetaker: true };
  tray.setRecording(true);
  tray.setAgenda(agenda);
  assert.deepEqual(started, []);
  tray.setRecording(false);
  tray.setAgenda(agenda);
  tray.setAgenda(agenda);
  assert.deepEqual(started, ["e1"]);
  tray.setAgenda({ ...agenda, notetaker: false });
  at += 60_000;
  tray.setAgenda({ items: [item({ id: "e2", joinable: true, startsAt: "2026-12-04T09:00:30Z" })], notetaker: false });
  assert.deepEqual(started, ["e1"]);
  tray.destroy();
});

const PNG = "data:image/png;base64,iVBORw0KGgo=";

test("an item's icon from the page is kept only when it is a small PNG", () => {
  const [kept, link, svg, huge] = cleanAgenda([
    item({ id: "a", icon: PNG, iconTemplate: true }),
    item({ id: "b", icon: "https://example.com/x.png" }),
    item({ id: "c", icon: "data:image/svg+xml;base64,PHN2Zz4=" }),
    item({ id: "d", icon: "data:image/png;base64," + "A".repeat(100_001) }),
  ]);
  assert.equal(kept.icon, PNG);
  assert.equal(kept.iconTemplate, true);
  assert.equal(link.icon, undefined);
  assert.equal(svg.icon, undefined);
  assert.equal(huge.icon, undefined);
  assert.equal(cleanAgenda([item({ icon: PNG })])[0].iconTemplate, false);
});

test("the menu shows the page's icon for an item, and the kind's own icon when there is none", () => {
  const made = [];
  const kindIcon = { setTemplateImage() {}, resize: () => kindIcon, isEmpty: () => false, kind: true };
  const pageImage = { setTemplateImage: on => { pageImage.template = on; }, isEmpty: () => false, page: true };
  const menus = [];
  const tray = setupTray({
    Tray: class { setTitle() {} setImage() {} setToolTip() {} setContextMenu() {} destroy() {} },
    Menu: { buildFromTemplate: t => { menus.push(t); return t; } },
    nativeImage: {
      createFromPath: () => kindIcon,
      createFromBuffer: (buf, opts) => { made.push(opts); return pageImage; },
    },
    iconPath: "trayTemplate.png", platform: "darwin", readHidden: () => false, writeHidden() {},
    act: { open() {}, notetaker() {}, show() {}, quit() {} }, now: () => NOW,
  });
  tray.setAgenda({ items: [item({ id: "g", kind: "routine", title: "gym", icon: PNG, iconTemplate: true }), item({ id: "t", kind: "task", title: "Send the deck", startsAt: null, endsAt: null })] });
  const rows = menus.at(-1).slice(0, 2);
  assert.equal(rows.find(r => /gym/.test(r.label)).icon, pageImage);
  assert.equal(rows.find(r => /Send the deck/.test(r.label)).icon, kindIcon);
  assert.deepEqual(made, [{ scaleFactor: 2 }]);
  assert.equal(pageImage.template, true);
  tray.setAgenda({ items: [item({ id: "g", kind: "routine", title: "gym", icon: PNG, iconTemplate: true })] });
  assert.equal(made.length, 1);
  tray.destroy();
});

test("two bitmaps are put side by side with a gap, each centered vertically", () => {
  const bitmap = (width, height, byte) => ({ width, height, data: Buffer.alloc(width * height * 4, byte) });
  const out = composeBitmaps(bitmap(4, 4, 1), bitmap(2, 2, 2), 3);
  assert.equal(out.width, 4 + 3 + 2);
  assert.equal(out.height, 4);
  assert.equal(out.data.length, out.width * out.height * 4);
  const pixel = (x, y) => out.data[(y * out.width + x) * 4];
  assert.equal(pixel(0, 0), 1);
  assert.equal(pixel(3, 3), 1);
  assert.equal(pixel(4, 1), 0);
  assert.equal(pixel(6, 1), 0);
  assert.equal(pixel(7, 0), 0);
  assert.equal(pixel(7, 1), 2);
  assert.equal(pixel(8, 2), 2);
  assert.equal(pixel(7, 3), 0);
});

// A fake image with a 2x bitmap of w by h points, every byte `byte`.
const bitmapImage = (w, h, byte) => {
  const img = {
    byte, template: false,
    setTemplateImage: on => { img.template = on; }, resize: () => img, isEmpty: () => false,
    getSize: () => ({ width: w, height: h }), toBitmap: () => Buffer.alloc(w * 2 * h * 2 * 4, byte),
  };
  return img;
};

// The first byte of the pixel at (x, y) of a composed image.
const pixelOf = (img, x, y) => img.data[(y * img.opts.width + x) * 4];

const barRig = (over = {}) => {
  const bars = [];
  const logo = bitmapImage(18, 18, 1);
  const kindIcon = bitmapImage(16, 16, 2);
  const pageImage = bitmapImage(16, 16, 3);
  const composed = [];
  const tray = setupTray({
    Tray: class { setTitle() {} setImage(i) { bars.push(i); } setToolTip() {} setContextMenu() {} destroy() {} },
    Menu: { buildFromTemplate: t => t },
    nativeImage: {
      createFromPath: p => (path.basename(p) === "trayTemplate.png" ? logo : kindIcon),
      createFromBuffer: () => pageImage,
      createFromBitmap: (data, opts) => { const img = bitmapImage(opts.width / opts.scaleFactor, opts.height / opts.scaleFactor, data[0]); img.opts = opts; img.data = data; composed.push(img); return img; },
    },
    iconPath: "trayTemplate.png", platform: "darwin", readHidden: () => false, writeHidden() {},
    act: { open() {}, notetaker() {}, show() {}, quit() {} }, now: () => NOW, ...over,
  });
  return { tray, bars, composed, logo, kindIcon, pageImage };
};

test("while the title names the next item, the menu bar shows the logo and that item's glyph, and the logo again after", () => {
  const { tray, bars, composed, logo } = barRig();
  const gym = { id: "g", kind: "routine", title: "gym", time: "9:20", startsAt: "2026-12-04T09:20:00Z", endsAt: "2026-12-04T10:00:00Z", icon: PNG, iconTemplate: true };
  tray.setAgenda({ items: [gym] });
  assert.equal(bars.length, 1);
  assert.equal(composed.length, 1);
  assert.equal(bars[0], composed[0]);
  assert.equal(composed[0].template, true);
  assert.deepEqual([composed[0].opts.width, composed[0].opts.height, composed[0].opts.scaleFactor], [36 + 6 + 32, 36, 2]);
  assert.equal(composed[0].data[0], 1);
  assert.equal(pixelOf(composed[0], 4, 4), 1, "the logo comes first");
  assert.equal(pixelOf(composed[0], 36 + 6 + 4, 2 + 4), 3, "then the item's own glyph, centered a point below the top");
  assert.equal(pixelOf(composed[0], 36 + 2, 18), 0, "with a gap between");
  tray.setAgenda({ items: [gym] });
  assert.equal(bars.length, 1, "the same glyph does not redraw the bar");
  tray.setAgenda({ items: [{ ...gym, startsAt: "2026-12-04T11:30:00Z", endsAt: "2026-12-04T12:00:00Z" }] });
  assert.equal(bars.at(-1), logo, "more than an hour away: only the logo");
  tray.destroy();
});

test("a glyph in colour is not tinted by the menu bar, so the bar takes the plain mark for the kind", () => {
  const { tray, bars, composed, kindIcon } = barRig();
  tray.setAgenda({ items: [item({ icon: PNG, iconTemplate: false, startsAt: "2026-12-04T09:30:00Z" })] });
  assert.equal(composed.length, 1);
  assert.equal(pixelOf(composed[0], 36 + 6 + 4, 2 + 4), kindIcon.byte, "the glyph is the kind's own mark, not the page's colour picture");
  assert.equal(composed[0].template, true);
  assert.equal(bars[0], composed[0]);
  tray.destroy();
});

test("the bar keeps just the logo while recording, when the next item is hidden, and when the glyph can't be drawn", () => {
  const rig = barRig();
  const soon = item({ startsAt: "2026-12-04T09:30:00Z" });
  rig.tray.setRecording(true);
  rig.tray.setAgenda({ items: [soon] });
  assert.equal(rig.bars.length, 0);
  rig.tray.destroy();

  let hidden = true;
  const h = barRig({ readHidden: () => hidden });
  h.tray.setAgenda({ items: [soon] });
  assert.equal(h.bars.length, 0);
  h.tray.destroy();

  const broken = barRig({ nativeImage: { createFromPath: () => ({ setTemplateImage() {}, resize() { return this; }, isEmpty: () => false }), createFromBuffer: () => null } });
  broken.tray.setAgenda({ items: [soon] });
  assert.equal(broken.bars.length, 1);
  assert.equal(typeof broken.bars[0].setTemplateImage, "function", "falls back to the logo, never throws");
  broken.tray.destroy();
});

test("a tour notice keeps short plain text and needs a title", () => {
  assert.deepEqual(cleanNotice({ title: " Launch sync is starting ", body: "Record it with QTR?", action: "Record" }), { title: "Launch sync is starting", body: "Record it with QTR?", action: "Record" });
  assert.deepEqual(cleanNotice({ title: "x".repeat(500), body: 4, action: null }), { title: "x".repeat(120), body: "", action: "" });
  assert.equal(cleanNotice({ body: "no title" }), null);
  assert.equal(cleanNotice(null), null);
});
