let socket;

// -------------------------------------------------------
// BroadcastChannel: receives commands from dev.html
// -------------------------------------------------------
const bc = new BroadcastChannel('radial_dev');

bc.addEventListener('message', (e) => {
  const d = e.data;
  if (d.type === 'connect') { document.getElementById('ws-url-hidden').value = d.url; connectWebSocket(d.url); }
  if (d.type === 'global_scale_x') { uiGlobalScale.x = d.value; for (let i = 0; i < NUM_UIS; i++) applyUILayout(i); drawConnectionLines(); }
  if (d.type === 'global_scale_y') { uiGlobalScale.y = d.value; for (let i = 0; i < NUM_UIS; i++) applyUILayout(i); drawConnectionLines(); }
  if (d.type === 'circle_scale_x') { circleGlobalScale.x = d.value; }
  if (d.type === 'circle_scale_y') { circleGlobalScale.y = d.value; }
  if (d.type === 'ui_active') { uiSettings[d.index].active = d.value; applyUILayout(d.index); drawConnectionLines(); }
  if (d.type === 'ui_x') { uiSettings[d.index].x = d.value; applyUILayout(d.index); drawConnectionLines(); }
  if (d.type === 'ui_y') { uiSettings[d.index].y = d.value; applyUILayout(d.index); drawConnectionLines(); }
  if (d.type === 'ui_a') { uiSettings[d.index].a = d.value; applyCursorLayout(d.index); }
  if (d.type === 'game_dispatch') { gameDispatch(d.action); }
  if (d.type === 'game_reset') {
    // Dev "Reset Game" — skip intro + tutorial, go straight into gameplay.
    restartGameNow();
  }
  if (d.type === 'reset_intro') { resetIntroSequence(); }
  if (d.type === 'restart_intro') { restartIntroNow(); }
  if (d.type === 'restart_tutorial') { restartTutorialNow(); }
  if (d.type === 'tts_enabled') {
    if (window.voice) window.voice.setEnabled(d.value);
    // If the user asked to reset on enable, do the same clean reset —
    // never auto-speak; the intro waits for 4 hand-raise confirmations.
    if (d.resetGame) resetIntroSequence();
  }
});

// -------------------------------------------------------
// DOM refs
// -------------------------------------------------------
const UI = {
  radialMenuContainer: document.getElementById('radial-menu-container'),
  visArea: document.getElementById('vis-area'),
  connectionLines: document.getElementById('connection-lines'),
};
const hiddenInput = document.createElement('input');
hiddenInput.type = 'hidden'; hiddenInput.id = 'ws-url-hidden'; hiddenInput.value = 'ws://localhost:9980';
document.body.appendChild(hiddenInput);

window.tdRepel = window.TdRepelEngine ? new window.TdRepelEngine(document.getElementById('td-repel-canvas')) : null;
// Force the particle engine off at boot — matrix/plexus only kick in once the
// intro sequence starts (spec: "when tts says 'core technologies like
// blockchain?' - start matrix particles"). Without this, the engine resurrects
// whatever mode was persisted in localStorage from the previous session.
(function () {
  try {
    const s = JSON.parse(localStorage.getItem('td-repel-settings-v6')) || {};
    s.visualMode = 'off';
    localStorage.setItem('td-repel-settings-v6', JSON.stringify(s));
    if (window.tdRepel) window.tdRepel.setMode('off');
  } catch (_) { }
})();

// -------------------------------------------------------
// State
// -------------------------------------------------------
const NUM_UIS = 4;
let uiGlobalScale = { x: 1.0, y: 1.0 };
let circleGlobalScale = { x: 1.0, y: 1.0 };
let uiSettings = Array.from({ length: NUM_UIS }, () => ({ x: 0, y: 0, a: 0, active: true }));

try {
  const devSettings = JSON.parse(localStorage.getItem('fork-dev-settings'));
  if (devSettings) {
    if (devSettings.globalScaleX !== undefined) uiGlobalScale.x = devSettings.globalScaleX;
    if (devSettings.globalScaleY !== undefined) uiGlobalScale.y = devSettings.globalScaleY;
    if (devSettings.circleScaleX !== undefined) circleGlobalScale.x = devSettings.circleScaleX;
    if (devSettings.circleScaleY !== undefined) circleGlobalScale.y = devSettings.circleScaleY;
    for (let i = 0; i < NUM_UIS; i++) {
      if (devSettings[`uiActive_${i}`] !== undefined) {
        uiSettings[i].active = devSettings[`uiActive_${i}`];
      }
    }
  }
} catch (e) { }

// -------------------------------------------------------
// ARC WEDGE GEOMETRY  (top semicircle, -180° → 0°)
// -------------------------------------------------------
const ARC_CENTER = { x: 300, y: 294 };
const ARC_R_INNER = 170;
const ARC_R_OUTER = 265;
const ARC_START_DEG = -180;
const ARC_RANGE_DEG = 180;
const ARC_GAP_DEG = 3;

function computeWedgeAngles(count) {
  const gaps = ARC_GAP_DEG * Math.max(0, count - 1);
  const wedge = (ARC_RANGE_DEG - gaps) / count;
  const out = [];
  for (let i = 0; i < count; i++) {
    const start = ARC_START_DEG + i * (wedge + ARC_GAP_DEG);
    const end = start + wedge;
    out.push({ start, end, mid: (start + end) / 2 });
  }
  return out;
}

function buildArcPath(startDeg, endDeg) {
  const { x: cx, y: cy } = ARC_CENTER;
  const sR = startDeg * Math.PI / 180, eR = endDeg * Math.PI / 180;
  const x1 = cx + ARC_R_OUTER * Math.cos(sR), y1 = cy + ARC_R_OUTER * Math.sin(sR);
  const x2 = cx + ARC_R_OUTER * Math.cos(eR), y2 = cy + ARC_R_OUTER * Math.sin(eR);
  const x3 = cx + ARC_R_INNER * Math.cos(eR), y3 = cy + ARC_R_INNER * Math.sin(eR);
  const x4 = cx + ARC_R_INNER * Math.cos(sR), y4 = cy + ARC_R_INNER * Math.sin(sR);
  const large = (endDeg - startDeg) > 180 ? 1 : 0;
  const f = (n) => n.toFixed(2);
  return `M ${f(x1)} ${f(y1)} A ${ARC_R_OUTER} ${ARC_R_OUTER} 0 ${large} 1 ${f(x2)} ${f(y2)} L ${f(x3)} ${f(y3)} A ${ARC_R_INNER} ${ARC_R_INNER} 0 ${large} 0 ${f(x4)} ${f(y4)} Z`;
}

function midDegToLabelOffsetPct(midDeg) {
  return ((midDeg - ARC_START_DEG) / ARC_RANGE_DEG) * 100;
}

// -------------------------------------------------------
// NARRATOR — female robotic voice runs through the whole game.
// The intro fires once the user unlocks audio (any click/keypress).
// narrateAction() speaks a short line after each reducer dispatch.
// -------------------------------------------------------
// Philosophical opener is pre-recorded in Intro11labs.mp3 (ends on
// "…you are the network."). Kept here only as a text fallback if the mp3
// fails to load.
const INTRO_TEXT =
  "Why people avoid learning about core technologies like blockchain? Usually, it's because we hide simple truths behind intimidating words like 'cryptography,' 'hashing,' and 'smart contracts.' " +
  "But if you strip all the jargon away, the technology isn't actually that complex. " +
  "At its heart, a decentralized system isn't about code. It’s about trust. It’s about asking one fundamental question: Can a group of strangers share a space, manage money, and enforce rules without a boss, a bank, or a ruler telling them what to do? When you remove the ruler, everything depends on human behavior. How do we agree on what is true? What stops you from stealing from the group? And what happens when we disagree? " +
  "You can’t learn the answers to those questions by reading a textbook. You have to feel the friction. That is why you are standing here. For the next few minutes, we are stripping away the screens and the code. You aren't just learning about a network today—you are the network.";

// Tutorial tail — spoken via TTS after the mp3 intro ends.
const TUTORIAL_TEXT =
  "Here is how it works. You are four players, with four different roles. Two of you are miners. One is the whale, the richest player at the table. One is the developer, the keeper of the protocol. Each of you starts with a different stack of tokens. " +
  "Your goal is simple. Across ten rounds, end the game with more tokens than you started — and together, decide what kind of network this becomes. " +
  "On your turn, pick one of four actions from the radial menu in front of you. " +
  "WORK, to mine a block and earn a token from the treasury. " +
  "SECURE, to stake your own tokens and raise the security level of the network. " +
  "TRANSACT, to send tokens to another player. When you do, the miners race to solve a puzzle, and whoever solves it first keeps the gas fee. " +
  "Or CORRUPT — launch a fifty-one percent attack on the network. Everyone else votes. If the majority sides with you, the dissenters pay. If they don't, you lose what you risked. " +
  "At the end of every round, the developer draws an update card, and all of you vote on a new rule. There is no boss. The rules are whatever you agree they are. Round one begins now.";

let introTimers = [];
let introAudio = null;
let connectingYellowNodes = false;
let yellowNodeConnections = [];

// ── Tutorial walkthrough state (driven by gametutorials.mp3) ─
let tutorialAudio = null;
let tutorialTimers = [];
let tutorialHighlightClearTimer = null;
const tutorialForceVisible = [false, false, false, false];

