import { ShapeRecognizer, StableRecognition, segmentRGBA } from './recognition.mjs?v=6';
import { ExperienceFlow, GestureIntent, ROLE_INFO, readHand } from './flow.mjs?v=6';
import { PuppetStage } from './stage.mjs?v=6';
import { translate, roleName, sceneName } from './i18n.mjs?v=6';

const $ = id => document.getElementById(id);
const video = $('video'), flow = new ExperienceFlow(), intent = new GestureIntent(), stable = new StableRecognition();
const stage = new PuppetStage($('stage'));
const sampleCanvas = document.createElement('canvas'); sampleCanvas.width = sampleCanvas.height = 192;
const sampleContext = sampleCanvas.getContext('2d', { willReadFrequently: true });
const paperContext = $('paperPreview').getContext('2d');
let language = 'zh';
try { language = localStorage.getItem('yingshan-language') === 'en' ? 'en' : 'zh'; } catch {}
const t = (key, values) => translate(language, key, values);
let kit, recognizer, stream = null, tracker = null, starting = false;
let hand = null, lastHand = -Infinity, lastVision = -Infinity, lastVideoTime = -1;
let lastPhase = null, gesture = {}, scanInstruction = 'place', scanCandidate = null, lastPaperObservation = -Infinity;
let exception = '', exceptionError = false, deviceName = '', deviceError = false;
let detectorFailure = 0, session = 0, lastCountdown = -1, battleSignature = '';

function setText(id, value) { if ($(id).textContent !== value) $(id).textContent = value; }
function renderInstruction() { setText('cameraHint', t(scanInstruction, { name: roleName(language, scanCandidate) })); }
function showException(key = '', error = false) {
  exception = key; exceptionError = error;
  $('startStatus').hidden = !key;
  setText('startStatus', key ? t(key) : '');
  $('startStatus').classList.toggle('error', error);
}
function renderDevice() {
  setText('deviceText', deviceError ? t('deviceError') : deviceName ? t('currentCamera', { name: deviceName }) : t('deviceNote'));
  for (const option of $('cameraSelect').options) if (!option.value) option.textContent = t('cameraDefault');
}
function renderScene() {
  const info = ROLE_INFO[flow.role];
  if (info) { setText('sceneName', sceneName(language, info.scene)); setText('roleTitle', roleName(language, flow.role)); }
  const battle = info?.scene === 'land' && stage.duel;
  const key = flow.phase === 'entrance' ? 'putDown' : battle ? stage.duel.state().instruction : ({
    waiting: 'raise', open: 'open', move: flow.role === 'lushu' ? 'lift' : 'curl',
    ready: 'lift', dive: 'lower', release: 'release', charge: 'charge', acting: 'keepMoving',
  }[gesture.stage] || 'raise');
  setText('gestureCaption', t(key));
  renderBattle(); renderEnding();
}
function renderBattle() {
  const duel = ROLE_INFO[flow.role]?.scene === 'land' ? stage.duel : null;
  $('battleHUD').hidden = !duel || !['entrance','interaction'].includes(flow.phase);
  $('battleChapter').hidden = $('battleHUD').hidden;
  if (!duel) return;
  const state = duel.state();
  setText('battleChapter', t(state.chapter));
  const signature = [language,duel.role,state.hp.lushu,state.hp.kui].join(':');
  if (signature !== battleSignature) {
    for (const id of ['lushu','kui']) {
      const side = $(id+'Health');
      side.dataset.player = String(duel.role === id);
      setText(id+'HealthName', duel.role === id ? t('battleYou',{name:roleName(language,id)}) : roleName(language,id));
      side.setAttribute('aria-label', roleName(language,id)); side.setAttribute('aria-valuenow',state.hp[id]);
      [...side.querySelectorAll('i')].forEach((pip,i)=>pip.classList.toggle('spent',i>=state.hp[id]));
    }
    battleSignature = signature;
  }
  const encoded = JSON.stringify({phase:state.phase,hp:state.hp,x:state.x,ai:state.ai,winner:state.winner,attackCount:state.attackCount,calibrated:state.calibrated});
  if ($('battleHUD').dataset.state !== encoded) $('battleHUD').dataset.state = encoded;
}
function renderEnding() {
  const duel = ROLE_INFO[flow.role]?.scene === 'land' ? stage.duel : null;
  setText('endingTitle', duel ? duel.winner ? t(duel.winner === duel.role ? 'battleWin':'battleLose',{name:roleName(language,duel.winner)}) : t('battleLeft') : t('done'));
}
function setLanguage(next) {
  language = next;
  try { localStorage.setItem('yingshan-language', language); } catch {}
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'; document.title = t('pageTitle');
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll('[data-i18n-label]')) {
    node.setAttribute('aria-label', t(node.dataset.i18nLabel));
    if (node.hasAttribute('title')) node.title = t(node.dataset.i18nLabel);
  }
  $('languageZh').setAttribute('aria-pressed', language === 'zh'); $('languageEn').setAttribute('aria-pressed', language === 'en');
  renderInstruction(); renderScene(); renderDevice(); showException(exception, exceptionError); lastCountdown = -1;
}
$('languageZh').addEventListener('click', () => setLanguage('zh'));
$('languageEn').addEventListener('click', () => setLanguage('en'));
setLanguage(language);

