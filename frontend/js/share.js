const app = document.querySelector('#share-app');
const token = encodeURIComponent(location.pathname.split('/').filter(Boolean).pop());

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function setStatus(status, message, tone = 'ok') {
  status.dataset.tone = tone;
  status.textContent = message;
}

async function apiResponse(path, method = 'GET') {
  let response;
  try {
    response = await fetch(API_BASE_URL + path, { method });
  } catch {
    throw new Error('Connection lost. Check your connection and try again.');
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.error || 'The request failed. Please try again.');
  }
  return response;
}

function action(label, work, status, extraClass = '') {
  const button = element('button', label, `button${extraClass ? ` ${extraClass}` : ''}`);
  button.type = 'button';
  button.onclick = async () => {
    button.disabled = true;
    setStatus(status, 'Working…', 'ok');
    try {
      await work(button);
    } catch (err) {
      setStatus(status, err.message, 'error');
      button.disabled = false;
    }
  };
  return button;
}

function oneTimeNotice(message) {
  const notice = element('div', undefined, 'one-time-warning');
  notice.append(
    createSvgIcon([
      ['path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }],
      ['path', { d: 'm9 12 2 2 4-4' }],
    ]),
    element('span', message)
  );
  return notice;
}

function fileExtension(name) {
  if (!name || !name.includes('.')) return '';
  const ext = name.split('.').pop().trim();
  return ext && ext.length <= 8 ? ext.toUpperCase() : '';
}

function renderText(share, status) {
  const once = share.delete_after_download;
  const content = element('div', share.text_content || '', 'text-content');
  content.hidden = once;
  if (once) {
    app.append(oneTimeNotice('Opening this page keeps the text hidden. Choosing Reveal and copy closes the link immediately.'));
  }
  let resetTimer;
  const copy = action(once ? 'Reveal and copy' : 'Copy text', async button => {
    if (content.hidden) {
      const response = await apiResponse('/api/consume/' + token, 'POST');
      content.textContent = (await response.json()).text_content;
      content.hidden = false;
      button.textContent = 'Copy text again';
    }
    try {
      await copyText(content.textContent);
    } catch {
      throw new Error('Clipboard unavailable. Select the visible text and copy it manually.');
    }
    setStatus(status, once ? 'Copied. This link is now closed.' : 'Copied to clipboard.', 'ok');
    if (!once) {
      button.textContent = 'Copied!';
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { button.textContent = 'Copy text'; }, 2000);
      await apiResponse('/api/consume/' + token, 'POST').catch(() => {});
    }
    button.disabled = false;
  }, status, 'button-block');
  app.append(content, copy);
}

function renderFiles(share, status) {
  const once = share.delete_after_download;
  const bundled = once && share.files.length > 1;
  if (once) {
    app.append(oneTimeNotice(bundled
      ? 'One download is available. All files are included in one ZIP. Starting the download closes this link.'
      : 'One download is available. Starting the download closes this link.'));
  }

  function download(label, path, name, extraClass = '') {
    return action(label, async button => {
      const response = await apiResponse(path, 'POST');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus(status, once ? 'Download started. This link is now closed.' : 'Download started.', 'ok');
      button.disabled = once;
    }, status, extraClass);
  }

  const group = element('div', undefined, 'file-group');
  for (const file of share.files) {
    const row = element('div', undefined, 'file');
    const icon = element('div', undefined, 'file-icon');
    icon.append(createFileTypeIcon(file.name, file.content_type));

    const info = element('div', undefined, 'file-info');
    const nameEl = element('div', file.name, 'file-name');
    nameEl.title = file.name;
    const meta = element('div', undefined, 'file-meta');
    meta.append(element('span', formatBytes(file.size)));
    const ext = fileExtension(file.name);
    if (ext) meta.append(element('span', ext, 'ext-badge'));
    info.append(nameEl, meta);

    row.append(icon, info);
    if (!bundled) row.append(download('Download', file.download_url, file.name));
    group.append(row);
  }
  app.append(group);

  if (share.files.length > 1) {
    const wrap = element('div', undefined, 'bundle-wrap');
    const zipBtn = download('Download all as ZIP', '/api/download/' + token + '/all', 'QuickDrop.zip', 'button-block');
    wrap.append(zipBtn);
    app.append(wrap);
  }
}

async function load() {
  const status = element('p', '', 'status-banner');
  status.setAttribute('role', 'status');
  try {
    const response = await apiResponse('/api/share/' + token);
    const share = await response.json();
    const heading = element('div', undefined, 'share-head');
    const time = element('b', '');
    const timer = element('div', undefined, 'timer');
    const timerLabel = element('span', 'Expires in ');
    timerLabel.append(time);
    timer.append(
      createSvgIcon([
        ['circle', { cx: 12, cy: 12, r: 9 }],
        ['path', { d: 'M12 7v5l3 2' }],
      ]),
      timerLabel
    );
    heading.append(
      element('h1', share.share_type === 'text' ? 'Shared text' : 'Your files are ready'),
      timer
    );
    app.replaceChildren(heading);
    startCountdown(share.expires_at, time);
    if (share.share_type === 'text') renderText(share, status);
    else renderFiles(share, status);
  } catch (err) {
    const icon = element('div', undefined, 'check warn');
    icon.setAttribute('aria-hidden', 'true');
    icon.append(createSvgIcon([
      ['circle', { cx: 12, cy: 12, r: 9 }],
      ['path', { d: 'M12 8v5' }],
      ['path', { d: 'M12 16h.01' }],
    ]));
    const badge = element('div', 'Share unavailable', 'eyebrow eyebrow-warn');
    const heading = element('h1', 'Couldn’t open this share');
    const note = element('p', err.message, 'note');
    const actions = element('div', undefined, 'actions');
    const home = element('a', 'Create a new share →', 'button');
    home.href = '/';
    const open = element('a', 'Open another code', 'secondary');
    open.href = '/open';
    actions.append(home, open);
    app.classList.add('center');
    app.replaceChildren(icon, badge, heading, note, actions);
    return;
  }
  const another = element('a', 'Create another share', 'secondary');
  another.href = '/';
  const actions = element('div', undefined, 'actions');
  actions.append(another);
  app.append(status, actions);
}
load();
