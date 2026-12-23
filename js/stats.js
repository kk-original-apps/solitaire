// 成長レポートに載せる数字の計算。
//
// 終わったゲームの記録（store.jsの書き方）から、指標の値と95%信頼区間、最初と直近の差、クリアタイムの分布を求める。
// 時間の単位はミリ秒。「区間」は、値vと、95%信頼区間の両端loとhiを組にした { v, lo, hi } で表す。

const Stats = ((Rules, Steps, Store) => {
  'use strict';

  const sum = list => list.reduce((total, x) => total + x, 0);
  const mean = list => sum(list) / list.length;
  const isClear = game => game.result === 'cleared';

  // クリアの時間と手数を、どの記録も同じ数え方にそろえる。時間は、場札がすべて表向きになるまで。
  // 手数は、記録に残っている手で動かした分に、その後で自動で積んだ分（1枚を1手とする）を足す。
  // 版1では、最後の1枚まで手で積み、そこまでの時間と手数を残していたので、場札がすべて表向きになったところから求め直す
  function asCounted(record) {
    const whole = { ...record, moves: record.moves + Store.autoMoves(record) };
    if (!Store.isPractice(record)) return whole;
    try {
      const { steps, past } = Steps.read(record.deal, record.steps), moves = past.findIndex(({ game }) => Rules.isAllFaceUp(game));
      return moves > 0 ? { ...record, moves: moves + 52 - sum(past[moves].game.foundation), time: steps[moves - 1].at - steps[0].at } : whole;
    } catch {
      return whole;
    }
  }

  // 練習か正式かのどちらかの記録を選ぶ。gamesは、見送りを除いて、何回目の試行か（no）を付けたもの。skippedは見送った回数
  function select(records, practice) {
    const dealt = records.filter(record => Store.isPractice(record) === practice);
    const games = dealt.filter(({ result }) => result !== 'skipped').map((record, i) => ({ ...(isClear(record) ? asCounted(record) : record), no: i + 1 }));
    return { games, clears: games.filter(isClear), skipped: dealt.length - games.length };
  }

  // ---------- 指標 ----------
  // クリアしたときに余っていた時間。クリアできなかったゲームと、持ち時間（limit）を超えたゲームは0
  const timeLeft = (game, limit) => isClear(game) ? Math.max(0, limit - game.time) : 0;

  // どの指標も、分子の合計を分母の合計で割った値。平均なら、分母は1回につき1になる。
  //   top, bottom  1ゲームの分子と分母
  //   most         1ゲームの分子がとりうる、一番大きい値
  //   clearsOnly   クリアした回だけで計算するか
  //   better       増えるとよいなら1、減るとよいなら-1
  const one = () => 1, cleared = game => isClear(game) ? 1 : 0;
  const METRICS = {
    left: { top: timeLeft, bottom: one, most: limit => limit, better: 1 },                 // 平均残り時間
    rate: { top: cleared, bottom: game => game.time / 3600000, most: one, better: 1 },     // 1時間あたりのクリア数
    wins: { top: cleared, bottom: one, most: one, better: 1 },                             // 勝率
    time: { top: game => game.time, bottom: one, clearsOnly: true, better: -1 },           // クリアタイムの平均
    moves: { top: game => game.moves, bottom: one, clearsOnly: true, better: -1 },         // 手数の平均
  };

  // ---------- 区間 ----------
  const Z = 1.96;                                           // 正規分布の両側5%点
  const t95 = df => Z + 2.372 / df + 2.823 / df ** 2;       // t分布の両側5%点。自由度が9以上なら、誤差は0.2%以内

  // n回のうちの割合vの区間（ウィルソンの方法）。割合が0や1のときも、幅が0にならない
  function shareOf(v, n) {
    const k = 1 + Z * Z / n, middle = (v + Z * Z / (2 * n)) / k;
    const half = Z * Math.sqrt(v * (1 - v) / n + (Z / (2 * n)) ** 2) / k;
    return { v, lo: middle - half, hi: middle + half };
  }

  // gamesの全部を使った、指標の区間。2回以上が必要
  function estimate(name, games, limit) {
    const { top, bottom, most } = METRICS[name], n = games.length;
    const tops = games.map(game => top(game, limit)), bottoms = games.map(bottom), v = sum(tops) / sum(bottoms);
    if (name === 'wins') return shareOf(v, n);
    // 比の誤差（デルタ法）。分母がすべて1なら、平均の標準誤差と同じ式になる
    const error = Math.sqrt(sum(tops.map((x, i) => (x - v * bottoms[i]) ** 2)) / (n * (n - 1))) / mean(bottoms);
    const lo = v - t95(n - 1) * error, hi = v + t95(n - 1) * error;
    if (!most) return { v, lo, hi };
    // クリアか負けがほとんどないと、散らばりから測った誤差は小さすぎる（1回もクリアしていなければ0になる）。
    // そこで、クリアする割合が偶然で動く幅（ウィルソンの方法）より狭くしない。
    // クリア1回の値は平均で代える。ただし2回以下では平均もあてにならないので、上の端では、ありうる一番大きい値にする
    const hits = tops.filter(x => x > 0), share = shareOf(hits.length / n, n), usual = hits.length > 0 ? mean(hits) : 0;
    return {
      v,
      lo: Math.min(lo, share.lo * usual / mean(bottoms)),
      hi: Math.max(hi, share.hi * (hits.length > 2 ? usual : most(limit)) / mean(bottoms)),
    };
  }

  // ---------- 推移 ----------
  const SETTLED = 10;                                       // 通算の線を描き始める回。それまでは、1回の結果で大きく動く

  // 1回ごとに、その回までの通算の値（total）と、直近n回の区間（recent）を求める。まだ出せない回はnull
  function trend(name, games, n, limit) {
    const { top, bottom, clearsOnly } = METRICS[name], counted = [];
    let tops = 0, bottoms = 0, total = null, recent = null;
    return games.map(game => {
      if (!clearsOnly || isClear(game)) {
        counted.push(game);
        tops += top(game, limit);
        bottoms += bottom(game);
        if (clearsOnly || counted.length >= SETTLED) total = tops / bottoms;
        if (counted.length >= n) recent = estimate(name, counted.slice(-n), limit);
      }
      return { game, total, recent };
    });
  }

  // ---------- 最初と直近の差 ----------
  const countsClears = name => METRICS[name].clearsOnly === true;       // クリアした回だけで数える指標か

  // 最初のn回と直近n回に使うn。2つが重ならない範囲で、一番多い回数にする。まだ重なるうちは10
  function spanFor(name, games) {
    const count = countsClears(name) ? games.filter(isClear).length : games.length;
    return [50, 30].find(n => count >= 2 * n) ?? 10;
  }

  // 差diffと、その誤差half。「diff±half」は、本当の差の95%信頼区間を含む。
  // 2つの区間から差の区間を組み立てる（勝率ならNewcombeの方法）。左右で幅が違うときは、広いほうを採る。
  function difference(first, last) {
    return {
      diff: last.v - first.v,
      half: Math.max(Math.hypot(last.v - last.lo, first.hi - first.v), Math.hypot(last.hi - last.v, first.v - first.lo)),
    };
  }

  // 最初のn回と直近n回を比べる。よくなった差が誤差より大きければ、grewがtrue。
  // 重ならずに比べられる回数にまだ足りなければ、足りない回数（missing）を返す
  function growth(name, games, n, limit) {
    const { clearsOnly, better } = METRICS[name], counted = clearsOnly ? games.filter(isClear) : games, missing = 2 * n - counted.length;
    if (missing > 0) return { missing };
    const first = estimate(name, counted.slice(0, n), limit), last = estimate(name, counted.slice(-n), limit);
    const { diff, half } = difference(first, last);
    return { first, last, diff, half, grew: diff * better > half };
  }

  // ---------- クリアタイムの分布 ----------
  // 平均、標準偏差、歪度（左右の偏り。正規分布なら0）。回数が足りなくて求められないものはnull。
  // 4回以下の歪度は、どんなタイムでも-1.2〜1.2の間にしかならず、偏りを表さないので求めない
  function shapeOf(values) {
    const n = values.length, m = mean(values), variance = mean(values.map(x => (x - m) ** 2));
    return {
      n, mean: m,
      sd: n > 1 ? Math.sqrt(variance * n / (n - 1)) : null,
      skew: n > 4 && variance > 0 ? mean(values.map(x => (x - m) ** 3)) / variance ** 1.5 : null,
    };
  }
  const skewNoise = n => Z * Math.sqrt(6 * (n - 2) / ((n + 1) * (n + 3)));      // 本当は正規分布でも、歪度が偶然で動く幅（95%）

  // 平均と分散が同じ正規分布の曲線。幅widthの棒1本あたりの回数で表すので、曲線の下の面積は、棒の面積の合計と同じになる
  const normal = ({ n, mean, sd }, width, x) => n * width * Math.exp(-(((x - mean) / sd) ** 2) / 2) / (sd * Math.sqrt(2 * Math.PI));

  // その正規分布で、fromからtoまでに入るはずの回数。toはInfinityでもよい。細かく区切って足し合わせる（台形公式）
  function expected({ n, mean, sd }, from, to) {
    const low = Math.max(from, mean - 8 * sd), high = Math.min(to, mean + 8 * sd), parts = 400, step = (high - low) / parts;
    if (step <= 0) return 0;
    let total = 0;
    for (let i = 0; i <= parts; i++) total += normal({ n, mean, sd }, step, low + i * step) * (i === 0 || i === parts ? .5 : 1);
    return total;
  }

  // これより大きい値は飛び抜けている（席を外していたときなど）とみなし、グラフの目盛りをそこまで広げない。中央値の4倍
  function farFrom(values) {
    const sorted = values.slice().sort((a, b) => a - b), middle = sorted.length >> 1;
    return 4 * (sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
  }

  // 棒の幅は、きりのよい時間（10分より長いときは10分の倍数）のうち、20本以内に収まる一番短いものにする。countは棒の本数。
  // 正規分布の曲線が途中で切れないように、少なくとも平均から標準偏差の3倍のところまでは描く。
  // 飛び抜けて長いゲームがあれば、右端の棒に含める（openがtrue）。
  const WIDTHS = [5, 10, 15, 30, 60, 120, 300, 600].map(seconds => seconds * 1000), WIDEST = 600000;
  function binsFor(values) {
    const { mean, sd } = shapeOf(values), longest = values.reduce((a, b) => Math.max(a, b)), end = Math.min(Math.max(longest, mean + 3 * sd), farFrom(values));
    const width = WIDTHS.find(w => end / w < 20) ?? WIDEST * (Math.floor(end / WIDEST / 20) + 1), count = Math.floor(end / width) + 1;
    return { width, count, open: longest >= count * width };
  }
  function countIn({ width, count }, values) {
    const counts = Array(count).fill(0);
    for (const value of values) counts[Math.min(Math.floor(value / width), count - 1)]++;
    return counts;
  }

  // クリアのstart番目からend番目の手前までと、同じ期間に途中でやめたゲーム
  function period(games, clears, start, end) {
    const from = start > 0 ? clears[start - 1].no : 0, to = end < clears.length ? clears[end - 1].no : games.length;
    return { clears: clears.slice(start, end), quits: games.slice(from, to).filter(({ result }) => result === 'quit') };
  }

  // ---------- 途中でやめたことの影響 ----------
  // 途中でやめたゲームが、どれもやめた直後にクリアできていたとしたときの、平均残り時間
  const highestLeft = (games, limit) => mean(games.map(game => timeLeft(game.result === 'quit' ? { ...game, result: 'cleared' } : game, limit)));

  return {
    SETTLED, isClear, select, timeLeft, estimate, trend, countsClears, spanFor, difference, growth,
    shapeOf, skewNoise, normal, expected, farFrom, binsFor, countIn, period, highestLeft, mean,
  };
})(...(typeof require === 'function' ? [require('./rules.js'), require('./steps.js'), require('./store.js')] : [Rules, Steps, Store]));

if (typeof module === 'object') module.exports = Stats;    // コマンドラインでテストするとき用