const assetsReady = Promise.all([
  stage.load(),
  fetch('./assets/kit.json').then(r => { if (!r.ok) throw new Error('kit'); return r.json(); }).then(data => {
    kit = data; recognizer = new ShapeRecognizer(data.roles); populatePaperSymbol();
  }),
]);
assetsReady.catch(() => showException('assetsError', true));

function populatePaperSymbol() {
  // Nine actual kit pieces, used as a quiet visual cue rather than a role selector.
  const positions = [[7,7],[80,7],[7,51],[62,48],[87,48],[115,47],[8,87],[40,87],[78,88]];
  Object.entries(kit.piece_definitions).forEach(([id, piece], i) => {
    const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    polygon.setAttribute('points', piece.polygon_units.map(([x,y]) => `${x*15+positions[i][0]},${y*15+positions[i][1]}`).join(' '));
    polygon.setAttribute('fill', kit.palette[id]); polygon.setAttribute('stroke', '#f1cf8b66'); polygon.setAttribute('stroke-width', '.6');
    $('paperSymbol').append(polygon);
  });
}

for (const button of document.querySelectorAll('.close-dialog')) button.addEventListener('click', () => button.closest('dialog').close());
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', event => {
  const r = dialog.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
});
$('settingsButton').addEventListener('click', async () => { await updateDevices(); $('settingsDialog').showModal(); stable.reset(); });
$('fullscreenButton').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else throw new Error('fullscreen');
  } catch { $('fullscreenButton').title = t('useBrowserFullscreen'); }
});

async function updateDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const selected = stream?.getVideoTracks()[0]?.getSettings().deviceId || $('cameraSelect').value;
    $('cameraSelect').replaceChildren();
    if (!devices.length || devices.every(d => !d.label)) $('cameraSelect').add(new Option(t('cameraDefault'), ''));
    else for (const [i, device] of devices.entries()) $('cameraSelect').add(new Option(device.label || `${t('camera')} ${i + 1}`, device.deviceId));
    if ([...$('cameraSelect').options].some(o => o.value === selected)) $('cameraSelect').value = selected;
    deviceName = stream?.getVideoTracks()[0]?.label || ''; deviceError = false; renderDevice();
  } catch { deviceError = true; renderDevice(); }
}

