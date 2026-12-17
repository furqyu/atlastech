(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const media = gsap.matchMedia();
  const motion = '(prefers-reduced-motion: no-preference)';
  const desktop = motion + ' and (pointer: fine) and (hover: hover)';
  const root = document.documentElement;
  const clamp = gsap.utils.clamp;
  const back = $('.orbit-progress');
  let pageY = 0, pageProgress, resyncWheel;
  back.addEventListener('click', () => {
    window.scrollTo(0, 0);
    $('.logo').focus({ preventScroll: true });
  });
  window.__inertia = false;

  // A wheel gesture owns the page only until the next native scroll.
  media.add(desktop, () => {
    const controller = new AbortController();
    const { signal } = controller;
    let current, target, written, frame;
    function reset() {
      if (!frame) return;
      resyncWheel = null;
      cancelAnimationFrame(frame);
      frame = 0;
    }
    function resync(y) {
      // Allow for scroll-position rounding at fractional display scales.
      if (Math.abs(y - written) > 1) reset();
    }
    function step() {
      if (document.hidden) return reset();
      current += (target - current) * .11;
      const done = Math.abs(target - current) < .5;
      if (done) current = target;
      written = current;
      window.scrollTo(0, current);
      if (done) reset();
      else frame = requestAnimationFrame(step);
    }
    window.__inertia = true;
    window.addEventListener('wheel', event => {
      if (event.ctrlKey || event.shiftKey || !event.deltaY || !event.cancelable ||
          event.target.closest?.('select,textarea,input[type=number],input[inputmode=decimal]')) return;
      // Preserve native scrolling in the prompt list and tall cards.
      for (let box = event.target; box && box !== document.body; box = box.parentElement) {
        if (!box.matches?.('.card,.prompt-list')) continue;
        if (event.deltaY < 0 ? box.scrollTop > 0 :
            box.scrollHeight > box.clientHeight + box.scrollTop + 1) return;
      }
      event.preventDefault();
      if (frame) resync(scrollY);
      if (!frame) {
        written = current = target = scrollY;
        resyncWheel = resync;
        frame = requestAnimationFrame(step);
      }
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
      target = clamp(0, pageProgress.end, target + event.deltaY * unit);
    }, { passive: false, signal });
    for (const type of ['keydown', 'pointerdown', 'resize', 'hashchange']) {
      window.addEventListener(type, reset, { passive: true, signal });
    }
    document.addEventListener('visibilitychange', reset, { signal });
    return () => {
      controller.abort();
      reset();
      window.__inertia = false;
    };
  });

  media.add(motion, () => {
    const controller = new AbortController();
    const { signal } = controller;
    // Both strokes inherit one offset without rebuilding an SVG use tree.
    const arc = $('.arc').parentElement, dot = $('.orbit-dot');
    function progress(self) {
      pageY = self.progress * self.end;
      if (resyncWheel) resyncWheel(pageY);
      arc.style.strokeDashoffset = 1 - self.progress;
      dot.style.transform = 'rotate(' + self.progress * 360 + 'deg)';
    }
    pageProgress = ScrollTrigger.create({ start: 0, end: 'max', scrub: true, onUpdate: progress });
    progress(pageProgress);
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) entry.target.classList.toggle('playing', entry.isIntersecting);
    });
    const loops = all('.flow,.device,#hero .card');
    loops.forEach(item => observer.observe(item));
    // Keep the same layer through entry, the flat middle and exit.
    const cards = all('.card');
    const layers = new IntersectionObserver(entries => {
      for (const entry of entries) entry.target.style.willChange = entry.isIntersecting ? 'transform' : '';
    }, { rootMargin: '20% 0px' });
    cards.forEach(card => layers.observe(card));
    document.addEventListener('click', event => {
      const cta = event.target.closest('[data-cta]');
      if (!cta) return;
      const ripple = document.createElement('span');
      const rect = cta.getBoundingClientRect();
      ripple.className = 'ripple';
      ripple.setAttribute('aria-hidden', 'true');
      ripple.style.left = event.detail ? event.clientX - rect.left + 'px' : '50%';
      ripple.style.top = event.detail ? event.clientY - rect.top + 'px' : '50%';
      ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
      cta.append(ripple);
    }, { signal });
    return () => {
      controller.abort();
      observer.disconnect();
      layers.disconnect();
      cards.forEach(card => { card.style.willChange = ''; });
      loops.forEach(item => item.classList.remove('playing'));
      all('.ripple').forEach(item => item.remove());
      arc.style.strokeDashoffset = dot.style.transform = '';
    };
  });

  media.add(desktop, () => {
    const controller = new AbortController();
    const options = { signal: controller.signal, passive: true };
    const cards = all('.card');
    for (const card of cards) {
      const state = { x: 0, y: 0 };
      const move = () => {
        const angle = Math.min(6, Math.hypot(state.x, state.y) * 6);
        card.style.rotate = angle ? -state.y + ' ' + state.x + ' 0 ' + angle + 'deg' : '';
      };
      const ease = axis => gsap.quickTo(state, axis, { duration: .35, ease: 'power3.out', onUpdate: move });
      const x = ease('x'), y = ease('y');
      card.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch') return;
        const rect = card.getBoundingClientRect();
        const dx = (event.clientX - rect.left) / rect.width;
        const dy = (event.clientY - rect.top) / rect.height;
        card.style.setProperty('--mx', dx * 100 + '%');
        card.style.setProperty('--my', dy * 100 + '%');
        x(2 * dx - 1);
        y(2 * dy - 1);
      }, options);
      card.addEventListener('pointerleave', () => { x(0); y(0); }, options);
    }
    const magnets = all('[data-cta]').map(button => {
      const spring = axis => gsap.quickTo(button, axis, { duration: .45, ease: 'back.out(1.5)' });
      return { button, x: spring('x'), y: spring('y') };
    });
    const visible = new Set();
    const nearby = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
    });
    magnets.forEach(({ button }) => nearby.observe(button));
    const moved = new Set();
    function release(magnet) {
      if (!moved.delete(magnet)) return;
      magnet.x(0);
      magnet.y(0);
      if (!moved.size) window.removeEventListener('scroll', reset);
    }
    function reset() { moved.forEach(release); }
    window.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return;
      for (const magnet of magnets) {
        if (!visible.has(magnet.button)) continue;
        const r = magnet.button.getBoundingClientRect();
        const x = event.clientX - r.left - r.width / 2;
        const y = event.clientY - r.top - r.height / 2;
        const distance = Math.hypot(x, y);
        if (!r.width || distance > 80) { release(magnet); continue; }
        const k = Math.min(.18, 7 / Math.max(1, distance), (80 - distance) / 100);
        magnet.x(x * k);
        magnet.y(y * k);
        if (!moved.size) window.addEventListener('scroll', reset, options);
        moved.add(magnet);
      }
    }, options);
    root.addEventListener('pointerleave', reset, options);
    return () => {
      controller.abort();
      nearby.disconnect();
      cards.forEach(card => {
        card.style.rotate = '';
        card.style.removeProperty('--mx');
        card.style.removeProperty('--my');
      });
    };
  });

  // Project a sparse lattice and stars from a common vanishing point.
  media.add(motion, () => {
    const canvas = document.createElement('canvas');
    canvas.className = 'field';
    canvas.setAttribute('aria-hidden', 'true');
    $('.film').append(canvas);
    const ctx = canvas.getContext('2d');
    const controller = new AbortController();
    const options = { passive: true, signal: controller.signal };
    const mouse = matchMedia('(pointer: fine)');
    let width, height, lastY = pageY, lastTime = 0, velocity = 0;
    const stars = [];
    let x = 0, y = 0, dx = 0, dy = 0, phase = 0, visible = false;
    let running = false, dirty = true;
    function wake() {
      if (running || !visible || document.hidden) return;
      running = true;
      gsap.ticker.add(draw);
    }
    function sleep() {
      running = false;
      gsap.ticker.remove(draw);
    }
    function size() {
      width = innerWidth;
      height = innerHeight;
      // Bound the transparent buffer and its upload cost on large displays.
      if (!width || !height) return;
      const ratio = Math.min(devicePixelRatio, 1, 1600 / Math.max(width, height),
        Math.sqrt(921600 / (width * height)));
      canvas.width = Math.ceil(width * ratio);
      canvas.height = Math.ceil(height * ratio);
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      const count = width <= 700 ? 46 : 108;
      while (stars.length < count) stars.push({
        u: Math.random() - .5, v: Math.random() - .5, z: Math.random(), violet: stars.length % 3 === 0
      });
      stars.length = count;
      dirty = true;
      wake();
    }
    function draw() {
      const now = performance.now();
      const elapsed = now - lastTime;
      if (elapsed < 1000 / 30) return;
      if (!dirty && lastY === pageY && velocity < .002 &&
          Math.abs(dx - x) < .05 && Math.abs(dy - y) < .05) return sleep();
      dirty = false;
      lastTime = now;
      const dt = Math.min(50, elapsed);
      const speed = Math.min(1, Math.abs(pageY - lastY) / Math.max(1, dt * 2));
      velocity = Math.max(speed, velocity * Math.exp(-dt / 210));
      lastY = pageY;
      x += (dx - x) * .09;
      y += (dy - y) * .09;
      const cx = width * .5 + x, cy = height * .5 + y;
      ctx.clearRect(0, 0, width, height);
      ctx.lineWidth = .8;
      ctx.strokeStyle = '#7dd3fc';
      ctx.globalAlpha = .42;
      ctx.beginPath();
      phase = (phase + dt * (.00008 + velocity * .0015)) % 1;
      for (let i = -8; i <= 8; i++) {
        ctx.moveTo(cx + i * width * .037, cy + height * .27);
        ctx.lineTo(cx + i * width * .079, cy + height * .56);
      }
      for (let i = 0; i < 6; i++) {
        const yy = cy + height * .27 * Math.pow(1.14, i + phase);
        ctx.moveTo(0, yy);
        ctx.lineTo(width, yy);
      }
      ctx.stroke();
      ctx.lineCap = 'round';
      const tail = velocity * .115 + .0002;
      for (let i = 0; i < stars.length; i++) {
        const star = stars[i];
        star.z = (star.z + dt * (.000036 + velocity * .00055)) % 1;
        const depth = .38 + star.z * 1.12;
        const sx = (star.u * width - x * .45) * depth;
        const sy = (star.v * height - y * .45) * depth;
        const ex = cx + sx * (1 - tail), ey = cy + sy * (1 - tail);
        if ((ex < -2 && cx + sx < -2) || (ex > width + 2 && cx + sx > width + 2) ||
            (ey < -2 && cy + sy < -2) || (ey > height + 2 && cy + sy > height + 2)) continue;
        ctx.globalAlpha = Math.min(1, star.z * 6, (1 - star.z) * 8);
        ctx.strokeStyle = star.violet ? '#d3bdff' : '#baf6ff';
        ctx.lineWidth = .9 + 1.55 * star.z;
        ctx.beginPath();
        ctx.moveTo(cx + sx, cy + sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
    function sync() {
      root.classList.toggle('suspended', document.hidden);
      if (visible && !document.hidden) wake();
      else sleep();
    }
    size();
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(canvas);
    window.addEventListener('resize', size, options);
    window.addEventListener('scroll', wake, options);
    window.addEventListener('pointermove', event => {
      if (!mouse.matches) return;
      dx = (event.clientX / width - .5) * 70;
      dy = (event.clientY / height - .5) * 44;
      wake();
    }, options);
    document.addEventListener('visibilitychange', sync, options);
    return () => {
      controller.abort();
      observer.disconnect();
      sleep();
      root.classList.remove('suspended');
      canvas.remove();
    };
  });
})();
