const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { cleanAgenda, trayMenu, trayTitle, setupTray } = require("../tray");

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
  assert.deepEqual(menu.map(m => m.label ?? "—"), ["Send the deck", "09:30   Call the bank", "10:00   Standup", "18:00   Gym", "—", "Start Notetaker", "Open QTR", "Hide next item", "—", "Quit QTR"]);
  assert.deepEqual(menu.slice(0, 4).map(m => m.icon), ["T", "T", "E", "R"]);
  assert.equal(menu.some(m => m.label === "Events" || m.label === "Tasks" || m.label === "Routines"), false);
  menu[2].click();
  assert.deepEqual(opened, ["t1"]);
  assert.equal(trayMenu({ items: [], recording: true, hidden: true }, act)[0].label, "Nothing else today");
  assert.equal(trayMenu({ items: [], recording: true, hidden: true, notetaker: false }, act).some(m => m.label === "Open Notetaker"), true);
  assert.equal(trayMenu({ items, recording: false, hidden: false, notetaker: false }, act).some(m => /Notetaker/.test(m.label ?? "")), false);
});

test("setupTray draws a template icon on a Mac and keeps the hidden choice", () => {
  const calls = { title: [], saved: [] };
  const loaded = [];
  let template = false;
  class Tray {
    setTitle(t) { calls.title.push(t); }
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
  class Tray { setTitle() {} setToolTip() {} setContextMenu() {} destroy() {} }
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
    Tray: class { setTitle() {} setToolTip() {} setContextMenu() {} destroy() {} },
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
