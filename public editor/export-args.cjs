function buildExportArgs(clips, audioStreams, outputPath, audioClips = [], visualizer = "off") {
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
    const scale = clip.type === "image" ? (clip.scale === undefined ? 100 : clip.scale) : 100;
    if (!Number.isFinite(scale) || scale < 25 || scale > 200) {
      throw new Error(`Clip ${index + 1} has an invalid image size.`);
    }
    const duration = end - start;
    sequenceDuration += duration;
    if (clip.type === "image") args.push("-loop", "1", "-t", duration.toFixed(3), "-i", clip.path);
    else args.push("-ss", start.toFixed(3), "-t", duration.toFixed(3), "-i", clip.path);
    const visualFilters = clip.type === "image"
      ? `scale=1920:1080:force_original_aspect_ratio=decrease,scale=trunc(iw*${(scale / 100).toFixed(2)}/2)*2:trunc(ih*${(scale / 100).toFixed(2)}/2)*2,pad=ceil(iw/1920)*1920:ceil(ih/1080)*1080:(ow-iw)/2:(oh-ih)/2,crop=1920:1080:(iw-1920)/2:(ih-1080)/2`
      : "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2";
    filters.push(`[${index}:v:0]${visualFilters},setsar=1,fps=30,setpts=PTS-STARTPTS,format=yuv420p[v${index}]`);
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
      const visualizerFilter = visualizer === "waveform"
        ? "showwaves=s=1920x180:mode=cline:rate=30:colors=0x9a81ff@0.95"
        : "showspectrum=s=1920x180:mode=combined:color=intensity:scale=log:slide=scroll:fps=30";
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
