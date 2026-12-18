const atLeast = (version, major, minor) => {
  const [a = 0, b = 0] = String(version ?? "").split(".").map(n => Number.parseInt(n, 10) || 0);
  return a > major || (a === major && b >= minor);
};

const systemAudioMode = (platform, osVersion) =>
  platform === "win32" || (platform === "darwin" && atLeast(osVersion, 14, 2)) ? "loopback" : null;

const displayStreams = async ({ request, isAppUrl, mode, getSources, takeWindow = () => null }) => {
  if (!isAppUrl(request.securityOrigin)) return {};
  if (!request.audioRequested) {
    const picked = request.videoRequested ? takeWindow() : null;
    return picked ? { video: picked } : {};
  }
  if (!mode) return {};
  if (request.frame) return { video: request.frame, audio: mode };
  const [screen] = await getSources({ types: ["screen"] });
  return screen ? { video: screen, audio: mode } : {};
};

const ZOOM = /^Zoom (Meeting|Webinar)\b/i;
const MEET = /^Meet\s*[-\u2013\u2014:]\s|\bGoogle Meet\b/i;
const TEAMS = /\|\s*Microsoft Teams\b/i;
const TEAMS_PLACES = /^(Activity|Chat|Teams|Calendar|Calls|Files|OneDrive|Apps|Communities|Copilot|Help|Settings|Search|People|Planner|Approvals|Assignments|Shifts|Viva)\b/i;
const TEAMS_BITS = /Sharing control bar|compact view|Notification/i;
const OWN = /^QTR( Dev)?$/;

const meetingKind = name => {
  if (ZOOM.test(name)) return "zoom";
  if (TEAMS.test(name) && !TEAMS_BITS.test(name) && !TEAMS_PLACES.test(name)) return "teams";
  if (MEET.test(name)) return "meet";
  return null;
};

const findMeetingWindow = (sources, title) => {
  const named = sources.filter(s => s && typeof s.name === "string" && s.name.trim() && !OWN.test(s.name.trim()));
  const hint = typeof title === "string" ? title.trim().toLowerCase() : "";
  const hinted = hint.length >= 4 ? named.find(s => s.name.toLowerCase().startsWith(`${hint} |`) || (meetingKind(s.name) && s.name.toLowerCase().includes(hint))) : null;
  if (hinted) return hinted;
  for (const kind of ["zoom", "teams", "meet"]) {
    const found = named.find(s => meetingKind(s.name) === kind);
    if (found) return found;
  }
  return null;
};

const screenAccess = (platform, status) => (platform === "darwin" && status !== "granted" ? "blocked" : "open");

const NO_THUMBNAILS = { width: 0, height: 0 };

const createWindowPicker = ({ platform, accessStatus, getSources, now = Date.now, ttlMs = 10_000 }) => {
  let picked = null;
  return {
    find: async title => {
      const status = platform === "darwin" ? accessStatus() : "granted";
      if (screenAccess(platform, status) === "blocked") {
        if (status === "not-determined") await getSources({ types: ["window"], thumbnailSize: NO_THUMBNAILS }).catch(() => []);
        return { blocked: "permission" };
      }
      const sources = await getSources({ types: ["window"], thumbnailSize: NO_THUMBNAILS, fetchWindowIcons: false }).catch(() => []);
      const found = findMeetingWindow(sources, title);
      if (!found) return null;
      picked = { source: found, at: now() };
      return { id: found.id, name: found.name };
    },
    take: () => {
      const source = picked && now() - picked.at < ttlMs ? picked.source : null;
      picked = null;
      return source;
    },
  };
};

module.exports = { systemAudioMode, displayStreams, findMeetingWindow, screenAccess, createWindowPicker };
