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
