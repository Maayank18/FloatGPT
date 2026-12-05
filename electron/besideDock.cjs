/** Sizes for the Beside call window. A rounded rectangle keeps a face readable and a real hit target. */
const BESIDE_DOCK_SIZES = {
  mini: { width: 240, height: 72 },
  rest: { width: 320, height: 180 },
  large: { width: 480, height: 270 },
};

function besideDockSize(name) {
  if (name === 'mini' || name === 'large') return BESIDE_DOCK_SIZES[name];
  return BESIDE_DOCK_SIZES.rest;
}

function besideDockInitialBounds(workArea, orbSize) {
  const size = BESIDE_DOCK_SIZES.rest;
  const margin = 20;
  let x = workArea.x + workArea.width - size.width - margin;
  let y = workArea.y + workArea.height - size.height - Math.max(0, orbSize) - 24;
  x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - size.width));
  y = Math.max(workArea.y + 8, Math.min(y, workArea.y + workArea.height - size.height));
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: size.width,
    height: size.height,
  };
}

/** Keep the corner the user parked the window in when it grows or shrinks. */
function besideDockAnchoredBounds(current, size, workArea) {
  let x = current.x + current.width - size.width;
  let y = current.y + current.height - size.height;
  x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - size.width));
  y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - size.height));
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: size.width,
    height: size.height,
  };
}

/** Leave a grip on screen so the call cannot be dragged away completely. */
function besideDockClampedPosition(x, y, width, height, workArea) {
  const margin = 48;
  const nx = Math.max(workArea.x - width + margin, Math.min(Math.round(Number(x) || 0), workArea.x + workArea.width - margin));
  const ny = Math.max(workArea.y, Math.min(Math.round(Number(y) || 0), workArea.y + workArea.height - margin));
  return { x: nx, y: ny };
}

module.exports = {
  BESIDE_DOCK_SIZES,
  besideDockSize,
  besideDockInitialBounds,
  besideDockAnchoredBounds,
  besideDockClampedPosition,
};
