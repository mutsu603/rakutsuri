// T-REX3への反映（Google Apps Script 経由）。URLと合言葉はこの端末だけに保存する
const cfg = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };

function trexData(full = true) {
  const all = ports().filter(p => p.id !== 'model'), out = full ? [...all] : [], places = [], skipped = [];
  const rows = q('select p.name, p.pos, p.port, f.name fav from places p join watch w on w.name=p.name left join fav f on f.name=p.name order by (select count(*) from tyoka t where t.tyoka_location=p.name) desc');
  for (const r of rows) {
    const at = latlon(r.pos);
    if (!at) { skipped.push(r.name); continue; }
    const place = {name: r.name, lat: at[0], lon: at[1], fav: !!r.fav};
    if (r.port === '@') {
      const m = modelPort(at), id = 'spot' + (places.length + 1);
      if (m) { out.push({...m, id, name: id.toUpperCase(), jp: r.name, approx: true}); place.port = id; }
    } else if (r.port) {
      const port = all.find(p => p.jp === r.port);
      if (port) {
        place.port = port.id;
        // 貼り付け方式では、使う港と、補正港の基準港だけを添える（時計側の内蔵データと重なる分は上書き）
        for (const p of [port, all.find(x => x.id === port.sub?.of)]) if (p && !out.some(o => o.id === p.id)) out.push(p);
      }
    }
    places.push(place);
  }
  return {data: {version: 1, at: new Date().toISOString(), ports: out, places}, skipped};
}

async function sendTrex(button) {
  const url = val('gasurl'), key = val('gaskey');
  if (!url.startsWith('https://script.google.com/') || !key) return alert('Apps ScriptのURLと合言葉を入力してください。');
  try { localStorage.setItem('gasurl', url); localStorage.setItem('gaskey', key); } catch {}
  const {data, skipped} = trexData();
  if (!data.places.length) return alert('「T-REX3に入れる」にチェックした、座標のある釣り場がありません。');
  button.disabled = true;
  try {
    // 文字列のまま送ると、Apps Scriptが事前確認なしで受け取れる
    const r = await fetch(url, {method: 'POST', body: JSON.stringify({key, data}), signal: AbortSignal.timeout(30000)});
    const res = await r.json();
    if (!res.ok) throw Error(res.error);
    alert(`釣り場${data.places.length}件を送りました。T-REX3で「同期」を押してください。` + (skipped.length ? `\n座標がなく送れなかった釣り場：${skipped.join('、')}` : ''));
  } catch (e) { alert('送れませんでした。通信状態、URL、合言葉を確認してください。\n' + e.message); }
  button.disabled = false;
}

const round = (k, v) => typeof v === 'number' ? Math.round(v * (k === 'lat' || k === 'lon' ? 1e5 : 100)) / (k === 'lat' || k === 'lon' ? 1e5 : 100) : v;

async function copyTrex() {
  const {data, skipped} = trexData(false);
  if (!data.places.length) return alert('「T-REX3に入れる」にチェックした、座標のある釣り場がありません。');
  const text = JSON.stringify(data, round);
  try { await navigator.clipboard.writeText(text); }
  catch { return prompt('自動コピーできませんでした。全選択してコピーしてください。', text); }
  alert(`釣り場${data.places.length}件（${text.length}文字）をコピーしました。\n各アプリの設定画面で貼り付け、文字数が同じか確認してください。` + (skipped.length ? `\n座標がなく送れなかった釣り場：${skipped.join('、')}` : ''));
}

const basePortPage = portPage;
portPage = function () {
  basePortPage();
  $('.form').insertAdjacentHTML('afterbegin', `<fieldset><legend>T-REX3</legend>${field('Apps ScriptのURL', 'gasurl', `value="${esc(cfg('gasurl'))}"`)}${field('合言葉', 'gaskey', `type="password" value="${esc(cfg('gaskey'))}"`)}<button id="send">T-REX3に反映（Apps Script）</button><button id="copy">T-REX3用にコピー（貼り付け方式）</button></fieldset>
  <fieldset><legend>釣り場を追加</legend>${field('釣り場の名称', 'sname')}${field('座標（緯度, 経度）', 'spos', 'placeholder="33.388, 132.079"')}<button type="button" id="sgps">現在地を使う</button>
  <label>潮位の基準港<select name="sport">${getModel() ? '<option value="@">この釣り場の推計（モデル）</option>' : ''}<option value="">最寄りの港（T-REX3側で選ぶ）</option>${ports().map(p => `<option>${esc(p.jp)}</option>`).join('')}</select></label>
  <button id="addspot">釣り場を追加する</button></fieldset><hr>`);
  $('#send').onclick = e => sendTrex(e.target);
  $('#copy').onclick = copyTrex;
  $('#sgps').onclick = () => navigator.geolocation.getCurrentPosition(g => $('[name=spos]').value = `${g.coords.latitude.toFixed(5)}, ${g.coords.longitude.toFixed(5)}`, () => alert('現在地を取得できませんでした。位置情報の許可を確認してください。'));
  $('#addspot').onclick = async () => {
    const name = val('sname'), pos = val('spos'), port = val('sport');
    if (!name || !latlon(pos)) return alert('名称と座標を入力してください。');
    if (q('select name from places where name=? union select tyoka_location from tyoka where tyoka_location=?', [name, name]).length) return alert('同じ名称の釣り場があります。下の一覧で設定してください。');
    if (port === '@' && !modelPort(latlon(pos))) return alert('この座標は推計できません。基準港を選んでください。');
    db.run('insert into places values(?,?,?)', [name, pos, port]);
    db.run('insert or ignore into watch values(?)', [name]);
    await persist(); portPage(); alert('追加しました。');
  };
};

