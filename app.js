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

function qrCanvas(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount(), px = 8, quiet = 4;
  const c = document.createElement('canvas');
  c.width = c.height = (n + quiet * 2) * px;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++)
    if (qr.isDark(r, k)) x.fillRect((k + quiet) * px, (r + quiet) * px, px, px);
  return c;
}

function saveFile(file, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function changeImage(it, side) {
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
    render();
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

    const canvas = qrCanvas(url); card.append(canvas);

    const inp = document.createElement('input'); inp.className = 'link'; inp.readOnly = true; inp.value = url;
    inp.onfocus = () => inp.select(); card.append(inp);

    const files = document.createElement('div'); files.className = 'warn';
    files.innerHTML = 'Save the image' + (it.back ? 's' : '') + ' into <code>ids/</code> as:<br>' +
      [it.fName, it.bName].filter(Boolean).join('<br>');
    card.append(files);

    const btns = document.createElement('div'); btns.className = 'btns';
    const dimg = document.createElement('button'); dimg.textContent = 'Download image' + (it.back ? 's' : '');
    dimg.onclick = () => { saveFile(it.front, it.fName); if (it.back) setTimeout(() => saveFile(it.back, it.bName), 300); };
    const dl = document.createElement('a'); dl.textContent = 'Download QR';
    dl.href = canvas.toDataURL('image/png'); dl.download = slug(it.name) + '-qr.png';
    const copy = document.createElement('button'); copy.textContent = 'Copy link'; copy.className = 'alt';
    copy.onclick = () => navigator.clipboard.writeText(url).then(() => (copy.textContent = 'Copied!'));
    const open = document.createElement('a'); open.href = '#'; open.textContent = 'Preview 3D'; open.className = 'alt';
    open.onclick = (e) => { e.preventDefault(); window.open(previewUrl(it), '_blank'); };
    const rm = document.createElement('button'); rm.textContent = 'Remove'; rm.className = 'alt';
    rm.onclick = () => { dbDel(items[i]); items.splice(i, 1); render(); };
    const chF = document.createElement('button'); chF.textContent = 'Change front'; chF.className = 'alt';
    chF.onclick = () => changeImage(it, 'F');
    const chB = document.createElement('button'); chB.textContent = it.back ? 'Change back' : 'Add back'; chB.className = 'alt';
    chB.onclick = () => changeImage(it, 'B');
    const rn = document.createElement('button'); rn.textContent = 'Rename'; rn.className = 'alt';
    rn.onclick = () => { const n = prompt('ID name', it.name); if (n && n.trim()) { it.name = n.trim(); dbPut(it); render(); } };
    btns.append(dimg, dl, copy, open, chF, chB, rn, rm);
    card.append(btns);
    box.append(card);
  });
}
