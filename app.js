import { upload } from 'https://esm.sh/@vercel/blob@1/client';

const $ = (s) => document.querySelector(s);
let items = []; // {id, name, front:url, back:url|null, qr:{fg,bg,transparent}, ts}
let pw = localStorage.getItem('adminPw') || '';

$('#base').value = localStorage.getItem('base') || location.origin;
$('#base').oninput = () => { localStorage.setItem('base', $('#base').value); render(); };

const stem = (n) => n.replace(/\.[^.]+$/, '');
const ext = (n) => (n.match(/\.[^.]+$/) || ['.jpg'])[0].toLowerCase().replace(/[^.a-z0-9]/g, '');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'id';
const rand = (n = 6) => Math.random().toString(36).slice(2, 2 + n).padEnd(n, '0');
const newId = () => (rand(8) + rand(8)).slice(0, 12);

/* ---------- server API ---------- */
async function api(method, path = '', body) {
  const r = await fetch('/api/ids' + path, {
    method,
    headers: { 'content-type': 'application/json', 'x-admin-password': pw },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch {}
  if (r.status === 401) { const e = new Error('Unauthorized'); e.code = 401; throw e; }
  if (!r.ok) throw new Error((data && data.error) || 'Request failed (' + r.status + ')');
  return data;
}

async function uploadImage(id, file) {
  const name = `ids/${id}/${rand(8)}${ext(file.name)}`;
  const blob = await upload(name, file, {
    access: 'public',
    handleUploadUrl: '/api/upload',
    clientPayload: pw,
    contentType: file.type,
  });
  return blob.url;
}

function status(msg, bad) {
  const s = $('#status');
  s.textContent = msg || '';
  s.className = 'status' + (bad ? ' bad' : '');
}

const STORAGE_LIMIT_MB = 10240; // 10 GB
async function refreshStorage() {
  try {
    const { bytes, count } = await api('GET', '?stats=1');
    const usedMB = bytes / (1024 * 1024);
    const leftMB = Math.max(0, STORAGE_LIMIT_MB - usedMB);
    const pct = Math.min(100, (usedMB / STORAGE_LIMIT_MB) * 100);
    $('#storageTxt').textContent = `Blob storage: ${usedMB.toFixed(2)} MB used · ${leftMB.toFixed(2)} MB left of 10 GB (${count} files)`;
    $('#storagePct').textContent = `${pct.toFixed(2)}%`;
    $('#storageFill').style.width = `${pct}%`;
    $('#storage').hidden = false;
  } catch {}
}

/* ---------- modal helper ---------- */
function modal(title, opts = {}) {
  const ov = document.createElement('div'); ov.className = 'overlay';
  const box = document.createElement('div'); box.className = 'modal';
  const h = document.createElement('h2'); h.textContent = title;
  const close = () => ov.remove();
  box.append(h);
  if (!opts.locked) {
    const x = document.createElement('button'); x.className = 'x'; x.textContent = '\u00d7'; x.onclick = close;
    ov.onmousedown = (e) => { if (e.target === ov) close(); };
    box.append(x);
  }
  ov.append(box); document.body.append(ov);
  return { box, close };
}

/* ---------- login ---------- */
function login(msg) {
  return new Promise((resolve) => {
    const { box, close } = modal('Admin login', { locked: true });
    const p = document.createElement('p'); p.className = 'help'; p.textContent = msg || 'Enter the admin password to manage IDs.';
    const inp = document.createElement('input'); inp.type = 'password'; inp.className = 'pwin'; inp.placeholder = 'Password'; inp.autofocus = true;
    const btn = document.createElement('button'); btn.className = 'primary'; btn.textContent = 'Log in';
    const go = () => { if (!inp.value) return; pw = inp.value; localStorage.setItem('adminPw', pw); close(); resolve(); };
    btn.onclick = go; inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    box.append(p, inp, btn);
    setTimeout(() => inp.focus(), 50);
  });
}

async function load() {
  while (true) {
    if (!pw) await login();
    try {
      status('Loading IDs\u2026');
      items = await api('GET');
      status('');
      render();
      refreshStorage();
      return;
    } catch (e) {
      if (e.code === 401) { pw = ''; localStorage.removeItem('adminPw'); await login('Wrong password. Try again.'); continue; }
      status(e.message, true);
      return;
    }
  }
}

/* ---------- OCR auto-fill ---------- */
function parseIdText(text, side) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const phoneRe = /(\+?\d[\d\s().-]{6,}\d)/;
  const cleanPhone = (s) => {
    if (!s) return '';
    // fix common OCR confusions only when adjacent to digits
    const norm = s.replace(/(?<=\d)[Oo](?=\d)|[Oo](?=\d{2})/g, '0').replace(/(?<=\d)[Il](?=\d)/g, '1');
    const m = norm.match(phoneRe);
    if (!m) return '';
    const digits = m[1].replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return '';
    let out = m[1].replace(/\s+/g, ' ').trim();
    if (/^63\d{9,10}/.test(digits) && !out.startsWith('+')) out = '+' + out;
    return out;
  };

  let phone = '', emergencyName = '', emergencyPhone = '', name = '';

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/emergency|please contact/i.test(ln)) {
      for (let j = i + 1; j < Math.min(i + 5, lines.length); j++) {
        const sub = lines[j];
        if (/emergency|please contact|in case/i.test(sub)) continue;
        const p = cleanPhone(sub);
        if (p) { if (!emergencyPhone) emergencyPhone = p; break; }
        if (!emergencyName && /[a-z]{2,}/i.test(sub) && !/\d{3,}/.test(sub)) {
          emergencyName = sub.replace(/^[^a-z]+|[^a-z.]+$/gi, '').trim();
        }
      }
    } else if (/contact\s*(no|num|number)?|mobile|phone|cell/i.test(ln)) {
      const same = cleanPhone(ln);
      if (same && same !== emergencyPhone) phone = same;
      else if (i + 1 < lines.length) {
        const nxt = cleanPhone(lines[i + 1]);
        if (nxt && nxt !== emergencyPhone) phone = nxt;
      }
    }
  }

  if (!phone) {
    for (const ln of lines) {
      const p = cleanPhone(ln);
      if (p && p !== emergencyPhone) { phone = p; break; }
    }
  }

  if (side === 'F') {
    const skip = /surveying|services|terra|verde|republic|department|office|id\s*no|address|email|contact|emergency|valid|signature|engineer|surveyor/i;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (skip.test(ln) || /\d/.test(ln)) continue;
      const words = ln.replace(/[^a-z.\-\s]/gi, ' ').trim().split(/\s+/).filter(Boolean);
      if (words.length >= 2 && words.length <= 5 && words.every((w) => w.length >= 1)) {
        name = ln.replace(/\s+/g, ' ').trim();
        if (i + 1 < lines.length && /engineer|surveyor|staff|manager|director|id\s*no/i.test(lines[i + 1])) break;
      }
    }
  }

  return { name, phone, emergencyName, emergencyPhone };
}

