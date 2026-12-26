// Shared by CSS transitions and the canvas renderer.
(() => {
  const trigger = document.getElementById('motionMode');
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  const key = 'ones.motion';
  let mode = 'on';
  try {
    const saved = localStorage.getItem(key);
    if (['on', 'off', 'system'].includes(saved)) mode = saved;
  } catch {}
  function apply() {
    const reduced = mode === 'off' || (mode === 'system' && system.matches);
    document.documentElement.dataset.motion = reduced ? 'off' : 'on';
    window.dispatchEvent(new Event('motionchange'));
  }
  const menu = document.getElementById('motionOptions');
  if (trigger && menu) {
    const choices = [...menu.querySelectorAll('[data-mode]')];
    function updateLabel() {
      for (const button of choices) {
        const selected = button.dataset.mode === mode;
        button.setAttribute('aria-pressed', String(selected));
        if (selected) {
          trigger.querySelector('span').textContent = button.textContent;
          trigger.setAttribute('aria-label', mode === 'system' ? 'Анимации как в системе' : button.textContent);
        }
      }
    }
    function positionMenu() {
      const rect = trigger.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(8, rect.top - menu.offsetHeight - 6) + 'px';
    }
    updateLabel();
    menu.addEventListener('beforetoggle', event => {
      if (event.newState === 'open') {
        requestAnimationFrame(() => {
          if (!menu.matches(':popover-open')) return;
          positionMenu();
          menu.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        });
        window.addEventListener('resize', positionMenu);
      } else {
        window.removeEventListener('resize', positionMenu);
      }
    });
    menu.addEventListener('keydown', event => {
      const index = choices.indexOf(document.activeElement);
      const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: choices.length - 1 }[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      choices[(next + choices.length) % choices.length].focus();
    });
    for (const button of choices) button.addEventListener('click', () => {
      mode = button.dataset.mode;
      try { localStorage.setItem(key, mode); } catch {}
      updateLabel();
      menu.hidePopover();
      trigger.focus({ preventScroll: true });
      apply();
    });
  }
  system.addEventListener('change', apply);
  apply();
})();

function animateParticleWeb(canvas, { surface, measure, observed, active }) {
  const context = canvas.getContext('2d');
  if (!context) return () => {};

  const reduced = () => document.documentElement.dataset.motion === 'off';
  const events = new AbortController();
  const options = { passive: true, signal: events.signal };
  let width = 0;
  let height = 0;
  let frame = 0;
  let lastTime = 0;
  let pointer = null;
  let stars = [];

  function resize() {
    const size = measure();
    if (!size.width || !size.height) return false;
    const density = Math.min(devicePixelRatio || 1, 2, 3000 / size.width, 1800 / size.height);
    if (width === size.width && height === size.height &&
        canvas.width === Math.round(width * density) && canvas.height === Math.round(height * density)) return true;

    const count = Math.min(65, Math.max(28, Math.floor(size.width * size.height / 22000)));
    for (const star of stars) {
      star.x *= size.width / width;
      star.y *= size.height / height;
    }
    width = size.width;
    height = size.height;
    stars.length = Math.min(stars.length, count);
    while (stars.length < count) {
      stars.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - .5) * .38,
        vy: (Math.random() - .5) * .38,
        radius: 1.1 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
        pulse: .02 + Math.random() * .02
      });
    }
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.setTransform(density, 0, 0, density, 0, 0);
    return true;
  }

  function line(a, b, color, opacity) {
    context.globalAlpha = opacity;
    context.strokeStyle = color;
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.stroke();
  }

  function dot(star, radius, color, opacity) {
    context.globalAlpha = opacity;
    context.fillStyle = color;
    context.beginPath();
    context.arc(star.x, star.y, radius, 0, Math.PI * 2);
    context.fill();
  }

  function paint(time) {
    frame = 0;
    if (!active() || document.hidden) return;
    const step = reduced() || !lastTime ? 0 : Math.min(2, (time - lastTime) / (1000 / 60));
    lastTime = time;
    const mouse = !reduced() && pointer;
    context.clearRect(0, 0, width, height);

    for (const star of stars) {
      star.x += star.vx * step;
      star.y += star.vy * step;
      star.phase += star.pulse * step;
      if (mouse) {
        const dx = mouse.x - star.x;
        const dy = mouse.y - star.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 180) {
          const attraction = (1 - distance / 180) * .018 * step;
          star.x += dx * attraction;
          star.y += dy * attraction;
        }
      }
      if (star.x < 0 || star.x > width) {
        star.vx *= -1;
        star.x = Math.max(0, Math.min(width, star.x));
      }
      if (star.y < 0 || star.y > height) {
        star.vy *= -1;
        star.y = Math.max(0, Math.min(height, star.y));
      }
    }

    context.lineWidth = 1;
    for (let i = 0; i < stars.length; i++) {
      const star = stars[i];
      for (let j = i + 1; j < stars.length; j++) {
        const other = stars[j];
        const distance = Math.hypot(star.x - other.x, star.y - other.y);
        if (distance < 145) line(star, other, '#9bd5f4', (1 - distance / 145) * .34);
      }
      if (mouse) {
        const distance = Math.hypot(star.x - mouse.x, star.y - mouse.y);
        if (distance < 180) line(star, mouse, '#76bfdb', (1 - distance / 180) * .55);
      }
    }

    for (const star of stars) {
      const glow = .72 + Math.sin(star.phase) * .24;
      dot(star, star.radius * 2.4, '#76bfdb', glow * .13);
      dot(star, star.radius, '#c5eaff', glow);
    }
    context.globalAlpha = 1;
    if (!reduced()) frame = requestAnimationFrame(paint);
  }

  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    if (active() && !document.hidden && resize()) frame = requestAnimationFrame(paint);
  }

  surface.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * width / rect.width;
    const y = (event.clientY - rect.top) * height / rect.height;
    pointer = x >= 0 && x <= width && y >= 0 && y <= height ? { x, y } : null;
  }, options);
  surface.addEventListener('pointerleave', () => { pointer = null; }, options);
  document.addEventListener('visibilitychange', sync, options);
  window.addEventListener('resize', sync, options);
  window.addEventListener('motionchange', sync, options);
  const observer = new ResizeObserver(sync);
  for (const element of observed) observer.observe(element);
  sync();

  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    events.abort();
  };
}

(() => {
  const field = document.querySelector('.login-constellations');
  const dialog = field?.closest('dialog');
  if (!dialog) return;

  const canvas = document.createElement('canvas');
  field.append(canvas);
  let stop;
  new MutationObserver(() => {
    if (dialog.open && !stop) {
      stop = animateParticleWeb(canvas, {
        surface: dialog,
        measure: () => field.getBoundingClientRect(),
        observed: [field],
        active: () => dialog.open
      });
    } else if (!dialog.open && stop) {
      stop();
      stop = undefined;
    }
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
})();