async function loadTracker() {
  const { FilesetResolver, HandLandmarker } = await import('./vendor/vision_bundle.mjs');
  const vision = await FilesetResolver.forVisionTasks(new URL('./vendor/wasm', import.meta.url).href);
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: new URL('./vendor/hand_landmarker.task', import.meta.url).href },
    runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .55,
    minHandPresenceConfidence: .55, minTrackingConfidence: .5,
  });
}
function cameraError(error) {
  return ({ NotAllowedError: 'permissionError', NotFoundError: 'noCamera', NotReadableError: 'cameraBusy', OverconstrainedError: 'cameraUnavailable' })[error.name] || 'retry';
}
async function start(deviceId = '') {
  if (starting || stream) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { showException('secure', true); return; }
  const currentSession = ++session;
  starting = true; $('startButton').disabled = true; $('switchCamera').disabled = true; $('cameraPanel').dataset.busy = 'true';
  showException('allowCamera');
  try {
    const videoOptions = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
    if (deviceId) videoOptions.deviceId = { exact: deviceId }; else videoOptions.facingMode = 'user';
    const media = await navigator.mediaDevices.getUserMedia({ audio: false, video: videoOptions });
    if (currentSession !== session) { media.getTracks().forEach(t => t.stop()); return; }
    stream = media; video.srcObject = media; await video.play();
    $('cameraPlaceholder').hidden = true; showException('loading');
    await assetsReady;
    const loadedTracker = await loadTracker();
    if (currentSession !== session) { loadedTracker.close(); return; }
    tracker = loadedTracker;
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (stream === media) stop('disconnected'); }, { once: true });
    stable.reset(); intent.reset(); hand = null; lastHand = lastVision = lastPaperObservation = -Infinity; lastVideoTime = -1; detectorFailure = 0;
    flow.start(performance.now()); scanInstruction = 'place'; renderInstruction(); showException(); await updateDevices();
    try { localStorage.setItem('yingshan-camera-ready', 'true'); } catch {}
  } catch (error) { stop(cameraError(error)); }
  finally {
    starting = false; $('startButton').disabled = false; $('switchCamera').disabled = false; $('cameraPanel').dataset.busy = 'false';
  }
}
function stop(message = '', remember = false) {
  session++; const media = stream; stream = null;
  if (media) media.getTracks().forEach(t => t.stop());
  video.srcObject = null; tracker?.close(); tracker = null; hand = null; deviceName = '';
  stable.reset(); intent.reset(); gesture = {}; flow.stop(performance.now());
  $('cameraPlaceholder').hidden = false; document.body.dataset.paper = 'false'; paperContext.clearRect(0,0,192,192);
  scanInstruction = 'place'; renderInstruction(); renderDevice(); setProgress(0); showException(message, !!message);
  if (!remember) try { localStorage.removeItem('yingshan-camera-ready'); } catch {}
}
$('startButton').addEventListener('click', () => start());
$('stopButton').addEventListener('click', () => stop());
$('switchCamera').addEventListener('click', async () => { const id = $('cameraSelect').value; $('settingsDialog').close(); stop(); await start(id); });
function reset() {
  if (!stream) return;
  flow.reset(performance.now(), { allowSame: true }); stable.reset(); intent.reset(); gesture = {}; setProgress(0);
}
$('resetButton').addEventListener('click', reset); $('againButton').addEventListener('click', reset);
function setProgress(progress) {
  $('progress').firstElementChild.style.width = (progress * 100).toFixed(1) + '%';
  $('progress').setAttribute('aria-valuenow', Math.round(progress * 100));
}
function updatePhase(now) {
  const phase = flow.phase, info = ROLE_INFO[flow.role];
  if (phase !== lastPhase) {
    document.body.dataset.phase = phase;
    $('sceneCopy').hidden = !info; $('gestureGuide').hidden = !['entrance', 'interaction'].includes(phase);
    $('ending').hidden = phase !== 'ending'; $('resetButton').hidden = !info; $('stopButton').hidden = phase === 'idle';
    $('startButton').hidden = phase !== 'idle';
    if (phase === 'interaction') { intent.reset(); gesture = {}; }
    if (phase === 'scanning') { stable.reset(); intent.reset(); scanInstruction = flow.needsClear ? 'clear' : 'place'; renderInstruction(); }
    renderScene(); lastPhase = phase; lastCountdown = -1;
  }
  if (phase === 'ending') {
    const remaining = Math.max(1, Math.ceil((5000 - now + flow.since) / 1000));
    if (remaining !== lastCountdown) { setText('endingClock', t('returning', { n: remaining })); lastCountdown = remaining; }
  }
}
function showDiagnostics(segmentation, result) {
  if (!$('settingsDialog').open) return;
  const image = new ImageData(192, 192);
  segmentation.mask.forEach((value, i) => image.data.set(value ? [26,55,43,255] : [246,248,241,255], i*4));
  $('maskPreview').getContext('2d').putImageData(image, 0, 0);
  const phases = { idle: 'place', scanning: 'place', entrance: 'putDown', interaction: 'raise', ending: 'done' };
  setText('diagnosticText', `${t('diagnosticPhase')}: ${t(phases[flow.phase])}\n${t('diagnosticWhite')}: ${Math.round(segmentation.whiteFraction*100)}%\n${t('diagnosticShape')}: ${Math.round(segmentation.fraction*100)}%\n${t('diagnosticConnected')}: ${Math.round((segmentation.connectedFraction || 0)*100)}%\n` + (result?.scores ?? []).map(s => `${roleName(language,s.id)}: ${s.score.toFixed(3)}`).join('\n'));
}
function previewPaper(image, segmentation) {
  const visible = segmentation.fraction > .015 && segmentation.fraction < .65 && segmentation.whiteFraction > .2;
  document.body.dataset.paper = String(visible);
  if (!visible) return;
  for (let i=0; i<segmentation.mask.length; i++) if (!segmentation.mask[i]) image.data[i*4+3] = 0;
  paperContext.putImageData(image,0,0);
}
function samplePaper() {
  const side = Math.min(video.videoWidth, video.videoHeight) * .84;
  sampleContext.drawImage(video, (video.videoWidth-side)/2, (video.videoHeight-side)/2, side, side, 0,0,192,192);
  const image = sampleContext.getImageData(0,0,192,192), segmentation = segmentRGBA(image.data,192,192);
  return {image,segmentation};
}
function classifyPaper(segmentation) {
  if (segmentation.reason) return null;
  const classification = recognizer.classify(segmentation.mask,192,192);
  if (classification.bounds?.some((n,i) => i<2 ? n<3 : n>189)) classification.valid = false;
  return classification;
}
function scan(now, result) {
  const {image,segmentation} = samplePaper();
  previewPaper(image,segmentation);
  const classification = classifyPaper(segmentation);
  flow.observePaper(classification?.valid ? classification.id : null, now);
  if (flow.needsClear) {
    scanInstruction = 'clear'; renderInstruction(); stable.reset(); setProgress(0); showDiagnostics(segmentation,null); return;
  }
  const handsInside = result?.landmarks?.some(points => points.filter(p => p.x>.15 && p.x<.85 && p.y>.10 && p.y<.9).length>5);
  const modal = $('settingsDialog').open;
  const match = stable.update(classification,now,!!handsInside||modal); setProgress(match.progress);
  const reasons = { empty: 'place', small: 'closer', large: 'farther', background: 'white', separate: 'join' };
  scanCandidate = match.id && classification?.valid ? match.id : null;
  scanInstruction = handsInside ? 'handsOff' : modal ? 'closeGuide' : scanCandidate ? 'confirming' : reasons[segmentation.reason] || 'place';
  renderInstruction(); showDiagnostics(segmentation,classification);
  if (match.ready && flow.recognize(match.id,now)) { stage.enter(match.id,now); intent.reset(); }
}
function vision(now) {
  if (!stream || !tracker || video.readyState<2 || video.currentTime===lastVideoTime || now-lastVision<110) return;
  lastVision = now; lastVideoTime = video.currentTime;
  try {
    const result = tracker.detectForVideo(video,now), detected = readHand(result);
    if (detected) { hand = detected; lastHand = now; } else if (now-lastHand>250) hand = null;
    if (flow.phase==='scanning') scan(now,result);
    else {
      if (!flow.paperCleared && now-lastPaperObservation>=250) {
        lastPaperObservation = now;
        const {segmentation} = samplePaper(), paper = classifyPaper(segmentation);
        flow.observePaper(paper?.valid ? paper.id : null, now);
      }
      if (flow.phase==='interaction' && ROLE_INFO[flow.role]?.scene !== 'land') {
      gesture = intent.update(flow.role,hand,now);
      if (gesture.action) stage.trigger(now);
      renderScene();
      }
    }
    detectorFailure = 0;
  } catch {
    detectorFailure++; hand = null; intent.reset(); stable.reset();
    if (detectorFailure>=3) stop('retry');
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { hand = null; intent.reset(); stable.reset(); } });
window.addEventListener('pagehide', () => stop('',true));
// Once an operator has granted access, an installation reload may resume without a new prompt.
(async () => {
  try {
    if (window!==window.top || localStorage.getItem('yingshan-camera-ready')!=='true') return;
    if ((await navigator.permissions.query({name:'camera'})).state==='granted') await start();
  } catch {}
})();
function animate(now) {
  if (now-lastHand>650) hand = null;
  flow.update(now,!!hand); updatePhase(now); vision(now);
  stage.draw(now,{phase:flow.phase,role:flow.role,hand,gesture});
  if (ROLE_INFO[flow.role]?.scene === 'land') renderScene();
  if (flow.phase==='interaction' && stage.complete) flow.end(now,ROLE_INFO[flow.role].action);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
