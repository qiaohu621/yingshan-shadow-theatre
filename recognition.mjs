// Shape matching runs entirely in this browser. No frame leaves the device.
export const MASK_SIZE = 64;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

export function transformedPolygons(role, angle = 0, mirror = false) {
  const a = ((role.rotation || 0) + angle) * Math.PI / 180;
  const c = Math.cos(a), s = Math.sin(a);
  return role.parts.map(part => part.points.map(([x, y]) => {
    const xx = c * x - s * y, yy = s * x + c * y;
    return [mirror ? -xx : xx, yy];
  }));
}

export function polygonBounds(polygons) {
  const pts = polygons.flat();
  return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])),
    Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
}

export function rasterizePolygons(polygons, width, height, padding = 12) {
  const [left, top, right, bottom] = polygonBounds(polygons);
  const scale = Math.min((width - padding * 2) / (right - left), (height - padding * 2) / (bottom - top));
  const ox = (width - (right - left) * scale) / 2 - left * scale;
  const oy = (height - (bottom - top) * scale) / 2 - top * scale;
  const mask = new Uint8Array(width * height);
  for (const polygon of polygons) {
    const points = polygon.map(([x, y]) => [x * scale + ox, y * scale + oy]);
    const y0 = clamp(Math.floor(Math.min(...points.map(p => p[1]))), 0, height - 1);
    const y1 = clamp(Math.ceil(Math.max(...points.map(p => p[1]))), 0, height - 1);
    for (let y = y0; y <= y1; y++) {
      const rowY = y + .5, xs = [];
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        if ((a[1] <= rowY && b[1] > rowY) || (b[1] <= rowY && a[1] > rowY)) {
          xs.push(a[0] + (rowY - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const x0 = clamp(Math.ceil(xs[i] - .5), 0, width);
        const x1 = clamp(Math.ceil(xs[i + 1] - .5), 0, width);
        mask.fill(1, y * width + x0, y * width + x1);
      }
    }
  }
  return mask;
}

export function normalizeMask(mask, width, height, size = MASK_SIZE) {
  let left = width, top = height, right = -1, bottom = -1, area = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (mask[y * width + x]) {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y); area++;
  }
  const normalized = new Uint8Array(size * size);
  if (!area) return { mask: normalized, area: 0, bounds: null };
  const w = right - left + 1, h = bottom - top + 1;
  const scale = (size - 6) / Math.max(w, h);
  const ox = (size - w * scale) / 2, oy = (size - h * scale) / 2;
  let normalizedArea = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sx = Math.floor((x + .5 - ox) / scale + left);
    const sy = Math.floor((y + .5 - oy) / scale + top);
    if (sx >= left && sx <= right && sy >= top && sy <= bottom && mask[sy * width + sx]) {
      normalized[y * size + x] = 1; normalizedArea++;
    }
  }
  return { mask: normalized, area: normalizedArea, bounds: [left, top, right + 1, bottom + 1], sourceArea: area };
}

function morphology(mask, width, height, dilate, radius = 1) {
  const out = new Uint8Array(mask.length);
  for (let y = radius; y < height - radius; y++) for (let x = radius; x < width - radius; x++) {
    let v = dilate ? 0 : 1;
    for (let yy = -radius; yy <= radius; yy++) for (let xx = -radius; xx <= radius; xx++) {
      if (dilate) v |= mask[(y + yy) * width + x + xx];
      else v &= mask[(y + yy) * width + x + xx];
    }
    out[y * width + x] = v;
  }
  return out;
}