async function loadImgForOcr(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    let objUrl = null;
    if (src instanceof Blob) { objUrl = URL.createObjectURL(src); im.src = objUrl; }
    else { im.crossOrigin = 'anonymous'; im.src = src + (src.includes('?') ? '&' : '?') + 'ocr=1'; }
    im.onload = () => { if (objUrl) URL.revokeObjectURL(objUrl); resolve(im); };
    im.onerror = (e) => { if (objUrl) URL.revokeObjectURL(objUrl); reject(e); };
  });
}

async function recognizeId(src, side) {
  const im = await loadImgForOcr(src);
  const scale = Math.max(1, Math.min(3, 1800 / (im.width || 1000)));
  const w = Math.round(im.width * scale), h = Math.round(im.height * scale);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0, w, h);

  const r1 = await Tesseract.recognize(c, 'eng');
  const info1 = parseIdText(r1.data.text || '', side);
  if (side === 'F' || info1.phone) return info1;

  // Pass 2: isolate bright white text on dark gray background (common on ID backs)
  const imgData = x.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = lum >= 180 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  x.putImageData(imgData, 0, 0);
  const r2 = await Tesseract.recognize(c, 'eng');
  const info2 = parseIdText(r2.data.text || '', side);
  return {
    name: info1.name || info2.name,
    phone: info2.phone || info1.phone,
  };
}

