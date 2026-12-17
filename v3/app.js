(() => {
  'use strict';

  // Run the original inline scripts once, in order, after the deferred libraries.
  for (const template of document.querySelectorAll('template.deferred-script')) {
    template.replaceWith(document.importNode(template.content, true));
  }

  gsap.registerPlugin(ScrollTrigger);
  const media = gsap.matchMedia();
  const $ = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const clamp = gsap.utils.clamp(-1, 1);
  const passive = { passive: true };
  const motion = '(prefers-reduced-motion: no-preference)';
  const fine = '(hover: hover) and (pointer: fine)';
  const quick = (target, property, duration = 0.35) =>
    gsap.quickTo(target, property, { duration, ease: 'power3.out' });

  // Keep the original spaces, emphasis, line breaks and accessible names.
  function maskWords(heading) {
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      node.replaceWith(...node.data.split(/(\s+)/).map(text => {
        if (!text.trim()) return text;
        const mask = document.createElement('span');
        const word = document.createElement('span');
        mask.className = 'mask';
        mask.setAttribute('aria-hidden', 'true');
        word.className = 'word';
        word.dataset.echo = text;
        word.textContent = text;
        mask.append(word);
        return mask;
      }));
    }
  }
  function splitHeading(heading) {
    heading.setAttribute('aria-label', heading.textContent.trim());
    maskWords(heading);
    for (const word of all('.word', heading)) {
      word.replaceChildren(...Array.from(word.textContent, char => {
        const span = document.createElement('span');
        span.className = 'letter';
        span.setAttribute('aria-hidden', 'true');
        span.textContent = char;
        return span;
      }));
    }
  }

  // Drive the same nine-letter wave from one scrub. Only touch letters
  // crossed since the previous sample, including jumps and reverse seeks.
  function revealHeading(heading, timeline) {
    const letters = all('.letter', heading);
    const travel = letters.length + 8;
    const wave = { position: 0 };
    let previous = travel;
    function render() {
      const position = wave.position;
      if (position === previous) return;
      const start = Math.max(0, Math.floor(Math.min(position, previous)) - 8);
      const end = Math.min(letters.length, Math.ceil(Math.max(position, previous)));
      for (let i = start; i < end; i++) {
        const style = letters[i].style;
        const rest = Math.min(1, Math.max(0, 1 - (position - i) / 9));
        style.opacity = rest === 0 ? '' : 1 - rest;
        style.transform = rest === 0 || rest === 1 ? '' : 'translateY(' + 112 * rest * rest + '%)';
      }
      previous = position;
    }
    render();
    timeline.to(wave, { position: travel, onUpdate: render });
    return () => {
      wave.position = travel;
      render();
      heading.classList.remove('revealing');
    };
  }

  document.documentElement.dataset.robot = 'idle';

  media.add(motion, () => {
    const visible = new Set();
    const loaded = new Set();
    function syncClip(clip) {
      if (visible.has(clip) && !document.hidden) {
        clip.muted = true;
        // play() starts a preload="none" video without resetting its source.
        loaded.add(clip);
        clip.play().catch(() => {});
      } else {
        clip.pause();
      }
    }
    const observer = new IntersectionObserver(entries => {
      for (const { target, intersectionRatio } of entries) {
        if (intersectionRatio >= 0.25) visible.add(target);
        else visible.delete(target);
        syncClip(target);
      }
    }, { threshold: 0.25 });
    const sync = () => visible.forEach(syncClip);
    document.addEventListener('visibilitychange', sync);
    all('.clip').forEach(clip => observer.observe(clip));
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      loaded.forEach(clip => {
        clip.pause();
        clip.load(); // Restore the poster when motion is disabled.
      });
    };
  });

  // Keep the result across changes to the system's reduced-motion setting.
  let motionPermission;
  async function requestMotion() {
    try {
      return await window.DeviceOrientationEvent.requestPermission() === 'granted';
    } catch {
      return false;
    }
  }

  // Share GSAP's animation frame and ease in local eye coordinates, even during tilt.
  media.add(motion, () => {
    const controller = new AbortController();
    const eyes = all('.eye').map(box => ({
      box, pupil: $('.pupil', box), x: 0, y: 0, tx: 0, ty: 0
    }));
    // Translate percentages use the iris diameter (46% of the lens width).
    const travel = 26 / 0.46;
    const tiltX = quick('.gimbal', 'rotationX', 0.55);
    const tiltY = quick('.gimbal', 'rotationY', 0.55);
    const orbitX = quick('.orbit', 'x', 0.6);
    const orbitY = quick('.orbit', 'y', 0.6);
    const sightX = quick('.sights', 'x', 0.45);
    const sightY = quick('.sights', 'y', 0.45);
    let active = false;
    const robot = $('#robot');
    const root = document.documentElement;
    const ctas = all('[data-cta]');
    const listen = (target, type, callback) =>
      target.addEventListener(type, callback, { ...passive, signal: controller.signal });
    let point, nextLook, nextBlink, blinkEnd, angle = 0, aim = 0;
    let tilt, touchCount = 0, touchPointer = false;
    let waving = false, cheering = false, hovered, focused, waveStart, waveTimer;

    function mood() {
      const state = waving ? 'wave' : hovered || focused ? 'happy' : cheering ? 'cheer' : 'idle';
      root.dataset.robot = robot.dataset.mood = state;
    }
    mood();
    for (const cta of ctas) {
      listen(cta, 'pointerenter', () => { hovered = true; mood(); });
      listen(cta, 'pointerleave', () => { hovered = false; mood(); });
      listen(cta, 'focus', () => { focused = true; mood(); });
      listen(cta, 'blur', () => { focused = false; mood(); });
    }
    const contact = new IntersectionObserver(([entry]) => {
      const visible = entry.intersectionRatio >= .4;
      if (visible === cheering) return;
      cheering = visible;
      if (visible) waving = false;
      hovered = focused = false;
      root.classList.toggle('at-contact', visible);
      mood();
    }, { threshold: .4 });
    contact.observe($('#contact'));
    window.addEventListener('scroll', () => {
      waveStart = performance.now();
      waving = !cheering;
      mood();
      waveTimer = setTimeout(() => { waving = false; mood(); }, 1200);
    }, { once: true, passive: true, signal: controller.signal });
    let viewportWidth, viewportHeight;
    function measureEyes() {
      viewportWidth = innerWidth;
      viewportHeight = innerHeight;
      const top = scrollY;
      for (const eye of eyes) {
        const r = eye.box.getBoundingClientRect();
        eye.cx = r.left + r.width / 2;
        eye.cy = top + r.top + r.height / 2;
        eye.width = r.width;
      }
    }
    listen(window, 'resize', measureEyes);
    ScrollTrigger.addEventListener('refresh', measureEyes);
    function follow(event) {
      if (!active || event.isPrimary === false) return;
      if (event.touches) touchCount = event.touches.length;
      if (event.type === 'pointerdown' && event.pointerType === 'touch') touchPointer = true;
      const { clientX, clientY } = event.touches?.[0] || event;
      point = { clientX, clientY, pageY: clientY + scrollY };
      nextLook = performance.now() + 2500;
    }
    function release(event) {
      if (event.touches) touchCount = event.touches.length;
      if (event.pointerType === 'touch' && event.isPrimary !== false) touchPointer = false;
    }
    function orient({ gamma, beta }) {
      if (!active || !Number.isFinite(gamma) || !Number.isFinite(beta)) return;
      // Coalesce samples. Keep the latest one for when the finger lifts.
      tilt = { x: clamp(gamma / 35), y: clamp((beta - 45) / 30), until: performance.now() + 2500 };
    }
    function aimEye(eye, dx, dy, minimum) {
      const distance = Math.max(1, Math.hypot(dx, dy), minimum);
      eye.tx = dx / distance;
      eye.ty = dy / distance;
    }
    function aimHead(x, y) {
      aim = 6 * x;
      tiltX(-y * 3);
      tiltY(x * 2);
      orbitX(x * 6);
      orbitY(y * 6);
      sightX(-x * 4);
      sightY(-y * 4);
    }
    function updateEyes() {
      const now = performance.now();
      if (tilt && now >= tilt.until) tilt = null;
      if (point) {
        for (const eye of eyes) {
          aimEye(eye, point.clientX - eye.cx, point.pageY - eye.cy, eye.width * 5);
        }
        const x = clamp(point.clientX * 2 / viewportWidth - 1);
        const y = clamp(point.clientY * 2 / viewportHeight - 1);
        aimHead(x, y);
        point = null;
      } else if (tilt && !touchCount && !touchPointer) {
        for (const eye of eyes) aimEye(eye, tilt.x, tilt.y, 1);
        aimHead(tilt.x, tilt.y);
        nextLook = tilt.until;
        tilt = null;
      } else if (!touchCount && !touchPointer && now >= nextLook) {
        const x = gsap.utils.random(-0.52, 0.52);
        const y = gsap.utils.random(-0.4, 0.4);
        eyes.forEach(eye => { eye.tx = x; eye.ty = y; });
        nextLook = now + gsap.utils.random(1500, 3000);
        aimHead(0, 0);
      }
      if (now >= nextBlink) {
        robot.classList.add('blink');
        blinkEnd = now + 165;
        nextBlink = now + gsap.utils.random(2500, 5000);
      } else if (blinkEnd && now >= blinkEnd) {
        robot.classList.remove('blink');
        blinkEnd = 0;
      }
      angle += (aim - angle) * .15;
      const t = waving ? Math.min(1, (now - waveStart) / 1200) : 0;
      const nod = Math.sin(t * 4 * Math.PI) * (1 - t);
      robot.style.transform = 'translate(' + (angle * .5).toFixed(2) + 'px,' +
        (nod * 9).toFixed(2) + 'px) rotate(' +
        angle.toFixed(2) + 'deg) rotateY(' + (angle * .35).toFixed(2) +
        'deg) rotateX(' + (nod * 12).toFixed(2) + 'deg)';
      for (const eye of eyes) {
        eye.x += (eye.tx - eye.x) * 0.15;
        eye.y += (eye.ty - eye.y) * 0.15;
        const x = (-50 + eye.x * travel).toFixed(3);
        const y = (-50 + eye.y * travel).toFixed(3);
        eye.pupil.style.transform = 'translate(' + x + '%, ' + y + '%)';
      }
    }
    const portrait = $('.portrait');
    const enable = $('.motion-enable');
    function showPrompt(visible) {
      enable.hidden = !visible;
      portrait.classList.toggle('motion-prompt', visible);
    }
    function listenForTilt(granted) {
      if (granted && !controller.signal.aborted) listen(window, 'deviceorientation', orient);
    }
    if (navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches || 'ontouchstart' in window) {
      if (typeof window.DeviceOrientationEvent?.requestPermission !== 'function') {
        listenForTilt(true);
      } else if (motionPermission) {
        motionPermission.then(listenForTilt);
      } else {
        showPrompt(true);
        enable.addEventListener('click', () => {
          motionPermission = requestMotion();
          showPrompt(false);
          measureEyes(); // Removing the button recentres the mobile portrait.
          motionPermission.then(listenForTilt);
        }, { once: true, signal: controller.signal });
      }
    }
    let onscreen = false;
    function sync() {
      active = onscreen && !document.hidden;
      portrait.classList.toggle('playing', active);
      gsap.ticker.remove(updateEyes);
      robot.classList.remove('blink');
      if (!active) {
        touchCount = 0;
        touchPointer = false;
        tilt = null;
        return;
      }
      if (!viewportWidth) measureEyes();
      nextLook = performance.now() + 2500;
      nextBlink = performance.now() + gsap.utils.random(1550, 2150);
      point = null;
      gsap.ticker.add(updateEyes);
    }
    const observer = new IntersectionObserver(([entry]) => {
      onscreen = entry.isIntersecting;
      sync();
    });
    observer.observe(portrait);
    listen(document, 'visibilitychange', sync);
    for (const type of ['pointermove', 'pointerdown', 'touchstart', 'touchmove']) {
      listen(window, type, follow);
    }
    for (const type of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) {
      listen(window, type, release);
    }
    return () => {
      controller.abort();
      showPrompt(false);
      observer.disconnect();
      contact.disconnect();
      ScrollTrigger.removeEventListener('refresh', measureEyes);
      clearTimeout(waveTimer);
      gsap.ticker.remove(updateEyes);
      portrait.classList.remove('playing');
      robot.classList.remove('blink');
      robot.style.removeProperty('transform');
      root.classList.remove('at-contact');
      root.dataset.robot = robot.dataset.mood = 'idle';
      eyes.forEach(eye => eye.pupil.style.removeProperty('transform'));
    };
  });

  function marquee() {
    const track = $('.ticker');
    const panel = $('#velocity .card');
    const duplicate = track.firstElementChild.cloneNode(true);
    duplicate.setAttribute('aria-hidden', 'true');
    track.append(duplicate);
    const loop = gsap.to(track, {
      xPercent: -50, duration: 22, ease: 'none', repeat: -1, paused: true,
      onReverseComplete: () => loop.totalTime(loop.rawTime() + loop.duration() * 50)
    });
    let active = false;
    const sync = () => loop.paused(document.hidden || !active || panel.matches(':hover, :focus-within'));
    const settle = gsap.quickTo(loop, 'timeScale', { duration: 1.4, ease: 'power2.out' });
    ScrollTrigger.create({
      trigger: panel, start: 'top bottom', end: 'bottom top',
      onToggle(self) {
        active = self.isActive;
        sync();
      },
      onUpdate(self) {
        const velocity = self.getVelocity();
        if (!velocity) return;
        const sign = Math.sign(velocity);
        const rate = sign * Math.min(5, 1 + Math.abs(velocity) / 680);
        settle(1, rate);
      }
    });
    document.addEventListener('visibilitychange', sync);
    const events = ['mouseenter', 'mouseleave', 'focusin', 'focusout'];
    events.forEach(type => panel.addEventListener(type, sync, passive));
    return () => {
      events.forEach(type => panel.removeEventListener(type, sync));
      document.removeEventListener('visibilitychange', sync);
      duplicate.remove();
    };
  }

  media.add(motion, () => {
    gsap.to('.progress', {
      scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: true }
    });
    return marquee();
  });

  // Anchor all timelines to stable scene centres, independent of card height.
  const breakpoints = { desktop: '(min-width:701px)', compact: '(max-width:700px)', animate: motion };
  // Resolve CSSPlugin start values, SVG bounds and staggered children before
  // the first scrub. Suppress callbacks while priming the timeline.
  function register(build) {
    media.add(breakpoints, context => {
      if (!context.conditions.animate) return;
      const timelines = [];
      function scrub(trigger, start = 'center 91%', end = 'center 49%', onToggle) {
        const timeline = gsap.timeline({
          defaults: { ease: 'none', lazy: false },
          scrollTrigger: { trigger, start, end, scrub: true, onToggle }
        });
        timelines.push(timeline);
        return timeline;
      }
      const cleanup = build(scrub, context.conditions.compact);
      for (const timeline of timelines) {
        timeline.progress(1, true).progress(0, true);
        timeline.scrollTrigger.update();
      }
      return cleanup;
    });
  }

  // Keep simultaneous pointer rotation on the independent CSS rotate property.
  function buildScene(section, scrub, mobile) {
    const card = $('.card', section);
    if (section.id === 'hero') {
      scrub(section, 'top top', 'top -62%')
        .to(card, { z: 76, rotationX: -8, rotationY: 5, scale: .93, duration: 1 }, 0)
        .to('.portrait', { scale: 0.62, opacity: 0, duration: 1 }, 0);
      return;
    }
    const side = section.classList.contains('r') ? 1 : -1;
    const flight = scrub(section, 'center 121%', 'center -21%');
    flight
      .fromTo(card, {
        z: mobile ? -180 : -340, rotationX: 12, rotationY: -side * 14,
        y: mobile ? 24 : 40, opacity: 0
      }, {
        z: 0, rotationX: 0, rotationY: 0, y: 0, duration: .36,
        ease: 'power1.out', immediateRender: false
      }, 0)
      .to(card, { opacity: 1, duration: .2, ease: 'power1.out' }, 0)
      .call(() => {
        // A jump to an anchor can cross many chapters at once.
        if (flight.progress() > 0 && flight.progress() < .28) card.classList.add('glitch');
      }, null, .14)
      .to(card, { z: 136, scale: .94, rotationX: -10, rotationY: side * 8,
        duration: .39, ease: 'power1.in' }, .61);

    const label = $('.eyebrow', card);
    if (label) scrub(section, 'center 110%', 'center -10%')
      .fromTo(label, { y: 12, x: side * 9 }, { y: -8, x: -side * 6, immediateRender: false });
    const instrument = $('.stage, .lock, .strip, .departments, .pipeline, .mini-bot', card);
    if (instrument) scrub(section, 'center 100%', 'center 0%')
      .fromTo(instrument, { y: -6 }, { y: 6, immediateRender: false });
    const heading = $('h2', card);
    let resetHeading;
    if (heading) {
      const reveal = scrub(section, 'center 106%', 'center 68%',
        self => heading.classList.toggle('revealing', self.isActive));
      resetHeading = revealHeading(heading, reveal);
    }
    return () => {
      card.classList.remove('glitch');
      resetHeading?.();
    };
  }
  document.addEventListener('animationend', event => {
    if (event.animationName === 'scan-card') event.target.classList.remove('glitch');
  });

  function buildMorphs(scrub) {
    for (const shape of all('.morph')) {
      const paths = all('path', shape);
      scrub(shape.closest('.scene'), 'center 96%', 'center 6%')
        .to(paths[0], { attr: { d: 'M32 2 Q39 22 58 17 Q44 32 58 47 Q39 42 32 62 Q25 42 6 47 Q20 32 6 17 Q25 22 32 2Z' } }, 0)
        .to(paths[1], { attr: { d: 'M32 16 Q44 14 46 24 Q53 32 46 40 Q44 50 32 48 Q20 50 18 40 Q11 32 18 24 Q20 14 32 16Z' } }, 0)
        .fromTo(shape, { rotation: -30 }, { rotation: 100 }, 0);
    }
  }

  function buildFlow(scrub) {
    const nodes = all('.flow-node');
    const wires = all('.wires path');
    const flow = $('.flow');
    const build = scrub('#automation', 'center 87%', 'center 52%');
    nodes.forEach((node, i) => {
      build.fromTo(node, { attr: { transform: 'scale(.82)', opacity: 0 } },
        { attr: { transform: 'scale(1)', opacity: 1 }, duration: .24, ease: 'back.out(1.6)' }, i * .3)
        .fromTo($('.node-light', node), { attr: { opacity: 1 } },
          { attr: { opacity: 0 }, duration: .24 }, i * .3 + .08);
      if (i) build.fromTo(i === 1 ? wires[0] : wires.slice(i === 2 ? 1 : 4, i === 2 ? 4 : 7),
        { attr: { 'stroke-dashoffset': 1 } }, { attr: { 'stroke-dashoffset': 0 }, duration: .2 }, i * .3 - .17);
    });
    build.eventCallback('onUpdate', () => flow.classList.toggle('ready', build.progress() >= .98));
    return () => flow.classList.remove('ready');
  }

  function buildStars(scrub) {
    scrub('#constellation', 'center 90%', 'center 54%')
      .fromTo('.spokes path', { attr: { 'stroke-dashoffset': 1 } },
        { attr: { 'stroke-dashoffset': 0 }, duration: .21, stagger: .09 }, 0)
      // Star circles are centred at the local SVG origin.
      .fromTo('.star circle:last-of-type', { attr: { transform: 'scale(.2)', opacity: .1 } },
        { attr: { transform: 'scale(1)', opacity: 1 }, duration: .2, stagger: .09, ease: 'back.out(2)' }, .16)
      .from('.star text', { fill: '#b6c5df', duration: .15, stagger: .09 }, .16)
      .fromTo('.core', { attr: { transform: 'scale(.84)' } },
        { attr: { transform: 'scale(1)' }, duration: .34 }, 0);
  }

  function buildManifesto(scrub) {
    scrub('#manifesto', 'center 103%', 'center 72%')
      .fromTo('#manifesto .word', { yPercent: 110, color: '#c3cede' }, {
        yPercent: 0, color: i => i < 3 ? '#eef3fb' : '#98e4ff', stagger: 0.15, duration: 0.44, ease: 'power2.out'
      });
  }

  function highlight(nodes) {
    let previous;
    return function () {
      const current = Math.round(this.progress() * (nodes.length - 1));
      if (current === previous) return;
      previous = current;
      nodes.forEach((node, i) => node.classList.toggle('waiting', i > current));
    };
  }

  function buildServices(scrub) {
    // Keep fractional offsets on paths normalised to a length of one.
    scrub('#services')
      .from('.bars i', { scaleY: 0, stagger: 0.14, duration: 0.55 }, 0)
      .from('.trace', { autoRound: false, strokeDashoffset: 1, duration: 1 }, 0.1)
      .from('.area, .dashboard circle', { opacity: 0, duration: 0.3 }, 0.8);
    scrub('#handled', 'center 88%', 'center 50%')
      .fromTo('.route', { strokeDashoffset: 1 }, {
        autoRound: false, strokeDashoffset: 0, onUpdate: highlight(all('.roadmap li'))
      });
    return () => all('.roadmap li').forEach(node => node.classList.remove('waiting'));
  }

  function buildLayers(scrub, mobile) {
    scrub('#exploded', 'center 92%', 'center 50%')
      .fromTo('.layer', { z: 0 }, { z: i => i * (mobile ? 22 : 34), duration: 1 }, 0)
      .from('.layer-labels li', { xPercent: 180, ease: 'power2.out', duration: 0.26, stagger: -0.09 }, 0.28);
  }

  function buildScanner(scrub) {
    scrub('#cyber', 'center 92%', 'center 50%')
      .fromTo('.scanner', { yPercent: -100, y: 0 }, { yPercent: 0, duration: 1 }, 0)
      .fromTo('.shield', { clipPath: 'inset(0 0 100% 0)' },
        { clipPath: 'inset(0 0 0% 0)', duration: 0.31 }, 0.56)
      .to('.scanner', { opacity: 0, duration: 0.1 }, 0.9);
  }

  function buildDevices(scrub) {
    scrub('#websites', 'center 94%', 'center 9%').to('.reel', { xPercent: -78 });
    scrub('#mobile', 'center 94%', 'center 6%')
      .fromTo('.phone', { rotationY: -25 }, { rotationY: 25 });
  }

  function buildChatAndDeck(scrub, mobile) {
    scrub('#agents').from('.chat p', {
      y: mobile ? 8 : 15, scale: 0.94, opacity: 0, stagger: 0.25, ease: 'power2.out'
    });
    scrub('#web3').fromTo('.deck i',
      { xPercent: 0, x: 0, rotation: 0, rotationY: -23, y: 6 },
      { xPercent: i => [-54,54,0][i], rotation: i => [-14,14,0][i], rotationY: 0, y: 0, stagger: 0.06 }
    );
  }

  function buildPipeline(scrub) {
    const stages = all('.pipeline span');
    scrub('#cloud', 'center 89%', 'center 48%')
      .from('.pipeline path', { autoRound: false, strokeDashoffset: 1, onUpdate: highlight(stages) });
    return () => stages.forEach(node => node.classList.remove('waiting'));
  }

  function buildSecurity(scrub) {
    scrub('#security')
      .from('.shackle', { rotation: -54, transformOrigin: '0% 100%', duration: 0.6 })
      .from('.key', { scaleY: 0, transformOrigin: '50% 50%', duration: 0.25 });
  }

  function buildTeam(scrub) {
    scrub('#team', 'center 96%', 'center 4%')
      .fromTo('.halo', { rotationY: -28, rotationX: 16 }, { rotationY: 28, rotationX: -16 });
  }

  function buildProcess(scrub) {
    const stages = all('.steps li');
    scrub('#process', 'center 90%', 'center 47%')
      .from('.sequence i', { scaleY: 0, onUpdate: highlight(stages) });
    return () => stages.forEach(node => node.classList.remove('waiting'));
  }

  function buildWork(work, scrub, mobile) {
    const scene = work.closest('.scene');
    scrub(scene).fromTo(all('figure', work), { clipPath: 'inset(0 0 100% 0)' },
      { clipPath: 'inset(0 0 0% 0)', duration: 0.6, stagger: 0.18, ease: 'power2.out' });
    const travel = mobile ? 4 : 8;
    scrub(scene, 'center 98%', 'center 0%').fromTo(all('img', work),
      { scale: 1.2, yPercent: -travel }, { yPercent: travel });
  }

  // Queue all scenes up front. Never initialise on intersection or scroll.
  const jobs = [
    () => {
      maskWords($('h1'));
    },
    () => {
      media.add(motion, () => {
        gsap.from('h1 .word', {
          yPercent: 115, duration: 0.78, stagger: 0.06, ease: 'power4.out'
        });
      });
    },
    () => {
      // Cache transforms for pointer quickTo, the paused marquee and the
      // original one-shot prompt animation before any of them start moving.
      for (const target of all('.gimbal,.orbit,.sights,.ticker,.prompt-list li')) {
        gsap.getProperty(target, 'x');
      }
    }
  ];
  for (const section of all('[data-scene]')) {
    const heading = $('h2', section);
    if (heading) jobs.push(() => splitHeading(heading));
    jobs.push(() => register((scrub, mobile) => buildScene(section, scrub, mobile)));
  }
  jobs.push(() => {
    for (const word of all('#manifesto .word')) gsap.getProperty(word, 'yPercent');
  });
  for (const build of [buildManifesto, buildMorphs, buildFlow, buildServices,
    buildStars, buildLayers, buildScanner, buildDevices, buildChatAndDeck,
    buildPipeline, buildSecurity, buildTeam, buildProcess]) {
    jobs.push(() => register(build));
  }
  for (const work of all('.work')) {
    jobs.push(() => register((scrub, mobile) => buildWork(work, scrub, mobile)));
  }
  // Images reserve their dimensions. Lazy decodes do not move the scenes.
  jobs.push(() => ScrollTrigger.refresh());

  let pending = 0;
  function schedule() {
    // Give each job its own task even when frame decoding leaves no idle time.
    for (let i = 0; pending < jobs.length; i++, pending++) {
      if (window.requestIdleCallback) window.requestIdleCallback(runChunk, { timeout: 12 + i * 4 });
      else setTimeout(runChunk, i * 4);
    }
  }
  function runChunk() {
    pending--;
    if (ScrollTrigger.isScrolling()) {
      ScrollTrigger.addEventListener('scrollEnd', resume);
      return;
    }
    jobs.shift()();
  }
  function resume() {
    ScrollTrigger.removeEventListener('scrollEnd', resume);
    schedule();
  }
  window.addEventListener('load', schedule, { once: true });

  media.add(fine + ' and ' + motion, () => {
    const controller = new AbortController();
    const options = { ...passive, signal: controller.signal };
    const cursor = $('.cursor'), dot = $('.dot');
    const ringX = quick(cursor, 'x', 0.26), ringY = quick(cursor, 'y', 0.26);
    const dotX = quick(dot, 'x', 0.09), dotY = quick(dot, 'y', 0.09);
    const growX = quick(cursor, 'scaleX', 0.25), growY = quick(cursor, 'scaleY', 0.25);
    const show = gsap.quickSetter([cursor, dot], 'opacity');
    window.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return;
      ringX(event.clientX);
      ringY(event.clientY);
      dotX(event.clientX);
      dotY(event.clientY);
      show(1);
    }, options);
    document.addEventListener('pointerover', event => {
      const scale = event.target.closest('a, button') ? 1.65 : 1;
      growX(scale);
      growY(scale);
    }, options);
    document.documentElement.addEventListener('pointerleave', () => show(0), options);

    for (const target of all('.work figure')) {
      const horizontal = quick(target, 'rotationY');
      const vertical = quick(target, 'rotationX');

      target.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch') return;
        const rect = target.getBoundingClientRect();
        const x = clamp(2 * (event.clientX - rect.left) / rect.width - 1);
        const y = clamp(2 * (event.clientY - rect.top) / rect.height - 1);
        horizontal(x * 6);
        vertical(y * -6);
      }, options);
      target.addEventListener('pointerleave', () => {
        horizontal(0);
        vertical(0);
      }, options);
    }
    return () => {
      controller.abort();
      show(0);
    };
  });

  // Centre the scene as well as scrolling the nested service card.
  function alignService() {
    const target = document.getElementById(location.hash.slice(1));
    if (!target) return;
    if (target.matches('#services, #agents')) {
      $('.card', target).scrollTop = 0;
    } else if (target.matches('#saas, #commerce')) {
      target.closest('.card').scrollTop = target.offsetTop - 16;
      target.closest('.scene').scrollIntoView();
    }
  }
  window.addEventListener('hashchange', alignService);
  window.addEventListener('load', alignService, { once: true });

  const nav = $('#nav');
  const burger = $('.burger');
  function closeMenu() {
    nav.classList.remove('open');
    burger.setAttribute('aria-expanded', 'false');
  }
  document.addEventListener('pointerdown', event => {
    if (nav.classList.contains('open') && !nav.contains(event.target) && !burger.contains(event.target)) closeMenu();
  }, passive);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('open')) {
      closeMenu();
      burger.focus();
    }
  });
  const navLinks = all('#navlist a');
  const chapters = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      const link = navLinks.find(a => a.hash === '#' + target.id);
      if (!link) continue;
      if (isIntersecting) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }, { threshold: 0.52 });
  navLinks.forEach(link => chapters.observe($(link.hash)));
})();
