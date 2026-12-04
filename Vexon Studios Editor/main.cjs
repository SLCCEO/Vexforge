const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const { buildExportArgs } = require("./export-args.cjs");
const { autoUpdater } = require("electron-updater");
const ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg.exe";
const ffprobePath = process.env.FFPROBE_PATH || "ffprobe.exe";
const updateChannel = "vexon";
let mainWindow;
let updateState = { status: "idle", message: "Updates have not been checked yet." };

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 980,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: "#0b0c10",
    title: "Vexon Studios Editor",
    icon: path.join(__dirname, "assets", "app.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => {
    console.error(`Preload failed (${preloadPath}):`, error);
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).protocol !== "file:") event.preventDefault();
  });
  mainWindow.on("closed", () => { mainWindow = null; });
  mainWindow.loadFile(path.join(__dirname, "src", "index.html"));
}

function run(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-8000); });
    child.once("error", (error) => {
      if (error.code === "ENOENT") {
        reject(new Error("FFmpeg was not found. Install FFmpeg with ffprobe and add them to PATH, or set FFMPEG_PATH and FFPROBE_PATH."));
      } else {
        reject(error);
      }
    });
    child.once("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr || `${path.basename(binary)} exited with code ${code}`));
    });
  });
}

ipcMain.handle("media:open", async () => {
  const result = await dialog.showOpenDialog({
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Media files", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v", "wmv", "png", "jpg", "jpeg", "bmp", "gif", "webp", "mp3", "wav", "aac", "m4a", "flac", "ogg", "wma"] }]
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle("project:save", async (_event, project) => {
  const result = await dialog.showSaveDialog({
    defaultPath: project.name || "Untitled.vexproj",
    filters: [{ name: "Vexon Studios project", extensions: ["vexproj"] }]
  });
  if (result.canceled || !result.filePath) return null;
  await fs.writeFile(result.filePath, JSON.stringify(project, null, 2), "utf8");
  return result.filePath;
});

async function readProject(filePath) {
  const project = JSON.parse(await fs.readFile(filePath, "utf8"));
  return { project, filePath };
}

ipcMain.handle("project:open", async () => {
  const result = await dialog.showOpenDialog({
    properties: ["openFile"],
    filters: [{ name: "Vexon Studios project", extensions: ["vexproj", "json"] }]
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return readProject(result.filePaths[0]);
});

ipcMain.handle("project:open-path", async (_event, filePath) => {
  if (typeof filePath !== "string" || path.extname(filePath).toLowerCase() !== ".vexproj") {
    throw new Error("Recent project path is invalid.");
  }
  return readProject(filePath);
});

ipcMain.handle("video:export", async (_event, { clips, audioClips = [], visualizer = "off", aspectRatio = "16:9" }) => {
  if (!Array.isArray(clips) || clips.length === 0) {
    throw new Error("Add at least one video or image clip to the timeline before exporting.");
  }
  const result = await dialog.showSaveDialog({
    defaultPath: "Vexon-Studios-Export.mp4",
    filters: [{ name: "MP4 video", extensions: ["mp4"] }]
  });
  if (result.canceled || !result.filePath) return null;

  const audioStreams = [];
  for (let index = 0; index < clips.length; index += 1) {
    const clip = clips[index];
    if (clip.type === "image") {
      audioStreams.push(false);
      continue;
    }
    const probe = JSON.parse(await run(ffprobePath, [
      "-v", "error", "-show_streams", "-of", "json", clip.path
    ]));
    if (!probe.streams.some((stream) => stream.codec_type === "video")) {
      throw new Error(`${clip.name || "A timeline clip"} does not contain a video stream.`);
    }
    audioStreams.push(probe.streams.some((stream) => stream.codec_type === "audio"));
  }
  for (const clip of audioClips) {
    const probe = JSON.parse(await run(ffprobePath, [
      "-v", "error", "-show_streams", "-of", "json", clip.path
    ]));
    if (!probe.streams.some((stream) => stream.codec_type === "audio")) {
      throw new Error(`${clip.name || "A music clip"} does not contain an audio stream.`);
    }
  }
  const args = buildExportArgs(clips, audioStreams, result.filePath, audioClips, visualizer, aspectRatio);
  await run(ffmpegPath, args);
  return result.filePath;
});

function publishUpdateState(state) {
  updateState = state;
  if (mainWindow && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send("updates:state", state);
  }
}

function initializeUpdater() {
  ipcMain.handle("updates:check", async () => {
    if (!app.isPackaged) {
      const state = { status: "unavailable", message: "Automatic updates are available in installed builds." };
      publishUpdateState(state);
      return state;
    }
    await autoUpdater.checkForUpdates();
    return updateState;
  });
  ipcMain.handle("updates:get-state", () => updateState);
  ipcMain.handle("updates:install", () => {
    if (!app.isPackaged || updateState.status !== "downloaded") {
      throw new Error("No downloaded update is ready to install.");
    }
    autoUpdater.quitAndInstall(false, true);
  });
  if (!app.isPackaged) return;

  autoUpdater.channel = updateChannel;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on("checking-for-update", () => {
    publishUpdateState({ status: "checking", message: "Checking for updates..." });
  });
  autoUpdater.on("update-available", (info) => {
    publishUpdateState({
      status: "available",
      version: info.version,
      message: `Update ${info.version} found. Downloading in the background...`
    });
  });
  autoUpdater.on("download-progress", (progress) => {
    publishUpdateState({
      status: "downloading",
      percent: progress.percent,
      message: `Downloading update: ${Math.floor(progress.percent)}%`
    });
  });
  autoUpdater.on("update-not-available", () => {
    publishUpdateState({ status: "current", message: "You're using the latest version." });
  });
  autoUpdater.on("update-downloaded", async (info) => {
    publishUpdateState({
      status: "downloaded",
      version: info.version,
      message: `Update ${info.version} is ready to install.`
    });
    const result = await dialog.showMessageBox(mainWindow, {
      type: "info",
      buttons: ["Restart and install", "Later"],
      defaultId: 0,
      cancelId: 1,
      title: "Update ready",
      message: `${app.getName()} ${info.version} is ready.`,
      detail: "The update has downloaded. Restart the editor now to install it?"
    });
    if (result.response === 0) autoUpdater.quitAndInstall(false, true);
  });
  autoUpdater.on("error", (error) => {
    console.error("Update check failed:", error);
    publishUpdateState({ status: "error", message: `Update check failed: ${error.message}` });
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((error) => {
      console.error("Automatic update check failed:", error);
      publishUpdateState({ status: "error", message: `Update check failed: ${error.message}` });
    });
  }, 5000);
}

app.whenReady().then(() => {
  createWindow();
  initializeUpdater();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