function playIntroSequence() {
  // Stop any prior narration + any previous mp3 run
  if (window.voice) window.voice.stop();
  if (introAudio) { try { introAudio.pause(); } catch (_) {} introAudio = null; }
  introTimers.forEach(clearTimeout);
  introTimers = [];

  // Honor TTS mute / enabled flags for the pre-recorded narration too
  const audible = !window.voice || (window.voice.enabled && !window.voice.muted);

  // Pre-recorded philosophical opener (ends on "…you are the network.")
  // The game tutorial kicks off on a fixed timer (at 1:15) instead of the
  // mp3's 'ended' event — so the closing flash text gets its full 5s hold
  // before the next mp3 starts talking over it.
  // Capture the audio in a local so stale error/catch handlers from a prior
  // run (which get fired when we pause+clear src on reset) no-op instead of
  // falling back to TTS over the new run.
  const myAudio = new Audio('Intro11labs.mp3');
  introAudio = myAudio;
  myAudio.addEventListener('error', () => {
    if (introAudio !== myAudio) return;
    console.warn('[intro] mp3 failed, falling back to TTS for opener');
    if (window.voice) window.voice.speak(INTRO_TEXT + ' ' + TUTORIAL_TEXT);
  });
  if (audible) {
    myAudio.play().catch((e) => {
      if (introAudio !== myAudio) return;
      console.warn('[intro] mp3 autoplay blocked:', e && e.message);
      if (window.voice) window.voice.speak(INTRO_TEXT + ' ' + TUTORIAL_TEXT);
    });
  }

  // ── Particle transitions (kept from original) ─────────────
  introTimers.push(setTimeout(() => setTdRepelMode('matrix'), 3500));
  introTimers.push(setTimeout(() => setTdRepelMode('plexus'), 16000));

  // ── Word flashes synced to Intro11labs.mp3 ────────────────
  // 00:03 blockchain
  introTimers.push(setTimeout(() => flashCenterWord('BLOCKCHAIN'), 3000));
  // 00:10 cryptography, 00:11 hashing, 00:12 smart contract (rapid chain)
  introTimers.push(setTimeout(() => flashCenterWord('CRYPTOGRAPHY'), 10000));
  introTimers.push(setTimeout(() => flashCenterWord('HASHING'),      11000));
  introTimers.push(setTimeout(() => flashCenterWord('SMART CONTRACT'), 12000));

  // 00:25 yellow-node mesh forms (the "trust" beat)
  introTimers.push(setTimeout(() => drawYellowNodesConnection(), 25000));

  // 00:30–00:33 the four questions
  introTimers.push(setTimeout(() => flashCenterWord('SHARE A SPACE'), 30000));
  introTimers.push(setTimeout(() => flashCenterWord('MANAGE MONEY'), 31000));
  introTimers.push(setTimeout(() => flashCenterWord('ENFORCE RULES'), 32000));
  introTimers.push(setTimeout(
    () => flashCenterWord('BOSS<br>BANK<br>RULER', { duration: 5000 }),
    33000
  ));

  // 01:05 — 01:10 "YOU AREN'T JUST LEARNING ABOUT A NETWORK TODAY" (5s hold)
  introTimers.push(setTimeout(
    () => flashCenterWord("YOU AREN'T JUST LEARNING<br>ABOUT A NETWORK TODAY", { duration: 5000 }),
    65000
  ));
  // 01:10 — 01:15 "YOU ARE THE NETWORK" (5s hold)
  introTimers.push(setTimeout(
    () => flashCenterWord('YOU ARE THE NETWORK', { duration: 5000 }),
    70000
  ));

  // 01:15 — kick off the game tutorial mp3 after the closing flash finishes
  introTimers.push(setTimeout(() => playGameTutorial(), 75000));

  // Safety handoff in case gametutorials.mp3 never fires 'ended'
  introTimers.push(setTimeout(() => {
    gameDispatch({ type: 'FINISH_PRE_GAME' });
  }, 240000));
}

// -------------------------------------------------------
// Dev-triggered restarts: skip the 4-hand-raise gate and replay immediately.
// Shared soft-reset clears any in-flight audio/visuals/timers and puts the
// game back in PRE_GAME without resetting player confirmation state (since
// we're bypassing it anyway).
// -------------------------------------------------------
function _softResetForDevRestart() {
  if (window.voice) window.voice.stop();
  // Null the ref first so stale error/catch handlers from the old mp3 bail.
  const staleIntro = introAudio;
  introAudio = null;
  if (staleIntro) { try { staleIntro.pause(); staleIntro.src = ''; } catch (_) {} }
  stopGameTutorial();
  introTimers.forEach(clearTimeout);
  introTimers = [];
  if (introStartTimer) { clearTimeout(introStartTimer); introStartTimer = null; }

  connectingYellowNodes = false;
  yellowNodeConnections = [];
  if (centerWordTimer) { clearTimeout(centerWordTimer); centerWordTimer = null; }
  const centerWord = document.getElementById('center-word-layer');
  if (centerWord) { centerWord.style.opacity = 0; centerWord.textContent = ''; }
  setTdRepelMode('off');

  gameDispatch({ type: 'RESET_GAME' });
  // Skip the "raise hand" gate — dev is driving this manually.
  introTriggered = true;
  for (let i = 0; i < NUM_UIS; i++) applyUILayout(i);
  drawConnectionLines();
  updateDevOverlay();
}

function restartIntroNow() {
  _softResetForDevRestart();
  playIntroSequence();
}

function restartTutorialNow() {
  _softResetForDevRestart();
  playGameTutorial();
}

function restartGameNow() {
  // Soft reset (state back to PRE_GAME, audio/visuals cleared), then skip
  // straight past the intro + tutorial and begin the game immediately.
  _softResetForDevRestart();
  gameDispatch({ type: 'FINISH_PRE_GAME' });
  // Re-apply layouts now that phase != PRE_GAME so the radial UIs show.
  for (let i = 0; i < NUM_UIS; i++) applyUILayout(i);
}

// -------------------------------------------------------
// GAME TUTORIAL — gametutorials.mp3 + synced UI walkthrough
// -------------------------------------------------------
function playGameTutorial() {
  stopGameTutorial(); // clean slate if called twice
  const audible = !window.voice || (window.voice.enabled && !window.voice.muted);

  const myAudio = new Audio('gametutorials.mp3');
  tutorialAudio = myAudio;
  myAudio.addEventListener('ended', () => {
    if (tutorialAudio !== myAudio) return;
    setTimeout(() => gameDispatch({ type: 'FINISH_PRE_GAME' }), 1000);
  });
  myAudio.addEventListener('error', () => {
    if (tutorialAudio !== myAudio) return;
    console.warn('[tutorial] gametutorials.mp3 failed, falling back to TTS');
    if (window.voice) window.voice.speak(TUTORIAL_TEXT);
  });
  if (audible) {
    myAudio.play().catch((e) => {
      if (tutorialAudio !== myAudio) return;
      console.warn('[tutorial] mp3 autoplay blocked:', e && e.message);
      if (window.voice) window.voice.speak(TUTORIAL_TEXT);
    });
  }

  const sfx = (fn) => { if (window.sfx && typeof window.sfx[fn] === 'function') window.sfx[fn](); };
  const schedule = (ms, fn) => tutorialTimers.push(setTimeout(fn, ms));

  // 0:06 pop both miners (index 0 and 1), staggered 300ms
  schedule(6000, () => { tutorialPopUI(0); sfx('select'); });
  schedule(6400, () => { tutorialPopUI(1); sfx('select'); });
  // 0:08 whale (index 2)
  schedule(8000, () => { tutorialPopUI(2); sfx('select'); });
  // 0:12 developer (index 3)
  schedule(12000, () => { tutorialPopUI(3); sfx('select'); });
  // 0:16 starting tokens fly from center → each UI
  schedule(16000, () => tutorialFlyTokens());

  // 0:31 action options pop out on every popped UI, then sweep
  // MINT → SECURE → CORRUPT → TRANSACT at 0.2s each
  schedule(31000, () => { tutorialPopArcs(); sfx('select'); });
  const sweep = [4, 3, 2, 1]; // arcPos: MINT, SECURE, CORRUPT, TRANSACT
  sweep.forEach((arcPos, i) => {
    schedule(31000 + i * 200, () => { tutorialHighlightArcAll(arcPos, 180); sfx('select'); });
  });

  // 0:36 MINT — stays green until SECURE takes over
  schedule(36000, () => { tutorialHighlightArcAll(4); sfx('mint'); });
  // 0:40 SECURE — holds until CORRUPT
  schedule(40000, () => { tutorialHighlightArcAll(3); sfx('secure'); });
  // 0:46 CORRUPT — holds until the vote UI replaces the arcs
  schedule(46000, () => { tutorialHighlightArcAll(2); sfx('corrupt'); });
  // 0:52 voting UI (YES/NO) for 3s on all popped UIs, then back to defaults
  schedule(52000, () => { tutorialShowVoteUI(3000); sfx('vote'); });
  // 1:01 TRANSACT — holds until the puzzle UI replaces the arcs
  schedule(61000, () => { tutorialHighlightArcAll(1); sfx('transact'); });
  // 1:06 puzzle UI on miners for 6s
  schedule(66000, () => { tutorialShowPuzzleUI(6000); sfx('puzzleWin'); });
}

function stopGameTutorial() {
  const stale = tutorialAudio;
  tutorialAudio = null;
  if (stale) { try { stale.pause(); stale.src = ''; } catch (_) {} }
  tutorialTimers.forEach(clearTimeout);
  tutorialTimers = [];
  clearTutorialHighlights();
  // Drop force-visible flags and retract arc pop-out so PRE_GAME restart is clean
  for (let i = 0; i < NUM_UIS; i++) {
    tutorialForceVisible[i] = false;
    const g = document.getElementById(`arc-group-${i}`);
    if (g) g.classList.remove('arcs-active');
  }
  for (let i = 0; i < NUM_UIS; i++) applyUILayout(i);
  // Remove any in-flight token animations
  document.querySelectorAll('.tutorial-token-fly').forEach(n => n.remove());
}

function tutorialPopUI(uiIndex) {
  tutorialForceVisible[uiIndex] = true;
  applyUILayout(uiIndex);
  const el = document.getElementById(`ui-instance-${uiIndex}`);
  if (!el) return;
  // Fade + brightness flash for a "pop" feel without fighting the container's
  // transform (which already handles translate/scale/rotate).
  el.style.opacity = '0';
  el.style.filter = 'brightness(2.2)';
  el.style.transition = 'opacity 0.45s ease-out, filter 0.8s ease-out';
  requestAnimationFrame(() => {
    el.style.opacity = '1';
    el.style.filter = 'brightness(1)';
  });
}

function tutorialFlyTokens() {
  for (let i = 0; i < NUM_UIS; i++) {
    if (!tutorialForceVisible[i]) continue;
    const amount = gameState.players[i] ? gameState.players[i].balance : 20;
    flyTokenToUI(i, amount, i * 120);
  }
}

function flyTokenToUI(uiIndex, amount, delayMs) {
  const target = document.getElementById(`ui-instance-${uiIndex}`);
  if (!target) return;
  const r = target.getBoundingClientRect();
  const tx = r.left + r.width / 2;
  const ty = r.top + r.height / 2;
  const sx = window.innerWidth / 2;
  const sy = window.innerHeight / 2;

  const tok = document.createElement('div');
  tok.className = 'tutorial-token-fly';
  tok.textContent = `+${amount} TK`;
  tok.style.cssText =
    `position:fixed;left:${sx}px;top:${sy}px;` +
    'transform:translate(-50%,-50%);' +
    'font-family:Outfit,sans-serif;font-weight:900;font-size:56px;' +
    'color:#fabb2a;text-shadow:0 0 24px rgba(250,187,42,0.9);' +
    'z-index:20;pointer-events:none;opacity:0;' +
    'transition:left 1.1s cubic-bezier(0.4,0.0,0.2,1),' +
                'top 1.1s cubic-bezier(0.4,0.0,0.2,1),' +
                'opacity 0.35s ease-out,' +
                'font-size 1.1s ease-in;';
  document.body.appendChild(tok);

  setTimeout(() => {
    tok.style.opacity = '1';
    requestAnimationFrame(() => {
      tok.style.left = tx + 'px';
      tok.style.top = ty + 'px';
      tok.style.fontSize = '32px';
    });
    if (window.sfx) window.sfx.mint();
    setTimeout(() => { tok.style.opacity = '0'; }, 1100);
    setTimeout(() => { tok.remove(); }, 1500);
  }, delayMs);
}

function tutorialPopArcs() {
  // Toggle .arcs-active on each popped UI's arc group — that class drives the
  // existing scale(0) → scale(1) springy pop-out in style.css.
  for (let ui = 0; ui < NUM_UIS; ui++) {
    if (!tutorialForceVisible[ui]) continue;
    const g = document.getElementById(`arc-group-${ui}`);
    if (g) g.classList.add('arcs-active');
  }
}

