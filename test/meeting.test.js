const test = require("node:test");
const assert = require("node:assert/strict");
const { createWindowPicker, displayStreams, findMeetingWindow, screenAccess, systemAudioMode } = require("../meeting");

const app = url => url.startsWith("https://app.qtr.ai");
const frame = { url: "https://app.qtr.ai/" };
const screen = { id: "screen:1" };
const ask = ({ request, ...over }) => displayStreams({
  isAppUrl: app,
  mode: "loopback",
  getSources: async () => [screen],
  ...over,
  request: { securityOrigin: "https://app.qtr.ai", audioRequested: true, frame, ...request },
});

test("call audio is heard on Windows and on macOS 14.2 or later", () => {
  assert.equal(systemAudioMode("win32", "10.0.26100"), "loopback");
  assert.equal(systemAudioMode("darwin", "14.2.1"), "loopback");
  assert.equal(systemAudioMode("darwin", "15.0"), "loopback");
  assert.equal(systemAudioMode("darwin", "14.1"), null);
  assert.equal(systemAudioMode("darwin", "13.6.7"), null);
  assert.equal(systemAudioMode("linux", "6.1"), null);
});

test("QTR's own page gets its frame and the system audio, with no screen picker", async () => {
  assert.deepEqual(await ask({}), { video: frame, audio: "loopback" });
});

test("without a frame it falls back to the screen", async () => {
  assert.deepEqual(await ask({ request: { frame: null } }), { video: screen, audio: "loopback" });
});

test("other pages, requests without audio, and Macs that can't hear the call are refused", async () => {
  assert.deepEqual(await ask({ request: { securityOrigin: "https://evil.example" } }), {});
  assert.deepEqual(await ask({ request: { audioRequested: false } }), {});
  assert.deepEqual(await ask({ mode: null }), {});
});

test("a video-only request from QTR gets the meeting window picked just before, once", async () => {
  const zoom = { id: "window:42:0", name: "Zoom Meeting" };
  let picked = zoom;
  const takeWindow = () => { const w = picked; picked = null; return w; };
  assert.deepEqual(await ask({ takeWindow, request: { audioRequested: false, videoRequested: true } }), { video: zoom });
  assert.deepEqual(await ask({ takeWindow, request: { audioRequested: false, videoRequested: true } }), {});
  picked = zoom;
  assert.deepEqual(await ask({ takeWindow, request: { audioRequested: false, videoRequested: true, securityOrigin: "https://evil.example" } }), {});
  assert.deepEqual(await ask({ takeWindow, mode: null, request: { audioRequested: false, videoRequested: true } }), { video: zoom });
});

const win = name => ({ id: `window:${name.length}:0`, name });

test("finds the call window of Zoom, Teams or Meet, and nothing else", () => {
  assert.equal(findMeetingWindow([win("Slack"), win("Zoom Workplace"), win("Zoom Meeting")])?.name, "Zoom Meeting");
  assert.equal(findMeetingWindow([win("Zoom Webinar")])?.name, "Zoom Webinar");
  assert.equal(findMeetingWindow([win("Chat | Priya | Microsoft Teams"), win("Calendar | Microsoft Teams"), win("Weekly sync | Microsoft Teams")])?.name, "Weekly sync | Microsoft Teams");
  assert.equal(findMeetingWindow([win("Sharing control bar | Microsoft Teams"), win("Meeting compact view | Microsoft Teams")]), null);
  assert.equal(findMeetingWindow([win("Meet - abc-defg-hij - Google Chrome")])?.name, "Meet - abc-defg-hij - Google Chrome");
  assert.equal(findMeetingWindow([win("Meet \u2013 Launch review - Microsoft Edge")])?.name, "Meet \u2013 Launch review - Microsoft Edge");
  assert.equal(findMeetingWindow([win("Inbox - Gmail - Google Chrome"), win("Meetup notes - Notion"), win("QTR"), win(""), { id: "x", name: null }]), null);
});

test("prefers the window named after the meeting's calendar event, as new Teams names it", () => {
  const sources = [win("Zoom Meeting"), win("Sprint Review | Contoso | kay@contoso.com")];
  assert.equal(findMeetingWindow(sources, "Sprint Review")?.name, "Sprint Review | Contoso | kay@contoso.com");
  assert.equal(findMeetingWindow(sources, "Standup")?.name, "Zoom Meeting");
  assert.equal(findMeetingWindow(sources, "Sp")?.name, "Zoom Meeting");
});

test("a Mac needs Screen Recording allowed; Windows needs nothing", () => {
  assert.equal(screenAccess("darwin", "granted"), "open");
  assert.equal(screenAccess("darwin", "not-determined"), "blocked");
  assert.equal(screenAccess("darwin", "denied"), "blocked");
  assert.equal(screenAccess("win32", "granted"), "open");
});

test("the picker finds the call window, keeps it for 10 seconds for the next capture, and hands it over once", async () => {
  let clock = 1000;
  const asked = [];
  const picker = createWindowPicker({ platform: "win32", accessStatus: () => "denied", getSources: async o => { asked.push(o); return [win("Slack"), win("Zoom Meeting")]; }, now: () => clock });
  assert.deepEqual(await picker.find(null), { id: win("Zoom Meeting").id, name: "Zoom Meeting" });
  assert.deepEqual(asked[0], { types: ["window"], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
  assert.equal(picker.take()?.name, "Zoom Meeting");
  assert.equal(picker.take(), null);
  await picker.find(null);
  clock += 11_000;
  assert.equal(picker.take(), null);
});

test("on a Mac without Screen Recording the picker says so, and asks macOS once when it never asked", async () => {
  const asked = [];
  const getSources = async o => { asked.push(o); return [win("Zoom Meeting")]; };
  assert.deepEqual(await createWindowPicker({ platform: "darwin", accessStatus: () => "not-determined", getSources }).find(null), { blocked: "permission" });
  assert.equal(asked.length, 1);
  assert.deepEqual(await createWindowPicker({ platform: "darwin", accessStatus: () => "denied", getSources }).find(null), { blocked: "permission" });
  assert.equal(asked.length, 1);
  assert.equal((await createWindowPicker({ platform: "darwin", accessStatus: () => "granted", getSources }).find(null))?.name, "Zoom Meeting");
});

test("the picker answers nothing when there is no call window or listing fails", async () => {
  assert.equal(await createWindowPicker({ platform: "win32", getSources: async () => [win("Slack")] }).find(null), null);
  assert.equal(await createWindowPicker({ platform: "win32", getSources: async () => { throw new Error("no"); } }).find(null), null);
});
