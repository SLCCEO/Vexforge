const bridge = window.editor;
const state = {
  assets: [],
  clips: [],
  audioClips: [],
  selectedId: null,
  selectedAudioId: null,
  visualizer: "off",
  projectName: "Untitled Project"
};
const $ = (id) => document.getElementById(id);
const video = $("preview-video");
const imagePreview = $("preview-image");
const audioPreview = $("preview-audio");
const musicVisualizer = $("music-visualizer");
const visualizerContext = musicVisualizer.getContext("2d");
const mediaList = $("media-list");
const lane = $("timeline-lane");
const audioLane = $("audio-timeline-lane");
const inspector = $("inspector-content");
let audioContext = null;
let audioAnalyser = null;
let audioSource = null;
let visualizerFrame = null;

function setStatus(message, error = false) {
  $("app-status").textContent = message;
  $("app-status").classList.toggle("error", error);
  $("library-status").textContent = message;
}

function assertDesktopBridge() {
  if (!bridge) throw new Error("Desktop integration failed to load. Restart or reinstall the app.");
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) seconds = 0;
  const whole = Math.max(0, seconds);
  const minutes = Math.floor(whole / 60);
  const hours = Math.floor(minutes / 60);
  const remainder = whole - Math.floor(whole / 60) * 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:${remainder.toFixed(3).padStart(6, "0")}`;
}

function formatShort(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

function selectedClip() {
  return state.clips.find((clip) => clip.id === state.selectedId) || null;
}

function selectedAudioClip() {
  return state.audioClips.find((clip) => clip.id === state.selectedAudioId) || null;
}

function assetFor(clip) {
  return state.assets.find((asset) => asset.id === clip.assetId) || null;
}

function imageScale(clip) {
  return Number.isFinite(clip.scale) ? clip.scale : 100;
}

function updateImagePreviewScale(clip = selectedClip()) {
  const asset = clip && assetFor(clip);
  imagePreview.style.transform = asset?.type === "image" ? `scale(${imageScale(clip) / 100})` : "";
}

function stopVisualizerPreview() {
  if (visualizerFrame !== null) {
    cancelAnimationFrame(visualizerFrame);
    visualizerFrame = null;
  }
  musicVisualizer.hidden = true;
}

function drawVisualizerPreview() {
  if (musicVisualizer.hidden || audioPreview.paused || state.visualizer === "off") {
    visualizerFrame = null;
    return;
  }
  const width = musicVisualizer.width;
  const height = musicVisualizer.height;
  visualizerContext.clearRect(0, 0, width, height);
  if (state.visualizer === "waveform") {
    const samples = new Uint8Array(audioAnalyser.fftSize);
    audioAnalyser.getByteTimeDomainData(samples);
    visualizerContext.beginPath();
    visualizerContext.lineWidth = 3;
    visualizerContext.strokeStyle = "#b5a2ff";
    visualizerContext.shadowColor = "#8a6cff";
    visualizerContext.shadowBlur = 12;
    for (let index = 0; index < samples.length; index += 1) {
      const x = (index / (samples.length - 1)) * width;
      const y = (samples[index] / 255) * height;
      if (index === 0) visualizerContext.moveTo(x, y);
      else visualizerContext.lineTo(x, y);
    }
    visualizerContext.stroke();
    visualizerContext.shadowBlur = 0;
  } else {
    const frequencies = new Uint8Array(audioAnalyser.frequencyBinCount);
    audioAnalyser.getByteFrequencyData(frequencies);
    const barWidth = width / 64;
    const gradient = visualizerContext.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, "#7b65f4");
    gradient.addColorStop(0.55, "#a68dff");
    gradient.addColorStop(1, "#62d6bd");
    visualizerContext.fillStyle = gradient;
    for (let index = 0; index < 64; index += 1) {
      const amplitude = frequencies[Math.floor(index * frequencies.length / 64)] / 255;
      const barHeight = Math.max(2, amplitude * (height - 16));
      visualizerContext.fillRect(index * barWidth + 2, height - barHeight, Math.max(1, barWidth - 4), barHeight);
    }
  }
  visualizerFrame = requestAnimationFrame(drawVisualizerPreview);
}

function updateVisualizerVisibility() {
  if (state.visualizer === "off" || !selectedAudioClip() || audioPreview.paused) {
    stopVisualizerPreview();
    return;
  }
  musicVisualizer.hidden = false;
  try {
    if (!audioAnalyser) {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) throw new Error("Audio analysis is not supported on this system.");
      audioContext = new AudioContextConstructor();
      audioAnalyser = audioContext.createAnalyser();
      audioAnalyser.fftSize = 2048;
      audioAnalyser.smoothingTimeConstant = 0.82;
      audioSource = audioContext.createMediaElementSource(audioPreview);
      audioSource.connect(audioAnalyser);
      audioAnalyser.connect(audioContext.destination);
    }
    if (audioContext.state === "suspended") {
      audioContext.resume().catch((error) => setStatus(`Visualizer preview unavailable: ${error.message}`, true));
    }
    if (visualizerFrame === null) visualizerFrame = requestAnimationFrame(drawVisualizerPreview);
  } catch (error) {
    stopVisualizerPreview();
    setStatus(`Visualizer preview unavailable: ${error.message}`, true);
  }
}

function clipDuration(clip) {
  return clip.end - clip.start;
}

function totalDuration() {
  return state.clips.reduce((total, clip) => total + clipDuration(clip), 0);
}

function renderMedia() {
  $("asset-count").textContent = state.assets.length;
  if (!state.assets.length) {
    mediaList.innerHTML = `<div class="empty-state"><div class="empty-icon">▧</div><strong>Your story starts here</strong><p>Import videos, images, and music to begin building your timeline.</p><button class="button primary small" id="empty-import">Import media</button></div>`;
    $("empty-import").addEventListener("click", importMedia);
    return;
  }
  mediaList.innerHTML = "";
  for (const asset of state.assets) {
    const card = document.createElement("div");
    card.className = "media-card";
    card.draggable = true;
    card.title = asset.type === "audio" ? "Double-click to add this music to the timeline" : "Double-click to add this clip to the timeline";
    const thumbnail = asset.type === "image" ? `<img alt="">` : asset.type === "audio" ? "♫" : "▶";
    const detail = asset.type === "image" ? "STILL IMAGE" : formatTime(asset.duration);
    card.innerHTML = `<div class="media-thumb${asset.type === "audio" ? " audio-thumb" : ""}">${thumbnail}</div><div class="media-info"><strong></strong><span>${detail}</span></div>`;
    card.querySelector("strong").textContent = asset.name;
    if (asset.type === "image") card.querySelector("img").src = bridge.mediaUrl(asset.path);
    card.addEventListener("dblclick", () => addToTimeline(asset.id));
    card.addEventListener("dragstart", (event) => {
      event.dataTransfer.setData("text/plain", asset.id);
      event.dataTransfer.effectAllowed = "copy";
    });
    mediaList.append(card);
  }
}

function renderTimeline() {
  $("timeline-count").textContent = `${state.clips.length} video/still · ${state.audioClips.length} music`;
  $("timeline-duration").textContent = `Sequence length ${formatShort(totalDuration())}`;
  if (!state.clips.length) {
    lane.innerHTML = `<div class="track-empty">Double-click media or drag a video or still here</div>`;
  } else {
    lane.innerHTML = "";
    for (const clip of state.clips) {
      const asset = assetFor(clip);
      const block = document.createElement("div");
      block.className = `timeline-clip${asset?.type === "image" ? " image-clip" : ""}${clip.id === state.selectedId ? " selected" : ""}`;
      block.style.width = `${Math.max(100, Math.min(280, 62 + clipDuration(clip) * 8))}px`;
      block.innerHTML = `<div class="clip-art"></div><span class="clip-duration"></span><span class="clip-name"></span>`;
      block.querySelector(".clip-duration").textContent = formatTime(clipDuration(clip));
      block.querySelector(".clip-name").textContent = asset?.name || "Missing media";
      block.addEventListener("click", () => selectClip(clip.id));
      lane.append(block);
    }
  }

  if (!state.audioClips.length) {
    audioLane.innerHTML = `<div class="track-empty">Add music here or double-click an audio file</div>`;
  } else {
    audioLane.innerHTML = "";
    for (const clip of state.audioClips) {
      const asset = assetFor(clip);
      const block = document.createElement("div");
      block.className = `audio-clip${clip.id === state.selectedAudioId ? " selected" : ""}`;
      block.style.width = `${Math.max(100, Math.min(280, 62 + clipDuration(clip) * 8))}px`;
      block.innerHTML = `<span class="clip-duration"></span><span class="clip-name"></span>`;
      block.querySelector(".clip-duration").textContent = formatTime(clipDuration(clip));
      block.querySelector(".clip-name").textContent = asset?.name || "Missing music";
      block.title = `Starts at ${formatTime(clip.timelineStart)}`;
      block.addEventListener("click", () => selectAudioClip(clip.id));
      audioLane.append(block);
    }
  }
}

function renderInspector() {
  const audioClip = selectedAudioClip();
  const clip = audioClip || selectedClip();
  const asset = clip && assetFor(clip);
  if (!clip || !asset) {
    inspector.innerHTML = `<div class="inspector-empty"><div class="inspector-glyph">◈</div><strong>Nothing selected</strong><p>Select a timeline clip to adjust its in and out points.</p></div>`;
    return;
  }
  const isAudio = Boolean(audioClip);
  const detail = isAudio
    ? `${formatTime(clipDuration(clip))} music · starts at ${formatTime(clip.timelineStart)}`
    : asset.type === "image" ? "Still image · adjustable duration" : `${formatTime(clipDuration(clip))} on timeline`;
  const imageControls = !isAudio && asset.type === "image"
    ? `<label class="field-label" for="image-scale">IMAGE SIZE</label><div class="range-control"><input id="image-scale" type="range" min="25" max="200" step="5"><output id="image-scale-value"></output></div><p class="range-help">Adjust the still image size in the frame.</p>`
    : "";
  const visualizerControls = isAudio
    ? `<label class="field-label" for="music-visualizer">MUSIC VISUALIZER</label><select class="time-input" id="music-visualizer"><option value="off">Off</option><option value="waveform">Waveform</option><option value="spectrum">Spectrum</option></select><p class="range-help">The audio-reactive visualizer is included in video exports. Play music to preview it.</p>`
    : "";
  inspector.innerHTML = `<div class="inspector-form"><h3 class="inspector-title"></h3><div class="inspector-subtitle"></div><label class="field-label" for="clip-in">IN POINT · SECONDS</label><input class="time-input" id="clip-in" type="number" min="0" step="0.1"><label class="field-label" for="clip-out">OUT POINT · SECONDS</label><input class="time-input" id="clip-out" type="number" min="0.1" step="0.1"><p class="range-help">Source duration: <span id="source-duration"></span><br>Adjust the in and out points to trim this clip.</p>${imageControls}${visualizerControls}</div>`;
  inspector.querySelector(".inspector-title").textContent = asset.name;
  inspector.querySelector(".inspector-subtitle").textContent = detail;
  $("clip-in").value = clip.start.toFixed(2);
  $("clip-out").value = clip.end.toFixed(2);
  $("clip-out").max = asset.duration.toFixed(2);
  $("source-duration").textContent = asset.type === "image" ? "Still image (duration can be extended)" : formatTime(asset.duration);
  $("clip-in").addEventListener("change", updateTrim);
  $("clip-out").addEventListener("change", updateTrim);
  const scaleControl = $("image-scale");
  if (scaleControl) {
    scaleControl.value = imageScale(clip);
    $("image-scale-value").textContent = `${imageScale(clip)}%`;
    scaleControl.addEventListener("input", () => {
      clip.scale = Number(scaleControl.value);
      $("image-scale-value").textContent = `${clip.scale}%`;
      updateImagePreviewScale(clip);
    });
  }
  const visualizerControl = $("music-visualizer");
  if (visualizerControl) {
    visualizerControl.value = state.visualizer;
    visualizerControl.addEventListener("change", () => {
      state.visualizer = visualizerControl.value;
      updateVisualizerVisibility();
      setStatus(`Music visualizer: ${visualizerControl.selectedOptions[0].textContent}`);
    });
  }
}

function render() {
  renderMedia();
  renderTimeline();
  renderInspector();
}

function clearPreview() {
  video.pause();
  audioPreview.pause();
  stopVisualizerPreview();
  video.removeAttribute("src");
  video.load();
  audioPreview.removeAttribute("src");
  audioPreview.load();
  imagePreview.removeAttribute("src");
  imagePreview.style.transform = "";
  video.classList.remove("visible");
  imagePreview.classList.remove("visible");
}

function selectClip(id, autoplay = false) {
  const clip = state.clips.find((item) => item.id === id);
  const asset = clip && assetFor(clip);
  if (!clip || !asset) return;
  state.selectedId = id;
  state.selectedAudioId = null;
  audioPreview.pause();
  imagePreview.classList.remove("visible");
  $("preview-placeholder").hidden = true;
  $("preview-label").textContent = asset.name;
  $("clip-duration").textContent = formatTime(clipDuration(clip));
  if (asset.type === "image") {
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.classList.remove("visible");
    imagePreview.src = bridge.mediaUrl(asset.path);
    imagePreview.classList.add("visible");
    updateImagePreviewScale(clip);
    $("current-time").textContent = formatTime(0);
  } else {
    video.onloadedmetadata = () => {
      const active = selectedClip();
      if (!active || active.id !== clip.id) return;
      video.currentTime = active.start;
      if (autoplay) video.play().catch(() => setStatus("Could not start preview.", true));
    };
    video.src = bridge.mediaUrl(asset.path);
    video.classList.add("visible");
    if (video.readyState >= 1) {
      video.currentTime = clip.start;
      if (autoplay) video.play().catch(() => setStatus("Could not start preview.", true));
    }
  }
  renderTimeline();
  renderInspector();
  updateVisualizerVisibility();
  setStatus(`Selected ${asset.name}`);
}

function selectAudioClip(id, autoplay = false) {
  const clip = state.audioClips.find((item) => item.id === id);
  const asset = clip && assetFor(clip);
  if (!clip || !asset) return;
  state.selectedId = null;
  state.selectedAudioId = id;
  video.pause();
  video.removeAttribute("src");
  video.load();
  video.classList.remove("visible");
  imagePreview.classList.remove("visible");
  $("preview-placeholder").hidden = false;
  $("preview-placeholder").querySelector("strong").textContent = "Music preview";
  $("preview-placeholder").querySelector("span").textContent = "Press play to listen";
  $("preview-label").textContent = asset.name;
  $("clip-duration").textContent = formatTime(clipDuration(clip));
  audioPreview.onloadedmetadata = () => {
    const active = selectedAudioClip();
    if (!active || active.id !== clip.id) return;
    audioPreview.currentTime = active.start;
    if (autoplay) audioPreview.play().catch((error) => setStatus(error.message, true));
  };
  audioPreview.src = bridge.mediaUrl(asset.path);
  renderTimeline();
  renderInspector();
  updateVisualizerVisibility();
  setStatus(`Selected music: ${asset.name}`);
}

function addToTimeline(assetId) {
  const asset = state.assets.find((item) => item.id === assetId);
  if (!asset) return;
  if (asset.type === "audio") {
    const timelineStart = state.audioClips.reduce(
      (end, clip) => Math.max(end, clip.timelineStart + clipDuration(clip)),
      0
    );
    const clip = { id: crypto.randomUUID(), assetId, start: 0, end: asset.duration, timelineStart };
    state.audioClips.push(clip);
    selectAudioClip(clip.id);
    setStatus(`Added ${asset.name} to the music track`);
    return;
  }
  const clip = {
    id: crypto.randomUUID(),
    assetId,
    start: 0,
    end: asset.type === "image" ? 5 : asset.duration
  };
  if (asset.type === "image") clip.scale = 100;
  state.clips.push(clip);
  selectClip(clip.id);
  setStatus(`Added ${asset.name} to the video track`);
}

function getMediaType(filePath) {
  const extension = filePath.split(".").pop().toLowerCase();
  if (["mp4", "mov", "mkv", "webm", "avi", "m4v", "wmv"].includes(extension)) return "video";
  if (["png", "jpg", "jpeg", "bmp", "gif", "webp"].includes(extension)) return "image";
  if (["mp3", "wav", "aac", "m4a", "flac", "ogg", "wma"].includes(extension)) return "audio";
  throw new Error(`Unsupported media type: ${filePath}`);
}

async function inspectMedia(filePath, type) {
  if (type === "image") {
    const probe = new Image();
    probe.src = bridge.mediaUrl(filePath);
    await new Promise((resolve, reject) => {
      probe.addEventListener("load", resolve, { once: true });
      probe.addEventListener("error", () => reject(new Error(`Unable to read image ${filePath}`)), { once: true });
    });
    return 3600;
  }
  const probe = document.createElement(type === "audio" ? "audio" : "video");
  probe.preload = "metadata";
  probe.src = bridge.mediaUrl(filePath);
  const duration = await new Promise((resolve, reject) => {
    probe.addEventListener("loadedmetadata", () => resolve(probe.duration), { once: true });
    probe.addEventListener("error", () => reject(new Error(`Unable to read media ${filePath}`)), { once: true });
  });
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`Unable to read a valid duration for ${filePath}`);
  return duration;
}

async function importMedia() {
  try {
    assertDesktopBridge();
    const paths = await bridge.openMedia();
    let imported = 0;
    for (const filePath of paths) {
      if (state.assets.some((asset) => asset.path === filePath)) continue;
      const type = getMediaType(filePath);
      const duration = await inspectMedia(filePath, type);
      state.assets.push({
        id: crypto.randomUUID(),
        path: filePath,
        name: filePath.split(/[\\/]/).pop(),
        type,
        duration
      });
      imported += 1;
    }
    render();
    setStatus(imported ? `Imported ${imported} media file${imported === 1 ? "" : "s"}` : "Ready");
  } catch (error) {
    render();
    setStatus(error.message, true);
  }
}

function updateTrim() {
  const audioClip = selectedAudioClip();
  const clip = audioClip || selectedClip();
  const asset = clip && assetFor(clip);
  if (!clip || !asset) return;
  const start = Number($("clip-in").value);
  const end = Number($("clip-out").value);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > asset.duration || end - start < 0.1) {
    setStatus("Trim points must be within the source and leave at least 0.1 seconds.", true);
    renderInspector();
    return;
  }
  clip.start = start;
  clip.end = end;
  renderTimeline();
  renderInspector();
  $("clip-duration").textContent = formatTime(clipDuration(clip));
  setStatus("Trim updated");
}

function splitSelected() {
  const audioClip = selectedAudioClip();
  const clip = audioClip || selectedClip();
  if (!clip) {
    setStatus("Select a timeline clip to split.", true);
    return;
  }
  const asset = assetFor(clip);
  let splitAt = audioClip ? audioPreview.currentTime : video.currentTime;
  if (asset.type === "image" || splitAt <= clip.start + 0.05 || splitAt >= clip.end - 0.05) {
    splitAt = clip.start + clipDuration(clip) / 2;
  }
  if (splitAt <= clip.start + 0.05 || splitAt >= clip.end - 0.05) {
    setStatus("Move the playhead inside the selected clip before splitting.", true);
    return;
  }
  const clips = audioClip ? state.audioClips : state.clips;
  const index = clips.indexOf(clip);
  const second = {
    id: crypto.randomUUID(),
    assetId: clip.assetId,
    start: splitAt,
    end: clip.end,
    ...(asset.type === "image" ? { scale: imageScale(clip) } : {})
  };
  if (audioClip) second.timelineStart = clip.timelineStart + splitAt - clip.start;
  clip.end = splitAt;
  clips.splice(index + 1, 0, second);
  if (audioClip) selectAudioClip(second.id);
  else selectClip(second.id);
  setStatus("Clip split");
}

function moveSelected(direction) {
  const audioClip = selectedAudioClip();
  const clips = audioClip ? state.audioClips : state.clips;
  const selectedId = audioClip ? state.selectedAudioId : state.selectedId;
  const index = clips.findIndex((clip) => clip.id === selectedId);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= clips.length) return;
  [clips[index], clips[next]] = [clips[next], clips[index]];
  if (audioClip) {
    let timelineStart = 0;
    for (const clip of clips) {
      clip.timelineStart = timelineStart;
      timelineStart += clipDuration(clip);
    }
  }
  renderTimeline();
  setStatus("Timeline order updated");
}

function removeSelectedClip() {
  const audioClip = selectedAudioClip();
  const clips = audioClip ? state.audioClips : state.clips;
  const selectedId = audioClip ? state.selectedAudioId : state.selectedId;
  const index = clips.findIndex((clip) => clip.id === selectedId);
  if (index < 0) return;
  clips.splice(index, 1);
  if (audioClip && state.audioClips.length === 0) state.visualizer = "off";
  if (audioClip) {
    state.selectedAudioId = state.audioClips[Math.min(index, state.audioClips.length - 1)]?.id || null;
    if (state.selectedAudioId) selectAudioClip(state.selectedAudioId);
    else {
      audioPreview.pause();
      audioPreview.removeAttribute("src");
      audioPreview.load();
      $("preview-placeholder").hidden = false;
      $("preview-placeholder").querySelector("strong").textContent = "Preview window";
      $("preview-placeholder").querySelector("span").textContent = "Select a clip to view it here";
      $("preview-label").textContent = "No clip selected";
      render();
    }
  } else {
    state.selectedId = state.clips[Math.min(index, state.clips.length - 1)]?.id || null;
    if (state.selectedId) selectClip(state.selectedId);
    else {
      clearPreview();
      $("preview-placeholder").hidden = false;
      $("preview-placeholder").querySelector("strong").textContent = "Preview window";
      $("preview-placeholder").querySelector("span").textContent = "Select a clip to view it here";
      $("preview-label").textContent = "No clip selected";
      render();
    }
  }
  setStatus("Clip removed");
}

function showEditor() {
  $("home-screen").hidden = true;
  $("editor-screen").hidden = false;
}

function showHome() {
  video.pause();
  audioPreview.pause();
  $("editor-screen").hidden = true;
  $("home-screen").hidden = false;
  renderRecentProjects();
}

function rememberProject(filePath, name) {
  const stored = JSON.parse(localStorage.getItem("vexforge.recent-projects") || "[]");
  if (!Array.isArray(stored)) throw new Error("The recent-project list is invalid.");
  const normalizedPath = filePath.toLowerCase();
  const next = [
    { path: filePath, name, openedAt: new Date().toISOString() },
    ...stored.filter((entry) => typeof entry?.path === "string" && entry.path.toLowerCase() !== normalizedPath)
  ].slice(0, 6);
  localStorage.setItem("vexforge.recent-projects", JSON.stringify(next));
  renderRecentProjects();
}

function renderRecentProjects() {
  const container = $("recent-projects");
  try {
    const stored = JSON.parse(localStorage.getItem("vexforge.recent-projects") || "[]");
    if (!Array.isArray(stored)) throw new Error("The recent-project list is invalid.");
    const entries = stored.filter((entry) => typeof entry?.path === "string" && typeof entry.name === "string");
    if (!entries.length) {
      container.innerHTML = `<div class="recent-empty"><span>◷</span><strong>Your recent projects will appear here</strong><small>Save a project to see it in this list.</small></div>`;
      return;
    }
    container.innerHTML = "";
    for (const entry of entries) {
      const card = document.createElement("button");
      card.className = "recent-card";
      card.innerHTML = `<span class="recent-card-art">▤</span><strong></strong><small></small>`;
      card.querySelector("strong").textContent = entry.name;
      card.querySelector("small").textContent = new Date(entry.openedAt || 0).toLocaleDateString();
      card.addEventListener("click", () => openRecentProject(entry.path));
      container.append(card);
    }
  } catch (error) {
    container.textContent = "Recent projects could not be loaded.";
    $("home-update-status").textContent = error.message;
    $("home-update-status").classList.add("error");
  }
}

function resetProject() {
  clearPreview();
  state.assets = [];
  state.clips = [];
  state.audioClips = [];
  state.selectedId = null;
  state.selectedAudioId = null;
  state.visualizer = "off";
  state.projectName = "Untitled Project";
  $("project-name").value = state.projectName;
  $("preview-placeholder").hidden = false;
  $("preview-placeholder").querySelector("strong").textContent = "Preview window";
  $("preview-placeholder").querySelector("span").textContent = "Select a clip to view it here";
  $("preview-label").textContent = "No clip selected";
  render();
}

function validateAndLoadProject(project) {
  if (project.format !== "vexforge-project" || ![1, 2, 3].includes(project.version) ||
      !Array.isArray(project.assets) || !Array.isArray(project.clips)) {
    throw new Error("This file is not a valid editor project.");
  }
  const assets = project.assets.map((asset) => {
    if (!asset || typeof asset !== "object") throw new Error("The project contains invalid media records.");
    return { ...asset, type: asset.type || "video" };
  });
  const assetIds = new Set();
  for (const asset of assets) {
    if (!asset || typeof asset.id !== "string" || assetIds.has(asset.id) ||
        typeof asset.path !== "string" || typeof asset.name !== "string" ||
        !["video", "image", "audio"].includes(asset.type) ||
        !Number.isFinite(asset.duration) || asset.duration <= 0) {
      throw new Error("The project contains invalid media records.");
    }
    assetIds.add(asset.id);
  }
  const validateClip = (clip, requiredType) => {
    if (!clip || typeof clip !== "object") throw new Error("The project contains invalid timeline clips.");
    const asset = assets.find((item) => item.id === clip.assetId);
    if (!clip || typeof clip.id !== "string" || !asset || asset.type !== requiredType ||
        !Number.isFinite(clip.start) || !Number.isFinite(clip.end) ||
        clip.start < 0 || clip.end - clip.start < 0.1 || clip.end > asset.duration) {
      throw new Error("The project contains invalid timeline clips.");
    }
  };
  const clipIds = new Set();
  const clips = project.clips.map((clip) => {
    if (!clip || typeof clip !== "object") return clip;
    const asset = assets.find((item) => item.id === clip.assetId);
    if (asset?.type !== "image") return { ...clip };
    const scale = clip.scale === undefined ? 100 : clip.scale;
    if (!Number.isFinite(scale) || scale < 25 || scale > 200) {
      throw new Error("The project contains an invalid still-image size.");
    }
    return { ...clip, scale };
  });
  for (const clip of clips) {
    if (!clip || typeof clip !== "object") throw new Error("The project contains invalid timeline clips.");
    const asset = assets.find((item) => item.id === clip.assetId);
    if (!asset || !["video", "image"].includes(asset.type)) throw new Error("The project contains invalid visual clips.");
    validateClip(clip, asset.type);
    if (clipIds.has(clip.id)) throw new Error("The project contains duplicate clip identifiers.");
    clipIds.add(clip.id);
  }
  const audioClips = project.audioClips === undefined ? [] : project.audioClips;
  if (!Array.isArray(audioClips)) throw new Error("The project contains invalid music tracks.");
  for (const clip of audioClips) {
    validateClip(clip, "audio");
    if (!Number.isFinite(clip.timelineStart) || clip.timelineStart < 0 || clipIds.has(clip.id)) {
      throw new Error("The project contains invalid music timing.");
    }
    clipIds.add(clip.id);
  }
  const visualizer = project.visualizer === undefined ? "off" : project.visualizer;
  if (!["off", "waveform", "spectrum"].includes(visualizer)) {
    throw new Error("The project contains an invalid music visualizer setting.");
  }
  clearPreview();
  state.projectName = typeof project.name === "string" ? project.name : "Untitled Project";
  state.assets = assets;
  state.clips = clips;
  state.audioClips = audioClips;
  state.visualizer = visualizer;
  state.selectedId = null;
  state.selectedAudioId = null;
  $("project-name").value = state.projectName;
  $("preview-placeholder").hidden = false;
  $("preview-placeholder").querySelector("strong").textContent = "Preview window";
  $("preview-placeholder").querySelector("span").textContent = "Select a clip to view it here";
  $("preview-label").textContent = "No clip selected";
  render();
}

async function openProject() {
  try {
    assertDesktopBridge();
    const result = await bridge.openProject();
    if (!result) return;
    validateAndLoadProject(result.project);
    rememberProject(result.filePath, state.projectName);
    showEditor();
    setStatus("Project opened");
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function openRecentProject(filePath) {
  try {
    assertDesktopBridge();
    const result = await bridge.openProjectPath(filePath);
    validateAndLoadProject(result.project);
    rememberProject(result.filePath, state.projectName);
    showEditor();
    setStatus("Project opened");
  } catch (error) {
    $("home-update-status").textContent = error.message;
    $("home-update-status").classList.add("error");
  }
}

function updateRecentStatus(update) {
  const status = $("home-update-status");
  status.textContent = update.message;
  status.classList.toggle("error", update.status === "error");
  $("install-update").hidden = update.status !== "downloaded";
}

async function checkForUpdates() {
  const button = $("check-updates");
  button.disabled = true;
  button.textContent = "Checking...";
  try {
    assertDesktopBridge();
    updateRecentStatus(await bridge.checkForUpdates());
  } catch (error) {
    updateRecentStatus({ status: "error", message: error.message });
  } finally {
    button.disabled = false;
    button.textContent = "Check for updates";
  }
}

lane.addEventListener("dragover", (event) => {
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});
lane.addEventListener("drop", (event) => {
  event.preventDefault();
  const assetId = event.dataTransfer.getData("text/plain");
  if (assetId) addToTimeline(assetId);
});
audioLane.addEventListener("dragover", (event) => {
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});
audioLane.addEventListener("drop", (event) => {
  event.preventDefault();
  const asset = state.assets.find((item) => item.id === event.dataTransfer.getData("text/plain"));
  if (asset?.type === "audio") addToTimeline(asset.id);
  else if (asset) setStatus("Only music and audio files can be placed on this track.", true);
});

$("import-media").addEventListener("click", importMedia);
$("split-clip").addEventListener("click", splitSelected);
$("move-left").addEventListener("click", () => moveSelected(-1));
$("move-right").addEventListener("click", () => moveSelected(1));
$("remove-clip").addEventListener("click", removeSelectedClip);
$("play-pause").addEventListener("click", () => {
  const audioClip = selectedAudioClip();
  if (audioClip) {
    if (audioPreview.paused) audioPreview.play().catch((error) => setStatus(error.message, true));
    else audioPreview.pause();
    return;
  }
  const clip = selectedClip();
  const asset = clip && assetFor(clip);
  if (!clip || asset?.type === "image") {
    setStatus(asset?.type === "image" ? "Still images remain on screen for their set duration." : "Select a timeline clip to preview.", true);
    return;
  }
  if (video.paused) video.play().catch((error) => setStatus(error.message, true));
  else video.pause();
});
$("seek-start").addEventListener("click", () => {
  const clip = selectedAudioClip() || selectedClip();
  if (!clip) return;
  if (selectedAudioClip()) audioPreview.currentTime = clip.start;
  else if (assetFor(clip)?.type === "video") video.currentTime = clip.start;
});
$("seek-end").addEventListener("click", () => {
  const clip = selectedAudioClip() || selectedClip();
  if (!clip) return;
  if (selectedAudioClip()) audioPreview.currentTime = Math.max(clip.start, clip.end - 0.05);
  else if (assetFor(clip)?.type === "video") video.currentTime = Math.max(clip.start, clip.end - 0.05);
});
video.addEventListener("timeupdate", () => {
  const clip = selectedClip();
  if (!clip) return;
  $("current-time").textContent = formatTime(video.currentTime);
  if (video.currentTime >= clip.end) video.pause();
});
audioPreview.addEventListener("timeupdate", () => {
  const clip = selectedAudioClip();
  if (!clip) return;
  $("current-time").textContent = formatTime(audioPreview.currentTime);
  if (audioPreview.currentTime >= clip.end) audioPreview.pause();
});
video.addEventListener("play", () => { $("play-pause").textContent = "Ⅱ"; });
video.addEventListener("pause", () => { $("play-pause").textContent = "▶"; });
audioPreview.addEventListener("play", () => { $("play-pause").textContent = "Ⅱ"; });
audioPreview.addEventListener("play", updateVisualizerVisibility);
audioPreview.addEventListener("pause", () => {
  $("play-pause").textContent = "▶";
  stopVisualizerPreview();
});
video.addEventListener("error", () => {
  if (video.getAttribute("src")) setStatus("Preview could not load this video.", true);
});
$("project-name").addEventListener("input", (event) => {
  state.projectName = event.target.value || "Untitled Project";
});
$("save-project").addEventListener("click", async () => {
  try {
    assertDesktopBridge();
    const project = {
      format: "vexforge-project",
      version: 3,
      name: state.projectName,
      assets: state.assets,
      clips: state.clips,
      audioClips: state.audioClips,
      visualizer: state.visualizer
    };
    const filePath = await bridge.saveProject(project);
    if (filePath) {
      rememberProject(filePath, state.projectName);
      setStatus(`Project saved: ${filePath.split(/[\\/]/).pop()}`);
    }
  } catch (error) {
    setStatus(error.message, true);
  }
});
$("open-project").addEventListener("click", openProject);
$("export-video").addEventListener("click", async () => {
  try {
    assertDesktopBridge();
    setStatus("Preparing MP4 export...");
    const clips = state.clips.map((clip) => {
      const asset = assetFor(clip);
      return asset ? {
        path: asset.path,
        name: asset.name,
        type: asset.type,
        start: clip.start,
        end: clip.end,
        ...(asset.type === "image" ? { scale: imageScale(clip) } : {})
      } : null;
    }).filter(Boolean);
    const audioClips = state.audioClips.map((clip) => {
      const asset = assetFor(clip);
      return asset ? { path: asset.path, name: asset.name, start: clip.start, end: clip.end, timelineStart: clip.timelineStart } : null;
    }).filter(Boolean);
    const filePath = await bridge.exportVideo(clips, audioClips, state.visualizer);
    if (filePath) setStatus(`Export complete: ${filePath.split(/[\\/]/).pop()}`);
    else setStatus("Export cancelled");
  } catch (error) {
    setStatus(error.message, true);
  }
});
$("create-project").addEventListener("click", () => {
  resetProject();
  showEditor();
  setStatus("New project ready");
});
$("home-open-project").addEventListener("click", openProject);
$("recent-open").addEventListener("click", openProject);
$("home-import-media").addEventListener("click", () => {
  resetProject();
  showEditor();
  importMedia();
});
for (const id of ["tool-video", "tool-images", "tool-music"]) {
  $(id).addEventListener("click", () => {
    resetProject();
    showEditor();
    importMedia();
  });
}
$("back-home").addEventListener("click", showHome);
$("check-updates").addEventListener("click", checkForUpdates);
$("install-update").addEventListener("click", async () => {
  try {
    assertDesktopBridge();
    await bridge.installUpdate();
  } catch (error) {
    updateRecentStatus({ status: "error", message: error.message });
  }
});
$("license-button").addEventListener("click", () => $("license-dialog").showModal());
$("home-license-link").addEventListener("click", () => $("license-dialog").showModal());
$("license-dialog").addEventListener("click", (event) => {
  if (event.target === $("license-dialog")) $("license-dialog").close();
});
window.addEventListener("keydown", (event) => {
  if (!$("editor-screen").hidden && event.code === "Space" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    event.preventDefault();
    $("play-pause").click();
  }
});

render();
renderRecentProjects();
if (bridge?.onUpdateState) bridge.onUpdateState(updateRecentStatus);
if (bridge?.getUpdateState) {
  bridge.getUpdateState().then(updateRecentStatus).catch((error) => updateRecentStatus({ status: "error", message: error.message }));
}
if (!bridge) setStatus("Desktop integration failed to load. Restart or reinstall the app.", true);
