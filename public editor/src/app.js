const bridge = window.editor;
const state = {
  assets: [],
  clips: [],
  audioClips: [],
  selectedId: null,
  selectedAudioId: null,
  visualizer: "off",
  projectName: "Untitled Project",
  aspectRatio: "16:9"
};
const $ = (id) => document.getElementById(id);
const video = $("preview-video");
const imagePreview = $("preview-image");
const previewStage = $("preview-stage");
const previewCanvas = $("preview-canvas");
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
let sequenceTimer = null;
let sequencePlayhead = 0;
let sequenceAnchorPlayhead = 0;
let sequenceAnchorTime = 0;
let isSequencePlaying = false;
let activeVisualClipId = null;
let activeAudioClipId = null;
const visualClipMime = "application/x-vexforge-visual-clip";
const audioClipMime = "application/x-vexforge-audio-clip";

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

function updateProjectAspectRatio() {
  const { width, height } = ProjectModel.frameDimensions(state.aspectRatio);
  const styles = getComputedStyle(previewStage);
  const availableWidth = previewStage.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
  const availableHeight = previewStage.clientHeight - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom);
  if (availableWidth > 0 && availableHeight > 0) {
    const canvasWidth = Math.min(availableWidth, availableHeight * width / height);
    previewCanvas.style.width = `${canvasWidth}px`;
    previewCanvas.style.height = `${canvasWidth * height / width}px`;
  }
  previewCanvas.style.aspectRatio = `${width} / ${height}`;
  $("preview-resolution").textContent = `${width} × ${height}`;
  $("project-aspect-ratio").value = state.aspectRatio;
  $("home-aspect-ratio").value = state.aspectRatio;
}

function applyClipPreview(clip) {
  const asset = clip && assetFor(clip);
  if (!asset || asset.type === "audio") return;
  const media = asset.type === "image" ? imagePreview : video;
  const x = Number.isFinite(clip.x) ? clip.x : 0;
  const y = Number.isFinite(clip.y) ? clip.y : 0;
  const scale = Number.isFinite(clip.scale) ? clip.scale : 100;
  const rotation = Number.isFinite(clip.rotation) ? clip.rotation : 0;
  const opacity = Number.isFinite(clip.opacity) ? clip.opacity : 100;
  media.style.transform = `translate(${x}%, ${y}%) scale(${scale / 100}) rotate(${rotation}deg)`;
  media.style.opacity = `${opacity / 100}`;
  media.style.mixBlendMode = clip.blendMode || "normal";
  media.style.filter = clip.shadowEnabled
    ? `drop-shadow(${clip.shadowX}px ${clip.shadowY}px ${clip.shadowBlur}px ${clip.shadowColor})`
    : "";
  previewCanvas.style.backgroundColor = clip.backgroundEnabled ? clip.backgroundColor : "#050506";
}

function timelineDropIndex(track, event, selector, draggedId) {
  const blocks = [...track.querySelectorAll(selector)].filter((block) => block.dataset.clipId !== draggedId);
  const target = blocks.findIndex((block) => event.clientX < block.getBoundingClientRect().left + block.getBoundingClientRect().width / 2);
  return target < 0 ? blocks.length : target;
}

