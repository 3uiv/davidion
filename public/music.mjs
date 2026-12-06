// Davidion background music.
// The track starts during the DDPR start-up animation (when the light wave begins to run over the letters),
// then keeps playing as background music until the track ends (it plays once, no loop). The note button in the top-right appears once the animation ends
// and mutes / unmutes the music independently of the sound-effects mute button.
const SRC = '/assets/intro-music.mp3';
const CUE_MS = 3500;      // moment in the start-up animation where the music begins
const VOLUME = .5;        // the track is mastered loud; this keeps it under the game's sound effects

const $ = id => document.getElementById(id);
const btn = $('music-btn');
if (btn) {
  try { localStorage.removeItem('ok:music'); } catch { /* clears the saved mute from the first version */ }

  const audio = new Audio();
  audio.loop = false;                    // plays through once per launch, then stops
  audio.preload = 'auto';
  audio.src = SRC;                       // starts buffering during the animation so it is ready at the cue
  audio.volume = 0;

  let muted = false, blocked = false, playing = false, finished = false, ramp = 0, retriedAsBlob = false;

  const icon = () => {
    const off = muted || blocked;   // blocked = the browser has not let the music start yet, so show it as off
    btn.setAttribute('aria-pressed', String(off));
    btn.setAttribute('aria-label', off ? 'Turn music on' : 'Turn music off');
    const note = '<path d="M9 1h2v11H9z"/><path d="M11 1h2v1h1v1h1v3h-1V5h-1V4h-2z"/><path d="M5 9h4v1h1v4H9v1H5v-1H4v-4h1z"/>';
    btn.innerHTML = `<svg viewBox="0 0 20 16" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${off ? `<g opacity=".45">${note}</g><path d="m3 14 14-12" stroke="currentColor" stroke-width="1.6"/>` : note}</svg>`;
  };

  // Smooth volume change (iOS ignores audio.volume, there the mute flag below does the work instantly).
  const fadeTo = (target, ms, done) => {
    cancelAnimationFrame(ramp);
    const from = audio.volume, t0 = performance.now();
    const step = t => {
      const p = Math.min(1, (t - t0) / ms);
      try { audio.volume = from + (target - from) * p; } catch { /* read-only on some browsers */ }
      if (p < 1) ramp = requestAnimationFrame(step); else done?.();
    };
    ramp = requestAnimationFrame(step);
  };
  const applyMute = () => {
    if (muted) fadeTo(0, 250, () => { audio.muted = true; });
    else { audio.muted = false; fadeTo(VOLUME, 600); }
  };

  // Browsers block sound until the visitor has interacted with the page. If that happens at the cue,
  // the music starts from the beginning on the first click / key press instead.
  const unlock = e => { if (btn.contains(e.target)) return; void attempt(true); };   // the note button handles its own click
  const listen = () => { addEventListener('pointerdown', unlock, true); addEventListener('keydown', unlock, true); };
  const unlisten = () => { removeEventListener('pointerdown', unlock, true); removeEventListener('keydown', unlock, true); };

  async function attempt(fromStart) {
    if (playing || document.hidden) return;
    audio.muted = muted;
    try {
      if (fromStart) audio.currentTime = 0;
      await audio.play();
      playing = true;
      blocked = false;
      icon();
      unlisten();
      fadeTo(muted ? 0 : VOLUME, 1800);
    } catch (e) {
      if (e?.name === 'NotSupportedError' && !retriedAsBlob) return void asBlob();
      blocked = true;
      icon();
      listen();
    }
  }
  // Fallback for hosts that cannot serve byte ranges (some browsers need them for <audio>).
  async function asBlob() {
    retriedAsBlob = true;
    try {
      const response = await fetch(SRC);
      audio.src = URL.createObjectURL(await response.blob());
      await attempt(false);
    } catch { /* the game stays fully playable without music */ }
  }
  audio.addEventListener('ended', () => { finished = true; });
  audio.addEventListener('error', () => { if (!retriedAsBlob) void asBlob(); });

  btn.addEventListener('click', () => {
    if (!playing) { muted = false; void attempt(true); return; }   // music not running yet: the button starts it, never mutes it
    muted = !muted;
    icon();
    applyMute();
  });

  document.addEventListener('visibilitychange', () => {
    if (!playing || finished) return;
    if (document.hidden) audio.pause();
    else audio.play().then(() => { try { audio.volume = muted ? 0 : VOLUME; } catch {} }).catch(() => {});
  });

  // ---- tie the music to the start-up animation ----
  const intro = $('studio-intro');
  let revealed = false;
  const reveal = () => { if (revealed) return; revealed = true; btn.hidden = false; };
  const begin = () => void attempt(false);

  icon();
  if (!intro) { reveal(); begin(); }
  else {
    // Skipping the intro (a click) counts as the user gesture, so music starts right away from there.
    new MutationObserver(() => { if (intro.classList.contains('si-skipped')) begin(); }).observe(intro, { attributes: true, attributeFilter: ['class'] });
    // The button appears the moment the animation is gone; music starts then if it has not already.
    const gone = new MutationObserver(() => { if (!document.getElementById('studio-intro')) { gone.disconnect(); reveal(); begin(); } });
    gone.observe(document.body, { childList: true });
    // The cue: follow the intro's own clock so the music lines up with what is on screen.
    const clock = intro.getAnimations().find(a => a.animationName === 'si-out');
    const watch = () => {
      if (playing || !document.getElementById('studio-intro')) return;
      if (!clock || clock.currentTime >= CUE_MS) return begin();
      requestAnimationFrame(watch);
    };
    if (clock) requestAnimationFrame(watch); else setTimeout(begin, CUE_MS);
  }
}
