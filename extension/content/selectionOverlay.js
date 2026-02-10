(() => {
  if (typeof window.__bigbrotherSelectRegion === 'function') {
    return;
  }

  const MIN_SELECTION_PX = 12;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  window.__bigbrotherSelectRegion = () => new Promise((resolve) => {
    const existing = document.getElementById('bigbrother-selection-overlay');
    if (existing) {
      resolve({ok: false, reason: 'busy'});
      return;
    }

    const overlay = document.createElement('div');
    overlay.id = 'bigbrother-selection-overlay';
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.background = 'rgba(12, 18, 28, 0.12)';
    overlay.style.cursor = 'crosshair';
    overlay.style.zIndex = '2147483647';
    overlay.style.userSelect = 'none';

    const tip = document.createElement('div');
    tip.textContent = 'BigBrother selection: drag to select, Enter confirm, Esc cancel';
    tip.style.position = 'fixed';
    tip.style.top = '12px';
    tip.style.left = '50%';
    tip.style.transform = 'translateX(-50%)';
    tip.style.padding = '6px 10px';
    tip.style.font = '12px/1.2 -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif';
    tip.style.color = '#ffffff';
    tip.style.background = 'rgba(17, 24, 39, 0.9)';
    tip.style.borderRadius = '999px';
    tip.style.pointerEvents = 'none';

    const box = document.createElement('div');
    box.style.position = 'fixed';
    box.style.border = '2px dashed #2f8fff';
    box.style.background = 'rgba(47, 143, 255, 0.18)';
    box.style.pointerEvents = 'none';
    box.style.display = 'none';

    overlay.appendChild(box);
    overlay.appendChild(tip);
    document.documentElement.appendChild(overlay);

    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let currentRect = null;

    const cleanup = () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur, true);
      overlay.removeEventListener('mousedown', onMouseDown, true);
      overlay.removeEventListener('mousemove', onMouseMove, true);
      overlay.removeEventListener('mouseup', onMouseUp, true);
      overlay.remove();
    };

    const finish = (result) => {
      cleanup();
      resolve(result);
    };

    const updateBox = (rect) => {
      box.style.display = 'block';
      box.style.left = `${rect.x}px`;
      box.style.top = `${rect.y}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
    };

    const buildRect = (x1, y1, x2, y2) => {
      const vx = Math.min(x1, x2);
      const vy = Math.min(y1, y2);
      const vw = Math.abs(x2 - x1);
      const vh = Math.abs(y2 - y1);
      return {x: vx, y: vy, width: vw, height: vh};
    };

    const confirmSelection = () => {
      if (!currentRect) {
        finish({ok: false, reason: 'cancelled'});
        return;
      }
      if (currentRect.width < MIN_SELECTION_PX || currentRect.height < MIN_SELECTION_PX) {
        finish({ok: false, reason: 'too_small'});
        return;
      }
      finish({
        ok: true,
        x: Math.round(currentRect.x),
        y: Math.round(currentRect.y),
        width: Math.round(currentRect.width),
        height: Math.round(currentRect.height),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight
      });
    };

    const onMouseDown = (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      isDragging = true;
      startX = clamp(event.clientX, 0, window.innerWidth);
      startY = clamp(event.clientY, 0, window.innerHeight);
      currentRect = {x: startX, y: startY, width: 0, height: 0};
      updateBox(currentRect);
    };

    const onMouseMove = (event) => {
      if (!isDragging) {
        return;
      }
      event.preventDefault();
      const currentX = clamp(event.clientX, 0, window.innerWidth);
      const currentY = clamp(event.clientY, 0, window.innerHeight);
      currentRect = buildRect(startX, startY, currentX, currentY);
      updateBox(currentRect);
    };

    const onMouseUp = (event) => {
      if (!isDragging || event.button !== 0) {
        return;
      }
      event.preventDefault();
      isDragging = false;
      confirmSelection();
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish({ok: false, reason: 'cancelled'});
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        confirmSelection();
      }
    };

    const onBlur = () => {
      finish({ok: false, reason: 'cancelled'});
    };

    overlay.addEventListener('mousedown', onMouseDown, true);
    overlay.addEventListener('mousemove', onMouseMove, true);
    overlay.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur, true);
  });
})();