function updateImagePreviewScale(clip = selectedClip()) {
  if (clip && assetFor(clip)?.type === "image") applyClipPreview(clip);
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
  const hasPreviewAudio = isSequencePlaying ? Boolean(activeAudioClipId) : Boolean(selectedAudioClip());
  if (state.visualizer === "off" || !hasPreviewAudio || audioPreview.paused) {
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
  return ProjectModel.sequenceDuration(state.clips, state.audioClips);
}

function updateTransport(time = sequencePlayhead) {
  const duration = totalDuration();
  const currentTime = Math.min(duration, Math.max(0, time));
  $("current-time").textContent = formatTime(currentTime);
  $("clip-duration").textContent = formatTime(duration);
  const scrubber = $("preview-scrubber");
  scrubber.max = String(Math.max(duration, 0.1));
  scrubber.value = String(currentTime);
}

function updatePlayButton() {
  const button = $("play-pause");
  button.textContent = isSequencePlaying ? "Ⅱ" : "▶";
  button.title = isSequencePlaying ? "Pause timeline preview" : "Play timeline preview";
  button.setAttribute("aria-label", button.title);
}

function stopSequencePlayback() {
  if (sequenceTimer !== null) {
    clearInterval(sequenceTimer);
    sequenceTimer = null;
  }
  isSequencePlaying = false;
  video.pause();
  audioPreview.pause();
  stopVisualizerPreview();
  updatePlayButton();
}

function setPreviewPlaceholder(title, description) {
  $("preview-placeholder").hidden = false;
  $("preview-placeholder").querySelector("strong").textContent = title;
  $("preview-placeholder").querySelector("span").textContent = description;
}

function sourceTimeAt(clip, timelineTime) {
  return Math.min(clip.end - 0.01, Math.max(clip.start, clip.start + timelineTime - clip.timelineStart));
}

function syncVisualPreview(timelineTime, shouldPlay) {
  const clip = ProjectModel.clipAtTime(state.clips, timelineTime);
  if (!clip) {
    activeVisualClipId = null;
    video.pause();
    video.classList.remove("visible");
    imagePreview.classList.remove("visible");
    previewCanvas.style.backgroundColor = "#050506";
    setPreviewPlaceholder("Preview window", "No visual clip at this time");
    $("preview-label").textContent = "No clip at this time";
    return;
  }

  const asset = assetFor(clip);
  if (!asset) return;
  $("preview-placeholder").hidden = true;
  $("preview-label").textContent = asset.name;
  applyClipPreview(clip);

  if (asset.type === "image") {
    video.pause();
    video.classList.remove("visible");
    if (imagePreview.dataset.clipId !== clip.id) {
      imagePreview.src = bridge.mediaUrl(asset.path);
      imagePreview.dataset.clipId = clip.id;
    }
    imagePreview.classList.add("visible");
    activeVisualClipId = clip.id;
    return;
  }

  imagePreview.classList.remove("visible");
  video.classList.add("visible");
  if (activeVisualClipId !== clip.id) {
    video.pause();
    activeVisualClipId = clip.id;
  }
  const expectedTime = sourceTimeAt(clip, timelineTime);
  if (video.dataset.clipId !== clip.id) {
    video.dataset.clipId = clip.id;
    video.onloadedmetadata = () => {
      if (video.dataset.clipId !== clip.id) return;
      video.currentTime = sourceTimeAt(clip, sequencePlayhead);
      if (isSequencePlaying) {
        video.play().catch((error) => {
          stopSequencePlayback();
          setStatus(`Video preview failed: ${error.message}`, true);
        });
      }
    };
    video.src = bridge.mediaUrl(asset.path);
  } else if (video.readyState >= 1 && Math.abs(video.currentTime - expectedTime) > (shouldPlay ? 0.35 : 0.02)) {
    video.currentTime = expectedTime;
  }
  if (!shouldPlay) video.pause();
  else if (video.readyState >= 2 && video.paused) {
    video.play().catch((error) => {
      stopSequencePlayback();
      setStatus(`Video preview failed: ${error.message}`, true);
    });
  }
}

function syncAudioPreview(timelineTime, shouldPlay) {
  const clip = ProjectModel.clipAtTime(state.audioClips, timelineTime);
  if (!clip) {
    activeAudioClipId = null;
    audioPreview.pause();
    updateVisualizerVisibility();
    return;
  }

  const asset = assetFor(clip);
  if (!asset) return;
  if (activeAudioClipId !== clip.id || audioPreview.dataset.clipId !== clip.id) {
    audioPreview.pause();
    activeAudioClipId = clip.id;
    audioPreview.dataset.clipId = clip.id;
    audioPreview.onloadedmetadata = () => {
      if (audioPreview.dataset.clipId !== clip.id) return;
      audioPreview.currentTime = sourceTimeAt(clip, sequencePlayhead);
      if (isSequencePlaying) {
        audioPreview.play().then(updateVisualizerVisibility).catch((error) => {
          stopSequencePlayback();
          setStatus(`Music preview failed: ${error.message}`, true);
        });
      }
    };
    audioPreview.src = bridge.mediaUrl(asset.path);
  } else if (audioPreview.readyState >= 1) {
    const expectedTime = sourceTimeAt(clip, timelineTime);
    if (Math.abs(audioPreview.currentTime - expectedTime) > (shouldPlay ? 0.35 : 0.02)) {
      audioPreview.currentTime = expectedTime;
    }
  }

  if (!shouldPlay) audioPreview.pause();
  else if (audioPreview.readyState >= 2 && audioPreview.paused) {
    audioPreview.play().then(updateVisualizerVisibility).catch((error) => {
      stopSequencePlayback();
      setStatus(`Music preview failed: ${error.message}`, true);
    });
  }
  if (activeVisualClipId === null) {
    setPreviewPlaceholder("Music preview", asset.name);
    $("preview-label").textContent = asset.name;
  }
  updateVisualizerVisibility();
}

function syncTimelinePreview(time, shouldPlay = isSequencePlaying) {
  syncVisualPreview(time, shouldPlay);
  syncAudioPreview(time, shouldPlay);
  updateTransport(time);
}

function seekTimeline(time) {
  const duration = totalDuration();
  sequencePlayhead = Math.min(duration, Math.max(0, Number(time) || 0));
  if (isSequencePlaying) {
    sequenceAnchorTime = performance.now();
    sequenceAnchorPlayhead = sequencePlayhead;
  } else {
    video.pause();
    audioPreview.pause();
  }
  syncTimelinePreview(sequencePlayhead);
}

function advanceSequencePreview() {
  const duration = totalDuration();
  const time = sequenceAnchorPlayhead + (performance.now() - sequenceAnchorTime) / 1000;
  if (time >= duration) {
    sequencePlayhead = duration;
    stopSequencePlayback();
    syncTimelinePreview(duration, false);
    return;
  }
  sequencePlayhead = time;
  syncTimelinePreview(time, true);
}

function startSequencePlayback() {
  const duration = totalDuration();
  if (duration <= 0) {
    setStatus("Add video, images, or music to preview the timeline.", true);
    return;
  }
  if (sequencePlayhead >= duration) sequencePlayhead = 0;
  isSequencePlaying = true;
  sequenceAnchorTime = performance.now();
  sequenceAnchorPlayhead = sequencePlayhead;
  updatePlayButton();
  syncTimelinePreview(sequencePlayhead, true);
  sequenceTimer = window.setInterval(advanceSequencePreview, 30);
}

function toggleSequencePlayback() {
  if (isSequencePlaying) stopSequencePlayback();
  else startSequencePlayback();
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
  updateTransport();
  if (!state.clips.length) {
    lane.innerHTML = `<div class="track-empty">Double-click media or drag a video or still here</div>`;
  } else {
    lane.innerHTML = "";
    for (const clip of state.clips) {
      const asset = assetFor(clip);
      const block = document.createElement("div");
      block.className = `timeline-clip${asset?.type === "image" ? " image-clip" : ""}${clip.id === state.selectedId ? " selected" : ""}`;
      block.style.width = `${Math.max(100, Math.min(280, 62 + clipDuration(clip) * 8))}px`;
      block.draggable = true;
      block.dataset.clipId = clip.id;
      block.innerHTML = `<div class="clip-art"></div><span class="clip-duration"></span><span class="clip-name"></span>`;
      block.querySelector(".clip-duration").textContent = formatTime(clipDuration(clip));
      block.querySelector(".clip-name").textContent = asset?.name || "Missing media";
      block.addEventListener("click", () => selectClip(clip.id));
      block.addEventListener("dragstart", (event) => {
        event.dataTransfer.setData(visualClipMime, clip.id);
        event.dataTransfer.effectAllowed = "move";
      });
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
      block.draggable = true;
      block.dataset.clipId = clip.id;
      block.innerHTML = `<span class="clip-duration"></span><span class="clip-name"></span>`;
      block.querySelector(".clip-duration").textContent = formatTime(clipDuration(clip));
      block.querySelector(".clip-name").textContent = asset?.name || "Missing music";
      block.title = `Starts at ${formatTime(clip.timelineStart)}`;
      block.addEventListener("click", () => selectAudioClip(clip.id));
      block.addEventListener("dragstart", (event) => {
        event.dataTransfer.setData(audioClipMime, clip.id);
        event.dataTransfer.effectAllowed = "move";
      });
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
  const visualControls = !isAudio
    ? `<section class="inspector-section"><h4>Transform</h4>
        <div class="number-grid"><label>Position X<input class="time-input" id="transform-x" type="number" min="-50" max="50" step="1"></label><label>Position Y<input class="time-input" id="transform-y" type="number" min="-50" max="50" step="1"></label></div>
        <label class="field-label" for="transform-scale">SIZE</label><div class="range-control"><input id="transform-scale" type="range" min="25" max="200" step="1"><output id="transform-scale-value"></output></div>
        <div class="number-grid"><label>Rotation<input class="time-input" id="transform-rotation" type="number" min="-180" max="180" step="1"></label><label>Opacity<input class="time-input" id="transform-opacity" type="number" min="0" max="100" step="1"></label></div>
      </section>
      <section class="inspector-section"><h4>Compositing</h4>
        <label class="field-label" for="blend-mode">BLEND MODE</label><select class="time-input" id="blend-mode"><option value="normal">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option></select>
        <label class="toggle-control"><input id="background-enabled" type="checkbox"> Use background color</label><input class="color-input" id="background-color" type="color" aria-label="Clip background color">
        <label class="toggle-control"><input id="shadow-enabled" type="checkbox"> Drop shadow</label>
        <div class="number-grid"><label>Blur<input class="time-input" id="shadow-blur" type="number" min="0" max="50" step="1"></label><label>Shadow color<input class="color-input" id="shadow-color" type="color" aria-label="Shadow color"></label></div>
        <div class="number-grid"><label>Offset X<input class="time-input" id="shadow-x" type="number" min="-100" max="100" step="1"></label><label>Offset Y<input class="time-input" id="shadow-y" type="number" min="-100" max="100" step="1"></label></div>
      </section>`
    : "";
  const visualizerControls = isAudio
    ? `<label class="field-label" for="music-visualizer">MUSIC VISUALIZER</label><select class="time-input" id="music-visualizer"><option value="off">Off</option><option value="waveform">Waveform</option><option value="spectrum">Spectrum</option></select><p class="range-help">The audio-reactive visualizer is included in video exports. Play music to preview it.</p>`
    : "";
  inspector.innerHTML = `<div class="inspector-form"><h3 class="inspector-title"></h3><div class="inspector-subtitle"></div><label class="field-label" for="clip-in">IN POINT · SECONDS</label><input class="time-input" id="clip-in" type="number" min="0" step="0.1"><label class="field-label" for="clip-out">OUT POINT · SECONDS</label><input class="time-input" id="clip-out" type="number" min="0.1" step="0.1"><p class="range-help">Source duration: <span id="source-duration"></span><br>Adjust the in and out points to trim this clip.</p>${visualControls}${visualizerControls}</div>`;
  inspector.querySelector(".inspector-title").textContent = asset.name;
  inspector.querySelector(".inspector-subtitle").textContent = detail;
  $("clip-in").value = clip.start.toFixed(2);
  $("clip-out").value = clip.end.toFixed(2);
  $("clip-out").max = asset.duration.toFixed(2);
  $("source-duration").textContent = asset.type === "image" ? "Still image (duration can be extended)" : formatTime(asset.duration);
  $("clip-in").addEventListener("change", updateTrim);
  $("clip-out").addEventListener("change", updateTrim);
  if (!isAudio) {
    const numberControls = [
      ["transform-x", "x", -50, 50],
      ["transform-y", "y", -50, 50],
      ["transform-rotation", "rotation", -180, 180],
      ["transform-opacity", "opacity", 0, 100],
      ["shadow-blur", "shadowBlur", 0, 50],
      ["shadow-x", "shadowX", -100, 100],
      ["shadow-y", "shadowY", -100, 100]
    ];
    for (const [id, key, min, max] of numberControls) {
      const control = $(id);
      control.value = clip[key];
      control.addEventListener("input", () => {
        const value = Number(control.value);
        if (!Number.isFinite(value) || value < min || value > max) return;
        clip[key] = value;
        applyClipPreview(clip);
      });
    }
    const scaleControl = $("transform-scale");
    scaleControl.value = imageScale(clip);
    $("transform-scale-value").textContent = `${imageScale(clip)}%`;
    scaleControl.addEventListener("input", () => {
      clip.scale = Number(scaleControl.value);
      $("transform-scale-value").textContent = `${clip.scale}%`;
      applyClipPreview(clip);
    });
    $("blend-mode").value = clip.blendMode;
    $("blend-mode").addEventListener("change", () => {
      clip.blendMode = $("blend-mode").value;
      applyClipPreview(clip);
    });
    $("background-enabled").checked = clip.backgroundEnabled;
    $("background-color").value = clip.backgroundColor;
    $("background-enabled").addEventListener("change", () => {
      clip.backgroundEnabled = $("background-enabled").checked;
      applyClipPreview(clip);
    });
    $("background-color").addEventListener("input", () => {
      clip.backgroundColor = $("background-color").value;
      applyClipPreview(clip);
    });
    $("shadow-enabled").checked = clip.shadowEnabled;
    $("shadow-color").value = clip.shadowColor;
    $("shadow-enabled").addEventListener("change", () => {
      clip.shadowEnabled = $("shadow-enabled").checked;
      applyClipPreview(clip);
    });
    $("shadow-color").addEventListener("input", () => {
      clip.shadowColor = $("shadow-color").value;
      applyClipPreview(clip);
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
  stopSequencePlayback();
  activeVisualClipId = null;
  activeAudioClipId = null;
  sequencePlayhead = 0;
  video.pause();
  audioPreview.pause();
  stopVisualizerPreview();
  video.removeAttribute("src");
  video.dataset.clipId = "";
  video.load();
  audioPreview.removeAttribute("src");
  audioPreview.dataset.clipId = "";
  audioPreview.load();
  imagePreview.removeAttribute("src");
  imagePreview.dataset.clipId = "";
  for (const media of [video, imagePreview]) {
    media.style.transform = "";
    media.style.opacity = "";
    media.style.mixBlendMode = "";
    media.style.filter = "";
  }
  previewCanvas.style.backgroundColor = "#050506";
  video.classList.remove("visible");
  imagePreview.classList.remove("visible");
  updateTransport();
}

function selectClip(id, autoplay = false) {
  const clip = state.clips.find((item) => item.id === id);
  const asset = clip && assetFor(clip);
  if (!clip || !asset) return;
  stopSequencePlayback();
  activeVisualClipId = clip.id;
  activeAudioClipId = null;
  sequencePlayhead = clip.timelineStart;
  state.selectedId = id;
  state.selectedAudioId = null;
  audioPreview.pause();
  audioPreview.dataset.clipId = "";
  imagePreview.dataset.clipId = "";
  imagePreview.classList.remove("visible");
  $("preview-placeholder").hidden = true;
  $("preview-label").textContent = asset.name;
  if (asset.type === "image") {
    video.pause();
    video.removeAttribute("src");
    video.dataset.clipId = "";
    video.load();
    video.classList.remove("visible");
    imagePreview.src = bridge.mediaUrl(asset.path);
    imagePreview.dataset.clipId = clip.id;
    imagePreview.classList.add("visible");
    applyClipPreview(clip);
  } else {
    video.dataset.clipId = clip.id;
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
    applyClipPreview(clip);
  }
  renderTimeline();
  renderInspector();
  updateVisualizerVisibility();
  updateTransport(sequencePlayhead);
  setStatus(`Selected ${asset.name}`);
  if (autoplay) startSequencePlayback();
}

function selectAudioClip(id, autoplay = false) {
  const clip = state.audioClips.find((item) => item.id === id);
  const asset = clip && assetFor(clip);
  if (!clip || !asset) return;
  stopSequencePlayback();
  activeVisualClipId = null;
  activeAudioClipId = null;
  sequencePlayhead = clip.timelineStart;
  state.selectedId = null;
  state.selectedAudioId = id;
  video.pause();
  video.removeAttribute("src");
  video.dataset.clipId = "";
  video.load();
  video.classList.remove("visible");
  imagePreview.classList.remove("visible");
  for (const media of [video, imagePreview]) {
    media.style.transform = "";
    media.style.opacity = "";
    media.style.mixBlendMode = "";
    media.style.filter = "";
  }
  previewCanvas.style.backgroundColor = "#050506";
  $("preview-placeholder").hidden = false;
  $("preview-placeholder").querySelector("strong").textContent = "Music preview";
  $("preview-placeholder").querySelector("span").textContent = "Press play to listen";
  $("preview-label").textContent = asset.name;
  audioPreview.dataset.clipId = clip.id;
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
  updateTransport(sequencePlayhead);
  if (autoplay) startSequencePlayback();
}

function addToTimeline(assetId, targetIndex = null) {
  const asset = state.assets.find((item) => item.id === assetId);
  if (!asset) return;
  if (asset.type === "audio") {
    const clip = { id: crypto.randomUUID(), assetId, start: 0, end: asset.duration, timelineStart: 0 };
    const index = targetIndex === null ? state.audioClips.length : Math.max(0, Math.min(state.audioClips.length, targetIndex));
    state.audioClips.splice(index, 0, clip);
    state.audioClips = ProjectModel.reflowClips(state.audioClips);
    selectAudioClip(clip.id);
    setStatus(`Added ${asset.name} to the music track`);
    return;
  }
  const clip = {
    ...ProjectModel.DEFAULT_CLIP_SETTINGS,
    id: crypto.randomUUID(),
    assetId,
    start: 0,
    end: asset.type === "image" ? 5 : asset.duration,
    timelineStart: 0
  };
  const index = targetIndex === null ? state.clips.length : Math.max(0, Math.min(state.clips.length, targetIndex));
  state.clips.splice(index, 0, clip);
  state.clips = ProjectModel.reflowClips(state.clips);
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
  stopSequencePlayback();
  clip.start = start;
  clip.end = end;
  if (!audioClip) state.clips = ProjectModel.reflowClips(state.clips);
  sequencePlayhead = (audioClip ? state.audioClips : state.clips).find((item) => item.id === clip.id)?.timelineStart || 0;
  renderTimeline();
  renderInspector();
  syncTimelinePreview(sequencePlayhead, false);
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
  let splitAt = sourceTimeAt(clip, sequencePlayhead);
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
    ...clip,
    id: crypto.randomUUID(),
    start: splitAt,
    end: clip.end
  };
  if (audioClip) second.timelineStart = clip.timelineStart + splitAt - clip.start;
  clip.end = splitAt;
  clips.splice(index + 1, 0, second);
  if (!audioClip) state.clips = ProjectModel.reflowClips(state.clips);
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
  stopSequencePlayback();
  if (audioClip) state.audioClips = ProjectModel.reorderClips(clips, selectedId, next);
  else state.clips = ProjectModel.reorderClips(clips, selectedId, next);
  const updatedSelection = (audioClip ? state.audioClips : state.clips).find((clip) => clip.id === selectedId);
  sequencePlayhead = updatedSelection?.timelineStart || 0;
  render();
  syncTimelinePreview(sequencePlayhead, false);
  setStatus("Timeline order updated");
}

function removeSelectedClip() {
  const audioClip = selectedAudioClip();
  const clips = audioClip ? state.audioClips : state.clips;
  const selectedId = audioClip ? state.selectedAudioId : state.selectedId;
  const index = clips.findIndex((clip) => clip.id === selectedId);
  if (index < 0) return;
  stopSequencePlayback();
  clips.splice(index, 1);
  if (audioClip) state.audioClips = ProjectModel.reflowClips(state.audioClips);
  else state.clips = ProjectModel.reflowClips(state.clips);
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
  requestAnimationFrame(updateProjectAspectRatio);
}

function showHome() {
  stopSequencePlayback();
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

function resetProject(aspectRatio = state.aspectRatio) {
  clearPreview();
  state.assets = [];
  state.clips = [];
  state.audioClips = [];
  state.selectedId = null;
  state.selectedAudioId = null;
  state.visualizer = "off";
  state.projectName = "Untitled Project";
  state.aspectRatio = aspectRatio;
  $("project-name").value = state.projectName;
  $("preview-placeholder").hidden = false;
  $("preview-placeholder").querySelector("strong").textContent = "Preview window";
  $("preview-placeholder").querySelector("span").textContent = "Select a clip to view it here";
  $("preview-label").textContent = "No clip selected";
  render();
  updateProjectAspectRatio();
}

function validateAndLoadProject(project) {
  project = ProjectModel.normalizeProject(project);
  if (project.format !== "vexforge-project" || ![1, 2, 3, 4].includes(project.version) ||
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
  state.aspectRatio = project.aspectRatio;
  state.selectedId = project.selectedClipId;
  state.selectedAudioId = project.selectedAudioId;
  $("project-name").value = state.projectName;
  $("preview-placeholder").hidden = false;
  $("preview-placeholder").querySelector("strong").textContent = "Preview window";
  $("preview-placeholder").querySelector("span").textContent = "Select a clip to view it here";
  $("preview-label").textContent = "No clip selected";
  render();
  updateProjectAspectRatio();
  if (state.selectedId) selectClip(state.selectedId);
  else if (state.selectedAudioId) selectAudioClip(state.selectedAudioId);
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
  event.dataTransfer.dropEffect = Array.from(event.dataTransfer.types).includes(visualClipMime) ? "move" : "copy";
});
lane.addEventListener("drop", (event) => {
  event.preventDefault();
  const clipId = event.dataTransfer.getData(visualClipMime);
  if (clipId) {
    stopSequencePlayback();
    const targetIndex = timelineDropIndex(lane, event, ".timeline-clip", clipId);
    state.clips = ProjectModel.reorderClips(state.clips, clipId, targetIndex);
    sequencePlayhead = state.clips.find((clip) => clip.id === state.selectedId)?.timelineStart || 0;
    render();
    syncTimelinePreview(sequencePlayhead, false);
    setStatus("Video timeline position updated");
    return;
  }
  const assetId = event.dataTransfer.getData("text/plain");
  const asset = state.assets.find((item) => item.id === assetId);
  if (asset?.type === "video" || asset?.type === "image") {
    addToTimeline(asset.id, timelineDropIndex(lane, event, ".timeline-clip", null));
  } else if (asset) setStatus("Only videos and still images can be placed on this track.", true);
});
audioLane.addEventListener("dragover", (event) => {
  event.preventDefault();
  event.dataTransfer.dropEffect = Array.from(event.dataTransfer.types).includes(audioClipMime) ? "move" : "copy";
});
audioLane.addEventListener("drop", (event) => {
  event.preventDefault();
  const clipId = event.dataTransfer.getData(audioClipMime);
  if (clipId) {
    stopSequencePlayback();
    const targetIndex = timelineDropIndex(audioLane, event, ".audio-clip", clipId);
    state.audioClips = ProjectModel.reorderClips(state.audioClips, clipId, targetIndex);
    sequencePlayhead = state.audioClips.find((clip) => clip.id === state.selectedAudioId)?.timelineStart || 0;
    render();
    syncTimelinePreview(sequencePlayhead, false);
    setStatus("Music timeline position updated");
    return;
  }
  const asset = state.assets.find((item) => item.id === event.dataTransfer.getData("text/plain"));
  if (asset?.type === "audio") addToTimeline(asset.id, timelineDropIndex(audioLane, event, ".audio-clip", null));
  else if (asset) setStatus("Only music and audio files can be placed on this track.", true);
});

$("import-media").addEventListener("click", importMedia);
$("split-clip").addEventListener("click", splitSelected);
$("move-left").addEventListener("click", () => moveSelected(-1));
$("move-right").addEventListener("click", () => moveSelected(1));
$("remove-clip").addEventListener("click", removeSelectedClip);
$("play-pause").addEventListener("click", toggleSequencePlayback);
$("seek-start").addEventListener("click", () => seekTimeline(0));
$("seek-end").addEventListener("click", () => seekTimeline(Math.max(0, totalDuration() - 0.01)));
$("preview-scrubber").addEventListener("input", (event) => seekTimeline(Number(event.target.value)));
$("fullscreen-preview").addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $("preview-panel").requestFullscreen();
  } catch (error) {
    setStatus(`Unable to open fullscreen preview: ${error.message}`, true);
  }
});
document.addEventListener("fullscreenchange", () => {
  const isFullscreen = document.fullscreenElement === $("preview-panel");
  $("fullscreen-preview").textContent = isFullscreen ? "⤢" : "⛶";
  $("fullscreen-preview").title = isFullscreen ? "Exit fullscreen preview" : "Enter fullscreen preview";
});
video.addEventListener("timeupdate", () => {
  if (isSequencePlaying || activeVisualClipId === null) return;
  const clip = state.clips.find((item) => item.id === activeVisualClipId);
  if (!clip || assetFor(clip)?.type !== "video") return;
  sequencePlayhead = clip.timelineStart + video.currentTime - clip.start;
  updateTransport();
});
audioPreview.addEventListener("timeupdate", () => {
  if (isSequencePlaying || !selectedAudioClip()) return;
  const clip = selectedAudioClip();
  sequencePlayhead = clip.timelineStart + audioPreview.currentTime - clip.start;
  updateTransport();
});
video.addEventListener("play", updatePlayButton);
video.addEventListener("pause", updatePlayButton);
audioPreview.addEventListener("play", updatePlayButton);
audioPreview.addEventListener("play", updateVisualizerVisibility);
audioPreview.addEventListener("pause", () => {
  updatePlayButton();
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
      version: ProjectModel.VERSION,
      name: state.projectName,
      assets: state.assets,
      clips: state.clips,
      audioClips: state.audioClips,
      visualizer: state.visualizer,
      aspectRatio: state.aspectRatio,
      selectedClipId: state.selectedId,
      selectedAudioId: state.selectedAudioId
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
        timelineStart: clip.timelineStart,
        x: clip.x,
        y: clip.y,
        scale: imageScale(clip),
        rotation: clip.rotation,
        opacity: clip.opacity,
        blendMode: clip.blendMode,
        backgroundEnabled: clip.backgroundEnabled,
        backgroundColor: clip.backgroundColor,
        shadowEnabled: clip.shadowEnabled,
        shadowColor: clip.shadowColor,
        shadowBlur: clip.shadowBlur,
        shadowX: clip.shadowX,
        shadowY: clip.shadowY
      } : null;
    }).filter(Boolean);
    const audioClips = state.audioClips.map((clip) => {
      const asset = assetFor(clip);
      return asset ? { path: asset.path, name: asset.name, start: clip.start, end: clip.end, timelineStart: clip.timelineStart } : null;
    }).filter(Boolean);
    const filePath = await bridge.exportVideo(clips, audioClips, state.visualizer, state.aspectRatio);
    if (filePath) setStatus(`Export complete: ${filePath.split(/[\\/]/).pop()}`);
    else setStatus("Export cancelled");
  } catch (error) {
    setStatus(error.message, true);
  }
});
$("create-project").addEventListener("click", () => {
  resetProject($("home-aspect-ratio").value);
  showEditor();
  requestAnimationFrame(updateProjectAspectRatio);
  setStatus("New project ready");
});
$("home-aspect-ratio").addEventListener("change", () => {
  state.aspectRatio = $("home-aspect-ratio").value;
});
$("project-aspect-ratio").addEventListener("change", () => {
  state.aspectRatio = $("project-aspect-ratio").value;
  updateProjectAspectRatio();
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
window.addEventListener("resize", updateProjectAspectRatio);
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
