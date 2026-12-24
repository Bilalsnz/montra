(() => {
  const canvas = document.getElementById('homepageSnowfall');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const flakes = [];
  let width = 0;
  let height = 0;
  let frame = 0;
  let lastTime = 0;
  const random = (min, max) => min + Math.random() * (max - min);

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth;
    height = Math.min(520, Math.max(420, window.innerHeight * 0.72));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = height + 'px';
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const count = width < 700 ? 52 : Math.min(105, Math.round(width / 12));
    flakes.length = 0;
    for (let i = 0; i < count; i++) {
      flakes.push({
        x: random(0, width),
        y: random(0, height),
        radius: random(1.05, 2.9),
        speed: random(18, 46),
        drift: random(-10, 10),
        phase: random(0, Math.PI * 2),
        alpha: random(0.58, 0.98)
      });
    }
    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);
    for (const flake of flakes) {
      ctx.save();
      ctx.globalAlpha = flake.alpha;
      ctx.shadowColor = 'rgba(224, 240, 255, .9)';
      ctx.shadowBlur = flake.radius > 2 ? 9 : 5;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function animate(time) {
    if (reducedMotion) return;
    if (!lastTime) lastTime = time;
    const delta = Math.min((time - lastTime) / 1000, 0.04);
    lastTime = time;
    for (const flake of flakes) {
      flake.y += flake.speed * delta;
      flake.x += (flake.drift + Math.sin(time / 1300 + flake.phase) * 5) * delta;
      if (flake.y > height + 6) {
        flake.y = -6;
        flake.x = random(0, width);
      }
      if (flake.x < -6) flake.x = width + 6;
      if (flake.x > width + 6) flake.x = -6;
    }
    draw();
    frame = window.requestAnimationFrame(animate);
  }

  resize();
  if (!reducedMotion) frame = window.requestAnimationFrame(animate);
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pagehide', () => {
    if (frame) window.cancelAnimationFrame(frame);
  }, { once: true });
})();