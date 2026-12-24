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
    height = Math.min(560, Math.max(420, window.innerHeight * 0.72));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    canvas.style.height = height + 'px';
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const count = width < 700 ? 30 : Math.min(66, Math.round(width / 19));
    flakes.length = 0;
    for (let i = 0; i < count; i++) {
      flakes.push({
        x: random(0, width),
        y: random(0, height),
        radius: random(0.7, 2.1),
        speed: random(15, 38),
        drift: random(-8, 8),
        phase: random(0, Math.PI * 2),
        alpha: random(0.24, 0.72)
      });
    }
    draw();
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);
    for (const flake of flakes) {
      ctx.globalAlpha = flake.alpha;
      ctx.fillStyle = '#f5f8ff';
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
      ctx.fill();
      if (flake.radius > 1.55) {
        ctx.strokeStyle = 'rgba(245,248,255,.55)';
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.moveTo(flake.x - 2.2, flake.y);
        ctx.lineTo(flake.x + 2.2, flake.y);
        ctx.moveTo(flake.x, flake.y - 2.2);
        ctx.lineTo(flake.x, flake.y + 2.2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  function animate(time) {
    if (reducedMotion) return;
    if (!lastTime) lastTime = time;
    const delta = Math.min((time - lastTime) / 1000, 0.04);
    lastTime = time;

    for (const flake of flakes) {
      flake.y += flake.speed * delta;
      flake.x += (flake.drift + Math.sin(time / 1300 + flake.phase) * 5) * delta;
      if (flake.y > height + 5) {
        flake.y = -5;
        flake.x = random(0, width);
      }
      if (flake.x < -5) flake.x = width + 5;
      if (flake.x > width + 5) flake.x = -5;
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