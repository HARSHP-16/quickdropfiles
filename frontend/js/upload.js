const fileForm = document.querySelector('#file-form');
const textForm = document.querySelector('#text-form');
const filesInput = document.querySelector('#files');
const dropzone = document.querySelector('#dropzone');
const list = document.querySelector('#file-list');
const fileSummary = document.querySelector('#file-summary');
const fileSummaryText = document.querySelector('#file-summary-text');
const clearFilesBtn = document.querySelector('#clear-files');
const textInput = document.querySelector('#text');
const textCounter = document.querySelector('#text-counter');
const error = document.querySelector('#error');
const MAX_FILES = 5;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;
let chosen = [];

// The hosted homepage and API run separately. Wake the API while the visitor picks a file.
if (API_BASE_URL && new URL(API_BASE_URL, location.href).origin !== location.origin) {
  fetch(`${API_BASE_URL}/`, {
    method: 'HEAD',
    mode: 'no-cors',
    credentials: 'omit',
    cache: 'no-store',
  }).catch(() => {}); // Uploads proceed independently if the warm-up request fails.
}

function renderFiles() {
  list.replaceChildren();
  const totalBytes = chosen.reduce((sum, file) => sum + file.size, 0);
  fileSummary.classList.toggle('hidden', chosen.length === 0);
  if (chosen.length) {
    fileSummaryText.textContent = `${chosen.length} of ${MAX_FILES} ${chosen.length === 1 ? 'file' : 'files'} selected · ${formatBytes(totalBytes)} total`;
  }
  chosen.forEach((file, index) => {
    const item = document.createElement('li');
    const icon = document.createElement('span');
    const name = document.createElement('span');
    const size = document.createElement('span');
    const remove = document.createElement('button');
    icon.className = 'file-chip-icon';
    icon.append(createFileTypeIcon(file.name, file.type));
    name.className = 'file-name-selected';
    name.textContent = file.name;
    name.title = file.name;
    size.className = 'file-size-selected';
    size.textContent = formatBytes(file.size);
    remove.className = 'remove-file';
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove ${file.name}`);
    remove.addEventListener('click', () => {
      chosen.splice(index, 1);
      filesInput.value = '';
      error.textContent = '';
      renderFiles();
    });
    item.append(icon, name, size, remove);
    list.append(item);
  });
}

function pick(files) {
  const incoming = [...files];
  if (!incoming.length) return;
  if (incoming.some(file => file.size > MAX_FILE_BYTES)) {
    error.textContent = 'Each file must be 100 MB or smaller.';
    filesInput.value = '';
    return;
  }
  const existingKeys = new Set(chosen.map(f => `${f.name}:${f.size}:${f.lastModified}`));
  const merged = [...chosen];
  for (const file of incoming) {
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    if (!existingKeys.has(key)) {
      merged.push(file);
      existingKeys.add(key);
    }
  }
  if (merged.length > MAX_FILES) {
    error.textContent = `Choose up to ${MAX_FILES} files.`;
    filesInput.value = '';
    return;
  }
  error.textContent = '';
  chosen = merged;
  filesInput.value = '';
  renderFiles();
}

clearFilesBtn.addEventListener('click', () => {
  chosen = [];
  filesInput.value = '';
  error.textContent = '';
  renderFiles();
});

dropzone.addEventListener('click', () => filesInput.click());
dropzone.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    filesInput.click();
  }
});
filesInput.addEventListener('change', event => pick(event.target.files));
['dragenter', 'dragover'].forEach(name => dropzone.addEventListener(name, event => { event.preventDefault(); dropzone.classList.add('drag'); }));
['dragleave', 'drop'].forEach(name => dropzone.addEventListener(name, event => { event.preventDefault(); dropzone.classList.remove('drag'); }));
dropzone.addEventListener('drop', event => pick(event.dataTransfer.files));

function updateTextCounter() {
  const value = textInput.value;
  const bytes = new Blob([value]).size;
  textCounter.textContent = bytes > 1024
    ? `${value.length.toLocaleString()} chars · ${formatBytes(bytes)} / 1 MB`
    : `${value.length.toLocaleString()} ${value.length === 1 ? 'char' : 'chars'} · max 1 MB`;
  textCounter.style.color = bytes > MAX_TEXT_BYTES ? 'var(--danger)' : '';
}
textInput.addEventListener('input', updateTextCounter);

document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(item => {
    const active = item === tab;
    item.classList.toggle('active', active);
    item.setAttribute('aria-selected', String(active));
  });
  fileForm.classList.toggle('hidden', tab.dataset.mode !== 'files');
  textForm.classList.toggle('hidden', tab.dataset.mode !== 'text');
  error.textContent = '';
}));

async function request(url, options) {
  const targetUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
  const res = await fetch(targetUrl, options);
  let data;
  try { data = await res.json(); } catch { throw new Error('The server returned an unexpected response. Please try again.'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

function attachTemporaryCopy(button, value, defaultLabel, copiedLabel, errorMessage) {
  let resetId;
  button.onclick = async () => {
    try {
      await copyText(value);
      button.textContent = copiedLabel;
      clearTimeout(resetId);
      resetId = setTimeout(() => { button.textContent = defaultLabel; }, 2000);
    } catch {
      error.textContent = errorMessage;
    }
  };
}

function setupDeleteConfirmation(deleteButton, actionsWrap, onConfirm) {
  deleteButton.onclick = () => {
    const bar = document.createElement('div');
    bar.className = 'confirm-bar';
    const prompt = document.createElement('span');
    prompt.textContent = 'Delete this share?';
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'button danger-solid';
    confirmBtn.textContent = 'Confirm delete';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'secondary';
    cancelBtn.textContent = 'Cancel';

    deleteButton.hidden = true;
    bar.append(prompt, confirmBtn, cancelBtn);
    actionsWrap.append(bar);
    confirmBtn.focus();

    cancelBtn.onclick = () => {
      bar.remove();
      deleteButton.hidden = false;
      deleteButton.focus();
    };
    confirmBtn.onclick = async () => {
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
      confirmBtn.textContent = 'Deleting…';
      try {
        await onConfirm();
      } catch (err) {
        error.textContent = err.message;
        bar.remove();
        deleteButton.hidden = false;
        deleteButton.focus();
      }
    };
  };
}

function showResult(data) {
  fileForm.classList.add('hidden');
  textForm.classList.add('hidden');
  document.querySelector('.tabs').classList.add('hidden');
  const result = document.querySelector('#result');
  result.classList.remove('hidden');

  const url = data.url.startsWith('http') ? data.url : `${location.origin}${data.url}`;
  const qrImg = document.querySelector('#qr');
  const qrCaption = document.querySelector('#qr-caption');
  qrImg.onerror = () => {
    qrImg.hidden = true;
    qrCaption.textContent = 'QR code unavailable — use the code or link below.';
  };
  qrImg.src = `${API_BASE_URL}/api/qr/${data.token}`;

  document.querySelector('#code').textContent = data.code;
  document.querySelector('#share-url').value = url;

  const oneTimeBadge = document.querySelector('#one-time-badge');
  if (oneTimeBadge) {
    oneTimeBadge.classList.toggle('hidden', !data.delete_after_download);
    if (data.delete_after_download) {
      oneTimeBadge.textContent = data.share_type === 'text' ? 'One-time text' : 'Delete each file after download';
    }
  }

  const timer = startCountdown(data.expires_at, document.querySelector('#countdown'));

  attachTemporaryCopy(
    document.querySelector('#copy-link'),
    url,
    'Copy link',
    'Copied!',
    'Could not copy the link. Select it above to copy it manually.'
  );
  attachTemporaryCopy(
    document.querySelector('#copy-code'),
    data.code,
    'Copy code',
    'Copied!',
    'Could not copy the code. Select it to copy it manually.'
  );

  setupDeleteConfirmation(
    document.querySelector('#delete-share'),
    document.querySelector('#result-actions'),
    async () => {
      const res = await fetch(`${API_BASE_URL}/api/share/${data.token}`, {
        method: 'DELETE',
        headers: { 'X-Delete-Secret': data.delete_secret },
      });
      if (!res.ok && res.status !== 410) {
        throw new Error('Could not delete the share. Please try again.');
      }
      clearInterval(timer);
      error.textContent = '';

      const icon = document.createElement('div');
      icon.className = 'check closed';
      icon.setAttribute('aria-hidden', 'true');
      icon.append(createSvgIcon([['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]]));
      const heading = document.createElement('h2');
      heading.textContent = 'Share closed';
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = 'The link and code are no longer active.';
      const actions = document.createElement('div');
      actions.className = 'actions';
      const again = document.createElement('a');
      again.className = 'button';
      again.href = '/';
      again.textContent = 'Create another share →';
      actions.append(again);
      const closed = document.createElement('div');
      closed.className = 'result-closed';
      closed.append(icon, heading, note, actions);
      result.replaceChildren(closed);
    }
  );
}

async function submit(form, work) {
  error.textContent = '';
  const button = form.querySelector('button[type=submit]');
  button.disabled = true;
  button.textContent = 'Creating…';
  const tabs = document.querySelector('.tabs');
  tabs.inert = true;
  form.inert = true;
  try {
    showResult(await work());
  } catch (e) {
    error.textContent = e.message;
    button.disabled = false;
    button.textContent = 'Create secure share →';
  } finally {
    tabs.inert = false;
    form.inert = false;
  }
}

function uploadFiles(body) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const transfer = document.querySelector('#transfer');
    const progress = document.querySelector('#progress');
    const state = document.querySelector('#upload-state');
    const cancel = document.querySelector('#cancel-upload');
    xhr.open('POST', `${API_BASE_URL}/api/upload`);
    xhr.responseType = 'json';
    progress.removeAttribute('value');
    state.textContent = 'Uploading…';
    cancel.disabled = false;
    cancel.onclick = () => xhr.abort();
    xhr.upload.onprogress = event => {
      if (!event.lengthComputable) return;
      progress.value = Math.round(100 * event.loaded / event.total);
      state.textContent = `Uploading · ${progress.value}%`;
    };
    xhr.upload.onload = () => {
      state.textContent = 'Preparing your share…';
      cancel.disabled = true;
    };
    xhr.onload = () => {
      if (xhr.status === 201 && xhr.response?.token) resolve(xhr.response);
      else reject(new Error(xhr.response?.error || 'Upload failed. Please try again.'));
    };
    xhr.onerror = () => reject(new Error('Connection lost. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('Upload cancelled. Your files are still selected.'));
    xhr.onloadend = () => { transfer.hidden = true; cancel.onclick = null; };
    transfer.hidden = false;
    xhr.send(body);
  });
}

fileForm.addEventListener('submit', event => {
  event.preventDefault();
  submit(fileForm, () => {
    if (!chosen.length) throw new Error('Choose at least one file.');
    const body = new FormData();
    chosen.forEach(file => body.append('files', file));
    body.append('delete_after_download', document.querySelector('#file-delete').checked);
    body.append('expires_in', document.querySelector('#file-expiry').value);
    return uploadFiles(body);
  });
});

textForm.addEventListener('submit', event => {
  event.preventDefault();
  submit(textForm, () => request('/api/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      expires_in: document.querySelector('#text-expiry').value,
      content: textInput.value,
      delete_after_download: document.querySelector('#text-delete').checked,
    }),
  }));
});

function initCustomSelect(select) {
  if (!select) return;
  const labelId = select.getAttribute('aria-labelledby');
  const labelEl = labelId ? document.getElementById(labelId) : null;
  const options = [...select.options];
  const wrapper = document.createElement('div');
  wrapper.className = 'custom-select';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'custom-select-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (labelId) {
    trigger.id = `${select.id}-trigger`;
    trigger.setAttribute('aria-labelledby', `${labelId} ${trigger.id}`);
  }

  const clockIcon = createSvgIcon([
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['path', { d: 'M12 7v5l3 2' }],
  ]);
  clockIcon.classList.add('custom-select-icon');

  const valueEl = document.createElement('span');
  valueEl.className = 'custom-select-value';

  const chevron = createSvgIcon([['path', { d: 'm6 9 6 6 6-6' }]]);
  chevron.classList.add('custom-select-chevron');

  trigger.append(clockIcon, valueEl, chevron);

  const menu = document.createElement('ul');
  menu.className = 'custom-select-menu';
  menu.setAttribute('role', 'listbox');
  if (labelId) menu.setAttribute('aria-labelledby', labelId);
  menu.hidden = true;

  let activeIndex = Math.max(0, select.selectedIndex);
  const items = options.map((opt, idx) => {
    const li = document.createElement('li');
    li.className = 'custom-select-option';
    li.setAttribute('role', 'option');
    li.dataset.value = opt.value;
    li.id = `${select.id}-opt-${idx}`;
    const text = document.createElement('span');
    text.textContent = opt.textContent;
    const check = createSvgIcon([['path', { d: 'M20 6 9 17l-5-5' }]]);
    check.classList.add('custom-select-check');
    li.append(text, check);
    li.addEventListener('click', () => choose(idx));
    li.addEventListener('mousemove', () => setActive(idx));
    menu.append(li);
    return li;
  });

  function sync() {
    const idx = Math.max(0, select.selectedIndex);
    valueEl.textContent = options[idx].textContent;
    items.forEach((li, i) => li.setAttribute('aria-selected', String(i === idx)));
  }

  function setActive(idx) {
    activeIndex = (idx + items.length) % items.length;
    items.forEach((li, i) => li.classList.toggle('is-active', i === activeIndex));
  }

  function openMenu() {
    document.querySelectorAll('.custom-select.open').forEach(el => {
      if (el !== wrapper) el._close?.();
    });
    menu.hidden = false;
    const expiryBox = wrapper.closest('.expiry') || trigger;
    const rect = expiryBox.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const needed = menu.scrollHeight + 14;
    wrapper.classList.toggle('open-up', spaceBelow < needed && rect.top > spaceBelow);
    // Flush layout before adding .open so the fade/slide transition runs cleanly.
    void menu.offsetWidth;
    wrapper.classList.add('open');
    trigger.setAttribute('aria-expanded', 'true');
    setActive(Math.max(0, select.selectedIndex));
  }

  function closeMenu(returnFocus = false) {
    if (!wrapper.classList.contains('open')) return;
    wrapper.classList.remove('open', 'open-up');
    trigger.setAttribute('aria-expanded', 'false');
    items.forEach(li => li.classList.remove('is-active'));
    setTimeout(() => {
      if (!wrapper.classList.contains('open')) menu.hidden = true;
    }, 150);
    if (returnFocus) trigger.focus();
  }

  function choose(idx) {
    select.selectedIndex = idx;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    sync();
    closeMenu(true);
  }

  wrapper._close = () => closeMenu(false);

  trigger.addEventListener('click', () => {
    if (wrapper.classList.contains('open')) closeMenu(false);
    else openMenu();
  });

  trigger.addEventListener('keydown', event => {
    const isOpen = wrapper.classList.contains('open');
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!isOpen) openMenu();
      else setActive(activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) openMenu();
      else setActive(activeIndex - 1);
    } else if (event.key === 'Home' && isOpen) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End' && isOpen) {
      event.preventDefault();
      setActive(items.length - 1);
    } else if ((event.key === 'Enter' || event.key === ' ') && isOpen) {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === 'Tab' && isOpen) {
      closeMenu(false);
    }
  });

  if (labelEl) {
    labelEl.addEventListener('click', () => {
      trigger.focus();
      if (!wrapper.classList.contains('open')) openMenu();
    });
  }

  document.addEventListener('click', event => {
    if (!wrapper.contains(event.target) && event.target !== labelEl) closeMenu(false);
  });

  select.addEventListener('change', sync);
  select.hidden = true;
  select.after(wrapper);
  wrapper.append(trigger, menu);
  sync();
}

initCustomSelect(document.querySelector('#file-expiry'));
initCustomSelect(document.querySelector('#text-expiry'));
