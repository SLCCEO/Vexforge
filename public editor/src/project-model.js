(function (root, factory) {
  const model = factory();
  if (typeof module === "object" && module.exports) module.exports = model;
  root.ProjectModel = model;
})(typeof window === "object" ? window : globalThis, function () {
  const FORMAT = "vexforge-project";
  const VERSION = 4;
  const ASPECT_RATIOS = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 }
  };
  const BLEND_MODES = ["normal", "multiply", "screen", "overlay"];
  const DEFAULT_CLIP_SETTINGS = {
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    opacity: 100,
    blendMode: "normal",
    backgroundEnabled: false,
    backgroundColor: "#050506",
    shadowEnabled: false,
    shadowColor: "#000000",
    shadowBlur: 12,
    shadowX: 0,
    shadowY: 8
  };

  function frameDimensions(aspectRatio) {
    const dimensions = ASPECT_RATIOS[aspectRatio];
    if (!dimensions) throw new Error("Choose a supported project aspect ratio.");
    return dimensions;
  }

  function duration(clip) {
    return clip.end - clip.start;
  }

  function clipAtTime(clips, time) {
    if (!Number.isFinite(time) || time < 0) return null;
    return clips.find((clip) => time >= clip.timelineStart && time < clip.timelineStart + duration(clip)) || null;
  }

  function sequenceDuration(...tracks) {
    return tracks.reduce((end, clips) => clips.reduce(
      (trackEnd, clip) => Math.max(trackEnd, clip.timelineStart + duration(clip)),
      end
    ), 0);
  }

  function reflowClips(clips) {
    let timelineStart = 0;
    return clips.map((clip) => {
      const placed = { ...clip, timelineStart };
      timelineStart += duration(clip);
      return placed;
    });
  }

  function reorderClips(clips, clipId, targetIndex) {
    const currentIndex = clips.findIndex((clip) => clip.id === clipId);
    if (currentIndex < 0) return clips;
    const next = [...clips];
    const [clip] = next.splice(currentIndex, 1);
    next.splice(Math.max(0, Math.min(next.length, targetIndex)), 0, clip);
    return reflowClips(next);
  }

  function normalizeProject(project) {
    if (!project || typeof project !== "object" || project.format !== FORMAT ||
        ![1, 2, 3, VERSION].includes(project.version) ||
        !Array.isArray(project.assets) || !Array.isArray(project.clips)) {
      throw new Error("This file is not a valid editor project.");
    }

    const assets = project.assets.map((asset) => {
      if (!asset || typeof asset !== "object") throw new Error("The project contains invalid media records.");
      return { ...asset, type: asset.type || "video" };
    });
    const assetsById = new Map();
    for (const asset of assets) {
      if (typeof asset.id !== "string" || assetsById.has(asset.id) ||
          typeof asset.path !== "string" || typeof asset.name !== "string" ||
          !["video", "image", "audio"].includes(asset.type) ||
          !Number.isFinite(asset.duration) || asset.duration <= 0) {
        throw new Error("The project contains invalid media records.");
      }
      assetsById.set(asset.id, asset);
    }

    const clipIds = new Set();
    function validateClip(clip, expectedType) {
      if (!clip || typeof clip !== "object") throw new Error("The project contains invalid timeline clips.");
      const asset = assetsById.get(clip.assetId);
      if (typeof clip.id !== "string" || clipIds.has(clip.id) || !asset || asset.type !== expectedType ||
          !Number.isFinite(clip.start) || !Number.isFinite(clip.end) ||
          clip.start < 0 || clip.end - clip.start < 0.1 || clip.end > asset.duration) {
        throw new Error("The project contains invalid timeline clips.");
      }
      clipIds.add(clip.id);
    }

    const clips = project.clips.map((clip) => {
      if (!clip || typeof clip !== "object") throw new Error("The project contains invalid timeline clips.");
      const asset = assetsById.get(clip.assetId);
      if (!asset || !["video", "image"].includes(asset.type)) {
        throw new Error("The project contains invalid visual clips.");
      }
      validateClip(clip, asset.type);
      const settings = { ...DEFAULT_CLIP_SETTINGS, ...clip };
      if (!Number.isFinite(settings.x) || settings.x < -50 || settings.x > 50 ||
          !Number.isFinite(settings.y) || settings.y < -50 || settings.y > 50 ||
          !Number.isFinite(settings.scale) || settings.scale < 25 || settings.scale > 200 ||
          !Number.isFinite(settings.rotation) || settings.rotation < -180 || settings.rotation > 180 ||
          !Number.isFinite(settings.opacity) || settings.opacity < 0 || settings.opacity > 100 ||
          !BLEND_MODES.includes(settings.blendMode) ||
          typeof settings.backgroundEnabled !== "boolean" ||
          !/^#[\da-f]{6}$/i.test(settings.backgroundColor) ||
          typeof settings.shadowEnabled !== "boolean" ||
          !/^#[\da-f]{6}$/i.test(settings.shadowColor) ||
          !Number.isFinite(settings.shadowBlur) || settings.shadowBlur < 0 || settings.shadowBlur > 50 ||
          !Number.isFinite(settings.shadowX) || settings.shadowX < -100 || settings.shadowX > 100 ||
          !Number.isFinite(settings.shadowY) || settings.shadowY < -100 || settings.shadowY > 100) {
        throw new Error("The project contains invalid clip transform or compositing settings.");
      }
      return settings;
    });

    const audioClips = project.audioClips === undefined ? [] : project.audioClips;
    if (!Array.isArray(audioClips)) throw new Error("The project contains invalid music tracks.");
    for (const clip of audioClips) {
      validateClip(clip, "audio");
      if (!Number.isFinite(clip.timelineStart) || clip.timelineStart < 0) {
        throw new Error("The project contains invalid music timing.");
      }
    }

    const visualizer = project.visualizer === undefined ? "off" : project.visualizer;
    if (!["off", "waveform", "spectrum"].includes(visualizer)) {
      throw new Error("The project contains an invalid music visualizer setting.");
    }
    const aspectRatio = project.aspectRatio === undefined ? "16:9" : project.aspectRatio;
    frameDimensions(aspectRatio);
    const hasSavedAudioSelection = audioClips.some((clip) => clip.id === project.selectedAudioId);
    const selectedClipId = clips.some((clip) => clip.id === project.selectedClipId)
      ? project.selectedClipId
      : project.selectedClipId === null && hasSavedAudioSelection ? null : clips[0]?.id || null;
    const selectedAudioId = !selectedClipId
      ? hasSavedAudioSelection ? project.selectedAudioId : audioClips[0]?.id || null
      : null;

    return {
      ...project,
      version: VERSION,
      assets,
      clips: reflowClips(clips),
      audioClips,
      visualizer,
      aspectRatio,
      selectedClipId,
      selectedAudioId
    };
  }

  return {
    ASPECT_RATIOS,
    BLEND_MODES,
    DEFAULT_CLIP_SETTINGS,
    FORMAT,
    VERSION,
    clipAtTime,
    frameDimensions,
    normalizeProject,
    reorderClips,
    reflowClips,
    sequenceDuration
  };
});
