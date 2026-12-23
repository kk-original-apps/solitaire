// 成長レポートの計算のテスト。手で計算した答え、公表されている数値例、別の書き方の計算と照らし合わせる。
{
  const { test, ok, equal } = Tests;
  const {
    SETTLED, select, timeLeft, estimate, trend, spanFor, difference, growth,
    shapeOf, skewNoise, normal, expected, farFrom, binsFor, countIn, period, highestLeft, mean,
  } = Stats;

  const MINUTE = 60000, LIMIT = 5 * MINUTE;
  const near = (actual, expected, tolerance, label) =>
    ok(Math.abs(actual - expected) <= tolerance, `${label}：期待した値は${expected}、実際の値は${actual}`);

  // 「c2:30」は2分30秒でクリア、「s1:00」は1分で行き詰まり、「q1:00」は1分で途中でやめた、「k」は見送り
  const RESULTS = { c: 'cleared', s: 'stuck', q: 'quit', k: 'skipped' };
  function records(text, version = 2) {
    return text.split(' ').map((item, i) => {
      const [minutes = 0, seconds = 0] = item.slice(1).split(':').map(Number);
      return { deal: i, version, result: RESULTS[item[0]], time: (minutes * 60 + seconds) * 1000, moves: 100 + i };
    });
  }
  const gamesOf = text => select(records(text), false).games;

  // いつも同じ順に出る乱数
  function randomFrom(seed) {
    let state = seed;
    return () => {
      state = state + 0x6D2B79F5 | 0;
      let t = Math.imul(state ^ state >>> 15, 1 | state);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
    };
  }
  // 勝率winRateで、クリアに平均2分くらいかかるゲーム
  function randomGames(count, random, winRate = .5) {
    const spread = () => Math.exp((random() + random() + random() - 1.5) * .8);
    return Array.from({ length: count }, (_, i) => {
      const cleared = random() < winRate;
      return { no: i + 1, result: cleared ? 'cleared' : 'quit', time: Math.round((cleared ? 115 : 80) * 1000 * spread()), moves: Math.round(120 * spread()) };
    });
  }

  // ---------- 記録を選ぶ ----------
  test('記録の選び方', '練習と正式な記録を分け、見送りを除いて番号を付ける', () => {
    const all = [...records('c2:00 k s1:00', 1), ...records('k q1:00 c3:00 k k c2:00', 2)];
    const summary = ({ games, clears, skipped }) => [games.map(({ no, result }) => `${no}${result}`), clears.map(({ no }) => no), skipped];
    equal(summary(select(all, true)), [['1cleared', '2stuck'], [1], 1]);
    equal(summary(select(all, false)), [['1quit', '2cleared', '3cleared'], [2, 3], 3]);
    equal(summary(select([], false)), [[], [], 0]);
  });

  // 自動プレイヤーが、最後の1枚を組札に積むまで、117手、186.073秒でクリアした記録。97手目で、場札がすべて表向きになった
  const PLAYED = { deal: 584675761, version: 1, result: 'cleared', time: 186073, moves: 117, steps: '39ce12dz26fz16ab6n11n7n14wf18df21bd12de17gd11n24wc14n14wg13eg8eb7n18wz8n17n18wa15n26ga11gc10n38wa11ba24n7n15wd13cd18n14wz5n13n53wz13az25ea19ec28az8n24wz7n27wg18n10wz15n10dz9dz14ez13cd7n8n14wb7n19fb17wz22dz11az8dz8az10dz24az17dz10fd20az18dz29dz17fz14gz6n21wz2n21r17n32wz11n10dz16gz17gc10bz15fb13n8n11wz8n16wz9n12n10n10wc20wz17n34wz13gz18az37az28bz10wz24bz21gz17r43az17az15az14bz20fz7n6wz11az5n32wz24cz28bz20cz' };
  const OPENED = { ...PLAYED, time: 146412, moves: 97, steps: PLAYED.steps.match(/\d+\D+/g).slice(0, 97).join('') };        // そこで終えて、残りを自動の仕上げに任せた記録
  const counted = record => { const { time, moves } = select([record], Store.isPractice(record)).games[0]; return [time, moves]; };

  test('記録の選び方', 'クリアの手数には、自動で積んだ分を足し、クリアの画面に出る手数と同じにする', () => {
    const { game, past } = Steps.read(OPENED.deal, OPENED.steps);
    equal([Rules.isAllFaceUp(past[96].game), Rules.isAllFaceUp(game), game.moves], [false, true, 97], '97手目で、すべて表向きになったか');
    let end = game;
    while (!Rules.isWon(end)) end = Rules.finishStep(end).game;
    equal(end.moves, 114, 'クリアの画面に出る手数');
    equal(counted({ ...OPENED, version: 2 }), [146412, 114]);
    equal(counted({ ...OPENED, version: 1 }), [146412, 114], '練習のゲームを、自動の仕上げが付いた後に終えたとき');
  });
  test('記録の選び方', '最後の1枚まで手で積んだ練習のクリアも、同じ数え方に直す', () => {
    equal(counted(PLAYED), [146400, 114]);
  });
  test('記録の選び方', 'クリアしなかったゲームと、操作の列を読めない記録は、残っている値のまま使う', () => {
    for (const version of [1, 2]) {
      equal(counted({ ...PLAYED, version, result: 'quit' }), [PLAYED.time, PLAYED.moves], `版${version}で、途中でやめたとき`);
      equal(counted({ ...PLAYED, version, steps: '39zz' }), [PLAYED.time, PLAYED.moves], `版${version}で、読めないとき`);
    }
  });

  // ---------- 指標 ----------
  test('指標', '平均残り時間は、クリアできなかった回と、持ち時間を超えた回を0分とする', () => {
    const games = gamesOf('c2:00 s1:00 c6:00 q4:00 c5:00 c4:30');
    equal(games.map(game => timeLeft(game, LIMIT) / 1000), [180, 0, 0, 0, 0, 30]);
    equal(estimate('left', games, LIMIT).v, 35000);
  });
  test('指標', '1時間あたりのクリア数は、負けた回の時間も含めて割る', () => {
    near(estimate('rate', gamesOf('c10:00 s15:00 c5:00'), LIMIT).v, 4, 1e-12, '30分で2回');
  });
  test('指標', '勝率は全部の回で、タイムと手数の平均はクリアした回だけで計算する', () => {
    const games = gamesOf('c2:00 s9:00 c4:00 q9:00'), last = name => trend(name, games, 2, LIMIT)[3].recent.v;
    equal([estimate('wins', games, LIMIT).v, last('time'), last('moves')], [.5, 3 * MINUTE, 101]);
  });
  test('指標', '早くやめても、平均残り時間はよくならない', () => {
    const patient = gamesOf('c2:00 q8:00 c3:00 q9:00'), quick = gamesOf('c2:00 q0:01 c3:00 q0:01');
    equal(estimate('left', quick, LIMIT).v, estimate('left', patient, LIMIT).v);
  });

  // ---------- 区間 ----------
  test('95%信頼区間', '勝率の区間が、ウィルソンの方法の数値例と一致する', () => {
    const shares = [[5, 10, .2366, .7634], [0, 10, 0, .2775], [10, 10, .7225, 1], [15, 50, .1910, .4375]];
    for (const [wins, n, lo, hi] of shares) {
      const found = estimate('wins', gamesOf([...Array(wins).fill('c2:00'), ...Array(n - wins).fill('s1:00')].join(' ')), LIMIT);
      near(found.lo, lo, 6e-5, `${n}回中${wins}回の下の端`);
      near(found.hi, hi, 6e-5, `${n}回中${wins}回の上の端`);
    }
  });
  test('95%信頼区間', '平均の区間が、t分布の表を使った計算と一致する', () => {
    // 1〜nの平均は(n+1)/2、不偏分散はn(n+1)/12。右の値は、t分布表の両側5%点
    for (const [n, t] of [[10, 2.2622], [30, 2.0452], [50, 2.0096]]) {
      const games = Array.from({ length: n }, (_, i) => ({ result: 'cleared', time: i + 1, moves: 1 }));
      const { v, lo, hi } = estimate('time', games, LIMIT), half = t * Math.sqrt((n + 1) / 12);
      equal(v, (n + 1) / 2);
      near((hi - v) / half, 1, .002, `${n}回の区間の幅`);
      near(hi - v, v - lo, 1e-9, `${n}回の区間の左右`);
    }
  });
  test('95%信頼区間', '1時間あたりのクリア数の区間が、手で計算した値と一致する', () => {
    // 2分でクリアと18分で負けが5回ずつなら、1時間に3回。どの回も、3×時間とのずれは0.9回なので、標準誤差は0.3÷(1/6)＝1.8回
    const { v, lo, hi } = estimate('rate', gamesOf([...Array(5).fill('c2:00'), ...Array(5).fill('s18:00')].join(' ')), LIMIT);
    near(v, 3, 1e-12, '1時間あたり');
    near(hi - v, 2.2622 * 1.8, .008, '区間の幅の半分');
    near(hi - v, v - lo, 1e-9, '区間の左右');
  });
  test('95%信頼区間', '1回もクリアしていなくても、区間の幅が0にならない', () => {
    const games = gamesOf(Array(10).fill('s2:00').join(' '));
    const left = estimate('left', games, LIMIT), rate = estimate('rate', games, LIMIT);
    equal([left.v, left.lo, rate.v, rate.lo], [0, 0, 0, 0]);
    near(left.hi, .2775 * LIMIT, 20, '平均残り時間の上の端');          // 勝率の上の端で、すべて0秒でクリアしたとき
    near(rate.hi, .2775 * 30, .002, '1時間あたりの上の端');             // 1回2分なら、すべてクリアして1時間に30回
  });
  test('95%信頼区間', 'クリアがどれも持ち時間を超えていても、平均残り時間の区間の幅が0にならない', () => {
    const { v, lo, hi } = estimate('left', gamesOf(Array(10).fill('c6:00').join(' ')), LIMIT);
    equal([v, lo], [0, 0]);
    near(hi, .2775 * LIMIT, 20, '上の端');
  });
  test('95%信頼区間', 'クリアか負けがほとんどない期間でも、クリアする割合が偶然で動く幅より狭くならない', () => {
    // 右の値は、10回中0〜10回のときの、勝率の区間（ウィルソンの方法）の両端
    const shares = [[0, 0, .2775], [1, .0179, .4042], [2, .0567, .5098], [9, .5958, .9821], [10, .7225, 1]];
    for (const [wins, lo, hi] of shares) {
      const games = gamesOf([...Array(wins).fill('c2:00'), ...Array(10 - wins).fill('s2:00')].join(' '));
      const left = estimate('left', games, LIMIT), rate = estimate('rate', games, LIMIT), usual = 3 * MINUTE;       // クリアすると3分残り、1時間に30回遊べる
      if (wins > 5) near(left.lo, lo * usual, 20, `${wins}回クリアしたときの、平均残り時間の下の端`);
      if (wins > 5) near(rate.lo, lo * 30, .003, `${wins}回クリアしたときの、1時間あたりの下の端`);
      if (wins < 5) near(left.hi, hi * LIMIT, 20, `${wins}回クリアしたときの、平均残り時間の上の端`);                 // どれも0秒でクリアしたとき
      if (wins < 5) near(rate.hi, hi * 30, .003, `${wins}回クリアしたときの、1時間あたりの上の端`);
    }
    const few = estimate('left', gamesOf(`c4:50 c4:50 c4:50 ${Array(7).fill('s2:00').join(' ')}`), LIMIT);
    near(few.hi, 3000 + 2.2622 * 1527.5, 10, '残りが10秒ずつのクリアが3回あるときの上の端');                                      // 3回あれば、その平均を使う
  });
  test('95%信頼区間', '作った記録でくり返し調べると、約95%の割合で本当の値を含む', () => {
    const random = randomFrom(20261222), rounds = 1000, rates = [];
    for (const [winRate, least, most] of [[.5, .915, .985], [.12, .93, 1], [.92, .93, 1]]) {      // クリアか負けが少ないときは、広めになる
      const big = randomGames(200000, random, winRate);
      for (const name of ['left', 'rate', 'wins']) {
        const truth = estimate(name, big, LIMIT).v;
        for (const n of [10, 50]) {
          let hits = 0;
          for (let i = 0; i < rounds; i++) {
            const { lo, hi } = estimate(name, randomGames(n, random, winRate), LIMIT);
            if (lo <= truth && truth <= hi) hits++;
          }
          ok(hits >= least * rounds && hits <= most * rounds, `勝率${winRate}の、${name}の${n}回では、${hits / 10}%`);
          rates.push(`${Math.round(hits / 10)}%`);
        }
      }
    }
    return `含んだ割合：${rates.join('、')}`;
  });

  // ---------- 推移 ----------
  test('推移', 'どの回の値も、その回までの記録を取り出して計算し直した値と一致する', () => {
    const games = randomGames(130, randomFrom(7), .4);
    let checked = 0;
    for (const name of ['left', 'rate', 'wins', 'time', 'moves']) for (const n of [10, 30]) {
      const points = trend(name, games, n, LIMIT), clearsOnly = name === 'time' || name === 'moves';
      equal(points.length, games.length);
      points.forEach(({ game, total, recent }, i) => {
        equal(game, games[i]);
        const until = games.slice(0, i + 1).filter(({ result }) => !clearsOnly || result === 'cleared');
        if (until.length < (clearsOnly ? 1 : SETTLED)) equal(total, null);
        else if (until.length > 1) near(total / estimate(name, until, LIMIT).v, 1, 1e-9, `${name}の${i + 1}回目までの通算`);
        equal(recent, until.length < n ? null : estimate(name, until.slice(-n), LIMIT), `${name}の${i + 1}回目までの直近${n}回`);
        checked++;
      });
    }
    return `${checked.toLocaleString()}個の値で確認`;
  });
  test('推移', '通算の線は10回目から、直近10回の線も10回目から出る', () => {
    const points = trend('wins', gamesOf(Array(12).fill('c2:00').join(' ')), 10, LIMIT);
    equal([points.findIndex(({ total }) => total !== null), points.findIndex(({ recent }) => recent !== null)], [9, 9]);
  });
  test('推移', '最初のクリアから、タイムの通算の平均が出る', () => {
    equal(trend('time', gamesOf('s1:00 c2:00 q1:00 c4:00'), 10, LIMIT).map(({ total }) => total), [null, 2 * MINUTE, 2 * MINUTE, 3 * MINUTE]);
  });

  // ---------- 最初と直近の差 ----------
  test('伸びの比較', '勝率の差の区間が、Newcombeの論文の数値例と一致する', () => {
    // 80回中48回と70回中56回の差は0.2で、95%信頼区間は0.0524〜0.3339。広いほうの幅を採る
    const share = (wins, n) => estimate('wins', gamesOf([...Array(wins).fill('c1:00'), ...Array(n - wins).fill('s1:00')].join(' ')), LIMIT);
    const { diff, half } = difference(share(48, 80), share(56, 70));
    near(diff, .2, 1e-12, '差');
    near(half, .2 - .0524, 1e-4, '誤差');
    const back = difference(share(56, 70), share(48, 80));    // 逆向きに比べても、誤差は同じ
    near(back.diff, -.2, 1e-12, '逆向きの差');
    near(back.half, .2 - .0524, 1e-4, '逆向きの誤差');
  });
  test('伸びの比較', 'よくなる向きの差が誤差より大きいときだけ、「伸びた」とする', () => {
    const early = 'c4:00 s2:00 c4:10 s2:10 c3:50 s1:50 c4:05 s2:05 c3:55 s1:55', late = 'c2:00 c1:50 c2:10 c2:05 c1:55 c2:00 c1:50 c2:10 c2:05 c1:55';
    const games = (first, last) => gamesOf(`${first} ${last}`).map(game => ({ ...game, moves: Math.round(game.time / 1000) }));       // 時間が短いほど、手数も少ない
    const grew = (first, last) => ['left', 'rate', 'wins', 'time', 'moves'].map(name => growth(name, games(first, last), name === 'time' || name === 'moves' ? 5 : 10, LIMIT).grew);
    equal(grew(early, late), [true, true, true, true, true], 'よくなったとき');
    equal(grew(late, early), [false, false, false, false, false], '悪くなったとき');
    equal(grew(early, early), [false, false, false, false, false], '変わらないとき');
  });
  test('伸びの比較', '最初のn回と直近n回が重ならないときだけ比べる', () => {
    const text = [...Array(10).fill('c4:00'), 's1:00', ...Array(9).fill('c2:00')].join(' ');
    equal(growth('left', gamesOf(text), 10, LIMIT).missing, undefined);
    equal(growth('left', gamesOf(text).slice(1), 10, LIMIT), { missing: 1 });
    equal(growth('time', gamesOf(text), 10, LIMIT), { missing: 1 }, 'クリアした回だけの指標');
    const { first, last, diff } = growth('left', gamesOf(text), 10, LIMIT);
    equal([first.v, last.v, diff], [MINUTE, 2.7 * MINUTE, 1.7 * MINUTE]);
    const times = growth('time', gamesOf(`s9:00 ${text} s9:00 c2:00`), 10, LIMIT);
    equal([times.first.v, times.last.v, times.diff], [4 * MINUTE, 2 * MINUTE, -2 * MINUTE], 'クリアした回だけの指標');
  });
  test('伸びの比較', '比べる回数は、最初と直近が重ならない範囲で一番多くし、タイムと手数ではクリアした回数で決める', () => {
    const games = (clears, others) => gamesOf([...Array(clears).fill('c2:00'), ...Array(others).fill('s2:00')].join(' '));
    const spans = (clears, others) => ['left', 'rate', 'wins', 'time', 'moves'].map(name => spanFor(name, games(clears, others)));
    equal(spans(1, 0), [10, 10, 10, 10, 10]);
    equal(spans(59, 0), [10, 10, 10, 10, 10]);
    equal(spans(60, 0), [30, 30, 30, 30, 30]);
    equal(spans(60, 39), [30, 30, 30, 30, 30]);
    equal(spans(59, 41), [50, 50, 50, 10, 10]);
    equal(spans(99, 1), [50, 50, 50, 30, 30]);
    equal(spans(100, 400), [50, 50, 50, 50, 50]);
    for (const count of [20, 60, 61, 100, 101, 300]) {
      const list = games(count, 0);
      for (const name of ['wins', 'time']) equal(growth(name, list, spanFor(name, list), LIMIT).missing, undefined, `${count}回のときの${name}`);
    }
  });
  test('伸びの比較', '1回もクリアしていないときも、差の誤差は0にならない', () => {
    const games = gamesOf(Array(20).fill('s2:00').join(' '));
    for (const name of ['left', 'rate', 'wins']) {
      const { diff, half } = growth(name, games, 10, LIMIT);
      ok(diff === 0 && half > 0, `${name}の差は${diff}、誤差は${half}`);
    }
  });
  test('伸びの比較', '上達していない記録を「伸びた」とする割合は、1回の比較につき約2.5%', () => {
    const random = randomFrom(99), rounds = 1500, found = [];
    for (const name of ['left', 'rate', 'wins', 'time']) {
      let wrong = 0;
      for (let i = 0; i < rounds; i++) {
        if (growth(name, randomGames(60, random, name === 'time' ? 1 : .6), 30, LIMIT).grew) wrong++;
      }
      ok(wrong > .005 * rounds && wrong < .045 * rounds, `${name}では${(wrong / rounds * 100).toFixed(1)}%`);
      found.push(`${(wrong / rounds * 100).toFixed(1)}%`);
    }
    return `割合：${found.join('、')}`;
  });

  // ---------- クリアタイムの分布 ----------
  test('クリアタイムの分布', '平均、標準偏差、歪度が、手で計算した値と一致する', () => {
    const { n, mean: average, sd, skew } = shapeOf([1, 2, 3, 4, 10]);     // 偏差の2乗の合計は50、3乗の合計は180
    equal([n, average], [5, 4]);
    near(sd, Math.sqrt(50 / 4), 1e-12, '標準偏差');
    near(skew, 36 / 10 ** 1.5, 1e-12, '歪度');
    near(shapeOf([1, 2, 3, 4, 5]).skew, 0, 1e-12, '左右対称なときの歪度');
  });
  test('クリアタイムの分布', '回数が足りなくて求められない値は、nullにする', () => {
    equal(shapeOf([5]), { n: 1, mean: 5, sd: null, skew: null });
    equal(shapeOf([4, 6]), { n: 2, mean: 5, sd: Math.sqrt(2), skew: null });
    equal(shapeOf([1, 2, 3, 10]).skew, null, '4回だけのときの歪度');
    equal(shapeOf([5, 5, 5, 5, 5]), { n: 5, mean: 5, sd: 0, skew: null }, 'どれも同じタイムのとき');
  });
  test('クリアタイムの分布', '正規分布の歪度が偶然で動く幅は、作った記録の幅と合う', () => {
    const random = randomFrom(5), n = 50, rounds = 2000;
    const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    let inside = 0;
    for (let i = 0; i < rounds; i++) if (Math.abs(shapeOf(Array.from({ length: n }, gauss)).skew) <= skewNoise(n)) inside++;
    near(inside / rounds, .95, .015, '幅に収まる割合');
  });
  test('クリアタイムの分布', '曲線の下の面積が、棒の面積の合計と同じになる', () => {
    const shape = { n: 80, mean: 120000, sd: 25000 }, width = 10000, step = 100;
    let area = 0;
    for (let x = -100000; x < 340000; x += step) area += normal(shape, width, x + step / 2) * step;
    near(area / (shape.n * width), 1, 1e-6, '面積の比');
  });
  test('クリアタイムの分布', '正規分布で入るはずの回数が、正規分布表と一致する', () => {
    // 平均から標準偏差の1倍、2倍、3倍までに入る割合の半分は、0.34134、0.47725、0.49865
    const shape = { n: 1000, mean: 120000, sd: 25000 };
    for (const [times, share] of [[1, .34134], [2, .47725], [3, .49865]]) near(expected(shape, 120000, 120000 + times * 25000), 1000 * share, .01, `標準偏差の${times}倍まで`);
    near(expected(shape, 170000, Infinity), 1000 * (.5 - .47725), .01, '標準偏差の2倍より上');
    near(expected(shape, 0, 30000), .16, .01, '離れたところ');
    equal([expected(shape, 900000, 910000), expected(shape, 900000, Infinity)], [0, 0], 'ずっと離れたところ');
  });
  test('クリアタイムの分布', '棒の幅は、20本以内に収まる一番短いきりのよい時間にする', () => {
    for (const [longest, width, count] of [[99, 5, 20], [100, 10, 11], [134, 10, 14], [199.9, 10, 20], [299, 15, 20], [529, 30, 18], [1300, 120, 11]]) {
      const bins = binsFor([longest * 1000, longest * 1000]);
      equal(bins, { width: width * 1000, count, open: false }, `一番長いタイムが${longest}秒`);
    }
  });
  test('クリアタイムの分布', 'クリアが少なくても、正規分布の曲線が右端で切れない', () => {
    const times = [107000, 147000], bins = binsFor(times), shape = shapeOf(times);                                       // 平均127秒、標準偏差28.3秒
    equal(bins, { width: 15000, count: 15, open: false });                 // 127+3×28.3＝211.9秒までを含む
    ok(normal(shape, bins.width, bins.width * bins.count) < .015 * normal(shape, bins.width, shape.mean));
    equal(binsFor([120000]), { width: 10000, count: 13, open: false }, 'クリアが1回だけのとき');
  });
  test('クリアタイムの分布', 'どんなに長いタイムでも、棒は20本以内に収まる', () => {
    for (const [minutes, width, count] of [[199, 10, 20], [200, 20, 11], [250, 20, 13], [400, 30, 14], [1e9, 50000010, 20]]) {
      equal(binsFor([minutes * MINUTE, minutes * MINUTE]), { width: width * MINUTE, count, open: false }, `${minutes}分のとき`);
    }
  });
  test('クリアタイムの分布', '飛び抜けて長いゲームが1つあっても、棒の幅はあまり変わらず、右端の棒に入る', () => {
    const usual = Array.from({ length: 21 }, (_, i) => (110 + i) * 1000), far = [...usual, 3 * 3600000];
    equal([farFrom(usual), farFrom(far), farFrom([3, 1, 2]), farFrom([4, 1, 2, 3])], [480000, 482000, 8, 10]);
    equal(binsFor(usual), { width: 10000, count: 14, open: false });
    const bins = binsFor(far), counts = countIn(bins, far);
    equal(bins, { width: 30000, count: 17, open: true });
    equal([counts.reduce((a, b) => a + b), counts[counts.length - 1]], [22, 1]);
    const openWith = longest => binsFor([...usual, longest]).open;                                  // 棒は510秒まで
    equal([509999, 510000].map(openWith), [false, true], '右端の棒の終わりと、ちょうど同じとき');
  });
  test('クリアタイムの分布', 'どのタイムも、含まれるはずの棒に1回ずつ入る', () => {
    const values = randomGames(400, randomFrom(3), 1).map(({ time }) => time), bins = binsFor(values), counts = countIn(bins, values);
    counts.forEach((count, i) => {
      equal(count, values.filter(value => value >= i * bins.width && (value < (i + 1) * bins.width || i === bins.count - 1)).length, `${i + 1}本目`);
    });
    equal(countIn({ width: 5000, count: 3 }, [0, 4999, 5000, 14999, 15000, 99999]), [2, 1, 3]);
  });
  test('クリアタイムの分布', '同じ期間に途中でやめたゲームを集める', () => {
    const { games, clears } = select(records('q1:00 c2:00 q3:00 s3:00 c4:00 q5:00 c6:00 q7:00'), false);
    const show = (start, end) => { const found = period(games, clears, start, end); return [found.clears.map(({ no }) => no), found.quits.map(({ no }) => no)]; };
    equal(show(0, 3), [[2, 5, 7], [1, 3, 6, 8]], '全部');
    equal(show(0, 2), [[2, 5], [1, 3]], '最初の2回');
    equal(show(1, 3), [[5, 7], [3, 6, 8]], '直近の2回');
  });

  // ---------- 途中でやめたことの影響 ----------
  test('途中でやめた影響', 'やめた直後にクリアできていたとしたときの、平均残り時間を求める', () => {
    equal(highestLeft(gamesOf('c2:00 q1:00 s1:00 q9:00'), LIMIT), mean([3, 4, 0, 0]) * MINUTE);
  });
}