// Highlight by recoloring the base wedge (path.arc-opt) directly, NOT by
// writing to the fill-overlay path. updateDwellRing fires on every cursor
// update and clears non-dwelling fill overlays — it would wipe a highlight
// within ~100ms. The base wedge's fill attribute is untouched by that loop.
//
// durationMs > 0 auto-clears; 0 or omitted holds until the next call.
function tutorialHighlightArcAll(arcPos, durationMs) {
  clearTutorialHighlights();
  for (let ui = 0; ui < NUM_UIS; ui++) {
    if (!tutorialForceVisible[ui]) continue;
    const group = document.getElementById(`arc-group-${ui}`);
    if (!group) continue;
    group.classList.add('arcs-active');
    // Rebuild + relabel to defaults if wedge count drifted (e.g. coming off
    // a vote/puzzle demo that reshuffled count).
    if (parseInt(group.dataset.count || '0', 10) !== 4) {
      renderArcWedges(ui, 4);
      const labels = ['TRANSACT', 'CORRUPT', 'SECURE', 'MINT'];
      for (let i = 0; i < 4; i++) {
        const tp = document.getElementById(`ltp-${ui}-${i}`);
        if (tp) tp.textContent = labels[i];
      }
    }
    const wedge = group.querySelector(`path.arc-opt[data-idx="${arcPos}"]`);
    if (wedge) wedge.setAttribute('fill', '#00e676');
  }
  if (durationMs && durationMs > 0) {
    tutorialHighlightClearTimer = setTimeout(clearTutorialHighlights, durationMs);
  }
}

function clearTutorialHighlights() {
  if (tutorialHighlightClearTimer) {
    clearTimeout(tutorialHighlightClearTimer);
    tutorialHighlightClearTimer = null;
  }
  // Restore every wedge to white across all UIs
  document.querySelectorAll('path.arc-opt').forEach(p => p.setAttribute('fill', 'white'));
  // Also wipe any stale fill-overlay paths (defensive)
  for (let ui = 0; ui < NUM_UIS; ui++) {
    for (let j = 0; j < 6; j++) {
      const fill = document.getElementById(`fill-${ui}-${j}`);
      if (fill) fill.setAttribute('d', '');
    }
  }
}

function tutorialShowVoteUI(durationMs) {
  // Wipe any lingering held highlight (e.g. CORRUPT) before reshuffling wedges
  clearTutorialHighlights();
  const affected = [];
  for (let ui = 0; ui < NUM_UIS; ui++) {
    if (!tutorialForceVisible[ui]) continue;
    renderArcWedges(ui, 2);
    const l0 = document.getElementById(`ltp-${ui}-0`);
    const l1 = document.getElementById(`ltp-${ui}-1`);
    if (l0) l0.textContent = 'YES';
    if (l1) l1.textContent = 'NO';
    const g = document.getElementById(`arc-group-${ui}`);
    if (g) g.classList.add('arcs-active');
    affected.push(ui);
  }
  setTimeout(() => {
    // Rebuild default 4-action UI (TRANSACT/CORRUPT/SECURE/MINT) and keep arcs
    // popped — do NOT use updatePlayerUI because it strips arcs-active in
    // PRE_GAME via canPlayerAct, which would break subsequent highlights.
    const labels = ['TRANSACT', 'CORRUPT', 'SECURE', 'MINT'];
    affected.forEach(ui => {
      renderArcWedges(ui, 4);
      for (let i = 0; i < 4; i++) {
        const tp = document.getElementById(`ltp-${ui}-${i}`);
        if (tp) tp.textContent = labels[i];
      }
      const g = document.getElementById(`arc-group-${ui}`);
      if (g) g.classList.add('arcs-active');
    });
  }, durationMs);
}

function tutorialShowPuzzleUI(durationMs) {
  // Clear any held highlight (e.g. TRANSACT) before overlaying the puzzle
  clearTutorialHighlights();
  // Show a fake puzzle + answer choices on the miner(s) that are popped.
  // 8 × 14 = 112, distractors chosen to look plausibly close.
  const affected = [];
  const answers = ['102', '112', '118', '124'];
  for (let ui = 0; ui < NUM_UIS; ui++) {
    if (!tutorialForceVisible[ui]) continue;
    const player = gameState.players[ui];
    if (!player || player.role !== 'miner') continue;
    const eqEl = document.getElementById(`puzzle-eq-${ui}`);
    const spinEl = document.getElementById(`role-spin-outer-${ui}`);
    if (eqEl) { eqEl.textContent = '8 × 14 = ?'; eqEl.style.display = ''; }
    if (spinEl) spinEl.style.display = 'none';
    renderArcWedges(ui, 4);
    for (let i = 0; i < 4; i++) {
      const tp = document.getElementById(`ltp-${ui}-${i}`);
      if (tp) tp.textContent = answers[i];
    }
    const g = document.getElementById(`arc-group-${ui}`);
    if (g) g.classList.add('arcs-active');
    affected.push(ui);
  }
  setTimeout(() => {
    // Restore default 4-action labels and keep arcs visible (avoid updatePlayerUI
    // which would strip arcs-active during PRE_GAME).
    const defaults = ['TRANSACT', 'CORRUPT', 'SECURE', 'MINT'];
    affected.forEach(ui => {
      const eqEl = document.getElementById(`puzzle-eq-${ui}`);
      const spinEl = document.getElementById(`role-spin-outer-${ui}`);
      if (eqEl) { eqEl.textContent = ''; eqEl.style.display = 'none'; }
      if (spinEl) spinEl.style.display = '';
      renderArcWedges(ui, 4);
      for (let i = 0; i < 4; i++) {
        const tp = document.getElementById(`ltp-${ui}-${i}`);
        if (tp) tp.textContent = defaults[i];
      }
      const g = document.getElementById(`arc-group-${ui}`);
      if (g) g.classList.add('arcs-active');
    });
  }, durationMs);
}

// Put everything back to the "waiting for 4 confirmations" state so the intro
// can be re-triggered. Called from the dev panel's ↻ Reset Intro button.
function resetIntroSequence() {
  // Stop any in-flight narration and cancel scheduled visual beats
  if (window.voice) window.voice.stop();
  const staleIntro = introAudio;
  introAudio = null;
  if (staleIntro) { try { staleIntro.pause(); staleIntro.src = ''; } catch (_) {} }
  stopGameTutorial();
  introTimers.forEach(clearTimeout);
  introTimers = [];
  // Cancel the 5s delay between final confirmation and narration start
  if (introStartTimer) { clearTimeout(introStartTimer); introStartTimer = null; }

  // Clear per-player confirmation state so they have to raise hands again
  for (let i = 0; i < NUM_UIS; i++) {
    playerConfirmed[i] = false;
    handHoldStartMs[i] = null;
  }
  introTriggered = false;

  // Wipe intro-only visual overlays
  connectingYellowNodes = false;
  yellowNodeConnections = [];
  if (centerWordTimer) { clearTimeout(centerWordTimer); centerWordTimer = null; }
  const centerWord = document.getElementById('center-word-layer');
  if (centerWord) { centerWord.style.opacity = 0; centerWord.textContent = ''; }

  // Particles back to off until matrix kicks in at the 3.5s mark of the next run
  setTdRepelMode('off');

  // Back to PRE_GAME — grid + ENTER THE CANVAS text + arrival circles
  gameDispatch({ type: 'RESET_GAME' });

  // Re-hide radial UIs (applyUILayout checks for PRE_GAME) and restart the
  // pre-game render loop, which exits itself whenever phase !== PRE_GAME.
  for (let i = 0; i < NUM_UIS; i++) applyUILayout(i);
  drawConnectionLines();
  renderPreGameLoop();
}

function setTdRepelMode(mode) {
  try {
    const settings = JSON.parse(localStorage.getItem('td-repel-settings-v6')) || {};
    settings.visualMode = mode;
    localStorage.setItem('td-repel-settings-v6', JSON.stringify(settings));
    if (window.tdRepel) window.tdRepel.setMode(mode);
  } catch (e) { }
}

let centerWordTimer = null;
function flashCenterWord(word, opts) {
  const el = document.getElementById('center-word-layer');
  if (!el) return;
  const o = opts || {};
  // Auto-scale so long phrases fit without manually tuning each one.
  // Longest visible line drives the size, not the total length (so <br>
  // splits stay at the bigger font).
  const longest = String(word).split(/<br\s*\/?>/i)
    .reduce((m, s) => Math.max(m, s.length), 0);
  const size = o.size || (longest > 18 ? 72 : longest > 14 ? 96 : 120);
  el.style.fontSize = size + 'px';
  el.innerHTML = word;
  el.style.opacity = 1;
  // Single shared hide timer — otherwise a prior flash's timeout clears the
  // current word early when flashes chain rapidly (e.g. 0:10/0:11/0:12).
  if (centerWordTimer) clearTimeout(centerWordTimer);
  centerWordTimer = setTimeout(() => {
    el.style.opacity = 0;
    centerWordTimer = null;
  }, o.duration || 1700);
}

function drawYellowNodesConnection() {
  connectingYellowNodes = true;
  yellowNodeConnections = [];
  const activeUIs = [];
  for (let i = 0; i < NUM_UIS; i++) {
    if (uiSettings[i].active) activeUIs.push(i);
  }
  // Full mesh: every node linked to every other node. With 4 nodes that's
  // 6 lines total so each node visually shows 3 connections. Staggered so
  // the mesh draws in sequence rather than popping in all at once.
  let step = 0;
  for (let i = 0; i < activeUIs.length; i++) {
    for (let j = i + 1; j < activeUIs.length; j++) {
      const from = activeUIs[i];
      const to = activeUIs[j];
      setTimeout(() => {
        yellowNodeConnections.push({ from, to });
      }, step * 300);
      step++;
    }
  }
}

function playerName(idx, state) {
  const s = state || gameState;
  return s && s.players && s.players[idx] ? s.players[idx].name : 'Someone';
}

