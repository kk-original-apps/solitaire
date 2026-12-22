// 成績の画面（report.html）。端末に残した記録（store.js）から計算した数字（stats.js）を、表とグラフで見せる。
// 記録の書き出しと読み込み（csv.js）も、この画面で行う。

(() => {
  'use strict';

  const { isClear } = Stats;
  const MINUTE = 60000;
  const LIMITS = [3, 4, 5, 7, 10, 15], USUAL_LIMIT = 5;     // 選べる持ち時間（分）と、まだ決めていないときに仮に使う長さ
  const FEW_ROWS = 8, MORE_ROWS = 100;                      // 一覧にはじめに出す行数と、一度に足す行数
  const $ = id => document.getElementById(id);

  let records = [];                                         // 端末に残した、すべての記録
  let unreadable;                                           // 端末の記録を読めなかったか
  let settings;                                             // 設定（store.jsの書き方）
  let limit;                                                // 持ち時間（ミリ秒）
  let practice = false;                                     // 練習の記録を見ているか
  let games, clears, skipped;                               // 見ているほうの記録（stats.jsのselect）
  let rows;                                                 // 一覧に出す行数

  // ---------- 部品を作る ----------
  function make(tag, className = '', text) {
    const element = document.createElement(tag);
    element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function shape(tag, attributes, text) {                   // グラフの部品
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    if (text !== undefined) element.textContent = text;
    return element;
  }

  // ---------- 数字の書き方 ----------
  function clock(time, round = Math.floor) {                // 1:05。ゲームの画面と同じく、1秒に満たない分は切り捨てる
    const seconds = round(time / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
  const remaining = time => clock(time, Math.ceil);         // 残り時間。持ち時間から、切り捨てたタイムを引いた値と合うように、切り上げる
  function inWords(time) {                                  // 1分5秒
    const seconds = Math.round(time / 1000), minutes = Math.floor(seconds / 60);
    return `${minutes ? `${minutes}分` : ''}${seconds % 60}秒`;
  }
  const percent = share => `${Math.round(share * 100)}%`;
  function day(time) {
    const date = new Date(time), year = date.getFullYear();
    return `${year === new Date().getFullYear() ? '' : `${year}/`}${date.getMonth() + 1}/${date.getDate()}`;
  }

  // ---------- 指標 ----------
  // 伸びの比較と推移のグラフに、この順に並べる。
  //   name            stats.jsでの名前
  //   format, tick    値と目盛りの書き方
  //   steps, ticks    目盛りの間隔の候補か、決まった目盛り
  //   fromZero        縦の目盛りを0から始めるか
  //   dot             1回ごとの点で表す値
  //   one             なぞった回の値の書き方
  //   amount, change  差の書き方と、増えたときと減ったときの言葉
  //   note            グラフの下に添える説明
  const TIMES = [15, 30, 60, 120, 300, 600].map(seconds => seconds * 1000), NOT_CLEARED = 'クリアならず';
  const clearsOnly = n => `クリアした回だけの平均です。「直近${n}回」も、クリアした回だけで数えます。`;
  const INDICATORS = [
    { name: 'left', title: '平均残り時間', format: remaining, tick: clock, steps: TIMES, fromZero: true, one: game => remaining(Stats.timeLeft(game, limit)),
      amount: inWords, change: ['増加', '減少'],
      note: () => `持ち時間${limit / MINUTE}分から時間を引いた値です。クリアできなかった回は0分として、すべての回で平均します。` },
    { name: 'rate', title: '1時間あたりのクリア数', format: v => `${v.toFixed(1)}回`, tick: v => `${v}回`, steps: [1, 2, 5, 10, 20], fromZero: true, one: game => `${clock(game.time)}で${isClear(game) ? 'クリア' : '負け'}`,
      amount: v => `${v.toFixed(1)}回`, change: ['増加', '減少'], note: () => '負けた回の時間も含めて計算します。見込みのないゲームを早くやめるだけでも増えます。' },
    { name: 'wins', title: '勝率', format: percent, tick: percent, ticks: [0, .25, .5, .75, 1], one: game => isClear(game) ? 'クリア' : NOT_CLEARED,
      amount: v => `${Math.round(v * 100)}ポイント`, change: ['上昇', '低下'] },
    { name: 'time', title: 'クリアタイム', average: '平均タイム', format: clock, tick: clock, steps: TIMES, fromZero: true, dot: game => game.time, one: game => isClear(game) ? clock(game.time) : NOT_CLEARED,
      amount: inWords, change: ['増加', '短縮'], note: clearsOnly },
    { name: 'moves', title: '手数', average: '平均手数', format: v => `${Math.round(v)}手`, tick: v => `${v}`, steps: [10, 20, 50, 100], dot: game => game.moves, one: game => isClear(game) ? `${game.moves}手` : NOT_CLEARED,
      amount: v => `${Math.round(v)}手`, change: ['増加', '減少'], note: n => `自動で積まれたカードも、1枚を1手と数えます。${clearsOnly(n)}` },
  ];

  // ---------- まとめ ----------
  function drawCards() {
    const least = key => clears.reduce((best, game) => !best || game[key] < best[key] ? game : best, null);
    const total = name => Stats.trend(name, games, Infinity, limit)[games.length - 1].total;
    const none = practice ? 'クリアなし' : 'クリアすると出ます', quickest = least('time'), shortest = least('moves'), hours = Stats.mean(games.map(({ time }) => time)) * games.length / 3600000;
    const cards = [
      ['平均残り時間', remaining(Stats.mean(games.map(game => Stats.timeLeft(game, limit)))), '', `持ち時間${limit / MINUTE}分${settings.limit === null ? '（仮）' : '・全試行'}`],
      ['1時間あたりのクリア数', hours > 0 ? (clears.length / hours).toFixed(1) : '—', '回', '負けた回の時間も含む'],
      ['通算勝率', `${Math.round(clears.length / games.length * 100)}`, '%', `${games.length}回中${clears.length}回クリア`],
      ['平均タイム', clears.length > 0 ? clock(total('time')) : '—', '', 'クリアした回の通算'],
      ['ベストタイム', quickest ? clock(quickest.time) : '—', '', quickest ? `${quickest.no}回目` : none],
      ['最少手数', shortest ? `${shortest.moves}` : '—', shortest ? '手' : '', shortest ? `${shortest.no}回目` : none],
    ];
    $('cards').replaceChildren(...cards.map(([name, number, unit, sub]) => {
      const card = make('div'), value = make('dd', 'number', number);
      if (unit) value.append(make('small', '', unit));
      card.append(make('dt', '', name), value, make('dd', 'sub', sub));
      return card;
    }));
  }

  // ---------- 伸びの比較 ----------
  function drawGrowth(n) {
    $('firstTitle').textContent = `最初の${n}回`;
    $('lastTitle').textContent = `直近${n}回`;
    $('growthNote').textContent = `平均タイムと平均手数は、クリアした${n}回ずつを比べます。長引いたゲームをやめるだけでも短くなるので、平均残り時間と合わせて見てください。`;
    $('growth').replaceChildren(...INDICATORS.map(({ name, title, average = title, format, amount, change }) => {
      const row = make('tr'), head = make('th', '', average), { missing, first, last, diff, half, grew } = Stats.growth(name, games, n, limit);
      head.scope = 'row';
      row.append(head);
      if (missing) {
        const cell = make('td', 'wait', practice ? '練習の記録が足りません' : `あと${missing}回${name === 'time' || name === 'moves' ? 'クリアする' : '遊ぶ'}と比べられます`);
        cell.colSpan = 3;
        row.append(cell);
        return row;
      }
      const size = amount(Math.abs(diff)), changed = make('td', grew ? 'up' : '', size === amount(0) ? '変化なし' : size + change[diff > 0 ? 0 : 1]);
      changed.append(make('span', 'error', `±${amount(half)}`));
      row.append(make('td', '', format(first.v)), make('td', '', format(last.v)), changed);
      return row;
    }));
  }

  // ---------- グラフの共通の部分 ----------
  // グラフの幅。裏のタブで開いたときなどに、画面の幅が一時的に0になることがあるので、下限を付ける
  const width = () => Math.max(240, Math.min(412, document.documentElement.clientWidth) - 32);

  // きりのよい目盛り。間隔は、6本くらいまでに収まるように選ぶ
  function niceTicks(low, high, steps) {
    const longest = steps[steps.length - 1], step = steps.find(s => (high - low) / s <= 5) ?? longest * Math.ceil((high - low) / 5 / longest), ticks = [];
    for (let v = Math.floor(low / step) * step; ticks.length < 2 || ticks[ticks.length - 1] < high; v += step) ticks.push(v);
    return ticks;
  }

  // 指やマウスでなぞった位置（0からcount-1まで）をshowに渡す。離れたらnullを渡す。左右の矢印キーでも動かせる
  function scrub(chart, count, placeOf, show) {
    let current = null;
    const set = i => { current = i === null ? null : Math.max(0, Math.min(count - 1, i)); show(current); };
    const move = event => {
      const { left, width: shown } = chart.getBoundingClientRect();
      set(Math.round(placeOf((event.clientX - left) * width() / shown)));
    };
    chart.addEventListener('pointerdown', move);
    chart.addEventListener('pointermove', move);
    chart.addEventListener('pointerleave', () => set(null));
    chart.addEventListener('blur', () => set(null));
    chart.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      set((current ?? count - 1) + (event.key === 'ArrowRight' ? 1 : -1));
    });
    set(null);
  }

  // ---------- 推移のグラフ ----------
  function trendChart(indicator, n) {
    const { name, title, format, tick, steps, fromZero, dot, one, note } = indicator;
    const points = Stats.trend(name, games, n, limit), count = points.length, latest = points[count - 1];
    const panel = make('section', 'panel'), figure = make('figure'), caption = make('figcaption');
    caption.append(make('h2', '', `${title}の推移`));
    figure.append(caption);
    panel.append(figure);
    if (latest.total === null) {
      figure.append(make('p', 'note', dot ? 'クリアすると、グラフが出ます。' : `あと${Stats.SETTLED - count}回遊ぶと、グラフが出ます。`));
      panel.hidden = practice;
      return panel;
    }

    // グラフの上の数値欄
    const at = make('p', 'at'), readout = make('div', 'readout');
    const cell = (label, key) => {
      const box = make('div'), head = make('div', 'name'), value = make('div', 'value');
      if (key) head.append(key);
      head.append(label);
      box.append(head, value);
      readout.append(box);
      return value;
    };
    const lineKey = color => { const key = make('i', 'key'); key.style.borderTopColor = `var(${color})`; return key; };
    const recentValue = cell(`直近${n}回`, lineKey('--recent')), totalValue = cell('通算', lineKey('--total'));
    const oneValue = dot ? cell('1回ごと', make('i', 'key dot')) : cell('この回');
    const range = make('div', 'range');
    recentValue.after(range);

    // 目盛り。飛び抜けて大きい値があっても、ほかの値が見やすいように、目盛りはそこまで広げない
    const dots = dot ? points.map(({ game }, i) => [i, isClear(game) ? dot(game) : null]).filter(([, v]) => v !== null) : [];
    const far = dot ? Stats.farFrom(dots.map(([, v]) => v)) : Infinity, floor = v => Math.max(0, v);     // 信頼区間の下限は、負にしない
    const drawn = points.map(({ recent }, i) => [i, recent]).filter(([, recent]) => recent);
    const values = [...dots.map(([, v]) => v), ...points.map(({ total }) => total), ...drawn.flatMap(([, { lo, hi }]) => [floor(lo), hi])].filter(v => v !== null && v <= far);
    const least = values.reduce((a, b) => Math.min(a, b)), most = values.reduce((a, b) => Math.max(a, b));
    const ticks = indicator.ticks ?? niceTicks(fromZero ? 0 : least, most, steps), low = ticks[0], high = ticks[ticks.length - 1];

    const W = width(), H = 196, LEFT = 38, RIGHT = 8, TOP = 8, BOTTOM = 36;
    const x = i => LEFT + (count > 1 ? i / (count - 1) : .5) * (W - LEFT - RIGHT), y = v => TOP + (high - v) / (high - low) * (H - TOP - BOTTOM);
    const path = list => list.map(([i, v]) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L');
    const chart = shape('svg', {
      viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', tabindex: 0,
      'aria-label': `${title}の推移。最新は通算${format(latest.total)}${latest.recent ? `、直近${n}回${format(latest.recent.v)}` : ''}。左右の矢印キーで1回ずつ確認できます。`,
    });
    const clip = shape('clipPath', { id: `clip-${name}` }), inside = shape('g', { 'clip-path': `url(#clip-${name})` });
    clip.append(shape('rect', { x: 0, y: TOP - 4, width: W, height: H - TOP - BOTTOM + 8 }));

    for (const v of ticks) {
      inside.append(shape('line', { x1: LEFT, x2: W - RIGHT, y1: y(v), y2: y(v), stroke: v === low ? 'var(--axis)' : 'var(--grid)' }));
      chart.append(shape('text', { x: LEFT - 6, y: y(v) + 4, 'text-anchor': 'end' }, tick(v)));
    }
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find(s => count / s <= 6) ?? 1000 * Math.ceil(count / 6000);
    for (let no = step; no <= count; no += step) chart.append(shape('text', { x: x(no - 1), y: H - BOTTOM + 15, 'text-anchor': x(no - 1) > W - RIGHT - 8 ? 'end' : 'middle' }, no));
    chart.append(shape('text', { x: W - RIGHT, y: H - 3, 'text-anchor': 'end' }, '通算試行回数（回）'));

    // 点は、長さ0の線の丸い端として、1つにまとめて描く。何千回分あっても重くならない。目盛りより大きい値は、上の端に置く
    if (dots.length > 0) inside.append(shape('path', { stroke: 'var(--each)', 'stroke-width': 5, 'stroke-linecap': 'round', d: dots.map(([i, v]) => `M${path([[i, Math.min(v, high)]])}h0`).join('') }));
    // 帯は透ける色にして、点の上に描く。下に描くと、回数が増えたときに、点に隠れて見えなくなる
    if (drawn.length > 0) inside.append(shape('path', { fill: 'var(--band)', d: `M${path(drawn.map(([i, { hi }]) => [i, hi]))}L${path(drawn.map(([i, { lo }]) => [i, floor(lo)]).reverse())}Z` }));
    const totals = points.map(({ total }, i) => [i, total]).filter(([, v]) => v !== null);
    for (const [list, color] of [[totals, '--total'], [drawn.map(([i, { v }]) => [i, v]), '--recent']]) {
      if (list.length > 0) inside.append(shape('path', { d: `M${path(list)}`, fill: 'none', stroke: `var(${color})`, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    }
    const mark = color => shape('circle', { r: 4.5, fill: `var(${color})`, stroke: 'var(--surface)', 'stroke-width': 2 });
    const cross = shape('line', { y1: TOP, y2: H - BOTTOM, stroke: 'var(--ink-2)' }), totalMark = mark('--total'), recentMark = mark('--recent');
    inside.append(cross, totalMark, recentMark);
    chart.prepend(clip, inside);

    scrub(chart, count, px => (px - LEFT) / (W - LEFT - RIGHT) * (count - 1), i => {
      const j = i ?? count - 1, { game, total, recent } = points[j];
      at.textContent = i === null ? `最新（${game.no}回目）` : `${game.no}回目（${day(game.endedAt)}）`;
      recentValue.textContent = recent ? format(recent.v) : '—';
      range.textContent = recent ? `${format(floor(recent.lo))}〜${format(recent.hi)}` : '';
      totalValue.textContent = total === null ? '—' : format(total);
      oneValue.textContent = one(game);
      oneValue.classList.toggle('text', !/^[\d:]+手?$/.test(one(game)));
      cross.setAttribute('visibility', i === null ? 'hidden' : 'visible');
      cross.setAttribute('x1', x(j));
      cross.setAttribute('x2', x(j));
      for (const [circle, v] of [[totalMark, total], [recentMark, recent && recent.v]]) {
        circle.setAttribute('visibility', v === null ? 'hidden' : 'visible');
        if (v === null) continue;
        circle.setAttribute('cx', x(j));
        circle.setAttribute('cy', y(v));
      }
    });

    figure.append(at, readout, chart);
    const above = dots.filter(([, v]) => v > high).length;
    const notes = [note?.(n), low > 0 && `縦の目盛りは、0ではなく${format(low)}から始まります。`, above > 0 && `目盛りに収まらない${above}回の点は上の端に置き、線と帯はそこで切っています。`].filter(Boolean);
    if (notes.length > 0) figure.append(make('p', 'note', notes.join('')));
    return panel;
  }

  // ---------- クリアタイムの分布 ----------
  // 目盛りは、どの期間を見ても変わらないように、すべてのクリアから決めたもの（bins）と、一番高い棒（top）を使う
  function histogram(name, color, { clears, quits }, bins, top) {
    const values = clears.map(({ time }) => time), counts = Stats.countIn(bins, values), stats = Stats.shapeOf(values), curved = stats.sd > 0;
    const figure = make('figure', 'histogram'), caption = make('figcaption'), touched = make('span', 'touched'), list = make('dl');
    caption.append(make('h3', '', name), touched);
    for (const [term, value] of [['平均', clock(stats.mean)], ['標準偏差', stats.sd === null ? '—' : clock(stats.sd, Math.round)], ['歪度', stats.skew === null ? '—' : stats.skew.toFixed(2)]]) {
      const item = make('div');
      item.append(make('dt', '', term), make('dd', '', value));
      list.append(item);
    }

    const W = width(), H = 148, LEFT = 30, RIGHT = 8, TOP = 8, BOTTOM = 32, end = bins.count * bins.width;
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find(s => top / s <= 4) ?? 1000 * Math.ceil(top / 4000), high = Math.ceil(top / step) * step;
    const x = v => LEFT + v / end * (W - LEFT - RIGHT), y = v => TOP + (high - v) / high * (H - TOP - BOTTOM), bar = x(bins.width) - LEFT;
    const chart = shape('svg', {
      viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', tabindex: 0,
      'aria-label': `${name}の、タイムの分布。平均${clock(stats.mean)}${stats.sd === null ? '' : `、標準偏差${clock(stats.sd, Math.round)}`}${stats.skew === null ? '' : `、歪度${stats.skew.toFixed(2)}`}。左右の矢印キーで棒を1本ずつ確認できます。`,
    });
    const hover = shape('rect', { y: TOP, width: bar, height: H - TOP - BOTTOM, fill: 'var(--grid)' });
    chart.append(hover);
    for (let v = 0; v <= high; v += step) {
      chart.append(shape('line', { x1: LEFT, x2: W - RIGHT, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)' }));
      chart.append(shape('text', { x: LEFT - 6, y: y(v) + 4, 'text-anchor': 'end' }, v === high ? `${v}回` : v));
    }
    counts.forEach((count, i) => {
      if (count > 0) chart.append(shape('rect', { x: x(i * bins.width) + 1, y: y(count), width: bar - 2, height: y(0) - y(count), rx: 1.5, fill: `var(${color})` }));
    });
    if (curved) {
      const curve = Array.from({ length: 121 }, (_, i) => i / 120 * end).map(v => `${x(v).toFixed(1)} ${y(Stats.normal(stats, bins.width, v)).toFixed(1)}`).join('L');
      for (const [stroke, size] of [['var(--surface)', 5], ['var(--ink)', 2]]) chart.append(shape('path', { d: `M${curve}`, fill: 'none', stroke, 'stroke-width': size, 'stroke-linejoin': 'round' }));
    }
    for (const { time } of quits) {
      const place = x(Math.min(time, end));
      chart.append(shape('line', { x1: place, x2: place, y1: y(0) + 3, y2: y(0) + 11, stroke: 'var(--ink-2)', 'stroke-width': 1.5, 'stroke-opacity': .7 }));
    }
    const minutes = [1, 2, 5, 10, 20].find(m => end / MINUTE / m <= 10) ?? 60 * Math.ceil(end / MINUTE / 600);
    for (let m = 0; m * MINUTE <= end; m += minutes) chart.append(shape('text', { x: x(m * MINUTE), y: H - 6, 'text-anchor': x(m * MINUTE) > W - RIGHT - 8 ? 'end' : 'middle' }, m === 0 ? '0分' : m));

    scrub(chart, bins.count, px => (px - LEFT) / bar - .5, i => {
      hover.setAttribute('visibility', i === null ? 'hidden' : 'visible');
      touched.textContent = '';
      if (i === null) return;
      const from = i * bins.width, open = bins.open && i === bins.count - 1;
      hover.setAttribute('x', x(from));
      const curve = curved ? `（曲線は${Stats.expected(stats, from, open ? Infinity : from + bins.width).toFixed(1)}回）` : '';
      touched.textContent = `${clock(from)}${open ? '以上' : `〜${clock(from + bins.width)}`}：${counts[i]}回${curve}`;
    });
    figure.append(caption, list, chart);
    return figure;
  }

  // sizeは、1つの分布に含めるクリアの回数。0なら、すべて
  function drawShape(size) {
    const total = clears.length, whole = size === 0, n = whole ? total : size, slider = $('end');
    const times = clears.map(({ time }) => time), bins = Stats.binsFor(times);
    let top = 0;                                            // どの期間でも収まる高さ
    for (let end = n; end <= total; end++) {
      const values = times.slice(end - n, end), stats = Stats.shapeOf(values);
      top = Math.max(top, ...Stats.countIn(bins, values), stats.sd > 0 ? Stats.normal(stats, bins.width, stats.mean) : 0);
    }
    const part = (start, end) => Stats.period(games, clears, start, end);
    const lower = () => {
      const end = Number(slider.value), name = `${end - n + 1}〜${end}回目のクリア`;
      slider.setAttribute('aria-valuetext', name);
      return histogram(end === total ? `直近${n}回のクリア` : name, '--recent', part(end - n, end), bins, top);
    };
    $('slide').hidden = whole;
    if (whole) {
      $('histograms').replaceChildren(histogram(`すべてのクリア（${total}回）`, '--total', part(0, total), bins, top));
    } else {
      Object.assign(slider, { min: n, max: total, value: total });
      $('histograms').replaceChildren(histogram(`最初の${n}回のクリア`, '--first', part(0, n), bins, top), lower());
    }
    slider.oninput = () => $('histograms').lastChild.replaceWith(lower());

    const next = [50, 100].find(count => total < 2 * count), edge = bins.count * bins.width, beyond = games.filter(({ result, time }) => result === 'quit' && time > edge).length;
    $('shapeNote').textContent = [
      n > 4 && `歪度は左右の偏りで、正規分布なら0です。本当は正規分布でも、${n}回分では±${Stats.skewNoise(n).toFixed(1)}くらいまで偶然で動きます。`,
      '長引いたゲームを途中でやめると、右側が欠けて、上達していなくても形が変わります。',
      whole && '上達の途中の記録が混ざるので、広がりは大きめに出ます。',
      bins.open && `右端の棒は、${inWords((bins.count - 1) * bins.width)}以上のクリアをまとめたものです。`,
      beyond > 0 && `${inWords(edge)}より後にやめたゲーム（通算${beyond}回）の印は、右端に重なっています。`,
      next && !practice && `最初と直近の${next}回ずつは、あと${2 * next - total}回クリアすると比べられます。`,
    ].filter(Boolean).join('');
  }

  // ---------- 終わり方と見送り ----------
  function drawEnds() {
    const now = remaining(Stats.mean(games.map(game => Stats.timeLeft(game, limit)))), highest = remaining(Stats.highestLeft(games, limit));
    const counts = ['cleared', 'stuck', 'quit'].map(result => [Store.RESULTS[result], games.filter(game => game.result === result).length]), most = Math.max(...counts.map(([, count]) => count));
    const passed = make('p');
    passed.append(make('span', '', '1手も動かさずに見送った配置'), make('b', '', `${skipped}回`));
    $('ends').replaceChildren(...counts.flatMap(([name, count]) => {
      const box = make('div'), bar = make('i');
      bar.style.width = `${count / most * 100}%`;
      box.append(bar);
      return [make('span', '', name), box, make('b', '', `${count}回（${percent(count / games.length)}）`)];
    }), passed);
    $('endsNote').textContent = [
      games.some(({ result }) => result === 'quit') && `途中でやめたゲームは、残り時間を0分として数えます。もし、どれもやめた直後にクリアできていたとしても、平均残り時間は${now === highest ? 'ほとんど変わりません' : `${now}ではなく${highest}です。やめずに続けていたときの値は、この間のどこかです`}。`,
      skipped > 0 && '見送りは試行に数えません。動かしやすそうな配置だけを選んで遊ぶと、上達していなくても値がよくなります。',
    ].filter(Boolean).join('');
  }

  // ---------- 一覧 ----------
  function drawLog() {
    $('log').replaceChildren(...games.slice(-rows).reverse().map(game => {
      const row = make('tr'), won = isClear(game), name = Store.RESULTS[game.result];
      const cells = [game.no, day(game.endedAt), won ? name : `${name} ${game.foundation}枚`, clock(game.time), game.moves, game.undos];
      row.append(...cells.map((text, i) => make('td', i === 2 ? won ? 'win' : 'lose' : '', text)));
      return row;
    }));
    const rest = games.length - rows;
    $('more').hidden = games.length <= FEW_ROWS;
    $('more').textContent = rest > 0 ? `続きの${Math.min(rest, MORE_ROWS)}回を表示する` : `最新の${FEW_ROWS}回だけ表示する`;
  }
  $('more').addEventListener('click', () => {
    rows = rows < games.length ? rows + MORE_ROWS : FEW_ROWS;
    drawLog();
  });

  // ---------- 持ち時間 ----------
  // 正式な記録に合わせて選んでしまわないように、練習の記録を見る画面でだけ変えられる
  const titleLimits = () => { $('limitTitle').textContent = settings.limit === null ? 'はじめに、持ち時間を決めてください' : `持ち時間は${settings.limit}分です`; };
  function drawLimits() {
    titleLimits();
    $('fits').textContent = clears.length > 0 ? `練習のクリア${clears.length}回のうち、その時間に収まった回数` : '練習では、まだクリアしていません。';
    $('converted').hidden = clears.length === 0;
    $('limits').replaceChildren(...LIMITS.map(minutes => {
      const label = make('label'), input = make('input'), fit = clears.filter(({ time }) => time < minutes * MINUTE).length;
      Object.assign(input, { type: 'radio', name: 'limit', value: minutes, checked: minutes === settings.limit });
      label.append(input, make('b', '', `${minutes}分`));
      if (clears.length > 0) label.append(make('span', '', `${fit}回（${percent(fit / clears.length)}）`));
      return label;
    }));
  }
  $('limits').addEventListener('change', event => {
    const minutes = Number(event.target.value);
    try {
      Store.saveSettings(localStorage, { ...Store.loadSettings(localStorage), limit: minutes });
    } catch { /* 保存できなくても、開いている間は使える */ }
    settings = { ...settings, limit: minutes };
    limit = minutes * MINUTE;
    titleLimits();
    if (games.length > 0) drawResults();
  });

  // ---------- 全体 ----------
  const picked = name => Number(document.querySelector(`input[name=${name}]:checked`).value);
  const pick = (name, value) => { document.querySelector(`input[name=${name}][value="${value}"]`).checked = true; };

  function drawTrends() {
    const n = picked('n');
    drawGrowth(n);
    $('charts').replaceChildren(...INDICATORS.map(indicator => trendChart(indicator, n)));
  }
  function drawResults() {
    drawCards();
    drawTrends();
    if (clears.length > 0) drawShape(picked('size'));
    drawEnds();
    drawLog();
  }

  // 画面の中身を作る。「直近」と分布の回数は、最初のn回と直近n回が重ならない範囲で、一番多いものにしておく
  function draw() {
    ({ games, clears, skipped } = Stats.select(records, practice));
    limit = (settings.limit ?? USUAL_LIMIT) * MINUTE;
    rows = FEW_ROWS;
    const practiced = records.some(Store.isPractice), empty = games.length === 0;

    $('title').textContent = practice ? '練習の成績' : '成績';
    $('none').textContent = !empty ? ''
      : practice ? '練習の記録はありません。'
      : `${practiced ? '正式な' : ''}記録はまだありません。${practiced ? '「新しいゲーム」で配った' : ''}ゲームが終わると、ここに成績が出ます。`;
    $('cards').hidden = $('results').hidden = empty;
    $('undecided').hidden = practice || settings.limit !== null;
    $('usualLimit').textContent = `${USUAL_LIMIT}分`;
    $('decide').textContent = practiced ? '練習の記録を見て決める' : '持ち時間を決める';
    $('limitPanel').hidden = !practice;
    for (const button of document.querySelectorAll('.view')) button.textContent = practice ? '正式な記録を見る' : '練習の記録と、持ち時間の設定';
    if (practice) drawLimits();
    $('compare').hidden = practice && games.length < 20;    // 練習の記録はもう増えないので、まだ出せない欄は隠す（グラフも同じ）
    $('shape').hidden = practice && clears.length === 0;

    pick('n', [50, 30].find(n => games.length >= 2 * n) ?? 10);
    for (const input of document.querySelectorAll('input[name=size]')) input.disabled = clears.length < 2 * Number(input.value);
    pick('size', [100, 50].find(n => clears.length >= 2 * n) ?? 0);
    $('noShape').hidden = clears.length > 0;
    $('shapeBody').hidden = clears.length === 0;
    if (!empty) drawResults();
  }

  // 画面を作り直す。万一うまく描けない記録があっても、書き出して保管することはできるようにしておく
  function show() {
    let problem = unreadable && '記録を読み込めません。ブラウザの設定でサイトのデータの保存が止められているか、記録が壊れています。';
    try {
      draw();
    } catch {
      $('cards').hidden = $('results').hidden = true;
      problem = '成績を表示できません。記録は端末に残っているので、下の「CSVで書き出す」で保管してください。';
    }
    if (!problem) return;
    $('none').textContent = problem;
    $('undecided').hidden = true;
  }

  // 記録を読んで、画面を作り直す。
  // 持ち時間を決めるまでは、開いたときに、正式な記録より先に練習の記録を見せる。正式な記録に合わせて選んでしまわないようにするため
  function load(opening = false) {
    try {
      settings = Store.loadSettings(localStorage);
      records = Store.loadRecords(localStorage).filter(({ result }) => Object.hasOwn(Store.RESULTS, result));     // 結果の種類を残していなかったころの記録は使わない
      unreadable = false;
    } catch {
      settings = Store.DEFAULT_SETTINGS;
      records = [];
      unreadable = true;
    }
    if (opening) practice = settings.limit === null && records.some(Store.isPractice);
    show();
  }

  for (const input of document.querySelectorAll('input[name=n]')) input.addEventListener('change', drawTrends);
  for (const input of document.querySelectorAll('input[name=size]')) input.addEventListener('change', () => drawShape(picked('size')));
  for (const button of [$('decide'), ...document.querySelectorAll('.view')]) {
    button.addEventListener('click', () => {
      practice = !practice;
      say('');
      show();
      scrollTo(0, 0);
    });
  }

  // ---------- 書き出しと読み込み ----------
  function say(text) {
    $('says').textContent = text;
    if (text) $('says').scrollIntoView({ block: 'nearest' });                      // 読み込むと上に成績が増えて、画面の外に出ることがある
  }
  const UNCHANGED = '記録は変えていません。';

  $('save').addEventListener('click', () => {
    if (records.length === 0) {
      say(unreadable ? '記録を読み込めないので、書き出せません。' : '書き出す記録がまだありません。');
      return;
    }
    const name = `solitaire-${new Date().toLocaleString('sv-SE').replace(' ', '-').replaceAll(':', '')}.csv`;     // solitaire-2026-12-22-193005.csv
    const link = make('a'), address = URL.createObjectURL(new Blob([Csv.write(records)], { type: 'text/csv' }));
    Object.assign(link, { href: address, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(address), 60000);
    say(`${records.length.toLocaleString()}件の記録の書き出しを始めました。端末の「ダウンロード」に、${name}ができたか確かめてください。`);       // 保存できたかどうかは、ページからはわからない
  });

  async function textOf(file) {
    const bytes = await file.arrayBuffer();
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder('shift_jis').decode(bytes);    // 日本語のExcelで保存し直したとき
    }
  }

  let found = [];                                           // 読み込んだファイルにあって、まだ端末にない記録
  $('load').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async () => {
    const [file] = $('file').files, text = file && await textOf(file).catch(() => null);
    $('file').value = '';                                   // 次に同じファイルを選んだときも、読み込めるようにする
    if (!file) return;
    if (text === null) {
      say(`ファイルを開けませんでした。${UNCHANGED}`);
      return;
    }
    let all;
    try {
      all = Csv.read(text);
    } catch (error) {
      say(`${error.message}${UNCHANGED}`);
      return;
    }
    try {
      found = Store.newRecords(localStorage, all);
    } catch {
      say(`端末にある記録を読み込めないので、加えられません。${UNCHANGED}`);
      return;
    }
    if (found.length === 0) {
      say(all.length > 0 ? `このファイルの${all.length.toLocaleString()}件は、もうすべて入っています。` : 'このファイルには、記録が入っていません。');
      return;
    }
    const practiced = found.filter(Store.isPractice).length, days = found.map(({ endedAt }) => endedAt);
    const first = day(days.reduce((a, b) => Math.min(a, b))), last = day(days.reduce((a, b) => Math.max(a, b)));
    $('addText').textContent = `このファイルの${all.length.toLocaleString()}件のうち、まだない${found.length.toLocaleString()}件（正式な記録${found.length - practiced}件、練習${practiced}件、${first === last ? first : `${first}〜${last}`}）を加えます。`;
    say('');
    $('addDialog').returnValue = '';
    $('addDialog').showModal();
  });
  $('addDialog').addEventListener('close', () => {
    if ($('addDialog').returnValue !== 'add') {
      say(`読み込みをやめました。${UNCHANGED}`);
      return;
    }
    try {
      Store.addRecords(localStorage, found);
      load();
      say(`${found.length.toLocaleString()}件を加えました。`);
    } catch {
      say(`端末の空き容量が足りないため、加えられませんでした。${UNCHANGED}`);
    }
  });

  // ---------- ゲームに戻る ----------
  // ゲームから開いたのなら、履歴を1つ戻る。端末の「戻る」を押したときに、同じ画面を行き来しないようにするため。
  // 新しいタブで開いたときなど、戻る先がなければ、ふつうのリンクとしてゲームを開く
  $('back').addEventListener('click', event => {
    const first = window.navigation ? !navigation.canGoBack : history.length < 2;
    if (first || !document.referrer.startsWith(new URL('.', location.href).href)) return;
    event.preventDefault();
    history.back();
  });

  // ---------- 始める ----------
  load(true);
  addEventListener('storage', ({ key }) => { if ([Store.RECORDS, Store.SETTINGS, null].includes(key)) load(); });   // 別のタブで記録が増えたとき。遊んでいる途中の保存では作り直さない
  addEventListener('pageshow', event => { if (event.persisted) load(); });          // 「戻る」や「進む」で、前の画面がそのまま出てきたとき
  let shown = width();
  addEventListener('resize', () => {
    if (width() === shown) return;
    shown = width();
    if (games.length === 0) return;
    drawTrends();
    if (clears.length > 0) drawShape(picked('size'));
  });
})();
