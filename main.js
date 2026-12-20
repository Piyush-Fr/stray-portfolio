/* Piyush Thakur: chapter 01, the rooftop.
   The city and terrace are lit with smooth gradients, fog and bloom at a low
   resolution, then ordered-dithered to a few levels per channel: real
   shading, pixel finish. The cat is drawn smooth at full resolution and
   dithered the same way, so she is shaded, not blocky. */
(() => {
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(lerp(v, y[i], t)).toString(16).padStart(2, '0')).join(''); };

  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

  function makeBuf(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    return [c, ctx];
  }
  function fit(canvas, px) {
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.ceil(r.width / px));
    canvas.height = Math.max(1, Math.ceil(r.height / px));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    return ctx;
  }

  // Ordered dither to `levels` steps per channel. With alpha, edges are dithered too.
  function dither(ctx, x0, y0, w, h, levels, alpha) {
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    w = Math.min(ctx.canvas.width - x0, Math.ceil(w)); h = Math.min(ctx.canvas.height - y0, Math.ceil(h));
    if (w <= 0 || h <= 0) return;
    const img = ctx.getImageData(x0, y0, w, h), d = img.data, L = levels - 1;
    for (let y = 0; y < h; y++) {
      const row = ((y + y0) & 3) * 4;
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, t = BAYER[row + ((x + x0) & 3)];
        if (alpha) {
          if (d[o + 3] === 0) continue;
          if (d[o + 3] / 255 <= t) { d[o + 3] = 0; continue; }
          d[o + 3] = 255;
        }
        d[o] = Math.min(L, Math.floor(d[o] / 255 * L + t)) * 255 / L;
        d[o + 1] = Math.min(L, Math.floor(d[o + 1] / 255 * L + t)) * 255 / L;
        d[o + 2] = Math.min(L, Math.floor(d[o + 2] / 255 * L + t)) * 255 / L;
      }
    }
    ctx.putImageData(img, x0, y0);
  }

  // Cheap bloom: shrink the emissive layer twice with smoothing, add it back.
  function bloom(dst, src, strength, wide = true) {
    const w = dst.canvas.width, h = dst.canvas.height;
    const [a, ax] = makeBuf(w >> 3, h >> 3); ax.imageSmoothingEnabled = true; ax.drawImage(src, 0, 0, a.width, a.height);
    const [b, bx] = makeBuf(w >> 5, h >> 5); bx.imageSmoothingEnabled = true; bx.drawImage(a, 0, 0, b.width, b.height);
    dst.save();
    dst.imageSmoothingEnabled = true;
    dst.globalCompositeOperation = 'lighter';
    dst.globalAlpha = strength;
    dst.drawImage(a, 0, 0, w, h);
    if (wide) dst.drawImage(b, 0, 0, w, h);
    dst.restore();
  }
  function glow(ctx, x, y, r, col) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  /* ================= the cat =================
     A side-view cat in units (about 80 tall), facing +x, feet on y = 0.
     Legs are two-bone IK chains driven by a walk cycle. */
  const PAL = {
    black: { top: '#20263a', bot: '#07080b', far: '#06070a', sheen: 'rgba(118,134,178,0.9)', eye: '#ffb020', ear: '#e2672c', rim: '#a6f0d6', shadow: 'rgba(10,20,18,0.4)' },
  };
  function ik(ax, ay, fx, fy, l1, l2, bend) {
    let dx = fx - ax, dy = fy - ay, d = Math.hypot(dx, dy);
    const m = l1 + l2 - 0.01;
    if (d > m) { dx *= m / d; dy *= m / d; d = m; }
    const a = Math.atan2(dy, dx);
    const b = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const ang = a + bend * b;
    return [ax + Math.cos(ang) * l1, ay + Math.sin(ang) * l1, ax + dx, ay + dy];
  }
  function blob(ctx, pts) {
    const n = pts.length;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
    }
    ctx.closePath(); ctx.fill();
  }
  function stroke(ctx, pts, w0, w1) {
    for (let i = 0; i < pts.length - 1; i++) {
      ctx.lineWidth = lerp(w0, w1, i / Math.max(1, pts.length - 2));
      ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
    }
  }
  function ell(ctx, x, y, rx, ry) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); }
  function tri(ctx, a, b, c) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.fill(); }
  // a question-mark tail: rises from the rump and curls forward at the tip
  function curlTail(bx, by, len, from, to, sway) {
    const pts = [[bx, by]];
    let x = bx, y = by;
    const n = 14;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const a = lerp(from, to, t * t) + sway * t;
      x += Math.cos(a) * len / n; y += Math.sin(a) * len / n;
      pts.push([x, y]);
    }
    return pts;
  }

  /* The cat: a black pixel-art cat with a blue sheen, amber eyes and orange
     inner ears. Drawn smooth into a small buffer (one buffer pixel = `cell`
     screen pixels), shaded, dithered, then scaled up without smoothing. */
  const RUN_LEN = 150; // body travel per gallop stride (12 frames), in cat units
  const STRIDE_LEN = 34 / 0.6; // body travel per stride, in cat units (foot pushes back 34 units over 60% of it)
  const [catBuf, cb] = makeBuf(8, 8);
  const [rimBuf, rb] = makeBuf(8, 8);
  function drawCat(ctx, x, y, k, dir, pose, ph, blink, pal = PAL.black, cell = 2) {
    const s = k / cell;
    const bw = Math.ceil(170 * s), bh = Math.ceil(140 * s);
    if (catBuf.width < bw || catBuf.height < bh) { catBuf.width = rimBuf.width = bw; catBuf.height = rimBuf.height = bh; }
    const ox = Math.round(bw / 2), oy = Math.round(120 * s);
    cb.setTransform(1, 0, 0, 1, 0, 0);
    cb.globalCompositeOperation = 'source-over';
    cb.clearRect(0, 0, catBuf.width, catBuf.height);
    cb.translate(ox, oy); cb.scale(dir * s, s);
    cb.lineCap = 'round'; cb.lineJoin = 'round';
    const g = cb.createLinearGradient(0, -95, 0, 0);
    g.addColorStop(0, pal.top); g.addColorStop(1, pal.bot);
    const paint = (c) => { cb.fillStyle = c; cb.strokeStyle = c; };
    const sheen = [];
    let eye, ear1, ear2;

    if (pose === 'run') {
      // A rotary gallop on 12 held frames, read off a reference sheet of a running cat:
      //  1-2  stretched out in the air, front paws reaching    3-5  front paws land and pull back,
      //       hind legs swing forward under the belly, the back starts to round
      //  6    gathered in the air, back curled                 7-9  hind paws land ahead of where the
      //       front ones were, then drive back                 10-12 she uncoils into the long stretch
      // Planted paws slide back exactly one frame of travel (RUN_LEN / 12) per frame, so they stay put
      // on the ground while the body is held on each frame.
      const f = Math.floor(ph * 12) % 12;
      const lift = [0, 3, 5, 4, 0, -7, -2, 3, 2, 0, -1, -1][f];
      const arch = [-2, -1, 2, 5, 8, 10, 11, 9, 6, 2, 0, -1][f];
      const str = [1.16, 1.12, 1.0, 0.94, 0.88, 0.82, 0.8, 0.84, 0.94, 1.04, 1.12, 1.16][f];
      const tilt = [0, 0.05, 0.07, 0.03, -0.03, -0.05, -0.02, 0.02, -0.02, -0.04, -0.03, -0.01][f];
      const c = Math.cos(tilt), sn = Math.sin(tilt);
      // the spine bends: points along the back rise by `arch`, most in the middle
      const T = (x, y) => {
        // (only between the hips and shoulders, so the legs keep their roots)
        const lx = x * str, ly = y + 48 - (y < -50 ? arch * Math.max(0, 1 - (x / 30) ** 2) : 0);
        return [lx * c - ly * sn, -48 + lift + lx * sn + ly * c];
      };
      const TP = (pts) => pts.map(([x, y]) => T(x, y));
      const FN = [[60, -16], [52, -5], [40, 0], [27.5, 0], [15, 0], [-2, -16], [24, -18], [30, -20], [46, -18], [56, -16], [62, -14], [62, -15]][f];
      const FF = [[52, -12], [46, -2], [46, -5], [33.5, 0], [21, 0], [4, -20], [18, -20], [24, -22], [40, -20], [50, -18], [56, -16], [56, -14]][f];
      const HN = [[-72, -22], [-52, -24], [-30, -20], [-14, -20], [2, -16], [12, -14], [16, 0], [3.5, 0], [-9, 0], [-21.5, -2], [-44, -10], [-66, -20]][f];
      const HF = [[-64, -26], [-46, -22], [-38, -18], [-20, -16], [-6, -18], [5, -16], [10, -4], [9, 0], [-3.5, 0], [-16, 0], [-34, -6], [-58, -24]][f];
      const tailA = [[-2.95, -2.75], [-2.9, -2.6], [-2.8, -2.3], [-2.7, -2.0], [-2.55, -1.8], [-2.4, -1.6], [-2.4, -1.7], [-2.5, -1.9], [-2.6, -2.2], [-2.75, -2.45], [-2.85, -2.6], [-2.95, -2.75]][f];
      const hind = ([px, py], col) => {
        const hip = T(-24, -47);
        // the hock sits behind the line from hip to paw, like a cat's folded hind leg
        // like the walk: a short, firm lower leg from paw to hock, pointing up toward the hip and
        // only slightly back, so the leg reads as one clean line instead of a zigzag
        const dx = hip[0] - px, dy = hip[1] - py, d = Math.hypot(dx, dy);
        // the thigh and shin take up nearly their full length, so the knee only bends a little
        const lo = Math.max(15, d - 39);
        const back = px < hip[0] - 10;
        const hock = [px + dx / d * lo - (back ? 1 : 3), py + dy / d * lo];
        // kicked out behind her the whole leg is one straight line, the knee just under it
        const [kx, ky, hx, hy] = back
          ? [lerp(hip[0], hock[0], 0.5), lerp(hip[1], hock[1], 0.5) + 2, hock[0], hock[1]]
          : ik(hip[0], hip[1], hock[0], hock[1], 21, 21, -1);
        paint(col);
        stroke(cb, [hip, [kx, ky]], 16, 10);
        stroke(cb, [[kx, ky], [hx, hy]], 8, 6.5);
        stroke(cb, [[hx, hy], [px, py - 1.5]], 6, 5.5);
        ell(cb, px + 2, py - 1.2, 5, 2.4);
      };
      const front = ([px, py], col) => {
        const sh = T(20, -49);
        // a reaching or planted paw has a straight wrist; a tucked one folds back under the chest
        const tucked = py < -8 && px < sh[0] + 16;
        const wrist = tucked ? (px < sh[0] - 6 ? [px + 8, py + 1] : [px + 7, py - 6]) : [px + (sh[0] - px) * 0.22 + (py < 0 ? 3 : 0), py + (sh[1] - py) * 0.22];
        const [ex, ey, wx, wy] = ik(sh[0], sh[1], wrist[0], wrist[1], 20, 22, 1);
        paint(col);
        stroke(cb, [sh, [ex, ey]], 12, 8.5);
        stroke(cb, [[ex, ey], [wx, wy]], 7.5, 6.5);
        stroke(cb, [[wx, wy], [px, py - 1.5]], 6, 5.5);
        ell(cb, px + 2, py - 1.2, 4.8, 2.4);
      };
      hind(HF, pal.far);
      front(FF, pal.far);
      paint(g);
      stroke(cb, TP(curlTail(-33, -53, 50, tailA[0], tailA[1], 0)), 9, 6.5);
      blob(cb, TP([[33, -53], [24, -64], [4, -61], [-18, -61], [-34, -57], [-38, -45], [-27, -37], [0, -37], [27, -39]]));
      // head held low and forward, ears swept back a little
      blob(cb, TP([[17, -59], [31, -73], [45, -69], [35, -47]]));
      const hd = T(42, -71), mz = T(51.5, -68);
      ell(cb, hd[0], hd[1], 11, 10);
      ell(cb, mz[0], mz[1], 3.8, 3.4);
      ear1 = TP([[33, -76], [31, -91], [41, -80]]);
      ear2 = TP([[41, -80], [43, -93], [50, -74]]);
      tri(cb, ...ear1); tri(cb, ...ear2);
      hind(HN, g);
      front(FN, g);
      eye = T(47, -72);
      sheen.push([...T(16, -59), 20], [...T(-22, -57), 18], [...T(39, -79), 11]);
    } else if (pose === 'walk') {
      // `ph` counts strides. The cycle is held on 8 frames, like a sprite sheet.
      const f = Math.floor(ph * 8) % 8, u = f / 8;
      const bob = [0, 1, 1, 0, 0, 1, 1, 0][f] * 1.6;   // the body dips twice per stride
      const hb = bob * 0.5;                            // the head stays steadier
      // A real cat's foot: planted and pushed back for 60% of the stride, then lifted and swung forward.
      const STRIDE = 34, LIFT = 9;
      const foot = (rest, off) => {
        const v = (u + off) % 1;
        if (v < 0.6) return [rest + STRIDE * (0.5 - v / 0.6), 0, false];
        const w = (v - 0.6) / 0.4;
        return [rest - STRIDE / 2 + STRIDE * w * w * (3 - 2 * w), -Math.sin(w * Math.PI) * LIFT, true];
      };
      // Hind leg: thigh forward to the knee, shin back to the hock, then down to the paw.
      const hind = (off, col) => {
        const hip = [-24, -47 + bob];
        const [px, py, swing] = foot(-22, off);
        const hock = swing ? [px - 9, py - 12] : [px - 5, py - 15];
        const [kx, ky, hx, hy] = ik(hip[0], hip[1], hock[0], hock[1], 21, 21, -1);
        paint(col);
        stroke(cb, [hip, [kx, ky]], 16, 10);
        stroke(cb, [[kx, ky], [hx, hy]], 8, 6.5);
        stroke(cb, [[hx, hy], [px, py - 1.5]], 6, 5.5);
        ell(cb, px + 2, py - 1.2, 5, 2.4);
      };
      // Front leg: nearly straight while planted; the paw curls back when it lifts.
      const front = (off, col) => {
        const sh = [20, -49 + bob];
        const [px, py, swing] = foot(25, off);
        const wrist = swing ? [px + 4, py - 6] : [px - 1, py - 7];
        const [ex, ey, wx, wy] = ik(sh[0], sh[1], wrist[0], wrist[1], 20, 22, 1);
        paint(col);
        stroke(cb, [sh, [ex, ey]], 12, 8.5);
        stroke(cb, [[ex, ey], [wx, wy]], 7.5, 6.5);
        stroke(cb, [[wx, wy], [px, py - 1.5]], 6, 5.5);
        ell(cb, px + 2, py - 1.2, 4.8, 2.4);
      };
      // lateral walk: near hind, near front, far hind, far front
      hind(0.5, pal.far);
      front(0.75, pal.far);
      paint(g);
      const sway = [0, 0.1, 0.18, 0.1, 0, -0.1, -0.18, -0.1][f];
      stroke(cb, curlTail(-33, -53 + bob, 52, -2.0, -0.35, sway), 9, 6.5);
      blob(cb, [[33, -53 + bob], [24, -64 + bob], [4, -61 + bob], [-18, -61 + bob], [-34, -57 + bob], [-38, -45 + bob], [-27, -37 + bob], [0, -37 + bob], [27, -39 + bob]]);
      blob(cb, [[17, -59 + bob], [29, -77 + hb], [43, -73 + hb], [35, -47 + bob]]);
      ell(cb, 40, -75 + hb, 11, 10);
      ell(cb, 49.5, -72 + hb, 3.8, 3.4);
      ear1 = [[32, -80 + hb], [34, -96 + hb], [41, -83 + hb]];
      ear2 = [[40, -84 + hb], [47, -96 + hb], [49, -77 + hb]];
      tri(cb, ...ear1); tri(cb, ...ear2);
      hind(0, g);
      front(0.25, g);
      eye = [45, -76 + hb];
      sheen.push([16, -59 + bob, 20], [-22, -57 + bob, 18], [37, -83 + hb, 11], [-26, -41 + bob, 10]);
    } else {
      // `ph` is time here. Breathing is two held frames: the chest and head rise
      // by exactly one sprite pixel, then settle, like an idle loop in an old game.
      const px1 = 1 / s;
      const breath = Math.floor(ph / 7) % 2 ? px1 : 0;
      const br = -breath;
      const tw = [0, 1, 2, 1][Math.floor(ph / 4) % 4] - 1;   // tail tip, in held frames
      const ear = Math.floor(ph / 5) % 9 === 0 ? px1 : 0;    // an ear flick now and then
      paint(pal.far);
      stroke(cb, [[16, -38], [18, 0]], 8, 7);
      paint(g);
      if (pose === 'perch') stroke(cb, [[-20, -6], [-26, 4], [-27, 18], [-25, 30], [-22 + tw * 3, 40]], 8.5, 6);
      else stroke(cb, [[-24, -4], [-36, -2], [-46, -4], [-52, -10 - tw * 2], [-51 + tw, -17 - tw * 2]], 8.5, 6);
      ell(cb, -9, -17, 20, 17);
      blob(cb, [[-22, -20], [-16, -42], [-3, -56 + br], [9, -62 + br], [21 + breath * 0.6, -55 + br], [22 + breath, -32], [18, -6], [-4, -2]]);
      stroke(cb, [[12, -36], [13.5, 0]], 9, 7.5);
      ell(cb, 16, -1.6, 5.5, 2.6);
      ell(cb, 15, -71 + br, 12, 11);
      ell(cb, 25.5, -68 + br, 4, 3.6);
      ear1 = [[6, -76 + br], [8 - ear, -89 + br + ear], [14, -80 + br]];
      ear2 = [[15, -81 + br], [21, -89 + br], [24, -73 + br]];
      tri(cb, ...ear1); tri(cb, ...ear2);
      eye = [20.5, -72 + br];
      sheen.push([4, -50 + br, 18], [-14, -26, 16], [12, -80 + br, 10]);
    }

    // blue sheen where light catches the fur, only on the cat
    cb.globalCompositeOperation = 'source-atop';
    for (const [hx, hy, r] of sheen) {
      const rg = cb.createRadialGradient(hx, hy, 0, hx, hy, r);
      rg.addColorStop(0, pal.sheen); rg.addColorStop(1, 'rgba(0,0,0,0)');
      cb.fillStyle = rg; cb.fillRect(hx - r, hy - r, r * 2, r * 2);
    }
    cb.globalCompositeOperation = 'source-over';
    // orange inner ears, amber eye
    const inner = (t) => { const c = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3]; return t.map((p) => [lerp(p[0], c[0], 0.42), lerp(p[1], c[1], 0.42) + 1.2]); };
    paint(pal.ear); tri(cb, ...inner(ear1));
    if (!blink) {
      paint(pal.eye); ell(cb, eye[0], eye[1], 2.6, 2.1);
      paint('#140a02'); ell(cb, eye[0] + 0.8, eye[1], 0.9, 1.8);
    } else { paint('#05060a'); stroke(cb, [[eye[0] - 2.5, eye[1]], [eye[0] + 2.5, eye[1]]], 1.2, 1.2); }
    // rim light: the cat's own shape minus itself shifted down leaves its top edges
    cb.setTransform(1, 0, 0, 1, 0, 0);
    rb.globalCompositeOperation = 'source-over';
    rb.clearRect(0, 0, rimBuf.width, rimBuf.height);
    rb.drawImage(catBuf, 0, 0);
    rb.globalCompositeOperation = 'source-in';
    rb.fillStyle = pal.rim; rb.fillRect(0, 0, rimBuf.width, rimBuf.height);
    rb.globalCompositeOperation = 'destination-out';
    rb.drawImage(catBuf, -dir * 0.8, 1.6);
    cb.globalCompositeOperation = 'source-atop';
    cb.drawImage(rimBuf, 0, 0);
    cb.translate(ox, oy); cb.scale(dir * s, s);
    // soft ground shadow under the paws
    cb.globalCompositeOperation = 'destination-over';
    paint(pal.shadow);
    if (pose !== 'perch') ell(cb, pose === 'sit' ? -6 : 2, 1.5, pose === 'sit' ? 32 : 40, 2.5);
    cb.setTransform(1, 0, 0, 1, 0, 0);
    cb.globalCompositeOperation = 'source-over';
    dither(cb, 0, 0, bw, bh, 7, true);
    ctx.imageSmoothingEnabled = false;
    const sx = Math.round((x - ox * cell) / cell) * cell, sy = Math.round((y - oy * cell) / cell) * cell;
    ctx.drawImage(catBuf, 0, 0, bw, bh, sx, sy, bw * cell, bh * cell);
  }

  /* ================= crows ================= */
  const CROW = [
    ['X.........X', 'XX.......XX', '.XX.....XX.', '..XXXXXXX..', '....XXX....', '.....X.....'],
    ['...........', '...........', 'XXX.....XXX', '..XXXXXXX..', '....XXX....', '.....X.....'],
    ['...........', '...........', '...........', '..XXXXXXX..', '.XX.XXX.XX.', 'XX...X...XX'],
  ];
  function drawCrow(ctx, x, y, s, f, col) {
    ctx.fillStyle = col;
    const rows = CROW[f];
    for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows[j].length; i++)
      if (rows[j][i] === 'X') ctx.fillRect(Math.round(x + i * s), Math.round(y + (j - 3) * s), s, s);
  }

  /* ================= loader ================= */
  const loader = $('#loader');
  // the loader: her face builds itself square by square from the middle out, like a new world loading
  const FACE_HALF = [
    '.K.........', '.KK........', '.KFK.......', '.KPFK......', '.KPPFK.....', '.KPPFFKKKKK',
    '.KPFFFFFHFF', 'KFFFFFFFHFF', 'KFFFFFFFFFF', 'KFFFKKKFFFF', 'KFFKepEKFFF', 'KFFKEpEKFFF',
    'KFFKEpEKFFF', 'KFFFKKKFFFF', 'KDFFFFFFFFN', 'WWDFFFFFFFK', 'KDDFFFFFKKF', 'WWDDFFFFFFF',
    '.KDDDFFFFFF', '..KKDDDDDDD', '....KKKKKKK',
  ];
  const FACE_COL = { K: '#010203', F: '#20263a', H: '#4a5578', D: '#10131c', P: '#e2672c', E: '#ffb020', e: '#fff1c2', p: '#010203', N: '#ff7a8a', W: '#8f9bb3' };
  const lface = $('#loader-face');
  const lfx = lface.getContext('2d');
  const FG = 27, FP = 12;                                    // grid cells and pixels per cell
  lface.width = lface.height = FG * FP;
  const faceCells = [];
  {
    const rows = FACE_HALF.map((r) => r + [...r].reverse().join(''));
    const ox = Math.floor((FG - rows[0].length) / 2), oy = Math.floor((FG - rows.length) / 2) + 1;
    const c = (FG - 1) / 2;
    for (let y = 0; y < FG; y++) for (let x = 0; x < FG; x++) {
      const ch = rows[y - oy]?.[x - ox];
      const ring = Math.max(Math.abs(x - c), Math.abs(y - c)), ang = Math.atan2(y - c, x - c);
      if (!FACE_COL[ch]) continue;                              // only her own pixels build; the ground stays plain
      faceCells.push({ x, y, col: FACE_COL[ch], k: ring + (ang + Math.PI) / (Math.PI * 2) + Math.random() * 0.6 });
    }
    faceCells.sort((a, b) => a.k - b.k);
    faceCells.forEach((cell, i) => { cell.at = i / faceCells.length; });
  }
  function drawLoaderFace(p) {                                   // p: 0 to 1
    lfx.clearRect(0, 0, lface.width, lface.height);
    for (const cell of faceCells) {
      const t = (p * 1.18 - cell.at * 0.92) / 0.18;           // 0 = not started, 1 = settled
      if (t <= 0) continue;
      const x = cell.x * FP, y = cell.y * FP;
      if (t < 1) { lfx.fillStyle = t < 0.5 ? '#1f3a33' : '#2f6b5c'; lfx.fillRect(x + 1, y + 1, FP - 2, FP - 2); }
      else { lfx.fillStyle = cell.col; lfx.fillRect(x, y, FP, FP); }
    }
  }
  const LOAD_STEPS = ['Generating world', 'Building the rooftop', 'Flooding the sewer', 'Wiring the city', 'Growing the jungle'];
  let loaded = false;
  const t0 = performance.now();
  const minLoad = RM ? 200 : 3200;
  const logoImg = $('#name img');
  Promise.all([
    document.fonts.ready,
    logoImg.decode ? logoImg.decode().catch(() => {}) : Promise.resolve(),
    new Promise((res) => (document.readyState === 'complete' ? res() : addEventListener('load', res))),
  ]).then(() => { layout(); loaded = true; });

  /* ================= scene state ================= */
  const stage = $('#stage');
  const rooftop = $('#rooftop');
  const backLayer = $('#layer-back');
  const frontLayer = $('#layer-front');
  const logo = $('#name');
  const dusk = $('#dusk');
  const hudScroll = $('#hud-scroll');
  const huds = document.querySelectorAll('#stage .hud');
  const cityCanvas = $('#city');
  const perchCanvas = $('#perch');
  const terrCanvas = $('#terrace');
  const foreCanvas = $('#terrace-fore');
  const catCanvas = $('#cat');
  const crowCanvas = $('#crows');
  const sewerSec = $('#sewer');
  const sewerStage = $('#sewer-stage');
  const sewerBg = $('#sewer-bg');
  const sewerCat = $('#sewer-cat');
  const controls = $('#controls');
  const world = $('#world');
  const hangers = $('#hangers');
  const levelToast = $('#level-toast');
  const titleCard = $('#title-card');

  const PX = 2;
  // K is how big the cat is drawn; KP is the scale the world's physics use (jump height, gravity,
  // the level's platforms). The cat is drawn at CAT_SIZE of the physics scale on every page,
  // and walks a little slower than before so her smaller legs keep an easy rhythm.
  const CAT_SIZE = 0.62, PACE = 0.8;
  let phone = false, short = false, K = 1.1, KP = 1.1;   // short: a phone held sideways, wide but low
  let cctx, tctx, fctx, kctx, catx, pctx, sctx, sk;
  let SW = 0, SH = 0, sewerBuf = null, pipeBuf = null, farBuf = null;
  const FAR = 0.55; // how fast the chamber behind the wall moves against the wall
  let W = 0, H = 0, VW = 0, VH = 0, ledge = 0;
  let BB = null;
  let cityOff, cityOn, terrBack, terrFore;
  let blinkers = [], signs = [], rain = [];
  let perch = null;

  const cat = { x: -999, dir: 1, target: null, pose: 'sit', ph: 0, t: 0, jy: 0, vy: 0, still: 0, chasing: false, entered: false, blinkT: 3 };
  const sc = { x: 0, dir: 1, target: null, pose: 'sit', ph: 0, t: 0, jy: 0, vy: 0, still: 1, blinkT: 2, state: 'wait', landT: 0, on: -1, inv: 0 };
  const keys = { l: false, r: false, run: false };
  let crows = [];
  let litAt = 0;
  let level = 0;
  let dip = 0;
  let lastP = 0;
  let mx = 0, my = 0, tmx = 0, tmy = 0;

  /* --------- billboard geometry (CSS px) --------- */
  function placeBillboard() {
    const ratio = phone ? 1.5 : 1.72;
    let pw = phone ? VW * 0.8 : Math.min(VW * 0.42, 820);
    let ph = pw / ratio;
    const top = phone ? VH * 0.18 : VH * 0.15;
    const maxH = VH * (phone ? 0.26 : 0.36);
    if (ph > maxH) { ph = maxH; pw = ph * ratio; }
    const left = phone ? (VW - pw) / 2 : VW * 0.53 - pw / 2;
    BB = { left, top, w: pw, h: ph };
    const lw = pw * 0.84, lh = lw / 1.51;
    Object.assign(logo.style, { left: `${left + (pw - lw) / 2}px`, top: `${top + (ph - lh) / 2}px`, width: `${lw}px` });
    // a smaller cat sits on the top edge, tail hanging over the face
    const pk = KP * (phone ? 0.55 : 0.6);
    const cw = Math.ceil(170 * pk), ch = Math.ceil(150 * pk);
    perchCanvas.width = cw; perchCanvas.height = ch;
    Object.assign(perchCanvas.style, { width: `${cw}px`, height: `${ch}px`, left: `${left + pw * 0.8 - cw / 2}px`, top: `${top - 6 - 120 * pk}px` });
    pctx = perchCanvas.getContext('2d', { willReadFrequently: true });
    perch = { k: pk, x: cw / 2, y: 120 * pk, ph: 0, blinkT: 2 };
  }

  /* --------- city: shaded, fogged, bloomed, then dithered --------- */
  function buildCity() {
    const [c, x] = makeBuf(W, H);
    const [e, ex] = makeBuf(W, H); // emissive, for bloom
    const R = rng(11);

    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#020807'); g.addColorStop(0.3, '#0a241f'); g.addColorStop(0.58, '#2a5a47');
    g.addColorStop(0.78, '#5b7c4f'); g.addColorStop(1, '#7a6236');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    glow(x, W * 0.22, H * 0.72, W * 0.45, 'rgba(255,170,80,0.22)');
    glow(x, W * 0.78, H * 0.6, W * 0.5, 'rgba(120,255,210,0.14)');
    for (const [bxp, a] of [[0.12, 0.13], [0.9, 0.09]]) {
      const bw = W * 0.05, cx = W * bxp;
      const hg = x.createLinearGradient(cx - bw, 0, cx + bw, 0);
      hg.addColorStop(0, 'rgba(140,210,255,0)'); hg.addColorStop(0.5, `rgba(140,210,255,${a})`); hg.addColorStop(1, 'rgba(140,210,255,0)');
      x.fillStyle = hg; x.fillRect(cx - bw, 0, bw * 2, H);
    }

    blinkers = []; signs = [];
    const neon = ['#ff7a2a', '#36e0e8', '#b8ff3a', '#ff3fa4', '#ffd23a', '#ff3b30', '#8f7bff'];

    function layer(i) {
      const n = i / 4, depth = 1 - n;
      const body = mix('#06100e', '#3f6a52', depth * 0.82);
      const shade = mix('#06100e', '#2f5543', depth * 0.82);
      const lit = mix(body, '#d49255', 0.18 * (1 - depth));
      const topMin = lerp(0.2, 0.46, n), topSpan = lerp(0.24, 0.28, n);
      let bx = -Math.floor(R() * 20);
      while (bx < W) {
        const w = Math.floor(lerp(8, 34, n) + R() * lerp(16, 70, n));
        const top = Math.floor(H * (topMin + R() * topSpan));
        x.fillStyle = body; x.fillRect(bx, top, w, H - top);
        x.fillStyle = lit; x.fillRect(bx, top, Math.max(1, Math.floor(w * 0.22)), H - top);
        x.fillStyle = shade; x.fillRect(bx + Math.floor(w * 0.7), top, Math.ceil(w * 0.3), H - top);
        x.fillStyle = body;
        if (R() < 0.45) { const sw = Math.floor(w * (0.35 + R() * 0.35)), sh = 3 + Math.floor(R() * 10); x.fillRect(bx + Math.floor((w - sw) * R()), top - sh, sw, sh); }
        if (R() < 0.35) { const tx = bx + Math.floor(R() * Math.max(1, w - 8)); x.fillRect(tx, top - 9, 8, 7); x.fillRect(tx + 1, top - 2, 1, 2); x.fillRect(tx + 6, top - 2, 1, 2); }
        if (R() < 0.4) {
          const ax = bx + 2 + Math.floor(R() * Math.max(1, w - 4)), ah = 6 + Math.floor(R() * 16);
          x.fillRect(ax, top - ah, 1, ah);
          if (R() < 0.6) blinkers.push({ x: ax, y: top - ah - 1, w: 1, h: 1, on: true, col: '#ff4a3a', off: body, beacon: true });
        }
        const wc = R() < 0.75 ? '#ffb35a' : R() < 0.5 ? '#9ff3e8' : '#fff2d6';
        const p = lerp(0.12, 0.2, n) * (0.4 + R());
        const gx = i < 2 ? 3 : 5, gy = i < 2 ? 4 : 6, ww = i < 2 ? 1 : 2, wh = i < 2 ? 1 : 3;
        for (let wy = top + 3; wy < H - 2; wy += gy) for (let wx = bx + 2; wx < bx + w - 2; wx += gx) {
          if (R() >= p) continue;
          x.globalAlpha = lerp(0.35, 1, n);
          x.fillStyle = wc; x.fillRect(wx, wy, ww, wh);
          x.globalAlpha = 1;
          if (i >= 2) { ex.fillStyle = wc; ex.fillRect(wx, wy, ww, wh); }
          if (i >= 2 && R() < 0.05) blinkers.push({ x: wx, y: wy, w: ww, h: wh, on: true, col: wc, off: body });
        }
        if (i >= 2 && R() < 0.5) {
          const vertical = R() < 0.7;
          const sw = vertical ? Math.round(lerp(5, 11, n)) : Math.round(lerp(14, 30, n));
          const sh = vertical ? Math.round(lerp(22, 64, n) * (0.6 + R() * 0.6)) : Math.round(lerp(6, 11, n));
          const sx = vertical ? (R() < 0.5 ? bx - 2 : bx + w - sw + 2) : bx + Math.floor(R() * Math.max(1, w - sw));
          const sy = top + 6 + Math.floor(R() * Math.max(1, (H * 0.78 - top) * 0.5));
          const col = neon[Math.floor(R() * neon.length)];
          for (const ctx of [x, ex]) { ctx.fillStyle = col; ctx.fillRect(sx, sy, sw, sh); }
          x.fillStyle = mix(col, '#000000', 0.65);
          if (vertical) { for (let yy = sy + 2; yy < sy + sh - 2; yy += 4) if (R() < 0.85) x.fillRect(sx + 1 + Math.floor(R() * 2), yy, sw - 2 - Math.floor(R() * 2), 2); }
          else { for (let xx = sx + 2; xx < sx + sw - 2; xx += 3) if (R() < 0.7) x.fillRect(xx, sy + 2, 2, sh - 4); }
          if (R() < 0.5) signs.push({ x: sx, y: sy, w: sw, h: sh, dark: mix(col, '#000000', 0.75), off: 0 });
        }
        bx += w + (R() < 0.3 ? 1 + Math.floor(R() * 4) : 0);
      }
      const fg = x.createLinearGradient(0, H * 0.35, 0, H);
      fg.addColorStop(0, 'rgba(70,120,95,0)'); fg.addColorStop(1, `rgba(90,130,95,${0.32 * depth + 0.08})`);
      x.fillStyle = fg; x.fillRect(0, H * 0.35, W, H * 0.65);
    }

    for (let i = 0; i < 4; i++) layer(i);

    // the billboard rig: column, pipe, catwalk, frame, lamp arms
    const b = { x: Math.round(BB.left / PX), y: Math.round(BB.top / PX), w: Math.round(BB.w / PX), h: Math.round(BB.h / PX) };
    const steel = '#0b1311', steelLit = '#2b3a34';
    const colX = b.x + Math.round(b.w * 0.2), colW = Math.max(6, Math.round(b.w * 0.06));
    const cg = x.createLinearGradient(colX, 0, colX + colW, 0);
    cg.addColorStop(0, steelLit); cg.addColorStop(0.35, '#1b2622'); cg.addColorStop(1, '#050908');
    x.fillStyle = cg; x.fillRect(colX, b.y + b.h, colW, H);
    x.fillStyle = steel; x.fillRect(colX + colW, b.y + b.h + Math.round(b.h * 0.35), Math.round(b.w * 0.25), Math.max(3, colW >> 1));
    const cwY = b.y + b.h + 2, cwH = Math.max(5, Math.round(b.h * 0.08));
    x.fillStyle = steel; x.fillRect(b.x - 6, cwY, b.w + 12, cwH);
    x.fillStyle = '#16211d';
    for (let xx = b.x - 6; xx < b.x + b.w + 6; xx += cwH * 2) {
      for (let k = 0; k < cwH; k++) { x.fillRect(xx + k, cwY + k, 1, 1); x.fillRect(xx + cwH * 2 - k, cwY + k, 1, 1); }
    }
    x.fillStyle = steel;
    x.fillRect(b.x - 6, cwY - 6, b.w + 12, 1);
    for (let xx = b.x - 6; xx <= b.x + b.w + 6; xx += 10) x.fillRect(xx, cwY - 6, 1, 6);
    x.fillStyle = '#070c0b'; x.fillRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6);
    const lamps = phone ? 3 : 4;
    const lampPos = [];
    for (let i = 0; i < lamps; i++) {
      const lx = Math.round(b.x + b.w * (i + 0.5) / lamps), ly = b.y - Math.max(10, Math.round(b.h * 0.16));
      x.fillStyle = steel;
      x.fillRect(lx, ly + 2, 1, b.y - ly - 2);
      x.fillRect(lx - 4, ly, 9, 3);
      lampPos.push([lx, ly]);
    }

    layer(4); // nearest skyline, in front of the rig's base

    x.strokeStyle = '#030706'; x.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const y0 = H * (0.42 + R() * 0.25), y1 = H * (0.42 + R() * 0.25), sag = 8 + R() * 20;
      x.beginPath(); x.moveTo(0, y0); x.quadraticCurveTo(W / 2, (y0 + y1) / 2 + sag * 2, W, y1); x.stroke();
    }

    bloom(x, e, 0.6, false);

    // OFF: the board is a dark slab
    const [off, ox] = makeBuf(W, H);
    ox.drawImage(c, 0, 0);
    let pg = ox.createLinearGradient(0, b.y, 0, b.y + b.h);
    pg.addColorStop(0, '#26302c'); pg.addColorStop(1, '#141b18');
    ox.fillStyle = pg; ox.fillRect(b.x, b.y, b.w, b.h);
    ox.fillStyle = '#3b4642';
    for (const [lx, ly] of lampPos) ox.fillRect(lx - 4, ly + 1, 9, 2);

    // ON: floodlit white board, light cones, haze halo, bloom
    const [on, nx] = makeBuf(W, H);
    nx.drawImage(c, 0, 0);
    glow(nx, b.x + b.w / 2, b.y + b.h * 0.45, b.w * 0.95, 'rgba(215,255,235,0.42)');
    for (const [lx, ly] of lampPos) {
      const cg2 = nx.createLinearGradient(0, ly, 0, b.y + b.h * 0.6);
      cg2.addColorStop(0, 'rgba(255,255,240,0.55)'); cg2.addColorStop(1, 'rgba(255,255,240,0)');
      nx.fillStyle = cg2;
      nx.beginPath(); nx.moveTo(lx - 3, ly + 3); nx.lineTo(lx + 4, ly + 3); nx.lineTo(lx + b.w * 0.16, b.y + b.h * 0.6); nx.lineTo(lx - b.w * 0.16, b.y + b.h * 0.6); nx.fill();
    }
    pg = nx.createLinearGradient(0, b.y, 0, b.y + b.h);
    pg.addColorStop(0, '#ffffff'); pg.addColorStop(0.55, '#f1f5ec'); pg.addColorStop(1, '#c9d4c6');
    nx.fillStyle = pg; nx.fillRect(b.x, b.y, b.w, b.h);
    const vg = nx.createLinearGradient(b.x, 0, b.x + b.w, 0);
    vg.addColorStop(0, 'rgba(20,50,40,0.16)'); vg.addColorStop(0.12, 'rgba(20,50,40,0)'); vg.addColorStop(0.88, 'rgba(20,50,40,0)'); vg.addColorStop(1, 'rgba(20,50,40,0.16)');
    nx.fillStyle = vg; nx.fillRect(b.x, b.y, b.w, b.h);
    const G = rng(4); // grime: rain streaks and stains on the face
    for (let i = 0; i < b.w / 3; i++) {
      nx.fillStyle = `rgba(40,50,40,${0.04 + G() * 0.08})`;
      nx.fillRect(b.x + Math.floor(G() * b.w), b.y + Math.floor(G() * b.h * 0.6), 1, Math.floor(G() * b.h * 0.5));
    }
    for (let i = 0; i < 5; i++) glow(nx, b.x + G() * b.w, b.y + G() * b.h, 4 + G() * 10, 'rgba(60,60,40,0.12)');
    nx.fillStyle = '#ffffff';
    for (const [lx, ly] of lampPos) nx.fillRect(lx - 4, ly + 1, 9, 2);
    nx.fillStyle = 'rgba(230,255,240,0.5)'; nx.fillRect(b.x - 6, cwY, b.w + 12, 1);
    const [pe, pex] = makeBuf(W, H);
    pex.fillStyle = '#ffffff'; pex.fillRect(b.x, b.y, b.w, b.h);
    bloom(nx, pe, 0.55);

    dither(ox, 0, 0, W, H, 7, false);
    dither(nx, 0, 0, W, H, 7, false);
    cityOff = off; cityOn = on;

    const R2 = rng(5);
    rain = Array.from({ length: Math.round(W * H / 700) }, () => ({ x: R2() * W, y: R2() * H, l: 4 + R2() * 6, v: 220 + R2() * 160 }));
  }

  /* --------- terrace: red-lit scaffold, cables, machinery --------- */
  function buildTerrace() {
    ledge = Math.round(H * (phone ? 0.8 : 0.79));
    const [bc, bx] = makeBuf(W, H);
    const [fc, fx] = makeBuf(W, H);
    const [ec, ex] = makeBuf(W, H);
    const R = rng(3);
    const bh = 9;
    const below = H - ledge;

    bx.fillStyle = '#0d0302'; bx.fillRect(0, ledge, W, below);
    const posts = [];
    for (let px = Math.round(W * 0.2); px < W; px += Math.round(W * (phone ? 0.3 : 0.17))) posts.push(px);
    bx.strokeStyle = '#2a0906'; bx.lineWidth = 3;
    for (let i = 0; i < posts.length - 1; i++) {
      bx.beginPath(); bx.moveTo(posts[i], ledge + bh); bx.lineTo(posts[i + 1], H); bx.stroke();
      bx.beginPath(); bx.moveTo(posts[i + 1], ledge + bh); bx.lineTo(posts[i], H); bx.stroke();
    }
    const railY = ledge + Math.round(below * 0.55);
    const rg = bx.createLinearGradient(0, railY, 0, railY + 5);
    rg.addColorStop(0, '#a8402a'); rg.addColorStop(1, '#2a0906');
    bx.fillStyle = rg; bx.fillRect(0, railY, W, 5);
    for (const px of posts) {
      const pg = bx.createLinearGradient(px, 0, px + 7, 0);
      pg.addColorStop(0, '#b4482c'); pg.addColorStop(0.4, '#4a1209'); pg.addColorStop(1, '#170403');
      bx.fillStyle = pg; bx.fillRect(px, ledge + bh, 7, below);
    }
    const nx0 = Math.round(W * 0.34), nx1 = Math.round(W * 0.7);
    if (!phone) for (const ctx of [bx, ex]) {
      ctx.fillStyle = '#c8fbff';
      ctx.fillRect(nx0, railY + 9, nx1 - nx0, 1);
    }
    bx.strokeStyle = '#120403'; bx.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      const a = R() * W, d = (R() - 0.5) * W * 0.5, sag = 10 + R() * below * 0.5;
      bx.beginPath(); bx.moveTo(a, ledge + bh); bx.quadraticCurveTo(a + d / 2, ledge + bh + sag, a + d, ledge + bh); bx.stroke();
    }
    // the beam the cat walks on: lit top, rusted face, rivets
    const tg = bx.createLinearGradient(0, 0, W, 0);
    tg.addColorStop(0, '#6a2514'); tg.addColorStop(0.55, '#f0a06a'); tg.addColorStop(1, '#7a2c16');
    bx.fillStyle = tg; bx.fillRect(0, ledge, W, 3);
    const fg = bx.createLinearGradient(0, ledge + 3, 0, ledge + bh);
    fg.addColorStop(0, '#7c2614'); fg.addColorStop(1, '#250705');
    bx.fillStyle = fg; bx.fillRect(0, ledge + 3, W, bh - 3);
    bx.fillStyle = '#1a0503'; bx.fillRect(0, ledge + bh, W, 1);
    bx.fillStyle = '#c0603a';
    for (let xx = 6; xx < W; xx += 14) bx.fillRect(xx, ledge + 5, 1, 1);
    const red = bx.createRadialGradient(W * 0.15, H, 0, W * 0.15, H, W * 0.7);
    red.addColorStop(0, 'rgba(255,60,30,0.32)'); red.addColorStop(1, 'rgba(255,60,30,0)');
    bx.globalCompositeOperation = 'lighter';
    bx.fillStyle = red; bx.fillRect(0, ledge, W, below);
    bx.globalCompositeOperation = 'source-over';
    // the way down: a big drain pipe at the right end of the beam, lit from inside,
    // with a neon sign over it pointing in
    {
      const pr = Math.round(H * (phone ? 0.07 : 0.09)), pcx = W - Math.round(pr * 1.5), pcy = ledge - pr;   // the pipe reaches well out over the beam
      const body = bx.createLinearGradient(0, pcy - pr, 0, pcy + pr);
      body.addColorStop(0, '#6d7a74'); body.addColorStop(0.35, '#3a4541'); body.addColorStop(1, '#141a18');
      bx.fillStyle = body; bx.fillRect(pcx, pcy - pr - 2, W - pcx, pr * 2 + 2);
      bx.fillStyle = '#4c5853'; bx.beginPath(); bx.ellipse(pcx, pcy, pr * 0.45, pr + 2, 0, 0, Math.PI * 2); bx.fill();
      bx.fillStyle = '#020504'; bx.beginPath(); bx.ellipse(pcx, pcy, pr * 0.36, pr * 0.88, 0, 0, Math.PI * 2); bx.fill();
      // a faint teal light deep inside, pooled at the bottom of the pipe
      const ig = bx.createRadialGradient(pcx + pr * 0.1, pcy + pr * 0.7, 0, pcx + pr * 0.1, pcy + pr * 0.7, pr * 0.8);
      ig.addColorStop(0, 'rgba(110,255,215,0.45)'); ig.addColorStop(1, 'rgba(110,255,215,0)');
      bx.save(); bx.beginPath(); bx.ellipse(pcx, pcy, pr * 0.36, pr * 0.88, 0, 0, Math.PI * 2); bx.clip();
      bx.fillStyle = ig; bx.fillRect(pcx - pr, pcy - pr, pr * 2, pr * 2); bx.restore();
      for (let k = -2; k <= 2; k++) { bx.fillStyle = '#0c1210'; bx.fillRect(pcx - 1 + Math.abs(k), pcy + k * pr * 0.3, 2, 1); } // grate bars
      bx.fillStyle = '#88958f'; bx.fillRect(pcx, pcy - pr - 2, W - pcx, 1);
      // the sign: a dark box on a bracket, SEWER and an arrow in teal neon
      const sw = Math.round(pr * 2.3), sh = Math.round(pr * 0.7), sx = phone ? pcx - pr * 0.6 - sw : Math.min(W - sw - 4, pcx - Math.round(sw * 0.3)),
        sy = phone ? pcy - Math.round(sh * 0.2) : pcy - pr - sh - Math.round(pr * 0.5);   // on a phone the text panel covers the air above the pipe, so the sign stands beside it
      bx.fillStyle = '#060c0b'; bx.fillRect(sx, sy, sw, sh);
      bx.fillStyle = '#1b2724'; if (phone) bx.fillRect(sx + Math.round(sw / 2), sy + sh, 1, ledge - sy - sh); else bx.fillRect(sx + Math.round(sw / 2), sy + sh, 1, pcy - pr - sy - sh - 2);
      // the glow goes in softly behind; the letters stay crisp on top
      ex.fillStyle = 'rgba(110,255,215,0.35)'; ex.fillRect(sx + 2, sy + 2, sw - 4, sh - 4);
      for (const ctx of [bx]) {
        ctx.fillStyle = '#9dffe4'; ctx.font = `${Math.max(8, Math.round(sh * 0.62))}px VT323, monospace`; ctx.textBaseline = 'middle';
        ctx.fillText('SEWER', sx + 3, sy + sh / 2 + 1);
        const ax0 = sx + sw - Math.round(sh * 0.95), ay = sy + Math.round(sh / 2);
        ctx.fillRect(ax0, ay, Math.round(sh * 0.6), 1);
        for (let i = 0; i < 3; i++) { ctx.fillRect(ax0 + Math.round(sh * 0.6) - i - 1, ay - i, 1, 1); ctx.fillRect(ax0 + Math.round(sh * 0.6) - i - 1, ay + i, 1, 1); }
      }
    }
    bloom(bx, ec, 1);

    // foreground: machinery the cat steps out from, and heavy cables
    const mw = Math.round(W * (phone ? 0.2 : 0.13)), mh = Math.round(H * 0.2);
    const mg = fx.createLinearGradient(0, ledge - mh, 0, H);
    mg.addColorStop(0, '#8e2e18'); mg.addColorStop(0.25, '#3c0e07'); mg.addColorStop(1, '#100302');
    fx.fillStyle = mg; fx.fillRect(0, ledge - mh, mw, H - ledge + mh);
    fx.fillStyle = '#d0703f'; fx.fillRect(0, ledge - mh, mw, 1);
    fx.fillStyle = '#1c0503';
    for (let yy = ledge - mh + 6; yy < ledge - 6; yy += 3) fx.fillRect(4, yy, mw - 14, 1);
    fx.fillStyle = '#0a0201'; fx.beginPath(); fx.arc(mw * 0.45, ledge + below * 0.3, Math.min(mw, below) * 0.28, 0, 7); fx.fill();
    fx.fillStyle = '#6a2213'; fx.fillRect(mw - 6, ledge - mh - 14, 3, 14); fx.fillRect(mw - 12, ledge - mh - 16, 12, 3);
    fx.fillStyle = '#b8ff3a'; fx.fillRect(mw - 8, ledge - mh + 6, 2, 2);

    function cable(x0, y0, x1, y1, sag, w) {
      fx.strokeStyle = '#090202'; fx.lineWidth = w;
      fx.beginPath(); fx.moveTo(x0, y0); fx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + sag, x1, y1); fx.stroke();
      fx.strokeStyle = 'rgba(220,110,60,0.55)'; fx.lineWidth = 1;
      fx.beginPath(); fx.moveTo(x0, y0 - w / 2); fx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + sag - w / 2, x1, y1 - w / 2); fx.stroke();
    }
    cable(-10, H * 0.2, W * 0.26, H + 10, H * 0.06, 6);
    cable(-10, H * 0.32, W * 0.14, H + 10, H * 0.03, 3);
    cable(W * 0.88, -10, W + 10, H * 0.34, H * 0.05, 5);
    cable(W * 0.8, H + 10, W + 10, H * 0.62, -H * 0.02, 4);

    dither(bx, 0, 0, W, H, 6, false);
    dither(fx, 0, 0, W, H, 6, true);
    terrBack = bc; terrFore = fc;
  }

  /* --------- chapter 1: the projects, a side-scrolling level under the city --------- */
  // The world is several screens wide. The floor runs right from the drain, stops at a
  // deep pit with televisions hanging over it on cables, and starts again on the far
  // side, where the project screens are. The camera follows the cat.
  const L = { ww: 0, fl: 0, drain: 0, pitL: 0, pitR: 0, finish: 0, u: 1, plats: [], decor: [] };
  let camX = 0;
  let tvWall = [];

  // ---- the graffiti wall where she lands: years of paint, GO RIGHT the newest piece on top ----
  // a shape (white on clear) grown outward by r, in one colour: outlines and the 3D block are made from these
  function grow(M, r, col) {
    const [o, ox] = makeBuf(M.width, M.height);
    for (const rr of r > 3 ? [r, r * 0.6, r * 0.3] : [r]) {
      const n = Math.max(10, Math.round(rr * 2.2));
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; ox.drawImage(M, Math.cos(a) * rr, Math.sin(a) * rr); }
    }
    ox.drawImage(M, 0, 0);
    ox.globalCompositeOperation = 'source-in'; ox.fillStyle = col; ox.fillRect(0, 0, M.width, M.height);
    return o;
  }
  function tint(M, fill) {
    const [o, ox] = makeBuf(M.width, M.height);
    ox.drawImage(M, 0, 0); ox.globalCompositeOperation = 'source-in'; ox.fillStyle = fill; ox.fillRect(0, 0, M.width, M.height);
    ox.globalCompositeOperation = 'source-over';
    return [o, ox];
  }
  // a finished piece: 3D block, outer outline, inner line, then its fill (with drips) on top
  function piece(ctx, M, fill, o) {
    const outer = grow(M, o.outer, o.outerCol), inner = grow(M, o.inner, o.innerCol);
    ctx.save(); ctx.globalAlpha = 0.28; ctx.filter = `blur(${Math.round(o.outer)}px)`; ctx.drawImage(grow(M, o.outer, o.glow || o.outerCol), 0, 0); ctx.restore(); // overspray
    const block = grow(M, o.outer, o.depthCol);
    for (let k = Math.round(o.depth); k > 0; k--) ctx.drawImage(block, k, k * 0.9);
    ctx.drawImage(outer, 0, 0); ctx.drawImage(inner, 0, 0); ctx.drawImage(fill, 0, 0);
    // drips from the bottom of the fill
    if (o.drip) {
      const md = M.getContext('2d').getImageData(0, 0, M.width, M.height).data, R = o.R;
      ctx.fillStyle = o.drip;
      for (let xx = 2; xx < M.width - 2; xx += 2) {
        let b = -1; for (let y = M.height - 1; y > 0; y--) if (md[(y * M.width + xx) * 4 + 3] > 200) { b = y; break; }
        if (b > 0 && R() < 0.05) { const len = o.dripLen * (0.2 + R()), wd = 1.5 + R() * 2.5; ctx.fillRect(xx, b - 2, wd, len); ctx.beginPath(); ctx.ellipse(xx + wd / 2, b + len, wd * 0.8, wd * 1.1, 0, 0, Math.PI * 2); ctx.fill(); }
      }
    }
  }
  // a tag: a fast signature in one stroke of marker or can, with an underline swoosh
  function tag(ctx, x, y, s, col, R) {
    ctx.save(); ctx.translate(x, y); ctx.rotate((R() - 0.5) * 0.35);
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.2, s * (0.06 + R() * 0.07)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    let cx = 0;
    const n = 3 + (R() * 4 | 0);
    for (let i = 0; i < n; i++) {
      const gw = s * (0.3 + R() * 0.35);
      ctx.moveTo(cx + R() * gw * 0.3, (R() - 0.5) * s);
      for (let k = 0; k < 2 + (R() * 3 | 0); k++) {
        const tx = cx + R() * gw, ty = (R() - 0.5) * s * 1.1;
        if (R() < 0.45) ctx.quadraticCurveTo(cx + R() * gw * 1.4, (R() - 0.5) * s * 1.6, tx, ty); else ctx.lineTo(tx, ty);
      }
      cx += gw * 0.85;
    }
    if (R() < 0.6) { ctx.moveTo(-s * 0.15, s * 0.65); ctx.quadraticCurveTo(cx * 0.5, s * (0.9 + R() * 0.3), cx + s * 0.4, s * 0.3); }
    if (R() < 0.3) { ctx.moveTo(cx + s * 0.2, -s * 0.5); ctx.arc(cx + s * 0.25, -s * 0.5, s * 0.08, 0, Math.PI * 2); } // a crown dot or star
    ctx.stroke();
    if (R() < 0.4) { ctx.fillStyle = col; ctx.fillRect(cx * R(), s * 0.4, ctx.lineWidth * 0.8, s * (0.3 + R() * 0.8)); }
    ctx.restore();
  }
  // a pasted-up paper: torn edges, print on it, half covered later by tags
  function paste(ctx, x, y, pw, ph, rot, kind, R) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.beginPath(); ctx.moveTo(0, 0);
    for (let k = 1; k <= 8; k++) ctx.lineTo(pw * k / 8, (R() - 0.5) * 4);
    for (let k = 1; k <= 8; k++) ctx.lineTo(pw + (R() - 0.5) * 4, ph * k / 8);
    for (let k = 7; k >= 0; k--) ctx.lineTo(pw * k / 8, ph + (R() - 0.5) * (R() < 0.3 ? 14 : 4));
    ctx.closePath();
    ctx.fillStyle = kind === 'missing' ? '#e9e2c8' : ['#d8cfb2', '#f0d64a', '#c9d7d6'][R() * 3 | 0]; ctx.fill();
    ctx.clip();
    ctx.fillStyle = '#1a1a1a';
    if (kind === 'missing') {
      ctx.font = `800 ${Math.round(ph * 0.16)}px Montserrat, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText('MISSING', pw / 2, ph * 0.2);
      // the cat on the notice: a black silhouette
      ctx.beginPath(); ctx.ellipse(pw / 2, ph * 0.55, pw * 0.2, ph * 0.18, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(pw * 0.33, ph * 0.46); ctx.lineTo(pw * 0.36, ph * 0.3); ctx.lineTo(pw * 0.45, ph * 0.4); ctx.lineTo(pw * 0.55, ph * 0.4); ctx.lineTo(pw * 0.64, ph * 0.3); ctx.lineTo(pw * 0.67, ph * 0.46); ctx.fill();
      ctx.fillStyle = '#e9e2c8'; ctx.fillRect(pw * 0.42, ph * 0.52, 3, 3); ctx.fillRect(pw * 0.56, ph * 0.52, 3, 3);
      ctx.fillStyle = '#1a1a1a'; for (let k = 0; k < 3; k++) ctx.fillRect(pw * 0.15, ph * (0.8 + k * 0.06), pw * (0.5 + R() * 0.2), 2);
    } else if (kind === 'stencil') {
      ctx.font = `800 ${Math.round(ph * 0.34)}px Montserrat, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(['NO', 'OBEY?', 'MEOW', '404'][R() * 4 | 0], pw / 2, ph * 0.62);
    } else for (let k = 0; k < 6; k++) ctx.fillRect(pw * 0.1, ph * (0.15 + k * 0.13), pw * (0.4 + R() * 0.45), Math.max(2, ph * 0.05));
    // torn: a strip ripped off one corner, and grime
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath(); ctx.moveTo(pw, ph * (0.5 + R() * 0.3)); ctx.lineTo(pw * (0.55 + R() * 0.2), ph + 2); ctx.lineTo(pw + 2, ph + 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(40,30,10,0.18)'; ctx.fillRect(0, ph * 0.6, pw, ph * 0.4);
    ctx.restore();
  }
  // the cat character: a black cat with a white line, green eyes, a grin and a crown, sat in the corner
  function graffCat(ctx, cx, by, s, R) {
    const [M, mx] = makeBuf(ctx.canvas.width, ctx.canvas.height);
    mx.fillStyle = '#fff';
    mx.beginPath(); mx.ellipse(cx, by - s * 0.33, s * 0.36, s * 0.34, 0, 0, Math.PI * 2); mx.fill();          // body
    mx.beginPath(); mx.ellipse(cx - s * 0.02, by - s * 0.8, s * 0.36, s * 0.28, -0.08, 0, Math.PI * 2); mx.fill(); // head
    mx.beginPath(); mx.moveTo(cx - s * 0.34, by - s * 0.86); mx.lineTo(cx - s * 0.3, by - s * 1.22); mx.lineTo(cx - s * 0.08, by - s * 1.02); mx.fill();
    mx.beginPath(); mx.moveTo(cx + s * 0.06, by - s * 1.04); mx.lineTo(cx + s * 0.27, by - s * 1.24); mx.lineTo(cx + s * 0.24, by - s * 1.12); mx.lineTo(cx + s * 0.31, by - s * 1.1); mx.lineTo(cx + s * 0.33, by - s * 0.86); mx.fill(); // the notched ear
    mx.lineCap = 'round'; mx.strokeStyle = '#fff'; mx.lineWidth = s * 0.11;
    mx.beginPath(); mx.moveTo(cx + s * 0.28, by - s * 0.1); mx.quadraticCurveTo(cx + s * 0.78, by - s * 0.05, cx + s * 0.62, by - s * 0.5); mx.quadraticCurveTo(cx + s * 0.55, by - s * 0.72, cx + s * 0.68, by - s * 0.78); mx.stroke();
    for (const px2 of [-0.16, 0.1]) { mx.beginPath(); mx.ellipse(cx + s * px2, by - s * 0.04, s * 0.11, s * 0.06, 0, 0, Math.PI * 2); mx.fill(); }
    const [F, fx] = tint(M, '#14131b');
    // a purple fade across the top of the black, the way a second can goes on
    fx.globalCompositeOperation = 'source-atop';
    const g = fx.createLinearGradient(0, by - s * 1.2, 0, by); g.addColorStop(0, 'rgba(120,70,190,0.55)'); g.addColorStop(0.45, 'rgba(120,70,190,0)');
    fx.fillStyle = g; fx.fillRect(0, 0, F.width, F.height);
    fx.globalCompositeOperation = 'source-over';
    // eyes, nose, grin, whiskers, shine
    for (const ex of [-0.15, 0.13]) {
      fx.fillStyle = '#9dff6a'; fx.beginPath(); fx.ellipse(cx + s * ex, by - s * 0.84, s * 0.09, s * 0.07, 0, 0, Math.PI * 2); fx.fill();
      fx.fillStyle = '#0a0a0a'; fx.fillRect(cx + s * ex - s * 0.015, by - s * 0.9, s * 0.03, s * 0.12);
      fx.fillStyle = '#fff'; fx.fillRect(cx + s * ex - s * 0.06, by - s * 0.88, s * 0.03, s * 0.03);
    }
    fx.fillStyle = '#ff7fbf'; fx.beginPath(); fx.moveTo(cx - s * 0.04, by - s * 0.74); fx.lineTo(cx + s * 0.03, by - s * 0.74); fx.lineTo(cx - s * 0.005, by - s * 0.7); fx.fill();
    fx.strokeStyle = '#fff'; fx.lineWidth = Math.max(1.5, s * 0.02); fx.lineCap = 'round';
    fx.beginPath(); fx.moveTo(cx - s * 0.16, by - s * 0.66); fx.quadraticCurveTo(cx, by - s * 0.56, cx + s * 0.15, by - s * 0.67); fx.stroke();
    for (let k = -0.1; k <= 0.1; k += 0.05) { fx.beginPath(); fx.moveTo(cx + s * k, by - s * 0.645); fx.lineTo(cx + s * k, by - s * 0.61); fx.stroke(); }
    fx.strokeStyle = 'rgba(255,255,255,0.8)'; fx.beginPath(); fx.moveTo(cx - s * 0.28, by - s * 0.9); fx.quadraticCurveTo(cx - s * 0.2, by - s * 1.02, cx - s * 0.06, by - s * 1.02); fx.stroke();
    piece(ctx, M, F, { outer: s * 0.075, outerCol: '#0a0a0c', inner: s * 0.04, innerCol: '#f4f4f0', depth: s * 0.05, depthCol: '#051311', glow: '#9dff6a' });
    // whiskers run out over the wall, and a crown above, in the white line
    ctx.strokeStyle = '#f4f4f0'; ctx.lineWidth = Math.max(1.5, s * 0.018); ctx.lineCap = 'round';
    for (const [sx, dir] of [[-0.3, -1], [0.28, 1]]) for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(cx + s * sx, by - s * (0.72 - k * 0.04)); ctx.lineTo(cx + s * (sx + dir * 0.28), by - s * (0.78 - k * 0.07)); ctx.stroke(); }
    ctx.lineWidth = Math.max(2, s * 0.03); ctx.strokeStyle = '#ffd23a';
    ctx.beginPath(); const ky = by - s * 1.32; ctx.moveTo(cx - s * 0.18, ky + s * 0.1); ctx.lineTo(cx - s * 0.2, ky - s * 0.06); ctx.lineTo(cx - s * 0.08, ky + s * 0.03); ctx.lineTo(cx, ky - s * 0.1); ctx.lineTo(cx + s * 0.08, ky + s * 0.03); ctx.lineTo(cx + s * 0.2, ky - s * 0.06); ctx.lineTo(cx + s * 0.18, ky + s * 0.1); ctx.closePath(); ctx.stroke();
  }
  // a throw-up from years ago: fat letters, a black line, one fill, faded and gone over
  function throwie(ctx, word, x, y, s, fill, rot, R) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.font = `800 ${s}px Montserrat, "Arial Black", sans-serif`; ctx.letterSpacing = `${-s * 0.08}px`;
    ctx.lineJoin = 'round'; ctx.lineWidth = s * 0.2; ctx.strokeStyle = '#0c0c0e'; ctx.strokeText(word, 0, 0);
    ctx.fillStyle = fill; ctx.fillText(word, 0, 0);
    ctx.lineWidth = Math.max(1.5, s * 0.04); ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.moveTo(s * 0.12, -s * 0.55); ctx.lineTo(s * 0.12, -s * 0.38); ctx.stroke();
    ctx.restore();
  }
  // the whole wall, at screen resolution: it is drawn into the level and pixelated with it
  function graffitiWall(pw, ph) {
    const [c, x] = makeBuf(pw, ph), R = rng(2024), U = Math.min(ph, pw * 0.9); // U: the size things are drawn at
    x.lineCap = 'round';
    // buff: squares of grey paint rolled over older work, roller streaks in them
    for (let i = 0; i < 9; i++) {
      const bw = pw * (0.12 + R() * 0.25), bh = ph * (0.12 + R() * 0.3), bx = R() * (pw - bw), by = R() * (ph - bh);
      x.fillStyle = ['rgba(60,74,72,0.55)', 'rgba(70,64,58,0.5)', 'rgba(44,58,70,0.5)', 'rgba(74,58,68,0.45)'][i % 4]; x.fillRect(bx, by, bw, bh);
      for (let y = by; y < by + bh; y += 3) { x.fillStyle = `rgba(0,0,0,${R() * 0.12})`; x.fillRect(bx, y, bw, 1); }
    }
    // old throw-ups underneath everything
    const old = [['NEKO', '#8fd6e8'], ['ROTE', '#c9a7f0'], ['KAZ', '#e8e08f'], ['MOW', '#f0a7a7'], ['SKYE', '#a7f0c4']];
    for (let i = 0; i < 5; i++) {
      const [wd, col] = old[i], s = U * (0.13 + R() * 0.1);
      x.globalAlpha = 0.45 + R() * 0.25;
      throwie(x, wd, pw * (i / 5) * 0.9 + R() * pw * 0.05, ph * (0.45 + R() * 0.5), s, col, (R() - 0.5) * 0.2, R);
    }
    x.globalAlpha = 1;
    // a silver piece half buffed out, low on the left
    x.globalAlpha = 0.7; throwie(x, 'OGRE', pw * 0.02, ph * 0.97, U * 0.22, '#c8ccd0', -0.04, R); x.globalAlpha = 1;
    // paste-ups
    paste(x, pw * 0.52, ph * 0.6, U * 0.2, U * 0.26, -0.06, 'missing', R);
    paste(x, pw * 0.08, ph * 0.12, U * 0.18, U * 0.13, 0.08, 'stencil', R);
    paste(x, pw * 0.36, ph * 0.72, U * 0.13, U * 0.18, 0.04, 'print', R);
    // the cat, sitting at the foot of the wall on the right
    graffCat(x, pw * 0.82, ph * 0.99, U * 0.5, R);
    // tags over everything old, in black, white, red and silver
    for (let i = 0; i < 46; i++) {
      const s = U * (0.035 + R() * R() * 0.09);
      tag(x, R() * pw * 0.95, ph * 0.05 + R() * ph * 0.9, s, ['#0b0b0d', '#0b0b0d', '#eeeeea', '#e23b3b', '#b9c0c4', '#3bd1e2'][R() * 6 | 0], R);
    }
    // GO RIGHT: the newest piece, bubble letters bouncing, a mint cloud outline, a deep purple block
    {
      const [M, mx] = makeBuf(pw, ph);
      const txt = 'GO RIGHT';
      let fs = U * 0.36;
      mx.font = `800 ${fs}px Montserrat, "Arial Black", sans-serif`;
      const fit2 = pw * (pw < 500 ? 0.86 : 0.68) / (mx.measureText(txt).width * 0.92 + fs * 1.1);
      fs *= Math.min(1, fit2); mx.font = `800 ${fs}px Montserrat, "Arial Black", sans-serif`;
      let px2 = pw * 0.05; const base = ph * 0.42, tops = [];
      mx.fillStyle = '#fff';
      for (const [i, ch] of [...txt].entries()) {
        const cw = mx.measureText(ch).width;
        if (ch === ' ') { px2 += cw * 0.7; continue; }
        const rot = (R() - 0.5) * 0.22, dy = Math.sin(i * 1.3) * fs * 0.07, sc = 1 + (i === 0 || i === 3 ? 0.14 : 0);
        mx.save(); mx.translate(px2 + cw / 2, base + dy); mx.rotate(rot - 0.06); mx.scale(sc, sc); mx.fillText(ch, -cw / 2, 0); mx.restore();
        tops.push([px2 + cw * 0.25, base + dy - fs * 0.6, cw]);
        px2 += cw * 0.9;
      }
      // the arrow, thrown from the last letter
      const ax0 = px2 + fs * 0.05, ay = base - fs * 0.35, ax1 = ax0 + fs * 0.95;
      mx.strokeStyle = '#fff'; mx.lineWidth = fs * 0.22; mx.lineCap = 'round'; mx.lineJoin = 'round';
      mx.beginPath(); mx.moveTo(ax0, ay + fs * 0.08); mx.quadraticCurveTo((ax0 + ax1) / 2, ay - fs * 0.18, ax1, ay); mx.stroke();
      mx.beginPath(); mx.moveTo(ax1 - fs * 0.4, ay - fs * 0.38); mx.lineTo(ax1 + fs * 0.06, ay); mx.lineTo(ax1 - fs * 0.36, ay + fs * 0.36); mx.stroke();
      // the fill: pink fading down to a hard split, a white band, then orange; shines and bubbles on it
      const g = mx.createLinearGradient(0, base - fs * 0.75, 0, base + fs * 0.05);
      g.addColorStop(0, '#ff8fd0'); g.addColorStop(0.5, '#ff2d8f'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(0.56, '#ffffff'); g.addColorStop(0.56, '#ff7a1a'); g.addColorStop(1, '#ffc53a');
      const [F, fx] = tint(M, g);
      fx.globalCompositeOperation = 'source-atop';
      for (let i = 0; i < 26; i++) { fx.fillStyle = `rgba(255,190,230,${0.35 + R() * 0.3})`; fx.beginPath(); fx.arc(pw * 0.05 + R() * (ax1 - pw * 0.05), base - fs * (0.5 + R() * 0.25), fs * (0.03 + R() * 0.05), 0, Math.PI * 2); fx.fill(); }
      fx.strokeStyle = '#fff'; fx.lineWidth = Math.max(2, fs * 0.045); fx.lineCap = 'round';
      for (const [tx, ty, cw] of tops) { fx.beginPath(); fx.moveTo(tx, ty + fs * 0.2); fx.quadraticCurveTo(tx, ty + fs * 0.05, tx + cw * 0.18, ty + fs * 0.03); fx.stroke(); fx.fillStyle = '#fff'; fx.fillRect(tx + cw * 0.26, ty + fs * 0.01, fs * 0.04, fs * 0.04); }
      fx.globalCompositeOperation = 'source-over';
      piece(x, M, F, { outer: fs * 0.14, outerCol: '#b9fff0', inner: fs * 0.065, innerCol: '#0a0a0c', depth: fs * 0.13, depthCol: '#2a0d3c', glow: '#ff4fa8', drip: '#ffb02a', dripLen: fs * 0.55, R });
      // the edge of the 3D block catching the light, a few tags already on it
      tag(x, pw * 0.07, base + fs * 0.45, fs * 0.16, '#0b0b0d', R);
      tag(x, ax1 - fs * 0.6, base + fs * 0.4, fs * 0.13, '#eeeeea', R);
    }
    // weather: chips flaked off, and the dirt of the sewer over all of it
    x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < pw * ph / 900; i++) { x.fillStyle = `rgba(0,0,0,${0.3 + R() * 0.6})`; x.fillRect(R() * pw, R() * ph, 1 + R() * 4, 1 + R() * 3); }
    x.globalCompositeOperation = 'source-atop';
    const dg = x.createLinearGradient(0, 0, 0, ph); dg.addColorStop(0, 'rgba(0,12,12,0.5)'); dg.addColorStop(0.5, 'rgba(0,12,12,0.25)'); dg.addColorStop(1, 'rgba(0,12,12,0.45)');
    x.fillStyle = dg; x.fillRect(0, 0, pw, ph);
    x.globalCompositeOperation = 'source-over';
    return c;
  }

  function buildSewer() {
    const r = sewerStage.getBoundingClientRect();
    SW = r.width; SH = r.height;
    const u = KP / 1.25;
    // the level, in CSS px along the world
    const fl = Math.round(SH * (phone ? 0.72 : 0.8));
    const drain = SW * (phone ? 0.24 : 0.17);
    const pitL = SW * (phone ? 1.45 : 1.15);
    const pw = Math.round(120 * u), gapC = Math.round(235 * u);
    const heights = [60, 90].map((h) => h * u);
    const plats = heights.map((h, i) => ({ ax: pitL + 150 * u + i * gapC, w: pw, h, len: fl - h, x: 0, dx: 0, top: h, amp: (RM ? 0 : 2.2) * Math.PI / 180, per: 6.5 + i * 1.3, ph: i * 1.7, el: null, ka: 0, kv: 0, bob: 0, bv: 0 }));
    const pitR = plats[plats.length - 1].ax + 150 * u;
    // a short run after the pit, the projects room one screen wide, then a tunnel out
    const finish = Math.round(pitR + SW * 0.3);
    // on a phone the sets stand in one long row on the floor and she walks past them (see .wall in style.css)
    // on a phone (upright or sideways) the sets stand in one long row on the floor and she walks past them (see .wall in style.css)
    const tvW = phone ? SW * 0.66 : Math.min(SW * 0.36, (SH * 0.8 - 110) * 1.3);
    const row = phone || short ? document.querySelectorAll('#wall .tv:not(.catv):not(.dead)').length * (tvW + 14) + SW * 0.34 : 0;
    // with the row, the tunnel opens just past the last set (its mouth is SW * 0.23 wide on a phone, 0.13 sideways)
    const exit = row ? finish + row - SW * 0.17 + SW * (phone ? 0.23 : 0.13) + SW * 0.06 : finish + SW * 1.2;
    const ww = Math.round(exit + SW * 0.25);
    Object.assign(L, { ww, fl, drain, pitL, pitR, finish, exit, u, plats });
    for (const el of [world, sewerStage]) { el.style.setProperty('--ww', ww + 'px'); el.style.setProperty('--room', finish + 'px'); }

    const w = Math.ceil(ww / PX), h = Math.ceil(SH / PX), f = Math.round(fl / PX);
    const P = (v) => Math.round(v / PX);
    const [c, x] = makeBuf(w, h);
    const R = rng(31);
    // the wall: big damp stone blocks, darker up in the vault, streaked where water has run for years
    const g = x.createLinearGradient(0, 0, 0, f);
    g.addColorStop(0, '#020706'); g.addColorStop(0.45, '#081614'); g.addColorStop(1, '#0d221e');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    for (let y = 0, row = 0; y < f; y += 9, row++) {
      for (let xx = row % 2 ? -9 : 0; xx < w; xx += 18 + (R() * 6 | 0)) {
        const t2 = R();
        x.fillStyle = `rgba(${t2 < 0.12 ? '40,90,80' : t2 < 0.2 ? '30,40,30' : '0,0,0'},${0.12 + R() * 0.22})`;
        x.fillRect(xx + 1, y + 1, 17, 7);                                    // block face
        x.fillStyle = 'rgba(120,200,180,0.06)'; x.fillRect(xx + 1, y + 1, 16, 1); // its worn top edge
        x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(xx, y, 1, 9);             // the joint
      }
      x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(0, y, w, 1);
    }
    // water stains running down, and the black grime band where the flood line was
    for (let i = 0; i < w / 7; i++) {
      const sx2 = R() * w, sy2 = R() * f * 0.6, sl = f * (0.15 + R() * 0.5);
      const sg2 = x.createLinearGradient(0, sy2, 0, sy2 + sl);
      sg2.addColorStop(0, 'rgba(0,0,0,0)'); sg2.addColorStop(0.3, `rgba(0,0,0,${0.2 + R() * 0.25})`); sg2.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = sg2; x.fillRect(sx2, sy2, 1 + R() * 3, sl);
    }
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, f - Math.round(f * 0.16), w, Math.round(f * 0.16));
    x.fillStyle = 'rgba(70,140,110,0.12)'; x.fillRect(0, f - Math.round(f * 0.16), w, 1);
    // pillars hold the vault up, every so often, standing a little proud of the wall
    for (let px2 = P(SW * 0.45); px2 < w; px2 += P(SW * (phone ? 0.9 : 0.62))) {
      const pw2 = 14;
      x.fillStyle = '#0b1c19'; x.fillRect(px2, 0, pw2, f);
      x.fillStyle = 'rgba(120,220,200,0.09)'; x.fillRect(px2, 0, 2, f);
      x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(px2 + pw2, 0, 4, f);      // its shadow on the wall
      for (let y = 6; y < f; y += 12) { x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(px2, y, pw2, 1); }
    }

    // where she lands: a wall covered in years of graffiti, GO RIGHT the newest piece
    {
      const gx0 = SW * (phone ? 0.2 : 0.2), gy0 = SH * (phone ? 0.3 : 0.14), gpw = SW * (phone ? 0.58 : 0.62), gph = fl - gy0;
      x.imageSmoothingEnabled = true; x.drawImage(graffitiWall(Math.round(gpw), Math.round(gph)), P(gx0), P(gy0), P(gpw), P(gph)); x.imageSmoothingEnabled = false;
    }
    // big tunnel mouths in the wall, cut right through, so the chamber behind shows (with parallax)
    const tun = [];
    const tw = Math.round(P(SW * (phone ? 0.46 : 0.26))), th = Math.round(f * (phone ? 0.5 : 0.62));
    const tAt = phone ? [SW * 1.02, (pitL + pitR) / 2, exit] : [SW * 0.92, (pitL + pitR) / 2, exit];
    const archPath = (ctx, cx, hw, top, bot) => { ctx.beginPath(); ctx.moveTo(cx - hw, bot); ctx.lineTo(cx - hw, top + hw); ctx.arc(cx, top + hw, hw, Math.PI, 0); ctx.lineTo(cx + hw, bot); ctx.closePath(); };
    for (const ax of tAt) {
      const cx = P(ax), hw = tw / 2, top = f - th;
      x.globalCompositeOperation = 'destination-out'; archPath(x, cx, hw, top, f); x.fill(); x.globalCompositeOperation = 'source-over';
      // the thickness of the wall, seen inside the left of the opening
      const ig = x.createLinearGradient(cx - hw, 0, cx - hw + 7, 0); ig.addColorStop(0, '#0e2420'); ig.addColorStop(1, '#030908');
      x.save(); archPath(x, cx, hw, top, f); x.clip(); x.fillStyle = ig; x.fillRect(cx - hw, top, 7, th);
      x.fillStyle = '#030908'; x.fillRect(cx - hw, top, tw, 3); x.restore();
      // the ring of stones round it
      for (let k = 0; k <= 16; k++) {
        const a = Math.PI + Math.PI * k / 16, r0 = hw, r1 = hw + 6;
        x.strokeStyle = k % 2 ? '#183732' : '#12302b'; x.lineWidth = 4;
        x.beginPath(); x.arc(cx, top + hw, (r0 + r1) / 2, a, a + Math.PI / 16 - 0.03); x.stroke();
      }
      x.fillStyle = '#163a34'; x.fillRect(cx - hw - 6, top + hw, 6, th - hw); x.fillRect(cx + hw, top + hw, 6, th - hw);
      x.fillStyle = 'rgba(150,240,220,0.12)'; x.fillRect(cx - hw - 6, top + hw, 1, th - hw);
      // a grate that rusted through: a few bars left hanging, one bent
      for (let k = 1; k < 7; k++) {
        if (R() < 0.45) continue;
        const bx = cx - hw + tw * k / 7, bl = (top + hw - Math.sqrt(Math.max(0, hw * hw - (bx - cx) ** 2))) | 0, len = th * (0.12 + R() * 0.4);
        x.fillStyle = '#2b2116'; x.fillRect(bx | 0, bl, 2, len);
        if (R() < 0.4) x.fillRect((bx | 0) + 1, bl + len, 3, 2);
      }
      tun.push({ cx, hw, top });
    }
    // moss and slime: thick along the foot of the wall, draped over the tunnel mouths and the pipes
    const moss = (x0, y0, wid, up) => {
      for (let i = 0; i < wid * 2.2; i++) {
        const mx2 = x0 + R() * wid, d2 = R() * R() * (up ? 14 : 9), my = up ? y0 - d2 : y0 + d2;
        x.fillStyle = mix('#0c2a16', '#4f8a3a', R() * (1 - d2 / 16)); x.fillRect(mx2, my, 1 + (R() * 2 | 0), 1);
      }
      if (!up) for (let i = 0; i < wid / 4; i++) { const mx2 = x0 + R() * wid, ml = 3 + R() * 16; x.fillStyle = mix('#0c2a16', '#3e7430', R()); x.fillRect(mx2, y0, 1, ml); }
    };
    moss(0, f, w, true);
    for (const t3 of tun) moss(t3.cx - t3.hw - 6, t3.top - 4, t3.hw * 2 + 12, false);
    for (let i = 0; i < w / 60; i++) { const mx2 = R() * w, my = R() * f * 0.7; for (let k = 0; k < 30; k++) { x.fillStyle = mix('#0b2614', '#3f7a32', R()); x.fillRect(mx2 + (R() - 0.5) * 16, my + (R() - 0.5) * 8, 1, 1); } }

    // pipes along the wall, the whole way, sweating, with moss on top
    const pipe = (y, x0, x1, t, col) => {
      const pg = x.createLinearGradient(0, y, 0, y + t);
      pg.addColorStop(0, mix(col, '#ffffff', 0.25)); pg.addColorStop(0.4, col); pg.addColorStop(1, '#020504');
      x.fillStyle = pg; x.fillRect(x0, y, x1 - x0, t);
      for (let xx = x0 + 20; xx < x1; xx += 46) { x.fillStyle = '#020504'; x.fillRect(xx, y - 1, 3, t + 2); }
      for (let xx = x0; xx < x1; xx += 2) if (R() < 0.08) { x.fillStyle = 'rgba(150,230,210,0.35)'; x.fillRect(xx, y + t, 1, 1 + R() * 4); }
      for (let mx2 = x0; mx2 < x1; mx2 += 30 + R() * 90) if (R() < 0.45) moss(mx2, y, 10 + R() * 40, false); // in clumps, not a hedge
    };
    pipe(Math.round(f * 0.2), 0, w, 7, '#1f3b35');
    pipe(Math.round(f * 0.27), P(SW * 0.35), w, 4, '#3b2a1a');
    // outflow pipes in the wall: a stream pours from each to a grate in the floor (drawn moving each frame)
    const falls = [];
    const outflow = (wxCss) => {
      const X = P(wxCss), Y = Math.round(f * 0.55);
      x.fillStyle = '#0c1a17'; x.beginPath(); x.arc(X, Y, 7, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#020605'; x.beginPath(); x.arc(X, Y + 1, 5, 0, Math.PI * 2); x.fill();
      x.fillStyle = 'rgba(150,230,210,0.25)'; x.fillRect(X - 7, Y - 7, 14, 1);
      x.fillStyle = '#02100e'; x.fillRect(X - 10, f, 20, 2);              // the grate
      for (let k = -9; k < 10; k += 3) { x.fillStyle = '#16302b'; x.fillRect(X + k, f, 1, 2); }
      moss(X - 8, Y + 5, 16, false);
      glow(x, X, f, 22, 'rgba(120,230,220,0.1)');
      falls.push({ x: X - 3, y0: Y + 3, y1: f, w: 6 });
    };
    outflow(pitL - SW * (phone ? 0.16 : 0.1));
    // work lamps every so often, each throwing a cone of cold light
    for (let lx = SW * 0.62; lx < ww - SW * 0.5; lx += SW * 0.85) {
      if (lx > pitL - 60 && lx < pitR + 60) continue;
      if (lx > finish - 40 && lx < finish + SW + 40) continue;              // the projects room has its heading up there
      const X = P(lx), Y = Math.round(f * 0.1);
      x.fillStyle = '#020504'; x.fillRect(X, 0, 1, Y);
      x.fillStyle = '#9fe9de'; x.fillRect(X - 4, Y, 9, 2);
      const lg = x.createLinearGradient(0, Y, 0, f);
      lg.addColorStop(0, 'rgba(190,255,240,0.16)'); lg.addColorStop(1, 'rgba(190,255,240,0.03)');
      x.fillStyle = lg; x.beginPath(); x.moveTo(X - 4, Y + 2); x.lineTo(X + 5, Y + 2); x.lineTo(X + 40, f); x.lineTo(X - 40, f); x.fill();
      x.fillStyle = 'rgba(190,255,240,0.08)'; x.beginPath(); x.ellipse(X, f + 3, 44, 5, 0, 0, Math.PI * 2); x.fill();
    }
    // cables slung from the ceiling
    x.strokeStyle = '#010303'; x.lineCap = 'round';
    for (let i = 0; i < Math.round(ww / SW * 5); i++) {
      const x0 = R() * w, x1 = x0 + w * (0.02 + R() * 0.06) * (R() < 0.5 ? -1 : 1);
      x.lineWidth = 1 + R() * 2;
      x.beginPath(); x.moveTo(x0, 0); x.quadraticCurveTo((x0 + x1) / 2, f * (0.12 + R() * 0.25), x1, 0); x.stroke();
    }
    x.fillStyle = '#020504'; x.fillRect(0, 0, w, 6);
    // the television glow over the projects at the far end
    glow(x, P(finish + SW * 0.5), f * 0.55, P(SW * 0.42), 'rgba(110,255,215,0.22)');
    glow(x, P(finish + SW * 0.5), f * 0.95, P(SW * 0.3), 'rgba(110,255,215,0.18)');
    // floors either side of the pit: wet concrete catching the light
    // the floor: concrete slabs seen from a little above, joints widening toward us, wet in patches,
    // puddles holding the light, grime in the joints, a cable or two lying across
    const floor = (x0, x1) => {
      const fg = x.createLinearGradient(0, f, 0, h);
      fg.addColorStop(0, '#10241f'); fg.addColorStop(0.35, '#091714'); fg.addColorStop(1, '#030807');
      x.fillStyle = fg; x.fillRect(x0, f, x1 - x0, h - f);
      x.fillStyle = '#2b4a43'; x.fillRect(x0, f, x1 - x0, 1);                  // the worn front edge of the walkway
      x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(x0, f + 1, x1 - x0, 1);
      // slab rows: each nearer row taller, its joint a dark line with a lit lip under it
      const rows = [], n = 5;
      for (let k = 1; k <= n; k++) rows.push(f + Math.round((h - f) * Math.pow(k / n, 1.5)));
      let prev = f + 1;
      rows.forEach((ry, k) => {
        const bandH = ry - prev, slab = 18 + k * 9;
        x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(x0, ry, x1 - x0, 1);
        x.fillStyle = 'rgba(120,200,180,0.05)'; x.fillRect(x0, ry + 1, x1 - x0, 1);
        for (let jx = x0 + ((k * 7) % slab); jx < x1; jx += slab) {
          x.fillStyle = 'rgba(0,0,0,0.38)'; x.fillRect(jx, prev, 1, bandH);
          if (R() < 0.35) { x.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '60,90,70'},${0.08 + R() * 0.12})`; x.fillRect(jx + 1, prev + 1, slab - 2, bandH - 1); } // a stained slab
        }
        prev = ry + 1;
      });
      // cracks
      for (let i = 0; i < (x1 - x0) / 40; i++) { let cx = x0 + R() * (x1 - x0), cy = f + 3 + R() * (h - f) * 0.5; x.fillStyle = 'rgba(0,0,0,0.5)'; for (let k = 0; k < 6 + R() * 12; k++) { x.fillRect(cx | 0, cy | 0, 1, 1); cx += (R() - 0.5) * 3; cy += 0.6 + R() * 0.6; } }
      // wet sheen and puddles: dark water with a bright rim where it catches the lamps
      for (let i = 0; i < (x1 - x0) / 55; i++) {
        const px2 = x0 + R() * (x1 - x0), py = f + 4 + R() * (h - f) * 0.7, pw = 10 + R() * 40, ph2 = 1.5 + (py - f) * 0.08 + R() * 2;
        x.fillStyle = 'rgba(2,10,9,0.55)'; x.beginPath(); x.ellipse(px2, py, pw, ph2, 0, 0, Math.PI * 2); x.fill();
        x.fillStyle = 'rgba(140,240,220,0.14)'; x.fillRect(px2 - pw * 0.6, py - ph2 * 0.6, pw * 0.7, 1);
        x.fillStyle = 'rgba(140,240,220,0.06)'; x.fillRect(px2 - pw * 0.3, py, pw * 0.9, 1);
      }
      for (let i = 0; i < (x1 - x0) / 8; i++) { x.fillStyle = `rgba(120,255,220,${0.03 + R() * 0.07})`; x.fillRect(x0 + R() * (x1 - x0), f + 2 + R() * (h - f) * 0.9, 2 + R() * 8, 1); }
      // grime and moss creeping out from the wall along the back edge
      for (let i = 0; i < (x1 - x0) * 0.8; i++) { x.fillStyle = mix('#08150d', '#2f5a2a', R() * 0.6); x.fillRect(x0 + R() * (x1 - x0), f + 2 + R() * R() * 6, 1 + (R() * 2 | 0), 1); }
    };
    floor(0, P(pitL)); floor(P(pitR), w);
    // a wall of old televisions, stacked floor to ceiling from the projects room to the tunnel;
    // only the casings are painted here, the screens are lit every frame (drawTvWall)
    tvWall = [];
    {
      const TR = rng(57), xa = P(finish - SW * 0.04), xb = P(exit - SW * 0.2);
      // leave the top of the room clear behind the chapter heading
      const hdrL = P(finish + SW * 0.1), hdrR = P(finish + SW * 0.9), hdrB = P(SH * (phone ? 0.3 : 0.27));
      for (let row = f; row > P(SH * 0.03);) {
        const rh = Math.round(P(SH * (phone ? 0.075 : 0.1)) * (0.8 + TR() * 0.45));
        for (let tx = xa - Math.round(TR() * rh); tx < xb;) {
          const tw = Math.round(rh * (1.05 + TR() * 0.7)), th = rh - Math.round(TR() * rh * 0.25), ty = row - th;
          const mid = tx + tw / 2;
          if (!(ty < hdrB && mid > hdrL && mid < hdrR)) {
            // the same moulded casing as the sets in front, only further back in the dark
            const tone = 0.7 + TR() * 0.4, cas = (k) => mix('#050909', '#3e5053', clamp(tone * k));
            x.fillStyle = '#020404'; x.fillRect(tx + 2, ty + 2, tw, th);              // its body, behind it
            x.fillStyle = cas(0.62); x.fillRect(tx, ty, tw, th);                      // casing
            x.fillStyle = cas(1.3); x.fillRect(tx, ty, tw, 1); x.fillRect(tx, ty, 1, th); // lit top and left edge
            x.fillStyle = cas(0.3); x.fillRect(tx + tw - 1, ty, 1, th); x.fillRect(tx, ty + th - 2, tw, 2);
            const sx = tx + 2, sy = ty + 2, sw = Math.round(tw * 0.74) - 3, sh = th - 5;
            x.fillStyle = '#010303'; x.fillRect(sx - 1, sy - 1, sw + 2, sh + 2);       // bezel
            x.fillStyle = cas(0.6); x.fillRect(tx + sw + 4, sy + 1, tw - sw - 7, Math.max(2, Math.round(sh * 0.35))); // knob panel
            x.fillStyle = cas(1.6); x.fillRect(tx + sw + 5, sy + Math.round(sh * 0.55), 2, 2);
            tvWall.push({ x: sx, y: sy, w: sw, h: sh, st: 'off', until: 0, k: TR(), hold: 0 });
          }
          tx += tw + (TR() < 0.2 ? 1 : 0);
        }
        row -= rh + 1;
      }
    }
    // in the projects room the floor holds the screens' light: long cyan reflections under the pile
    // and under the sets of the wall, and the sets' power cables snake out across it
    {
      const rx0 = P(finish - SW * 0.04), rx1 = P(exit - SW * 0.2), pc = P(finish + SW * 0.5), pwid = P(Math.min(SW * 0.62, (SH - 330) * 1.42));
      for (let xx = rx0; xx < rx1; xx++) {
        const inPile = Math.abs(xx - pc) < pwid / 2, a0 = inPile ? 0.2 : 0.05 + (R() < 0.3 ? 0.05 : 0);
        if (R() < (inPile ? 0.7 : 0.4)) {
          const len = (h - f) * (inPile ? 0.5 + R() * 0.5 : 0.15 + R() * 0.3);
          const rg = x.createLinearGradient(0, f + 2, 0, f + 2 + len); rg.addColorStop(0, `rgba(150,240,255,${a0 * (0.5 + R() * 0.5)})`); rg.addColorStop(1, 'rgba(150,240,255,0)');
          x.fillStyle = rg; x.fillRect(xx, f + 2, 1, len);
        }
      }
      glow(x, pc, f + (h - f) * 0.15, pwid * 0.55, 'rgba(110,230,255,0.12)');
      x.strokeStyle = '#020605'; x.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const sx2 = pc + (R() - 0.5) * pwid * 0.8, ex2 = sx2 + (R() < 0.5 ? -1 : 1) * pwid * (0.3 + R() * 0.6), ey = f + 3 + R() * (h - f) * 0.6;
        x.lineWidth = 1 + (R() * 2 | 0);
        x.beginPath(); x.moveTo(sx2, f); x.bezierCurveTo(sx2, ey, (sx2 + ex2) / 2, f + 2, ex2, ey); x.stroke();
        x.strokeStyle = 'rgba(140,240,220,0.12)'; x.lineWidth = 1; x.beginPath(); x.moveTo(sx2, f - 1); x.bezierCurveTo(sx2, ey - 1, (sx2 + ex2) / 2, f + 1, ex2, ey - 1); x.stroke(); x.strokeStyle = '#020605';
      }
    }
    // the pit: a sheer drop into black, broken lips, rebar, a glint of water far down
    const pl = P(pitL), pr = P(pitR);
    const dg = x.createLinearGradient(0, f, 0, h);
    dg.addColorStop(0, '#010303'); dg.addColorStop(1, '#000000');
    x.fillStyle = dg; x.fillRect(pl, f - 1, pr - pl, h - f + 1);
    for (const [ex, sgn] of [[pl, -1], [pr, 1]]) {
      x.fillStyle = '#0d1f1c';
      for (let y = f; y < h; y += 3) { const jag = Math.round(R() * 4); x.fillRect(sgn < 0 ? ex - 6 + jag : ex, y, 6 - jag, 3); }
      x.fillStyle = '#3a2a1a'; for (let k = 0; k < 3; k++) x.fillRect(ex - sgn * (2 + k * 4), f + 2 + k * 3, sgn * -1 * 0 + 1, 8 + R() * 8);
    }
    // running water down there: the channel from the chamber behind pours into it through the tunnel
    x.fillStyle = '#05201d'; x.fillRect(pl, h - 9, pr - pl, 9);
    x.fillStyle = '#1c4c45'; x.fillRect(pl, h - 9, pr - pl, 1);
    { const pt = tun[1]; falls.push({ x: pt.cx - Math.round(pt.hw * 0.28), y0: f - 4, y1: h - 9, w: Math.round(pt.hw * 0.56), wide: true });
      glow(x, pt.cx, h - 9, pt.hw * 1.2, 'rgba(140,240,225,0.16)'); }
    // light falling through the drain onto the floor
    const sx = P(drain), dy = P(SH * 0.2);
    const sg = x.createLinearGradient(0, 0, 0, f);
    sg.addColorStop(0, 'rgba(180,240,255,0.16)'); sg.addColorStop(1, 'rgba(180,240,255,0.05)');
    x.fillStyle = sg;
    x.beginPath(); x.moveTo(sx - 9, dy); x.lineTo(sx + 9, dy); x.lineTo(sx + 34, f); x.lineTo(sx - 34, f); x.fill();
    x.fillStyle = 'rgba(180,240,255,0.1)'; x.beginPath(); x.ellipse(sx, f + 4, 40, 6, 0, 0, Math.PI * 2); x.fill();
    dither(x, 0, 0, w, h, 6, true);
    // the chamber behind the wall, seen through the tunnel mouths: it moves slower than the wall
    {
      const fw = Math.ceil((ww * FAR + SW) / PX) + 4, [fc, fx2] = makeBuf(fw, h), FR = rng(8);
      const fg = fx2.createLinearGradient(0, 0, 0, f);
      fg.addColorStop(0, '#020807'); fg.addColorStop(0.6, '#0a2421'); fg.addColorStop(1, '#16403a');
      fx2.fillStyle = fg; fx2.fillRect(0, 0, fw, h);
      // its far wall: smaller blocks, its own tunnels glowing faintly, ribs of the vault
      for (let y = 0; y < f; y += 6) { fx2.fillStyle = 'rgba(0,0,0,0.25)'; fx2.fillRect(0, y, fw, 1); for (let xx = (y / 6) % 2 ? 5 : 0; xx < fw; xx += 10) fx2.fillRect(xx, y, 1, 6); }
      for (let px2 = 10; px2 < fw; px2 += 34 + FR() * 30) {
        const ah = f * (0.18 + FR() * 0.12), aw = 8 + FR() * 8, ay = f - 6;
        fx2.fillStyle = '#010504'; fx2.beginPath(); fx2.moveTo(px2 - aw, ay); fx2.lineTo(px2 - aw, ay - ah + aw); fx2.arc(px2, ay - ah + aw, aw, Math.PI, 0); fx2.lineTo(px2 + aw, ay); fx2.fill();
        if (FR() < 0.5) glow(fx2, px2, ay - ah * 0.3, aw * 1.6, 'rgba(110,230,210,0.16)');
      }
      for (let px2 = 0; px2 < fw; px2 += 26) { fx2.fillStyle = 'rgba(0,0,0,0.45)'; fx2.fillRect(px2, 0, 6, f); fx2.fillStyle = 'rgba(130,230,210,0.06)'; fx2.fillRect(px2 + 6, 0, 1, f); }
      // haze hanging over the water
      const hg = fx2.createLinearGradient(0, f * 0.5, 0, f); hg.addColorStop(0, 'rgba(90,190,170,0)'); hg.addColorStop(1, 'rgba(90,190,170,0.22)');
      fx2.fillStyle = hg; fx2.fillRect(0, f * 0.5, fw, f * 0.5);
      // the channel: dark running water from wall to wall, its far bank lit
      fx2.fillStyle = '#1d4a43'; fx2.fillRect(0, f - 7, fw, 1);
      const wg = fx2.createLinearGradient(0, f - 6, 0, f); wg.addColorStop(0, '#0b2c2a'); wg.addColorStop(1, '#04110f');
      fx2.fillStyle = wg; fx2.fillRect(0, f - 6, fw, h - f + 6);
      for (let px2 = 0; px2 < fw; px2 += 70 + FR() * 60) glow(fx2, px2, f * 0.25, 40, 'rgba(140,240,220,0.08)');
      dither(fx2, 0, 0, fw, h, 6, false);
      farBuf = fc;
    }
    L.falls = falls;

    // the drain pipe in front of the cat, so she drops out of it
    const [pc, px] = makeBuf(Math.round(80 * u) + 20, P(SH * 0.2) + 8);
    const pwid = phone ? 30 : 34, pcx = pc.width / 2, py = P(SH * 0.2);
    const pg2 = px.createLinearGradient(pcx - pwid / 2, 0, pcx + pwid / 2, 0);
    pg2.addColorStop(0, '#05100e'); pg2.addColorStop(0.3, '#3d5a52'); pg2.addColorStop(0.55, '#1d302b'); pg2.addColorStop(1, '#030807');
    px.fillStyle = pg2; px.fillRect(pcx - pwid / 2, 0, pwid, py);
    for (let y = 10; y < py - 6; y += 22) { px.fillStyle = '#020605'; px.fillRect(pcx - pwid / 2 - 2, y, pwid + 4, 3); }
    px.fillStyle = pg2; px.fillRect(pcx - pwid / 2 - 4, py - 6, pwid + 8, 7);
    px.fillStyle = '#010302'; px.fillRect(pcx - pwid / 2 + 2, py, pwid - 4, 2);
    dither(px, 0, 0, pc.width, pc.height, 6, true);

    sewerBuf = c; pipeBuf = pc; pipeBuf.ox = drain - pcx * PX;
    sctx = fit(sewerBg, PX);
    sewerCat.width = Math.ceil(SW); sewerCat.height = Math.ceil(SH);
    sk = sewerCat.getContext('2d', { willReadFrequently: true });

    // hanging sets: the four over the pit are platforms; the rest hang higher, out of reach
    hangers.textContent = '';
    const mk = (ax, wid, len, kind) => {
      const el = document.createElement('div');
      el.className = 'hang';
      el.style.cssText = `left:${ax - wid / 2}px;width:${wid}px;--len:${len}px`;
      el.innerHTML = `<div class="tv dead${kind}"><div class="tv-screen">${kind ? '<span class="snow"></span>' : ''}</div></div>`;
      hangers.appendChild(el);
      return el;
    };
    const kinds = [' bug', ' bug pink'];
    plats.forEach((p, i) => { p.el = mk(p.ax, p.w, p.len, kinds[i]); });
    const decor = [];
    const dpos = phone
      ? [[0.62, 0.11, 0.16, ''], [1.22, 0.2, 0.2, ' bug']]                       // none in the projects room: the heading needs the space
      : [[0.5, 0.06, 0.2, ''], [0.8, 0.08, 0.26, ' bug'], [(pitL + plats[1].ax) / 2 / SW, 0.06, 0.12, ' bug pink'], [(plats[1].ax + pitR) / 2 / SW, 0.05, 0.1, ''], [pitR / SW + 0.45, 0.07, 0.22, ' bug']];
    for (const [xs, ws, ls, kind] of dpos) {
      const wid = SW * ws * (phone ? 2.2 : 1), len = SH * ls;
      decor.push({ el: mk(SW * xs, wid, len, kind), amp: (RM ? 0 : 2.4) * Math.PI / 180, per: 7 + R() * 3, ph: R() * 6 });
    }
    L.decor = decor;
    updateHangers(performance.now(), 0);
    if (sc.state !== 'wait') sc.x = clamp(sc.x, 0, ww);
  }
  const drainY = () => SH * 0.2;
  function updateHangers(now, dt) {
    const t = now / 1000;
    for (const p of L.plats) {
      // the slow idle swing, plus whatever her landings put into it: a damped pendulum kick
      // and a stiff bounce on the cable that rings down in about a second
      p.kv -= (14 * p.ka + 2.2 * p.kv) * dt; p.ka += p.kv * dt;
      p.bv -= (260 * p.bob + 9 * p.bv) * dt; p.bob += p.bv * dt;
      const th = p.amp * Math.sin(t * Math.PI * 2 / p.per + p.ph) + p.ka;
      const nx = p.ax - Math.sin(th) * p.len;
      p.dx = p.x ? nx - p.x : 0; p.x = nx;
      p.top = L.fl - Math.cos(th) * p.len - p.bob;   // height of the set's top above the floor
      p.el.style.transform = `rotate(${th}rad) translateY(${p.bob.toFixed(1)}px)`;
    }
    for (const d of L.decor) d.el.style.transform = `rotate(${d.amp * Math.sin(t * Math.PI * 2 / d.per + d.ph)}rad)`;
  }

  /* --------- the level's physics: floors, the pit, the swinging sets --------- */
  function stepLevel(c, dt) {
    const u = L.u, hw = 14 * K, G = 1500 * u;
    const ctl = activeCat() === c;
    if (!c.air && c.on >= 0) c.x += L.plats[c.on].dx;          // ride the swing
    let speed = 0;
    if (ctl && keys.l !== keys.r) {
      c.dir = keys.r ? 1 : -1; speed = (keys.run ? 300 : 100) * PACE;
      c.x += c.dir * speed * dt;
    }
    c.x = clamp(c.x, SW * 0.03, L.ww - SW * 0.03);
    // the pit's walls: once below the floor she cannot pass through the concrete
    if (c.jy < -2) {
      if (c.x < L.pitL + hw) c.x = L.pitL + hw;
      if (c.x > L.pitR - hw) c.x = L.pitR - hw;
    }
    const overPit = (x) => x > L.pitL + 4 && x < L.pitR - 4;
    if (!c.air) {
      if (c.on >= 0) {
        const p = L.plats[c.on];
        if (Math.abs(c.x - p.x) > p.w / 2 + 4) { c.air = true; c.vy = 0; c.on = -1; }
        else c.jy = p.top;
      } else if (overPit(c.x)) { c.air = true; c.vy = 0; }
      else c.jy = 0;
    }
    if (c.air) {
      const prev = c.jy;
      c.vy -= G * dt; c.jy += c.vy * dt;
      if (c.vy <= 0) {
        for (let i = 0; i < L.plats.length; i++) {
          const p = L.plats[i];
          if (Math.abs(c.x - p.x) <= p.w / 2 + 4 && prev >= p.top - 1 && c.jy <= p.top) { thump(p, -c.vy, c.dir * (keys.l !== keys.r ? (keys.run ? 3 : 1) : 0.3), c.x); c.jy = p.top; c.vy = 0; c.air = false; c.on = i; }
        }
        if (c.air && !overPit(c.x) && prev >= -1 && c.jy <= 0) { c.jy = 0; c.vy = 0; c.air = false; c.on = -1; }
      }
      c.still = 0;
      if (c.jy < -(SH - L.fl) - 90 * u) loseHeart(c);
    }
    const fast = speed > 150;
    if (speed > 0) { c.pose = fast ? 'run' : 'walk'; c.ph += dt * speed / ((fast ? RUN_LEN : STRIDE_LEN) * K); c.still = 0; }
    else if (!c.air) { c.still += dt; if (c.still > 0.25) c.pose = 'sit'; c.t += dt * 6; }
    c.blinkT -= dt;
    if (c.blinkT < -0.14) c.blinkT = 2 + Math.random() * 4;
    if (c.inv > 0) c.inv -= dt;
    // hints, the finish, and walking back out
    if (!c.hinted && c.x > L.pitL - 260 * u && c.x < L.pitL) { c.hinted = true; toast(matchMedia('(hover: none)').matches ? 'Jump across on the hanging sets. Hold Run for a longer leap.' : 'Jump across on the hanging sets. Hold Shift for a longer leap.'); }
    if (c.x < L.pitL) c.done = false;
    if (!c.done && !c.air && c.x > L.finish + SW * 0.1) finishLevel();
    // through the tunnel at the far end the bats come
    if (c.x > L.exit - 20 * u && !wipe) batsOut(enterCity);
    if (ctl && keys.l && c.x <= SW * 0.03 + 0.5) { c.edgeT = (c.edgeT || 0) + dt; if (c.edgeT > 0.3) backToHero(); } else c.edgeT = 0;
  }
  // a landing on a set: it dips on its cable, swings away from her, shudders, and sheds dust
  const dust = [];
  let actx = null;
  // one switch for every sound in every chapter; remembered between visits, M toggles it too
  let muted = localStorage.getItem('muted') === '1';
  const muteBtn = $('#mute');
  // background music: one track per chapter, fetched only when that chapter first plays.
  // Browsers let a page play sound only after a tap or a key, so it waits for the first one.
  const MUSIC = { hero: 'assets/music/rooftop.mp3?v=2', level: 'assets/music/projects.mp3?v=2', city: 'assets/music/experience.mp3?v=2', connect: 'assets/music/contact.mp3?v=2' };
  const bgm = new Audio(); bgm.loop = true; bgm.preload = 'none'; bgm.volume = 0.45;
  let bgmOn = null, bgmOk = false;
  function syncMusic() {
    const want = muted || !bgmOk || wipe || !litAt ? null : scene;   // silent while the bats cross
    if (want === bgmOn) return;
    bgmOn = want;
    if (!want) { bgm.pause(); return; }
    if (!bgm.src.endsWith(MUSIC[want])) bgm.src = MUSIC[want];       // a new chapter starts its track from the top
    bgm.play().catch(() => {});                                       // a missing file just means no music
  }
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { bgmOk = true; syncMusic(); }, { passive: true });
  // the bats' sting: a quick climbing arpeggio on square waves, like an old handheld finding an item
  function batJingle() {
    if (muted) return;
    try {
      actx = actx || new AudioContext();
      const t = actx.currentTime + 0.02, out = actx.createGain();
      out.gain.value = 0.09; out.connect(actx.destination);
      const note = (f, at, len, type = 'square', vol = 1) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(vol, t + at); g.gain.setValueAtTime(vol, t + at + len * 0.7); g.gain.linearRampToValueAtTime(0, t + at + len);
        o.connect(g).connect(out); o.start(t + at); o.stop(t + at + len + 0.02);
      };
      [[523.25, 0], [659.25, 0.07], [783.99, 0.14], [1046.5, 0.21], [880, 0.3], [1174.66, 0.37]].forEach(([f, at]) => note(f, at, 0.08));
      note(1046.5, 0.46, 0.42); note(1318.51, 0.46, 0.42, 'square', 0.5);   // the held chord at the end
      note(130.81, 0.46, 0.42, 'triangle', 1.6);                            // and a bass note under it
    } catch { /* no sound, no matter */ }
  }
  function setMuted(m) {
    muted = m;
    localStorage.setItem('muted', m ? '1' : '0');
    muteBtn.setAttribute('aria-pressed', String(m));
    muteBtn.setAttribute('aria-label', m ? 'Turn sound on' : 'Mute sound');
    muteBtn.classList.toggle('off', m);
    if (actx) (m ? actx.suspend() : actx.resume()).catch(() => {});
    if (bgmOk) syncMusic();
  }
  setMuted(muted);
  muteBtn.addEventListener('click', () => { setMuted(!muted); muteBtn.blur(); });
  addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !e.repeat) setMuted(!muted); });
  function thump(p, impact, push, at) {
    const k = clamp(impact / 600, 0.25, 1.2);
    p.bv += 130 * k;                       // the cable gives
    p.kv += 0.05 * k * (push + (Math.random() - 0.5) * 1.4);              // pushed the way she was going
    if (!RM) {
      const tv = p.el.firstElementChild;
      tv.classList.remove('thump'); void tv.offsetWidth; tv.classList.add('thump');
      clearTimeout(tv.thumpT); tv.thumpT = setTimeout(() => tv.classList.remove('thump'), 480);
      const R = Math.random;
      // a soft cloud that billows out from under her paws
      for (let i = 0; i < 6; i++) dust.push({ x: at + (i - 2.5) * 12, y: L.fl - p.top - 4, vx: (i - 2.5) * 28, vy: -12 - Math.random() * 14, life: 0.9, age: 0, cloud: true, r: 8 + Math.random() * 6 });
      for (let i = 0; i < 40 * k + 10; i++) {
        const side = R() < 0.5 ? -1 : 1;
        dust.push({
          x: (R() < 0.6 ? at : p.x + side * p.w / 2) + (R() - 0.5) * 30, y: L.fl - p.top + R() * 4,
          vx: (R() - 0.5) * 120 + side * 40 * R(), vy: -40 - R() * 90 * k, life: 0.7 + R() * 0.9, age: 0, s: R() < 0.3 ? 3 : 2,
        });
      }
      // the knock runs up the cable and shakes grit loose from the ceiling, which drifts down behind her
      for (let i = 0; i < 40 * k + 10; i++) {
        dust.push({
          x: p.ax + (R() - 0.5) * 320, y: R() * 30, vx: (R() - 0.5) * 14, vy: 10 + R() * 30,
          life: 4 + R() * 2, age: -R() * 0.9, s: R() < 0.2 ? 2 : 1, bg: true, sway: R() * 6,
        });
      }
    }
    // the thud itself: a low knock and a rattle of loose glass
    try {
      if (muted) throw 0;
      actx = actx || new AudioContext();
      const n = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
      o.frequency.setValueAtTime(130, n); o.frequency.exponentialRampToValueAtTime(48, n + 0.16);
      g.gain.setValueAtTime(0.32 * k, n); g.gain.exponentialRampToValueAtTime(0.001, n + 0.22);
      o.connect(g).connect(actx.destination); o.start(n); o.stop(n + 0.25);
      const b = actx.createBuffer(1, actx.sampleRate * 0.12, actx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g2 = actx.createGain();
      src.buffer = b; f.type = 'bandpass'; f.frequency.value = 2400; g2.gain.value = 0.08 * k;
      src.connect(f).connect(g2).connect(actx.destination); src.start(n + 0.01);
    } catch { /* no sound, no matter */ }
  }
  function drawDust(ctx, dt) {
    for (const d of dust) {
      d.age += dt;
      if (d.age < 0) continue;            // ceiling grit lets go a little after the knock
      if (d.bg) { d.vy = Math.min(d.vy + 60 * dt, 140); d.x += (d.vx + Math.sin(d.age * 3 + d.sway) * 10) * dt; }
      else if (d.cloud) { d.vx *= 1 - 3 * dt; d.vy *= 1 - 2 * dt; d.x += d.vx * dt; d.r += 22 * dt; }
      else { d.vy += 160 * dt; d.vx *= 1 - 1.8 * dt; d.x += d.vx * dt; }
      d.y += d.vy * dt;
    }
    for (let i = dust.length - 1; i >= 0; i--) if (dust[i].age > dust[i].life || dust[i].y > SH) dust.splice(i, 1);
    for (const d of dust) {
      if (d.age < 0) continue;
      // grit far off falls dim and teal-grey, the puff at her paws is close and pale
      if (d.cloud) {
        ctx.globalAlpha = 0.22 * (1 - d.age / d.life);
        ctx.fillStyle = '#b9cfc8';
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
        continue;
      }
      ctx.globalAlpha = d.bg ? 0.7 * Math.min(1, (d.life - d.age) * 2) : 0.9 * (1 - d.age / d.life);
      ctx.fillStyle = d.bg ? '#86a69d' : d.s > 2 ? '#a9bfb8' : '#e2f0ea';
      ctx.fillRect(Math.round(d.x / PX) * PX, Math.round(d.y / PX) * PX, PX * d.s, PX * d.s);
    }
    ctx.globalAlpha = 1;
  }

  function loseHeart(c) {
    lives -= 1;
    paintHearts('hurt');
    if (lives <= 0) {
      lives = 3; paintHearts('heal');
      toast('Out of hearts. Back to the drain.', true);
      Object.assign(c, { x: L.drain });
    } else {
      toast(lives === 1 ? 'Last heart. Careful.' : 'She fell. One heart gone.', true);
      Object.assign(c, { x: L.pitL - 160 * L.u });
    }
    Object.assign(c, { jy: 0, vy: 0, air: false, on: -1, inv: 1.4, dir: 1, pose: 'sit', still: 1 });
  }
  function finishLevel() {
    sc.done = true;
    lives = 3; paintHearts('heal');
    powerOn();
    if (!sc.titled) {
      sc.titled = true;
      titleCard.classList.add('on');
      setTimeout(() => titleCard.classList.remove('on'), 2400);
    }
  }
  let toastT;
  function toast(msg, bad) {
    levelToast.textContent = msg;
    levelToast.classList.toggle('bad', !!bad);
    levelToast.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => levelToast.classList.remove('on'), 2600);
  }

  /* --------- hearts, drawn like a block game's --------- */
  const HEART = ['.XX...XX.', 'XWRX.XRRX', 'XRRRXRRRX', 'XRRRRRRRX', 'XRRRRRRDX', '.XRRRRDX.', '..XRRDX..', '...XDX...', '....X....'];
  let lives = 3;
  const heartBoxes = [...document.querySelectorAll('.hearts')];
  for (const box of heartBoxes) for (let i = 0; i < 3; i++) { const cv = document.createElement('canvas'); cv.width = 9; cv.height = 9; box.appendChild(cv); }
  function paintHearts(fx) {
    for (const box of heartBoxes) {
      [...box.children].forEach((cv, i) => {
        const full = i < lives, hx = cv.getContext('2d');
        hx.clearRect(0, 0, 9, 9);
        const pal = full ? { X: '#1a0204', R: '#e3172a', W: '#ffb8b8', D: '#9c0f1c' } : { X: '#1a0204', R: '#3b2326', W: '#5a3a3d', D: '#2a181a' };
        HEART.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') { hx.fillStyle = pal[ch]; hx.fillRect(x, y, 1, 1); } }));
      });
      box.setAttribute('aria-label', `${lives} heart${lives === 1 ? '' : 's'} left`);
      if (fx) { box.classList.remove('hurt', 'heal'); void box.offsetWidth; box.classList.add(fx); }
    }
  }
  paintHearts();

  /* --------- scenes: the rooftop and the level. Walking off an edge moves between them --------- */
  let scene = 'hero', leaving = false, leaveDir = 1, heroP = 0, edgeT = 0;
  function leaveHero(dir) {
    if (leaving) return;
    need('sewer');
    leaving = true; leaveDir = dir;
    cat.chasing = true; cat.target = dir > 0 ? VW + 140 : -140;
    if (RM) enterLevel();
  }
  function enterLevel() {
    need('sewer');
    scene = 'level'; leaving = false;
    rooftop.classList.add('off'); sewerSec.classList.remove('off');
    Object.assign(sc, { state: RM ? 'play' : 'fall', x: L.drain, dir: 1, jy: RM ? 0 : L.fl - drainY() + 40 * K, vy: 0, air: false, on: -1, edgeT: 0 });
    camX = 0;
    if (RM) controls.classList.add('on');
  }
  // a swarm of bats pours in from the right, black closes in behind them, and when the
  // screen is dark she is back on the rooftop. (The next scene will go here instead.)
  const batCanvas = $('#bats');
  let wipe = null;
  function batsOut(after) {
    if (RM) { after(); return; }
    const w = Math.ceil(innerWidth / 3), h = Math.ceil(innerHeight / 3);
    batCanvas.width = w; batCanvas.height = h;
    const R = Math.random, bats = [];
    for (let i = 0; i < 150; i++) {
      const near = R() < 0.12;
      bats.push({ x: w + R() * w * 0.9 + (near ? w * 0.2 : 0), y: R() * h * 0.95, v: (near ? 1.9 : 1.15 + R() * 0.5) * w, s: near ? 3 : 2, ph: R() * 4, wob: R() * 6 });
    }
    // a few crows come in among the last of the bats, just before the dark
    const crowsIn = [];
    for (let i = 0; i < 36; i++) crowsIn.push({ x: w * 1.35 + R() * w * 0.7, y: R() * h * 0.9, v: (0.95 + R() * 0.35) * w, s: R() < 0.2 ? 3 : 2, ph: R() * 3 });
    wipe = { t: 0, bats, crowsIn, w, h, swapped: false, after };
    batCanvas.classList.add('on');
    syncMusic(); batJingle();                               // the music cuts out the moment the bats come
  }
  function drawBat(bx, x, y, s, f) {
    // wing tips up, level, down, level: four held frames
    const up = [-3, 0, 2, 0][f] * s;
    x = Math.round(x); y = Math.round(y);
    bx.fillRect(x - s, y - s, 2 * s + 1, 2 * s + 1);            // body
    bx.fillRect(x - s, y - 2 * s, s, s); bx.fillRect(x + s, y - 2 * s, s, s); // ears
    for (const d of [-1, 1]) {
      bx.fillRect(x + d * (s + 1) - (d < 0 ? 2 * s : 0), y - s + Math.round(up / 2), 2 * s, s + 1);
      bx.fillRect(x + d * (3 * s + 1) - (d < 0 ? 2 * s : 0), y - s + up, 2 * s, s);
    }
  }
  function stepWipe(dt) {
    const W2 = wipe;
    W2.t += dt;
    const bx = batCanvas.getContext('2d');
    bx.clearRect(0, 0, W2.w, W2.h);
    // the black follows the front of the swarm, with a ragged edge
    let front = W2.w;
    for (const b of W2.bats) { b.x -= b.v * dt; b.ph += dt * 14; if (b.s === 2) front = Math.min(front, b.x); }
    for (const k of W2.crowsIn) { k.x -= k.v * dt; k.ph += dt * 10; }
    const cover = W2.swapped ? Math.max(0, 1 - (W2.t - W2.swapT) / 0.6) : 1;
    bx.fillStyle = `rgba(1,3,3,${cover})`;
    if (!W2.swapped) {
      const edge = Math.max(0, front + W2.w * 0.4); // the leading bats fly out ahead of the dark
      for (let y = 0; y < W2.h; y += 3) bx.fillRect(Math.round(edge + Math.sin(y * 0.4 + W2.t * 9) * 6), y, W2.w, 3);
      if (edge <= 1) { W2.swapped = true; W2.swapT = W2.t; W2.after(); }
    } else bx.fillRect(0, 0, W2.w, W2.h);
    for (const b of W2.bats) {
      bx.fillStyle = '#000';
      drawBat(bx, b.x, b.y + Math.sin(b.ph * 0.35 + b.wob) * 3, b.s, Math.floor(b.ph) % 4);
    }
    for (const k of W2.crowsIn) drawCrow(bx, Math.round(k.x), Math.round(k.y), k.s, [0, 1, 2, 1][Math.floor(k.ph) % 4], '#000');
    if (W2.swapped && cover <= 0 && W2.bats.every((b) => b.x < -20) && W2.crowsIn.every((k) => k.x < -40)) { wipe = null; batCanvas.classList.remove('on'); }
  }
  function goTop() {
    scene = 'hero'; leaving = false;
    sewerSec.classList.add('off'); citySec.classList.add('off'); connSec.classList.add('off'); rooftop.classList.remove('off');
    if (train.sound) { stopTrainSound(train.sound); train.sound = null; }
    train.on = false; cityStage.style.transform = '';
    heroP = 0; lastP = 0; crows = []; edgeT = 0;
    Object.assign(cat, { chasing: false, x: VW * 0.58, dir: 1, target: null, entered: true, jy: 0, vy: 0, air: false, pose: 'sit', still: 1 });
    Object.assign(sc, { state: 'wait', done: false, titled: false, hinted: false });
    lives = 3; paintHearts();
    sewerStage.classList.remove('powered');
    controls.classList.remove('on');
  }
  /* --------- chapter 2: the experience --------- */
  // One screen of red-lit city, built like the rooftop: shaded skyline layers, fog, neon, bloom,
  // rain, then dithered. Two billboards hang on rigs, turned towards each other: Ai.gnosis up on
  // the left (its left edge nearest), Criv Media down on the right (its right edge nearest).
  // Under each hangs a plate with what I did there. She crosses a bridge; trains run below it.
  const citySec = $('#street'), cityStage = $('#city-stage'), cityBg = $('#city-bg'), cityFx = $('#city-fx');
  const cityTitle = $('#city-title');
  const C = { deck: 0, track: 0, th: 0, bg: null, front: null, cars: null, signs: [], blinkers: [], rain: [], u: 1 };
  const cc = { x: 0, dir: 1, pose: 'sit', ph: 0, t: 0, jy: 0, vy: 0, still: 1, blinkT: 2, air: false, entered: true };
  const train = { on: false, next: 2.5, x: 0, dir: 1, v: 0, len: 0, sound: null };
  const cityDust = [];
  let cbx, cfx, CW = 0, CHt = 0, BW = 0, BH = 0;

  // the CSS matrix3d that lays a w x h element onto the quad p0 p1 p2 p3 (clockwise from top left)
  function quadMatrix(w, h, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1;
    const g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
    return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
  }
  // a board whose vertical edges stand at xl and xr, centred on cy, hl and hr tall
  const quad = (xl, xr, cy, hl, hr, t0 = -0.5, t1 = 0.5) => [[xl, cy + hl * t0], [xr, cy + hr * t0], [xr, cy + hr * t1], [xl, cy + hl * t1]];

  /* the two billboard faces: low-res screens with pixel lettering, played like a CRT */
  const boardFx = {};
  // hard-edged lettering: anything less than half covered is dropped, the rest is solid
  function crisp(ctx, w, h, cut = 110) {
    const id = ctx.getImageData(0, 0, w, h), d = id.data;
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= cut ? 255 : 0;
    ctx.putImageData(id, 0, 0);
  }
  const CUBES = new Path2D('M8 2l6 3-6 3-6-3z M2 5v6l6 3V8 M14 5v6l-6 3 M22 2l6 3-6 3-6-3z M16 5v6l6 3V8 M28 5v6l-6 3 M15 9l6 3-6 3-6-3z M9 12v5l6 3v-5 M21 12v5l-6 3');
  function renderBoard(id, bw, bh) {
    const k = clamp(bh / 64, 1.4, 3), cw = Math.max(40, Math.round(bw / k)), ch = Math.max(16, Math.round(bh / k));
    const cv = $(`#bb-${id} .bb-px`); cv.width = cw; cv.height = ch;
    const [base, bx] = makeBuf(cw, ch), [tl, tx] = makeBuf(cw, ch), [gl, gx] = makeBuf(cw, ch);
    const aig = id === 'aig';
    // the backlight: uneven, brighter under the lamps, dithered like the rest of the city
    const g = bx.createLinearGradient(0, 0, 0, ch);
    if (aig) { g.addColorStop(0, '#fdf8ff'); g.addColorStop(1, '#ddcde8'); } else { g.addColorStop(0, '#05050c'); g.addColorStop(1, '#010103'); }
    bx.fillStyle = g; bx.fillRect(0, 0, cw, ch);
    if (aig) for (let i = 0; i < 4; i++) glow(bx, cw * (i + 0.5) / 4, 0, ch * 0.7, 'rgba(255,255,255,0.5)');
    else { glow(bx, cw * 0.5, ch * 0.5, cw * 0.5, 'rgba(29,63,255,0.28)'); for (let i = 0; i < 4; i++) glow(bx, cw * (i + 0.5) / 4, 0, ch * 0.5, 'rgba(160,180,255,0.12)'); }
    dither(bx, 0, 0, cw, ch, 6, false);
    // the lettering, each piece on its own layer and made hard-edged at its own cut-off
    const big = Math.round(ch * (aig ? 0.4 : 0.3));
    const layerOf = (draw, cut) => { const [lc, lx] = makeBuf(cw, ch); draw(lx); crisp(lx, cw, ch, cut); tx.drawImage(lc, 0, 0); };
    tx.font = `800 ${big}px Montserrat, sans-serif`; tx.letterSpacing = `${-big * 0.035}px`;
    const word = aig ? 'Ai.gnosis' : 'criv.media', ww2 = tx.measureText(word).width;
    const icon = aig ? 0 : big * 1.6, gap = aig ? 0 : big * 0.3, x0 = (cw - ww2 - icon - gap) / 2;
    layerOf((lx) => {
      lx.font = tx.font; lx.letterSpacing = tx.letterSpacing; lx.textBaseline = 'alphabetic';
      lx.fillStyle = aig ? '#791599' : '#ffffff'; lx.fillText(word, x0 + icon + gap, ch * 0.56);
    }, 110);
    if (!aig) layerOf((lx) => { // the stacked cubes, stroked like the mark on their site
      lx.translate(x0, ch * 0.56 - big * 0.95); lx.scale(icon / 30, icon / 30);
      lx.strokeStyle = '#ffffff'; lx.lineWidth = 1.25; lx.lineJoin = 'round'; lx.stroke(CUBES);
    }, 95);
    // the tagline: as large as fits across the panel
    let small = Math.max(10, Math.round(ch * 0.21));
    const tag = aig ? 'AI-assisted developmental screening' : 'Branding through content';
    tx.letterSpacing = '0px'; tx.font = `${small}px VT323, monospace`;
    while (small > 8 && tx.measureText(tag).width > cw * 0.86) { small--; tx.font = `${small}px VT323, monospace`; }
    layerOf((lx) => {
      lx.font = tx.font; lx.textAlign = 'center'; lx.textBaseline = 'alphabetic';
      lx.fillStyle = aig ? '#4a2a5a' : '#9fb0ff'; lx.fillText(tag, cw / 2, ch * 0.84);
    }, 80);
    // a soft bloom of the brand colour behind the letters
    gx.filter = 'blur(2px)'; gx.drawImage(tl, 0, 0); gx.filter = 'none';
    gx.globalCompositeOperation = 'source-in'; gx.fillStyle = aig ? 'rgba(170,60,220,0.55)' : 'rgba(70,110,255,0.9)'; gx.fillRect(0, 0, cw, ch);
    bx.drawImage(gl, 0, 0); bx.drawImage(tl, 0, 0);
    // weather on the panel: streaks, specks, a few dead pixels, darker edges
    const GR = rng(aig ? 3 : 8);
    for (let i = 0; i < cw * 0.5; i++) { bx.fillStyle = `rgba(30,10,20,${0.05 + GR() * 0.12})`; bx.fillRect(GR() * cw | 0, GR() * ch * 0.4 | 0, 1, 2 + GR() * ch * 0.5 | 0); }
    for (let i = 0; i < cw * 0.3; i++) { bx.fillStyle = `rgba(${aig ? '60,40,50' : '120,130,170'},${0.1 + GR() * 0.2})`; bx.fillRect(GR() * cw | 0, GR() * ch | 0, 1, 1); }
    for (let i = 0; i < 4; i++) { bx.fillStyle = '#000'; bx.fillRect(GR() * cw | 0, GR() * ch | 0, 1, 1); }
    boardFx[id] = { base, ctx: cv.getContext('2d'), cw, ch, k: GR() * 3 };
  }
  // every frame: the picture, a rolling band, now and then a torn line and a few sparks of noise
  function playBoards(t) {
    for (const id in boardFx) {
      const B = boardFx[id], c2 = B.ctx, { cw, ch } = B;
      c2.imageSmoothingEnabled = false;
      c2.drawImage(B.base, 0, 0);
      if (RM) continue;
      const by = ((t * 0.22 + B.k) % 1.4 - 0.2) * ch;
      c2.fillStyle = 'rgba(255,255,255,0.06)'; c2.fillRect(0, by, cw, ch * 0.18);
      c2.fillStyle = 'rgba(0,0,0,0.08)'; c2.fillRect(0, by + ch * 0.18, cw, 2);
      if (Math.random() < 0.05) { const y = Math.random() * ch | 0, hh = 1 + (Math.random() * 3 | 0); c2.drawImage(B.base, 0, y, cw, hh, (Math.random() < 0.5 ? -1 : 1) * (1 + (Math.random() * 2 | 0)), y, cw, hh); }
      for (let i = 0; i < 3; i++) { c2.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.5)'; c2.fillRect(Math.random() * cw | 0, Math.random() * ch | 0, 1, 1); }
    }
  }
  // the lettering needs its fonts: draw the faces again once they have arrived
  document.fonts.load('800 40px Montserrat').then(() => document.fonts.load('20px VT323')).then(() => { if (CW) buildStreet(); if (SW) buildSewer(); }).catch(() => {});

  function buildStreet() {
    const r = cityStage.getBoundingClientRect();
    CW = r.width; CHt = r.height;
    const u = KP / 1.25;
    BW = Math.ceil(CW / PX); BH = Math.ceil(CHt / PX);
    const P = (v) => v / PX, w = BW, h = BH;
    const deck = Math.round(CHt * (phone ? 0.64 : 0.7)), track = Math.round(CHt * (phone ? 0.875 : 0.975));
    const th = Math.round(clamp(CHt * (phone ? 0.17 : 0.2), 80, 210) / PX) * PX;
    Object.assign(C, { deck, track, th, u, signs: [], blinkers: [], bld: [], tsq: [], flys: [] });

    /* where the boards go (CSS px) */
    const boards = [];
    if (phone) {
      // two smaller boards, one hung on the left and one on the right, each tilted toward the middle
      const bw = CW * 0.7, bh = Math.min(CHt * 0.085, bw / 2.7);
      boards.push({ id: 'aig', q: quad(CW * 0.04, CW * 0.04 + bw, CHt * 0.15, bh, bh * 0.82), plate: 0.85 });
      boards.push({ id: 'criv', q: quad(CW * 0.96 - bw, CW * 0.96, CHt * 0.37, bh * 0.82, bh), plate: 0.85 });
    } else {
      const bh = CHt * (short ? 0.22 : 0.25), bw = Math.min(CW * 0.44, bh * 2.5);
      // on a low screen the first board hangs below the chapter title instead of behind it
      boards.push({ id: 'aig', q: quad(CW * 0.035, CW * 0.035 + bw, short ? 58 + bh / 2 : CHt * 0.205, bh, bh * 0.7), plate: 0.5 });
      boards.push({ id: 'criv', q: quad(CW * 0.965 - bw, CW * 0.965, CHt * 0.41, bh * 0.7, bh), plate: 0.5 });
    }
    for (const b of boards) {
      const [p0, p1, p2, p3] = b.q, hl = p3[1] - p0[1], hr = p2[1] - p1[1];
      // the plate hangs under the board, in the same perspective
      b.pq = [[p0[0], p3[1] + hl * 0.07], [p1[0], p2[1] + hr * 0.07], [p1[0], p2[1] + hr * (0.07 + b.plate)], [p0[0], p3[1] + hl * (0.07 + b.plate)]];
      const bw = p1[0] - p0[0], bh = Math.max(hl, hr), ph2 = bh * b.plate;
      for (const [el, q, ew, eh] of [[$(`#bb-${b.id}`), b.q, bw, bh], [$(`#plate-${b.id}`), b.pq, bw, ph2]]) {
        el.style.width = ew + 'px'; el.style.height = eh + 'px';
        el.style.transform = quadMatrix(ew, eh, q);
      }
      renderBoard(b.id, bw, bh);
      $(`#bb-${b.id}`).dataset.q = JSON.stringify(b.q);   // pages.js flies the experience page out of this quad
    }

    /* the painted city */
    const [c, x] = makeBuf(w, h);
    const [e, ex] = makeBuf(w, h);
    const R = rng(23);
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#040205'); g.addColorStop(0.28, '#1a0610'); g.addColorStop(0.55, '#5e0d1d'); g.addColorStop(0.72, '#a3182a'); g.addColorStop(0.86, '#3d0a14'); g.addColorStop(1, '#0b0306');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    glow(x, w * 0.5, h * 0.68, w * 0.6, 'rgba(255,70,70,0.22)');
    glow(x, w * 0.15, h * 0.55, w * 0.35, 'rgba(60,230,220,0.08)');
    // searchlights sweeping up into the haze
    for (const [bx0, a] of [[0.3, 0.1], [0.72, 0.07]]) {
      const bw = w * 0.04, cx = w * bx0;
      const hg = x.createLinearGradient(cx - bw, 0, cx + bw, 0);
      hg.addColorStop(0, 'rgba(255,150,160,0)'); hg.addColorStop(0.5, `rgba(255,150,160,${a})`); hg.addColorStop(1, 'rgba(255,150,160,0)');
      x.fillStyle = hg; x.fillRect(cx - bw, 0, bw * 2, h);
    }

    const neon = ['#ff2e63', '#2ef2e0', '#ffcf3a', '#ff5ad8', '#ff7a2a', '#7a8cff'];
    const groundY = P(track);
    function layer(i) {
      const n = i / 4, depth = 1 - n;
      const body = mix('#0a0307', '#8a1d2c', depth * 0.8);
      const shade = mix('#0a0307', '#5a1220', depth * 0.8);
      const lit = mix(body, '#2ad0c4', 0.22 * (1 - depth));                 // teal rim light from the left
      const topMin = lerp(0.08, 0.36, n), topSpan = lerp(0.3, 0.32, n);
      let bx = -Math.floor(R() * 20);
      while (bx < w) {
        const bw = Math.floor(lerp(8, 30, n) + R() * lerp(16, 60, n));
        const top = Math.floor(h * (topMin + R() * topSpan));
        x.fillStyle = body; x.fillRect(bx, top, bw, h - top);
        if (i >= 2) C.bld.push({ x: bx, top, w: bw, i });
        x.fillStyle = lit; x.fillRect(bx, top, Math.max(1, Math.floor(bw * 0.18)), h - top);
        x.fillStyle = shade; x.fillRect(bx + Math.floor(bw * 0.72), top, Math.ceil(bw * 0.28), h - top);
        x.fillStyle = body;
        if (R() < 0.45) { const sw = Math.floor(bw * (0.35 + R() * 0.35)), sh = 3 + Math.floor(R() * 10); x.fillRect(bx + Math.floor((bw - sw) * R()), top - sh, sw, sh); }
        if (R() < 0.35) { const tx = bx + Math.floor(R() * Math.max(1, bw - 8)); x.fillRect(tx, top - 9, 8, 7); x.fillRect(tx + 1, top - 2, 1, 2); x.fillRect(tx + 6, top - 2, 1, 2); }
        if (R() < 0.4) {
          const ax = bx + 2 + Math.floor(R() * Math.max(1, bw - 4)), ah = 6 + Math.floor(R() * 16);
          x.fillRect(ax, top - ah, 1, ah);
          if (R() < 0.6) C.blinkers.push({ x: ax, y: top - ah - 1, col: '#ff4a3a', off: body, k: R() * 9 });
        }
        const wc = R() < 0.6 ? '#ffb35a' : R() < 0.5 ? '#8ff6ff' : '#ffd9e6';
        const p = lerp(0.1, 0.22, n) * (0.4 + R());
        const gx = i < 2 ? 3 : 5, gy = i < 2 ? 4 : 6, ww = i < 2 ? 1 : 2, wh = i < 2 ? 1 : 3;
        for (let wy = top + 3; wy < groundY - 2; wy += gy) for (let wx = bx + 2; wx < bx + bw - 2; wx += gx) {
          if (R() >= p) continue;
          x.globalAlpha = lerp(0.35, 1, n); x.fillStyle = wc; x.fillRect(wx, wy, ww, wh); x.globalAlpha = 1;
          if (i >= 2) { ex.fillStyle = wc; ex.fillRect(wx, wy, ww, wh); }
        }
        if (i >= 2 && R() < 0.55) {
          const vertical = R() < 0.7;
          const sw = vertical ? Math.round(lerp(5, 11, n)) : Math.round(lerp(14, 30, n));
          const sh = vertical ? Math.round(lerp(22, 60, n) * (0.6 + R() * 0.6)) : Math.round(lerp(6, 11, n));
          const sx = vertical ? (R() < 0.5 ? bx - 2 : bx + bw - sw + 2) : bx + Math.floor(R() * Math.max(1, bw - sw));
          const sy = top + 6 + Math.floor(R() * Math.max(1, (h * 0.7 - top) * 0.5));
          const col = neon[Math.floor(R() * neon.length)];
          for (const ctx of [x, ex]) { ctx.fillStyle = col; ctx.fillRect(sx, sy, sw, sh); }
          x.fillStyle = mix(col, '#000000', 0.65);
          if (vertical) { for (let yy = sy + 2; yy < sy + sh - 2; yy += 4) if (R() < 0.85) x.fillRect(sx + 1 + Math.floor(R() * 2), yy, sw - 2 - Math.floor(R() * 2), 2); }
          else { for (let xx = sx + 2; xx < sx + sw - 2; xx += 3) if (R() < 0.7) x.fillRect(xx, sy + 2, 2, sh - 4); }
          if (R() < 0.6) C.signs.push({ x: sx, y: sy, w: sw, h: sh, dark: mix(col, '#000000', 0.8), off: 0 });
        }
        bx += bw + (R() < 0.3 ? 1 + Math.floor(R() * 4) : 0);
      }
      const fg = x.createLinearGradient(0, h * 0.3, 0, h);
      fg.addColorStop(0, 'rgba(150,25,40,0)'); fg.addColorStop(1, `rgba(170,30,45,${0.3 * depth + 0.06})`);
      x.fillStyle = fg; x.fillRect(0, h * 0.3, w, h * 0.7);
    }
    for (let i = 0; i < 3; i++) layer(i);
    // a highway on stilts crossing the city, its road keyed green so traffic shows only where it is in view
    const flyover = (y0, y1, thick, near) => {
      const ys = new Int16Array(w);
      for (let xx = 0; xx < w; xx++) { const k = xx / w; ys[xx] = Math.round(lerp(y0, y1, k) - Math.sin(k * Math.PI) * h * (near ? 0.03 : 0.015)); }
      for (let px2 = Math.floor(R() * 30); px2 < w; px2 += near ? 74 : 46) {
        const top = ys[Math.min(w - 1, px2)] + thick, pw2 = near ? 9 : 4;
        x.fillStyle = near ? '#1c070e' : '#2c0b15'; x.fillRect(px2, top, pw2, h - top);
        x.fillStyle = near ? 'rgba(255,130,140,0.18)' : 'rgba(255,130,140,0.1)'; x.fillRect(px2, top, 1, h - top);
      }
      for (let xx = 0; xx < w; xx++) {
        const y = ys[xx];
        x.fillStyle = near ? '#4a1a28' : '#4a1a2a'; x.fillRect(xx, y, 1, thick);          // the deck's side
        x.fillStyle = near ? '#2a0c16' : '#2e0f1a'; x.fillRect(xx, y + Math.ceil(thick * 0.6), 1, thick - Math.ceil(thick * 0.6));
        x.fillStyle = near ? '#e0909e' : '#a04a5c'; x.fillRect(xx, y, 1, 1);              // its lit edge
        if (near && xx % 3 === 0) { x.fillStyle = '#ff6a8a'; x.fillRect(xx, y + 2, 1, 1); } // a strip of lights along the side
        x.fillStyle = '#0c0306'; x.fillRect(xx, y + thick, 1, near ? 3 : 1);              // shadow under it
        x.fillStyle = '#00ff00'; x.fillRect(xx, y - 1, 1, 1);                             // the road (key)
        x.fillStyle = '#1e0a12'; x.fillRect(xx, y - 3, 1, 1);                             // top of the railing
        if (xx % (near ? 6 : 5) === 0) x.fillRect(xx, y - 3, 1, 2);                       // its posts
        if (near && xx % 24 === 0) { x.fillStyle = '#5a2030'; x.fillRect(xx, y + 1, 1, thick - 1); } // deck joints
      }
      for (let px2 = 8 + Math.floor(R() * 20); px2 < w; px2 += near ? 50 : 36) {           // street lamps along it
        const y = ys[px2], ph2 = near ? 11 : 7;
        x.fillStyle = '#14050a'; x.fillRect(px2, y - ph2, 1, ph2 - 2); x.fillRect(px2, y - ph2, 3, 1);
        x.fillStyle = '#ffc46a'; x.fillRect(px2 + 2, y - ph2 + 1, 1, 1); ex.fillStyle = '#ffc46a'; ex.fillRect(px2 + 1, y - ph2 + 1, 2, 1);
        glow(x, px2 + 2, y - ph2 + 3, near ? 9 : 6, 'rgba(255,190,110,0.22)');
      }
      C.flys.push({ ys, near, vis: null, cars: [] });
    };
    // screens bolted to the buildings: each painted magenta now and lit every frame (paintTsq)
    const TR = rng(91);
    const tsqPlace = (layerIdx, count) => {
      const pool = C.bld.filter((b) => b.i === layerIdx).sort(() => TR() - 0.5);
      let made = 0;
      for (const b of pool) {
        if (made >= count) break;
        const vertical = TR() < 0.28;
        const bw = vertical ? 5 + Math.floor(TR() * (layerIdx === 3 ? 6 : 3)) : Math.floor(b.w * (0.6 + TR() * (layerIdx === 3 ? 0.55 : 0.38)));
        const bh = vertical ? Math.floor(bw * (3 + TR() * 2.5)) : Math.max(7, Math.floor(bw * (0.45 + TR() * 0.5)));
        if (bw < 6 || (layerIdx < 3 && bw > b.w - 1)) continue;
        const bx = vertical ? (TR() < 0.5 ? b.x - 1 : b.x + b.w - bw + 1) : b.x + Math.floor((b.w - bw) / 2);
        const yLo = Math.max(b.top + 3, phone ? 0 : h * 0.3), yHi = phone ? b.top + (groundY - b.top) * 0.55 : h * 0.69;
        const by = Math.floor(yLo + TR() * Math.max(1, yHi - yLo - bh));
        if (by + bh > groundY - 16 || by < h * 0.12) continue;
        const clash = (r2, m) => bx < r2.x + r2.w + m && bx + bw + m > r2.x && by < r2.y + r2.h + m && by + bh + m > r2.y;
        if (C.tsq.some((r2) => r2.far === (layerIdx < 3) && clash(r2, 1)) || (C.gs && clash(C.gs, 5))) continue;
        x.fillStyle = '#080205'; x.fillRect(bx - 1, by - 1, bw + 2, bh + 2);                // the frame
        x.fillStyle = '#3a1a24'; x.fillRect(bx - 1, by - 1, bw + 2, 1);
        if (!vertical && TR() < 0.5) { x.fillStyle = '#0c0408'; x.fillRect(bx + 1, by - 3, bw - 2, 1); x.fillRect(bx + 2, by - 3, 1, 2); x.fillRect(bx + bw - 3, by - 3, 1, 2); } // a lamp bar on top
        x.fillStyle = '#ff00ff'; x.fillRect(bx, by, bw, bh);
        const [cv, cx2] = makeBuf(bw, bh);
        C.tsq.push({ x: bx, y: by, w: bw, h: bh, vertical, far: layerIdx < 3, cv, ctx: cx2, mask: null, until: 0, k: TR() });
        made++;
      }
    };
    flyover(Math.round(h * 0.5), Math.round(h * 0.57), 4, false);

    // the city's giant screen: a cat sitting in red light, filling the space between the boards
    {
      const gw = Math.round(phone ? w * 0.34 : Math.min(w * 0.15, h * 0.34)), gh = Math.round(gw * 1.3);
      const gx = Math.round(phone ? w * 0.6 : w * 0.5 - gw / 2), gy = Math.round(phone ? h * 0.2 : h * 0.04);
      x.fillStyle = '#12030a'; x.fillRect(gx - 3, gy - 3, gw + 6, h - gy);
      // the glass is painted in a key colour for now: after the whole city is drawn, the pixels
      // still showing it are the ones the screen may light (paintBigScreen masks to them)
      x.fillStyle = '#ff00ff'; x.fillRect(gx, gy, gw, gh);
      C.gs = { x: gx, y: gy, w: gw, h: gh };
      // a flyover crossing in front of the screen, far off; its lane is keyed green the same way
      const fy = Math.round(gy + gh * 0.9);
      x.fillStyle = '#12040a'; x.fillRect(0, fy, w, 3);
      x.fillStyle = '#00ff00'; x.fillRect(0, fy - 1, w, 1);
      x.fillStyle = '#2a0c16'; x.fillRect(0, fy + 3, w, 1);
      for (let px2 = 6; px2 < w; px2 += 26) { x.fillStyle = '#10030a'; x.fillRect(px2, fy + 3, 2, Math.round(h * 0.3)); }
      C.fly = { y: fy - 1, vis: null, cars: [] };
    }
    tsqPlace(2, phone ? 6 : 14);
    layer(3);
    for (let k = 0; k < 3; k++) tsqPlace(3, 99);                           // the near facades carry the most, stacked
    flyover(Math.round(h * (phone ? 0.53 : 0.55)), Math.round(h * (phone ? 0.57 : 0.6)), 8, true);

    // billboard rigs: a column to the ground, a catwalk under the board, lamp arms over it
    const steel = '#0c0508', steelLit = '#3a2a30';
    for (const b of boards) {
      const q = b.q.map(([px2, py]) => [P(px2), P(py)]), pq = b.pq.map(([px2, py]) => [P(px2), P(py)]);
      const at = (A, B, t) => [lerp(A[0], B[0], t), lerp(A[1], B[1], t)];
      const brand = b.id === 'aig' ? 'rgba(200,90,255,0.5)' : 'rgba(70,110,255,0.5)';
      const cxm = (q[0][0] + q[1][0]) / 2, cym = (q[0][1] + q[3][1]) / 2;
      glow(x, cxm, cym, (q[1][0] - q[0][0]) * 0.8, brand.replace('0.5', '0.28'));
      // columns from the plate down to the ground
      for (const t of [0.22, 0.78]) {
        const top = at(pq[3], pq[2], t), cw2 = Math.max(4, Math.round(lerp(q[3][1] - q[0][1], q[2][1] - q[1][1], t) * 0.06));
        const cg = x.createLinearGradient(top[0], 0, top[0] + cw2, 0);
        cg.addColorStop(0, steelLit); cg.addColorStop(1, '#040203');
        x.fillStyle = cg; x.fillRect(Math.round(top[0] - cw2 / 2), Math.round(top[1]), cw2, h);
      }
      // hangers between board and plate
      x.fillStyle = steel;
      for (const t of [0.1, 0.9]) { const a = at(q[3], q[2], t), bb = at(pq[0], pq[1], t); x.fillRect(Math.round(a[0]), Math.round(a[1]), 1, Math.max(1, Math.round(bb[1] - a[1]))); }
      // the frame: a dark slab a little larger than the face, in the same perspective
      const grow = (pts, k) => { const mx2 = pts.reduce((s, p) => s + p[0], 0) / 4, my2 = pts.reduce((s, p) => s + p[1], 0) / 4; return pts.map(([px2, py]) => [mx2 + (px2 - mx2) * k, my2 + (py - my2) * (k + 0.03)]); };
      for (const [pts, col] of [[grow(q, 1.03), '#060204'], [grow(pq, 1.03), '#060204']]) {
        x.fillStyle = col; x.beginPath(); pts.forEach(([px2, py], i) => (i ? x.lineTo(px2, py) : x.moveTo(px2, py))); x.closePath(); x.fill();
      }
      // a catwalk with a railing along the bottom of the plate
      const c0 = at(pq[3], pq[2], -0.03), c1 = at(pq[3], pq[2], 1.03);
      x.strokeStyle = steel; x.lineWidth = 2; x.beginPath(); x.moveTo(c0[0], c0[1] + 2); x.lineTo(c1[0], c1[1] + 2); x.stroke();
      x.lineWidth = 1; x.beginPath(); x.moveTo(c0[0], c0[1] - 4); x.lineTo(c1[0], c1[1] - 4); x.stroke();
      // lamp arms along the top edge, each throwing a cone onto the face
      const lamps = phone ? 3 : 4;
      for (let i = 0; i < lamps; i++) {
        const t = (i + 0.5) / lamps, top = at(q[0], q[1], t), side = lerp(q[3][1] - q[0][1], q[2][1] - q[1][1], t);
        // a lamp on an arm that leans out over the face: post, arm, hood, and the lit lens under it
        const reach = Math.max(4, Math.round(side * 0.1)), lx = Math.round(top[0]), ly = Math.round(top[1] - reach);
        const lw2 = Math.max(3, Math.round(side * 0.06));
        x.fillStyle = steel; x.fillRect(lx, ly, 2, Math.round(top[1] - ly));
        x.fillRect(lx - lw2, ly - 2, lw2 * 2 + 2, 3);
        x.fillStyle = '#fff6e0'; x.fillRect(lx - lw2 + 1, ly + 1, lw2 * 2, 1);
        ex.fillStyle = '#fff6e0'; ex.fillRect(lx - lw2 + 1, ly + 1, lw2 * 2, 2);
        glow(x, lx + 1, ly + 2, lw2 * 2.5, 'rgba(255,245,225,0.25)');
      }
    }

    // wires strung across the street
    x.strokeStyle = '#050203'; x.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const y0 = h * (0.45 + R() * 0.22), y1 = h * (0.45 + R() * 0.22), sag = 8 + R() * 20;
      x.beginPath(); x.moveTo(0, y0); x.quadraticCurveTo(w / 2, (y0 + y1) / 2 + sag * 2, w, y1); x.stroke();
    }
    // more cable: lines slung between the buildings at every height, lanterns and little flags on some
    x.save(); x.beginPath(); x.rect(0, 0, w, h); x.rect(C.gs.x - 4, C.gs.y - 4, C.gs.w + 8, C.gs.h + 8); x.clip('evenodd');
    for (let i = 0; i < (phone ? 14 : 30); i++) {
      const x0 = R() * w, len = w * (0.08 + R() * 0.3), x1 = Math.min(w + 10, x0 + len), y0 = h * (0.12 + R() * 0.5), y1 = y0 + (R() - 0.5) * h * 0.1, sag = 4 + R() * 16;
      x.strokeStyle = R() < 0.7 ? '#060203' : '#1a0a10'; x.lineWidth = R() < 0.2 ? 2 : 1;
      x.beginPath(); x.moveTo(x0, y0); x.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + sag * 2, x1, y1); x.stroke();
      const along = (t2) => [lerp(lerp(x0, (x0 + x1) / 2, t2), lerp((x0 + x1) / 2, x1, t2), t2), lerp(lerp(y0, (y0 + y1) / 2 + sag * 2, t2), lerp((y0 + y1) / 2 + sag * 2, y1, t2), t2)];
      const kind = R();
      if (kind < 0.3) for (let t2 = 0.1; t2 < 0.95; t2 += 0.12 + R() * 0.1) {             // paper lanterns
        const [lx, ly] = along(t2), col = R() < 0.6 ? '#ff5a3a' : '#ffcf5a';
        x.fillStyle = '#060203'; x.fillRect(lx | 0, ly | 0, 1, 2);
        x.fillStyle = col; x.fillRect((lx | 0) - 1, (ly | 0) + 2, 3, 3); ex.fillStyle = col; ex.fillRect((lx | 0) - 1, (ly | 0) + 2, 3, 3);
      } else if (kind < 0.5) for (let t2 = 0.05; t2 < 0.97; t2 += 0.05) {                  // a string of little flags
        const [lx, ly] = along(t2); x.fillStyle = neon[(t2 * 40 | 0) % neon.length]; x.globalAlpha = 0.7; x.fillRect(lx | 0, (ly | 0) + 1, 2, 2); x.globalAlpha = 1;
      } else if (kind < 0.6) { const [lx, ly] = along(0.3 + R() * 0.4); x.fillStyle = '#060203'; x.fillRect(lx | 0, ly | 0, 1, 6 + R() * 14); } // a loose end hanging
    }
    // tangles of cable coming off the buildings at the top corners
    for (const [ax, dir] of [[0, 1], [w, -1]]) for (let i = 0; i < 7; i++) {
      x.strokeStyle = '#050102'; x.lineWidth = 1 + (R() < 0.3 ? 1 : 0);
      const y0 = h * (0.05 + R() * 0.25), ex2 = ax + dir * w * (0.1 + R() * 0.25);
      x.beginPath(); x.moveTo(ax, y0); x.quadraticCurveTo((ax + ex2) / 2, y0 + h * (0.08 + R() * 0.12), ex2, y0 + h * (R() - 0.3) * 0.1); x.stroke();
    }
    x.restore();
    // the street under the line: wet, catching the red and the neon
    const sy0 = groundY + 6;
    const st = x.createLinearGradient(0, sy0, 0, h);
    st.addColorStop(0, '#1d050b'); st.addColorStop(1, '#050103');
    x.fillStyle = st; x.fillRect(0, sy0, w, h - sy0);
    for (let xx = 0; xx < w; xx += 3 + R() * 9) { x.fillStyle = `rgba(255,${60 + R() * 120 | 0},110,${0.06 + R() * 0.16})`; x.fillRect(xx, sy0 + 2 + R() * (h - sy0 - 3), 4 + R() * 8, 1); }
    // the elevated line: beam on pillars, rail, red signal lamps
    for (let px2 = 14; px2 < w; px2 += Math.round(w * (phone ? 0.5 : 0.28))) {
      const pg = x.createLinearGradient(px2, 0, px2 + 10, 0);
      pg.addColorStop(0, '#4a3a3e'); pg.addColorStop(1, '#140a0d');
      x.fillStyle = pg; x.fillRect(px2, groundY, 10, h - groundY);
      x.fillStyle = '#ff2a3a'; x.fillRect(px2 + 4, groundY + 9, 2, 2); ex.fillStyle = '#ff2a3a'; ex.fillRect(px2 + 4, groundY + 9, 2, 2);
    }
    const bg2 = x.createLinearGradient(0, groundY, 0, groundY + 7);
    bg2.addColorStop(0, '#6a5a5e'); bg2.addColorStop(1, '#1e1215');
    x.fillStyle = bg2; x.fillRect(0, groundY, w, 7);
    x.fillStyle = '#c9bec2'; x.fillRect(0, groundY - 1, w, 1);
    // the bridge railing behind her
    const dy = P(deck);
    x.fillStyle = '#4a2a36'; x.fillRect(0, dy - 13, w, 2);
    x.fillStyle = '#24121a'; x.fillRect(0, dy - 7, w, 1);
    for (let xx = 0; xx < w; xx += 9) { x.fillStyle = '#2a1620'; x.fillRect(xx, dy - 13, 1, 13); }

    // read the keys back: which screen pixels and which stretches of the flyover are in view
    {
      const G = C.gs, id = x.getImageData(G.x, G.y, G.w, G.h), d = id.data;
      const [mk, mx] = makeBuf(G.w, G.h), md = mx.createImageData(G.w, G.h);
      for (let i = 0; i < d.length; i += 4) {
        const on = d[i] > 150 && d[i + 1] < 60 && d[i + 2] > 140;
        md.data[i + 3] = on ? 255 : 0;
        if (on) { d[i] = 22; d[i + 1] = 3; d[i + 2] = 7; }                       // dark glass under the picture
      }
      x.putImageData(id, G.x, G.y); mx.putImageData(md, 0, 0);
      G.mask = mk; [G.cv, G.ctx] = makeBuf(G.w, G.h);
      // grime and an LED grid, so the screen reads as a big panel a long way off
      const [gr, grx] = makeBuf(G.w, G.h), GR = rng(77);
      for (let yy = 0; yy < G.h; yy += 2) { grx.fillStyle = 'rgba(0,0,0,0.22)'; grx.fillRect(0, yy, G.w, 1); }
      for (let xx = 0; xx < G.w; xx += 3) { grx.fillStyle = 'rgba(0,0,0,0.14)'; grx.fillRect(xx, 0, 1, G.h); }
      for (let k = 0; k < G.w * 0.6; k++) { grx.fillStyle = `rgba(20,4,8,${0.08 + GR() * 0.16})`; grx.fillRect(GR() * G.w | 0, GR() * G.h * 0.5 | 0, 1, 2 + GR() * G.h * 0.4 | 0); }
      for (let k = 0; k < 6; k++) { grx.fillStyle = 'rgba(0,0,0,0.5)'; grx.fillRect(GR() * G.w | 0, GR() * G.h | 0, 1 + (GR() * 3 | 0), 1 + (GR() * 2 | 0)); } // dead modules
      G.grime = gr;
      const F = C.fly, row = x.getImageData(0, F.y, w, 1).data;
      F.vis = new Uint8Array(w);
      for (let xx = 0; xx < w; xx++) {
        const i = xx * 4, on = row[i + 1] > 150 && row[i] < 100 && row[i + 2] < 100;
        F.vis[xx] = on ? 1 : 0;
        if (on) { x.fillStyle = '#3a1822'; x.fillRect(xx, F.y, 1, 1); }
      }
      const CR = rng(12);
      F.cars = Array.from({ length: Math.round(w / 22) }, () => { const dir = CR() < 0.5 ? 1 : -1; return { x: CR() * w, dir, v: (12 + CR() * 22) * dir, len: 1 + (CR() < 0.3 ? 1 : 0) }; });
    }

    // read the new keys back too: each screen's visible pixels, and each highway's visible road
    {
      const all = x.getImageData(0, 0, w, h), d = all.data;
      for (const b of C.tsq) {
        const [mk, mx] = makeBuf(b.w, b.h), md = mx.createImageData(b.w, b.h);
        for (let yy = 0; yy < b.h; yy++) for (let xx = 0; xx < b.w; xx++) {
          const o = ((b.y + yy) * w + b.x + xx) * 4, on = d[o] > 150 && d[o + 1] < 60 && d[o + 2] > 140;
          md.data[(yy * b.w + xx) * 4 + 3] = on ? 255 : 0;
          if (on) { d[o] = 14; d[o + 1] = 3; d[o + 2] = 7; }
        }
        mx.putImageData(md, 0, 0); b.mask = mk;
      }
      const CR = rng(33);
      for (const F of C.flys) {
        F.vis = new Uint8Array(w);
        for (let xx = 0; xx < w; xx++) {
          const y = F.ys[xx] - 1; if (y < 0 || y >= h) continue;
          const o = (y * w + xx) * 4, on = d[o + 1] > 150 && d[o] < 110 && d[o + 2] < 110;
          F.vis[xx] = on ? 1 : 0;
          if (on) { d[o] = F.near ? 52 : 44; d[o + 1] = 20; d[o + 2] = 30; }
        }
        F.cars = Array.from({ length: Math.round(w / (F.near ? 26 : 18)) }, () => { const dir = CR() < 0.5 ? 1 : -1; return { x: CR() * w, dir, v: (F.near ? 34 + CR() * 40 : 16 + CR() * 24) * dir, len: (F.near ? 2 : 1) + (CR() < 0.3 ? 1 : 0) }; });
      }
      x.putImageData(all, 0, 0);
    }
    bloom(x, e, 0.7);
    dither(x, 0, 0, w, h, 7, false);
    C.bg = c;

    /* a blimp with an ad band, drifting over the top of the city */
    {
      const bw = phone ? 44 : 64, bh = Math.round(bw * 0.3), [bc, bx2] = makeBuf(bw + 8, bh + 8);
      const bg3 = bx2.createLinearGradient(0, 0, 0, bh);
      bg3.addColorStop(0, '#6a5058'); bg3.addColorStop(0.35, '#3a252c'); bg3.addColorStop(1, '#14080c');
      bx2.fillStyle = bg3; bx2.beginPath(); bx2.ellipse(bw / 2, bh / 2 + 1, bw / 2, bh / 2, 0, 0, Math.PI * 2); bx2.fill();
      bx2.fillStyle = '#1a0b10'; bx2.beginPath(); bx2.moveTo(3, bh / 2); bx2.lineTo(-1, 0); bx2.lineTo(7, bh * 0.3); bx2.fill(); bx2.beginPath(); bx2.moveTo(3, bh / 2 + 2); bx2.lineTo(-1, bh + 1); bx2.lineTo(7, bh * 0.75); bx2.fill();
      bx2.fillStyle = '#0c0407'; bx2.fillRect(bw * 0.42, bh + 1, bw * 0.16, 3);
      bx2.fillStyle = '#ff3a4a'; bx2.fillRect(bw * 0.5, bh + 3, 1, 1); bx2.fillRect(bw - 2, bh / 2, 1, 1);
      const bandW = Math.round(bw * 0.6), bandH = Math.max(6, Math.round(bh * 0.42)), [band, bandx] = makeBuf(bandW, bandH);
      C.blimp = { x: w * 0.2, y: h * (phone ? 0.07 : 0.06), w: bw, cv: bc, band, bctx: bandx, bw: bandW, bh: bandH, bx0: Math.round(bw * 0.2), by0: Math.round((bh - bandH) / 2 + 1) };
    }

    /* in front of the train: the bridge deck and its truss */
    const [front, frx] = makeBuf(w, h);
    const dg = frx.createLinearGradient(0, dy, 0, dy + 9);
    dg.addColorStop(0, '#d8aab2'); dg.addColorStop(0.15, '#6a3a46'); dg.addColorStop(1, '#1a0a10');
    frx.fillStyle = dg; frx.fillRect(0, dy, w, 9);
    frx.strokeStyle = '#2c1219'; frx.lineWidth = 2;
    for (let xx = 0; xx < w; xx += 18) { frx.beginPath(); frx.moveTo(xx, dy + 9); frx.lineTo(xx + 9, dy + 20); frx.lineTo(xx + 18, dy + 9); frx.stroke(); }
    frx.fillStyle = '#1a0a10'; frx.fillRect(0, dy + 20, w, 3);
    for (let xx = 30; xx < w; xx += Math.round(w * 0.22)) { frx.fillStyle = '#ff6a8a'; frx.fillRect(xx, dy + 2, 2, 1); glow(frx, xx + 1, dy + 3, 8, 'rgba(255,90,140,0.35)'); }
    dither(frx, 0, 0, w, h, 6, true);
    C.front = front;

    /* the train cars, drawn once: an engine and passenger cars, maroon with lit windows */
    const carW = Math.round(P(Math.max(phone ? 300 : 420, CW * (phone ? 0.8 : 0.36)))), carH = Math.round(P(th));
    const car = (engine) => {
      const [cv, k] = makeBuf(carW, carH + 4);
      const body = k.createLinearGradient(0, 0, 0, carH);
      body.addColorStop(0, '#2a0b12'); body.addColorStop(0.12, '#8a2032'); body.addColorStop(0.5, '#5a1220'); body.addColorStop(1, '#1d060b');
      k.fillStyle = body; k.fillRect(1, 2, carW - 2, carH - 6);
      k.fillStyle = '#16070b'; k.fillRect(3, 0, carW - 6, 3);
      for (let xx = 10; xx < carW - 14; xx += 26) { k.fillStyle = '#3a2228'; k.fillRect(xx, 0, 8, 2); }
      const wy = Math.round(carH * 0.24), wh = Math.round(carH * 0.34);
      for (let xx = engine ? 20 : 8; xx < carW - 12; xx += 15) {
        const wg = k.createLinearGradient(0, wy, 0, wy + wh);
        wg.addColorStop(0, '#d8fbff'); wg.addColorStop(1, '#2bb4c9');
        k.fillStyle = wg; k.fillRect(xx, wy, 11, wh);
        if (Math.random() < 0.6) { k.fillStyle = '#0d2c33'; const px2 = xx + 2 + Math.random() * 6; k.fillRect(px2, wy + wh * 0.35, 3, wh * 0.65); k.fillRect(px2 + 0.5, wy + wh * 0.18, 2, 2); }
      }
      for (let xx = Math.round(carW * 0.3); xx < carW; xx += Math.round(carW * 0.4)) { k.fillStyle = '#1d060b'; k.fillRect(xx, wy - 2, 1, carH - wy - 4); k.fillRect(xx + 12, wy - 2, 1, carH - wy - 4); }
      k.fillStyle = '#ffd23a'; k.fillRect(1, carH - 8, carW - 2, 1);
      for (const bx of [carW * 0.12, carW * 0.82]) { k.fillStyle = '#09030a'; k.fillRect(bx, carH - 5, 22, 5); k.fillStyle = '#4a3a40'; k.fillRect(bx + 3, carH - 2, 5, 2); k.fillRect(bx + 14, carH - 2, 5, 2); }
      if (engine) {
        k.fillStyle = '#ffe9a8'; k.fillRect(carW - 6, carH - 14, 4, 3);
        k.fillStyle = '#10232a'; k.fillRect(carW - 18, wy - 2, 14, wh + 2);
        k.fillStyle = '#ffb000'; k.fillRect(carW - 17, wy - 6, 12, 2);
      }
      dither(k, 0, 0, carW, carH + 4, 6, true);
      return cv;
    };
    C.cars = { engine: car(true), coach: car(false), w: carW * PX, n: 5 };
    train.len = C.cars.w * C.cars.n;
    train.v = Math.max(800, CW * 0.95);

    const R2 = rng(6);
    C.rain = Array.from({ length: Math.round(w * h / 650) }, () => ({ x: R2() * w, y: R2() * h, l: 4 + R2() * 6, v: 220 + R2() * 160 }));
    cbx = fit(cityBg, PX);
    cityFx.width = Math.ceil(CW); cityFx.height = Math.ceil(CHt);
    cfx = cityFx.getContext('2d', { willReadFrequently: true });
    cc.x = clamp(cc.x || CW * 0.06, CW * 0.03, CW * 0.97);
  }

  function enterCity() {
    need('street');
    scene = 'city'; leaving = false;
    sewerSec.classList.add('off'); rooftop.classList.add('off'); citySec.classList.remove('off');
    Object.assign(cc, { x: CW * (phone ? 0.14 : 0.06), dir: 1, jy: 0, vy: 0, air: false, pose: 'sit', still: 1 });
    train.on = false; train.next = 2.2;
    cityTitle.classList.add('on');
    setTimeout(() => cityTitle.classList.remove('on'), 2400);
  }

  // the horn: a three-note chord through a muffled filter; its pitch rises while the train comes
  // and drops as it goes away (doppler); a low rumble of noise rides with it
  function trainSound() {
    if (muted) return null;
    try { actx = actx || new AudioContext(); } catch { return null; }
    const a = actx, n = a.currentTime, out = a.createGain(), lp = a.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1600; out.gain.value = 0;
    lp.connect(out).connect(a.destination);
    const oscs = [311, 370, 466].map((f) => { const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(n); return o; });
    const nb = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = nb.getChannelData(0);
    let last = 0; for (let i = 0; i < d.length; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = last * 6; }
    const rum = a.createBufferSource(), rg = a.createGain(), rf = a.createBiquadFilter();
    rum.buffer = nb; rum.loop = true; rf.type = 'lowpass'; rf.frequency.value = 220; rg.gain.value = 0;
    rum.connect(rf).connect(rg).connect(a.destination); rum.start(n);
    return { oscs, out, rg, rum, base: [311, 370, 466], hornEnd: n + 2.6 };
  }
  function stopTrainSound(s2) {
    if (!s2 || !actx) return;
    const n = actx.currentTime;
    s2.out.gain.setTargetAtTime(0, n, 0.15); s2.rg.gain.setTargetAtTime(0, n, 0.3);
    setTimeout(() => { s2.oscs.forEach((o) => o.stop()); s2.rum.stop(); }, 1500);
  }

  /* the city's big screen: a black cat's face, a wink, a glitch, dead air, then a notice */
  // one 13 second programme, looped
  const PROG = [['face', 3.4], ['wink', 1.6], ['glitch', 1.1], ['off', 0.45], ['dark', 1.1], ['on', 0.35], ['missing', 3.2], ['off', 0.45], ['dark', 1.35]];
  const PROG_LEN = PROG.reduce((a, p) => a + p[1], 0);
  const [gsBuf, gsx] = makeBuf(48, 64);
  // paint what the screen is showing, at its own 48 x 64 resolution
  function gsContent(kind, t) {
    const g = gsx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, '#ff6f60'); g.addColorStop(1, '#b0152c');
    gsx.fillStyle = g; gsx.fillRect(0, 0, 48, 64);
    if (kind === 'missing') {
      // a lost-cat notice: the face small, the words big, blinking
      drawFace(fb, 'idle', 0.1);
      gsx.drawImage(faceBuf, 10, 17, 28, 21);
      if (t % 0.8 < 0.55) {
        gsx.fillStyle = '#1a0206'; gsx.textAlign = 'center'; gsx.textBaseline = 'alphabetic';
        gsx.font = '15px VT323, monospace'; gsx.fillText('MISSING', 24, 14);
        gsx.fillText('CAT', 24, 51);
      }
      return;
    }
    drawFace(fb, kind === 'wink' ? 'wink' : 'idle', kind === 'wink' ? 0.6 : t);
    gsx.drawImage(faceBuf, 0, 6, 48, 36);
  }
  function drawBigScreen(ctx, S, t) {
    let T = RM ? 0.5 : t % PROG_LEN, i = 0;
    while (T > PROG[i][1]) { T -= PROG[i][1]; i++; }
    const [kind, len] = PROG[i], p = T / len;
    ctx.fillStyle = '#160307'; ctx.fillRect(S.x, S.y, S.w, S.h);
    if (kind === 'dark') { ctx.fillStyle = 'rgba(255,120,120,0.05)'; ctx.fillRect(S.x + 2, S.y + 2, Math.round(S.w * 0.3), 1); return kind; }
    ctx.imageSmoothingEnabled = false;
    const prev = PROG[(i + PROG.length - 1) % PROG.length][0];
    if (kind === 'off') {
      // the tube dies: the picture squeezes to a bright line, then the line to a dot
      gsContent(prev === 'glitch' ? 'face' : 'missing', t);
      const sy = Math.max(1, S.h * (1 - Math.min(1, p / 0.6))), sx = p < 0.6 ? S.w : Math.max(1, S.w * (1 - (p - 0.6) / 0.4));
      const cx = S.x + S.w / 2, cy = S.y + S.h / 2;
      if (p < 0.6) ctx.drawImage(gsBuf, cx - sx / 2, cy - sy / 2, sx, sy);
      ctx.fillStyle = '#fff4f0'; ctx.fillRect(Math.round(cx - sx / 2), Math.round(cy), Math.round(sx), 1);
      glow(ctx, cx, cy, S.w * 0.4 * (1 - p * 0.6), 'rgba(255,220,210,0.35)');
      return kind;
    }
    if (kind === 'on') {
      gsContent('missing', 0);
      const sy = Math.max(1, S.h * p), cy = S.y + S.h / 2;
      ctx.drawImage(gsBuf, S.x, cy - sy / 2, S.w, sy);
      ctx.fillStyle = `rgba(255,240,235,${0.6 * (1 - p)})`; ctx.fillRect(S.x, cy - sy / 2, S.w, sy);
    } else if (kind === 'glitch') {
      // torn slices, a colour split, snow and dropouts, getting worse until it dies
      gsContent(Math.random() < 0.5 ? 'wink' : 'face', t);
      for (let y = 0; y < S.h;) {
        const hh = 1 + Math.floor(Math.random() * 5), off = Math.random() < 0.3 + p * 0.5 ? Math.round((Math.random() - 0.5) * S.w * 0.4 * (0.4 + p)) : 0;
        const sy = Math.floor(y / S.h * 64);
        ctx.drawImage(gsBuf, 0, sy, 48, Math.max(1, Math.round(hh / S.h * 64)), S.x + off, S.y + y, S.w, hh);
        y += hh;
      }
      ctx.fillStyle = 'rgba(0,255,240,0.18)'; ctx.fillRect(S.x + Math.round(Math.random() * 6 - 3), S.y, S.w, S.h);
      for (let k = 0; k < 60 * (0.5 + p); k++) { ctx.fillStyle = Math.random() < 0.5 ? '#ffffff' : '#160307'; ctx.fillRect(S.x + (Math.random() * S.w | 0), S.y + (Math.random() * S.h | 0), 1 + (Math.random() * 3 | 0), 1); }
      if (Math.random() < 0.35) { ctx.fillStyle = 'rgba(22,3,7,0.9)'; ctx.fillRect(S.x, S.y + (Math.random() * S.h | 0), S.w, 2 + (Math.random() * 6 | 0)); }
    } else {
      gsContent(kind, T);
      ctx.drawImage(gsBuf, S.x, S.y, S.w, S.h);
    }
    // scanlines and the light it throws into the rain
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = S.y; y < S.y + S.h; y += 2) ctx.fillRect(S.x, y, S.w, 1);
    return kind;
  }
  function paintBigScreen(t, dt) {
    const G = C.gs; if (!G || !G.ctx) return;
    const sx = G.ctx;
    sx.globalCompositeOperation = 'source-over';
    const kind = drawBigScreen(sx, { x: 0, y: 0, w: G.w, h: G.h }, t);
    // distance: the panel's grid and grime, then the red haze between us and it
    sx.drawImage(G.grime, 0, 0);
    sx.fillStyle = 'rgba(140,22,40,0.22)'; sx.fillRect(0, 0, G.w, G.h);
    sx.globalCompositeOperation = 'destination-in'; sx.drawImage(G.mask, 0, 0);
    sx.globalCompositeOperation = 'source-over';
    cbx.drawImage(G.cv, G.x, G.y);
    if (kind !== 'dark' && kind !== 'off') {
      cbx.save(); cbx.globalCompositeOperation = 'lighter';
      glow(cbx, G.x + G.w / 2, G.y + G.h / 2, G.w * 0.9, kind === 'glitch' ? 'rgba(120,255,240,0.06)' : 'rgba(255,70,80,0.08)');
      cbx.restore();
    }
    // tiny cars on the flyover: tail lights one way, headlights the other
    const F = C.fly; if (!F || !F.vis) return;
    for (const car of F.cars) {
      if (!RM) car.x += car.v * dt;
      if (car.x > BW + 4) car.x = -4; else if (car.x < -4) car.x = BW + 4;
      cbx.fillStyle = car.dir > 0 ? '#ff3a4a' : '#fff1c4';
      for (let k = 0; k <= car.len; k++) { const px2 = Math.round(car.x) - k * car.dir; if (F.vis[px2]) cbx.fillRect(px2, F.y, 1, 1); }
    }
  }

  /* the city's ad screens: each picks a programme, runs it a few seconds, flickers, moves on */
  const TSQ_WORDS = ['NEKO COLA', 'OPEN 24H', 'RAMEN', 'SALE', 'HOTEL', 'MEOW', 'KARAOKE', 'LIVE', 'UPLINK', 'DRINK', 'SUSHI', 'BAR', 'NOODLE', 'NEON', 'LOST?', 'NO SIGNAL', 'TAXI', 'CLUB', '猫', '夜', '雨', '酒'];
  const TSQ_KINDS = ['word', 'word', 'marquee', 'marquee', 'hue', 'bars', 'static', 'cat', 'chart', 'stripes'];
  const TSQ_COLS = ['#ff2e63', '#2ef2e0', '#ffcf3a', '#ff5ad8', '#ff7a2a', '#7a8cff', '#ffffff', '#5aff8a'];
  const hexA = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
  function paintTsq(t, dt) {
    const M = Math.random;
    for (const b of C.tsq) {
      if (!b.mask) continue;
      if (t > b.until) {
        b.kind = b.vertical ? (M() < 0.7 ? 'vword' : 'hue') : TSQ_KINDS[(M() * TSQ_KINDS.length) | 0];
        b.text = TSQ_WORDS[(M() * TSQ_WORDS.length) | 0];
        b.col = TSQ_COLS[(M() * TSQ_COLS.length) | 0]; b.bg = TSQ_COLS[(M() * TSQ_COLS.length) | 0];
        if (b.bg === b.col) b.bg = '#14030a';
        b.until = t + (RM ? 9999 : 2 + M() * 5); b.from = t;
      }
      const k = b.ctx, W = b.w, H = b.h, T = t - b.from;
      k.globalCompositeOperation = 'source-over'; k.globalAlpha = 1;
      k.textAlign = 'center'; k.textBaseline = 'middle';
      if (b.kind === 'word') {
        k.fillStyle = b.bg; k.fillRect(0, 0, W, H);
        if (T % 1.2 < 0.9 || b.k > 0.5) { k.fillStyle = b.bg === '#14030a' ? b.col : '#14030a'; k.font = `${Math.max(7, Math.min(H - 1, Math.floor(W / b.text.length * 1.9)))}px VT323, monospace`; k.fillText(b.text, W / 2, H / 2 + 1); }
      } else if (b.kind === 'marquee') {
        k.fillStyle = b.k < 0.5 ? b.bg : '#12030a'; k.fillRect(0, 0, W, H);
        const fs = Math.max(7, Math.min(H - 1, 12)); k.font = `${fs}px VT323, monospace`; k.textAlign = 'left';
        const tw = k.measureText(b.text + '   ').width, off = (T * 14) % tw;
        k.fillStyle = b.k < 0.5 ? (b.bg === '#14030a' ? b.col : '#14030a') : b.col; for (let px2 = -off; px2 < W; px2 += tw) k.fillText(b.text, px2, H / 2 + 1);
      } else if (b.kind === 'vword') {
        k.fillStyle = '#12030a'; k.fillRect(0, 0, W, H);
        const chars = [...b.text.replace(/ /g, '')].slice(0, Math.floor(H / (W + 1)));
        k.font = `${W + 2}px VT323, monospace`;
        chars.forEach((ch, i) => { k.fillStyle = (Math.floor(T * 3) + i) % chars.length === 0 ? '#ffffff' : b.col; k.fillText(ch, W / 2, (i + 0.5) * (H / chars.length) + 1); });
      } else if (b.kind === 'hue') {
        k.fillStyle = `hsl(${(t * 50 + b.k * 360) % 360},90%,${45 + 10 * Math.sin(t * 3)}%)`; k.fillRect(0, 0, W, H);
        k.fillStyle = 'rgba(255,255,255,0.5)'; k.beginPath(); k.arc(W / 2, H / 2, Math.min(W, H) * (0.2 + 0.15 * Math.sin(t * 4)), 0, Math.PI * 2); k.fill();
      } else if (b.kind === 'bars') {
        ['#c8c8c8', '#d6d04a', '#4ad6d0', '#4ad64a', '#d04ad6', '#d64a4a', '#4a4ad6'].forEach((col, i) => { k.fillStyle = col; k.fillRect(Math.floor(i * W / 7), 0, Math.ceil(W / 7), H); });
      } else if (b.kind === 'static') {
        for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx += 2) { const v = M() * 220 | 0; k.fillStyle = `rgb(${v},${v},${v})`; k.fillRect(xx, yy, 2, 1); }
      } else if (b.kind === 'cat') {
        k.fillStyle = '#ff8fd6'; k.fillRect(0, 0, W, H);
        const s2 = Math.min(W / 48, H / 36); k.imageSmoothingEnabled = false; k.drawImage(faceBuf, (W - 48 * s2) / 2, (H - 36 * s2) / 2, 48 * s2, 36 * s2);
      } else if (b.kind === 'chart') {
        k.fillStyle = '#04140f'; k.fillRect(0, 0, W, H);
        k.fillStyle = '#5aff8a'; for (let xx = 0; xx < W; xx++) { const v = H * (0.8 - 0.6 * ((xx + T * 6) % W) / W) + Math.sin((xx + T * 10) * 0.9) * 1.5; k.fillRect(xx, v | 0, 1, 1); }
        k.fillStyle = '#ffffff'; k.font = '8px VT323, monospace'; k.fillText('+' + (Math.floor(T * 7) % 99) + '%', W / 2, 4);
      } else {
        for (let yy = 0; yy < H; yy += 2) { k.fillStyle = (Math.floor(yy / 2 + T * 8) % 2) ? b.col : b.bg; k.fillRect(0, yy, W, 2); }
      }
      // the tube: rows, a flicker now and then, a tear, and the haze between us and it
      if (!RM) {
        const f = M();
        if (f < 0.025) { k.fillStyle = 'rgba(10,2,5,0.85)'; k.fillRect(0, 0, W, H); }
        else if (f < 0.05) { const ty = (M() * H) | 0; k.drawImage(b.cv, 0, ty, W, 2, Math.round((M() - 0.5) * 4), ty, W, 2); }
      }
      k.fillStyle = 'rgba(0,0,0,0.22)'; for (let yy = 1; yy < H; yy += 2) k.fillRect(0, yy, W, 1);
      k.fillStyle = b.far ? 'rgba(140,22,40,0.28)' : 'rgba(140,22,40,0.1)'; k.fillRect(0, 0, W, H);
      k.globalCompositeOperation = 'destination-in'; k.drawImage(b.mask, 0, 0);
      cbx.drawImage(b.cv, b.x, b.y);
      // the light it throws on the wet air around it
      cbx.save(); cbx.globalCompositeOperation = 'lighter';
      glow(cbx, b.x + W / 2, b.y + H / 2, Math.max(W, H) * 1.1, hexA(b.kind === 'word' ? b.bg === '#14030a' ? b.col : b.bg : b.col || '#ff2e63', b.far ? 0.08 : 0.15));
      cbx.restore();
    }
    // traffic on the highways
    for (const F of C.flys) {
      if (!F.vis) continue;
      for (const car of F.cars) {
        if (!RM) car.x += car.v * dt;
        if (car.x > BW + 4) car.x = -4; else if (car.x < -4) car.x = BW + 4;
        for (let kk = 0; kk <= car.len; kk++) {
          const px2 = Math.round(car.x) - kk * car.dir; if (!F.vis[px2]) continue;
          cbx.fillStyle = kk === 0 ? (car.dir > 0 ? '#ff3a4a' : '#fff1c4') : (F.near ? '#2a0e16' : '#3a1822');
          cbx.fillRect(px2, F.ys[px2] - 1, 1, 1);
          if (F.near && kk === 0) { cbx.fillStyle = car.dir > 0 ? 'rgba(255,58,74,0.35)' : 'rgba(255,241,196,0.35)'; cbx.fillRect(px2 + car.dir, F.ys[px2] - 1, 2 * car.dir, 1); }
        }
      }
    }
    // the blimp, drifting over with its ad running
    const B = C.blimp; if (!B) return;
    if (!RM) B.x += dt * 5; if (B.x > BW + 10) B.x = -B.w - 10;
    const bx = Math.round(B.x), by = Math.round(B.y + Math.sin(t * 0.4) * 1.5);
    cbx.drawImage(B.cv, bx, by);
    const k = B.bctx; k.fillStyle = '#120308'; k.fillRect(0, 0, B.bw, B.bh);
    k.font = '8px VT323, monospace'; k.textAlign = 'left'; k.textBaseline = 'middle'; k.fillStyle = '#ffcf3a';
    const txt = 'MISSING: ONE BLACK CAT  *  REWARD  *  ', tw = k.measureText(txt).width, off = (t * 10) % tw;
    for (let px2 = -off; px2 < B.bw; px2 += tw) k.fillText(txt, px2, B.bh / 2 + 1);
    if (!RM && Math.random() < 0.02) { k.fillStyle = 'rgba(0,0,0,0.8)'; k.fillRect(0, 0, B.bw, B.bh); }
    cbx.drawImage(B.band, bx + B.bx0, by + B.by0);
  }

  function stepCity(dt, now) {
    const u = C.u, c = cc, ctl = activeCat() === c, t = now / 1000;
    let speed = 0;
    if (ctl && keys.l !== keys.r) { c.dir = keys.r ? 1 : -1; speed = (keys.run ? 300 : 100) * PACE; c.x += c.dir * speed * dt; }
    c.x = clamp(c.x, CW * 0.03, CW);
    if (c.air) {
      c.vy -= 1500 * u * dt; c.jy += c.vy * dt;
      if (c.jy <= 0) { c.jy = 0; c.vy = 0; c.air = false; }
      c.still = 0;
    }
    if (speed > 0) { const fast = speed > 150; c.pose = fast ? 'run' : 'walk'; c.ph += dt * speed / ((fast ? RUN_LEN : STRIDE_LEN) * K); c.still = 0; }
    else if (!c.air) { c.still += dt; if (c.still > 0.25) c.pose = 'sit'; c.t += dt * 6; }
    c.blinkT -= dt; if (c.blinkT < -0.14) c.blinkT = 2 + Math.random() * 4;
    // off the right edge of the bridge, the bats take her on (back to the top, for now)
    if (!wipe && c.x > CW * 0.97) batsOut(enterConnect);
    // held against the left edge: back down into the projects room
    if (ctl && keys.l && c.x <= CW * 0.03 + 0.5) { c.edgeT = (c.edgeT || 0) + dt; if (c.edgeT > 0.3) backToLevel(); } else c.edgeT = 0;

    // a train every few seconds, from either side
    if (!train.on) {
      train.next -= dt;
      if (train.next <= 0) {
        train.on = true; train.dir = train.last = -(train.last || -1); // each train runs the other way from the last
        train.x = train.dir > 0 ? -CW * 0.9 : CW * 1.9;
        train.sound = trainSound();
      }
    }
    let amp = 0;
    if (train.on) {
      train.x += train.dir * train.v * dt;
      const lo = train.dir > 0 ? train.x - train.len : train.x, hi = lo + train.len;
      amp = clamp(1 - Math.max(0, lo - CW, -hi) / (CW * 0.8));
      const coming = train.dir > 0 ? train.x < CW / 2 : train.x > CW / 2;
      const s2 = train.sound;
      if (s2 && actx) {
        const n = actx.currentTime, horn = n < s2.hornEnd ? 1 : 0;
        s2.oscs.forEach((o, i) => o.frequency.setTargetAtTime(s2.base[i] * (coming ? 1.06 : 0.92), n, 0.12));
        s2.out.gain.setTargetAtTime(horn * (0.025 + 0.06 * amp), n, 0.08);
        s2.rg.gain.setTargetAtTime(0.5 * amp, n, 0.1);
      }
      if ((train.dir > 0 && lo > CW * 1.6) || (train.dir < 0 && hi < -CW * 0.6)) {
        train.on = false; train.next = 6 + Math.random() * 6; stopTrainSound(train.sound); train.sound = null;
      }
    }
    // the whole street shakes while it passes, and dust shakes loose from the bridge
    if (!RM && amp > 0.05) {
      const j = amp * amp;
      cityStage.style.transform = `translate(${((Math.random() - 0.5) * 7 * j).toFixed(1)}px, ${((Math.random() - 0.5) * 5 * j).toFixed(1)}px)`;
      for (let i = 0; i < amp * 600 * dt; i++) {
        cityDust.push(Math.random() < 0.6
          ? { x: Math.random() * CW, y: C.deck + 23 * PX * Math.random(), vx: (Math.random() - 0.5) * 20, vy: 10 + Math.random() * 40, life: 1.5 + Math.random(), age: 0, s: Math.random() < 0.2 ? 2 : 1, col: '#c9a2aa' }
          : { x: (train.dir > 0 ? train.x - train.len : train.x + train.len) + (Math.random() - 0.5) * 80, y: C.track - Math.random() * 10, vx: -train.dir * (60 + Math.random() * 160), vy: -20 - Math.random() * 50, life: 0.8 + Math.random() * 0.8, age: 0, s: 2, col: '#8a5a62' });
      }
    } else cityStage.style.transform = '';

    /* the city, its neon failing now and then, beacons blinking, rain */
    cbx.drawImage(C.bg, 0, 0);
    for (const sg of C.signs) {
      if (sg.off > 0) { sg.off -= dt; if (Math.random() < 0.7) { cbx.fillStyle = sg.dark; cbx.fillRect(sg.x, sg.y, sg.w, sg.h); } }
      else if (!RM && Math.random() < dt * 0.12) sg.off = 0.08 + Math.random() * 0.5;
    }
    for (const b of C.blinkers) { if (Math.floor(t * 1.1 + b.k) % 2) { cbx.fillStyle = b.off; cbx.fillRect(b.x, b.y, 1, 1); } }
    paintBigScreen(t, dt);
    paintTsq(t, dt);
    playBoards(t);
    if (!RM) {
      cbx.fillStyle = 'rgba(255,190,200,0.28)';
      for (const d of C.rain) {
        d.y += d.v * dt; d.x -= d.v * dt * 0.18;
        if (d.y > BH) { d.y = -10; d.x = Math.random() * (BW + 40); }
        for (let k = 0; k < d.l; k++) cbx.fillRect(Math.round(d.x + k * 0.18), Math.round(d.y - k), 1, 1);
      }
    }
    /* then the train, the dust, the bridge, and her */
    cfx.clearRect(0, 0, cityFx.width, cityFx.height);
    cfx.imageSmoothingEnabled = false;
    if (train.on) {
      const cw2 = C.cars.w, ch2 = C.cars.engine.height * PX, ty = C.track - C.th + 2 * PX;
      for (let i = 0; i < C.cars.n; i++) {
        const left = train.dir > 0 ? train.x - (i + 1) * cw2 : train.x + i * cw2;
        if (left > CW || left + cw2 < 0) continue;
        const img = i === 0 ? C.cars.engine : C.cars.coach;
        cfx.save();
        if (train.dir < 0) { cfx.translate(left + cw2, 0); cfx.scale(-1, 1); cfx.drawImage(img, 0, ty, cw2, ch2); }
        else cfx.drawImage(img, left, ty, cw2, ch2);
        cfx.restore();
      }
      const hx = train.x, hy = C.track - C.th * 0.3;
      const lg = cfx.createRadialGradient(hx, hy, 0, hx, hy, CW * 0.25);
      lg.addColorStop(0, 'rgba(255,235,170,0.35)'); lg.addColorStop(1, 'rgba(255,235,170,0)');
      cfx.fillStyle = lg; cfx.fillRect(hx - CW * 0.25, hy - CW * 0.25, CW * 0.5, CW * 0.5);
    }
    for (const d of cityDust) { d.age += dt; d.vy += 90 * dt; d.vx *= 1 - 1.2 * dt; d.x += d.vx * dt; d.y += d.vy * dt; }
    for (let i = cityDust.length - 1; i >= 0; i--) if (cityDust[i].age > cityDust[i].life) cityDust.splice(i, 1);
    for (const d of cityDust) {
      cfx.globalAlpha = 0.6 * (1 - d.age / d.life); cfx.fillStyle = d.col;
      cfx.fillRect(Math.round(d.x / PX) * PX, Math.round(d.y / PX) * PX, PX * d.s, PX * d.s);
    }
    cfx.globalAlpha = 1;
    cfx.drawImage(C.front, 0, 0, C.front.width * PX, C.front.height * PX);
    drawWalker(cfx, c, C.deck);
  }

  /* --------- the last stop: an overgrown factory --------- */
  // Past the city, in the jungle: an old factory, seen side-on, with a floor she walks on:
  // sun through the windows, ferns through the floor, vines from the roof. The ways to reach me
  // hang from the vines as old enamel signs; standing under one lights it and calls the butterflies.
  const connSec = $('#connect'), connStage = $('#conn-stage'), connBg = $('#conn-bg'), connFx = $('#conn-fx');
  const connTitle = $('#conn-title'), connToast = $('#conn-toast'), destLed = $('#dest-led');
  const tags = [...document.querySelectorAll('#connect .tag')];
  const N = { bg: null, front: null, floor: 0, motes: [], flies: [], leaves: [], shafts: [], near: -1 };
  const cn = { x: 0, dir: 1, pose: 'sit', ph: 0, t: 0, jy: 0, vy: 0, still: 1, blinkT: 2, air: false, entered: true };
  let nbx, nfx, NW = 0, NH = 0, NBW = 0, NBH = 0;

  // a fern: fronds fanning up from one root, leaflets along each, lit on the side facing the sun
  function fern(x, cx, cy, s, R, lit) {
    const n = 5 + (R() * 4 | 0);
    for (let f = 0; f < n; f++) {
      const a = -Math.PI * (0.12 + 0.76 * (f + R() * 0.6) / n), L = s * (0.55 + R() * 0.45), bend = (R() - 0.5) * 0.5 + (Math.cos(a) * 0.35);
      for (let i = 0; i < L; i++) {
        const k = i / L, ang = a + bend * k * k;
        const px2 = cx + Math.cos(a) * i + Math.cos(ang) * k * 2, py = cy + Math.sin(ang) * i + k * k * L * 0.35;
        const sunny = Math.cos(ang) > 0 ? lit : 0.2;
        x.fillStyle = mix('#11220d', '#5f8a2e', clamp(sunny * (1 - k * 0.4)));
        x.fillRect(px2 | 0, py | 0, 1, 1);
        if (i % 2 === 0 && k > 0.12) {
          const ll = Math.max(1, Math.round((1 - k) * s * 0.16)), side = (i / 2) % 2 ? 1 : -1, na = ang + side * Math.PI / 2.4;
          x.fillStyle = mix('#183214', '#9cc24c', clamp(sunny * (0.4 + R() * 0.6) * (side > 0 ? 1 : 0.6)));
          for (let j = 1; j <= ll; j++) x.fillRect((px2 + Math.cos(na) * j) | 0, (py + Math.sin(na) * j + j * 0.3) | 0, 1, 1);
        }
      }
    }
  }
  // a vine hanging from the roof, leaves alternating down its length
  function vine(ctx, x0, y0, len, R, light) {
    let xx = x0;
    for (let y = 0; y < len; y++) {
      xx += (R() - 0.5) * 0.6;
      ctx.fillStyle = '#1d2a12'; ctx.fillRect(xx | 0, (y0 + y) | 0, 1, 1);
      if (y % 3 === 0) {
        const side = (y / 3) % 2 ? 1 : -1, lw = 2 + (R() * 2 | 0);
        ctx.fillStyle = mix('#1b3313', '#7fae3a', clamp(light * (0.5 + R() * 0.5)));
        ctx.fillRect((xx + (side > 0 ? 1 : -lw)) | 0, (y0 + y) | 0, lw, 2);
        if (R() < 0.3) { ctx.fillStyle = 'rgba(220,240,140,0.5)'; ctx.fillRect((xx + (side > 0 ? 1 : -lw)) | 0, (y0 + y) | 0, 1, 1); }
      }
    }
  }

  // the board from the rooftop, wrecked. Its face is painted once into its own buffer, torn
  // and stained there, then stood on the factory floor.
  function wreck(x, w, h, R, fy) {
    const bw = Math.round(w * (phone ? 0.46 : 0.2)), bh = Math.round(bw / 1.72);
    const [b, bx] = makeBuf(bw, bh);
    // the face: the white board gone grey, the name still on it
    const fg = bx.createLinearGradient(0, 0, 0, bh);
    fg.addColorStop(0, '#2f342b'); fg.addColorStop(1, '#1b1f18'); // the black board, gone grey-green
    bx.fillStyle = fg; bx.fillRect(0, 0, bw, bh);
    if (logoImg.complete && logoImg.naturalWidth) {
      const lw = bw * 0.82, lh = lw / 1.51;
      bx.globalAlpha = 0.92; bx.drawImage(logoImg, (bw - lw) / 2, (bh - lh) / 2, lw, lh); bx.globalAlpha = 1;
    }
    // rain streaks, rust from the bolts, damp blooms
    for (let i = 0; i < bw * 1.4; i++) { bx.fillStyle = `rgba(${60 + R() * 40 | 0},${50 + R() * 30 | 0},30,${0.05 + R() * 0.12})`; bx.fillRect(R() * bw | 0, R() * bh * 0.6 | 0, 1, 2 + R() * bh * 0.5 | 0); }
    for (let i = 0; i < 6; i++) glow(bx, R() * bw, R() * bh, 4 + R() * bw * 0.12, 'rgba(90,70,30,0.22)');
    for (let i = 0; i < 8; i++) { const rx = R() * bw; bx.fillStyle = 'rgba(120,60,20,0.35)'; bx.fillRect(rx, 0, 1, R() * bh * 0.4); }
    // peeled paper: strips of the poster curling away, showing the grey board under
    for (let i = 0; i < 5; i++) {
      const px2 = R() * bw, py = R() * bh, pw = 3 + R() * bw * 0.12, ph = 2 + R() * bh * 0.25;
      bx.fillStyle = '#4b4f44'; bx.fillRect(px2, py, pw, ph);
      bx.fillStyle = '#eef0e2'; bx.fillRect(px2 + pw, py, 2 + R() * 3, ph * 0.8);              // the curled flap
      bx.fillStyle = 'rgba(0,0,0,0.3)'; bx.fillRect(px2 + pw + 2, py + 1, 1, ph * 0.8);
    }
    // torn open: a corner gone, a hole punched through, a crack across, all with ragged edges
    bx.globalCompositeOperation = 'destination-out';
    const rag = (pts) => { bx.beginPath(); pts.forEach(([a, c2], i) => (i ? bx.lineTo(a, c2) : bx.moveTo(a, c2))); bx.closePath(); bx.fill(); };
    const tear = [[bw, 0], [bw * 0.62, 0]];
    for (let k = 0; k <= 10; k++) tear.push([bw * (0.62 + k * 0.038) + (R() - 0.5) * 6, bh * (0.08 + k * 0.06) + (R() - 0.5) * 6]);
    tear.push([bw, bh * 0.7]); rag(tear);
    const hx = bw * 0.24, hy = bh * 0.7, hole = [];
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, rr = bh * (0.08 + R() * 0.1); hole.push([hx + Math.cos(a) * rr * 1.4, hy + Math.sin(a) * rr]); }
    rag(hole);
    bx.fillRect(0, bh * 0.45, bw * 0.5, 1);
    bx.globalCompositeOperation = 'source-over';
    // the steel frame, bent along one edge and snapped at the torn corner
    bx.fillStyle = '#20211a'; bx.fillRect(0, 0, bw * 0.6, 2); bx.fillRect(0, 0, 2, bh); bx.fillRect(0, bh - 2, bw * 0.9, 2);
    for (let k = 0; k < bw * 0.6; k += 3) { bx.fillStyle = 'rgba(160,80,30,0.5)'; bx.fillRect(k, 0, 1, 1); }
    // moss along the bottom and creeping up from the corner
    for (let i = 0; i < bw * 1.2; i++) { const mx2 = R() * bw, my = bh - R() * R() * bh * 0.5; bx.fillStyle = `rgba(${50 + R() * 40 | 0},${90 + R() * 60 | 0},30,${0.5 + R() * 0.4})`; bx.fillRect(mx2, my, 1 + (R() * 2 | 0), 1); }
    // it lies in shade, with one stripe of sun across it
    bx.globalCompositeOperation = 'source-atop';
    bx.fillStyle = 'rgba(14,18,8,0.18)'; bx.fillRect(0, 0, bw, bh);
    bx.fillStyle = 'rgba(255,226,150,0.3)'; bx.beginPath(); bx.moveTo(bw * 0.3, 0); bx.lineTo(bw * 0.46, 0); bx.lineTo(bw * 0.3, bh); bx.lineTo(bw * 0.14, bh); bx.closePath(); bx.fill();
    bx.globalCompositeOperation = 'source-over';

    // lay it in: fallen across the left seats, tipped forward, its shadow on the floor
    const cx = w * (phone ? 0.3 : 0.27), cy = fy - bh * 0.47;
    x.save(); x.translate(cx, cy);
    x.fillStyle = 'rgba(0,0,0,0.45)'; x.beginPath(); x.ellipse(bw * 0.05, fy - cy, bw * 0.55, 3, 0, 0, Math.PI * 2); x.fill();
    x.rotate(-0.09); x.transform(1, 0, -0.12, 1, 0, 0); // leant back against the wall
    // the board's thickness, then its face
    x.fillStyle = '#0e0f0a'; x.fillRect(-bw / 2 + 3, -bh / 2 + 4, bw, bh);
    x.drawImage(b, -bw / 2, -bh / 2);
    // one lamp arm still bolted on, the lamp hanging by its wire
    x.fillStyle = '#24251c'; x.fillRect(-bw * 0.3, -bh / 2 - 7, 1, 7); x.fillRect(-bw * 0.3 - 4, -bh / 2 - 8, 9, 2);
    x.strokeStyle = '#151610'; x.beginPath(); x.moveTo(bw * 0.05, -bh / 2); x.quadraticCurveTo(bw * 0.12, -bh / 2 + 8, bw * 0.1, -bh / 2 + 14); x.stroke();
    x.fillStyle = '#3a3b30'; x.fillRect(bw * 0.1 - 3, -bh / 2 + 14, 7, 3);
    x.restore();
    // vines and a fern already growing over it
    for (let i = 0; i < 4; i++) vine(x, cx - bw * 0.4 + R() * bw * 0.8, cy - bh * 0.5, bh * (0.3 + R() * 0.5), R, 0.5);
    fern(x, cx + bw * 0.42, fy + 1, bh * 0.6, R, 0.7);
  }
  // the name on it is the rooftop's picture; if it arrives after the factory was drawn, draw again
  if (!logoImg.complete) logoImg.addEventListener('load', () => { if (NW) buildConnect(); }, { once: true });

  function buildConnect() {
    const r = connStage.getBoundingClientRect();
    NW = r.width; NH = r.height;
    NBW = Math.ceil(NW / PX); NBH = Math.ceil(NH / PX);
    const w = NBW, h = NBH, R = rng(404);
    N.floor = Math.round(NH * (phone ? 0.8 : 0.87));
    // where the signs hang: four across on a wide screen, two by two on a phone
    const lay = phone ? [[0.27, 0.37], [0.73, 0.39], [0.27, 0.56], [0.73, 0.58]] : [[0.15, 0.34], [0.39, 0.4], [0.63, 0.33], [0.86, 0.38]];
    // on a phone the lower signs hang behind the upper ones, so their vines never cross a sign's face
    tags.forEach((t, i) => { t.style.setProperty('--x', lay[i][0]); t.style.setProperty('--hang', lay[i][1]); t.style.zIndex = phone && i >= 2 ? 1 : ''; });

    const [c, x] = makeBuf(w, h), [e, ex] = makeBuf(w, h);
    // An old factory the jungle took back, seen side-on like the other chapters: sun and trees through
    // the broken roof and the tall windows, machines rusting where they stopped, a tree grown up through
    // the floor, and a concrete floor she walks on.
    const fy = Math.round(N.floor / PX), roofY = Math.round(h * 0.1);
    N.shafts = [];
    const lit = (a) => `rgba(255,236,170,${a})`;
    // outside: the bright haze and the jungle beyond the walls, three layers deep
    let g = x.createLinearGradient(0, 0, 0, fy);
    g.addColorStop(0, '#e7efc0'); g.addColorStop(0.55, '#f6f1c8'); g.addColorStop(1, '#a9bf6e');
    x.fillStyle = g; x.fillRect(0, 0, w, fy);
    [['#b9cc84', 0.42, 0.06], ['#8aa75a', 0.55, 0.08], ['#5d7f3a', 0.68, 0.1]].forEach(([col, top, r0]) => {
      x.fillStyle = col;
      for (let px2 = -10; px2 < w + 10; px2 += 3 + R() * 6) {
        const rr = h * r0 * (0.5 + R()), cy2 = fy * top + R() * h * 0.06;
        x.beginPath(); x.arc(px2, cy2, rr, 0, Math.PI * 2); x.fill();
        x.fillRect(px2 - rr, cy2, rr * 2, fy);
      }
    });
    ex.fillStyle = '#fff3c4'; ex.fillRect(0, 0, w, fy);

    // the back wall, in its own buffer so the windows and the holes can be cut out of it
    const [wb, wx] = makeBuf(w, h);
    g = wx.createLinearGradient(0, 0, 0, fy);
    g.addColorStop(0, '#24251a'); g.addColorStop(0.6, '#363524'); g.addColorStop(1, '#1c1c13');
    wx.fillStyle = g; wx.fillRect(0, 0, w, fy);
    // brick courses and joints, plaster gone in patches
    for (let y = roofY; y < fy; y += 3) {
      wx.fillStyle = 'rgba(0,0,0,0.16)'; wx.fillRect(0, y, w, 1);
      for (let px2 = ((y / 3) % 2) * 4; px2 < w; px2 += 8) { wx.fillStyle = 'rgba(0,0,0,0.12)'; wx.fillRect(px2, y, 1, 3); if (R() < 0.05) { wx.fillStyle = 'rgba(120,70,40,0.25)'; wx.fillRect(px2 + 1, y + 1, 7, 2); } }
    }
    for (let i = 0; i < 14; i++) { wx.fillStyle = 'rgba(150,140,110,0.18)'; const pw = 10 + R() * w * 0.08; wx.fillRect(R() * w, roofY + R() * (fy - roofY), pw, 4 + R() * pw * 0.5); }
    wx.globalCompositeOperation = 'destination-out';
    const jag = (pts) => { wx.beginPath(); pts.forEach(([a, b], i) => (i ? wx.lineTo(a, b) : wx.moveTo(a, b))); wx.closePath(); wx.fill(); };
    // tall arched windows, evenly along the wall
    const winX = phone ? [0.5] : [0.2, 0.8], wins = [], holes = [];
    for (const fx0 of winX) {
      const ww = w * (phone ? 0.42 : 0.17), wx0 = w * fx0 - ww / 2, top = h * 0.17, bot = fy * 0.7;
      wx.fillRect(wx0, top + ww / 2, ww, bot - top - ww / 2);
      wx.beginPath(); wx.arc(wx0 + ww / 2, top + ww / 2, ww / 2, Math.PI, 0); wx.fill();
      wins.push([wx0, top, ww, bot]);
    }
    // the roof fell in: ragged holes along the top
    for (let i = 0; i < 4; i++) {
      const cx = w * (0.08 + i * 0.28 + R() * 0.08), hw = w * (0.07 + R() * 0.06), d = roofY * (1.2 + R() * 0.9), pts = [[cx - hw, -1]];
      for (let k = 0; k <= 8; k++) pts.push([cx - hw + (2 * hw) * k / 8 + (R() - 0.5) * 6, (Math.sin(Math.PI * k / 8) * d) + (R() - 0.5) * 8]);
      pts.push([cx + hw, -1]); jag(pts); holes.push([cx, hw, d]);
    }
    wx.globalCompositeOperation = 'source-over';
    // window bars and the few panes still in, dirty and green
    for (const [wx0, top, ww, bot] of wins) {
      const cols = 4, rows = 8;
      wx.fillStyle = '#1f2016';
      for (let k = 0; k <= cols; k++) wx.fillRect(wx0 + (ww - 1) * k / cols, top + (k % cols ? ww * 0.15 : ww / 2), 1, bot - top);
      for (let k = 1; k < rows; k++) wx.fillRect(wx0, top + ww / 2 + (bot - top - ww / 2) * k / rows, ww, 1);
      wx.strokeStyle = '#1f2016'; wx.beginPath(); wx.arc(wx0 + ww / 2, top + ww / 2, ww / 2, Math.PI, 0); wx.stroke();
      for (let k = 0; k < 14; k++) {
        const cw2 = (ww - 1) / cols, ch2 = (bot - top - ww / 2) / rows, ci = R() * cols | 0, ri = R() * rows | 0;
        wx.fillStyle = `rgba(${90 + R() * 40 | 0},${110 + R() * 30 | 0},70,${0.35 + R() * 0.3})`;
        wx.fillRect(wx0 + ci * cw2 + 1, top + ww / 2 + ri * ch2 + 1, cw2 - 1, ch2 - 1);
      }
      // rust and rain run down from the sill
      for (let k = 0; k < ww; k += 2) if (R() < 0.5) { wx.fillStyle = 'rgba(90,60,30,0.3)'; wx.fillRect(wx0 + k, bot + 1, 1, 3 + R() * (fy - bot) * 0.6); }
      wx.fillStyle = '#5a5740'; wx.fillRect(wx0 - 2, bot, ww + 4, 2);
    }
    // ivy over the wall: up from the floor and down from the sills
    for (let i = 0; i < w * 1.6; i++) {
      const px2 = R() * w, up = R() < 0.6, py = up ? fy - R() * R() * fy * 0.6 : roofY + R() * fy * 0.5;
      if (!up && R() < 0.5) continue;
      wx.fillStyle = mix('#1e3514', '#6f9a34', R() * 0.8); wx.fillRect(px2, py, 2, 1 + (R() * 2 | 0));
    }
    x.drawImage(wb, 0, 0);
    ex.globalCompositeOperation = 'destination-out'; ex.drawImage(wb, 0, 0); ex.globalCompositeOperation = 'source-over';
    x.save(); x.globalAlpha = 0.55; x.fillStyle = '#c84a5a'; x.font = `${Math.round(h * 0.06)}px VT323, monospace`;
    x.fillText('say hi', w * (phone ? 0.06 : 0.03), fy * 0.86); x.restore();

    // sun: broken rays through the windows and the roof holes, drawn sharp in their own buffer,
    // then blurred into haze so they read as light in dusty air, not as painted stripes
    const [sb, sx] = makeBuf(w, h), slope = -0.42;
    const ray = (x0, x1, y0, len, a0) => {
      for (let px2 = x0; px2 < x1; px2 += 1) {
        if (R() < 0.35) continue; // leaves outside break the light into rays
        const a = a0 * (0.4 + R() * 0.8), L = len * (0.6 + R() * 0.4);
        const gg = sx.createLinearGradient(0, y0, 0, y0 + L); gg.addColorStop(0, lit(a)); gg.addColorStop(1, lit(0));
        sx.strokeStyle = gg; sx.lineWidth = 1 + R() * 1.5; sx.beginPath(); sx.moveTo(px2, y0); sx.lineTo(px2 + slope * L, y0 + L); sx.stroke();
      }
    };
    for (const [wx0, top, ww, bot] of wins) ray(wx0 + 2, wx0 + ww - 2, top + ww * 0.4, (fy - top) * 1.05, 0.2);
    for (const [cx, hw, d] of holes) ray(cx - hw * 0.6, cx + hw * 0.6, d * 0.6, fy * 0.95, 0.14);
    const [hb, hzx] = makeBuf(w, h);
    hzx.filter = `blur(${phone ? 2 : 3}px)`; hzx.drawImage(sb, 0, 0); hzx.filter = 'none';
    hzx.globalAlpha = 0.5; hzx.drawImage(sb, 0, 0); // a little of the sharp rays kept inside the haze
    x.save(); x.globalCompositeOperation = 'lighter'; x.drawImage(hb, 0, 0); x.restore();
    N.haze = hb;
    // where the light lands: soft pools on the floor
    for (const [wx0, top, ww] of wins) N.shafts.push([wx0 + slope * (fy - top - ww * 0.4), ww]);

    // a tree that grew up through the floor and out of the roof
    const tx = w * (phone ? 0.78 : 0.47);
    { let cx = tx;
      for (let y = fy; y > -2; y--) {
        const k = (fy - y) / fy, tw = Math.max(4, (phone ? 9 : 17) * (1 - k * 0.5));
        cx += Math.sin(y * 0.05) * 0.25;
        x.fillStyle = '#2b2416'; x.fillRect(cx - tw / 2, y, tw, 1);
        x.fillStyle = 'rgba(220,200,140,0.35)'; x.fillRect(cx + tw / 2 - 1, y, 1, 1);
        if (y % 5 === 0) { x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(cx - tw / 2 + (R() * tw | 0), y, 1, 3); }
      }
      // roots over the floor lip
      for (let r2 = 0; r2 < 6; r2++) { const dir = r2 % 2 ? 1 : -1, L = 6 + R() * 16; for (let k = 0; k < L; k++) { x.fillStyle = '#2b2416'; x.fillRect(tx + dir * (3 + k), fy - 2 + Math.min(2, k * 0.2), 2, 1); } }
      // the crown, in the roof hole and above
      for (let i = 0; i < 90; i++) {
        const a = R() * Math.PI * 2, rr = R() * h * 0.16, px2 = tx + Math.cos(a) * rr * 1.8, py = roofY * 0.6 + Math.sin(a) * rr * 0.7;
        x.fillStyle = mix('#2c4a1c', '#a8c75a', clamp(0.25 + (roofY - py) / (h * 0.2) + R() * 0.3));
        x.beginPath(); x.arc(px2, py, 2 + R() * 5, 0, Math.PI * 2); x.fill();
      }
    }

    // the roof's steel trusses, one bay broken and hanging
    const by = roofY + h * 0.06;
    x.fillStyle = '#20201a'; x.fillRect(0, roofY, w, 2); x.fillRect(0, by, w * 0.6, 2); x.fillRect(w * 0.72, by, w * 0.28, 2);
    x.strokeStyle = '#20201a'; x.lineWidth = 1; x.beginPath();
    for (let px2 = 0; px2 < w; px2 += 14) { if (px2 > w * 0.6 && px2 < w * 0.72) continue; x.moveTo(px2, roofY + 1); x.lineTo(px2 + 7, by); x.lineTo(px2 + 14, roofY + 1); }
    x.stroke();
    x.beginPath(); x.moveTo(w * 0.6, by); x.lineTo(w * 0.63, by + h * 0.07); x.lineTo(w * 0.62, by + h * 0.12); x.stroke(); // the bent end
    for (let i = 0; i < w / 3; i++) { x.fillStyle = 'rgba(140,80,40,0.5)'; x.fillRect(R() * w, roofY + R() * (by - roofY + 2), 1, 1); }
    // a crane hook on its chain
    { const hx = w * 0.7; for (let y = by; y < fy * 0.42; y += 2) { x.fillStyle = y % 4 ? '#3a382a' : '#5a5640'; x.fillRect(hx, y, 1, 1); }
      x.fillStyle = '#3a382a'; x.fillRect(hx - 2, fy * 0.42, 5, 3); x.fillRect(hx, fy * 0.42 + 3, 1, 4); x.fillRect(hx - 2, fy * 0.42 + 6, 3, 1); }

    // the machines, backlit by the windows: a riveted boiler on legs, a pipe run, a chimney, a flywheel
    const rim = (px2, py, pw) => { x.fillStyle = 'rgba(255,230,160,0.5)'; x.fillRect(px2, py, pw, 1); };
    { // boiler
      const bx0 = w * (phone ? 0.08 : 0.58), bw2 = w * (phone ? 0.5 : 0.26), bh2 = h * (phone ? 0.08 : 0.15), bty = fy - bh2 - h * 0.05;
      x.fillStyle = '#211d14'; for (const lx of [0.12, 0.45, 0.82]) x.fillRect(bx0 + bw2 * lx, bty + bh2 - 2, 3, fy - bty - bh2 + 2);
      g = x.createLinearGradient(0, bty, 0, bty + bh2); g.addColorStop(0, '#6a4a2c'); g.addColorStop(0.35, '#4a3420'); g.addColorStop(1, '#1e170e');
      x.fillStyle = g; x.beginPath(); x.roundRect(bx0, bty, bw2, bh2, bh2 / 2); x.fill();
      for (let k = 1; k < 6; k++) { x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(bx0 + bw2 * k / 6, bty + 1, 1, bh2 - 2); for (let y = bty + 2; y < bty + bh2 - 2; y += 3) { x.fillStyle = 'rgba(255,210,150,0.3)'; x.fillRect(bx0 + bw2 * k / 6 + 1, y, 1, 1); } }
      rim(bx0 + bh2 / 3, bty, bw2 - bh2 * 0.66);
      for (let i = 0; i < bw2; i++) if (R() < 0.4) { x.fillStyle = `rgba(${150 + R() * 60 | 0},${70 + R() * 30 | 0},30,0.45)`; x.fillRect(bx0 + i, bty + R() * bh2, 1, 1 + R() * 4); }
      for (let i = 0; i < bw2 * 0.6; i++) { x.fillStyle = mix('#203812', '#78a03a', R()); x.fillRect(bx0 + R() * bw2, bty + bh2 - R() * R() * bh2, 2, 1); }
      // the pipe run off its top, along the wall and up to the chimney
      const py = bty - h * 0.07, cx2 = phone ? w * 0.86 : w * 0.9;
      x.fillStyle = '#3b3123'; x.fillRect(bx0 + bw2 * 0.3, py, 4, bty - py + 2); x.fillRect(bx0 + bw2 * 0.3, py, cx2 - bx0 - bw2 * 0.3, 4); x.fillRect(0, py + h * 0.04, bx0 + bw2 * 0.3, 3);
      rim(bx0 + bw2 * 0.3, py, cx2 - bx0 - bw2 * 0.3); rim(0, py + h * 0.04, bx0 + bw2 * 0.3);
      for (let px2 = 6; px2 < w; px2 += 30) { x.fillStyle = '#211d14'; x.fillRect(px2, py - 1, 2, 6); }
      // chimney, up through the roof
      const cw2 = w * (phone ? 0.09 : 0.045);
      g = x.createLinearGradient(cx2, 0, cx2 + cw2, 0); g.addColorStop(0, '#5a4430'); g.addColorStop(0.5, '#3a2c1e'); g.addColorStop(1, '#1a140c');
      x.fillStyle = g; x.fillRect(cx2, -2, cw2, fy + 2);
      for (let y = 0; y < fy; y += 9) { x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(cx2, y, cw2, 1); }
      for (let y = 0; y < fy; y++) if (R() < 0.25) { x.fillStyle = mix('#203812', '#7fae3a', R()); x.fillRect(cx2 + (R() < 0.5 ? 0 : cw2 - 2), y, 2, 1); }
    }
    if (!phone) { // a flywheel off its shaft, leant against the wall
      const gx = w * 0.33, gr = h * 0.13, gy = fy - gr;
      x.strokeStyle = '#2a241a'; x.lineWidth = 3; x.beginPath(); x.arc(gx, gy, gr, 0, Math.PI * 2); x.stroke();
      x.lineWidth = 1; for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; x.fillStyle = '#2a241a'; x.fillRect(gx + Math.cos(a) * (gr + 2) - 1, gy + Math.sin(a) * (gr + 2) - 1, 3, 3); }
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + 0.3; x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + Math.cos(a) * gr, gy + Math.sin(a) * gr); x.lineWidth = 2; x.stroke(); }
      x.fillStyle = '#4a3a26'; x.beginPath(); x.arc(gx, gy, 4, 0, Math.PI * 2); x.fill();
      x.strokeStyle = 'rgba(255,220,150,0.45)'; x.lineWidth = 1; x.beginPath(); x.arc(gx, gy, gr + 1, -2.4, -0.7); x.stroke();
      for (let i = 0; i < 40; i++) { const a = R() * Math.PI + Math.PI * 0.1; x.fillStyle = mix('#203812', '#78a03a', R()); x.fillRect(gx + Math.cos(a) * gr * R(), gy + Math.sin(a) * gr, 2, 1); }
    }

    // the floor: a slab she walks on, its top edge lit, cracked, grass along its lip, puddles catching the sky
    g = x.createLinearGradient(0, fy, 0, h);
    g.addColorStop(0, '#4c4a36'); g.addColorStop(0.15, '#33321f'); g.addColorStop(1, '#14140c');
    x.fillStyle = g; x.fillRect(0, fy, w, h - fy);
    x.fillStyle = '#8c8a64'; x.fillRect(0, fy, w, 1);
    for (const [px2, pw] of N.shafts) { const pg = x.createRadialGradient(px2 + pw / 2, fy, 1, px2 + pw / 2, fy, pw * 0.8); pg.addColorStop(0, lit(0.32)); pg.addColorStop(1, lit(0)); x.fillStyle = pg; x.fillRect(px2 - pw * 0.3, fy - 6, pw * 1.6, 10); }
    for (let i = 0; i < w / 18; i++) { let cx = R() * w, cy = fy + 1; x.fillStyle = 'rgba(0,0,0,0.45)'; for (let k = 0; k < 4 + R() * 14; k++) { x.fillRect(cx | 0, cy | 0, 1, 1); cx += (R() - 0.5) * 3; cy += 1; } }
    for (let i = 0; i < w / 4; i++) { x.fillStyle = `rgba(${40 + R() * 40 | 0},${40 + R() * 30 | 0},25,0.5)`; x.fillRect(R() * w, fy + 2 + R() * (h - fy), 2 + R() * 5, 1); }
    for (let i = 0; i < 3; i++) { const px2 = w * (0.15 + i * 0.32 + R() * 0.1), pw = w * 0.06; x.fillStyle = 'rgba(220,230,170,0.35)'; x.fillRect(px2, fy + 2, pw, 1); x.fillStyle = 'rgba(220,230,170,0.15)'; x.fillRect(px2 + 2, fy + 3, pw - 4, 1); ex.fillStyle = '#c8d090'; ex.fillRect(px2, fy + 2, pw, 1); }
    // grass and weeds along the lip, rubble and a fallen brick or two
    for (let px2 = 0; px2 < w; px2++) {
      if (R() < 0.45) { const gh = 1 + (R() * R() * 7 | 0); x.fillStyle = mix('#2a4a18', '#a6c95a', R()); x.fillRect(px2, fy - gh, 1, gh); }
      if (R() < 0.03) { x.fillStyle = R() < 0.5 ? '#5a3e2a' : '#5e5c48'; x.fillRect(px2, fy - 2, 3 + (R() * 3 | 0), 2); }
    }
    // the rooftop's board, fallen and leaning on the floor
    wreck(x, w, h, R, fy);
    // ferns from cracks in the floor and the foot of the wall
    for (let i = 0; i < (phone ? 7 : 14); i++) fern(x, R() * w, fy + 1, h * (0.07 + R() * 0.07), R, 0.75);
    // vines from the trusses, longest where the roof is open
    for (let i = 0; i < (phone ? 18 : 40); i++) vine(x, R() * w, roofY + 2, h * (0.08 + R() * 0.3), R, 0.4 + R() * 0.5);
    bloom(x, e, 0.5);
    dither(x, 0, 0, w, h, 7, false);
    N.bg = c;

    // in front of everything: big leaves and vines at the corners, as if we look in through them
    const [fr, frx] = makeBuf(w, h), FR = rng(9);
    for (let i = 0; i < 12; i++) vine(frx, (FR() < 0.5 ? FR() * w * (phone ? 0.06 : 0.16) : w - FR() * w * (phone ? 0.06 : 0.16)), 0, h * (phone ? 0.08 + FR() * 0.12 : 0.15 + FR() * 0.35), FR, 0.35);
    for (const [cx, cy, s2] of [[w * 0.02, h * 1.02, h * 0.42], [w * 0.98, h * 1.03, h * 0.38], [w * 0.1, h * 1.04, h * 0.26]]) fern(frx, cx, cy, s2, FR, 0.35);
    dither(frx, 0, 0, w, h, 6, true);
    N.front = fr;

    // things that move: dust in the light, butterflies, leaves coming down
    const MR = rng(31);
    N.motes = Array.from({ length: Math.round(w * h / 900) }, () => ({ x: MR() * w, y: MR() * h * 0.9, v: 1 + MR() * 3, ph: MR() * 6 }));
    N.flies = Array.from({ length: phone ? 5 : 8 }, () => ({ x: MR() * NW, y: NH * (0.2 + MR() * 0.5), vx: 0, vy: 0, ph: MR() * 6, s: MR() < 0.3 ? 3 : 2 }));
    N.leaves = Array.from({ length: phone ? 5 : 9 }, () => ({ x: MR() * NW, y: MR() * NH, v: 18 + MR() * 22, ph: MR() * 6 }));

    nbx = fit(connBg, PX);
    connFx.width = Math.ceil(NW); connFx.height = Math.ceil(NH);
    nfx = connFx.getContext('2d', { willReadFrequently: true });
    // the destination sign: amber dot matrix, its own small canvas
    destLed.width = 190; destLed.height = 24;
    drawTagIcons();
    cn.x = clamp(cn.x || NW * 0.06, NW * 0.03, NW * 0.97);
  }

  // pixel icons on the signs
  const ICONS = {
    mail: ['XXXXXXXXXXXX', 'XX........XX', 'X.X......X.X', 'X..X....X..X', 'X...XXXX...X', 'X..........X', 'XXXXXXXXXXXX'],
    in: ['XXXXXXXXXX', 'X........X', 'X.X.XXX..X', 'X...X..X.X', 'X.X.X..X.X', 'X.X.X..X.X', 'X........X', 'XXXXXXXXXX'],
    code: ['...X....X...', '..X......X..', '.X...XX...X.', 'X...X..X...X', '.X..XXXX..X.', '..X......X..', '...X....X...'],
    pin: ['..XXXX..', '.X....X.', 'X..XX..X', 'X..XX..X', '.X....X.', '..X..X..', '...XX...'],
  };
  function drawTagIcons() {
    for (const cv of document.querySelectorAll('#connect .tag-ico')) {
      const rows = ICONS[cv.dataset.ico]; cv.width = rows[0].length + 2; cv.height = rows.length + 2;
      const k = cv.getContext('2d'); k.fillStyle = '#2b3a1c';
      rows.forEach((row, y) => [...row].forEach((ch2, xx) => { if (ch2 === 'X') k.fillRect(xx + 1, y + 1, 1, 1); }));
    }
  }
  // the sign's scrolling words, drawn as lit dots
  const [ledBuf, ledx] = makeBuf(900, 12);
  const LED_TEXT = 'OPEN FOR WORK   *   workwithpiyushth@gmail.com   *   ';
  function drawLed(t) {
    const k = destLed.getContext('2d'), W2 = destLed.width, H2 = destLed.height;
    ledx.clearRect(0, 0, 900, 12); ledx.fillStyle = '#fff'; ledx.font = '12px VT323, monospace'; ledx.textBaseline = 'top';
    const tw = Math.ceil(ledx.measureText(LED_TEXT).width);
    const off = RM ? 0 : Math.floor(t * 14) % tw;
    ledx.fillText(LED_TEXT, -off, 0); ledx.fillText(LED_TEXT, tw - off, 0);
    const d = ledx.getImageData(0, 0, Math.ceil(W2 / 2), 12).data;
    k.fillStyle = '#120c04'; k.fillRect(0, 0, W2, H2);
    for (let y = 0; y < 12; y++) for (let xx = 0; xx < W2 / 2; xx++) {
      const on = d[(y * Math.ceil(W2 / 2) + xx) * 4 + 3] > 100;
      k.fillStyle = on ? '#ffb02e' : '#2a1d0a';
      k.fillRect(xx * 2, y * 2, 1, 1);
      if (on) { k.fillStyle = 'rgba(255,200,90,0.45)'; k.fillRect(xx * 2 + 1, y * 2, 1, 1); k.fillRect(xx * 2, y * 2 + 1, 1, 1); }
    }
  }

  function enterConnect() {
    need('conn');
    scene = 'connect'; leaving = false;
    citySec.classList.add('off'); sewerSec.classList.add('off'); rooftop.classList.add('off'); connSec.classList.remove('off');
    if (train.sound) { stopTrainSound(train.sound); train.sound = null; }
    train.on = false; cityStage.style.transform = '';
    Object.assign(cn, { x: NW * (phone ? 0.12 : 0.06), dir: 1, jy: 0, vy: 0, air: false, pose: 'sit', still: 1 });
    connTitle.classList.add('on');
    setTimeout(() => connTitle.classList.remove('on'), 2400);
  }
  function connSay(msg) {
    connToast.textContent = msg; connToast.classList.add('on');
    clearTimeout(connSay.t); connSay.t = setTimeout(() => connToast.classList.remove('on'), 2200);
  }
  // the email: copy it as well as opening the mail app, in case there is none
  for (const a of document.querySelectorAll('#connect a[href^="mailto:"]')) {
    a.addEventListener('click', () => { navigator.clipboard?.writeText('workwithpiyushth@gmail.com').then(() => connSay('Address copied: workwithpiyushth@gmail.com'), () => {}); });
  }
  addEventListener('keydown', (e) => {
    if (scene !== 'connect' || (e.code !== 'KeyE' && e.code !== 'Enter') || N.near < 0) return;
    const t = tags[N.near];
    if (t.tagName === 'A') { e.preventDefault(); t.click(); }
    else connSay('Based in New Delhi, India.');
  });

  function stepConnect(dt, now) {
    const c = cn, ctl = activeCat() === c, t = now / 1000, u = KP / 1.25;
    let speed = 0;
    if (ctl && keys.l !== keys.r) { c.dir = keys.r ? 1 : -1; speed = (keys.run ? 300 : 100) * PACE; c.x += c.dir * speed * dt; }
    c.x = clamp(c.x, NW * 0.03, NW);
    if (c.air) { c.vy -= 1500 * u * dt; c.jy += c.vy * dt; if (c.jy <= 0) { c.jy = 0; c.vy = 0; c.air = false; } c.still = 0; }
    if (speed > 0) { const fast = speed > 150; c.pose = fast ? 'run' : 'walk'; c.ph += dt * speed / ((fast ? RUN_LEN : STRIDE_LEN) * K); c.still = 0; }
    else if (!c.air) { c.still += dt; if (c.still > 0.25) c.pose = 'sit'; c.t += dt * 6; }
    c.blinkT -= dt; if (c.blinkT < -0.14) c.blinkT = 2 + Math.random() * 4;
    // out of the far side of the factory: the bats, and back to the top
    if (!wipe && c.x > NW * 0.97) batsOut(goTop);
    // held against the left edge: back out onto the street
    if (ctl && keys.l && c.x <= NW * 0.03 + 0.5) { c.edgeT = (c.edgeT || 0) + dt; if (c.edgeT > 0.3) backToCity(); } else c.edgeT = 0;

    // which sign she stands under
    let near = -1, best = 1e9;
    tags.forEach((tg, i) => { const r2 = tg.getBoundingClientRect(), cx = (r2.left + r2.right) / 2, d = Math.abs(cx - c.x); if (d < r2.width * 0.55 && d < best) { best = d; near = i; } });
    if (near !== N.near) { tags.forEach((tg, i) => tg.classList.toggle('near', i === near)); N.near = near; }

    /* the factory, its dust turning in the sun */
    nbx.drawImage(N.bg, 0, 0);
    if (!RM) {
      for (const m of N.motes) {
        m.y -= m.v * dt * 0.4; m.x += Math.sin(t * 0.5 + m.ph) * dt * 2; if (m.y < 0) { m.y = NBH * 0.9; m.x = Math.random() * NBW; }
        const a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + m.ph));
        nbx.fillStyle = `rgba(255,236,170,${a})`; nbx.fillRect(m.x | 0, m.y | 0, 1, 1);
      }
      // the shafts breathe as clouds pass over the sun
      nbx.save(); nbx.globalCompositeOperation = 'lighter'; nbx.globalAlpha = 0.25 + 0.25 * Math.sin(t * 0.35);
      nbx.drawImage(N.haze, 0, 0); nbx.restore();
    }
    drawLed(t);

    /* in front: leaves falling, butterflies, her, the leaves framing the view */
    nfx.clearRect(0, 0, connFx.width, connFx.height);
    nfx.imageSmoothingEnabled = false;
    for (const l of N.leaves) {
      if (!RM) { l.y += l.v * dt; l.x += Math.sin(t * 1.3 + l.ph) * 20 * dt; if (l.y > NH) { l.y = -10; l.x = Math.random() * NW; } }
      const f = Math.floor(t * 4 + l.ph) % 3;
      nfx.fillStyle = ['#7fae3a', '#a5c24e', '#5d8a2a'][f];
      nfx.fillRect(Math.round(l.x / PX) * PX, Math.round(l.y / PX) * PX, PX * (f === 1 ? 1 : 2), PX);
    }
    const target = near >= 0 ? (() => { const r2 = tags[near].getBoundingClientRect(); return [(r2.left + r2.right) / 2, r2.top + r2.height * 0.4, r2.width * 0.6]; })() : null;
    for (const b of N.flies) {
      b.ph += dt * 14;
      if (!RM) {
        let tx = b.x + Math.sin(t * 0.7 + b.ph * 0.05) * 60, ty = b.y + Math.cos(t * 0.9 + b.ph * 0.07) * 40;
        if (target) { tx = target[0] + Math.cos(b.ph * 0.05) * target[2]; ty = target[1] + Math.sin(b.ph * 0.07) * 50; }
        b.vx += (tx - b.x) * dt * 1.5 - b.vx * dt * 1.2; b.vy += (ty - b.y) * dt * 1.5 - b.vy * dt * 1.2;
        b.x += b.vx * dt; b.y += b.vy * dt;
        b.x = clamp(b.x, 10, NW - 10); b.y = clamp(b.y, NH * 0.1, NH * 0.85);
      }
      const up = Math.floor(b.ph) % 2, s2 = b.s * PX * 0.5, X = Math.round(b.x / PX) * PX, Y = Math.round(b.y / PX) * PX;
      nfx.fillStyle = '#2a1608'; nfx.fillRect(X, Y - s2, PX, s2 * 3);
      nfx.fillStyle = up ? '#ffa41f' : '#ff8a12';
      const wy = up ? Y - s2 * 2 : Y - s2;
      nfx.fillRect(X - s2 * 2, wy, s2 * 2, up ? s2 * 2 : s2 * 1.5); nfx.fillRect(X + PX, wy, s2 * 2, up ? s2 * 2 : s2 * 1.5);
      nfx.fillStyle = '#ffd27a'; nfx.fillRect(X - s2, wy + 1, PX, PX); nfx.fillRect(X + PX + s2 - PX, wy + 1, PX, PX);
    }
    drawWalker(nfx, c, N.floor);
    nfx.drawImage(N.front, 0, 0, N.front.width * PX, N.front.height * PX);
  }

  // walking back the way she came: each chapter's left edge leads to the one before it
  function stopTrain() { if (train.sound) { stopTrainSound(train.sound); train.sound = null; } train.on = false; cityStage.style.transform = ''; }
  function backToLevel() {
    scene = 'level'; leaving = false; stopTrain();
    citySec.classList.add('off'); connSec.classList.add('off'); rooftop.classList.add('off'); sewerSec.classList.remove('off');
    Object.assign(sc, { state: 'play', x: phone || short ? L.exit - SW * 0.3 : L.finish + SW * 0.5, dir: -1, jy: 0, vy: 0, air: false, on: -1, edgeT: 0, pose: 'sit', still: 1, done: true, titled: true, hinted: true });
    camX = phone || short ? clamp(sc.x - SW * 0.35, 0, L.ww - SW) : L.finish; // the camera starts where she is, no pan across the level
    powerOn();
  }
  function backToCity() {
    scene = 'city'; leaving = false;
    connSec.classList.add('off'); sewerSec.classList.add('off'); rooftop.classList.add('off'); citySec.classList.remove('off');
    Object.assign(cc, { x: CW * 0.93, dir: -1, jy: 0, vy: 0, air: false, pose: 'sit', still: 1, edgeT: 0 });
    train.on = false; train.next = 2.2;
  }
  function backToHero() {
    scene = 'hero';
    sewerSec.classList.add('off'); rooftop.classList.remove('off');
    heroP = 0; lastP = 0; crows = []; edgeT = 0;
    Object.assign(cat, { chasing: false, x: VW * 0.9, dir: -1, target: null, entered: true });
    controls.classList.remove('on');
  }


  // tiny pixel pictures for the screens
  const ART = {
    ipod: ['..XXXXXXXX..', '..X......X..', '..X.XXXX.X..', '..X......X..', '..XXXXXXXX..', '............', '....XXXX....', '...X....X...', '...X.XX.X...', '...X....X...', '....XXXX....'],
    car: ['.....XXXXX......', '....X..X..X.....', '...X...X...XXX..', '.XXXXXXXXXXXXXXX', '.X..XX....XX...X', '.XXXXXXXXXXXXXXX', '....XX....XX....'],
    japan: ['............XX', '...........XXX', '..........XX..', '.........XX...', '........XX....', '......XXX.....', '....XXXX......', '..XXX.........', '.XX...........', 'XX....X.......'],
    pdf: ['XXXXXXX...', 'X.....XX..', 'X.XXX..XX.', 'X.......X.', 'X.XXXXX.X.', 'X.......X.', 'X.XXXX..X.', 'X.......X.', 'X.XXXXX.X.', 'XXXXXXXXX.'],
    chart: ['X.............', 'X......X......', 'X.....X.X..X.X', 'X..X.X...XX.X.', 'X.X.X.........', 'XX............', 'XXXXXXXXXXXXXX'],
    mountain: ['.......X........', '......XXX.......', '.....XX.XX...X..', '....XX...XX.XXX.', '...XX.....XXX.XX', '..XX.......X...X', 'XXXXXXXXXXXXXXXX'],
  };
  for (const cv of document.querySelectorAll('canvas[data-art]')) {
    const rows = ART[cv.dataset.art];
    cv.width = rows[0].length + 2; cv.height = rows.length + 2;
    const cx = cv.getContext('2d');
    cx.fillStyle = '#03191e';
    rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === 'X') cx.fillRect(i + 1, j + 1, 1, 1); }));
  }
  // the sets come on one by one, left to right, once she is past the boxes
  const wallEl = $('#wall');
  const litTvs = [...wallEl.querySelectorAll('.tv:not(.dead)')]
    .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  litTvs.forEach((tv, i) => tv.style.setProperty('--i', i));
  function powerOn() { sewerStage.classList.add('powered'); }

  /* the cat channel: a black pixel cat face on neon. It loops through moods,
     each one arriving through a burst of signal glitch. */
  const catTv = $('#cat-tv'), ctv = catTv.getContext('2d');
  const MOODS = [['idle', 2.2], ['glitch', 0.5], ['angry', 1.8], ['glitch', 0.5], ['idle', 1.6], ['glitch', 0.5], ['happy', 1.8], ['glitch', 0.5], ['idle', 1.4], ['glitch', 0.5], ['wink', 1.6], ['glitch', 0.5]];
  const MOOD_LEN = MOODS.reduce((a, m) => a + m[1], 0);
  const [faceBuf, fb] = makeBuf(48, 36);
  function px(c, x, y, w = 1, h = 1) { c.fillRect(x, y, w, h); }
  function drawFace(c, mood, t) {
    const INK = '#05030a', NEON = '#ff9be6', GLOW = '#fff0fb';
    c.clearRect(0, 0, 48, 36);
    c.fillStyle = INK;
    // head: a round face with two ears
    for (let y = 0; y < 36; y++) for (let x = 0; x < 48; x++) {
      const dx = (x + 0.5 - 24) / 15.5, dy = (y + 0.5 - 21.5) / 12;
      if (dx * dx + dy * dy <= 1) px(c, x, y);
    }
    const ear = (x0, flip) => { for (let i = 0; i < 9; i++) { const w = 9 - i; px(c, flip ? x0 - w + 1 + Math.floor(i * 0.3) : x0 - Math.floor(i * 0.3), 13 - i, w, 1); } };
    ear(10, false); ear(37, true);
    c.fillStyle = NEON; px(c, 12, 9, 2, 3); px(c, 34, 9, 2, 3);           // inner ears
    // whiskers out over the glass
    c.fillStyle = INK;
    for (const [y, d] of [[24, 0], [27, 1]]) { px(c, 1, y + d, 8, 1); px(c, 39, y + d, 8, 1); }
    c.fillStyle = NEON;
    const blink = mood === 'idle' && (t % 2.2) > 1.95;
    const eye = (x, kind) => {
      if (kind === 'open') { px(c, x, 17, 5, 5); c.fillStyle = INK; px(c, x + 2, 18, 2, 3); c.fillStyle = GLOW; px(c, x + 1, 18); c.fillStyle = NEON; }
      else if (kind === 'shut') px(c, x, 20, 5, 1);
      else if (kind === 'happy') { px(c, x, 20); px(c, x + 1, 19); px(c, x + 2, 18); px(c, x + 3, 19); px(c, x + 4, 20); }
      else if (kind === 'angryL') { px(c, x, 18, 5, 3); c.fillStyle = INK; px(c, x + 2, 19, 2, 2); px(c, x + 3, 18, 2, 1); c.fillStyle = NEON; px(c, x - 1, 15); px(c, x, 15); px(c, x + 1, 16); px(c, x + 2, 16); px(c, x + 3, 17); px(c, x + 4, 17); }
      else if (kind === 'angryR') { px(c, x, 18, 5, 3); c.fillStyle = INK; px(c, x + 1, 19, 2, 2); px(c, x, 18, 2, 1); c.fillStyle = NEON; px(c, x + 5, 15); px(c, x + 4, 15); px(c, x + 3, 16); px(c, x + 2, 16); px(c, x + 1, 17); px(c, x, 17); }
    };
    if (mood === 'angry') { eye(15, 'angryL'); eye(28, 'angryR'); }
    else if (mood === 'happy') { eye(15, 'happy'); eye(28, 'happy'); }
    else if (mood === 'wink') { eye(15, 'open'); eye(28, (t % 1.6) > 0.25 ? 'happy' : 'open'); }
    else { eye(15, blink ? 'shut' : 'open'); eye(28, blink ? 'shut' : 'open'); }
    px(c, 23, 23, 2, 1); px(c, 23.5 | 0, 24);                              // nose
    // mouth
    if (mood === 'angry') { px(c, 20, 28, 8, 1); px(c, 19, 29); px(c, 28, 29); px(c, 21, 27); px(c, 26, 27); }
    else if (mood === 'happy') { px(c, 18, 26); px(c, 19, 27); px(c, 20, 28, 3, 1); px(c, 23, 27, 2, 1); px(c, 25, 28, 3, 1); px(c, 28, 27); px(c, 29, 26); c.fillStyle = '#ff4f7d'; px(c, 22, 29, 4, 2); c.fillStyle = NEON; }
    else if (mood === 'wink') { px(c, 20, 26); px(c, 21, 27, 2, 1); px(c, 23, 26, 2, 1); px(c, 25, 27, 2, 1); px(c, 27, 26); c.fillStyle = '#ff4f7d'; px(c, 24, 28, 2, 2); c.fillStyle = NEON; }
    else { px(c, 21, 26); px(c, 22, 27); px(c, 23, 26, 2, 1); px(c, 25, 27); px(c, 26, 26); }
    if (mood === 'angry') { c.fillStyle = '#ff3355'; px(c, 35, 10, 1, 3); px(c, 34, 11, 3, 1); }   // a cross vein
  }
  let tvFrame = -1;
  function drawCatTv(now) {
    const f = Math.floor(now / 1000 * 12);               // the channel runs at 12 frames a second
    if (f === tvFrame) return;
    tvFrame = f;
    let t = (now / 1000) % MOOD_LEN, i = 0;
    while (t > MOODS[i][1]) { t -= MOODS[i][1]; i++; }
    const mood = MOODS[i][0];
    if (mood !== 'glitch') { drawFace(ctv, mood, t); return; }
    // glitch: the next mood, torn into shifted slices, colour-split, with snow and dropouts
    const next = MOODS[(i + 1) % MOODS.length][0];
    drawFace(fb, Math.random() < 0.5 ? next : MOODS[(i + MOODS.length - 1) % MOODS.length][0], 0);
    ctv.clearRect(0, 0, 48, 36);
    for (let y = 0; y < 36;) {
      const hgt = 1 + Math.floor(Math.random() * 5), off = Math.random() < 0.45 ? Math.round((Math.random() - 0.5) * 14) : 0;
      ctv.drawImage(faceBuf, 0, y, 48, hgt, off, y, 48, hgt);
      y += hgt;
    }
    ctv.globalCompositeOperation = 'source-atop';
    ctv.fillStyle = 'rgba(0,255,240,0.35)'; ctv.fillRect(Math.random() * 6 - 3, 0, 48, 36);
    ctv.globalCompositeOperation = 'source-over';
    for (let k = 0; k < 40; k++) { ctv.fillStyle = Math.random() < 0.5 ? '#ffffff' : '#05030a'; ctv.fillRect(Math.random() * 48 | 0, Math.random() * 36 | 0, 1 + (Math.random() * 3 | 0), 1); }
    if (Math.random() < 0.3) { ctv.fillStyle = 'rgba(5,3,10,0.85)'; ctv.fillRect(0, Math.random() * 36 | 0, 48, 2 + (Math.random() * 4 | 0)); }
  }

  /* --------- the television wall: every set flickers through its own channels --------- */
  // channels: the cat's faces, the project pictures, snow, colour bars, and dead air
  const CH = (() => {
    const mk = (w, h, draw) => { const [cv, cx] = makeBuf(w, h); draw(cx); return cv; };
    const faces = ['idle', 'happy', 'angry', 'wink'].map((m) => mk(48, 36, (cx) => drawFace(cx, m, 0)));
    const icons = Object.values(ART).map((rows) => mk(rows[0].length, rows.length, (cx) => {
      cx.fillStyle = '#03191e';
      rows.forEach((r, y) => [...r].forEach((ch, xx) => { if (ch === 'X') cx.fillRect(xx, y, 1, 1); }));
    }));
    const snow = [0, 1, 2, 3].map(() => mk(48, 36, (cx) => {
      for (let y = 0; y < 36; y++) for (let xx = 0; xx < 48; xx++) { const v = Math.random() * 200 | 0; cx.fillStyle = `rgb(${v},${v + 15},${v + 10})`; cx.fillRect(xx, y, 1, 1); }
    }));
    const bars = mk(7, 1, (cx) => ['#c8c8c8', '#d6d04a', '#4ad6d0', '#4ad64a', '#d04ad6', '#d64a4a', '#4a4ad6'].forEach((col, i) => { cx.fillStyle = col; cx.fillRect(i, 0, 1, 1); }));
    return { faces, icons, snow, bars };
  })();
  const STATES = ['face', 'face', 'face', 'icon', 'icon', 'off', 'off', 'snow', 'bars'];
  // the channel behind the wall runs left to right; only the bits seen through the tunnels matter
  function drawWater(ctx, ox, fox, t) {
    const cw = ctx.canvas.width, f = Math.round(L.fl / PX);
    for (let i = 0; i < cw / 4; i++) {
      const s = ((i * 7919) % 997) / 997, span = cw + 40;
      const xx = ((s * 5000 + t * (10 + s * 14) - fox) % span + span) % span - 20;
      ctx.fillStyle = `rgba(150,240,225,${0.12 + s * 0.3})`; ctx.fillRect(xx | 0, f - 6 + (i * 13) % 6, 2 + (s * 6 | 0), 1);
    }
  }
  // the streams: pouring from the outflows and over the lip into the pit, and the pit's water running on
  function drawFalls(ctx, ox, t) {
    const cw = ctx.canvas.width, h = ctx.canvas.height;
    for (const fl2 of L.falls) {
      const X = fl2.x - ox, len = fl2.y1 - fl2.y0;
      if (X + fl2.w < 0 || X > cw) continue;
      for (let c2 = 0; c2 < fl2.w; c2++) {
        // a sheet thickest in the middle, thinning at its edges, catching light where it tips over
        const body = Math.sin(Math.PI * (c2 + 0.5) / fl2.w);
        ctx.fillStyle = `rgba(110,210,200,${(fl2.wide ? 0.24 : 0.18) * body})`; ctx.fillRect(X + c2, fl2.y0, 1, len);
        ctx.fillStyle = `rgba(210,255,245,${0.5 * body})`; ctx.fillRect(X + c2, fl2.y0, 1, 1);
        const sp = 70 + ((c2 * 37) % 23) * 3;
        for (let k = 0; k < 3; k++) {
          const yy = fl2.y0 + ((t * sp + c2 * 29 + k * len / 3) % len);
          ctx.fillStyle = `rgba(190,250,240,${(0.2 + ((c2 * 7 + k) % 5) * 0.1) * (0.4 + body * 0.6)})`; ctx.fillRect(X + c2, yy | 0, 1, 4 + (k % 3) * 3);
        }
      }
      // white water where it lands
      for (let k = 0; k < fl2.w * 0.8; k++) {
        const jx = X - 2 + (((k * 53 + (t * 30 | 0) * 17) % (fl2.w + 4))), jy = fl2.y1 - 1 - (((k * 31 + (t * 24 | 0) * 7) % 4));
        ctx.fillStyle = 'rgba(220,255,250,0.55)'; ctx.fillRect(jx, jy, 1, 1);
      }
    }
    // the pit's own water flows on to the right
    const pl = Math.round(L.pitL / PX) - ox, pr = Math.round(L.pitR / PX) - ox;
    if (pr > 0 && pl < cw) {
      for (let i = 0; i < (pr - pl) / 3; i++) {
        const s = ((i * 4271) % 991) / 991, span = pr - pl;
        const xx = pl + ((s * 3000 + t * (16 + s * 18)) % span);
        ctx.fillStyle = `rgba(150,240,225,${0.12 + s * 0.3})`; ctx.fillRect(xx | 0, h - 8 + (i * 7) % 7, 2 + (s * 5 | 0), 1);
      }
    }
  }
  function drawTvWall(ctx, ox, now) {
    const t = now / 1000, cw = ctx.canvas.width;
    ctx.imageSmoothingEnabled = false;
    for (const s2 of tvWall) {
      const X = s2.x - ox;
      if (X + s2.w < 0 || X > cw) continue;
      // change channel now and then; every change passes through a moment of snow
      if (t > s2.until) {
        s2.st = RM ? STATES[(s2.k * 9) | 0] : STATES[(Math.random() * STATES.length) | 0];
        s2.pick = Math.random();
        s2.hold = t + 0.12 + Math.random() * 0.15;
        s2.until = t + 1.5 + Math.random() * 5;
      }
      const st = !RM && t < s2.hold ? 'snow' : s2.st;
      const { y, w, h } = s2;
      // the sets behind the project screens burn dimmer, so the projects stay in front
      // further from the lit pile in the middle, the dimmer and bluer
      const wx = (s2.x * PX - L.finish) / SW, near = clamp(1 - Math.abs(wx - 0.5) * 1.1);
      ctx.globalAlpha = 0.34 + near * 0.26;
      if (st === 'off') {
        ctx.fillStyle = '#050c0b'; ctx.fillRect(X, y, w, h);
        ctx.fillStyle = 'rgba(150,200,190,0.08)'; ctx.fillRect(X + 1, y + 1, Math.max(1, w * 0.3 | 0), 1);  // a glint on the dead glass
        ctx.globalAlpha = 1;
        continue;
      }
      if (st === 'snow') ctx.drawImage(CH.snow[(t * 20 + s2.k * 7 | 0) % 4], 0, 0, 48, 36, X, y, w, h);
      else if (st === 'bars') ctx.drawImage(CH.bars, X, y, w, h);
      else if (st === 'face') {
        ctx.fillStyle = s2.k < 0.18 ? '#f3a6e0' : '#bdeff6'; ctx.fillRect(X, y, w, h);
        const fs = Math.min(w / 48, h / 36) * 0.95, fw = 48 * fs, fh = 36 * fs;
        ctx.drawImage(CH.faces[(s2.pick * 4) | 0], X + (w - fw) / 2, y + (h - fh) / 2, fw, fh);
      } else {
        ctx.fillStyle = '#c6f6ff'; ctx.fillRect(X, y, w, h);
        const ic = CH.icons[(s2.pick * CH.icons.length) | 0], is = Math.max(1, Math.floor(Math.min(w * 0.7 / ic.width, h * 0.7 / ic.height)));
        ctx.drawImage(ic, X + ((w - ic.width * is) / 2 | 0), y + ((h - ic.height * is) / 2 | 0), ic.width * is, ic.height * is);
      }
      // the tube: scanlines, a flicker, and a slow roll bar
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (let yy = y + 1; yy < y + h; yy += 2) ctx.fillRect(X, yy, w, 1);
      if (!RM) {
        if (Math.random() < 0.05) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(X, y, w, h); }
        const rb = ((t * 0.6 + s2.k) % 1) * h;
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(X, y + rb, w, Math.max(1, h * 0.12));
      }
      // the glass: everything pulled toward the same cyan phosphor, darker into the curved corners, a glint
      ctx.fillStyle = 'rgba(60,200,230,0.16)'; ctx.fillRect(X, y, w, h);
      ctx.fillStyle = 'rgba(0,20,28,0.45)'; ctx.fillRect(X, y, w, 1); ctx.fillRect(X, y + h - 1, w, 1); ctx.fillRect(X, y, 1, h); ctx.fillRect(X + w - 1, y, 1, h);
      ctx.fillStyle = '#010303'; ctx.fillRect(X, y, 1, 1); ctx.fillRect(X + w - 1, y, 1, 1); ctx.fillRect(X, y + h - 1, 1, 1); ctx.fillRect(X + w - 1, y + h - 1, 1, 1);
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(X + 2, y + 2, Math.max(1, w * 0.22 | 0), 1);
      // and the light it throws on the casing round it
      ctx.globalAlpha *= 0.5; ctx.fillStyle = 'rgba(110,230,255,0.08)'; ctx.fillRect(X - 3, y - 2, w + 6, h + 4);
      ctx.globalAlpha = 1;
    }
  }

  // a screen answers a click: pages.js pops the set out into its project page

  /* --------- moving a cat: keys, a target, jumping --------- */
  function stepCat(c, dt, ctl, lo, hi, obs = []) {
    // obstacles are boxes on the floor: she cannot walk through one below its top,
    // and she can land on it and stand there
    const hw = 16 * K;
    const ground = (x) => { let h = 0; for (const o of obs) if (x > o.x0 - 4 && x < o.x1 + 4) h = Math.max(h, o.h); return h; };
    const move = (nx) => {
      for (const o of obs) {
        if (c.jy >= o.h - 2) continue;
        if (c.x <= o.x0 - hw + 0.5 && nx > o.x0 - hw) nx = o.x0 - hw;
        if (c.x >= o.x1 + hw - 0.5 && nx < o.x1 + hw) nx = o.x1 + hw;
      }
      return nx;
    };
    let speed = 0;
    if (ctl && keys.l !== keys.r && !c.chasing) {
      c.target = null; c.entered = true; c.dir = keys.r ? 1 : -1; speed = (keys.run ? 300 : 100) * PACE;
      c.x = move(clamp(c.x + c.dir * speed * dt, lo, hi));
    } else if (c.target !== null && c.target !== undefined) {
      const d = c.target - c.x;
      if (Math.abs(d) > 2) {
        c.dir = Math.sign(d); speed = (c.chasing || Math.abs(d) > 260 ? 300 : 100) * PACE;
        // walking on her own, she hops whatever is in the way
        for (const o of obs) {
          const edge = c.dir > 0 ? o.x0 - hw : o.x1 + hw, gap = (edge - c.x) * c.dir;
          if (!c.air && o.h > c.jy + 2 && gap >= 0 && gap < (speed > 150 ? 60 : 22) * KP / 1.25) jump(c);
        }
        c.x = move(c.x + c.dir * Math.min(Math.abs(d), speed * dt));
      } else c.target = null;
    }
    // one stride carries the cat 60 units; ph counts strides, t is idle time
    const fast = speed > 150;
    if (speed > 0) { c.pose = fast ? 'run' : 'walk'; c.ph += dt * speed / ((fast ? RUN_LEN : STRIDE_LEN) * K); c.still = 0; }
    // gravity: a plain arc that keeps her forward speed; she lands on the floor or a box
    const g = ground(c.x);
    if (c.air || c.jy > g + 0.5) {
      c.air = true;
      c.vy -= 1500 * KP / 1.25 * dt; c.jy += c.vy * dt;
      if (c.jy <= g && c.vy <= 0) { c.jy = g; c.vy = 0; c.air = false; }
      c.still = 0;
    }
    else if (speed === 0) { c.still += dt; if (c.still > 0.25) c.pose = 'sit'; c.t += dt * 6; }
    c.blinkT -= dt;
    if (c.blinkT < -0.14) c.blinkT = 2 + Math.random() * 4;
  }
  function jump(c) { if (!c.air) { c.vy = 560 * KP / 1.25; c.air = true; } }
  function drawWalker(ctx, c, groundY, airFrame) {
    // hold the body on the stride frame so planted paws do not slide between frames
    const nf = c.pose === 'run' ? 12 : 8, len = c.pose === 'run' ? RUN_LEN : STRIDE_LEN;
    const moving = c.pose === 'walk' || c.pose === 'run';
    const held = moving ? (c.ph - Math.floor(c.ph * nf) / nf) * len * K * c.dir : 0;
    // in the air she holds a leap frame: stretched going up, reaching for the ground coming down
    const air = c.air;
    const f = airFrame !== undefined ? airFrame : c.vy > 0 ? 10 / 12 + 0.001 : 1 / 12 + 0.001; // uncoiling up, front paws reaching down
    drawCat(ctx, c.x - (air ? 0 : held), groundY - c.jy, K, c.dir, air ? 'run' : c.pose, air ? f : moving ? c.ph : c.t, c.blinkT < 0, PAL.black, PX);
  }

  /* --------- layout --------- */
  // the chapters after the rooftop cost real time to paint, so each is built the first time it is
  // needed, or quietly in idle time once the visitor starts to play
  const built = { sewer: false, street: false, conn: false };
  const BUILDERS = { sewer: () => buildSewer(), street: () => buildStreet(), conn: () => buildConnect() };
  function need(k) { if (!built[k]) { built[k] = true; BUILDERS[k](); } }
  const idle = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 120));
  function warmUp() { const k = Object.keys(built).find((x) => !built[x]); if (k) idle(() => { need(k); warmUp(); }); }
  let warmed = false;
  function warmOnce() { if (warmed) return; warmed = true; warmUp(); }
  for (const ev of ['keydown', 'pointerdown', 'touchstart']) addEventListener(ev, warmOnce, { once: true, passive: true });
  setTimeout(warmOnce, 12000);                            // someone who only watches gets them too

  function layout() {
    const r = stage.getBoundingClientRect();
    VW = r.width; VH = r.height;
    phone = VW < 760; short = !phone && VH < 520;
    KP = phone ? 0.95 : 1.25; K = KP * CAT_SIZE;
    cctx = fit(cityCanvas, PX);
    tctx = fit(terrCanvas, PX);
    fctx = fit(foreCanvas, PX);
    kctx = fit(crowCanvas, PX);
    catCanvas.width = Math.ceil(VW); catCanvas.height = Math.ceil(VH);
    catx = catCanvas.getContext('2d', { willReadFrequently: true });
    W = cityCanvas.width; H = cityCanvas.height;
    placeBillboard();
    buildCity();
    buildTerrace();
    fctx.clearRect(0, 0, W, H); fctx.drawImage(terrFore, 0, 0);
    tctx.drawImage(terrBack, 0, 0);
    // the later chapters are built when they are first needed (and rebuilt here only once they exist)
    for (const k of Object.keys(built)) if (built[k]) BUILDERS[k]();
    if (cat.x < -900) { cat.x = VW * 0.58; cat.entered = true; }
    else if (!cat.chasing) cat.x = Math.min(cat.x, VW - 30);
  }

  /* --------- input --------- */
  // the keys steer the cat whose scene fills the screen
  function activeCat() {
    if (!litAt) return null;
    if (wipe) return null;
    if (scene === 'hero') return leaving || cat.x < -100 ? null : cat;
    if (scene === 'city') return cc;
    if (scene === 'connect') return cn;
    return sc.state === 'play' ? sc : null;
  }
  // e.code names the physical key, so Shift or Caps Lock cannot turn "d" into a "D" that never lets go
  const KEY = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ShiftLeft: 'run', ShiftRight: 'run' };
  addEventListener('keydown', (e) => {
    if (KEY[e.code]) keys[KEY[e.code]] = true;
    // nothing scrolls, so the keys only ever steer; space on a focused screen still presses it
    if (e.key === ' ' && !e.target.closest?.('input, textarea, button, a')) {
      e.preventDefault();
      const who = activeCat();
      if (who) { jump(who); who.entered = true; }
    }
    if (/^(Arrow|Page|Home$|End$)/.test(e.key)) e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    if (KEY[e.code]) keys[KEY[e.code]] = false;
  });
  const release = () => { keys.l = keys.r = keys.run = false; };
  addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  // the touch pad: hold a button the way you would hold a key
  // Run held on its own runs her the way she is facing, so running and jumping take two thumbs, not three
  let autoK = null;
  const dropAuto = () => { if (autoK) { keys[autoK] = false; autoK = null; } };
  for (const b of document.querySelectorAll('#pad button')) {
    const k = b.dataset.k;
    const down = (e) => {
      e.preventDefault(); b.classList.add('down');
      if (k === 'jump') { const who = activeCat(); if (who) { jump(who); who.entered = true; } return; }
      if (k === 'run') {
        keys.run = true;
        if (!keys.l && !keys.r) { const who = activeCat() || cat; autoK = who.dir < 0 ? 'l' : 'r'; keys[autoK] = true; }
      } else { dropAuto(); keys[k] = true; }
    };
    const up = () => {
      b.classList.remove('down');
      if (k === 'run') { keys.run = false; dropAuto(); } else if (k !== 'jump') keys[k] = false;
    };
    b.addEventListener('pointerdown', down);
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, up);
    // a held thumb must never open the browser's copy and select menu
    b.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  addEventListener('wheel', (e) => { if (!e.target.closest?.('.case, .bill')) e.preventDefault(); }, { passive: false }); // the project and experience pages scroll
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    tmx = e.clientX / innerWidth * 2 - 1; tmy = e.clientY / innerHeight * 2 - 1;
  });
  let resizeT, lastW = innerWidth;
  addEventListener('resize', () => {
    // phones and tablets fire resize whenever a browser toolbar slides in or out (upright or sideways);
    // rebuilding then would tear down the chapter she is in, so only a real width change rebuilds
    if ((phone || short || matchMedia('(hover: none)').matches) && innerWidth === lastW) return;
    lastW = innerWidth;
    clearTimeout(resizeT); resizeT = setTimeout(layout, 150);
  });

  /* --------- floodlights come on --------- */
  const SEQ = [[0, 0], [300, 0.9], [360, 0], [650, 0], [690, 0.6], [730, 0.1], [780, 1], [820, 0.3], [1150, 0.3], [1190, 1]];
  const step = (seq, t) => { let v = 0; for (const [at, lv] of seq) if (t >= at) v = lv; return v; };

  function startScene(now) {
    loader.classList.add('done');
    document.body.classList.remove('is-loading');
    litAt = now;
    if (RM) { cat.x = VW * 0.58; cat.entered = true; }
    setTimeout(() => document.body.classList.add('lit'), RM ? 0 : 1900);
  }

  /* --------- frame --------- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;

    if (!litAt) {
      const elapsed = now - t0;
      const shown = Math.min(loaded ? 100 : 92, Math.round(elapsed / minLoad * 100));
      $('#loader-pct').textContent = shown;
      $('#loader-fill').style.width = shown + '%';
      drawLoaderFace(RM ? 1 : shown / 100);
      $('#loader-step').textContent = LOAD_STEPS[Math.min(LOAD_STEPS.length - 1, Math.floor(shown / 100 * LOAD_STEPS.length))];
      if (shown >= 100 && (RM || elapsed > minLoad + 450)) startScene(now);
      requestAnimationFrame(frame);
      return;
    }
    syncMusic();

    const t = now - litAt;
    level = RM ? 1 : step(SEQ, t);
    // one lamp keeps failing for a moment now and then
    if (!RM && t > 3000) {
      if (dip > 0) { dip -= dt; level = Math.random() < 0.6 ? 0.72 : 1; }
      else if (Math.random() < dt * 0.12) dip = 0.12 + Math.random() * 0.35;
    }
    backLayer.style.setProperty('--on', level.toFixed(2));

    // the rooftop's camera drop and the crows run as she leaves it
    if (leaving) heroP = Math.min(1, heroP + dt / 1.8);
    const p = heroP;
    const dp = p - lastP; lastP = p;
    const heroVisible = scene === 'hero';

    mx += (tmx - mx) * Math.min(1, dt * 3); my += (tmy - my) * Math.min(1, dt * 3);
    const vh = innerHeight / 100;
    backLayer.style.transform = `translate3d(${(-mx * 8).toFixed(1)}px, ${(p * 8 * vh - my * 5).toFixed(1)}px, 0) scale(1.03)`;
    frontLayer.style.transform = `translate3d(0, ${(smooth(0.15, 1, p) * 45 * vh).toFixed(1)}px, 0)`;
    dusk.style.opacity = smooth(0.7, 0.97, p).toFixed(3);
    hudScroll.style.opacity = (1 - clamp(p * 8)).toFixed(2);
    for (const h of huds) h.style.opacity = (1 - smooth(0.55, 0.85, p)).toFixed(2);

    if (heroVisible) {
      // ---- cat brain (CSS px) ----
      const ctl = activeCat() === cat;
      stepCat(cat, dt, ctl, VW * 0.04, VW * 0.97);
      // hold a key against either edge and she walks off it, down to the next part
      const atEdge = ctl && ((keys.r && !keys.l && cat.x >= VW * 0.97 - 0.5) || (keys.l && !keys.r && cat.x <= VW * 0.04 + 0.5));
      edgeT = atEdge ? edgeT + dt : 0;
      if (edgeT > 0.25) leaveHero(keys.r ? 1 : -1);
      if (leaving && heroP >= 1 && (cat.x > VW + 60 || cat.x < -60)) enterLevel();

      // ---- crows ----
      if (!RM) {
        const rate = p > 0.06 ? 2 + 60 * p * p : 0;
        let spawn = rate * dt + Math.max(0, dp) * 160;
        while (spawn > 0 && crows.length < 170) {
          if (spawn < 1 && Math.random() > spawn) break;
          spawn -= 1;
          const near = Math.random() < 0.04;
          crows.push({
            x: W + 10 + Math.random() * 40, y: H * (0.05 + Math.random() * 0.7),
            s: near ? 3 : Math.random() < 0.65 ? 1 : 2, v: (near ? 200 : 90) + Math.random() * 80,
            ph: Math.random() * 4, wob: Math.random() * 6,
          });
        }
        for (const c of crows) { c.x -= c.v * dt; c.ph += dt * (c.s >= 3 ? 9 : 12); }
        crows = crows.filter((c) => c.x > -50);
      } else {
        crows = [];
        const R = rng(9);
        for (let i = 0; i < Math.round(p * 70); i++) crows.push({ x: R() * W, y: H * (0.05 + R() * 0.7), s: 1 + Math.floor(R() * 2), ph: 1, wob: 0 });
      }

      // ---- back ----
      cctx.drawImage(cityOff, 0, 0);
      if (level > 0) { cctx.globalAlpha = level; cctx.drawImage(cityOn, 0, 0); cctx.globalAlpha = 1; }
      for (const b of blinkers) {
        if (b.beacon) b.on = Math.floor(now / 900 + b.x) % 2 === 0;
        else if (Math.random() < dt * 0.25) b.on = !b.on;
        cctx.fillStyle = b.on ? b.col : b.off;
        cctx.fillRect(b.x, b.y, b.w, b.h);
      }
      for (const sg of signs) {
        if (sg.off > 0) { sg.off -= dt; if (Math.random() < 0.6) { cctx.fillStyle = sg.dark; cctx.fillRect(sg.x, sg.y, sg.w, sg.h); } }
        else if (!RM && Math.random() < dt * 0.08) sg.off = 0.1 + Math.random() * 0.4;
      }
      if (!RM) {
        cctx.fillStyle = 'rgba(200,255,235,.22)';
        for (const d of rain) {
          d.y += d.v * dt; d.x -= d.v * dt * 0.18;
          if (d.y > H) { d.y = -10; d.x = Math.random() * (W + 40); }
          for (let k = 0; k < d.l; k++) cctx.fillRect(Math.round(d.x + k * 0.18), Math.round(d.y - k), 1, 1);
        }
      }
      // the cat on the billboard
      perch.ph += dt * 6; perch.blinkT -= dt;
      if (perch.blinkT < -0.14) perch.blinkT = 3 + Math.random() * 4;
      pctx.clearRect(0, 0, perchCanvas.width, perchCanvas.height);
      drawCat(pctx, perch.x, perch.y, perch.k, -1, 'perch', perch.ph, perch.blinkT < 0 || level < 0.5, PAL.black, 2);

      // ---- the walking cat ----
      catx.clearRect(0, 0, catCanvas.width, catCanvas.height);
      drawWalker(catx, cat, ledge * PX);

      // ---- crows ----
      kctx.clearRect(0, 0, W, H);
      for (const c of crows) {
        const f = [0, 1, 2, 1][Math.floor(c.ph) % 4];
        const y = c.y + Math.sin(c.ph * 0.3 + c.wob) * 2;
        kctx.globalAlpha = 0.4;
        drawCrow(kctx, c.x, y - 1, c.s, f, '#4f8a76');
        kctx.globalAlpha = 1;
        drawCrow(kctx, c.x, y, c.s, f, '#010302');
      }
    }

    if (wipe) stepWipe(dt);
    if (scene === 'city' && C.bg) stepCity(dt, now);
    if (scene === 'connect' && N.bg) stepConnect(dt, now);

    // ---- chapter 1: the level ----
    if (scene === 'level' && sewerBuf) {
      const fl = L.fl;
      updateHangers(now, dt);
      if (sc.state === 'fall') {
        sc.vy -= 1700 * dt; sc.jy += sc.vy * dt;
        if (sc.jy <= 0) { sc.jy = 0; sc.vy = 0; sc.air = false; sc.state = 'land'; sc.landT = 0.22; sc.pose = 'sit'; sc.still = 1; }
      } else if (sc.state === 'land') {
        sc.landT -= dt;
        if (sc.landT <= 0) { sc.state = 'play'; controls.classList.add('on'); }
      } else {
        stepLevel(sc, dt);
        if (sc.x > L.drain + SW * 0.25) controls.classList.remove('on');
      }
      // the camera keeps her a little left of centre, so there is room to see what is coming
      // in the projects room the camera settles on the room, so the screens sit in the middle
      const inRoom = !phone && !short && sc.x > L.finish - SW * 0.05 && sc.x < L.finish + SW * 0.95;
      const want = inRoom ? L.finish : clamp(sc.x - SW * (phone ? 0.35 : 0.4), 0, L.ww - SW);
      camX = RM ? want : camX + (want - camX) * Math.min(1, dt * 6);
      world.style.transform = `translate3d(${(-camX).toFixed(1)}px,0,0)`;
      sctx.clearRect(0, 0, sewerBg.width, sewerBg.height);
      const fox = Math.round(camX * FAR / PX);
      sctx.drawImage(farBuf, -fox, 0);
      drawWater(sctx, Math.round(camX / PX), fox, RM ? 0 : now / 1000);
      sctx.drawImage(sewerBuf, Math.round(-camX / PX), 0);
      drawFalls(sctx, Math.round(camX / PX), RM ? 0 : now / 1000);
      drawTvWall(sctx, Math.round(camX / PX), now);
      sk.clearRect(0, 0, sewerCat.width, sewerCat.height);
      sk.save(); sk.translate(-Math.round(camX), 0);
      // after a fall she blinks in and out for a moment
      if (!(sc.inv > 0 && Math.floor(sc.inv * 10) % 2)) {
        if (sc.state === 'fall') drawCat(sk, sc.x, fl - sc.jy, K, 1, 'run', 5 / 12 + 0.001, false, PAL.black, PX);
        else if (sc.state === 'land') drawCat(sk, sc.x, fl, K, 1, 'run', 7 / 12 + 0.001, false, PAL.black, PX);
        else drawWalker(sk, sc, fl);
      }
      drawDust(sk, dt);
      sk.imageSmoothingEnabled = false;
      sk.drawImage(pipeBuf, pipeBuf.ox, 0, pipeBuf.width * PX, pipeBuf.height * PX);
      sk.restore();
      if (sewerStage.classList.contains('powered')) drawCatTv(RM ? 0 : now);
    }

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
