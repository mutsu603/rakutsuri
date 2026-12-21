// 新規登録・基準港の管理・書き出し
const $ = (s, el = document) => el.querySelector(s);
const val = (n, el = main) => $(`[name=${n}]`, el)?.value.trim() || '';
const field = (label, name, attr = '') => `<label>${label}<input name="${name}" ${attr}></label>`;
const ports = () => q('select json from ports').map(r => JSON.parse(r.json));
const putPort = p => db.run('insert or replace into ports values(?,?)', [p.jp, JSON.stringify(p)]);
// 34:21 のような度分表記にも対応
const latlon = s => { const a = String(s || '').replace(/：/g, ':').split(/[,、，\s]+/).filter(Boolean).map(x => x.split(/[:°度′'分]/).filter(Boolean).reduce((v, n, i) => v + Number(n) / 60 ** i, 0)); return a.length === 2 && a[0] > 20 && a[0] < 46 && a[1] > 120 && a[1] < 155 ? a : null; };
// chowariの表を、読み取りできる並びに変換する
function toRows(text, start) {
  const L = text.split('\n').map(s => s.trim()), out = [];
  let ym = start, i = 0;
  while (i < L.length) {
    const m = L[i++].match(/^(\d{1,2})月(\d{1,2})日/);
    if (!m) continue;
    if (!ym) { const now = new Date(), gap = +m[1] - 1 - now.getMonth(); ym = `${now.getFullYear() + (gap < -6 ? 1 : gap > 6 ? -1 : 0)}-${m[1].padStart(2, '0')}`; }
    const g = [];
    for (; i < L.length && /^(\d{1,2}:\d{2}|-?\d+cm)$/.test(L[i]); i++) {
      const time = L[i].includes(':');
      if (!g.length || g[g.length - 1].time !== time) g.push({time, v: []});
      g[g.length - 1].v.push(L[i].replace('cm', ''));
    }
    if (g.length < 4) continue;
    const pair = (a, none) => [a[0] ?? none, a[1] ?? none].join(' ');
    out.push(`${m[2]} 月 中 ${pair(g[0].v, '--:--')} ${pair(g[1].v, '---')} ${pair(g[2].v, '--:--')} ${pair(g[3].v, '---')}`);
  }
  return out.length ? {text: out.join('\n'), start: ym} : {text, start};
}
const nearest = (lat, lon) => ports().map(p => [Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos(lat * Math.PI / 180)), p.jp]).sort((a, b) => a[0] - b[0])[0]?.[1];
function setup() {
  db.run('create table if not exists ports(name text primary key, json text); create table if not exists places(name text primary key, pos text, port text); create table if not exists photos(id integer primary key, tyoka_date text, place text, image blob, thumb blob); create table if not exists meta(k text primary key); create table if not exists model(json text); create table if not exists watch(name text primary key); create table if not exists fav(name text primary key)');
  if (!q('select k from meta').length) { PORTS0.forEach(putPort); db.run("insert into meta values('ports')"); }
}
const persist = () => store('readwrite', s => s.put(new Blob([db.export()]), 'backup'));
function exportDb() {
  if (!db || !confirm('データをバックアップしますか？')) return;
  const a = document.createElement('a'), now = new Date();
  a.href = URL.createObjectURL(new Blob([db.export()]));
  a.download = `マイ釣記_バックアップ_${now.toLocaleDateString('sv').replace(/-/g, '')}_${now.toTimeString().slice(0, 5).replace(':', '')}.bak`;
  a.click();
}
function datalist(id, col) {
  const used = `select ${col} v from tyoka where ifnull(${col},'')<>'' group by 1 order by count(*) desc`;
  return `<datalist id="${id}">${[...new Map([...q(used), ...(col === 'tyoka_location' ? q('select name v from places') : [])].map(r => [r.v, r])).values()].map(r => `<option value="${esc(r.v)}">`).join('')}</datalist>`;
}
const sizeRow = () => `<div class="size">${field('サイズ(cm)', 'size', 'inputmode="decimal"')}${field('数', 'count', 'type="number" min="1" value="1"')}</div>`;
const fish = (time = '') => `<fieldset class="fish"><legend>魚の記録</legend>${field('時刻', 'time', `type="time" value="${time}"`)}${field('魚種', 'gyosyu', 'list="l-g"')}<div class="sizes">${sizeRow()}</div><button type="button" data-add="size">＋ サイズ</button>${field('ルアー', 'lure', 'list="l-l"')}${field('仕掛け', 'shikake', 'list="l-s"')}${field('エサ', 'esa', 'list="l-e"')}${field('その他1', 'y7', 'list="l-7"')}${field('その他2', 'y8', 'list="l-8"')}${field('その他3', 'y9', 'list="l-9"')}<label>メモ<textarea name="memo" rows="3"></textarea></label></fieldset>`;

let picked = [];
function showPicked() {
  $('#thumbs').innerHTML = picked.map((p, i) => `<div><img src="${p.url}" alt="選んだ写真"><button type="button" data-flip="${i}">180°回転</button> <button type="button" data-drop="${i}">外す</button></div>`).join('');
}
async function prepare(blob, flip) {
  const bytes = await shrink(blob, 1422, flip);
  return {bytes, url: URL.createObjectURL(new Blob([bytes], {type: 'image/jpeg'}))};
}

let editing = null;
const PHOTO_COLS = ['pic_image', 'blob1', 'blob2', 'blob3'];
function editForm(ids) {
  const rows = ids.map(id => q('select * from tyoka where seq_no=?', [id])[0]).filter(Boolean);
  if (!rows.length) return say('この記録はありません。');
  addForm();
  const r = rows[0], d = r.tyoka_date;
  const date = `${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6)}`, time = `${r.tyoka_tm.slice(0,2)}:${r.tyoka_tm.slice(2)}`;
  const set = (n, v, el = main) => $(`[name=${n}]`, el).value = v ?? '';
  set('date', date); set('place', r.tyoka_location); set('pos', q('select pos from places where name=?', [r.tyoka_location])[0]?.pos);
  const port = $('[name=port]');
  if (![...port.options].some(o => o.value === r.tide_location)) port.add(new Option(r.tide_location));
  port.value = r.tide_location === '推計' ? '@' : r.tide_location;
  const b = $('.fish');
  for (const [n, k] of [['gyosyu','gyosyu'],['lure','lure'],['shikake','shikake'],['esa','esa'],['y7','yobi7'],['y8','yobi8'],['y9','yobi9']]) set(n, r[k], b);
  set('time', time, b); set('memo', rows.map(x => x.memo).find(Boolean), b);
  $('.sizes', b).innerHTML = rows.map(sizeRow).join('');
  b.querySelectorAll('.size').forEach((s, i) => { set('size', rows[i].fish_size, s); set('count', rows[i].fish_count, s); });
  $('[data-add=fish]').hidden = true; $('#reg').textContent = '変更を保存する';
  const old = q('select id, image from photos where tyoka_date=? and place=?', [d, r.tyoka_location]).map(x => ({id: x.id, image: x.image}));
  rows.forEach(x => PHOTO_COLS.forEach(col => { if (x[col]?.length) old.push({seq: x.seq_no, col, image: x[col]}); }));
  editing = {rows, old, date: d, hour: r.tyoka_tm.slice(0, 2)};
  $('#thumbs').insertAdjacentHTML('beforebegin', `<div class="thumbs">${old.map((p, i) => `<div>${img(p.image)}<button type="button" data-old="${i}">削除する</button></div>`).join('')}</div>`);
}

// 編集内容を反映する。戻り値は、気象の取り直しが必要かどうか
function saveEdit(row, sizes, d, place, portChanged) {
  const {rows, old} = editing;
  const moved = d !== editing.date || place !== rows[0].tyoka_location || row.tyoka_tm.slice(0, 2) !== editing.hour;
  if (moved) Object.assign(row, {yobi20: 'new', kion: '', husoku: '', kazamuki: '', kaimen_kiatsu: '', yobi1: '', yobi18: ''});
  const update = (id, o) => db.run(`update tyoka set ${Object.keys(o).map(k => k + '=?')} where seq_no=?`, [...Object.values(o), id]);
  for (const p of old.filter(p => p.drop)) {
    if (p.id) db.run('delete from photos where id=?', [p.id]);
    else update(p.seq, p.col === 'pic_image' ? {pic_image: null, pic_image_sub: null} : {[p.col]: null});
  }
  sizes.forEach((s, j) => {
    let id = rows[j]?.seq_no;
    if (!id) {
      const copy = {...rows[0]};
      for (const k of Object.keys(copy)) if (k === 'seq_no' || /^(pic_|chart_|blob)/.test(k)) delete copy[k];
      db.run(`insert into tyoka(${Object.keys(copy)}) values(${Object.keys(copy).map(() => '?')})`, Object.values(copy));
      id = q('select last_insert_rowid() id')[0].id;
    }
    update(id, {...row, ...s, memo: j ? '' : row.memo});
  });
  for (const x of rows.slice(sizes.length)) {
    // サイズの行を減らしても、写真は残す
    old.filter(p => p.seq === x.seq_no && !p.drop).forEach(p => db.run('insert into photos(tyoka_date,place,image,thumb) values(?,?,?,?)', [d, place, p.image, p.col === 'pic_image' && x.pic_image_sub || p.image]));
    db.run('delete from tyoka where seq_no=?', [x.seq_no]);
  }
  const from = [editing.date, rows[0].tyoka_location];
  if (!q('select seq_no from tyoka where tyoka_date=? and tyoka_location=?', from).length) db.run('update photos set tyoka_date=?, place=? where tyoka_date=? and place=?', [d, place, ...from]);
  return moved;
}

function addForm() {
  main.innerHTML = `<div class="form">${field('日付', 'date', `type="date" value="${new Date().toLocaleDateString('sv')}"`)}
  ${field('場所', 'place', 'list="l-p"')}${field('座標（緯度, 経度）', 'pos', 'placeholder="33.388, 132.079"')}<button type="button" id="gps">現在地を使う</button>
  <label>潮位の基準港<select name="port">${getModel() ? '<option value="@">この釣り場の推計（モデル）</option>' : ''}${ports().map(p => `<option>${esc(p.jp)}</option>`).join('')}</select></label>
  ${field('写真（1枚ずつ追加もできます）', 'photo', 'type="file" accept="image/*" multiple style="display:block"')}<div class="thumbs" id="thumbs"></div>
  <div id="fishes">${fish()}</div><button type="button" data-add="fish">＋ 魚種</button>
  <p>天気・気温・風・海水温は、登録時に自動で取得します。</p><button id="reg">登録する</button></div>` +
  [['p','tyoka_location'],['g','gyosyu'],['l','lure'],['s','shikake'],['e','esa'],['7','yobi7'],['8','yobi8'],['9','yobi9']].map(([i, c]) => datalist('l-' + i, c)).join('');
  const port = $('[name=port]'), pos = $('[name=pos]');
  const near = () => { const a = latlon(pos.value); if (a) port.value = modelPort(a) ? '@' : nearest(...a); };
  pos.onchange = () => { pos.dataset.auto = ''; near(); };
  $('[name=place]').onchange = () => {
    const name = val('place'), p = q('select * from places where name=?', [name])[0];
    // 手入力した座標は消さない
    if (p?.pos) { pos.value = p.pos; pos.dataset.auto = '1'; } else if (pos.dataset.auto) { pos.value = ''; pos.dataset.auto = ''; }
    const last = q('select tide_location t from tyoka where tyoka_location=? order by tyoka_date desc limit 1', [name])[0]?.t;
    if (p?.port) port.value = p.port; else if (modelPort(latlon(pos.value))) port.value = '@'; else if (last && last !== '推計') port.value = last; else near();
  };
  if (!getModel()) port.parentElement.insertAdjacentHTML('afterend', '<p>※潮汐モデルが未読み込みです。推計を使うには「基準港・釣り場」で読み込んでください。</p>');
  $('#gps').onclick = () => navigator.geolocation.getCurrentPosition(g => { pos.value = `${g.coords.latitude.toFixed(5)}, ${g.coords.longitude.toFixed(5)}`; near(); }, () => alert('現在地を取得できませんでした。位置情報の許可を確認してください。'));
  picked = []; editing = null;
  $('[name=photo]').onchange = async e => {
    const files = [...e.target.files]; e.target.value = ''; $('#reg').disabled = true;
    try { for (const file of files) { picked.push(await prepare(file)); showPicked(); } }
    catch { alert('読み込めない写真がありました。'); }
    $('#reg').disabled = false;
  };
  $('#reg').onclick = register;
}
// 縦向きの写真は横向きに回転する
async function shrink(file, max, flip) {
  const b = await createImageBitmap(file), turn = b.height > b.width;
  const k = Math.min(1, max / Math.max(b.width, b.height)), w = b.width * k, h = b.height * k;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = turn ? h : w; c.height = turn ? w : h;
  x.translate(c.width / 2, c.height / 2);
  x.rotate((turn ? -Math.PI / 2 : 0) + (flip ? Math.PI : 0));
  x.drawImage(b, -w / 2, -h / 2, w, h);
  return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .85))).arrayBuffer());
}
function lunar(date) {
  const p = new Intl.DateTimeFormat('en-u-ca-chinese', {month: 'numeric', day: 'numeric', timeZone: 'Asia/Tokyo'}).formatToParts(date);
  const n = t => String(parseInt(p.find(x => x.type === t).value, 10)).padStart(2, '0');
  return String(date.getFullYear()) + n('month') + n('day');
}
async function register() {
  const date = val('date'), place = val('place'), port = val('port') === '@' ? modelPort(latlon(val('pos'))) : ports().find(p => p.jp === val('port'));
  const first = editing?.rows[0];
  const keepTide = first && date.replace(/-/g, '') === editing.date && val('port') === first.tide_location;
  const blocks = [...main.querySelectorAll('.fish')];
  if (val('port') === '@' && !port && !keepTide) return alert('推計には座標（愛媛周辺）が必要です。');
  if (!date || !place || (!port && !keepTide) || blocks.some(b => !val('time', b))) return alert('日付、場所、基準港、時刻を入力してください。');
  $('#reg').disabled = true;
  try {
    const photos = [];
    for (const p of picked) photos.push([p.bytes, await shrink(new Blob([p.bytes]), 355)]);
    const d = date.replace(/-/g, ''), start = Date.parse(date + 'T00:00:00+09:00');
    let tide, kbn, old, hours;
    if (keepTide) { tide = first.tide_value; kbn = first.tide_kbn; old = first.yobi5; hours = Array.from({length: 24}, (_, h) => parseInt(tide.substr(h * 3, 3), 10)); }
    else {
      const series = TideLib.calcFor(port, ports()).series(start);
      hours = Array.from({length: 24}, (_, h) => Math.max(-99, Math.round(series[1 + h * 12])));
      tide = hours.map(v => String(v).padStart(3)).join('');
      kbn = Moon.TIDE_NAME.ja[Moon.moonInfo(start).key]; old = lunar(new Date(start + 43200000));
    }
    const stamp = Date.now().toString(36);
    db.run('begin');
    let refetch = !editing;
    for (const [i, b] of blocks.entries()) {
      const t = val('time', b).replace(':', '');
      const row = {tyoka_date: d, tyoka_tm: t, tyoka_location: place, tide_location: val('port') === '@' ? '推計' : val('port'), tide_value: tide, tide_kbn: kbn, yobi5: old, yobi4: String(hours[+t.slice(0,2)]),
        gyosyu: val('gyosyu', b), lure: val('lure', b), shikake: val('shikake', b), esa: val('esa', b),
        yobi7: val('y7', b), yobi8: val('y8', b), yobi9: val('y9', b), memo: val('memo', b), yobi19: first?.yobi19 || stamp + i};
      const sizes = [...b.querySelectorAll('.size')].map(s => ({fish_size: val('size', s), fish_count: +val('count', s) || 0}));
      if (editing) refetch = saveEdit(row, sizes, d, place, !keepTide);
      else sizes.forEach((s, j) => {
        const o = {...row, ...s, memo: j ? '' : row.memo, rank: 0, yobi20: 'new'};
        db.run(`insert into tyoka(${Object.keys(o)}) values(${Object.keys(o).map(() => '?')})`, Object.values(o));
      });
    }
    if (!q('select seq_no from dairy where tyoka_date=?', [d]).length) db.run('insert into dairy(tyoka_date,tide_value,tide_kbn,yobi5,tide_location) values(?,?,?,?,?)', [d, tide, kbn, old, val('port') === '@' ? '推計' : val('port')]);
    photos.forEach(([a, b]) => db.run('insert into photos(tyoka_date,place,image,thumb) values(?,?,?,?)', [d, place, a, b]));
    const saved = q('select pos, port from places where name=?', [place])[0];
    db.run('insert or replace into places values(?,?,?)', [place, val('pos') || saved?.pos || '', keepTide ? saved?.port || '' : val('port')]);
    db.run('commit');
    if (refetch) await fillWeather(d).catch(() => alert('登録しました。気象データは取得できなかったので、詳細画面の「気象データを取得」を後で押してください。'));
    await persist();
    location.replace('#' + d);
  } catch (e) { try { db.run('rollback'); } catch {} $('#reg').disabled = false; alert('保存できませんでした：' + e.message); }
}

