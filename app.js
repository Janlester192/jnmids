const $ = (s) => document.querySelector(s);
const items = []; // {name, front:File, back:File|null, fName, bName}

$('#base').value = localStorage.getItem('base') || location.origin;
$('#base').oninput = () => { localStorage.setItem('base', $('#base').value); render(); };

// --- Persistence (IndexedDB keeps items + image files across refresh) ---
const dbp = new Promise((res, rej) => {
  const r = indexedDB.open('idqr', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'fName' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => { const db = await dbp; return new Promise((res, rej) => {
  const t = db.transaction('items', mode), s = t.objectStore('items'), q = fn(s);
  t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
const dbPut = (it) => tx('readwrite', (s) => s.put({ ...it, ts: it.ts || Date.now() })).catch(console.error);
const dbDel = (it) => tx('readwrite', (s) => s.delete(it.fName)).catch(console.error);
tx('readonly', (s) => s.getAll()).then((all) => {
  (all || []).sort((a, b) => a.ts - b.ts).forEach((x) => items.push(x));
  render();
}).catch(console.error);
const stem = (n) => n.replace(/\.[^.]+$/, '');
const ext = (n) => (n.match(/\.[^.]+$/) || ['.jpg'])[0].toLowerCase();
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'id';
const rand = () => Math.random().toString(36).slice(2, 6);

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
  };
  input.onchange = () => set(input.files[0]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); set(e.dataTransfer.files[0]); };
}
setupSlot('F'); setupSlot('B');

$('#add').onclick = () => {
  if (!sel.F) return;
  const name = $('#idName').value.trim() || stem(sel.F.name);
  const id = slug(name) + '-' + rand();
  items.push({
    name, front: sel.F, back: sel.B,
    fName: id + '-front' + ext(sel.F.name),
    bName: sel.B ? id + '-back' + ext(sel.B.name) : null,
  });
  dbPut(items[items.length - 1]);
  sel.F = sel.B = null;
  ['F', 'B'].forEach((k) => {
    $('#file' + k).value = ''; $('#prev' + k).hidden = true;
    $('#txt' + k).textContent = k === 'F' ? 'Click or drop front image' : 'Click or drop back image';
  });
  $('#idName').value = ''; $('#add').disabled = true;
  render();
};

function viewUrl(it) {
  const base = $('#base').value.trim().replace(/\/+$/, '');
  const p = (n) => encodeURIComponent('/ids/' + n);
  return `${base}/v/?f=${p(it.fName)}${it.bName ? '&b=' + p(it.bName) : ''}`;
}

// Local preview: uses the files you just picked (works before deploying)
function previewUrl(it) {
  const u = (f) => encodeURIComponent(URL.createObjectURL(f));
  return `${location.origin}/v/?f=${u(it.front)}${it.back ? '&b=' + u(it.back) : ''}`;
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

function modal(title) {
  const ov = document.createElement('div'); ov.className = 'overlay';
  const box = document.createElement('div'); box.className = 'modal';
  const h = document.createElement('h2'); h.textContent = title;
  const x = document.createElement('button'); x.className = 'x'; x.textContent = '\u00d7';
  const close = () => ov.remove();
  x.onclick = close; ov.onmousedown = (e) => { if (e.target === ov) close(); };
  box.append(x, h); ov.append(box); document.body.append(ov);
  return { box, close };
}

function editModal(it) {
  const { box, close } = modal('Edit ID');
  const body = document.createElement('div'); box.append(body);
  const draw = () => {
    body.innerHTML = '';
    const lab = document.createElement('label'); lab.textContent = 'ID name';
    const nm = document.createElement('input'); nm.type = 'text'; nm.value = it.name;
    nm.onchange = () => { if (nm.value.trim()) { it.name = nm.value.trim(); dbPut(it); render(); } };
    lab.append(nm); body.append(lab);
    const row = document.createElement('div'); row.className = 'editrow';
    [['F', 'Front', it.front], ['B', 'Back', it.back]].forEach(([side, label, file]) => {
      const col = document.createElement('div'); col.className = 'editcol';
      const b = document.createElement('b'); b.textContent = label; col.append(b);
      if (file) { const im = new Image(); im.src = URL.createObjectURL(file); col.append(im); }
      else { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No image'; col.append(e); }
      const btn = document.createElement('button'); btn.textContent = file ? 'Change ' + label.toLowerCase() : 'Add ' + label.toLowerCase();
      btn.onclick = () => changeImage(it, side, draw);
      col.append(btn); row.append(col);
    });
    body.append(row);
    const done = document.createElement('button'); done.className = 'primary'; done.textContent = 'Done'; done.onclick = close;
    body.append(done);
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
  const [lf] = mkColor('QR color', 'fg');
  const [lb, bgInput] = mkColor('Background', 'bg');
  const tl = document.createElement('label'); tl.className = 'inline';
  const tr = document.createElement('input'); tr.type = 'checkbox'; tr.checked = it.qr.transparent;
  tr.onchange = () => { it.qr.transparent = tr.checked; redraw(); };
  tl.append(tr, ' Transparent background');
  const presets = document.createElement('div'); presets.className = 'presets';
  [['#000000', '#ffffff'], ['#ffffff', '#000000'], ['#111111', '#d9d9d9'], ['#444444', '#ffffff']].forEach(([f, b]) => {
    const p = document.createElement('button'); p.className = 'preset'; p.style.cssText = `background:${b};color:${f}`; p.textContent = 'QR';
    p.onclick = () => { it.qr.fg = f; it.qr.bg = b; it.qr.transparent = false; tr.checked = false; lf.querySelector('input').value = f; bgInput.value = b; redraw(); };
    presets.append(p);
  });
  const redraw = () => { prev.innerHTML = ''; prev.append(qrCanvas(url, it.qr)); };
  redraw();
  const dl = document.createElement('button'); dl.className = 'primary'; dl.textContent = 'Download QR (PNG)';
  dl.onclick = () => {
    const a = document.createElement('a');
    a.href = qrCanvas(url, it.qr).toDataURL('image/png'); a.download = slug(it.name) + '-qr.png'; a.click();
    dbPut(it); render();
  };
  const save = document.createElement('button'); save.textContent = 'Save & close'; save.className = 'alt2';
  save.onclick = () => { dbPut(it); render(); close(); };
  const bt = document.createElement('div'); bt.className = 'mbtns'; bt.append(dl, save);
  box.append(prev, lf, lb, tl, presets, bt);
}

function saveFile(file, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function changeImage(it, side, onDone) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f || !f.type.startsWith('image/')) return;
    const id = it.fName.replace(/-front\.[^.]+$/, '');
    await dbDel(it);
    if (side === 'F') { it.front = f; it.fName = id + '-front' + ext(f.name); }
    else { it.back = f; it.bName = id + '-back' + ext(f.name); }
    await dbPut(it);
    render(); if (onDone) onDone();
  };
  inp.click();
}

function render() {
  const box = $('#results');
  box.innerHTML = '';
  items.forEach((it, i) => {
    const url = viewUrl(it);
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('h3'); h.textContent = it.name; card.append(h);

    const th = document.createElement('div'); th.className = 'thumbs';
    [it.front, it.back].filter(Boolean).forEach((f) => { const im = new Image(); im.src = URL.createObjectURL(f); th.append(im); });
    card.append(th);

    const canvas = qrCanvas(url, it.qr); card.append(canvas);

    const inp = document.createElement('input'); inp.className = 'link'; inp.readOnly = true; inp.value = url;
    inp.onfocus = () => inp.select(); card.append(inp);

    const files = document.createElement('div'); files.className = 'warn';
    files.innerHTML = 'Save the image' + (it.back ? 's' : '') + ' into <code>ids/</code> as:<br>' +
      [it.fName, it.bName].filter(Boolean).join('<br>');
    card.append(files);

    const btns = document.createElement('div'); btns.className = 'btns';
    const dimg = document.createElement('button'); dimg.textContent = 'Download image' + (it.back ? 's' : '');
    dimg.onclick = () => { saveFile(it.front, it.fName); if (it.back) setTimeout(() => saveFile(it.back, it.bName), 300); };
    const dl = document.createElement('button'); dl.textContent = 'Download QR';
    dl.onclick = () => qrModal(it, url);
    const copy = document.createElement('button'); copy.textContent = 'Copy link'; copy.className = 'alt';
    copy.onclick = () => navigator.clipboard.writeText(url).then(() => (copy.textContent = 'Copied!'));
    const open = document.createElement('a'); open.href = '#'; open.textContent = 'Preview 3D'; open.className = 'alt';
    open.onclick = (e) => { e.preventDefault(); window.open(previewUrl(it), '_blank'); };
    const rm = document.createElement('button'); rm.textContent = 'Remove'; rm.className = 'alt';
    rm.onclick = () => { dbDel(items[i]); items.splice(i, 1); render(); };
    const ed = document.createElement('button'); ed.textContent = 'Edit'; ed.className = 'alt';
    ed.onclick = () => editModal(it);
    btns.append(dimg, dl, copy, open, ed, rm);
    card.append(btns);
    box.append(card);
  });
}
