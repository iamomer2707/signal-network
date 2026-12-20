// Interactive Canvas constellation & tactical outreach radar. Zero external dependencies.
(function () {
  'use strict';

  function mount(container, opts) {
    if (!container) return { destroy() {}, setSpotlight() {}, zoomBy() {}, resetView() {} };
    const {
      rows = [],
      contacts = [],
      groups = [],
      colors = [],
      mode = 'clusters',
      animate = true,
      spotlight = '',
      todayStr = new Date().toISOString().slice(0, 10),
      accent = '#38bdf8',
      onGroup = () => {},
      onCompany = () => {},
      onOutreach = () => {}
    } = opts || {};

    container.innerHTML = '<canvas class="constellation" aria-label="Interactive network map"></canvas><div class="map-tip" hidden></div>';
    const canvas = container.querySelector('canvas');
    const tip = container.querySelector('.map-tip');
    const ctx = canvas.getContext('2d');
    let width = 640, height = 320, dpr = Math.min(2, window.devicePixelRatio || 1);
    let hovered = null, raf = 0, destroyed = false, start = performance.now();
    let spot = String(spotlight || '').trim().toLowerCase();
    const view = { scale: 1, tx: 0, ty: 0 };
    const pointer = { x: -9999, y: -9999 };
    const drag = { active: false, moved: 0, lastX: 0, lastY: 0 };
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const isAnimated = animate && !reduceMotion;

    let hitTargets = [];

    function prng(seedInit) {
      let s = seedInit || 137;
      return () => ((s = (s * 16807) % 2147483647) / 2147483647);
    }

    function rowMatchesSpot(r, q) {
      const tags = Array.isArray(r[8]?.tags) ? r[8].tags.join(' ') : '';
      return [r[0], r[1], r[2], tags].join(' ').toLowerCase().includes(q);
    }

    function buildScene() {
      const cx = width / 2, cy = height / 2;
      const rx = Math.max(120, width * 0.36);
      const ry = Math.max(78, height * 0.33);
      const rand = prng(421);

      if (mode === 'companies') {
        const compMap = new Map();
        for (const r of rows) {
          if (!r[1]) continue;
          const cur = compMap.get(r[1]) || { name: r[1], count: 0, msgs: 0, members: [] };
          cur.count++;
          if (r[5] > 0) cur.msgs++;
          cur.members.push(r);
          compMap.set(r[1], cur);
        }
        const top = [...compMap.values()].sort((a, b) => b.count - a.count).slice(0, 8);
        const max = Math.max(1, top[0]?.count || 1);
        const hubs = top.map((c, idx) => {
          const angle = (idx / Math.max(1, top.length)) * Math.PI * 2 - Math.PI / 2;
          const hx = cx + Math.cos(angle) * rx * 0.96;
          const hy = cy + Math.sin(angle) * ry * 0.96;
          const radius = 14 + (c.count / max) * 16;
          const dots = Array.from({ length: Math.min(26, Math.max(5, Math.round(c.count / 2))) }, () => ({
            a: rand() * Math.PI * 2,
            dist: radius + 9 + rand() * 26,
            speed: (0.2 + rand() * 0.35) * (rand() < 0.5 ? 1 : -1),
            size: 1.2 + rand() * 1.4
          }));
          return {
            kind: 'company',
            label: c.name,
            count: c.count,
            msgs: c.msgs,
            members: c.members,
            share: rows.length ? Math.round((c.count / rows.length) * 100) : 0,
            color: colors[idx % colors.length] || accent,
            x: hx, y: hy, radius, dots, phase: rand() * 6.28
          };
        });
        return { kind: 'companies', cx, cy, hubs };
      }

      if (mode === 'outreach') {
        const ringMap = new Map([
          ['Meeting', 0.28], ['Replied', 0.45], ['Sent', 0.62], ['Invitation sent', 0.78], ['Saved', 0.92], ['Closed', 0.96]
        ]);
        const stageColor = {
          Meeting: '#38bdf8', Replied: '#818cf8', Sent: '#c084fc',
          'Invitation sent': '#22d3ee', Saved: '#94a3b8', Closed: '#475569'
        };
        const nodes = contacts.map((c, idx) => {
          const ring = ringMap.get(c.status) ?? 0.85;
          const angle = (idx * 2.39996) + rand() * 0.3;
          const due = Boolean(c.due && c.due <= todayStr && c.status !== 'Closed');
          return {
            kind: 'outreach',
            index: idx,
            contact: c,
            due,
            color: due ? '#fbbf24' : (stageColor[c.status] || accent),
            x: cx + Math.cos(angle) * rx * ring * 1.05,
            y: cy + Math.sin(angle) * ry * ring * 1.05,
            radius: due ? 7.5 : 5.5,
            phase: rand() * 6.28
          };
        });
        return { kind: 'outreach', cx, cy, rx, ry, nodes };
      }

      const activeGroups = groups.filter(g => g !== 'Other' || rows.some(r => (r[6] || []).includes('Other')));
      const hubs = activeGroups.map((g, idx) => {
        const angle = (idx / Math.max(1, activeGroups.length)) * Math.PI * 2 - Math.PI / 2;
        const hx = cx + Math.cos(angle) * rx * 0.96;
        const hy = cy + Math.sin(angle) * ry * 0.94;
        const origIdx = groups.indexOf(g);
        const memberRows = rows.filter(r => (r[6] || []).includes(g));
        const count = memberRows.length;
        const particleCount = count ? Math.min(44, Math.max(6, Math.ceil(Math.sqrt(count) * 2.4))) : 0;
        const dots = Array.from({ length: particleCount }, () => {
          const a = rand() * Math.PI * 2;
          const d = 14 + Math.pow(rand(), 0.75) * 40;
          return {
            dx: Math.cos(a) * d * 1.25,
            dy: Math.sin(a) * d * 0.74,
            size: 1.1 + rand() * 1.7,
            alpha: 0.4 + rand() * 0.55,
            phase: rand() * 6.28
          };
        });
        return {
          kind: 'group',
          label: g,
          count,
          members: memberRows,
          share: rows.length ? Math.round((count / rows.length) * 100) : 0,
          activeMsgs: memberRows.filter(r => r[5] > 0).length,
          color: colors[(origIdx >= 0 ? origIdx : idx) % colors.length] || accent,
          x: hx, y: hy, dots, phase: rand() * 6.28
        };
      });
      return { kind: 'clusters', cx, cy, rx, ry, hubs };
    }

    let scene = buildScene();

    function spotState(target) {
      if (!spot) return { active: false, matched: true, count: 0 };
      if (target.kind === 'group') {
        const hitCount = target.members.filter(r => rowMatchesSpot(r, spot)).length;
        return { active: true, matched: target.label.toLowerCase().includes(spot) || hitCount > 0, count: hitCount };
      }
      if (target.kind === 'company') {
        const hitCount = target.members.filter(r => rowMatchesSpot(r, spot)).length;
        return { active: true, matched: target.label.toLowerCase().includes(spot) || hitCount > 0, count: hitCount };
      }
      const c = target.contact;
      const matched = [c.name, c.company, c.title, c.status, c.note].join(' ').toLowerCase().includes(spot);
      return { active: true, matched, count: matched ? 1 : 0 };
    }

    function resize() {
      const rect = container.getBoundingClientRect();
      width = Math.max(280, Math.round(rect.width || 640));
      height = Math.max(260, Math.min(350, Math.round(width * 0.48)));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.height = height + 'px';
      scene = buildScene();
      draw(performance.now());
    }

    function pill(x, y, text, subColor, active, dimAlpha = 1) {
      ctx.save();
      ctx.globalAlpha = dimAlpha;
      ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const padX = 10, w = Math.min(168, ctx.measureText(text).width + padX * 2), h = 25;
      const left = Math.max(6, Math.min(width - w - 6, x - w / 2));
      const top = Math.max(6, Math.min(height - h - 6, y - h / 2));
      ctx.fillStyle = active ? '#13283d' : '#0b1726e8';
      ctx.strokeStyle = active ? '#ffffff' : subColor;
      ctx.lineWidth = active ? 1.5 : 1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(left, top, w, h, 7);
      else ctx.rect(left, top, w, h);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = active ? '#ffffff' : subColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, left + w / 2, top + h / 2 + 0.5, w - 12);
      ctx.restore();
      return { x: left, y: top, w, h };
    }

    function rgba(hex, alpha) {
      const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
      if (!m) return 'rgba(56, 189, 248, ' + alpha + ')';
      return 'rgba(' + parseInt(m[1], 16) + ', ' + parseInt(m[2], 16) + ', ' + parseInt(m[3], 16) + ', ' + alpha + ')';
    }

    function drawRadarBackdrop(t) {
      const { cx, cy } = scene;
      ctx.save();
      ctx.strokeStyle = 'rgba(90, 145, 175, 0.16)';
      ctx.lineWidth = 1;
      for (const scale of [0.36, 0.62, 0.92]) {
        ctx.beginPath();
        ctx.setLineDash(scale === 0.62 ? [] : [3, 6]);
        ctx.ellipse(cx, cy, width * 0.42 * scale, height * 0.42 * scale, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (isAnimated) {
        const sweep = (t * 0.55) % (Math.PI * 2);
        const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, Math.max(width, height) * 0.45);
        grad.addColorStop(0, rgba(accent, 0.09));
        grad.addColorStop(1, rgba(accent, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, Math.max(width, height) * 0.45, sweep, sweep + 0.52);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    function drawCore(t, labelTop, labelBottom) {
      const { cx, cy } = scene;
      ctx.save();
      const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, 74);
      glow.addColorStop(0, rgba(accent, 0.24));
      glow.addColorStop(1, rgba(accent, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 74, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#091826';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      const rot = isAnimated ? t * 0.5 : 0;
      ctx.arc(cx, cy, 51, rot, rot + Math.PI * 1.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 51, rot + Math.PI * 1.35, rot + Math.PI * 1.85);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = '700 21px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(labelTop, cx, cy + 3);
      ctx.fillStyle = accent;
      ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(labelBottom, cx, cy + 20);
      ctx.restore();
    }

    function draw(now) {
      if (destroyed) return;
      const t = (now - start) / 1000;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      ctx.translate(width / 2 + view.tx, height / 2 + view.ty);
      ctx.scale(view.scale, view.scale);
      ctx.translate(-width / 2, -height / 2);

      drawRadarBackdrop(t);
      hitTargets = [];

      if (scene.kind === 'companies') {
        const { cx, cy, hubs } = scene;
        for (const hub of hubs) {
          const isHov = hovered?.label === hub.label;
          const sp = spotState(hub);
          const dim = sp.active && !sp.matched ? 0.18 : 1;
          const ox = hub.x + (isAnimated ? Math.cos(t * 0.7 + hub.phase) * 3 : 0);
          const oy = hub.y + (isAnimated ? Math.sin(t * 0.8 + hub.phase) * 3 : 0);

          ctx.save();
          ctx.strokeStyle = hub.color;
          ctx.globalAlpha = (isHov ? 0.85 : 0.28) * dim;
          ctx.lineWidth = isHov || (sp.active && sp.matched) ? 1.8 : 1;
          ctx.setLineDash([4, 5]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.quadraticCurveTo((cx + ox) / 2, cy, ox, oy);
          ctx.stroke();
          ctx.setLineDash([]);

          for (const d of hub.dots) {
            const ang = d.a + (isAnimated ? t * d.speed : 0);
            const px = ox + Math.cos(ang) * d.dist;
            const py = oy + Math.sin(ang) * d.dist * 0.72;
            ctx.fillStyle = hub.color;
            ctx.globalAlpha = (isHov ? 0.92 : 0.52) * dim;
            ctx.beginPath();
            ctx.arc(px, py, d.size, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.globalAlpha = (isHov ? 0.35 : 0.16) * dim;
          ctx.fillStyle = hub.color;
          ctx.beginPath();
          ctx.arc(ox, oy, hub.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          const suffix = sp.active && sp.count ? ' (' + sp.count + ')' : '';
          const box = pill(ox, oy, hub.label + ' · ' + hub.count + suffix, hub.color, isHov || (sp.active && sp.matched), dim);
          hitTargets.push({ ...box, data: hub });
        }
        drawCore(t, String(rows.length), 'ORBIT HUBS');
      } else if (scene.kind === 'outreach') {
        const { cx, cy, nodes } = scene;
        for (const node of nodes) {
          const isHov = hovered?.index === node.index;
          const sp = spotState(node);
          const dim = sp.active && !sp.matched ? 0.16 : 1;
          const nx = node.x + (isAnimated ? Math.sin(t + node.phase) * 2.2 : 0);
          const ny = node.y + (isAnimated ? Math.cos(t * 0.9 + node.phase) * 2.2 : 0);

          ctx.save();
          ctx.strokeStyle = node.color;
          ctx.globalAlpha = (isHov ? 0.8 : 0.24) * dim;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(nx, ny);
          ctx.stroke();

          if (node.due && dim > 0.5) {
            const pulse = isAnimated ? ((t * 1.4 + node.phase) % 1) : 0.5;
            ctx.globalAlpha = (1 - pulse) * 0.65;
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(nx, ny, node.radius + pulse * 14, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.globalAlpha = dim;
          ctx.fillStyle = node.color;
          ctx.beginPath();
          ctx.arc(nx, ny, isHov ? node.radius + 2.5 : node.radius, 0, Math.PI * 2);
          ctx.fill();
          if (isHov || (sp.active && sp.matched)) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
          ctx.restore();

          hitTargets.push({ x: nx - 12, y: ny - 12, w: 24, h: 24, data: node });
        }
        const dueCount = nodes.filter(n => n.due).length;
        drawCore(t, String(nodes.length), dueCount ? dueCount + ' DUE NOW' : 'OUTREACH');
      } else {
        const { cx, cy, hubs } = scene;
        for (const hub of hubs) {
          const isHov = hovered?.label === hub.label;
          const sp = spotState(hub);
          const dim = sp.active && !sp.matched ? 0.18 : 1;
          const ox = hub.x + (isAnimated ? Math.sin(t * 0.65 + hub.phase) * 3 : 0);
          const oy = hub.y + (isAnimated ? Math.cos(t * 0.55 + hub.phase) * 2.5 : 0);

          ctx.save();
          ctx.strokeStyle = hub.color;
          ctx.globalAlpha = (isHov ? 0.9 : 0.42) * dim;
          ctx.lineWidth = isHov || (sp.active && sp.matched) ? 2 : 1.1;
          ctx.setLineDash([3, 5]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.quadraticCurveTo(ox, cy, ox, oy);
          ctx.stroke();
          ctx.setLineDash([]);

          const pts = [[ox, oy]];
          for (const d of hub.dots) {
            const jx = ox + d.dx + (isAnimated ? Math.sin(t * 1.1 + d.phase) * 1.8 : 0);
            const jy = oy + d.dy + (isAnimated ? Math.cos(t * 0.95 + d.phase) * 1.8 : 0);
            const prev = pts[pts.length - 1];
            ctx.strokeStyle = hub.color;
            ctx.globalAlpha = (isHov ? 0.36 : 0.14) * dim;
            ctx.lineWidth = 0.75;
            ctx.beginPath();
            ctx.moveTo(jx, jy);
            ctx.lineTo(prev[0], prev[1]);
            ctx.stroke();

            ctx.fillStyle = hub.color;
            ctx.globalAlpha = (isHov ? 0.95 : d.alpha) * dim;
            ctx.beginPath();
            ctx.arc(jx, jy, isHov ? d.size * 1.25 : d.size, 0, Math.PI * 2);
            ctx.fill();
            pts.push([jx, jy]);
          }
          ctx.restore();

          const suffix = sp.active && sp.count ? ' (' + sp.count + ')' : '';
          const box = pill(ox, oy, hub.label + ' · ' + hub.count + suffix, hub.color, isHov || (sp.active && sp.matched), dim);
          hitTargets.push({ ...box, data: hub });
        }
        drawCore(t, rows.length.toLocaleString('en-US'), spot ? 'FILTERED' : 'PEOPLE');
      }

      ctx.restore();
      if (isAnimated) raf = requestAnimationFrame(draw);
    }

    function hitAt(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left, sy = clientY - rect.top;
      pointer.x = sx; pointer.y = sy;
      const x = (sx - width / 2 - view.tx) / view.scale + width / 2;
      const y = (sy - height / 2 - view.ty) / view.scale + height / 2;
      for (let i = hitTargets.length - 1; i >= 0; i--) {
        const b = hitTargets[i];
        if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.data;
      }
      return null;
    }

    function updateTooltip(target) {
      if (!target) {
        tip.hidden = true;
        canvas.style.cursor = drag.active ? 'grabbing' : 'grab';
        return;
      }
      canvas.style.cursor = 'pointer';
      const strong = document.createElement('strong');
      const span = document.createElement('span');
      const small = document.createElement('small');
      if (target.kind === 'group') {
        strong.textContent = target.label;
        span.textContent = target.count.toLocaleString('en-US') + ' contacts · ' + target.share + '% share · ' + target.activeMsgs + ' w/ chats';
        small.textContent = 'Click to filter directory';
      } else if (target.kind === 'company') {
        strong.textContent = target.label;
        span.textContent = target.count.toLocaleString('en-US') + ' contacts · ' + target.share + '% share · ' + target.msgs + ' w/ chats';
        small.textContent = 'Click to view team';
      } else {
        const c = target.contact;
        strong.textContent = c.name;
        span.textContent = [c.company || 'Independent', c.status, target.due ? 'Follow-up due' : (c.due || 'No due date')].join(' · ');
        small.textContent = 'Click to open outreach card';
      }
      tip.replaceChildren(strong, span, small);
      tip.hidden = false;
      const left = Math.min(width - 210, Math.max(8, pointer.x + 12));
      const top = Math.max(8, pointer.y - 54);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }

    const onDown = e => {
      if (e.button !== 0) return;
      drag.active = true;
      drag.moved = 0;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
    };
    const onMove = e => {
      if (drag.active) {
        const dx = e.clientX - drag.lastX, dy = e.clientY - drag.lastY;
        drag.moved += Math.hypot(dx, dy);
        drag.lastX = e.clientX;
        drag.lastY = e.clientY;
        if (drag.moved > 3) {
          view.tx = Math.max(-width * 0.45, Math.min(width * 0.45, view.tx + dx));
          view.ty = Math.max(-height * 0.45, Math.min(height * 0.45, view.ty + dy));
          if (!isAnimated) draw(performance.now());
        }
      }
      const target = hitAt(e.clientX, e.clientY);
      const changed = target !== hovered;
      hovered = target;
      updateTooltip(target);
      if (changed && !isAnimated) draw(performance.now());
    };
    const onUp = () => { drag.active = false; };
    const onLeave = () => {
      drag.active = false;
      hovered = null;
      tip.hidden = true;
      canvas.style.cursor = 'grab';
      if (!isAnimated) draw(performance.now());
    };
    const onClick = e => {
      if (drag.moved > 5) return;
      const target = hitAt(e.clientX, e.clientY);
      if (!target) return;
      if (target.kind === 'group') onGroup(target.label);
      else if (target.kind === 'company') onCompany(target.label);
      else if (target.kind === 'outreach') onOutreach(target.index);
    };
    const onWheel = e => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      view.scale = Math.max(0.65, Math.min(2.4, view.scale * factor));
      if (!isAnimated) draw(performance.now());
    };

    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeave);
    canvas.addEventListener('click', onClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    let roRaf = 0;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
      cancelAnimationFrame(roRaf);
      roRaf = requestAnimationFrame(resize);
    }) : null;
    ro?.observe(container);
    resize();

    return {
      setSpotlight(q) {
        spot = String(q || '').trim().toLowerCase();
        if (!isAnimated) draw(performance.now());
        if (!spot) return 0;
        return rows.filter(r => rowMatchesSpot(r, spot)).length;
      },
      zoomBy(factor) {
        view.scale = Math.max(0.65, Math.min(2.4, view.scale * factor));
        if (!isAnimated) draw(performance.now());
      },
      resetView() {
        view.scale = 1; view.tx = 0; view.ty = 0;
        if (!isAnimated) draw(performance.now());
      },
      destroy() {
        destroyed = true;
        cancelAnimationFrame(raf);
        cancelAnimationFrame(roRaf);
        ro?.disconnect();
        canvas.removeEventListener('mousedown', onDown);
        window.removeEventListener('mouseup', onUp);
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('mouseleave', onLeave);
        canvas.removeEventListener('click', onClick);
        canvas.removeEventListener('wheel', onWheel);
      }
    };
  }

  globalThis.NetworkVisual = { mount };
})();
