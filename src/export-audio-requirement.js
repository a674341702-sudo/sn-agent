/**
 * Return true when the timeline contains at least one audible, exportable
 * audio clip. Used to distinguish intentional silent editor exports from a
 * broken decode/mix that would otherwise silently drop merchant narration.
 */
export function hasActiveTimelineAudio(composition) {
  if (!Array.isArray(composition?.clips)) return false;
  const getTrack = clip => typeof composition.getTrack === 'function'
    ? composition.getTrack(clip.trackId)
    : composition.tracks?.find(track => track.id === clip.trackId);
  return composition.clips.some(clip => {
    if (clip?.type !== 'audio' || !(clip.file || clip.src)) return false;
    const track = getTrack(clip);
    if (track?.muted || track?.visible === false) return false;
    const hasAudibleEnvelope = (clip.keyframes?.volume || [])
      .some(point => Number(point?.value) > 0);
    return (Number(clip.volume ?? 1) > 0) || hasAudibleEnvelope;
  });
}