let ocrQueue = Promise.resolve();
function scanSlot(file, side) {
  if (typeof Tesseract === 'undefined') return;
  ocrQueue = ocrQueue.then(async () => {
    try {
      status('Reading ID ' + (side === 'F' ? 'front' : 'back') + ' text\u2026');
      const info = await recognizeId(file, side);
      if (info.name && !$('#idName').value.trim()) $('#idName').value = info.name;
      if (info.phone && !$('#idPhone').value.trim()) $('#idPhone').value = info.phone;
      status('');
    } catch {
      status('');
    }
  });
}

/* ---------- add form ---------- */
const sel = { F: null, B: null };
function setupSlot(k) {
  const drop = $('#drop' + k), input = $('#file' + k);
  const set = (f) => {
    if (!f || !f.type.startsWith('image/')) return;
    sel[k] = f;
    const p = $('#prev' + k);
    p.src = URL.createObjectURL(f); p.hidden = false;
    $('#txt' + k).textContent = f.name;
    $('#add').disabled = !sel.F;
    scanSlot(f, k);
  };
  input.onchange = () => set(input.files[0]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); set(e.dataTransfer.files[0]); };
}
setupSlot('F'); setupSlot('B');

$('#add').onclick = async () => {
  if (!sel.F) return;
  const btn = $('#add'); btn.disabled = true;
  const name = $('#idName').value.trim() || stem(sel.F.name);
  const phone = $('#idPhone').value.trim();
  const id = newId();
  try {
    status('Uploading images\u2026');
    const front = await uploadImage(id, sel.F);
    const back = sel.B ? await uploadImage(id, sel.B) : null;
    const meta = await api('POST', '', { id, name, phone, front, back, qr: { fg: '#000000', bg: '#ffffff', transparent: false } });
    items.push(meta);
    sel.F = sel.B = null;
    ['F', 'B'].forEach((k) => {
      $('#file' + k).value = ''; $('#prev' + k).hidden = true;
      $('#txt' + k).textContent = k === 'F' ? 'Click or drop front image' : 'Click or drop back image';
    });
    $('#idName').value = '';
    $('#idPhone').value = '';
    status('');
    render();
    refreshStorage();
  } catch (e) {
    if (e.code === 401 || /Unauthorized/i.test(e.message)) { pw = ''; localStorage.removeItem('adminPw'); await login('Wrong password. Try again.'); }
    status('Upload failed: ' + e.message, true);
    btn.disabled = false;
    return;
  }
  btn.disabled = true;
};

/* ---------- QR ---------- */
function viewUrl(it) {
  const base = $('#base').value.trim().replace(/\/+$/, '');
  return `${base}/v/?id=${it.id}`;
}

function qrCanvas(text, o) {
  o = Object.assign({ fg: '#000000', bg: '#ffffff', transparent: false }, o || {});
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount(), px = 8, quiet = 4;
  const c = document.createElement('canvas');
  c.width = c.height = (n + quiet * 2) * px;
  const x = c.getContext('2d');
  if (!o.transparent) { x.fillStyle = o.bg; x.fillRect(0, 0, c.width, c.height); }
  x.fillStyle = o.fg;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++)
    if (qr.isDark(r, k)) x.fillRect((k + quiet) * px, (r + quiet) * px, px, px);
  c.className = o.transparent ? 'checker' : '';
  return c;
}

async function save(it) {
  const meta = await api('POST', '', {
    id: it.id,
    name: it.name,
    phone: it.phone || '',
    front: it.front,
    back: it.back,
    qr: it.qr,
  });
  Object.assign(it, meta);
}