function narrateAction(action, prev, next) {
  const say = (t) => { if (window.voice) window.voice.speak(t); };
  const play = (fn) => { if (window.sfx && typeof window.sfx[fn] === 'function') window.sfx[fn](); };
  const a = action || {};

  switch (a.type) {
    case 'START_ROUND_PAYOUTS': {
      play('mint');
      say(`Round ${next.round} begins. Payouts distributed.`);
      break;
    }
    case 'ACTION_WORK_MINT': {
      play('mint');
      const p = prev.players[prev.currentTurnPlayerIndex];
      if (p) say(`${p.name} mined a block and earned tokens.`);
      break;
    }
    case 'ACTION_SECURE': {
      play('secure');
      const p = prev.players[prev.currentTurnPlayerIndex];
      if (p) say(`${p.name} staked to secure the network. Security level is now ${next.securityLevel}.`);
      break;
    }
    case 'ACTION_TRANSACT_INIT': {
      play('transact');
      const senderIdx = a.payload && a.payload.senderIdx !== undefined
        ? a.payload.senderIdx : prev.currentTurnPlayerIndex;
      const sender = prev.players[senderIdx];
      const target = prev.players.find(p => p.id === a.payload.targetPlayerId);
      const amt = a.payload.amount;
      if (sender && target) say(`${sender.name} is sending ${amt} tokens to ${target.name}. Miners, solve the puzzle.`);
      break;
    }
    case 'RESOLVE_PUZZLE_RACE': {
      if (next.phase === 'PUZZLE_RACE') {
        play('puzzleFail');
        const who = prev.players.find(p => p.id === a.payload.winnerMinerId);
        if (who) say(`${who.name}, wrong answer.`);
      } else {
        play('puzzleWin');
        const winner = next.players.find(p => p.id === a.payload.winnerMinerId);
        if (winner) say(`${winner.name} solved the puzzle and claimed the gas fee.`);
      }
      break;
    }
    case 'ACTION_CORRUPT_INIT': {
      play('corrupt');
      const p = prev.players[prev.currentTurnPlayerIndex];
      if (p) say(`${p.name} is attempting a fifty-one percent attack. Everyone, cast your vote.`);
      break;
    }
    case 'SUBMIT_ATTACK_VOTE': {
      play('vote');
      const voter = prev.players.find(p => p.id === a.payload.voterId);
      if (voter) say(`${voter.name} voted ${a.payload.vote === 'YES' ? 'yes' : 'no'}.`);
      break;
    }
    case 'SUBMIT_UPDATE_VOTE': {
      play('vote');
      const voter = prev.players.find(p => p.id === a.payload.voterId);
      if (voter) say(`${voter.name} voted ${a.payload.vote === 'YES' ? 'yes' : 'no'}.`);
      break;
    }
    case 'DEVELOPER_CHOOSE_UPDATE': {
      play('select');
      say(`The developer proposes: ${a.payload.title}. Everyone, vote.`);
      break;
    }
    case 'RESOLVE_UPDATE_VOTE': {
      play('secure');
      if (prev.phase === 'UPDATE_VOTE') say(`The vote has resolved.`);
      break;
    }
  }

  // Phase-level announcements not already covered above.
  if (prev.phase !== next.phase) {
    if (next.phase === 'TURN' && prev.phase !== 'PUZZLE_RACE') {
      const p = next.players[next.currentTurnPlayerIndex];
      if (p) say(`${p.name}, it is your turn.`);
    } else if (next.phase === 'GAME_OVER') {
      const winner = next.winner || next.players.slice().sort((x, y) => y.balance - x.balance)[0];
      if (winner) say(`Game over. ${winner.name} wins with ${winner.balance} tokens.`);
      else say('Game over.');
    } else if (next.phase === 'END_ROUND') {
      say('Round complete. The developer will now draw an update card.');
    }
  }
}

// -------------------------------------------------------
// FORK GAME STATE
// -------------------------------------------------------
let gameState = window.ForkGame.createInitialState();
let puzzleRaceTimer = null;

// TRANSACT sub-menu state per player
// step: 'idle' | 'target' | 'amount'
let transactState = Array.from({ length: NUM_UIS }, () => ({
  step: 'idle', selectedTarget: null, selectedAmount: null
}));

// Puzzle Race — track baseline 'a' values when race starts
let raceBaselines = {};  // { playerId: aValue } at race start
let raceResolved = false;

function gameDispatch(action) {
  const prev = gameState.phase;
  const prevState = gameState;
  const prevPending = gameState.pendingAction;
  gameState = window.ForkGame.gameReducer(gameState, action);
  if (action.type === 'RESOLVE_PUZZLE_RACE' && prevPending && prevPending.type === 'TRANSACT'
    && gameState.phase !== 'PUZZLE_RACE') {
    const { senderIdx, targetPlayerId, amount, fee } = prevPending;
    const targetIdx = gameState.players.findIndex(p => p.id === targetPlayerId);
    const winnerIdx = gameState.players.findIndex(p => p.id === action.payload.winnerMinerId);
    animateTransaction(senderIdx, targetIdx, winnerIdx, amount, fee);
  }
  if (prev !== gameState.phase) resetAllArcFills();
  broadcastGameState();
  updateAllGameUIs();
  updateDevOverlay();
  narrateAction(action, prevState, gameState);
  if (prev !== gameState.phase) handlePhaseTransitions();
}

// -------------------------------------------------------
// Dev-style status overlay (bottom of screen): round / treasury /
// security bar / phase + rolling game logs. Hidden during PRE_GAME.
// -------------------------------------------------------
const DEV_SECURITY_MAX = 20; // bar full scale; security just keeps climbing
function updateDevOverlay() {
  const overlay = document.getElementById('dev-overlay');
  if (!overlay) return;
  const show = gameState.phase !== 'PRE_GAME';
  overlay.style.display = show ? 'block' : 'none';
  if (!show) return;

  const setText = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  setText('dev-round-value', `${gameState.round}/${gameState.settings.maxRounds}`);
  setText('dev-treasury-value', `${gameState.treasury} TK`);
  setText('dev-security-value', String(gameState.securityLevel));
  setText('dev-phase-value', gameState.phase);

  const fill = document.getElementById('dev-security-fill');
  if (fill) {
    const pct = Math.max(0, Math.min(100, (gameState.securityLevel / DEV_SECURITY_MAX) * 100));
    fill.style.width = pct + '%';
  }

  const logEl = document.getElementById('dev-log');
  if (logEl) {
    const logs = (gameState.logs || []).slice(0, 7);
    logEl.innerHTML = logs.map(l => `<div>${_escapeHtml(l)}</div>`).join('');
  }
}

function _escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]
  ));
}

// Clear any green arc-wedge fills left over from a puzzle race so they don't
// bleed into the next phase's action arcs.
function resetAllArcFills() {
  for (let u = 0; u < NUM_UIS; u++) {
    for (let i = 0; i < 6; i++) {
      const fp = document.getElementById(`fill-${u}-${i}`);
      if (fp) fp.setAttribute('d', '');
    }
  }
}

function handlePhaseTransitions() {
  const phase = gameState.phase;
  // 51% Attack ambient: red grids, breathing red border, red-outline UIs.
  // Toggle off the moment we leave the vote phase.
  document.body.classList.toggle('corrupt-mode', phase === '51_ATTACK_VOTE');
  if (phase === 'START_ROUND') {
    // PRE_GAME has just ended → drop the plexus backdrop so only the grid
    // (drawn by renderPreGameLoop) shows behind the game. Also clear any
    // leftover intro flags/overlays so they don't bleed into game play.
    setTdRepelMode('off');
    connectingYellowNodes = false;
    yellowNodeConnections = [];
    const centerWord = document.getElementById('center-word-layer');
    if (centerWord) { centerWord.style.opacity = 0; centerWord.textContent = ''; }
    setTimeout(() => gameDispatch({ type: 'START_ROUND_PAYOUTS' }), 1500);
  }
  if (phase === 'PUZZLE_RACE') {
    clearTimeout(puzzleRaceTimer);
    clearInterval(puzzleCountdownTimer);
    raceResolved = false;
    puzzleRaceStartMs = Date.now();
    // 10-second window for miners to solve. If it expires unresolved, a
    // random miner wins so the game doesn't stall.
    puzzleRaceTimer = setTimeout(() => {
      if (!raceResolved && gameState.phase === 'PUZZLE_RACE') {
        const miners = gameState.players.filter(p => p.role === 'miner');
        const winner = miners[Math.floor(Math.random() * miners.length)];
        if (winner) { raceResolved = true; gameDispatch({ type: 'RESOLVE_PUZZLE_RACE', payload: { winnerMinerId: winner.id } }); }
      }
    }, PUZZLE_RACE_MS);
    puzzleCountdownTimer = setInterval(updatePuzzleCountdowns, 100);
    updatePuzzleCountdowns();
  } else {
    // Leaving PUZZLE_RACE: clear timers and wipe countdown text.
    clearTimeout(puzzleRaceTimer);
    clearInterval(puzzleCountdownTimer);
    updatePuzzleCountdowns();
  }
}

const PUZZLE_RACE_MS = 10000;
let puzzleRaceStartMs = 0;
let puzzleCountdownTimer = null;

function updatePuzzleCountdowns() {
  const inRace = gameState.phase === 'PUZZLE_RACE';
  const remaining = Math.max(0, (PUZZLE_RACE_MS - (Date.now() - puzzleRaceStartMs)) / 1000);
  for (let i = 0; i < NUM_UIS; i++) {
    const el = document.getElementById(`puzzle-countdown-${i}`);
    if (!el) continue;
    const player = gameState.players[i];
    const show = inRace && player && player.role === 'miner';
    el.style.display = show ? '' : 'none';
    if (show) el.textContent = remaining.toFixed(1) + 's';
  }
}

function checkRaceMove(_uiIndex, _newA) {
  // Old "first miner to move wins" behavior replaced by the math puzzle.
  // Selection now flows through onArcSelected → RESOLVE_PUZZLE_RACE with
  // chosenAnswerIdx; the reducer validates correctness.
}

function broadcastGameState() {
  bc.postMessage({
    type: 'game_state_update',
    gameState: {
      round: gameState.round, phase: gameState.phase,
      securityLevel: gameState.securityLevel, treasury: gameState.treasury,
      currentTurnPlayerIndex: gameState.currentTurnPlayerIndex,
      players: gameState.players, drawnCards: gameState.drawnCards,
      pendingAction: gameState.pendingAction, winner: gameState.winner,
      logs: gameState.logs.slice(0, 20), settings: gameState.settings,
    }
  });
}

// -------------------------------------------------------
// DWELL SELECTION SYSTEM
// -------------------------------------------------------
const DWELL_MS = 3000;
let dwellState = Array.from({ length: NUM_UIS }, () => ({
  arcPos: 0, timer: null, progressTimer: null, startMs: null
}));

// Map aValue (1 = left extreme, 4 = right extreme) to whichever wedge the
// yellow cursor dot is hovering over. The dot's angle is computed with the
// same formula as applyCursorLayout; we then pick the wedge whose midpoint
// is angularly closest. This makes selection follow the dot's position
// regardless of how many wedges exist (2, 3, or 4), so e.g. with 2 options
// a≈2.5 is the crossover, not a=2.
// a < 1 means "inactive" (no selection).
function getArcPos(uiIndex, aValue) {
  const count = getArcConfig(uiIndex).count;
  if (count <= 0 || !(aValue >= 1)) return 0;
  const A = Math.min(4, Math.max(1, aValue));
  const angleDeg = -160 + (A - 1) * (140 / 3);
  const wedges = computeWedgeAngles(count);
  let best = 1, bestDist = Infinity;
  for (let i = 0; i < wedges.length; i++) {
    const d = Math.abs(angleDeg - wedges[i].mid);
    if (d < bestDist) { bestDist = d; best = i + 1; }
  }
  return best;
}

function canPlayerAct(uiIndex) {
  const phase = gameState.phase;
  const ts = transactState[uiIndex];
  if (ts.step === 'target' || ts.step === 'amount') return true;
  if (phase === 'PUZZLE_RACE') {
    const p = gameState.players[uiIndex];
    return p && p.role === 'miner';
  }
  if (phase === 'TURN') return gameState.currentTurnPlayerIndex === uiIndex;
  if (phase === '51_ATTACK_VOTE') {
    const attIdx = gameState.pendingAction && gameState.pendingAction.attackerIdx;
    const p = gameState.players[uiIndex];
    return uiIndex !== attIdx && p && !gameState.pendingAction.votes[p.id];
  }
  if (phase === 'UPDATE_VOTE') {
    const p = gameState.players[uiIndex];
    return p && !(gameState.pendingAction && gameState.pendingAction.votes[p.id]);
  }
  if (phase === 'END_ROUND') return gameState.players[uiIndex].role === 'developer';
  return false;
}

