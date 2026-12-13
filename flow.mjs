export const ROLE_INFO = {
  lushu: { name: '鹿蜀', partner: 'kui', scene: 'land', title: '山口听雷', hint: '移掌进退，抬手躲避，先伸直再弯食指进攻；双方五格状态，直到分出胜负。', action: '山口对决' },
  kui: { name: '夔', partner: 'lushu', scene: 'land', title: '山口听雷', hint: '移掌进退，抬手躲避，先伸直再弯食指踏击；双方五格状态，直到分出胜负。', action: '山口对决' },
  jingwei: { name: '精卫', partner: 'bifang', scene: 'sky', title: '东海衔石', hint: '弯食指衔石，下移手掌，再伸直食指投石。', action: '精卫投石' },
  bifang: { name: '毕方', partner: 'jingwei', scene: 'sky', title: '东海衔石', hint: '先伸直食指，再弯指停留片刻，伸直时展翼现火兆。', action: '毕方火兆' },
  wenyao: { name: '文鳐鱼', partner: 'bashe', scene: 'water', title: '月照象骨', hint: '移掌游动；弯食指停留片刻，再伸直，下潜探骨。', action: '文鳐探骨' },
  bashe: { name: '巴蛇', partner: 'wenyao', scene: 'water', title: '月照象骨', hint: '移掌游动；弯食指停留片刻，再伸直，盘身探出洞口。', action: '巴蛇出洞' },
};

// A role enters ONLY after a confirmed image match. Hand landmarks cannot select it.
export class ExperienceFlow {
  constructor() { this.phase = 'idle'; this.role = null; this.since = 0; this.needsClear = false; this.roundRole = null; this.paperCleared = true; this.clearSince = null; }
  start(now) { this.phase = 'scanning'; this.role = null; this.since = now; this.lastHand = null; this.roundRole = null; this.paperCleared = true; this.needsClear = false; this.clearSince = null; }
  recognize(id, now) {
    if (this.phase !== 'scanning' || this.needsClear || !ROLE_INFO[id]) return false;
    this.phase = 'entrance'; this.role = id; this.since = now; this.lastHand = null;
    this.roundRole = id; this.paperCleared = false; this.clearSince = null; return true;
  }
  // Observe removal during entrance, play and ending, not only after returning.
  observePaper(id, now) {
    if (!this.roundRole || this.paperCleared) return;
    if (id !== this.roundRole) {
      this.clearSince ??= now;
      if (now - this.clearSince >= 500) this.cleared();
    } else this.clearSince = null;
  }
  update(now, handPresent = false) {
    if (this.phase === 'entrance' && now - this.since >= 3200) {
      this.phase = 'interaction'; this.since = now;
    } else if (this.phase === 'ending' && now - this.since >= 5000) {
      this.reset(now);
    } else if (this.phase === 'interaction') {
      const land = ROLE_INFO[this.role]?.scene === 'land';
      if (!land && now - this.since > 90000) this.end(now, '山海伙伴回到了画中');
      else if (!handPresent && now - (this.lastHand ?? this.since) > (land ? 45000 : 18000)) this.end(now, '山海暂别，等你再来');
    }
    if (handPresent) this.lastHand = now;
    return this.phase;
  }
  end(now, message) {
    if (this.phase !== 'interaction') return false;
    this.phase = 'ending'; this.since = now; this.message = message; return true;
  }
  reset(now, { allowSame = false } = {}) { this.phase = 'scanning'; this.role = null; this.since = now; if (allowSame) this.paperCleared = true; this.needsClear = !!this.roundRole && !this.paperCleared; this.lastHand = null; }
  cleared() { this.paperCleared = true; this.needsClear = false; this.clearSince = null; }
  stop(now) { this.phase = 'idle'; this.role = null; this.since = now; this.needsClear = false; this.lastHand = null; this.roundRole = null; this.paperCleared = true; this.clearSince = null; }
}

export class GestureIntent {
  constructor() { this.reset(); }
  reset() { this.armed = false; this.curlAt = null; this.originY = .5; this.baseline = null; this.lastJump = -10000; this.done = false; }
  update(role, hand, now) {
    if (role === 'lushu' || role === 'kui') return { stage: 'battle' };
    if (!hand) { this.curlAt = null; this.armed = false; this.baseline = null; return { stage: 'waiting' }; }
    if (this.baseline === null) this.baseline = hand.y;
    if (this.done) return { stage: 'acting' };
    if (hand.index < .27 && this.curlAt === null) this.armed = true;
    if (hand.index > .60 && this.armed && this.curlAt === null) { this.curlAt = now; this.originY = hand.y; }
    if (this.curlAt !== null) {
      const held = now - this.curlAt >= 450;
      const dipped = hand.y - this.originY > .08;
      if (hand.index < .27) {
        this.curlAt = null; this.armed = false;
        if (held && (role !== 'jingwei' || dipped)) { this.done = true; return { stage: 'acting', action: role }; }
        return { stage: 'move' };
      }
      if (role === 'jingwei') return { stage: dipped ? 'release' : 'dive', holding: true, dipped };
      return { stage: held ? 'release' : 'charge', holding: true };
    }
    return { stage: this.armed ? 'move' : 'open' };
  }
}

export function fingerBend(points, [a, b, c]) {
  const ab = [points[a].x - points[b].x, points[a].y - points[b].y, points[a].z - points[b].z];
  const cb = [points[c].x - points[b].x, points[c].y - points[b].y, points[c].z - points[b].z];
  const length = Math.hypot(...ab) * Math.hypot(...cb);
  if (length < 1e-9) return 0;
  const dot = ab.reduce((sum, v, i) => sum + v * cb[i], 0);
  const angle = Math.acos(Math.max(-1, Math.min(1, dot / length))) * 180 / Math.PI;
  return Math.max(0, Math.min(1, (165 - angle) / 75));
}

export function readHand(result) {
  const points = result?.landmarks?.[0], world = result?.worldLandmarks?.[0];
  if (!points || !world) return null;
  const palm = [0, 5, 9, 13, 17];
  const avg = axis => palm.reduce((n, i) => n + points[i][axis], 0) / palm.length;
  return { x: 1 - avg('x'), y: avg('y'), index: fingerBend(world, [5, 6, 7]),
    middle: fingerBend(world, [9, 10, 11]), ring: fingerBend(world, [13, 14, 15]),
    pinky: fingerBend(world, [17, 18, 19]), points };
}
