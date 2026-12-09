(() => {
  const audio = new Audio();
  audio.preload = 'none';
  const directory = new URL('./', document.currentScript.src);
  const preferenceKey = 'h3-narration-enabled';
  let enabled = true;
  let active = null;
  let failedTrack = null;
  let source = null;

  try {
    enabled = localStorage.getItem(preferenceKey) !== 'false';
  } catch {
    // A browser can block storage for a local file or in private mode.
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

  function trackFor(state) {
    const { phase } = state.walkthrough;
    return (!state.computed.mode.hasRef && tracks.get(`text-${phase}`))
      || tracks.get(`edit-${phase}`);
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

  function sync(state, retry = false) {
    const track = trackFor(state);
    const { running, speed, time } = state.walkthrough;
    if (retry && failedTrack === track) {
      failedTrack = null;
      source = null;
    }
    if (!enabled || !track || failedTrack === track || !running || speed !== 1
        || !state.inWalkthrough || state.currExampleId !== -1) {
      pause();
      return;
    }
    if (active?.track === track) return;

    pause();
    const seekTo = toElapsed(state, time);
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

  function advance(state, seconds) {
    const walkthrough = state.walkthrough;
    const track = trackFor(state);
    if (!track || walkthrough.speed !== 1) return walkthrough.time + seconds * walkthrough.speed;

    sync(state);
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
    try {
      localStorage.setItem(preferenceKey, String(enabled));
    } catch {
      // The preference still applies for this page.
    }
    sync(state, true);
    state.markDirty();
  }

  function status(state) {
    const track = trackFor(state);
    if (!track) return '旁白暂不可用';
    if (enabled && failedTrack === track) return '旁白暂不可用，点击重试';
    return '';
  }

  window.H3Narration = { advance, sync, toElapsed, toModel, toggle, status, get enabled() { return enabled; } };
  window.addEventListener('pagehide', pause);
})();