function handleDwell(uiIndex, aValue) {
  const d = dwellState[uiIndex];
  if (!(aValue >= 1)) {
    clearTimeout(d.timer);
    clearInterval(d.progressTimer);
    d.arcPos = 0; d.startMs = null;
    updateDwellRing(uiIndex, 0);
    return;
  }
  const newArcPos = getArcPos(uiIndex, aValue);

  if (newArcPos !== d.arcPos) {
    clearTimeout(d.timer);
    clearInterval(d.progressTimer);
    d.arcPos = newArcPos;
    d.startMs = null;
    updateDwellRing(uiIndex, 0);

    if (newArcPos > 0 && canPlayerAct(uiIndex)) {
      d.startMs = Date.now();
      const capturedArc = newArcPos;

      d.progressTimer = setInterval(() => {
        if (d.arcPos !== capturedArc || !d.startMs) { clearInterval(d.progressTimer); return; }
        updateDwellRing(uiIndex, Math.min(1, (Date.now() - d.startMs) / DWELL_MS));
      }, 80);

      d.timer = setTimeout(() => {
        clearInterval(d.progressTimer);
        if (d.arcPos === capturedArc) {
          onArcSelected(uiIndex, capturedArc);
          triggerSelectBurst(uiIndex);
          // Keep arcPos so holding on the same option doesn't re-trigger.
          // User must move to a different arc/box to re-arm the dwell.
          d.startMs = null;
          updateDwellRing(uiIndex, 0);
        }
      }, DWELL_MS);
    }
  }
}

function updateDwellRing(uiIndex, progress) {
  const ring = document.getElementById(`dwell-ring-${uiIndex}`);
  const dot = document.getElementById(`cursor-dot-${uiIndex}`);
  if (!ring || !dot) return;
  ring.setAttribute('cx', dot.getAttribute('cx'));
  ring.setAttribute('cy', dot.getAttribute('cy'));
  const circ = 2 * Math.PI * 20;
  ring.setAttribute('stroke-dasharray', `${progress * circ} ${circ}`);
  ring.style.opacity = progress > 0 ? '1' : '0';

  // Arc-wedge fill: whenever a dwell is active on any arc, rebuild that arc's
  // fill path from its start angle out to (start + progress*(end-start)),
  // so the green fills along the arc's curve instead of straight left→right.
  const activeArc = dwellState[uiIndex].arcPos; // 1..4 (0 = none)
  const count = getArcConfig(uiIndex).count;
  for (let i = 0; i < count; i++) {
    const fp = document.getElementById(`fill-${uiIndex}-${i}`);
    if (!fp) continue;
    if (i === activeArc - 1 && progress > 0) {
      const s = parseFloat(fp.dataset.startAngle);
      const e = parseFloat(fp.dataset.endAngle);
      fp.setAttribute('d', buildArcPath(s, s + (e - s) * progress));
    } else {
      fp.setAttribute('d', '');
    }
  }
}

function triggerSelectBurst(uiIndex) {
  const dot = document.getElementById(`cursor-dot-${uiIndex}`);
  if (!dot) return;
  if (window.sfx) window.sfx.select();
  const origR = dot.getAttribute('r');
  dot.setAttribute('r', '28');
  dot.style.filter = 'drop-shadow(0 0 24px rgba(250,187,42,1))';
  setTimeout(() => { dot.setAttribute('r', origR || '14'); dot.style.filter = 'drop-shadow(0 0 10px rgba(250,187,42,0.8))'; }, 320);
}

// -------------------------------------------------------
// TRANSACT SUB-MENU HELPERS
// -------------------------------------------------------
function getTransactTargets(uiIndex) {
  return gameState.players.filter((_, i) => i !== uiIndex);
}

const TRANSACT_AMOUNTS = [1, 2, 5]; // TK options; index 3 = cancel

// -------------------------------------------------------
// FORK ACTION DISPATCH
// -------------------------------------------------------
function onArcSelected(uiIndex, arcPos) {
  const phase = gameState.phase;
  const player = gameState.players[uiIndex];
  const ts = transactState[uiIndex];

  // ── TRANSACT sub-menu: target selection ──
  if (ts.step === 'target') {
    const targets = getTransactTargets(uiIndex);
    const targetIdx = arcPos - 1;
    if (targetIdx >= 0 && targetIdx < targets.length) {
      ts.selectedTarget = targets[targetIdx].id;
      ts.step = 'amount';
      updateAllGameUIs();
    }
    return;
  }

  // ── TRANSACT sub-menu: amount selection ──
  if (ts.step === 'amount') {
    if (arcPos === 4) { // Cancel
      ts.step = 'idle'; ts.selectedTarget = null; ts.selectedAmount = null;
      updateAllGameUIs();
      return;
    }
    const amount = TRANSACT_AMOUNTS[arcPos - 1] || 1;
    const targetId = ts.selectedTarget;
    const senderIdx = uiIndex;
    ts.step = 'idle'; ts.selectedTarget = null; ts.selectedAmount = null;
    gameDispatch({ type: 'ACTION_TRANSACT_INIT', payload: { targetPlayerId: targetId, amount, senderIdx } });
    return;
  }

  // ── Puzzle race answer submission ──
  if (phase === 'PUZZLE_RACE' && player && player.role === 'miner') {
    const chosenAnswerIdx = arcPos - 1;
    gameDispatch({
      type: 'RESOLVE_PUZZLE_RACE',
      payload: { winnerMinerId: player.id, chosenAnswerIdx },
    });
    return;
  }

  // ── Normal TURN actions ──
  if (phase === 'TURN' && gameState.currentTurnPlayerIndex === uiIndex) {
    if (arcPos === 1) {
      // Open TRANSACT target sub-menu
      transactState[uiIndex].step = 'target';
      updateAllGameUIs();
    } else if (arcPos === 2) {
      gameDispatch({ type: 'ACTION_CORRUPT_INIT' });
    } else if (arcPos === 3) {
      gameDispatch({ type: 'ACTION_SECURE' });
    } else if (arcPos === 4) {
      gameDispatch({ type: 'ACTION_WORK_MINT' });
    }
  } else if (phase === '51_ATTACK_VOTE') {
    const attackerIdx = gameState.pendingAction && gameState.pendingAction.attackerIdx;
    if (uiIndex !== attackerIdx && !gameState.pendingAction.votes[player.id]) {
      gameDispatch({ type: 'SUBMIT_ATTACK_VOTE', payload: { voterId: player.id, vote: arcPos === 1 ? 'YES' : 'NO' } });
    }
  } else if (phase === 'UPDATE_VOTE') {
    if (!gameState.pendingAction.votes[player.id]) {
      gameDispatch({ type: 'SUBMIT_UPDATE_VOTE', payload: { voterId: player.id, vote: arcPos === 1 ? 'YES' : 'NO' } });
    }
  } else if (phase === 'END_ROUND' && player.role === 'developer') {
    const card = gameState.drawnCards && gameState.drawnCards[0];
    if (card) {
      gameDispatch({ type: 'DEVELOPER_CHOOSE_UPDATE', payload: { proposedOption: arcPos <= 2 ? card.optionA : card.optionB, title: card.title } });
    }
  }
}

// -------------------------------------------------------
// GAME UI UPDATES
// -------------------------------------------------------
const ROLE_ICONS = { miner: '⛏', whale: '◈', developer: '⌂', validator: '◉' };
const ROLE_COLORS = { miner: '#60a5fa', whale: '#a78bfa', developer: '#34d399', validator: '#fb923c' };

// Returns { labels: string[], offsets: number[] }
function getArcConfig(uiIndex) {
  const phase = gameState.phase;
  const player = gameState.players[uiIndex];
  const ts = transactState[uiIndex];

  if (ts.step === 'target') {
    const targets = getTransactTargets(uiIndex);
    const n = targets.length; // 5 players
    const step = 100 / (n + 1);
    return {
      labels: targets.map(t => t.name.split(' ').join('\n')),
      offsets: targets.map((_, i) => step * (i + 1)),
      count: n
    };
  }
  if (ts.step === 'amount') {
    return {
      labels: ['1 TK', '2 TK', '5 TK', 'CANCEL'],
      offsets: [12, 37, 63, 88],
      count: 4
    };
  }
  if (phase === 'PUZZLE_RACE' && player && player.role === 'miner' && gameState.puzzle) {
    return {
      labels: gameState.puzzle.answers.map(String),
      offsets: [12, 37, 63, 88],
      count: 4
    };
  }
  if (phase === '51_ATTACK_VOTE' || phase === 'UPDATE_VOTE') {
    if (gameState.pendingAction && gameState.pendingAction.votes[player.id]) {
      const v = gameState.pendingAction.votes[player.id];
      return { labels: [`✓${v}`, `✓${v}`], offsets: [25, 75], count: 2 };
    }
    return { labels: ['YES', 'NO'], offsets: [25, 75], count: 2 };
  }
  if (phase === 'END_ROUND') {
    const card = gameState.drawnCards && gameState.drawnCards[0];
    if (card && player.role === 'developer') {
      return { labels: ['OPT A', 'OPT A', 'OPT B', 'OPT B'], offsets: [12, 37, 63, 88], count: 4 };
    }
  }
  return { labels: ['TRANSACT', 'CORRUPT', 'SECURE', 'MINT'], offsets: [12, 37, 63, 88], count: 4 };
}

function updateAllGameUIs() {
  for (let i = 0; i < NUM_UIS; i++) updatePlayerUI(i);
}