addEventListener('click', async e => {
  const n = e.target.dataset.delspot;
  if (n === undefined || !confirm(n + 'を削除しますか？')) return;
  for (const t of ['places', 'watch', 'fav']) db.run(`delete from ${t} where name=?`, [n]);
  await persist(); portPage();
});

// My FishLog（時計）の釣果を取り込む。同じ記録は yobi19 で判別して二重登録しない
async function importFishLog(text) {
  const data = {list: parseFishLog(text)};
  if (!data.list.length) return alert('釣果データを読めません。QRコードの内容を確認してください。');
  const places = q('select name, pos, port from places').map(p => ({...p, at: latlon(p.pos)})).filter(p => p.at);
  const km = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180)) * 111;
  const dates = new Set(), links = [], touched = new Set();
  let added = 0, dup = 0, noPlace = 0;
  db.run('create table if not exists fishlog3(uid text primary key, grp text, time integer, coords text, size text)');
  const groups = new Map(); // yobi19 -> 魚種
  // 削除された記録の控えは先に消し、もう一度取り込めるようにする
  db.run('delete from fishlog3 where grp not in (select yobi19 from tyoka where yobi19 is not null)');
  const put = (uid, grp, c, coords) => db.run('insert or replace into fishlog3 values(?,?,?,?,?)', [uid, grp, c.time, coords, String(c.size)]);
  db.run('begin');
  try {
    for (const c of [...data.list].sort((a, b) => a.time - b.time)) {
      const iso = new Date(c.time + 9 * 3600000).toISOString(), date = iso.slice(0, 10), d = date.replace(/-/g, '');
      const t = iso.slice(11, 16).replace(':', ''), at = c.lat == null ? null : [c.lat, c.lon];
      // 5km以内で一番近い登録済みの釣り場。なければ場所は未設定
      const near = at && places.map(p => ({...p, km: km(at, p.at)})).filter(p => p.km <= 5).sort((a, b) => a.km - b.km)[0];
      const place = near?.name || '', size = String(c.size);
      // 今ある記録のメモに同じ行があれば取込済み。削除した記録は、もう一度取り込める
      const coords = at ? `${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}` : '座標なし';
      const line = `${hm(t)}:${iso.slice(17, 19)} ${size}cm ${coords}`;
      const has = text => q('select seq_no from tyoka where tyoka_date=? and gyosyu=? and instr(memo,?)>0', [d, c.species, text]).length;
      // 秒がないメモは以前の版で取り込んだもの
      const uid = [c.time, c.species, size, coords].join('|');
      // 取込済み：控えがあり、その記録が残っているもの
      const seen = q('select grp from fishlog3 where instr(uid,?)=1 and grp in (select yobi19 from tyoka)', [[c.time, c.species, size, ''].join('|')])[0];
      if (seen) { dup++; groups.set(seen.grp, c.species); continue; }
      const old = q('select yobi19 from tyoka where tyoka_date=? and gyosyu=? and (instr(memo,?)>0 or instr(memo,?)>0)', [d, c.species, `${hm(t)}:${iso.slice(17, 19)} ${size}cm `, `${hm(t)} ${size}cm ${coords}`])[0];
      if (old) { dup++; put(uid, old.yobi19, c, coords); groups.set(old.yobi19, c.species); continue; }
      if (!near) noPlace++;
      // 同じ日・時間帯（1時間）・魚種・場所は1件にまとめる。時刻は最初に釣れた時間
      const key = ['fl', d, t.slice(0, 2), c.species, place].join('|');
      const note = line;
      const group = q('select * from tyoka where yobi19=? order by seq_no', [key]);
      if (group.length) {
        const same = group.find(r => String(r.fish_size) === size);
        if (same) db.run('update tyoka set fish_count=fish_count+1 where seq_no=?', [same.seq_no]);
        else {
          const o = {...group[0], fish_size: size, fish_count: 1, memo: ''};
          delete o.seq_no;
          for (const k of Object.keys(o)) if (/^(pic_|chart_|blob)/.test(k)) delete o[k];
          db.run(`insert into tyoka(${Object.keys(o)}) values(${Object.keys(o).map(() => '?')})`, Object.values(o));
        }
        db.run("update tyoka set memo=coalesce(memo,'') || ? where seq_no=?", ['\n' + note, group[0].seq_no]);
      } else {
        let setName = near?.port || (at ? nearest(...at) : '松山'), port = setName === '@' ? modelPort(near.at) : ports().find(p => p.jp === setName);
        if (!port) { setName = nearest(...(at || [33.85, 132.71])); port = ports().find(p => p.jp === setName); }
        const start = Date.parse(date + 'T00:00:00+09:00'), series = TideLib.calcFor(port, ports()).series(start);
        const hours = Array.from({length: 24}, (_, h) => Math.max(-99, Math.round(series[1 + h * 12])));
        const tide = hours.map(v => String(v).padStart(3)).join(''), kbn = Moon.TIDE_NAME.ja[Moon.moonInfo(start).key], old = lunar(new Date(start + 43200000));
        const tideName = setName === '@' ? '推計' : setName;
        const o = {tyoka_date: d, tyoka_tm: t, tyoka_location: place, tide_location: tideName, tide_value: tide, tide_kbn: kbn, yobi5: old, yobi4: String(hours[+t.slice(0, 2)]),
          gyosyu: c.species, fish_size: size, fish_count: 1, memo: note, yobi19: key, rank: 0, yobi20: 'new'};
        db.run(`insert into tyoka(${Object.keys(o)}) values(${Object.keys(o).map(() => '?')})`, Object.values(o));
        if (!q('select seq_no from dairy where tyoka_date=?', [d]).length) db.run('insert into dairy(tyoka_date,tide_value,tide_kbn,yobi5,tide_location) values(?,?,?,?,?)', [d, tide, kbn, old, tideName]);
      }
      put(uid, key, c, coords);
      groups.set(key, c.species);
      if (at) links.push(`<a href="https://www.google.com/maps?q=${+c.lat},${+c.lon}" target="_blank" rel="noopener">${ymd(d)} ${hm(t)} ${esc(c.species)}（地図）</a>`);
      dates.add(d); added++;
    }
    // 複数匹は「魚種×数 最初の時刻 最初の座標」の1行、1匹は従来どおり
    for (const [grp, species] of groups) {
      const rows = q('select seq_no, fish_count, memo from tyoka where yobi19=? order by seq_no', [grp]);
      const first = q('select * from fishlog3 where grp=? order by time limit 1', [grp])[0];
      if (!rows.length || !first) continue;
      const n = rows.reduce((sum, r) => sum + Number(r.fish_count || 0), 0);
      const time = new Date(first.time + 9 * 3600000).toISOString().slice(11, 19);
      const text = n > 1 ? `${species}×${n} ${time.slice(0, 5)} ${first.coords}` : `${time} ${first.size}cm ${first.coords}`;
      // 自動で入れた行だけを置き換え、手で書いたメモは残す
      const other = String(rows[0].memo || '').split('\n').filter(l => l && !/^(\d\d:\d\d(:\d\d)? \d+cm |.+×\d+ \d\d:\d\d )/.test(l));
      db.run('update tyoka set memo=? where seq_no=?', [[text, ...other].join('\n'), rows[0].seq_no]);
    }
    db.run('commit');
  } catch (e) { db.run('rollback'); return alert('取り込めませんでした：' + e.message); }
  let failed = false;
  for (const d of dates) await fillWeather(d).catch(() => failed = true);
  await persist();
  $('#flresult').innerHTML = links.join('<br>');
  alert(`${added}件を取り込みました（取込済み ${dup}件、場所未設定 ${noPlace}件）。` + (failed ? '\n一部の気象データは取得できませんでした。' : ''));
}

