const { contextBridge, ipcRenderer } = require("electron");

function mediaUrl(filePath) {
  let normalized = filePath.replace(/\\/g, "/");
  if (normalized.startsWith("//?/UNC/")) normalized = `//${normalized.slice(8)}`;
  else if (normalized.startsWith("//?/")) normalized = normalized.slice(4);
  if (normalized.startsWith("//")) {
    const [host, ...segments] = normalized.slice(2).split("/");
    return `file://${host}/${segments.map(encodeURIComponent).join("/")}`;
  }
  const [drive, ...segments] = normalized.split("/");
  return `file:///${drive}/${segments.map(encodeURIComponent).join("/")}`;
}

contextBridge.exposeInMainWorld("editor", {
  openMedia: () => ipcRenderer.invoke("media:open"),
  saveProject: (project) => ipcRenderer.invoke("project:save", project),
  openProject: () => ipcRenderer.invoke("project:open"),
  openProjectPath: (filePath) => ipcRenderer.invoke("project:open-path", filePath),
  exportVideo: (clips, audioClips, visualizer, aspectRatio) => ipcRenderer.invoke("video:export", { clips, audioClips, visualizer, aspectRatio }),
  checkForUpdates: () => ipcRenderer.invoke("updates:check"),
  installUpdate: () => ipcRenderer.invoke("updates:install"),
  getUpdateState: () => ipcRenderer.invoke("updates:get-state"),
  onUpdateState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("updates:state", listener);
    return () => ipcRenderer.removeListener("updates:state", listener);
  },
  mediaUrl
});
