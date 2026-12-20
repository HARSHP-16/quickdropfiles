function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}

function startCountdown(expiresAt, element) {
  let id;
  const tick = () => {
    const seconds = Math.max(0, Math.ceil((new Date(expiresAt) - Date.now()) / 1000));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    element.textContent = `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    if (seconds <= 0) {
      clearInterval(id);
      location.href = '/expired';
    }
  };
  id = setInterval(tick, 1000);
  tick();
  return id;
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('Clipboard unavailable.');
}

function createSvgIcon(paths, size) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (size) {
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
  }
  paths.forEach(([tag, attrs]) => {
    const node = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    svg.append(node);
  });
  return svg;
}

function createFileTypeIcon(name, contentType) {
  const ext = (name || '').split('.').pop().toLowerCase();
  const type = (contentType || '').toLowerCase();
  if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'heic'].includes(ext)) {
    return createSvgIcon([
      ['rect', { x: 3, y: 3, width: 18, height: 18, rx: 3 }],
      ['circle', { cx: 8.5, cy: 8.5, r: 1.5 }],
      ['path', { d: 'm21 15-5-5L5 21' }],
    ]);
  }
  if (['zip', 'tar', 'gz', 'rar', '7z'].includes(ext) || type.includes('zip') || type.includes('archive')) {
    return createSvgIcon([
      ['rect', { x: 3, y: 4, width: 18, height: 5, rx: 1 }],
      ['path', { d: 'M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9' }],
      ['path', { d: 'M10 13h4' }],
    ]);
  }
  if (type.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv'].includes(ext)) {
    return createSvgIcon([
      ['rect', { x: 2, y: 5, width: 15, height: 14, rx: 2 }],
      ['path', { d: 'm17 10 5-3v10l-5-3z' }],
    ]);
  }
  if (type.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'flac'].includes(ext)) {
    return createSvgIcon([
      ['path', { d: 'M9 18V5l12-2v13' }],
      ['circle', { cx: 6, cy: 18, r: 3 }],
      ['circle', { cx: 18, cy: 16, r: 3 }],
    ]);
  }
  return createSvgIcon([
    ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
    ['path', { d: 'M14 2v6h6' }],
    ['path', { d: 'M8 13h8' }],
    ['path', { d: 'M8 17h5' }],
  ]);
}
