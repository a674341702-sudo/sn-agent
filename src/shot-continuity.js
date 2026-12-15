/**
 * Choose source-bounded dissolves for adjacent director shots.
 * Clips overlap on alternating visual tracks, so fades never extend beyond
 * the decoded source duration of a generated video.
 */
function getSpatialContext(role) {
  const text = String(role || '');
  // Window/terrace views are a distinct visual space: they should bridge
  // naturally from a room interior to the exterior rather than hard-cut.
  if (/窗景|景观|观景|阳台|露台/.test(text)) return 'view';
  if (/门头|店招|招牌|外观|门店亮相|店内环境|门店环境|大厅入口/.test(text)) return 'venue';
  if (/房间|客房|空间|环境|公共区域|大厅|室内|全景/.test(text)) return 'interior';
  if (/周边|交通|位置|道路|街区/.test(text)) return 'surroundings';
  return '';
}

export function getShotTransitionDuration({
  hasNextShot = false,
  currentShot = {},
  nextShot = {},
  currentMediaType = '',
  nextMediaType = '',
  currentIsHotelSpatial = false,
  nextIsHotelSpatial = false
} = {}) {
  if (!hasNextShot) return 0;
  const hasVideoSource = currentMediaType === 'video' || nextMediaType === 'video';
  const maxTransition = hasVideoSource ? 0.12 : 0.28;
  if (currentShot?.transition_out === 'crossfade') return maxTransition;
  if (currentIsHotelSpatial && nextIsHotelSpatial) return Math.min(0.22, maxTransition);
  const currentContext = getSpatialContext(currentShot?.role);
  const nextContext = getSpatialContext(nextShot?.role);
  const sameSpace = currentContext && currentContext === nextContext;
  const connectedEstablishingSpaces = new Set([currentContext, nextContext]);
  const venueToInterior = connectedEstablishingSpaces.size === 2
    && connectedEstablishingSpaces.has('venue')
    && connectedEstablishingSpaces.has('interior');
  const venueToSurroundings = connectedEstablishingSpaces.size === 2
    && connectedEstablishingSpaces.has('venue')
    && connectedEstablishingSpaces.has('surroundings');
  const interiorToView = connectedEstablishingSpaces.size === 2
    && connectedEstablishingSpaces.has('interior')
    && connectedEstablishingSpaces.has('view');
  const viewToSurroundings = connectedEstablishingSpaces.size === 2
    && connectedEstablishingSpaces.has('view')
    && connectedEstablishingSpaces.has('surroundings');
  const duration = sameSpace ? 0.18 :
    (venueToInterior ? 0.18 :
      (venueToSurroundings ? 0.14 :
        (interiorToView ? 0.14 : (viewToSurroundings ? 0.12 : 0))));
  return hasVideoSource ? Math.min(duration, maxTransition) : duration;
}
