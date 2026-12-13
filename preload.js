const { contextBridge, ipcRenderer } = require("electron");

const systemAudio = process.argv.find(arg => arg.startsWith("--qtr-system-audio="))?.split("=")[1];

// The web app (app.qtr.ai) looks for window.qtrDesktop and, when it's there, signs in through the default browser.
contextBridge.exposeInMainWorld("qtrDesktop", {
  isDesktop: true,
  // The web app leaves room for the traffic lights only when this is "inset" (the Mac window).
  titleBar: process.platform === "darwin" ? "inset" : "native",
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
  tray: { setAgenda: agenda => ipcRenderer.send("qtr:tray-agenda", agenda) },
});