function updatePlayerUI(uiIndex) {
  const player = gameState.players[uiIndex];
  const phase = gameState.phase;
  const isMyTurn = gameState.currentTurnPlayerIndex === uiIndex && phase === 'TURN';
  const active = canPlayerAct(uiIndex);
  const ts = transactState[uiIndex];

  // ── Orb elements ──
  const nameEl = document.getElementById(`player-name-${uiIndex}`);
  const balEl = document.getElementById(`player-balance-${uiIndex}`);
  const roleEl = document.getElementById(`player-role-icon-${uiIndex}`);
  const phaseEl = document.getElementById(`phase-label-${uiIndex}`);
  const activeRing = document.getElementById(`active-ring-${uiIndex}`);
  const arcGroup = document.getElementById(`arc-group-${uiIndex}`);

  if (nameEl) nameEl.textContent = player.name.toUpperCase();
  if (balEl) balEl.textContent = `${player.balance} TK`;
  if (roleEl) { roleEl.textContent = ROLE_ICONS[player.role] || ''; roleEl.setAttribute('fill', ROLE_COLORS[player.role] || '#111'); }

  if (phaseEl) {
    // Reset font-size to the template default; PUZZLE_RACE overrides to 26.
    phaseEl.setAttribute('font-size', '13');
    let lbl = '';
    if (ts.step === 'target') {
      lbl = '➤ PICK TARGET';
      phaseEl.setAttribute('fill', '#fabb2a');
    } else if (ts.step === 'amount') {
      const tgt = gameState.players.find(p => p.id === ts.selectedTarget);
      lbl = `→ ${tgt ? tgt.name : '?'} (+2 gas)`;
      phaseEl.setAttribute('fill', '#fabb2a');
    } else if (phase === 'PUZZLE_RACE') {
      // Miners see the equation via the dedicated puzzle-eq element at the
      // front of the UI; the in-orb phase label just stays empty for them.
      lbl = player.role === 'miner' ? '' : '⚡ RACE IN PROGRESS';
      phaseEl.setAttribute('fill', '#888');
    } else if (phase === '51_ATTACK_VOTE') {
      lbl = gameState.pendingAction && gameState.pendingAction.votes[player.id] ? '✓ VOTED' : '⚠ VOTE NOW';
      phaseEl.setAttribute('fill', '#fabb2a');
    } else if (phase === 'UPDATE_VOTE') {
      lbl = gameState.pendingAction && gameState.pendingAction.votes[player.id] ? '✓ VOTED' : '🗳 VOTE UPDATE';
      phaseEl.setAttribute('fill', '#fabb2a');
    } else if (phase === 'END_ROUND' && player.role === 'developer') {
      lbl = '🃏 PICK UPDATE';
      phaseEl.setAttribute('fill', '#34d399');
    } else if (phase === 'GAME_OVER') {
      lbl = '🏆 GAME OVER';
      phaseEl.setAttribute('fill', '#fabb2a');
    } else if (isMyTurn) {
      lbl = '▶ YOUR TURN';
      phaseEl.setAttribute('fill', '#00e676');
    }
    phaseEl.textContent = lbl;
  }

  if (activeRing) activeRing.style.opacity = isMyTurn ? '1' : '0';

  // ── Arc group pop-out ──
  if (arcGroup) {
    if (active) {
      arcGroup.classList.add('arcs-active');
    } else {
      arcGroup.classList.remove('arcs-active');
    }
  }

  // ── Arc wedges (rebuild on count change) + labels ──
  const cfg = getArcConfig(uiIndex);
  renderArcWedges(uiIndex, cfg.count);
  for (let i = 0; i < cfg.count; i++) {
    const tp = document.getElementById(`ltp-${uiIndex}-${i}`);
    if (!tp) continue;
    tp.textContent = cfg.labels[i] || '';
  }

  // ── Puzzle equation (front of miner UI during PUZZLE_RACE) ──
  const eqEl = document.getElementById(`puzzle-eq-${uiIndex}`);
  const spinEl = document.getElementById(`role-spin-outer-${uiIndex}`);
  const showEq = phase === 'PUZZLE_RACE' && player.role === 'miner' && !!gameState.puzzle;
  if (eqEl) {
    eqEl.textContent = showEq ? gameState.puzzle.equation : '';
    eqEl.style.display = showEq ? '' : 'none';
  }
  // Hide the spinning role ring while a miner's equation is shown so the
  // two don't visually collide in that top slice of the SVG.
  if (spinEl) spinEl.style.display = showEq ? 'none' : '';
}

// -------------------------------------------------------
// Initialize 4 UI containers
// -------------------------------------------------------
function initializeUIs() {
  UI.radialMenuContainer.innerHTML = '';
  for (let i = 0; i < NUM_UIS; i++) {
    const div = document.createElement('div');
    div.className = 'radial-menu-instance';
    div.id = `ui-instance-${i}`;
    UI.radialMenuContainer.appendChild(div);
  }
}

// -------------------------------------------------------
// Render radial menu SVG for one instance
// -------------------------------------------------------
function renderRadialMenu(uiIndex) {
  const container = document.getElementById(`ui-instance-${uiIndex}`);
  if (!container) return;
  const player = gameState.players[uiIndex];
  const roleColor = ROLE_COLORS[player.role] || '#111';
  // Repeat role name to fill full-circle circumference (~1696px at r=270)
  const spinText = (`${player.name.toUpperCase()} ✦  `).repeat(9);

  container.innerHTML = `
<svg preserveAspectRatio="xMidYMid meet" style="width:100%;height:100%;max-height:500px;" viewBox="0 0 600 600" fill="none" xmlns="http://www.w3.org/2000/svg">

<!-- Active-player glow ring -->
<circle id="active-ring-${uiIndex}" cx="300" cy="294" r="168"
  fill="none" stroke="#00e676" stroke-width="5" opacity="0"
  style="transition:opacity 0.5s;filter:drop-shadow(0 0 16px #00e676);pointer-events:none;"/>

<!-- Arc wedges -->
<circle class="center-orb-svg" cx="300" cy="294" r="161.5" fill="var(--color-off)"/>

<!-- Arc wedges — built dynamically in renderArcWedges() -->
<g class="arc-group" id="arc-group-${uiIndex}" data-count="0"></g>

<!-- Footprint glyphs (always visible, independent of arc pop-out) -->
<path d="M269.848 236.273C276.565 236.273 281.921 239.371 285.916 245.568C289.91 251.766 291.908 258.779 291.908 266.605C291.908 270.621 291.402 274.568 290.391 278.447C289.38 282.325 288.28 285.703 287.092 288.581L255.382 295.432C253.367 291.953 251.598 287.811 250.074 283.007C248.55 278.202 247.788 272.735 247.788 266.605C247.788 257.915 249.875 250.687 254.05 244.922C258.226 239.156 263.492 236.273 269.848 236.273ZM277.431 324.513C271.753 324.513 267.293 322.424 264.051 318.245C260.809 314.067 259.065 309.025 258.818 303.122L288.079 296.8C288.991 298.504 289.857 300.406 290.678 302.505C291.498 304.606 291.908 306.748 291.908 308.933C291.908 313.395 290.541 317.107 287.809 320.069C285.076 323.032 281.617 324.513 277.431 324.513ZM330.513 263.848C336.869 263.848 342.135 266.731 346.311 272.497C350.486 278.263 352.573 285.491 352.573 294.18C352.573 300.417 351.776 305.955 350.181 310.794C348.587 315.634 346.747 319.846 344.66 323.431L313.163 315.944C312.01 313.066 310.937 309.714 309.943 305.889C308.95 302.064 308.453 298.161 308.453 294.18C308.453 286.354 310.45 279.341 314.445 273.143C318.44 266.946 323.796 263.848 330.513 263.848ZM322.93 352.088C318.744 352.088 315.285 350.607 312.552 347.644C309.819 344.682 308.453 340.97 308.453 336.508C308.453 334.288 308.881 332.111 309.737 329.976C310.592 327.84 311.476 325.902 312.388 324.163L341.458 331.226C341.14 336.918 339.374 341.818 336.16 345.927C332.947 350.034 328.537 352.088 322.93 352.088Z" fill="#111" style="pointer-events:none;"/>

<!-- Player info in orb (always visible) -->
<text id="player-role-icon-${uiIndex}" x="300" y="252" font-family="Outfit,sans-serif" font-weight="900" font-size="28" fill="${roleColor}" text-anchor="middle" style="pointer-events:none;">${ROLE_ICONS[player.role] || ''}</text>
<text id="player-name-${uiIndex}" x="300" y="283" font-family="Outfit,sans-serif" font-weight="700" font-size="14" fill="#333" text-anchor="middle" letter-spacing="2" style="pointer-events:none;">${player.name.toUpperCase()}</text>
<text id="player-balance-${uiIndex}" x="300" y="320" font-family="Outfit,sans-serif" font-weight="900" font-size="30" fill="#b8860b" text-anchor="middle" style="pointer-events:none;">${player.balance} TK</text>
<text id="phase-label-${uiIndex}" x="300" y="345" font-family="Outfit,sans-serif" font-weight="700" font-size="13" fill="#333" text-anchor="middle" style="pointer-events:none;"></text>

<!-- Continuously rotating role text ring (rotate transform = seamless loop) -->
<text id="role-spin-outer-${uiIndex}" font-family="Outfit,sans-serif" font-weight="700" font-size="30" fill="${roleColor}" opacity="0.45" letter-spacing="4" style="pointer-events:none;">
  <animateTransform attributeName="transform" type="rotate" from="0 300 294" to="360 300 294" dur="24s" repeatCount="indefinite"/>
  <textPath id="role-spin-${uiIndex}" href="#role-spin-path-${uiIndex}" startOffset="0%" side="right">${spinText}</textPath>
</text>

<!-- Puzzle equation — sits above the arcs in SVG space so after the parent's
     180° rotation it lands at the BOTTOM of the displayed UI (in front of
     the miner), intentionally upside-down in that orientation. Shown only
     during PUZZLE_RACE for miners. -->
<text id="puzzle-eq-${uiIndex}"
  x="300" y="42" text-anchor="middle" dominant-baseline="middle"
  font-family="Outfit,sans-serif" font-weight="800" font-size="50"
  fill="#00e676" stroke="#000" stroke-width="8" paint-order="stroke fill"
  style="display:none;pointer-events:none;filter:drop-shadow(0 0 20px rgba(0,230,118,0.75));"></text>
<text id="puzzle-countdown-${uiIndex}"
  x="300" y="100" text-anchor="middle" dominant-baseline="middle"
  font-family="Outfit,sans-serif" font-weight="700" font-size="26"
  fill="#fabb2a" stroke="#000" stroke-width="5" paint-order="stroke fill"
  style="display:none;pointer-events:none;"></text>

<defs>
  <!-- Label ring arc -->
  <path id="label-ring-${uiIndex}" d="M 75 294 A 225 225 0 0 1 525 294"/>
  <!-- Full circle for rotating role text (r=270, full 360°) -->
  <path id="role-spin-path-${uiIndex}" d="M 300 24 A 270 270 0 1 1 299.999 24"/>
</defs>

<!-- Arc cursor dot (starts hidden; shown only when a ≥ 1) -->
<circle id="cursor-dot-${uiIndex}" cx="-1000" cy="-1000" r="0" fill="#fabb2a"
  style="transition:cx 0.1s linear,cy 0.1s linear;pointer-events:none;filter:drop-shadow(0 0 10px rgba(250,187,42,0.8));display:none;visibility:hidden;opacity:0;"/>

<!-- Dwell progress ring -->
<circle id="dwell-ring-${uiIndex}" cx="-100" cy="-100" r="20"
  fill="none" stroke="#fabb2a" stroke-width="3"
  stroke-dasharray="0 125.66" stroke-linecap="round" opacity="0"
  style="pointer-events:none;transition:opacity 0.2s;"/>

</svg>`;

  applyCursorLayout(uiIndex);
  updatePlayerUI(uiIndex);
}