function parseFishLog(text) {
  // 全角や、区切りの前後の空白・改行があっても読めるようにする
  // 末尾の「+時間差;時間差」は、同じ魚種・サイズの2匹目以降
  const re = /FL\s*,\s*(\d{13})\s*,\s*([^,\n]+?)\s*,\s*(\d+)\s*,\s*(-?[\d.]*)\s*,\s*(-?[\d.]*)(?:\s*,\s*\+([0-9a-z;]+))?/g;
  return [...text.normalize('NFKC').replace(/、/g, ',').matchAll(re)].flatMap(m => {
    const first = {time: +m[1], species: m[2], size: +m[3], lat: m[4] ? +m[4] : null, lon: m[5] ? +m[5] : null};
    return [first, ...(m[6] || '').split(';').filter(Boolean).map(d => ({...first, time: first.time + parseInt(d, 36)}))];
  });
}
function fishLogPage() {
  main.innerHTML = '<div class="form"><label class="btn" style="display:inline-block">QRコードを撮影して読み取る<input type="file" id="flcam" accept="image/*" capture="environment" style="display:none"></label><label>読み取った釣果データ（貼り付けも可）<textarea id="fltext" rows="6"></textarea></label><button type="button" id="flimport">取り込む</button><div id="flresult"></div></div>';
  $('#flcam').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const codes = await new BarcodeDetector({formats: ['qr_code']}).detect(await createImageBitmap(file));
      if (!codes.length) throw Error();
      $('#fltext').value += codes[0].rawValue + '\n';
      alert(`読み取りました（合計${parseFishLog($('#fltext').value).length}件）。`);
    } catch { alert('読み取れませんでした。撮り直すか、スマホのカメラで読んだ内容を貼り付けてください。'); }
    e.target.value = '';
  };
  $('#flimport').onclick = () => importFishLog($('#fltext').value.trim());
}
