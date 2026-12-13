// 新規登録・基準港の管理・書き出し
const $ = (s, el = document) => el.querySelector(s);
const val = (n, el = main) => $(`[name=${n}]`, el)?.value.trim() || '';
const field = (label, name, attr = '') => `<label>${label}<input name="${name}" ${attr}></label>`;
const ports = () => q('select json from ports').map(r => JSON.parse(r.json));
const putPort = p => db.run('insert or replace into ports values(?,?)', [p.jp, JSON.stringify(p)]);
const latlon = s => { const a = s.split(/[,、\s]+/).map(Number); return a.length === 2 && a[0] > 20 && a[0] < 46 && a[1] > 120 && a[1] < 155 ? a : null; };
const nearest = (lat, lon) => ports().map(p => [Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos(lat * Math.PI / 180)), p.jp]).sort((a, b) => a[0] - b[0])[0]?.[1];
function setup() {
  db.run('create table if not exists ports(name text primary key, json text); create table if not exists places(name text primary key, pos text, port text); create table if not exists photos(id integer primary key, tyoka_date text, place text, image blob, thumb blob); create table if not exists meta(k text primary key)');
  if (!q('select k from meta').length) { PORTS0.forEach(putPort); db.run("insert into meta values('ports')"); }
}
const persist = () => store('readwrite', s => s.put(new Blob([db.export()]), 'backup'));
function exportDb() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([db.export()]));
  a.download = `ラク釣記_${new Date().toLocaleDateString('sv').replace(/-/g, '')}.bak`;
  a.click();
}
function datalist(id, col) {
  return `<datalist id="${id}">${q(`select ${col} v from tyoka where ifnull(${col},'')<>'' group by 1 order by count(*) desc`).map(r => `<option value="${esc(r.v)}">`).join('')}</datalist>`;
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

function addForm() {
  main.innerHTML = `<div class="form">${field('日付', 'date', `type="date" value="${new Date().toLocaleDateString('sv')}"`)}
  ${field('場所', 'place', 'list="l-p"')}${field('座標（緯度, 経度）', 'pos', 'placeholder="33.388, 132.079"')}<button type="button" id="gps">現在地を使う</button>
  <label>潮位の基準港<select name="port">${ports().map(p => `<option>${esc(p.jp)}</option>`).join('')}</select></label>
  ${field('写真（1枚ずつ追加もできます）', 'photo', 'type="file" accept="image/*" multiple style="display:block"')}<div class="thumbs" id="thumbs"></div>
  <div id="fishes">${fish()}</div><button type="button" data-add="fish">＋ 魚種</button>
  <p>天気・気温・風・海水温は、登録時に自動で取得します。</p><button id="reg">登録する</button></div>` +
  [['p','tyoka_location'],['g','gyosyu'],['l','lure'],['s','shikake'],['e','esa'],['7','yobi7'],['8','yobi8'],['9','yobi9']].map(([i, c]) => datalist('l-' + i, c)).join('');
  const port = $('[name=port]'), pos = $('[name=pos]');
  const near = () => { const a = latlon(pos.value); if (a) port.value = nearest(...a); };
  pos.onchange = near;
  $('[name=place]').onchange = () => {
    const name = val('place'), p = q('select * from places where name=?', [name])[0];
    pos.value = p?.pos || '';
    const last = p?.port || q('select tide_location t from tyoka where tyoka_location=? order by tyoka_date desc limit 1', [name])[0]?.t;
    if (last) port.value = last; else near();
  };
  $('#gps').onclick = () => navigator.geolocation.getCurrentPosition(g => { pos.value = `${g.coords.latitude.toFixed(5)}, ${g.coords.longitude.toFixed(5)}`; near(); }, () => alert('現在地を取得できませんでした。位置情報の許可を確認してください。'));
  picked = [];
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
  const date = val('date'), place = val('place'), port = ports().find(p => p.jp === val('port'));
  const blocks = [...main.querySelectorAll('.fish')];
  if (!date || !place || !port || blocks.some(b => !val('time', b))) return alert('日付、場所、基準港、時刻を入力してください。');
  $('#reg').disabled = true;
  try {
    const photos = [];
    for (const p of picked) photos.push([p.bytes, await shrink(new Blob([p.bytes]), 355)]);
    const d = date.replace(/-/g, ''), start = Date.parse(date + 'T00:00:00+09:00');
    const series = TideLib.calcFor(port, ports()).series(start);
    const hours = Array.from({length: 24}, (_, h) => Math.max(-99, Math.round(series[1 + h * 12])));
    const tide = hours.map(v => String(v).padStart(3)).join('');
    const kbn = Moon.TIDE_NAME.ja[Moon.moonInfo(start).key], old = lunar(new Date(start + 43200000));
    const stamp = Date.now().toString(36);
    db.run('begin');
    for (const [i, b] of blocks.entries()) for (const s of b.querySelectorAll('.size')) {
      const t = val('time', b).replace(':', '');
      const row = {tyoka_date: d, tyoka_tm: t, tyoka_location: place, tide_location: port.jp, tide_value: tide, tide_kbn: kbn, yobi5: old, yobi4: String(hours[+t.slice(0,2)]),
        gyosyu: val('gyosyu', b), fish_size: val('size', s), fish_count: +val('count', s) || 0, lure: val('lure', b), shikake: val('shikake', b), esa: val('esa', b),
        yobi7: val('y7', b), yobi8: val('y8', b), yobi9: val('y9', b), memo: val('memo', b), yobi19: stamp + i, rank: 0, yobi20: 'new'};
      db.run(`insert into tyoka(${Object.keys(row)}) values(${Object.keys(row).map(() => '?')})`, Object.values(row));
    }
    if (!q('select seq_no from dairy where tyoka_date=?', [d]).length) db.run('insert into dairy(tyoka_date,tide_value,tide_kbn,yobi5,tide_location) values(?,?,?,?,?)', [d, tide, kbn, old, port.jp]);
    photos.forEach(([a, b]) => db.run('insert into photos(tyoka_date,place,image,thumb) values(?,?,?,?)', [d, place, a, b]));
    db.run('insert or replace into places values(?,?,?)', [place, val('pos'), port.jp]);
    db.run('commit');
    await fillWeather(d).catch(() => alert('登録しました。気象データは取得できなかったので、詳細画面の「気象データを取得」を後で押してください。'));
    await persist();
    location.replace('#' + d);
  } catch (e) { try { db.run('rollback'); } catch {} $('#reg').disabled = false; alert('登録できませんでした：' + e.message); }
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
  const names = q("select distinct tyoka_location n from tyoka where ifnull(tyoka_location,'')<>'' order by 1").map(r => r.n);
  $('.form').insertAdjacentHTML('beforeend', '<hr><b>釣り場ごとの潮位</b>' + names.map((n, i) => {
    const set = q('select port from places where name=?', [n])[0]?.port;
    return `<label>${esc(n)}<select data-place="${i}"><option value="">記録されたまま</option>${list.map(p => `<option ${p.jp === set ? 'selected' : ''}>${esc(p.jp)}</option>`).join('')}</select></label>`;
  }).join(''));
  main.querySelectorAll('[data-place]').forEach(s => s.onchange = async () => {
    const n = names[s.dataset.place], pos = q('select pos from places where name=?', [n])[0]?.pos || '';
    db.run('insert or replace into places values(?,?,?)', [n, pos, s.value]);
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
        const r = fitFromTable(ref, text, val('start'));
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