function portPage() {
  const list = ports();
  main.innerHTML = `<div class="form">${list.map((p, i) => `<p>${esc(p.jp)}${p.sub ? `（補正港・基準 ${esc(list.find(x => x.id === p.sub.of)?.jp)}）` : p.approx ? '（推定）' : ''} <button data-port="${i}">削除</button></p>`).join('')}<hr>
  <label>追加する方法<select id="kind"><option value="sub">補正港（1か月分の潮位表）</option><option value="full">基準港（気象庁の分潮一覧表）</option><option value="four">基準港（主要4分潮から推定）</option></select></label>
  ${field('地点名', 'name')}${field('座標（緯度, 経度）', 'pos')}
  <div data-k="sub four"><label>基準にする港<select name="ref">${list.filter(p => !p.sub && !p.approx).map(p => `<option>${esc(p.jp)}</option>`).join('')}</select></label></div>
  <div data-k="full four">${field('平均水面の高さ Z0 (cm)', 'z0', 'inputmode="decimal"')}</div>
  <div data-k="four">${['M2','S2','K1','O1'].map(k => field(k + '（振幅, 遅角）', k)).join('')}</div>
  <div data-k="sub">${field('表の最初の日の年月（表題と違う場合だけ）', 'start', 'type="month"')}${field('潮位表のテキストファイル', 'table', 'type="file" accept=".txt,text/plain" style="display:block"')}</div>
  <div data-k="sub full"><label>表の貼り付け<textarea name="text" rows="6"></textarea></label></div>
  <button id="addport">追加する</button></div>`;
  const names = q("select tyoka_location n from tyoka where ifnull(tyoka_location,'')<>'' union select name from places order by 1").map(r => r.n);
  $('.form').insertAdjacentHTML('beforeend', `<hr><b>潮汐モデル（${getModel() ? '読み込み済み' : '未読み込み'}）</b>${field('tide_model.json を選ぶ', 'model', 'type="file" accept=".json" style="display:block"')}<hr><b>釣り場ごとの潮位</b>` + names.map((n, i) => {
    const p = q('select pos, port from places where name=?', [n])[0];
    return `<fieldset data-place="${i}"><legend>${esc(n)}</legend><label class="pick"><input type="checkbox" data-watch="${i}" ${q('select name from watch where name=?', [n]).length ? 'checked' : ''}>T-REX3に入れる</label><label class="pick"><input type="checkbox" data-fav="${i}" ${q('select name from fav where name=?', [n]).length ? 'checked' : ''}>お気に入り（5件まで）</label>${q('select seq_no from tyoka where tyoka_location=?', [n]).length ? '' : `<button data-delspot="${esc(n)}">この釣り場を削除</button>`}${field('座標（緯度, 経度）', 'ppos', `value="${esc(p?.pos)}"`)}<select><option value="">記録されたまま</option><option value="@" ${p?.port === '@' ? 'selected' : ''}>この釣り場の推計（モデル）</option>${list.map(x => `<option ${x.jp === p?.port ? 'selected' : ''}>${esc(x.jp)}</option>`).join('')}</select></fieldset>`;
  }).join(''));
  $('[name=model]').onchange = async e => {
    try {
      const text = await e.target.files[0].text();
      if (!JSON.parse(text).cells?.length) throw 0;
      db.run('delete from model'); db.run('insert into model values(?)', [text]); modelData = undefined;
      await persist(); portPage(); alert('潮汐モデルを読み込みました。');
    } catch { alert('潮汐モデルのファイルを読めませんでした。'); }
  };
  main.querySelectorAll('[data-place]').forEach(box => box.onchange = async e => {
    const n = names[box.dataset.place];
    if (e.target.dataset.fav !== undefined) {
      if (e.target.checked && q('select name from fav').length >= 5) { e.target.checked = false; return alert('お気に入りは5件までです。'); }
      db.run(e.target.checked ? 'insert or ignore into fav values(?)' : 'delete from fav where name=?', [n]);
      if (e.target.checked) {
        db.run('insert or ignore into watch values(?)', [n]); $('[data-watch]', box).checked = true;
        db.run("insert or ignore into places values(?,?,'')", [n, val('ppos', box)]);
        if (!latlon(val('ppos', box))) alert('T-REX3で使うには、この釣り場の座標を入力してください。');
      }
      return persist();
    }
    if (e.target.dataset.watch !== undefined) {
      if (!e.target.checked) { db.run('delete from fav where name=?', [n]); $('[data-fav]', box).checked = false; }
      db.run(e.target.checked ? 'insert or ignore into watch values(?)' : 'delete from watch where name=?', [n]);
      db.run("insert or ignore into places values(?,?,'')", [n, val('ppos', box)]);
      if (e.target.checked && !latlon(val('ppos', box))) alert('T-REX3で使うには、この釣り場の座標を入力してください。');
      return persist();
    }
    const sel = $('select', box), pos = val('ppos', box);
    if (e.target !== sel && modelPort(latlon(pos))) sel.value = '@';
    if (sel.value === '@' && !modelPort(latlon(pos))) { alert('推計には、潮汐モデルの読み込みと、愛媛周辺の座標が必要です。'); sel.value = ''; }
    db.run('insert or replace into places values(?,?,?)', [n, pos, sel.value]);
    await persist();
  });
  const kind = $('#kind');
  (kind.onchange = () => main.querySelectorAll('[data-k]').forEach(e => e.hidden = !e.dataset.k.includes(kind.value)))();
  $('#addport').onclick = async () => {
    try {
      const name = val('name'), a = latlon(val('pos'));
      if (!name || !a) throw Error('地点名と座標を入力してください。');
      if (list.some(p => p.jp === name)) throw Error('同じ名前の港があります。削除してから追加してください。');
      let text = val('text');
      const file = $('[name=table]').files[0];
      if (file && kind.value === 'sub') { const buf = await file.arrayBuffer(); try { text = new TextDecoder('utf-8', {fatal: true}).decode(buf); } catch { text = new TextDecoder('shift_jis').decode(buf); } }
      const p = {id: 'p' + Date.now(), jp: name, name, lat: a[0], lon: a[1], z0: +val('z0'), cons: {}};
      const ref = list.find(x => x.jp === val('ref'));
      let note = '';
      if (kind.value === 'sub') {
        const t = toRows(text, val('start'));
        const r = fitFromTable(ref, t.text, t.start);
        Object.assign(p, {z0: r.z0, approx: true, sub: {of: ref.id, dt: r.dt, ratio: r.ratio}}); note = r.note;
      } else {
        if (!val('z0')) throw Error('Z0を入力してください。');
        if (kind.value === 'full') {
          const m = text.match(/経度\s*(\d+)度\s*(\d+)分\s*(\d+)秒/);
          if (m) p.lon = +m[1] + m[2] / 60 + m[3] / 3600;
          for (const line of text.split('\n')) { const c = line.match(/^\s*(\S+?)(?:\s*\([^)]*\))?\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*$/); if (c && MAP[c[1]]) p.cons[MAP[c[1]]] = {amp: +c[3], lag: +c[4]}; }
        } else {
          for (const k of ['M2','S2','K1','O1']) { const [amp, lag] = val(k).split(/[,、\s]+/).map(Number); if (amp > 0 && lag >= 0) p.cons[k] = {amp, lag}; }
        }
        if (['M2','S2','K1','O1'].some(k => !p.cons[k])) throw Error('主要な4分潮を読み取れません。');
        if (kind.value === 'four') {
          for (const [k, b] of Object.entries(INFER_FROM)) if (ref.cons[k]) p.cons[k] = {amp: ref.cons[k].amp / ref.cons[b].amp * p.cons[b].amp, lag: (p.cons[b].lag + ref.cons[k].lag - ref.cons[b].lag + 360) % 360};
          for (const k of COPY_KEYS) p.cons[k] = ref.cons[k];
          p.approx = true;
        }
      }
      putPort(p); await persist(); alert('追加しました。' + note); portPage();
    } catch (e) { alert(e.message); }
  };
}
addEventListener('click', async e => {
  const t = e.target.dataset;
  if (t.add === 'size') e.target.previousElementSibling.insertAdjacentHTML('beforeend', sizeRow());
  if (t.add === 'fish') $('#fishes').insertAdjacentHTML('beforeend', fish([...main.querySelectorAll('[name=time]')].pop()?.value));
  if (t.old !== undefined) { editing.old[t.old].drop = true; e.target.parentElement.hidden = true; }
  if (t.edit) location.hash = 'edit=' + t.edit;
  if (t.drop !== undefined) { picked.splice(t.drop, 1); showPicked(); }
  if (t.flip !== undefined) { picked[t.flip] = await prepare(new Blob([picked[t.flip].bytes]), true); showPicked(); }
  if (t.wx) { try { await fillWeather(t.wx); await persist(); render(); } catch { alert('取得できませんでした。通信状態を確認してください。'); } }
  if (t.port !== undefined) {
    const list = ports(), p = list[t.port];
    if (list.some(x => x.sub?.of === p.id)) return alert('この港を基準にした補正港があるため、削除できません。');
    if (!confirm(p.jp + 'を削除しますか？')) return;
    db.run('delete from ports where name=?', [p.jp]); await persist(); portPage();
  }
  if (t.del && confirm('この記録を削除しますか？')) { t.del.split(',').forEach(n => db.run('delete from tyoka where seq_no=?', [+n])); db.run('delete from photos where not exists(select 1 from tyoka t where t.tyoka_date=photos.tyoka_date and t.tyoka_location=photos.place)'); await persist(); render(); }
});