// -------------------------------------------------------
// Dynamic arc wedges — rebuilt on count change
// -------------------------------------------------------
function renderArcWedges(uiIndex, count) {
  const group = document.getElementById(`arc-group-${uiIndex}`);
  if (!group) return false;
  if (parseInt(group.dataset.count || '0', 10) === count) return false;

  const svg = group.ownerSVGElement;
  const defs = svg.querySelector('defs');

  // Clear old wedges + their clip-path defs
  group.innerHTML = '';
  defs.querySelectorAll(`[data-clip-for="${uiIndex}"]`).forEach(n => n.remove());
  group.dataset.count = String(count);

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const wedges = computeWedgeAngles(count);

  wedges.forEach((w, i) => {
    const d = buildArcPath(w.start, w.end);
    const arcIndex = i + 1;

    // Base wedge
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', 'arc-opt');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'white');
    path.setAttribute('stroke', 'white');
    path.dataset.idx = String(arcIndex);
    path.style.cursor = 'pointer';
    group.appendChild(path);

    // Green fill overlay whose path is rebuilt along the arc shape (start → end)
    // as the dwell/hover progress grows. Start empty (invisible).
    const fillPath = document.createElementNS(SVG_NS, 'path');
    fillPath.setAttribute('id', `fill-${uiIndex}-${i}`);
    fillPath.setAttribute('d', '');
    fillPath.dataset.startAngle = String(w.start);
    fillPath.dataset.endAngle = String(w.end);
    fillPath.style.fill = 'var(--color-g)';
    fillPath.style.pointerEvents = 'none';
    group.appendChild(fillPath);

    // Mouse-hover selection: animate the fill along the arc over DWELL_MS.
    let hoverTimer, hoverRaf;
    path.addEventListener('mouseenter', () => {
      const t0 = performance.now();
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / DWELL_MS);
        fillPath.setAttribute('d', buildArcPath(w.start, w.start + (w.end - w.start) * p));
        if (p < 1) hoverRaf = requestAnimationFrame(tick);
      };
      hoverRaf = requestAnimationFrame(tick);
      hoverTimer = setTimeout(() => onArcSelected(uiIndex, arcIndex), DWELL_MS);
    });
    path.addEventListener('mouseleave', () => {
      clearTimeout(hoverTimer);
      cancelAnimationFrame(hoverRaf);
      fillPath.setAttribute('d', '');
    });

    // Label (textPath on the label-ring)
    const labelText = document.createElementNS(SVG_NS, 'text');
    labelText.setAttribute('font-family', 'Outfit,sans-serif');
    labelText.setAttribute('font-weight', '800');
    labelText.setAttribute('font-size', count > 5 ? '16' : '20');
    labelText.setAttribute('fill', 'black');
    labelText.style.pointerEvents = 'none';

    const tp = document.createElementNS(SVG_NS, 'textPath');
    tp.setAttribute('id', `ltp-${uiIndex}-${i}`);
    tp.setAttribute('href', `#label-ring-${uiIndex}`);
    tp.setAttribute('startOffset', midDegToLabelOffsetPct(w.mid).toFixed(2) + '%');
    tp.setAttribute('text-anchor', 'middle');
    tp.setAttribute('side', 'right');
    tp.textContent = '';
    labelText.appendChild(tp);
    group.appendChild(labelText);
  });

  return true;
}

// -------------------------------------------------------
// Apply layout transform
// -------------------------------------------------------
function applyUILayout(uiIndex) {
  const container = document.getElementById(`ui-instance-${uiIndex}`);
  if (!container) return;
  const inPreGame = gameState.phase === 'PRE_GAME';
  const tutorialOverride = inPreGame && tutorialForceVisible[uiIndex];
  if (!uiSettings[uiIndex].active || (inPreGame && !tutorialOverride)) {
    container.style.display = 'none';
    drawConnectionLines();
    return;
  }
  container.style.display = 'flex';
  container.style.transform =
    `translate(${uiSettings[uiIndex].x * 50}vw, ${uiSettings[uiIndex].y * -50}vh) scale(${uiGlobalScale.x}, ${uiGlobalScale.y}) rotate(180deg)`;
}

// -------------------------------------------------------
// Apply arc cursor
// -------------------------------------------------------
function applyCursorLayout(uiIndex) {
  const dot = document.getElementById(`cursor-dot-${uiIndex}`);
  if (!dot) return;
  const ring = document.getElementById(`dwell-ring-${uiIndex}`);
  const a = uiSettings[uiIndex].a;
  // a < 1 (or NaN/undefined/0) → inactive: hide the yellow dot entirely.
  // We use multiple hide mechanisms for bulletproof invisibility across browsers:
  // display:none, visibility:hidden, opacity:0, r=0, and off-screen position.
  if (!(a >= 1)) {
    dot.style.display = 'none';
    dot.style.visibility = 'hidden';
    dot.style.opacity = '0';
    dot.setAttribute('r', '0');
    dot.setAttribute('cx', '-1000');
    dot.setAttribute('cy', '-1000');
    if (ring) {
      ring.style.opacity = '0';
      ring.style.visibility = 'hidden';
      ring.setAttribute('stroke-dasharray', '0 9999');
    }
    handleDwell(uiIndex, a);
    return;
  }
  dot.style.display = '';
  dot.style.visibility = '';
  dot.style.opacity = '';
  dot.setAttribute('r', '14');
  if (ring) ring.style.visibility = '';
  const A = Math.min(4, Math.max(1, a));
  const angleDeg = -160 + (A - 1) * (140 / 3);
  const rad = angleDeg * Math.PI / 180;
  dot.setAttribute('cx', 300 + Math.cos(rad) * 220);
  dot.setAttribute('cy', 294 + Math.sin(rad) * 220);
  const progress = dwellState[uiIndex].startMs
    ? Math.min(1, (Date.now() - dwellState[uiIndex].startMs) / DWELL_MS) : 0;
  updateDwellRing(uiIndex, progress);
  handleDwell(uiIndex, a);
  checkRaceMove(uiIndex, A);
}

// -------------------------------------------------------
// Connection lines
// -------------------------------------------------------
function getUIScreenPos(i) {
  return {
    x: window.innerWidth / 2 + uiSettings[i].x * 0.5 * window.innerWidth,
    y: window.innerHeight / 2 + uiSettings[i].y * -0.5 * window.innerHeight,
  };
}

function drawConnectionLines() {
  const svg = UI.connectionLines;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  if (gameState.phase === 'PRE_GAME') return; // Hide lines during intro

  for (let a = 0; a < NUM_UIS; a++) {
    if (!uiSettings[a].active) continue;
    for (let b = a + 1; b < NUM_UIS; b++) {
      if (!uiSettings[b].active) continue;
      const pa = getUIScreenPos(a), pb = getUIScreenPos(b);
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute('x1', pa.x); line.setAttribute('y1', pa.y);
      line.setAttribute('x2', pb.x); line.setAttribute('y2', pb.y);
      line.setAttribute('stroke', '#e1ff00ff');
      line.setAttribute('stroke-width', '5');
      line.setAttribute('stroke-opacity', '0.8');
      svg.appendChild(line);
    }
  }
}

// -------------------------------------------------------
// Token transfer animation layer
// -------------------------------------------------------
const tokenLayer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
tokenLayer.id = 'token-anim-layer';
Object.assign(tokenLayer.style, {
  position: 'absolute', top: '0', left: '0',
  width: '100%', height: '100%',
  pointerEvents: 'none', zIndex: '2',
});
UI.visArea.appendChild(tokenLayer);

function animateToken(fromIdx, toIdx, amount, color, delay = 0, duration = 2600) {
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
  if (!uiSettings[fromIdx].active || !uiSettings[toIdx].active) return;
  setTimeout(() => {
    const from = getUIScreenPos(fromIdx);
    const to = getUIScreenPos(toIdx);
    const SVG_NS = "http://www.w3.org/2000/svg";

    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute('opacity', '0');

    const glow = document.createElementNS(SVG_NS, "circle");
    glow.setAttribute('r', '22');
    glow.setAttribute('fill', color);
    glow.setAttribute('opacity', '0.35');
    glow.style.filter = `drop-shadow(0 0 20px ${color})`;

    const bead = document.createElementNS(SVG_NS, "circle");
    bead.setAttribute('r', '11');
    bead.setAttribute('fill', color);
    bead.setAttribute('stroke', '#fff');
    bead.setAttribute('stroke-width', '2');
    bead.style.filter = `drop-shadow(0 0 14px ${color})`;

    const txt = document.createElementNS(SVG_NS, "text");
    txt.setAttribute('text-anchor', 'middle');
    txt.setAttribute('y', '-20');
    txt.setAttribute('font-family', 'Outfit, sans-serif');
    txt.setAttribute('font-weight', '900');
    txt.setAttribute('font-size', '16');
    txt.setAttribute('fill', '#fff');
    // 180° rotation around the bead center so letter tops point screen-bottom,
    // matching the rest of the canvas orientation.
    txt.setAttribute('transform', 'rotate(180)');
    txt.style.filter = `drop-shadow(0 0 6px ${color})`;
    txt.textContent = `${amount} TK`;

    g.appendChild(glow); g.appendChild(bead); g.appendChild(txt);
    tokenLayer.appendChild(g);

    const start = performance.now();
    function tick(now) {
      const raw = Math.min(1, (now - start) / duration);
      const t = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      let op = 1;
      if (raw < 0.12) op = raw / 0.12;
      else if (raw > 0.88) op = (1 - raw) / 0.12;
      g.setAttribute('opacity', op);
      g.setAttribute('transform', `translate(${x}, ${y})`);
      if (raw < 1) requestAnimationFrame(tick);
      else { g.remove(); triggerArrivalBurst(to.x, to.y, color); triggerReceiverPulse(toIdx); }
    }
    requestAnimationFrame(tick);
  }, delay);
}

function triggerArrivalBurst(x, y, color) {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const burst = document.createElementNS(SVG_NS, "circle");
  burst.setAttribute('cx', x); burst.setAttribute('cy', y);
  burst.setAttribute('r', '8');
  burst.setAttribute('fill', 'none');
  burst.setAttribute('stroke', color);
  burst.setAttribute('stroke-width', '3');
  burst.style.filter = `drop-shadow(0 0 16px ${color})`;
  tokenLayer.appendChild(burst);
  const start = performance.now();
  const dur = 500;
  function step(now) {
    const t = Math.min(1, (now - start) / dur);
    burst.setAttribute('r', 8 + t * 44);
    burst.setAttribute('opacity', 1 - t);
    if (t < 1) requestAnimationFrame(step); else burst.remove();
  }
  requestAnimationFrame(step);
}

function triggerReceiverPulse(uiIndex) {
  const bal = document.getElementById(`player-balance-${uiIndex}`);
  if (!bal) return;
  bal.style.filter = 'drop-shadow(0 0 20px #fabb2a)';
  bal.setAttribute('font-size', '38');
  setTimeout(() => {
    bal.setAttribute('font-size', '30');
    bal.style.filter = '';
  }, 450);
}

function animateTransaction(senderIdx, targetIdx, winnerIdx, amount, fee) {
  animateToken(senderIdx, targetIdx, amount, '#fabb2a', 0);
  animateToken(senderIdx, winnerIdx, fee, '#60a5fa', 400);
}

// -------------------------------------------------------
// Boot
// -------------------------------------------------------
initializeUIs();
for (let i = 0; i < NUM_UIS; i++) { renderRadialMenu(i); applyUILayout(i); }
drawConnectionLines();
handlePhaseTransitions();
broadcastGameState();
window.addEventListener('resize', drawConnectionLines);

document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'p') {
    window.open('dev.html', 'DevPanel', 'width=980,height=760,menubar=no,toolbar=no,location=no,status=no');
  }
});

// -------------------------------------------------------
// WebSocket / TouchDesigner
// -------------------------------------------------------
function updateConnectionState(state) {
  bc.postMessage({ type: 'connection_state', state, label: { disconnected: 'Disconnected', connecting: 'Connecting...', connected: 'Connected (TD)' }[state] || state });
}

