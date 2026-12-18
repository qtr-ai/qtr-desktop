const { contextBridge, ipcRenderer } = require("electron");

const systemAudio = process.argv.find(arg => arg.startsWith("--qtr-system-audio="))?.split("=")[1];
const windowCapture = process.platform === "darwin" || process.platform === "win32";

// The web app (app.qtr.ai) looks for window.qtrDesktop and, when it's there, signs in through the default browser.
contextBridge.exposeInMainWorld("qtrDesktop", {
  isDesktop: true,
  // "inset" is what puts the web app's toolbar in the strip along the top (the Mac layout, with room for the traffic
  // lights at its left). Windows and Linux report it too, so the desk looks the same on every system; their window
  // keeps its own title bar above it.
  titleBar: "inset",
  isFullScreen: () => ipcRenderer.invoke("qtr:is-full-screen"),
  onFullScreenChange: cb => {
    const listener = (_event, full) => cb(full);
    ipcRenderer.on("qtr:full-screen", listener);
    return () => ipcRenderer.removeListener("qtr:full-screen", listener);
  },
  startGoogleSignIn: () => ipcRenderer.invoke("qtr:start-sign-in"),
  openExternal: url => ipcRenderer.invoke("qtr:open-external", url),
  onSignInResult: cb => {
    const listener = (_event, result) => cb(result);
    ipcRenderer.on("qtr:sign-in-result", listener);
    return () => ipcRenderer.removeListener("qtr:sign-in-result", listener);
  },
  updateAlertsNative: true,
  webUpdateReady: info => ipcRenderer.send("qtr:web-update-ready", info),
  reportPromptQuiet: quiet => ipcRenderer.send("qtr:prompt-quiet", quiet),
  onReloadRequested: cb => {
    const listener = () => cb();
    ipcRenderer.on("qtr:reload-requested", listener);
    return () => ipcRenderer.removeListener("qtr:reload-requested", listener);
  },
  onCheckWebUpdate: cb => {
    const listener = () => cb();
    ipcRenderer.on("qtr:check-web", listener);
    return () => ipcRenderer.removeListener("qtr:check-web", listener);
  },
  webCheckResult: result => ipcRenderer.send("qtr:web-check-result", result),
  ...(systemAudio ? { systemAudio } : {}),
  meetingRecording: on => ipcRenderer.send("qtr:meeting-recording", !!on),
  ...(windowCapture && systemAudio
    ? {
      meetingWindow: hint => ipcRenderer.invoke("qtr:meeting-window", { title: typeof hint?.title === "string" ? hint.title : null }),
      openScreenSettings: () => ipcRenderer.invoke("qtr:open-screen-settings"),
    }
    : {}),
  tourNotice: notice => ipcRenderer.send("qtr:tour-notice", notice),
  tray: { setAgenda: agenda => ipcRenderer.send("qtr:tray-agenda", agenda) },
});
