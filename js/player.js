/* Mosbius & Co: the video player of the In Action page.
 *
 * Controls drawn the way Safari draws them: frosted glass over the picture, a round play button in the middle with ten
 * seconds back and forward beside it, a glass bar with the time and a scrubber underneath, and picture-in-picture and
 * full screen in the corner. They fade away while the video plays and come back on a move, a tap or a key. Without this
 * script the video still works with the browser's own controls.
 */
(function () {
  'use strict';

  const ICONS = {
    play: '<path d="M8 5.14c0-1.1 1.2-1.78 2.15-1.21l10.2 6.36a1.42 1.42 0 0 1 0 2.42l-10.2 6.36C9.2 19.64 8 18.96 8 17.86z"/>',
    pause: '<rect x="6" y="4.5" width="4.2" height="15" rx="1.3"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.3"/>',
    back: '<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M7.2 5.6A8.2 8.2 0 1 1 3.8 12.3"/><path d="M8.9 1.9v7.2L3.6 5.5z"/><text x="12" y="15.7" text-anchor="middle">10</text>',
    forward: '<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" d="M16.8 5.6a8.2 8.2 0 1 0 3.4 6.7"/><path d="M15.1 1.9v7.2l5.3-3.6z"/><text x="12" y="15.7" text-anchor="middle">10</text>',
    expand: '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M14 4h6v6M20 4l-6.5 6.5M10 20H4v-6M4 20l6.5-6.5"/>',
    shrink: '<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M20 10h-6V4M14 10l6.5-6.5M4 14h6v6M10 14l-6.5 6.5"/>',
    pip: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.9"/><rect x="11.5" y="11.5" width="7.5" height="5.5" rx="1.2"/>'
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor">${ICONS[name]}</svg>`;

  const clock = (seconds) => {
    const s = Math.max(0, Math.floor(seconds || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  function setup(figure) {
    const player = figure.querySelector('[data-player]');
    const video = player && player.querySelector('video');
    if (!video) return;

    // a phone held upright gets the tall cut of the film
    const upright = window.matchMedia('(max-width: 767px) and (orientation: portrait)');
    const wide = { src: video.getAttribute('src'), poster: video.getAttribute('poster'), w: 1920, h: 1080 };
    const tall = { src: video.dataset.tallSrc, poster: video.dataset.tallPoster, w: 1080, h: 1920 };
    const show = (cut) => {
      figure.classList.toggle('is-tall', cut === tall);
      if (video.getAttribute('src') === cut.src) return;
      video.setAttribute('poster', cut.poster);
      video.setAttribute('width', cut.w);
      video.setAttribute('height', cut.h);
      video.setAttribute('src', cut.src);
    };
    show(upright.matches ? tall : wide);
    // nothing is fetched until the cut is chosen; then only its length, for the time under the picture
    video.preload = 'metadata';
    video.load();

    video.removeAttribute('controls');
    player.insertAdjacentHTML('beforeend', `
      <div class="player-ui">
        <div class="player-corner glass">
          <button type="button" data-act="pip" aria-label="Picture in picture" hidden>${icon('pip')}</button>
          <button type="button" data-act="screen" aria-label="Full screen">${icon('expand')}</button>
        </div>
        <div class="player-middle">
          <button type="button" class="glass player-skip" data-act="back" aria-label="Back 10 seconds">${icon('back')}</button>
          <button type="button" class="glass player-big" data-act="toggle" aria-label="Play">${icon('play')}</button>
          <button type="button" class="glass player-skip" data-act="forward" aria-label="Forward 10 seconds">${icon('forward')}</button>
        </div>
        <div class="player-bar glass">
          <button type="button" data-act="toggle" aria-label="Play">${icon('play')}</button>
          <span class="player-time" data-time="now">0:00</span>
          <input type="range" min="0" max="1000" step="1" value="0" aria-label="Seek" aria-valuetext="0:00">
          <span class="player-time" data-time="left">-0:00</span>
        </div>
      </div>
      <div class="player-wait glass" aria-hidden="true"><i></i></div>`);

    const ui = player.querySelector('.player-ui');
    const range = ui.querySelector('input[type="range"]');
    const now = ui.querySelector('[data-time="now"]');
    const left = ui.querySelector('[data-time="left"]');
    const toggles = [...ui.querySelectorAll('[data-act="toggle"]')];
    const screenButton = ui.querySelector('[data-act="screen"]');
    const pipButton = ui.querySelector('[data-act="pip"]');
    let scrubbing = false;
    let swapping = false;
    let wanted = null; // where the viewer asked to be, until the video can go there
    let length = 0;
    let timer = 0;
    let frame = 0;

    // ── showing and hiding ──────────────────────────────────────────────────
    const keyboardInside = () => {
      const a = document.activeElement;
      try { return !!a && ui.contains(a) && a.matches(':focus-visible'); } catch (e) { return false; }
    };
    const hide = () => { if (!video.paused && !scrubbing && !keyboardInside()) player.classList.remove('show-ui'); };
    const wake = (ms = 2600) => {
      player.classList.add('show-ui');
      clearTimeout(timer);
      timer = setTimeout(hide, ms);
    };

    // ── what the controls say ───────────────────────────────────────────────
    const paint = () => {
      const total = video.duration || (wanted === null ? 0 : length);
      const at = scrubbing ? (range.value / 1000) * total : wanted ?? video.currentTime;
      if (!scrubbing) range.value = total ? Math.round((at / total) * 1000) : 0;
      range.style.setProperty('--done', `${range.value / 10}%`);
      range.setAttribute('aria-valuetext', `${clock(at)} of ${clock(total)}`);
      now.textContent = clock(at);
      left.textContent = total ? `-${clock(total - Math.floor(at))}` : '-0:00';
    };
    const tick = () => { paint(); if (!video.paused) frame = requestAnimationFrame(tick); };
    const state = (name) => {
      player.dataset.state = name;
      const playing = name === 'playing';
      for (const b of toggles) {
        b.innerHTML = icon(playing ? 'pause' : 'play');
        b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
      }
    };

    // ── jumping about ───────────────────────────────────────────────────────
    // The site's host sends only whole files. Safari still jumps about in them; Chrome plays them but cannot. The first
    // time such a browser is asked to jump, the film is fetched whole and played on from memory.
    const stuck = () => video.readyState > 0 && !video.src.startsWith('blob:')
      && (!video.seekable.length || video.seekable.end(video.seekable.length - 1) < 1);
    let fetched = null;
    const fromMemory = () => {
      if (wanted === null || fetched) return;
      const file = video.currentSrc;
      length = video.duration;
      player.classList.add('is-waiting');
      // its own address, and read as bytes: Chrome fails r.blob() on a film this size while the video is reading it
      fetched = fetch(`${file}${file.includes('?') ? '&' : '?'}whole`)
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
        .then((bytes) => {
          const blob = new Blob([bytes], { type: 'video/mp4' });
          const playing = !video.paused && !video.ended;
          swapping = true;
          video.removeAttribute('poster'); // the cover must not flash up between the two
          video.addEventListener('loadedmetadata', () => {
            video.currentTime = wanted;
            wanted = null;
            swapping = false;
            if (playing) play(); else { state('paused'); paint(); }
          }, { once: true });
          video.src = URL.createObjectURL(blob);
        })
        .catch(() => { fetched = null; wanted = null; player.classList.remove('is-waiting'); paint(); });
    };
    const goTo = (time) => {
      const total = video.duration || length;
      if (!total) return;
      const to = Math.min(total, Math.max(0, time));
      if (wanted !== null || stuck()) { wanted = to; fromMemory(); } else video.currentTime = to;
      paint();
    };

    // ── actions ─────────────────────────────────────────────────────────────
    const play = () => {
      const p = video.play();
      if (p && p.catch) p.catch(() => { /* the browser said not now: the button stays */ });
    };
    const toggle = () => {
      if (!video.paused) { video.pause(); return; }
      if (video.ended && stuck()) video.load(); // the only way back to the start
      play();
    };
    const seek = (by) => goTo((wanted ?? video.currentTime) + by);
    const fullElement = () => document.fullscreenElement || document.webkitFullscreenElement;
    const fullScreen = () => {
      if (fullElement()) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      const request = player.requestFullscreen || player.webkitRequestFullscreen;
      // an iPhone can only put the video itself full screen, with its own controls
      if (request) return request.call(player);
      if (video.webkitEnterFullscreen) return video.webkitEnterFullscreen();
      return undefined;
    };
    const canPip = !!(document.pictureInPictureEnabled && video.requestPictureInPicture)
      || (typeof video.webkitSupportsPresentationMode === 'function' && video.webkitSupportsPresentationMode('picture-in-picture'));
    pipButton.hidden = !canPip;
    const pip = () => {
      if (video.requestPictureInPicture && document.pictureInPictureEnabled) {
        const p = document.pictureInPictureElement ? document.exitPictureInPicture() : video.requestPictureInPicture();
        if (p && p.catch) p.catch(() => { /* not possible before the video has loaded */ });
      } else if (video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      }
    };

    ui.addEventListener('click', (e) => {
      const button = e.target.closest('button[data-act]');
      if (!button) return;
      e.stopPropagation();
      const act = button.dataset.act;
      if (act === 'toggle') toggle();
      else if (act === 'back') seek(-10);
      else if (act === 'forward') seek(10);
      else if (act === 'screen') fullScreen();
      else if (act === 'pip') pip();
      wake();
    });

    // a click on the picture plays or pauses with a mouse; a finger first brings the controls up, then puts them away
    let touched = false;
    player.addEventListener('pointerdown', (e) => { touched = e.pointerType !== 'mouse'; });
    player.addEventListener('click', (e) => {
      if (e.target.closest('.player-bar, .player-corner')) return;
      if (player.dataset.state === 'idle') { toggle(); return; }
      if (!touched) { toggle(); wake(); return; }
      if (player.classList.contains('show-ui') && !video.paused) { clearTimeout(timer); player.classList.remove('show-ui'); }
      else wake(3500);
    });
    player.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') wake(); });
    player.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    player.addEventListener('focusin', () => wake());
    player.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const onControl = e.target.closest('button, input');
      const key = e.key.toLowerCase();
      if (key === 'k' || (key === ' ' && !onControl)) toggle();
      else if (key === 'arrowleft' && e.target !== range) seek(-5);
      else if (key === 'arrowright' && e.target !== range) seek(5);
      else if (key === 'f') fullScreen();
      else return;
      e.preventDefault();
      wake();
    });

    range.addEventListener('input', () => {
      scrubbing = true;
      goTo((range.value / 1000) * (video.duration || length));
      wake();
    });
    const release = () => { scrubbing = false; paint(); wake(); };
    range.addEventListener('change', release);
    range.addEventListener('pointercancel', release);

    // ── the video ───────────────────────────────────────────────────────────
    video.addEventListener('play', () => { state('playing'); cancelAnimationFrame(frame); frame = requestAnimationFrame(tick); wake(); });
    video.addEventListener('pause', () => { if (!video.ended) state('paused'); cancelAnimationFrame(frame); paint(); wake(); });
    video.addEventListener('ended', () => { state('ended'); wake(); });
    video.addEventListener('waiting', () => player.classList.add('is-waiting'));
    for (const name of ['playing', 'canplay', 'pause', 'seeked', 'error']) video.addEventListener(name, () => player.classList.remove('is-waiting'));
    for (const name of ['loadedmetadata', 'durationchange', 'seeked', 'timeupdate']) video.addEventListener(name, paint);
    // after load() the video is at its start again
    video.addEventListener('emptied', () => { if (!swapping) { state('idle'); paint(); } });
    for (const name of ['fullscreenchange', 'webkitfullscreenchange']) {
      document.addEventListener(name, () => {
        const full = fullElement() === player;
        screenButton.innerHTML = icon(full ? 'shrink' : 'expand');
        screenButton.setAttribute('aria-label', full ? 'Leave full screen' : 'Full screen');
      });
    }

    // turning the phone swaps the cut only while the film has not been started
    const turned = () => { if (player.dataset.state === 'idle') { show(upright.matches ? tall : wide); video.load(); } };
    if (upright.addEventListener) upright.addEventListener('change', turned); else upright.addListener(turned);

    state('idle');
    player.classList.add('has-ui', 'show-ui');
    player.tabIndex = -1;
    paint();
  }

  document.querySelectorAll('[data-film]').forEach(setup);
})();