function processMessage(data) {
  try {
    let parsed; try { parsed = JSON.parse(data); } catch (_) { }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      let anyChanged = false;
      for (let i = 0; i < NUM_UIS; i++) {
        const ti = i + 1; let changed = false;
        if (`x${ti}` in parsed) { uiSettings[i].x = parseFloat(parsed[`x${ti}`]); changed = true; }
        if (`y${ti}` in parsed) { uiSettings[i].y = parseFloat(parsed[`y${ti}`]); changed = true; }
        if (`a${ti}` in parsed) { uiSettings[i].a = parseFloat(parsed[`a${ti}`]); applyCursorLayout(i); }
        if (`h${ti}` in parsed) { uiSettings[i].h = parseFloat(parsed[`h${ti}`]); }
        if (changed) { applyUILayout(i); anyChanged = true; }
      }
      if (anyChanged) drawConnectionLines();
      checkHandsRaised();
      bc.postMessage({ type: 'settings_update', settings: uiSettings });
      if (window.tdRepel) window.tdRepel.updateData(parsed);
    }
  } catch (err) { console.warn('processMessage error:', err); }
}

function connectWebSocket(url) {
  if (!url) url = document.getElementById('ws-url-hidden').value.trim();
  if (!url) return;
  if (socket) socket.close();
  updateConnectionState('connecting');
  socket = new WebSocket(url);
  socket.addEventListener('open', () => updateConnectionState('connected'));
  socket.addEventListener('message', (e) => processMessage(e.data));
  socket.addEventListener('close', () => updateConnectionState('disconnected'));
  socket.addEventListener('error', () => updateConnectionState('disconnected'));
}

connectWebSocket();

// -------------------------------------------------------
// Pre-Game Intro Logic
// -------------------------------------------------------
let handHoldStartMs = Array(NUM_UIS).fill(null);
let playerConfirmed = Array(NUM_UIS).fill(false);
let introTriggered = false;
let introStartTimer = null;   // setTimeout handle for the 5s delay before narration

function checkHandsRaised() {
  if (gameState.phase !== 'PRE_GAME') return;
  if (introTriggered) return;

  let confirmCount = 0;
  let presentCount = 0;

  for (let i = 0; i < NUM_UIS; i++) {
    if (!uiSettings[i].active) continue;
    if (!isPresent(i)) {
      // Player hasn't walked onto the canvas yet — don't count or confirm them.
      handHoldStartMs[i] = null;
      continue;
    }
    presentCount++;

    if (playerConfirmed[i]) {
      confirmCount++;
      continue;
    }
    const h = uiSettings[i].h;
    if (h >= 1) {
      if (!handHoldStartMs[i]) handHoldStartMs[i] = Date.now();
      else if (Date.now() - handHoldStartMs[i] >= 2000) {
        playerConfirmed[i] = true;
        confirmCount++;
        // Play a confirm chirp the moment the green ring completes.
        if (window.sfx && typeof window.sfx.select === 'function') window.sfx.select();
      }
    } else {
      handHoldStartMs[i] = null;
    }
  }

  // Intro starts 5 seconds after the 4th present player has confirmed.
  // The delay gives the final player a beat to lower their hand and look up.
  const required = Math.min(presentCount, 4);
  if (required > 0 && confirmCount >= required && !introTriggered) {
    introTriggered = true;
    introStartTimer = setTimeout(() => {
      introStartTimer = null;
      playIntroSequence();
    }, 5000);
  }
}

// A player is "on the canvas" once TD has sent a real position for them.
// Default init is (0,0) which we treat as "not yet present"; values outside
// [-1.1, 1.1] are sentinels TD may use to signal an absent player.
function isPresent(i) {
  const u = uiSettings[i];
  if (!u) return false;
  if (u.x === 0 && u.y === 0) return false;
  return Math.abs(u.x) <= 1.1 && Math.abs(u.y) <= 1.1;
}

function renderPreGameLoop() {
  const svg = document.getElementById('pre-game-layer');
  if (!svg) return;
  let html = '';

  const cols = 8, rows = 5;
  const w = window.innerWidth, h = window.innerHeight;
  const inPreGame = gameState.phase === 'PRE_GAME';

  // Grid visibility:
  //   - PRE_GAME, waiting for players:   yes (with ENTER text overlaid)
  //   - PRE_GAME, intro sequence active: no (cleared for matrix/plexus visuals)
  //   - Any game phase after PRE_GAME:   yes (grid only, no text or circles)
  const showGrid = !inPreGame || (!connectingYellowNodes && !introTriggered);
  if (showGrid) {
    for (let i = 1; i < cols; i++) {
      const x = i * (w / cols);
      html += `<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="rgba(255,255,255,0.8)" stroke-width="2" />`;
    }
    for (let i = 1; i < rows; i++) {
      const y = i * (h / rows);
      html += `<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="rgba(255,255,255,0.8)" stroke-width="2" />`;
    }
  }

  // ENTER THE CANVAS text only during PRE_GAME while we're still waiting.
  if (inPreGame && !connectingYellowNodes && !introTriggered) {
    // "ENTER THE CANVAS" on all 4 edges. Each is rotated an extra 180° from
    // its original outward-facing orientation so the whole frame matches the
    // bottom-facing canvas convention (same as the radial UI's 180° flip).
    const etcStyle = `text-anchor="middle" fill="white" font-size="24" font-family="Outfit,sans-serif" font-weight="800"`;
    html += `<text x="${w / 2}" y="40"         ${etcStyle} transform="rotate(180 ${w / 2} 40)">ENTER THE CANVAS</text>`;
    html += `<text x="${w / 2}" y="${h - 20}"  ${etcStyle} transform="rotate(0 ${w / 2} ${h - 20})">ENTER THE CANVAS</text>`;
    html += `<text x="40"       y="${h / 2}"   ${etcStyle} transform="rotate(90 40 ${h / 2})">ENTER THE CANVAS</text>`;
    html += `<text x="${w - 40}" y="${h / 2}"  ${etcStyle} transform="rotate(-90 ${w - 40} ${h / 2})">ENTER THE CANVAS</text>`;
  }

  // Player circles, prompts, and yellow-node intro visuals only during PRE_GAME.
  if (inPreGame) for (let i = 0; i < NUM_UIS; i++) {
    if (!uiSettings[i].active) continue;
    const pos = getUIScreenPos(i);

    if (connectingYellowNodes) {
      html += `<circle cx="${pos.x}" cy="${pos.y}" r="15" fill="#fabb2a" filter="drop-shadow(0 0 10px #fabb2a)" transform="translate(${pos.x}, ${pos.y}) scale(${circleGlobalScale.x}, ${circleGlobalScale.y}) translate(${-pos.x}, ${-pos.y})" />`;
    } else if (introTriggered) {
      // Intro is running but we're before the "trust" beat — circles and their
      // green confirmation rings should already be off the canvas.
      continue;
    } else if (isPresent(i)) {
      // Only draw the circle once TD has sent a real position for this player.
      let innerHtml = `<circle cx="0" cy="0" r="30" fill="white" />`;
      if (playerConfirmed[i]) {
        innerHtml += `<circle cx="0" cy="0" r="40" fill="none" stroke="#00e676" stroke-width="6" />`;
      } else if (handHoldStartMs[i]) {
        let progress = Math.min(1, (Date.now() - handHoldStartMs[i]) / 2000);
        const circ = 2 * Math.PI * 40;
        innerHtml += `<circle cx="0" cy="0" r="40" fill="none" stroke="#00e676" stroke-width="6" stroke-dasharray="${progress * circ} ${circ}" transform="rotate(-90)" />`;
      }
      html += `<g transform="translate(${pos.x}, ${pos.y}) scale(${circleGlobalScale.x}, ${circleGlobalScale.y})">${innerHtml}</g>`;

      // Prompt in front of the player (below the circle on screen = in front
      // of them given viewer orientation). Rotated 180° to match the canvas
      // convention. Hidden once they've confirmed.
      if (!playerConfirmed[i]) {
        const px = pos.x, py = pos.y + 70;
        if (handHoldStartMs[i]) {
          html += `<text x="${px}" y="${py}" text-anchor="middle" fill="white" font-size="18" font-family="Outfit,sans-serif" font-weight="700" letter-spacing="2" transform="rotate(180 ${px} ${py})" filter="drop-shadow(0 0 8px rgba(0,0,0,0.9))">HOLD...</text>`;
        } else {
          // Two-line prompt: first tspan sits at py (visually farther from the
          // viewer after rotation = read first); second tspan sits above on
          // screen (near viewer = read second). dy="-22" post-rotation = above.
          html += `<text x="${px}" y="${py}" text-anchor="middle" fill="white" font-size="16" font-family="Outfit,sans-serif" font-weight="700" letter-spacing="1.5" transform="rotate(180 ${px} ${py})" filter="drop-shadow(0 0 8px rgba(0,0,0,0.9))"><tspan x="${px}" dy="0">RAISE YOUR RIGHT HAND</tspan><tspan x="${px}" dy="22">TO CONFIRM YOU'RE A HUMAN</tspan></text>`;
        }
      }
    }
  }

  if (inPreGame && connectingYellowNodes) {
    for (const conn of yellowNodeConnections) {
      const p1 = getUIScreenPos(conn.from);
      const p2 = getUIScreenPos(conn.to);
      html += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="#fabb2a" stroke-width="4" stroke-opacity="0.8" />`;
    }
  }

  svg.innerHTML = html;
  requestAnimationFrame(renderPreGameLoop);
}

renderPreGameLoop();

// -------------------------------------------------------
// Narrator bootstrap: "Tap to begin" overlay unlocks audio and fires intro.
// Browsers block speechSynthesis until a user gesture, so we require a tap.
// -------------------------------------------------------
(function bootNarrator() {
  if (!window.voice) return;
  const overlay = document.createElement('div');
  overlay.id = 'narrator-gate';
  Object.assign(overlay.style, {
    position: 'fixed', inset: '0', zIndex: '100000',
    background: 'rgba(0,0,0,0.92)', color: '#fff',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    flexDirection: 'column', gap: '18px',
    font: '400 16px/1.5 Outfit, sans-serif', textAlign: 'center',
    cursor: 'pointer', padding: '32px', userSelect: 'none',
  });
  // Inner wrapper is rotated 180° so the overlay matches the canvas
  // convention (viewers at screen-bottom reading upside-down-on-screen text).
  overlay.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;gap:18px;transform:rotate(180deg);">
      <div style="font-size:48px;font-weight:800;letter-spacing:6px;">FORK</div>
      <div style="font-size:20px;opacity:0.8;">Rules without Rulers</div>
      <div style="margin-top:28px;font-size:18px;opacity:0.6;">tap anywhere to begin</div>
      <div style="margin-top:40px;font-size:12px;opacity:0.4;">press M to mute · press K for keystone calibration</div>
    </div>
  `;
  document.body.appendChild(overlay);

  const dismiss = () => {
    overlay.style.transition = 'opacity 0.4s ease';
    overlay.style.opacity = '0';
    setTimeout(() => overlay.remove(), 450);
    // Tap only unlocks the audio API (via voice.js's own document click
    // listener) — it must NOT speak. The intro narration fires exclusively
    // from playIntroSequence(), which is gated on 4 hand-raise confirmations.
  };
  overlay.addEventListener('click', dismiss, { once: true });
  overlay.addEventListener('keydown', dismiss, { once: true });
})();