async function changeImage(it, side, onDone) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f || !f.type.startsWith('image/')) return;
    try {
      status('Uploading image\u2026');
      const url = await uploadImage(it.id, f);
      if (side === 'F') it.front = url; else it.back = url;
      await save(it);
      status('');
      refreshStorage();
    } catch (e) { status('Upload failed: ' + e.message, true); }
    render(); if (onDone) onDone();
  };
  inp.click();
}

function editModal(it) {
  const { box, close } = modal('Edit ID');
  const body = document.createElement('div'); box.append(body);
  const draw = () => {
    body.innerHTML = '';
    const lab = document.createElement('label'); lab.textContent = 'ID name';
    const nm = document.createElement('input'); nm.type = 'text'; nm.value = it.name;
    nm.onchange = async () => { if (nm.value.trim()) { it.name = nm.value.trim(); try { await save(it); } catch (e) { status(e.message, true); } render(); } };
    lab.append(nm); body.append(lab);
    const inputs = { name: nm };
    const mkField = (labelText, key, placeholder) => {
      const l = document.createElement('label'); l.textContent = labelText;
      const inp = document.createElement('input'); inp.type = key.includes('Phone') ? 'tel' : 'text';
      inp.value = it[key] || ''; inp.placeholder = placeholder;
      inp.oninput = () => { it[key] = inp.value.trim(); };
      inputs[key] = inp;
      l.append(inp); body.append(l);
    };
    mkField('Personal phone number', 'phone', 'e.g. +63 917 123 4567');
    const row = document.createElement('div'); row.className = 'editrow';
    [['F', 'Front', it.front], ['B', 'Back', it.back]].forEach(([side, label, src]) => {
      const col = document.createElement('div'); col.className = 'editcol';
      const b = document.createElement('b'); b.textContent = label; col.append(b);
      if (src) { const im = new Image(); im.src = src; col.append(im); }
      else { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No image'; col.append(e); }
      const btn = document.createElement('button'); btn.textContent = src ? 'Change ' + label.toLowerCase() : 'Add ' + label.toLowerCase();
      btn.onclick = () => changeImage(it, side, draw);
      col.append(btn); row.append(col);
    });
    body.append(row);
    const mbtns = document.createElement('div'); mbtns.className = 'mbtns';
    const scanBtn = document.createElement('button'); scanBtn.className = 'alt2'; scanBtn.textContent = 'Scan ID text (auto-fill)';
    scanBtn.onclick = async () => {
      if (typeof Tesseract === 'undefined') return;
      scanBtn.disabled = true; scanBtn.textContent = 'Scanning ID\u2026';
      try {
        let found = false;
        for (const [src, side] of [[it.front, 'F'], [it.back, 'B']]) {
          if (!src) continue;
          const info = await recognizeId(src, side);
          if (info.phone && !it.phone) { it.phone = info.phone; found = true; }
        }
        await save(it);
        render();
        draw();
        if (!found && !it.phone) {
          status('Could not detect a personal phone number — please type it in.', true);
        }
      } catch (e) {
        status('Scan failed: ' + e.message, true);
        scanBtn.disabled = false; scanBtn.textContent = 'Scan ID text (auto-fill)';
      }
    };
    const done = document.createElement('button'); done.className = 'primary'; done.textContent = 'Done';
    done.onclick = async () => {
      if (inputs.name.value.trim()) it.name = inputs.name.value.trim();
      it.phone = inputs.phone.value.trim();
      done.disabled = true; done.textContent = 'Saving\u2026';
      try { await save(it); render(); close(); }
      catch (e) { status(e.message, true); done.disabled = false; done.textContent = 'Done'; }
    };
    mbtns.append(done, scanBtn);
    body.append(mbtns);
  };
  draw();
}

function qrModal(it, url) {
  const { box, close } = modal('Customize QR');
  it.qr = Object.assign({ fg: '#000000', bg: '#ffffff', transparent: false }, it.qr);
  const prev = document.createElement('div'); prev.className = 'qrprev';
  const mkColor = (label, key) => {
    const l = document.createElement('label'); l.className = 'inline'; l.append(label + ' ');
    const i = document.createElement('input'); i.type = 'color'; i.value = it.qr[key];
    i.oninput = () => { it.qr[key] = i.value; if (key === 'bg') { tr.checked = false; it.qr.transparent = false; } redraw(); };
    l.append(i); return [l, i];
  };
  const [lf, fgInput] = mkColor('QR color', 'fg');
  const [lb, bgInput] = mkColor('Background', 'bg');
  const tl = document.createElement('label'); tl.className = 'inline';
  const tr = document.createElement('input'); tr.type = 'checkbox'; tr.checked = it.qr.transparent;
  tr.onchange = () => { it.qr.transparent = tr.checked; redraw(); };
  tl.append(tr, ' Transparent background');
  const presets = document.createElement('div'); presets.className = 'presets';
  [['#000000', '#ffffff'], ['#ffffff', '#000000'], ['#111111', '#d9d9d9'], ['#444444', '#ffffff']].forEach(([f, b]) => {
    const p = document.createElement('button'); p.className = 'preset'; p.style.cssText = `background:${b};color:${f}`; p.textContent = 'QR';
    p.onclick = () => { it.qr.fg = f; it.qr.bg = b; it.qr.transparent = false; tr.checked = false; fgInput.value = f; bgInput.value = b; redraw(); };
    presets.append(p);
  });
  const redraw = () => { prev.innerHTML = ''; prev.append(qrCanvas(url, it.qr)); };
  redraw();
  const persist = async () => { try { await save(it); } catch (e) { status(e.message, true); } render(); };
  const dl = document.createElement('button'); dl.className = 'primary'; dl.textContent = 'Download QR (PNG)';
  dl.onclick = () => {
    const a = document.createElement('a');
    a.href = qrCanvas(url, it.qr).toDataURL('image/png'); a.download = slug(it.name) + '-qr.png'; a.click();
    persist();
  };
  const sv = document.createElement('button'); sv.textContent = 'Save & close'; sv.className = 'alt2';
  sv.onclick = async () => { await persist(); close(); };
  const bt = document.createElement('div'); bt.className = 'mbtns'; bt.append(dl, sv);
  box.append(prev, lf, lb, tl, presets, bt);
}

/* ---------- list ---------- */
function render() {
  const box = $('#results');
  box.innerHTML = '';
  items.forEach((it) => {
    const url = viewUrl(it);
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('h3'); h.textContent = it.name; card.append(h);

    const th = document.createElement('div'); th.className = 'thumbs';
    [it.front, it.back].filter(Boolean).forEach((u) => { const im = new Image(); im.src = u; th.append(im); });
    card.append(th);

    const canvas = qrCanvas(url, it.qr); card.append(canvas);

    const inp = document.createElement('input'); inp.className = 'link'; inp.readOnly = true; inp.value = url;
    inp.onfocus = () => inp.select(); card.append(inp);

    const btns = document.createElement('div'); btns.className = 'btns';
    const dl = document.createElement('button'); dl.textContent = 'Download QR';
    dl.onclick = () => qrModal(it, url);
    const copy = document.createElement('button'); copy.textContent = 'Copy link'; copy.className = 'alt';
    copy.onclick = () => navigator.clipboard.writeText(url).then(() => (copy.textContent = 'Copied!'));
    const open = document.createElement('a'); open.href = `${location.origin}/v/?id=${it.id}`; open.target = '_blank'; open.textContent = 'Preview 3D'; open.className = 'alt';
    const ed = document.createElement('button'); ed.textContent = 'Edit'; ed.className = 'alt';
    ed.onclick = () => editModal(it);
    const rm = document.createElement('button'); rm.textContent = 'Remove'; rm.className = 'alt';
    rm.onclick = async () => {
      if (!confirm('Remove "' + it.name + '"? Its QR link will stop working.')) return;
      try { await api('DELETE', '?id=' + it.id); items = items.filter((x) => x.id !== it.id); render(); refreshStorage(); }
      catch (e) { status(e.message, true); }
    };
    btns.append(dl, copy, open, ed, rm);
    card.append(btns);
    box.append(card);
  });
}

load();