export function segmentRGBA(data, width, height, saturation = .22) {
  const raw = new Uint8Array(width * height);
  let foreground = 0, white = 0;
  for (let i = 0; i < raw.length; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = max ? (max - min) / max : 0;
    // Colored matte paper against a neutral white board. Hue is not an ID.
    const yes = max > 48 && max - min > 26 && sat > saturation;
    if (yes) { raw[i] = 1; foreground++; }
    if (max > 135 && sat < .18) white++;
  }
  if (foreground < 30) return { mask: raw, fraction: 0, reason: 'empty', whiteFraction: white / raw.length };
  // At the 192px camera sample, bridge only narrow (up to ~4px) seams.
  // Screen resampling can widen the white seams between otherwise joined pieces.
  const radius = Math.max(1, Math.round(Math.min(width, height) / 96));
  const closed = morphology(morphology(raw, width, height, true, radius), width, height, false, radius);
  // Keep a connected paper assembly, excluding isolated color in the room.
  const seen = new Uint8Array(raw.length), queue = new Int32Array(raw.length);
  let largest = [], total = 0;
  for (let i = 0; i < closed.length; i++) {
    if (!closed[i] || seen[i]) continue;
    let head = 0, tail = 1; queue[0] = i; seen[i] = 1;
    while (head < tail) {
      const at = queue[head++], x = at % width, y = (at / width) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, next = ny * width + nx;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && closed[next] && !seen[next]) {
          seen[next] = 1; queue[tail++] = next;
        }
      }
    }
    if (tail >= 10) { total += tail; if (tail > largest.length) largest = Array.from(queue.subarray(0, tail)); }
  }
  const mask = new Uint8Array(raw.length);
  for (const index of largest) mask[index] = 1;
  const fraction = largest.length / raw.length;
  let reason = null;
  if (white / raw.length < .25) reason = 'background';
  else if (fraction < .035) reason = 'small';
  else if (fraction > .67) reason = 'large';
  else if (largest.length / total < .80) reason = 'separate';
  return { mask, fraction, reason, whiteFraction: white / raw.length, connectedFraction: largest.length / total };
}

export class ShapeRecognizer {
  constructor(roles, { threshold = .70, margin = .055 } = {}) {
    this.threshold = threshold; this.margin = margin;
    this.templates = [];
    for (const role of roles) for (const mirror of [false, true]) for (let angle = 0; angle < 360; angle += 5) for (const stretch of [.9, 1, 1.1]) {
      // A modest camera foreshortening allowance, preserving the class margin.
      const polygons = transformedPolygons(role, angle, mirror).map(polygon => polygon.map(([x,y]) => [x * stretch, y]));
      const high = rasterizePolygons(polygons, 192, 192, 20);
      const normalized = normalizeMask(high, 192, 192);
      this.templates.push({ id: role.id, angle, mirror, ...normalized });
    }
  }
  classify(mask, width, height) {
    const sample = normalizeMask(mask, width, height);
    if (!sample.area) return { id: null, valid: false, score: 0, margin: 0, scores: [], normalized: sample.mask };
    const scores = new Map();
    for (const template of this.templates) {
      let intersection = 0;
      for (let i = 0; i < sample.mask.length; i++) intersection += sample.mask[i] & template.mask[i];
      const score = intersection / (sample.area + template.area - intersection);
      if (score > (scores.get(template.id)?.score ?? -1)) {
        scores.set(template.id, { id: template.id, score, angle: template.angle, mirror: template.mirror });
      }
    }
    const ranked = [...scores.values()].sort((a, b) => b.score - a.score);
    const best = ranked[0], difference = best.score - ranked[1].score;
    return { ...best, margin: difference, valid: best.score >= this.threshold && difference >= this.margin,
      scores: ranked, normalized: sample.mask, bounds: sample.bounds };
  }
}

export class StableRecognition {
  constructor(duration = 1300) { this.duration = duration; this.reset(); }
  reset() { this.id = null; this.since = null; this.last = null; this.frames = 0; this.latched = false; }
  update(result, now, blocked = false) {
    if (this.latched) return { progress: 1, ready: false, id: this.id };
    if (blocked || !result?.valid) {
      if (blocked || this.last === null || now - this.last > 220) this.reset();
      return { progress: 0, ready: false, id: null };
    }
    if (this.id !== result.id || (this.last !== null && now - this.last > 350)) {
      this.id = result.id; this.since = now; this.frames = 0;
    }
    this.last = now; this.frames++;
    const progress = clamp((now - this.since) / this.duration, 0, 1);
    const ready = progress >= 1 && this.frames >= 7;
    if (ready) this.latched = true;
    return { progress, ready, id: this.id };
  }
}
