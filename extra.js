// 検索・グラフ・一括修正
const COLS = 'seq_no,tyoka_date,tyoka_tm,tyoka_location,gyosyu,fish_size,fish_count,tide_kbn,kazamuki,lure,shikake,esa,yobi7,yobi8,yobi9,memo';
const SEARCH = [['tyoka_location','場所',1],['gyosyu','魚種',1],['tide_kbn','潮',1],['kazamuki','風向',1],['lure','ルアー',1],['shikake','仕掛け',1],['esa','エサ',1],['yobi7','その他1'],['yobi8','その他2'],['yobi9','その他3'],['memo','メモ']];
let cond = {}, searchY = 0;
const clean = v => String(v ?? '').replace(/\s*[)\]]$/, '').trim();
const names = col => [...new Set(q(`select ${col} v from tyoka`).map(r => clean(r.v)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'));
const mmdd = s => { const m = String(s || '').match(/^\s*(\d{1,2})\s*[\/月]\s*(\d{1,2})/); return m ? m[1].padStart(2, '0') + m[2].padStart(2, '0') : ''; };

function searchPage() {
  main.innerHTML = `<div class="form">${SEARCH.map(([c, label, exact]) => exact
      ? `<label>${label}<select name="${c}"><option value="">指定なし</option>${names(c).map(v => `<option ${cond[c] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`
      : field(label + '（含む文字）', c, `value="${esc(cond[c])}"`)).join('')}
    <fieldset><legend>期間</legend><div class="size">${field('開始日', 'from', `type="date" value="${esc(cond.from)}"`)}${field('終了日', 'to', `type="date" value="${esc(cond.to)}"`)}</div></fieldset>
    <fieldset><legend>シーズン（全ての年が対象）</legend><div class="size">${field('開始（月/日）', 's1', `placeholder="3/1" value="${esc(cond.s1)}"`)}${field('終了（月/日）', 's2', `placeholder="5/31" value="${esc(cond.s2)}"`)}</div></fieldset>
    <button id="find">検索</button> <button id="clear">条件を消す</button></div><div id="result"></div>`;
  $('#find').onclick = () => {
    cond = {done: true};
    main.querySelectorAll('.form [name]').forEach(e => cond[e.name] = e.value.trim());
    showResult();
  };
  $('#clear').onclick = () => { cond = {}; searchPage(); };
  if (cond.done) showResult();
}
function showResult() {
  const a = mmdd(cond.s1), b = mmdd(cond.s2);
  if ((cond.s1 && !a) || (cond.s2 && !b)) return alert('シーズンは 3/1 のように入力してください。');
  const from = (cond.from || '').replace(/-/g, ''), to = (cond.to || '').replace(/-/g, '');
  const hit = q(`select ${COLS} from tyoka order by tyoka_date desc, tyoka_tm`).filter(r => {
    if (!SEARCH.every(([c, , exact]) => !cond[c] || (exact ? clean(r[c]) === cond[c] : String(r[c] ?? '').includes(cond[c])))) return false;
    if ((from && r.tyoka_date < from) || (to && r.tyoka_date > to)) return false;
    const d = r.tyoka_date.slice(4), s = a || '0101', e = b || '1231';
    return s <= e ? d >= s && d <= e : d >= s || d <= e;
  });
  $('#result').innerHTML = `<div class="sum">${hit.length}件、合計 ${hit.reduce((n, r) => n + (r.fish_count || 0), 0)}匹${hit.length > 200 ? '（新しい200件を表示）' : ''}</div>` +
    hit.slice(0, 200).map(r => {
      const p = q('select pic_image_sub from tyoka where seq_no=?', [r.seq_no])[0];
      return `<a class="day hit" href="#${r.tyoka_date}">${img(p.pic_image_sub)}<div><b>${ymd(r.tyoka_date)} ${hm(r.tyoka_tm)}</b><br>${esc(r.tyoka_location)}<br>${esc(r.gyosyu || '魚種未設定')} ${r.fish_size ? esc(r.fish_size) + 'cm' : ''} × ${r.fish_count || 0}</div></a>`;
    }).join('');
}

const GRAPHS = ['年間釣果', '月間（年別）釣果', '潮別釣果', '場所別釣果', '魚種別釣果', '魚種別最大サイズ'];
let graph = 0;
function graphPage() {
  const rows = q(`select ${COLS} from tyoka`), max = graph === 5, sum = new Map();
  const key = [r => r.tyoka_date.slice(0, 4), r => `${r.tyoka_date.slice(0, 4)}/${r.tyoka_date.slice(4, 6)}`, r => r.tide_kbn, r => r.tyoka_location, r => r.gyosyu, r => r.gyosyu][graph];
  for (const r of rows) {
    const k = clean(key(r)) || '未設定', v = max ? parseFloat(r.fish_size) : r.fish_count || 0;
    if (Number.isFinite(v)) sum.set(k, max ? Math.max(sum.get(k) || 0, v) : (sum.get(k) || 0) + v);
  }
  const list = [...sum], tides = ['大潮', '中潮', '小潮', '長潮', '若潮'];
  list.sort(graph < 2 ? (a, b) => b[0].localeCompare(a[0]) : graph === 2 ? (a, b) => tides.indexOf(a[0]) - tides.indexOf(b[0]) : (a, b) => b[1] - a[1]);
  const top = Math.max(1, ...list.map(x => x[1]));
  main.innerHTML = `<div class="form"><label>グラフ<select id="graph">${GRAPHS.map((g, i) => `<option value="${i}" ${i === graph ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
    ${list.map(([k, v]) => `<div class="bar"><span>${esc(k)}</span><i><b style="width:${v / top * 80}%"></b>${v}${max ? 'cm' : ''}</i></div>`).join('')}</div>`;
  $('#graph').onchange = e => { graph = +e.target.value; graphPage(); };
}

const FIELDS = [['gyosyu','魚種'],['tyoka_location','場所'],['lure','ルアー'],['shikake','仕掛け'],['esa','エサ'],['yobi7','その他1'],['yobi8','その他2'],['yobi9','その他3']];
let target = 'gyosyu';
function renamePage() {
  const list = q(`select ${target} v, count(*) n from tyoka where ifnull(${target},'')<>'' group by 1 order by 1`);
  main.innerHTML = `<div class="form"><label>項目<select id="target">${FIELDS.map(([c, l]) => `<option value="${c}" ${c === target ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <p>まとめる名称にチェックを付け、下に正しい名称を入力します。</p>
    ${list.map((r, i) => `<label class="pick"><input type="checkbox" value="${i}">${esc(r.v)}（${r.n}件）</label>`).join('')}
    ${field('変更後の名称', 'newname')}<button id="apply">一括で変更する</button></div>`;
  $('#target').onchange = e => { target = e.target.value; renamePage(); };
  main.querySelectorAll('.pick input').forEach(c => c.onchange = () => { if (c.checked && !val('newname')) $('[name=newname]').value = list[c.value].v.trim(); });
  $('#apply').onclick = async () => {
    const olds = [...main.querySelectorAll('.pick input:checked')].map(c => list[c.value].v), name = val('newname');
    if (!olds.length || !name) return alert('変更する名称にチェックを付け、変更後の名称を入力してください。');
    if (!confirm(`${olds.join('、')}\nを「${name}」に変更します。元に戻すには書き出したバックアップが必要です。よろしいですか？`)) return;
    db.run('begin');
    for (const o of olds) {
      db.run(`update tyoka set ${target}=? where ${target}=?`, [name, o]);
      if (target === 'tyoka_location' && o !== name) {
        db.run('update photos set place=? where place=?', [name, o]);
        db.run('insert or ignore into places select ?, pos, port from places where name=?', [name, o]);
        db.run('delete from places where name=?', [o]);
      }
    }
    db.run('commit');
    await persist(); alert('変更しました。'); renamePage();
  };
}
addEventListener('click', e => { if (e.target.closest('a.hit')) searchY = scrollY; });
