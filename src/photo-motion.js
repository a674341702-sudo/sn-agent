/**
 * Build shot-aware camera keyframes for merchant photos.
 *
 * This is a deterministic 2D camera-motion fallback, not AI depth reconstruction.
 * A later depth-map renderer can consume the same shot role and timeline interval.
 */
export function getPhotoMotionKeyframes(index, width, height, startTime, duration, role = '', motion = '', focus = null, shotSize = 'medium') {
  const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const shotIndex = Math.abs(Math.trunc(finite(index))) % 4;
  const frameWidth = Math.max(0, finite(width));
  const frameHeight = Math.max(0, finite(height));
  const start = finite(startTime);
  const length = Math.max(0, finite(duration));
  const endTime = start + length;
  const cleanZero = value => Object.is(value, -0) ? 0 : value;
  const pair = (from, to) => [
    { time: start, value: cleanZero(from), easing: 'easeInOut' },
    { time: endTime, value: cleanZero(to), easing: 'easeInOut' }
  ];
  const cinematic = (from, middle, to) => [
    { time: start, value: cleanZero(from), easing: 'easeInOut' },
    { time: start + length * 0.58, value: cleanZero(middle), easing: 'easeInOut' },
    { time: endTime, value: cleanZero(to), easing: 'easeInOut' }
  ];
  const applyFocus = keyframes => {
    const focusX = Number(focus?.x);
    const focusY = Number(focus?.y);
    if (!Number.isFinite(focusX) || !Number.isFinite(focusY) || focusX < 0 || focusX > 1 || focusY < 0 || focusY > 1) return keyframes;
    const offsetX = Math.max(-frameWidth * 0.04, Math.min(frameWidth * 0.04, (0.5 - focusX) * frameWidth * 0.12));
    const offsetY = Math.max(-frameHeight * 0.04, Math.min(frameHeight * 0.04, (0.5 - focusY) * frameHeight * 0.12));
    const shift = (frames, offset) => frames.map((frame, pointIndex) => ({ ...frame, value: cleanZero(frame.value + offset * (pointIndex === 0 ? 0.35 : 1)) }));
    return { ...keyframes, x: shift(keyframes.x, offsetX), y: shift(keyframes.y, offsetY) };
  };

  const requestedShotSize = ['wide', 'medium', 'close_up', 'detail'].includes(shotSize) ? shotSize : 'medium';
  const applyShotSize = keyframes => {
    // Make the director's shot-size choice visible even when a camera path is explicit.
    const multiplier = ({ wide: 1, medium: 1.015, close_up: 1.035, detail: 1.055 })[requestedShotSize];
    return {
      ...keyframes,
      scale: keyframes.scale.map(frame => ({ ...frame, value: Math.min(1.24, frame.value * multiplier) }))
    };
  };

  const requestedMotion = String(motion || '').trim();
  const motionProfiles = {
    push_in: { scale: [1.045, 1.13], x: [0, 0], y: [0, 0] },
    pull_out: { scale: [1.13, 1.045], x: [0, 0], y: [0, 0] },
    pan_left_to_right: { scale: [1.08, 1.08], x: [-0.024, 0.024], y: [0, 0] },
    pan_right_to_left: { scale: [1.08, 1.08], x: [0.024, -0.024], y: [0, 0] },
    tilt_up: { scale: [1.075, 1.075], x: [0, 0], y: [0.02, -0.02] },
    tilt_down: { scale: [1.075, 1.075], x: [0, 0], y: [-0.02, 0.02] }
  };
  const cinematicProfiles = {
    cinematic_push_in: { scale: [1.025, 1.095, 1.16], x: [0, 0, 0], y: [0, 0, 0] },
    cinematic_pull_out: { scale: [1.16, 1.095, 1.025], x: [0, 0, 0], y: [0, 0, 0] },
    reveal_left_to_right: { scale: [1.09, 1.09, 1.09], x: [-0.038, -0.006, 0.038], y: [0, 0, 0] },
    reveal_right_to_left: { scale: [1.09, 1.09, 1.09], x: [0.038, 0.006, -0.038], y: [0, 0, 0] },
    tilt_reveal_up: { scale: [1.085, 1.085, 1.085], x: [0, 0, 0], y: [0.032, 0, -0.032] },
    tilt_reveal_down: { scale: [1.085, 1.085, 1.085], x: [0, 0, 0], y: [-0.032, 0, 0.032] }
  };
  const cinematicProfile = cinematicProfiles[requestedMotion];
  if (cinematicProfile) {
    return applyFocus(applyShotSize({
      scale: cinematic(...cinematicProfile.scale),
      x: cinematicProfile.x.every(value => value === 0) ? pair(0, 0) : cinematic(...cinematicProfile.x.map(value => value * frameWidth)),
      y: cinematicProfile.y.every(value => value === 0) ? pair(0, 0) : cinematic(...cinematicProfile.y.map(value => value * frameHeight))
    }));
  }
  const profile = motionProfiles[requestedMotion];
  if (profile) {
    return applyFocus(applyShotSize({
      scale: pair(...profile.scale),
      x: pair(profile.x[0] * frameWidth, profile.x[1] * frameWidth),
      y: pair(profile.y[0] * frameHeight, profile.y[1] * frameHeight)
    }));
  }

  const shotRole = String(role || '');
  const isSignOrStorefront = /门头|店招|招牌文字|招牌字|外观位置|门店亮相|开场吸引|氛围开场/.test(shotRole);
  const isRoomOrEnvironment = /房间|客房|空间|环境|公共区域|大厅/.test(shotRole);
  const isDetail = /细节|菜品|产品|设施|制作|操作/.test(shotRole);
  const size = ['wide', 'medium', 'close_up', 'detail'].includes(shotSize) ? shotSize : 'medium';

  // Storefront: a controlled left-to-right sign scan with a modest push-in.
  // This does not split/animate individual Chinese glyphs; OCR masking is a later stage.
  if (isSignOrStorefront) {
    return applyFocus({
      scale: pair(1.075, 1.12),
      x: pair(frameWidth * 0.028, -frameWidth * 0.028),
      y: pair(0, 0)
    });
  }

  // Room/environment: slow lateral sweep plus a slight vertical parallax cue.
  // It simulates a camera move; it cannot reveal unseen parts of a single photo.
  if (isRoomOrEnvironment || size === 'wide') {
    return applyFocus({
      scale: pair(size === 'wide' ? 1.035 : 1.045, size === 'wide' ? 1.075 : 1.095),
      x: pair(-frameWidth * (size === 'wide' ? 0.018 : 0.022), frameWidth * (size === 'wide' ? 0.018 : 0.022)),
      y: pair(frameHeight * 0.008, -frameHeight * 0.008)
    });
  }

  // Product/food/feature detail: deliberate close-up rather than a generic pan.
  if (isDetail || size === 'close_up' || size === 'detail') {
    const detailEndScale = size === 'detail' ? 1.17 : 1.14;
    return applyFocus({
      scale: pair(size === 'detail' ? 1.055 : 1.035, detailEndScale),
      x: pair(frameWidth * 0.006, -frameWidth * 0.006),
      y: pair(frameHeight * 0.004, -frameHeight * 0.004)
    });
  }

  // Backward-compatible gentle Ken Burns fallback for unclassified shots.
  const horizontal = shotIndex === 0 || shotIndex === 2;
  const reverse = shotIndex === 1 || shotIndex === 2;
  const panX = frameWidth * 0.008;
  const panY = frameHeight * 0.006;
  const zoomIn = (shotIndex % 2) === 0;
  const startScale = zoomIn ? 1.035 : 1.075;
  const endScale = zoomIn ? 1.075 : 1.035;
  const fromX = horizontal ? (reverse ? panX : -panX) : 0;
  const toX = -fromX;
  const fromY = horizontal ? 0 : (reverse ? -panY : panY);
  const toY = -fromY;
  return applyFocus({
    scale: pair(startScale, endScale),
    x: pair(fromX, toX),
    y: pair(fromY, toY)
  });
}
