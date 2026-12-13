import { ROLE_INFO } from './flow.mjs?v=6';
import { LandDuel } from './duel.mjs?v=6';

const W = 1280, H = 720;
const TAU = Math.PI * 2;
const ease = n => { n = Math.max(0, Math.min(1, n)); return n * n * (3 - 2 * n); };
const lerp = (a, b, n) => a + (b - a) * n;
const BASE = {
  lushu: { x: 365, y: 475, scale: .44 }, kui: { x: 905, y: 460, scale: .80 },
  jingwei: { x: 420, y: 320, scale: 1.04 }, bifang: { x: 860, y: 310, scale: .93 },
  wenyao: { x: 410, y: 375, scale: 1.05 }, bashe: { x: 790, y: 440, scale: .90 },
};
const SCENES = { land: 'rainy_mountain_pass', sky: 'east_sea_dawn', water: 'moonlit_river_cave' };
const loadImage = src => new Promise((resolve, reject) => {
  const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('舞台素材未加载：' + src)); image.src = src;
});

export class PuppetStage {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    canvas.width = W; canvas.height = H;
    this.images = {}; this.poses = {}; this.role = null; this.actionAt = null; this.ready = false;
  }
  async load() {
    const response = await fetch('./assets/puppets.json');
    if (!response.ok) throw new Error('舞台素材清单未加载');
    this.specs = await response.json();
    const jobs = Object.values(SCENES).map(async name => { this.images[name] = await loadImage(`./assets/backgrounds/${name}.jpg`); });
    jobs.push(loadImage('./assets/backgrounds/shadow_stage_v3.png').then(image => { this.images.entrance = image; }));
    for (const spec of Object.values(this.specs)) for (const layer of spec.layers) {
      jobs.push(loadImage('./' + layer.src).then(image => { this.images[layer.src] = image; }));
    }
    await Promise.all(jobs); this.ready = true;
  }
  enter(role, now) {
    this.role = role; this.entered = now; this.actionAt = null; this.poses = {};
    this.duel = ROLE_INFO[role].scene === 'land' ? new LandDuel(role, now) : null;
  }
  trigger(now) { if (!this.duel && this.role && this.actionAt === null) this.actionAt = now; }
  get complete() { return this.duel ? this.duel.phase === 'result' && this.duel.now - this.duel.since > 2.8 : this.actionAt !== null && this.now - this.actionAt > 8000; }

  draw(now, state) {
    this.now = now;
    const c = this.ctx, t = now / 1000;
    if (!this.ready) { c.fillStyle = '#12231f'; c.fillRect(0, 0, W, H); return; }
    if (!state.role) {
      c.globalAlpha = 1;
      const drift = Math.sin(t / 24) * 3;
      c.drawImage(this.images.entrance, -5 + drift, -3, W + 10, H + 6);
      this.motes(t, '#e7c17d', .10);
      return;
    }
    const info = ROLE_INFO[state.role], age = (now - this.entered) / 1000;
    if (info.scene === 'land') this.duel.step(now, state.phase === 'interaction' ? state.hand : null);
    c.globalAlpha = 1; c.drawImage(this.images[SCENES[info.scene]], 0, 0, W, H);
    if (age < .8) { c.globalAlpha = 1 - ease(age / .8); c.drawImage(this.images.entrance, 0, 0, W, H); c.globalAlpha = 1; }
    const shade = c.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(8,21,20,.32)'); shade.addColorStop(.35, 'rgba(8,21,20,0)');
    shade.addColorStop(1, 'rgba(8,21,20,.28)'); c.fillStyle = shade; c.fillRect(0, 0, W, H);
    if (info.scene === 'water') this.ivory(t);
    for (const name of [info.partner, state.role]) {
      const lead = name === state.role, p = BASE[name];
      const entrance = ease((age - (lead ? 0 : 1.05)) / 1.7);
      const target = { ...p, pitch: 0, index: .10, middle: .1, ring: .1, pinky: .1 };
      const h = lead && state.phase === 'interaction' ? state.hand : null;
      if (h) {
        target.x += (h.x - .5) * (name === 'bashe' ? 150 : info.scene === 'land' ? 290 : 370);
        if (info.scene !== 'land') target.y += (h.y - .5) * (name === 'bashe' ? 90 : 210);
        for (const finger of ['index', 'middle', 'ring', 'pinky']) target[finger] = h[finger];
        if (info.scene !== 'land') target.pitch = (h.x - .5) * 9;
      } else {
        target.y += Math.sin(t * 1.6 + (lead ? 0 : 2)) * (info.scene === 'land' ? 2 : 11);
        target.index = .15 + Math.sin(t * 2 + (lead ? 0 : 1.4)) * .10;
      }
      const pose = this.poses[name] ?? { ...target };
      for (const key of ['x', 'y', 'pitch', 'index', 'middle', 'ring', 'pinky']) pose[key] = lerp(pose[key], target[key], .14);
      this.poses[name] = pose;
      const scripted = { ...pose };
      const a = this.actionAt === null ? -1 : (now - this.actionAt) / 1000;
      if (a >= 0 && !this.duel) this.actionPose(name, state.role, a, scripted);
      if (this.duel) {
        const v = this.duel.visual(name);
        Object.assign(scripted, { x: v.x, y: p.y - v.height + v.lower, pitch: v.pitch, face: v.face, alpha: v.alpha,
          index: v.index, middle: v.middle, ring: v.ring, pinky: v.pinky, legAngle: v.legAngle });
      }
      if (state.gesture?.holding && lead && name === 'kui') scripted.y -= 9 * pose.index;
      if (state.gesture?.holding && lead && name === 'jingwei') {
        scripted.pitch += state.gesture.dipped ? 30 : 10;
      }
      scripted.x += (1 - entrance) * (p.x < 640 ? -650 : 650);
      c.globalAlpha = entrance * (scripted.alpha ?? 1);
      this.puppet(name, scripted, t);
      c.globalAlpha = 1;
    }
    if (this.actionAt !== null) this.effects((now - this.actionAt) / 1000, state.role, t);
    if (this.duel) this.combatEffects();
    if (state.gesture?.holding && state.role === 'jingwei') {
      const p = this.poses.jingwei;
      c.fillStyle = '#d6bf83'; c.beginPath(); c.ellipse(p.x + 75, p.y + 9, 8, 5, -.2, 0, TAU); c.fill();
    }
    this.motes(t, info.scene === 'water' ? '#bce7e0' : '#e8d6a2', .17);
  }

  actionPose(name, lead, a, p) {
    const pulse = Math.max(0, Math.sin(Math.min(1, a / 3.5) * Math.PI));
    if (lead === 'jingwei') {
      if (name === lead) { p.x += 65 * pulse; p.y += 140 * pulse; p.pitch += 40 * pulse; }
      else p.y -= pulse * 35;
    } else if (lead === 'bifang') {
      p.y -= pulse * (name === lead ? 60 : 32); p.index = .8 * pulse;
    } else if (lead === 'wenyao') {
      if (name === lead) { p.x += pulse * 130; p.y += pulse * 125; p.pitch += pulse * 24; }
      else p.index += .5 * pulse;
    } else if (lead === 'bashe') {
      if (name === lead) { p.x -= 35 * pulse; p.y -= 25 * pulse; p.index += .8 * pulse; }
      else { p.x += pulse * 55; p.y -= pulse * 30; }
    }
  }

  layer(name, layerName, angle = 0) {
    const c = this.ctx, spec = this.specs[name], layer = spec.layers.find(l => l.name === layerName);
    if (!layer) return;
    c.save(); c.translate(...layer.pivot); c.rotate(angle * Math.PI / 180); c.translate(-layer.pivot[0], -layer.pivot[1]);
    const [x, y, r, b] = layer.box; c.drawImage(this.images[layer.src], x, y, r - x, b - y); c.restore();
  }
  around(point, angle, draw) {
    const c = this.ctx; c.save(); c.translate(...point); c.rotate(angle * Math.PI / 180);
    c.translate(-point[0], -point[1]); draw(); c.restore();
  }
  puppet(name, p, t) {
    const c = this.ctx, spec = this.specs[name];
    c.save(); c.translate(p.x, p.y); c.rotate(p.pitch * Math.PI / 180); c.scale(p.scale * (p.face ?? 1), p.scale);
    c.translate(-spec.anchor[0], -spec.anchor[1]);
    if (name === 'lushu') {
      this.layer(name, 'hind_far', -27 * p.pinky); this.layer(name, 'front_far', 28 * p.middle);
      this.layer(name, 'body'); this.layer(name, 'hind_near', 30 * p.ring); this.layer(name, 'front_near', -34 * p.index);
    } else if (name === 'kui') {
      this.layer(name, 'leg', p.legAngle ?? -31 * p.index); this.layer(name, 'body');
    } else if (name === 'jingwei' || name === 'bifang') {
      this.layer(name, 'far_wing', 30 * p.index); this.layer(name, 'tail', 5 * Math.sin(t * 2) + 8 * p.middle);
      this.layer(name, 'body'); this.layer(name, 'near_wing', -38 * p.index);
    } else if (name === 'wenyao') {
      this.layer(name, 'far_fin', 26 * p.index); this.layer(name, 'tail', 7 * Math.sin(t * 2) + 8 * p.middle);
      this.layer(name, 'body'); this.layer(name, 'near_fin', -34 * p.index);
    } else {
      const front = spec.layers.find(l => l.name === 'front').pivot;
      const mid = spec.layers.find(l => l.name === 'middle').pivot;
      const tail = spec.layers.find(l => l.name === 'tail').pivot;
      this.around(front, 4 * Math.sin(t * 1.5) + 7 * p.middle, () => {
        this.around(mid, -4 * Math.sin(t * 1.5 - .8) - 7 * p.ring, () => {
          this.around(tail, 5 * Math.sin(t * 1.5 - 1.5) + 8 * p.pinky, () => this.layer(name, 'tail'));
          this.layer(name, 'middle');
        });
        this.layer(name, 'front');
      });
      this.layer(name, 'head', -16 * p.index);
    }
    c.restore();
  }

  ring(x, y, radius, alpha, color = '#cde3cd') {
    const c = this.ctx; c.save(); c.globalAlpha *= alpha; c.strokeStyle = color; c.lineWidth = 2;
    c.beginPath(); c.ellipse(x, y, radius, radius * .23, 0, 0, TAU); c.stroke(); c.restore();
  }
  combatEffects() {
    const c=this.ctx,duel=this.duel,s=duel.state(),now=duel.now;
    if(s.ai==='windup'&&s.phase==='fight'){
      const start=s.x[s.enemy]*W,end=s.chargeTarget*W;
      c.save();c.strokeStyle='#f2bd70';c.lineWidth=3;c.globalAlpha=.45+s.windup*.35;c.setLineDash([12,9]);
      c.beginPath();c.moveTo(start,548);c.lineTo(end,548);c.stroke();c.setLineDash([]);
      this.ring(end,548,23+9*s.windup,.95,'#ffe3a2');
      const enemy=this.poses[s.enemy];if(enemy)this.ring(enemy.x,535,48+15*s.windup,.65,'#efa06b');c.restore();
    }
    for(const e of s.events){
      const age=now-e.at,x=e.x*W;
      if(e.kind==='water'){this.splash(x,548,age);continue;}
      if(age>.58)continue;
      const fade=1-age/.58,y=430;
      c.save();c.globalAlpha=fade;c.strokeStyle=e.kind==='hit'?'#ffd291':'#c4eee1';c.lineWidth=2;
      c.beginPath();c.arc(x,y,12+age*135,0,TAU);c.stroke();
      if(e.kind==='hit')for(let i=0;i<9;i++){
        const a=i*TAU/9,r=20+age*155;c.beginPath();c.moveTo(x+Math.cos(a)*r,y+Math.sin(a)*r*.6);
        c.lineTo(x+Math.cos(a)*(r+18*fade),y+Math.sin(a)*(r+18*fade)*.6);c.stroke();
      }
      c.restore();
    }
  }
  splash(x, y, age) {
    if (age < 0 || age > 4.3) return;
    const c = this.ctx;
    for (let i = 0; i < 4; i++) {
      const a = age - i * .3; if (a >= 0) this.ring(x, y, 20 + a * 50, Math.max(0, 1 - a / 4));
    }
    if (age > 1.25) return;
    c.save(); c.fillStyle = '#d7ede0'; c.globalAlpha *= 1 - age / 1.3;
    for (let i = 0; i < 22; i++) {
      const vx = Math.sin(i * 2.4) * 90, vy = -50 - (i % 5) * 23;
      c.beginPath(); c.ellipse(x + vx * age, y + vy * age + 95 * age * age, 2.8, 5, -.3, 0, TAU); c.fill();
    }
    c.restore();
  }
  effects(age, role, t) {
    const c = this.ctx, p = this.poses[role] || BASE[role];
    if (role === 'jingwei') {
      const drop = (age - 1) / 1.1;
      if (drop >= 0 && drop <= 1) {
        c.fillStyle = '#e0c38d'; c.beginPath(); c.ellipse(p.x + 90, lerp(p.y + 80, 545, drop * drop), 8, 5, .4, 0, TAU); c.fill();
      }
      this.splash(p.x + 90, 545, age - 2.1);
    } else if (role === 'bifang') {
      const strength = Math.sin(Math.min(1, age / 7) * Math.PI);
      c.save(); c.globalCompositeOperation = 'screen';
      const glow = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, 180);
      glow.addColorStop(0, `rgba(229,91,39,${strength * .34})`); glow.addColorStop(1, 'rgba(229,91,39,0)');
      c.fillStyle = glow; c.fillRect(p.x - 180, p.y - 180, 360, 360);
      for (let i = 0; i < 5; i++) {
        c.strokeStyle = `rgba(245,141,64,${strength * .65})`; c.lineWidth = 2;
        c.beginPath(); c.arc(p.x, p.y - 15, 65 + i * 18 + Math.sin(t + i) * 7, -.4 + i, 1 + i); c.stroke();
      }
      c.fillStyle = `rgba(255,197,102,${strength})`;
      for (let i = 0; i < 32; i++) {
        const x = p.x + Math.sin(i * 3.1) * 130, y = p.y + 80 - (age * 35 + i * 17) % 270;
        c.beginPath(); c.arc(x, y, 1.3 + i % 3, 0, TAU); c.fill();
      }
      this.ring(p.x, 548, 90 + age * 13, strength * .8, '#e9ad67'); c.restore();
    } else {
      for (let i = 0; i < 18; i++) {
        const x = 600 + Math.sin(i * 2.7) * 140, y = 600 - (age * 30 + i * 24) % 310;
        c.strokeStyle = `rgba(206,236,225,${.3 * Math.sin(Math.min(1, age / 8) * Math.PI)})`; c.lineWidth = 1.5;
        c.beginPath(); c.arc(x, y, 3 + i % 5, 0, TAU); c.stroke();
      }
      const strength = Math.sin(Math.min(1, age / 8) * Math.PI);
      c.save(); c.globalAlpha = strength * .34;
      const glow = c.createRadialGradient(650, 350, 5, 650, 350, 370);
      glow.addColorStop(0, '#d8f5db'); glow.addColorStop(1, 'rgba(216,245,219,0)');
      c.fillStyle = glow; c.fillRect(200, 100, 900, 600); c.restore();
      this.ring(650, 530, 40 + age * 22, strength * .6, '#cbe6ba');
    }
  }
  ivory(t) {
    const c = this.ctx;
    const age = this.actionAt === null ? 0 : (this.now - this.actionAt) / 1000;
    const sinking = this.role === 'bashe' ? 32 * Math.sin(Math.min(1, age / 8) * Math.PI) : 0;
    c.save(); c.translate(620, 570 + sinking + Math.sin(t) * 2); c.rotate(-.22);
    c.strokeStyle = '#d8d1a9'; c.lineWidth = 10; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-35, 10); c.quadraticCurveTo(0, 8, 38, -28); c.stroke();
    c.lineWidth = 4; c.strokeStyle = '#f0e7c6'; c.beginPath(); c.moveTo(-35, 8); c.quadraticCurveTo(0, 6, 38, -29); c.stroke(); c.restore();
  }
  motes(t, color, opacity) {
    const c = this.ctx; c.save(); c.fillStyle = color;
    for (let i = 0; i < 22; i++) {
      c.globalAlpha = opacity * (.3 + .7 * Math.sin(t * .6 + i) ** 2);
      const x = (i * 173 + Math.sin(t * .23 + i) * 24 + 1280) % W, y = (H - (t * (3 + i % 4) + i * 91) % H);
      c.beginPath(); c.arc(x, y, i % 3 === 0 ? 2 : 1, 0, TAU); c.fill();
    }
    c.restore();
  }
}
