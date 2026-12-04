function buildExportArgs(clips, audioStreams, outputPath, audioClips = [], visualizer = "off", aspectRatio = "16:9") {
  if (!Array.isArray(clips) || clips.length === 0) {
    throw new Error("Add at least one video clip to the timeline before exporting.");
  }
  if (!Array.isArray(audioStreams) || audioStreams.length !== clips.length) {
    throw new Error("Could not read the audio streams for every timeline clip.");
  }
  if (typeof outputPath !== "string" || !outputPath) {
    throw new Error("Choose an output file before exporting.");
  }
  if (!Array.isArray(audioClips)) {
    throw new Error("Background audio clips must be provided as a list.");
  }
  if (!["off", "waveform", "spectrum"].includes(visualizer)) {
    throw new Error("Choose a supported music visualizer.");
  }
  if (visualizer !== "off" && audioClips.length === 0) {
    throw new Error("Add at least one music clip before enabling a visualizer.");
  }
  const frame = {
    "16:9": { width: 1920, height: 1080 },
    "9:16": { width: 1080, height: 1920 }
  }[aspectRatio];
  if (!frame) throw new Error("Choose a supported project aspect ratio.");

  const { width, height } = frame;
  const args = ["-hide_banner", "-y"];
  const filters = [];
  const sequenceLabels = [];
  let sequenceDuration = 0;
  for (let index = 0; index < clips.length; index += 1) {
    const clip = clips[index];
    const start = Number(clip.start);
    const end = Number(clip.end);
    if (typeof clip.path !== "string" || !clip.path || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < 0.1 ||
        !["video", "image"].includes(clip.type || "video")) {
      throw new Error(`Clip ${index + 1} has invalid media or trim points.`);
    }
    const transform = {
      x: clip.x === undefined ? 0 : clip.x,
      y: clip.y === undefined ? 0 : clip.y,
      scale: clip.scale === undefined ? 100 : clip.scale,
      rotation: clip.rotation === undefined ? 0 : clip.rotation,
      opacity: clip.opacity === undefined ? 100 : clip.opacity,
      blendMode: clip.blendMode || "normal",
      backgroundEnabled: clip.backgroundEnabled === undefined ? false : clip.backgroundEnabled,
      backgroundColor: clip.backgroundColor || "#050506",
      shadowEnabled: clip.shadowEnabled === undefined ? false : clip.shadowEnabled,
      shadowColor: clip.shadowColor || "#000000",
      shadowBlur: clip.shadowBlur === undefined ? 12 : clip.shadowBlur,
      shadowX: clip.shadowX === undefined ? 0 : clip.shadowX,
      shadowY: clip.shadowY === undefined ? 8 : clip.shadowY
    };
    if (!Number.isFinite(transform.scale) || transform.scale < 25 || transform.scale > 200) {
      throw new Error(`Clip ${index + 1} has an invalid image size.`);
    }
    if (!Number.isFinite(transform.x) || transform.x < -50 || transform.x > 50 ||
        !Number.isFinite(transform.y) || transform.y < -50 || transform.y > 50 ||
        !Number.isFinite(transform.rotation) || transform.rotation < -180 || transform.rotation > 180 ||
        !Number.isFinite(transform.opacity) || transform.opacity < 0 || transform.opacity > 100 ||
        !["normal", "multiply", "screen", "overlay"].includes(transform.blendMode) ||
        typeof transform.backgroundEnabled !== "boolean" ||
        !/^#[\da-f]{6}$/i.test(transform.backgroundColor) ||
        typeof transform.shadowEnabled !== "boolean" ||
        !/^#[\da-f]{6}$/i.test(transform.shadowColor) ||
        !Number.isFinite(transform.shadowBlur) || transform.shadowBlur < 0 || transform.shadowBlur > 50 ||
        !Number.isFinite(transform.shadowX) || transform.shadowX < -100 || transform.shadowX > 100 ||
        !Number.isFinite(transform.shadowY) || transform.shadowY < -100 || transform.shadowY > 100) {
      throw new Error(`Clip ${index + 1} has invalid transform or compositing settings.`);
    }

    const duration = end - start;
    sequenceDuration += duration;
    if (clip.type === "image") args.push("-loop", "1", "-t", duration.toFixed(3), "-i", clip.path);
    else args.push("-ss", start.toFixed(3), "-t", duration.toFixed(3), "-i", clip.path);

    const backgroundColor = transform.backgroundEnabled ? transform.backgroundColor : "#050506";
    const ffBackground = `0x${backgroundColor.slice(1)}`;
    const ffShadowColor = transform.shadowColor.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16));
    const rotation = transform.rotation ? `,rotate=${(transform.rotation * Math.PI / 180).toFixed(5)}:c=0x00000000:ow=rotw(iw):oh=roth(ih)` : "";
    const sourceFilters = `scale=${width}:${height}:force_original_aspect_ratio=decrease,scale=trunc(iw*${(transform.scale / 100).toFixed(2)}/2)*2:trunc(ih*${(transform.scale / 100).toFixed(2)}/2)*2,format=rgba,colorchannelmixer=aa=${(transform.opacity / 100).toFixed(2)}${rotation},setsar=1,fps=30,setpts=PTS-STARTPTS`;
    filters.push(`[${index}:v:0]${sourceFilters}[fg${index}]`);
    filters.push(`color=c=${ffBackground}:s=${width}x${height}:r=30:d=${duration.toFixed(3)},format=rgba[base${index}]`);
    const xOffset = Math.round(transform.x * width / 100);
    const yOffset = Math.round(transform.y * height / 100);
    const x = `(W-w)/2${xOffset < 0 ? xOffset : `+${xOffset}`}`;
    const y = `(H-h)/2${yOffset < 0 ? yOffset : `+${yOffset}`}`;
    let compositeBase = `base${index}`;
    let foreground = `fg${index}`;
    if (transform.shadowEnabled) {
      filters.push(`[fg${index}]split=2[fgmain${index}][shadowSource${index}]`);
      const blur = transform.shadowBlur ? `,gblur=sigma=${transform.shadowBlur}` : "";
      filters.push(`[shadowSource${index}]lutrgb=r=${ffShadowColor[0]}:g=${ffShadowColor[1]}:b=${ffShadowColor[2]}${blur}[shadow${index}]`);
      filters.push(`[base${index}][shadow${index}]overlay=x=${x}${transform.shadowX < 0 ? transform.shadowX : `+${transform.shadowX}`}:y=${y}${transform.shadowY < 0 ? transform.shadowY : `+${transform.shadowY}`}:shortest=1:eof_action=pass[shadowBase${index}]`);
      compositeBase = `shadowBase${index}`;
      foreground = `fgmain${index}`;
    }
    filters.push(`[${compositeBase}][${foreground}]overlay=x=${x}:y=${y}:shortest=1:eof_action=pass:format=auto[composite${index}]`);
    if (transform.blendMode === "normal") {
      filters.push(`[composite${index}]crop=${width}:${height},setsar=1,fps=30,format=yuv420p[v${index}]`);
    } else {
      filters.push(`color=c=${ffBackground}:s=${width}x${height}:r=30:d=${duration.toFixed(3)},format=rgba[blendBase${index}]`);
      filters.push(`[blendBase${index}][composite${index}]blend=all_mode=${transform.blendMode}:all_opacity=1:shortest=1,crop=${width}:${height},setsar=1,fps=30,format=yuv420p[v${index}]`);
    }

    if (clip.type !== "image" && audioStreams[index]) {
      filters.push(`[${index}:a:0]aresample=48000,apad,atrim=duration=${duration.toFixed(3)},asetpts=PTS-STARTPTS[a${index}]`);
    } else {
      filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${duration.toFixed(3)}[a${index}]`);
    }
    sequenceLabels.push(`[v${index}][a${index}]`);
  }
  filters.push(`${sequenceLabels.join("")}concat=n=${clips.length}:v=1:a=1[outv][outa]`);
  const backgroundLabels = [];
  for (let index = 0; index < audioClips.length; index += 1) {
    const clip = audioClips[index];
    const start = Number(clip.start);
    const end = Number(clip.end);
    const timelineStart = Number(clip.timelineStart);
    if (typeof clip.path !== "string" || !clip.path || !Number.isFinite(start) || !Number.isFinite(end) ||
        !Number.isFinite(timelineStart) || start < 0 || end - start < 0.1 || timelineStart < 0) {
      throw new Error(`Background audio clip ${index + 1} has invalid media or timing.`);
    }
    const inputIndex = clips.length + index;
    const duration = end - start;
    args.push("-ss", start.toFixed(3), "-t", duration.toFixed(3), "-i", clip.path);
    filters.push(`[${inputIndex}:a:0]aresample=48000,atrim=duration=${duration.toFixed(3)},asetpts=PTS-STARTPTS,adelay=${Math.round(timelineStart * 1000)}:all=1,apad,atrim=duration=${sequenceDuration.toFixed(3)}[bg${index}]`);
    backgroundLabels.push(`[bg${index}]`);
  }
  let audioOutput = "[outa]";
  let videoOutput = "[outv]";
  if (backgroundLabels.length) {
    if (visualizer === "off") {
      filters.push(`[outa]${backgroundLabels.join("")}amix=inputs=${backgroundLabels.length + 1}:duration=first:dropout_transition=0[outmix]`);
    } else {
      const mixedBackgroundLabels = [];
      const visualizerLabels = [];
      for (let index = 0; index < backgroundLabels.length; index += 1) {
        filters.push(`[bg${index}]asplit=2[bgmix${index}][bgviz${index}]`);
        mixedBackgroundLabels.push(`[bgmix${index}]`);
        visualizerLabels.push(`[bgviz${index}]`);
      }
      filters.push(`[outa]${mixedBackgroundLabels.join("")}amix=inputs=${backgroundLabels.length + 1}:duration=first:dropout_transition=0[outmix]`);
      if (visualizerLabels.length === 1) {
        filters.push(`${visualizerLabels[0]}anull[visualizerAudio]`);
      } else {
        filters.push(`${visualizerLabels.join("")}amix=inputs=${backgroundLabels.length}:duration=first:dropout_transition=0[visualizerAudio]`);
      }
      const visualizerHeight = Math.round(height / 6);
      const visualizerFilter = visualizer === "waveform"
        ? `showwaves=s=${width}x${visualizerHeight}:mode=cline:rate=30:colors=0x9a81ff@0.95`
        : `showspectrum=s=${width}x${visualizerHeight}:mode=combined:color=intensity:scale=log:slide=scroll:fps=30`;
      filters.push(`[visualizerAudio]${visualizerFilter},format=rgba,colorkey=0x000000:0.1:0.0[visualizer]`);
      filters.push("[outv][visualizer]overlay=x=0:y=H-h-24:shortest=1[outvideo]");
      videoOutput = "[outvideo]";
    }
    audioOutput = "[outmix]";
  }
  args.push(
    "-filter_complex", filters.join(";"),
    "-map", videoOutput, "-map", audioOutput,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
    outputPath
  );
  return args;
}

module.exports = { buildExportArgs };
