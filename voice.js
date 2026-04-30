// -------------------------------------------------------
// NARRATOR — ElevenLabs TTS for FORK, with Web Speech fallback.
//
// The API key is NOT checked into the repo (public keys get auto-revoked by
// scrapers within minutes). Paste it once in DevTools:
//   voice.setKey('sk_...')
// It persists in localStorage across reloads. Optional custom voice:
//   voice.setVoiceId('<11labs voice id>')
//
// Public API (window.voice) — same as before:
//   voice.speak(text)        queue an utterance
//   voice.say(text)          alias of speak
//   voice.stop()             cancel everything in queue
//   voice.toggleMute()       persist mute across reloads
//   voice.setEnabled(bool)   enable / disable TTS
//   voice.setKey(str)        set / clear the ElevenLabs API key
//   voice.setVoiceId(str)    switch voice (default: Rachel)
//   voice.enabled            whether TTS is currently on
//   voice.muted              current mute state
//   voice.hasKey             true if an ElevenLabs key is configured
//   voice.onUnlock(cb)       callback for first user-gesture unlock
// -------------------------------------------------------
(function () {

  const DEFAULT_VOICE_ID = '21m00Tcm4TlvDq8ikWAM'; // Rachel (female, EN)
  const MODEL_ID = 'eleven_multilingual_v2';

  let apiKey = localStorage.getItem('elevenlabs_key') || '';
  let voiceId = localStorage.getItem('elevenlabs_voice_id') || DEFAULT_VOICE_ID;
  let muted = localStorage.getItem('voice_muted') === '1';
  let ttsEnabled = localStorage.getItem('tts_enabled') === '1';
  let unlocked = false;
  let pendingIntro = null;
  const unlockCallbacks = [];

  const queue = [];
  let playing = false;
  // Bumped every time stop() is called. Every speak attempt captures a gen
  // on entry and bails if currentGen has moved on — prevents a mid-flight
  // fetch or audio playback from continuing after stop().
  let currentGen = 0;
  let currentAudio = null;
  let currentAbort = null;

  // ── ElevenLabs request ───────────────────────────────────
  async function fetchTTS(text, signal) {
    if (!apiKey) throw new Error('no-key');
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        'Accept': 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: MODEL_ID,
        voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.2, use_speaker_boost: true },
      }),
      signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`eleven-${res.status}: ${body.slice(0, 200)}`);
    }
    return await res.blob();
  }

  // ── Web Speech fallback (used when no key / fetch fails) ─
  function webSpeechSpeak(text, myGen) {
    return new Promise((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth) { resolve(); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.0; u.pitch = 1.0; u.volume = 1.0;
      const voices = synth.getVoices();
      const hints = ['samantha','karen','moira','tessa','victoria','fiona',
                     'zira','hazel','susan','catherine','google us english','female'];
      const en = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith('en'));
      for (const h of hints) {
        const m = en.find(v => v.name.toLowerCase().includes(h));
        if (m) { u.voice = m; break; }
      }
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearInterval(watchdog);
        resolve();
      };
      u.onend = finish;
      u.onerror = finish;
      // Cancel + resolve if stop() fires mid-speech, and keep Chrome's ~15s
      // pause bug from silencing long utterances by tick-toggling pause/resume.
      let lastTick = Date.now();
      const watchdog = setInterval(() => {
        if (myGen !== currentGen) {
          try { synth.cancel(); } catch (_) {}
          finish();
          return;
        }
        if (synth.speaking && !synth.paused && Date.now() - lastTick > 8000) {
          try { synth.pause(); synth.resume(); } catch (_) {}
          lastTick = Date.now();
        }
      }, 250);
      try { synth.speak(u); } catch (_) { finish(); }
    });
  }

  // Split long text into sentence-sized chunks. ElevenLabs handles long input
  // fine, but shorter chunks give faster time-to-first-audio and make stop()
  // feel more responsive.
  function splitSentences(text) {
    return text.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) || [text];
  }

  function speakChunk(text, myGen) {
    return new Promise(async (resolve) => {
      if (muted || !ttsEnabled || myGen !== currentGen) { resolve(); return; }

      // No key → fallback straight to Web Speech.
      if (!apiKey) { await webSpeechSpeak(text, myGen); resolve(); return; }

      currentAbort = new AbortController();
      try {
        const blob = await fetchTTS(text, currentAbort.signal);
        if (myGen !== currentGen) { resolve(); return; }
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        currentAudio = audio;
        const done = () => {
          URL.revokeObjectURL(url);
          if (currentAudio === audio) currentAudio = null;
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        try { await audio.play(); }
        catch (_) { done(); }
      } catch (e) {
        if (e && e.name === 'AbortError') { resolve(); return; }
        console.warn('[voice] ElevenLabs failed, falling back to Web Speech:', e && e.message);
        if (myGen === currentGen && !muted && ttsEnabled) {
          await webSpeechSpeak(text, myGen);
        }
        resolve();
      } finally {
        currentAbort = null;
      }
    });
  }

  async function runQueue() {
    if (playing || queue.length === 0) return;
    playing = true;
    const myGen = ++currentGen;
    const { text, resolve } = queue.shift();
    try {
      const chunks = splitSentences(String(text));
      for (const c of chunks) {
        if (muted || !ttsEnabled || myGen !== currentGen) break;
        await speakChunk(c.trim(), myGen);
      }
    } finally {
      resolve();
      if (myGen === currentGen) {
        playing = false;
        runQueue();
      }
    }
  }

  function enqueue(text) {
    return new Promise(resolve => {
      queue.push({ text, resolve });
      runQueue();
    });
  }

  // ── PUBLIC API ───────────────────────────────────────────
  function speak(text) {
    if (!text) return;
    if (muted || !ttsEnabled) return;
    if (!unlocked) { pendingIntro = String(text); return; }
    enqueue(String(text));
  }

  function stop() {
    while (queue.length) queue.pop().resolve();
    currentGen++;
    pendingIntro = null;
    playing = false;
    if (currentAbort) { try { currentAbort.abort(); } catch (_) {} currentAbort = null; }
    if (currentAudio) {
      try { currentAudio.pause(); currentAudio.src = ''; } catch (_) {}
      currentAudio = null;
    }
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (_) {} }
  }

  function toggleMute() {
    muted = !muted;
    localStorage.setItem('voice_muted', muted ? '1' : '0');
    if (muted) stop();
    return muted;
  }

  function setEnabled(val) {
    ttsEnabled = !!val;
    localStorage.setItem('tts_enabled', ttsEnabled ? '1' : '0');
    if (!ttsEnabled) stop();
    return ttsEnabled;
  }

  function setKey(k) {
    apiKey = String(k || '').trim();
    localStorage.setItem('elevenlabs_key', apiKey);
    console.log(apiKey ? '[voice] ElevenLabs key set.' : '[voice] ElevenLabs key cleared.');
    return !!apiKey;
  }

  function setVoiceId(id) {
    voiceId = String(id || DEFAULT_VOICE_ID);
    localStorage.setItem('elevenlabs_voice_id', voiceId);
    console.log('[voice] Voice ID set to', voiceId);
    return voiceId;
  }

  function onUnlock(cb) {
    if (typeof cb !== 'function') return;
    if (unlocked) cb();
    else unlockCallbacks.push(cb);
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    const pending = pendingIntro;
    pendingIntro = null;
    if (pending && !muted && ttsEnabled) enqueue(pending);
    for (const cb of unlockCallbacks.splice(0)) {
      try { cb(); } catch (_) {}
    }
  }

  document.addEventListener('click', unlock);
  document.addEventListener('touchstart', unlock, { passive: true });
  document.addEventListener('keydown', (e) => {
    unlock();
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'm' || e.key === 'M') toggleMute();
  });

  Object.defineProperty(window, 'voice', {
    value: {
      speak, say: speak, stop, toggleMute, onUnlock, setEnabled, setKey, setVoiceId,
      get muted() { return muted; },
      get unlocked() { return unlocked; },
      get enabled() { return ttsEnabled; },
      get hasKey() { return !!apiKey; },
    },
    writable: false, configurable: false,
  });

  if (!apiKey) {
    console.log('[voice] No ElevenLabs key set. Paste one with:  voice.setKey("sk_...")');
    console.log('[voice] Until then, narration falls back to Web Speech.');
  } else {
    console.log('[voice] ElevenLabs ready. Voice ID:', voiceId);
  }

})();
