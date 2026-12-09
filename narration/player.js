(() => {
  const audio = new Audio();
  audio.preload = 'none';
  const music = new Audio();
  music.preload = 'none';
  const directory = new URL('./', document.currentScript.src);
  const narrationPreference = 'h3-narration-enabled';
  const musicPreference = 'h3-music-enabled';
  let enabled = readPreference(narrationPreference);
  let musicEnabled = readPreference(musicPreference);
  let active = null;
  let failedTrack = null;
  let source = null;
  let musicSource = null;
  let musicPlayback = null;
  let musicFailed = false;

  function readPreference(key) {
    try {
      return localStorage.getItem(key) !== 'false';
    } catch {
      return true;
    }
  }

  function savePreference(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // The preference still applies for this page.
    }
  }

  const tracks = new Map(Object.entries(window.H3NarrationTracks ?? {}).map(([id, track]) => {
    const points = track.cues.flatMap(([start, elapsed, holdAt], index) => {
      const nextStart = track.cues[index + 1]?.[0] ?? track.end;
      // Finish the visible operation before the pause, but reach the break
      // only after the pause so the following cue starts at the right time.
      return [[start, elapsed], [nextStart - 0.012, holdAt]];
    });
    points.push([track.end, track.duration]);
    return [id, { id, duration: track.duration, points }];
  }));

  function trackFor(state, phase = state.walkthrough.phase) {
    return (!state.computed.mode.hasRef && tracks.get(`text-${phase}`))
      || tracks.get(`edit-${phase}`);
  }

  function isPlaying(state) {
    const { running, speed } = state.walkthrough;
    return running && speed === 1 && state.inWalkthrough && state.currExampleId === -1;
  }

  function interpolate(points, value, input) {
    const output = 1 - input;
    if (value <= points[0][input]) return points[0][output];
    for (let index = 1; index < points.length; index++) {
      const right = points[index];
      if (value <= right[input]) {
        const left = points[index - 1];
        const fraction = (value - left[input]) / (right[input] - left[input]);
        return left[output] + fraction * (right[output] - left[output]);
      }
    }
    return points[points.length - 1][output];
  }

  function toElapsed(state, time) {
    const track = trackFor(state);
    if (!track) return time;
    const { phaseLength, prevPhase, phase } = state.walkthrough;
    if (phase === prevPhase && phaseLength > 0 && time >= phaseLength) return track.duration;
    return interpolate(track.points, time, 0);
  }

  function toModel(state, time) {
    const track = trackFor(state);
    if (!track) return time;
    const { phaseLength, prevPhase, phase } = state.walkthrough;
    if (phase === prevPhase && phaseLength > 0 && time >= track.duration) return phaseLength;
    return interpolate(track.points, time, 1);
  }

  function pause() {
    if (!active) return;
    active = null;
    audio.pause();
  }

  function fail(session) {
    if (active !== session) return;
    failedTrack = session.track;
    pause();
    session.state.markDirty();
  }

  function syncNarration(state, retry = false) {
    const track = trackFor(state);
    if (retry && failedTrack === track) {
      failedTrack = null;
      source = null;
    }
    if (!enabled || !track || failedTrack === track || !isPlaying(state)) {
      pause();
      return;
    }
    if (active?.track === track) return;

    pause();
    const seekTo = toElapsed(state, state.walkthrough.time);
    const session = { track, state, seekTo, lastPosition: seekTo, lastProgress: performance.now() };
    active = session;
    if (source !== track) {
      source = track;
      audio.src = new URL(`${track.id}.mp3`, directory).href;
    }
    if (audio.readyState >= 1) {
      applySeek(session);
    }
    audio.play().catch(() => fail(session));
  }

  function applySeek(session) {
    if (session.seekTo === null) return;
    const target = Math.min(session.seekTo, audio.duration);
    if (Math.abs(audio.currentTime - target) > 0.008 || audio.ended) {
      audio.currentTime = target;
    }
    session.seekTo = null;
  }

  audio.addEventListener('loadedmetadata', () => {
    if (active) applySeek(active);
  });
  audio.addEventListener('error', () => {
    if (active && audio.error) fail(active);
  });

  function pauseMusic() {
    if (!musicPlayback) return;
    musicPlayback = null;
    music.pause();
  }

  function failMusic(playback) {
    if (musicPlayback !== playback) return;
    musicFailed = true;
    pauseMusic();
    playback.state.markDirty();
  }

  music.addEventListener('error', () => {
    if (musicPlayback && music.error) failMusic(musicPlayback);
  });

  function syncMusic(state, retry) {
    if (!musicEnabled || !isPlaying(state)) {
      pauseMusic();
      return;
    }
    const mode = state.computed.mode.hasRef ? 'edit' : 'text';
    const needsSource = musicSource !== mode || (musicFailed && retry);
    if (needsSource) {
      pauseMusic();
      musicSource = mode;
      musicFailed = false;
      music.src = new URL(`ambiment-${mode}.mp3`, directory).href;
    }
    if (musicFailed) return;

    const { phase, time } = state.walkthrough;
    // Music uses one clock across the whole guide, including chapter changes.
    let position = toElapsed(state, time);
    for (let chapter = 1; chapter < phase; chapter++) {
      position += trackFor(state, chapter)?.duration ?? 0;
    }
    const drift = music.currentTime - position;
    const narratorWaiting = active && (audio.seeking || audio.readyState < 3 || audio.paused);
    if (!needsSource && !retry && narratorWaiting && drift > 0.8) {
      pauseMusic();
      return;
    }
    if (!musicPlayback || (!music.seeking && Math.abs(drift) > 0.8)) {
      music.currentTime = position;
    }
    if (musicPlayback) return;
    const playback = { state };
    musicPlayback = playback;
    music.play().catch(() => failMusic(playback));
  }

  function sync(state, retry = false) {
    syncNarration(state, retry);
    syncMusic(state, retry);
  }

  function advance(state, seconds) {
    const walkthrough = state.walkthrough;
    const track = trackFor(state);
    if (!track || walkthrough.speed !== 1) return walkthrough.time + seconds * walkthrough.speed;

    syncNarration(state);
    if (active) {
      const current = audio.ended ? track.duration : audio.currentTime;
      if (active.seekTo === null && !audio.seeking) {
        if (current !== active.lastPosition) {
          active.lastPosition = current;
          active.lastProgress = performance.now();
        }
      }
      if (performance.now() - active.lastProgress >= 12000) {
        fail(active);
      } else if (active.seekTo !== null || audio.seeking) {
        return walkthrough.time;
      } else {
        return Math.max(walkthrough.time, toModel(state, current));
      }
    }

    return toModel(state, toElapsed(state, walkthrough.time) + seconds);
  }

  function toggle(state) {
    enabled = !enabled || failedTrack === trackFor(state);
    savePreference(narrationPreference, enabled);
    syncNarration(state, true);
    state.markDirty();
  }

  function toggleMusic(state) {
    musicEnabled = !musicEnabled || musicFailed;
    if (musicFailed) {
      musicSource = null;
      musicFailed = false;
    }
    savePreference(musicPreference, musicEnabled);
    syncMusic(state, true);
    state.markDirty();
  }

  function status(state) {
    const track = trackFor(state);
    if (!track) return '旁白暂不可用';
    if (enabled && failedTrack === track) return '旁白暂不可用，点击重试';
    return '';
  }

  window.H3Narration = {
    advance, sync, toElapsed, toModel, toggle, toggleMusic, status,
    get enabled() { return enabled; },
    get musicEnabled() { return musicEnabled; },
    get musicFailed() { return musicFailed; },
  };
  window.addEventListener('pagehide', () => {
    pause();
    pauseMusic();
  });
})();
