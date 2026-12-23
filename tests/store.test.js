// 端末への保存のテスト。本物の保存場所の代わりに、同じ使い方ができる入れ物を使う。
{
  const { test, ok, equal, legalMoves } = Tests;
  const {
    VERSION, isPractice, readGame, openGame, saveGame, restoreGame, saveTime, loadTime,
    RESULTS, autoMoves, loadRecords, finishGame, isRecorded, newRecords, addRecords, loadSettings, saveSettings,
  } = Store;

  // fullにした名前には、空き容量がないときのように書き込めない
  function makeStorage({ full = '' } = {}) {
    const values = new Map();
    return {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => { if (key === full) throw new Error('空き容量がありません'); values.set(key, String(value)); },
      removeItem: key => { values.delete(key); },
      values,
    };
  }
  const throws = action => { try { action(); return false; } catch { return true; } };
  const record = (deal, result = 'cleared', version = 1) => ({
    deal, version, startedAt: 1797900000000 + deal, endedAt: 1797900100000 + deal, result,
    time: 61000 + deal, moves: 1, foundation: result === 'cleared' ? 52 : deal, undos: 0, stockSide: 'right', steps: '5n',
  });
  const halfway = { deal: 1, version: 1, startedAt: 1797900000000, time: 500, steps: [{ move: { type: 'draw' }, at: 500 }] };

  // ---------- 途中のゲーム ----------
  test('途中の保存', '何手目で保存しても、読み込むと同じ盤面と時間に戻り、同じところまで「1手戻す」で戻れる', () => {
    let boards = 0;
    for (let deal = 0; deal < 20; deal++) {
      const storage = makeStorage(), steps = [], past = [], start = { version: 1, startedAt: 1797900000000 + deal };
      let game = Rules.newGame(deal);
      for (let i = 0; i < 120; i++) {
        const moves = legalMoves(game), move = moves[(i * 7 + deal) % moves.length], at = i * 1200;
        if (past.length > 0 && (i * 11 + deal) % 50 < 12) {   // ときどき、何手か続けて戻す
          game = Rules.undo(game, past.pop().game);
          steps.push({ move: { type: 'undo' }, at });
        } else {
          past.push({ game, move });
          game = Rules.play(game, move);
          steps.push({ move, at });
        }
        const time = at + deal * 11;                          // 最後の操作から、少し考えている
        saveGame(storage, { deal, ...start, time, steps });
        equal(restoreGame(readGame(storage)), { game, steps, past, ...start, time }, `配置${deal}の${i + 1}手目`);
        boards++;
      }
    }
    return `${boards.toLocaleString()}個の盤面で確認`;
  });
  test('途中の保存', '保存していなければ、続きはない', () => {
    equal([readGame(makeStorage()), restoreGame(null)], [null, null]);
  });
  test('途中の保存', 'まだ1手も動かしていないゲームも、同じ配置に戻る', () => {
    const storage = makeStorage(), start = { version: 1, startedAt: 1797900000000 };
    saveGame(storage, { deal: 77, ...start, time: 4321, steps: [] });
    equal(restoreGame(readGame(storage)), { game: Rules.newGame(77), steps: [], past: [], ...start, time: 4321 });
  });
  test('途中の保存', '内容が壊れていたら、続きはないものとして扱う', () => {
    const good = { deal: 1, version: 1, startedAt: 1797900000000, time: 500, steps: '5n' };
    ok(restoreGame(JSON.stringify(good)), '正しい内容まで読めません');
    const broken = ['', '{', '[]', 'null', '3', '{}', ...[
      { deal: -1 }, { deal: '1' }, { steps: null }, { steps: undefined }, { steps: '5' }, { time: null }, { time: -1 }, { time: undefined },
      { steps: '5r' },                                        // 山札が残っているのに戻している
      { time: 400 },                                          // 最後の操作より前の時間になっている
    ].map(change => JSON.stringify({ ...good, ...change }))];
    for (const text of broken) equal(restoreGame(text), null, text);
  });

  test('途中の保存', '前の版が残した続きは、途中のゲームがないときに引き継ぎ、二度は使わない', () => {
    const storage = makeStorage(), former = JSON.stringify({ deal: 9, version: 1, startedAt: 1797900000000, time: 5000, steps: '5n' });
    equal(openGame(storage), null, '何もないとき');
    storage.setItem('solitaire.game', former);
    equal([openGame(storage), readGame(storage), storage.getItem('solitaire.game')], [former, former, null], '引き継ぐとき');
    const text = saveGame(storage, halfway);
    storage.setItem('solitaire.game', former);                // 前の版のタブが、まだ開いていて書いた
    equal([openGame(storage), storage.getItem('solitaire.game')], [text, former], '途中のゲームがあるとき');
    finishGame(storage, record(1));
    equal(storage.getItem('solitaire.game'), former, '途中のゲームを終えたとき');
    equal([openGame(storage), storage.getItem('solitaire.game')], [former, null], '途中のゲームを終えた後');
  });
  test('途中の保存', '画面を離れたときの時間は、同じゲームの同じところで開いたときだけ使う', () => {
    const storage = makeStorage(), left = { ...halfway, time: 90000 }, step = { move: { type: 'draw' }, at: 95000 };
    equal(loadTime(storage, halfway), 0, 'まだ残していないとき');
    saveTime(storage, left);
    equal(loadTime(storage, halfway), 90000, '同じところ');
    equal(loadTime(storage, { ...halfway, steps: [...halfway.steps, step] }), 0, '先へ進んだ後');
    equal(loadTime(storage, { ...halfway, steps: [] }), 0, '1手も動かしていないところ');
    equal(loadTime(storage, { ...halfway, deal: 2 }), 0, '別の配置');
    equal(loadTime(storage, { ...halfway, startedAt: halfway.startedAt + 1 }), 0, '同じ配置の別のゲーム');
    for (const text of ['', '{', 'null', '3', '[]', JSON.stringify({ ...left, steps: 1, time: null }), JSON.stringify({ ...left, steps: 1, time: '90000' })]) {
      storage.setItem('solitaire.time', text);
      equal(loadTime(storage, halfway), 0, text);
    }
  });
  test('途中の保存', '画面を離れるときの保存は、途中のゲームにも記録にも触らない', () => {
    const storage = makeStorage(), further = { ...halfway, time: 2000, steps: [...halfway.steps, { move: { type: 'draw' }, at: 1900 }] };
    const text = saveGame(storage, further);                  // 別のタブで先へ進んでいる
    saveTime(storage, { ...halfway, time: 90000 });           // 遅れていたタブが、古いところの時間を残す
    equal(readGame(storage), text);
    finishGame(storage, record(1));                           // 別のタブで終わっている
    saveTime(storage, { ...halfway, time: 90000 });
    equal([readGame(storage), loadRecords(storage).length], [null, 1]);
  });

  // ---------- 設定 ----------
  test('設定', '山札の位置は、はじめは右で、変えると次からその位置になる', () => {
    const storage = makeStorage();
    equal(loadSettings(storage).stockSide, 'right', 'まだ変えていないとき');
    for (const stockSide of ['left', 'right', 'left']) {
      saveSettings(storage, { ...loadSettings(storage), stockSide });
      equal(loadSettings(storage).stockSide, stockSide);
    }
  });
  test('設定', '持ち時間は、はじめは5分で、山札の位置とは別に変えられる', () => {
    const storage = makeStorage();
    equal(loadSettings(storage), { stockSide: 'right', limit: 5 }, 'まだ変えていないとき');
    saveSettings(storage, { ...loadSettings(storage), limit: 3 });
    saveSettings(storage, { ...loadSettings(storage), stockSide: 'left' });
    equal(loadSettings(storage), { stockSide: 'left', limit: 3 });
  });
  test('設定', '前の版で保存した設定も、そのまま使う', () => {
    const storage = makeStorage(), load = saved => { saveSettings(storage, saved); return loadSettings(storage); };
    equal(load({ stockSide: 'left' }), { stockSide: 'left', limit: 5 }, '持ち時間がなかったころ');
    equal(load({ stockSide: 'left', limit: null }), { stockSide: 'left', limit: 5 }, '持ち時間をまだ決めていなかったとき');
    equal(load({ stockSide: 'right', limit: 7 }), { stockSide: 'right', limit: 7 }, '持ち時間を決めていたとき');
  });
  test('設定', '内容が壊れていたら、はじめの設定に戻す', () => {
    for (const text of ['', '{', 'null', '3', '[]', '{}', '{"stockSide":"up"}', '{"stockSide":null,"limit":"3"}', '{"limit":0}', '{"limit":-5}', '{"limit":[1,2]}']) {
      const storage = makeStorage();
      storage.setItem('solitaire.settings', text);
      equal(loadSettings(storage), { stockSide: 'right', limit: 5 }, text);
    }
  });

  // ---------- 記録 ----------
  test('記録', '自動で積んだ枚数は、クリアしたゲームの、組札にまだなかった枚数', () => {
    const auto = (steps, result = 'cleared') => autoMoves({ result, steps });
    equal([auto('5n5az5bz'), auto('5n5az5bz5u'), auto(`${'5az'.repeat(52)}`)], [50, 51, 0]);
    equal(['stuck', 'quit', 'skipped'].map(result => auto('5n5az5q', result)), [0, 0, 0], 'クリアしなかったゲーム');
    equal([auto(undefined), auto(''), auto('5n5')], [0, 0, 0], '操作の列を読めない記録');
  });
  test('記録', '1件ずつ後ろに加わり、何回目の試行かが返る', () => {
    const storage = makeStorage(), all = [record(5), record(3, 'stuck'), record(9, 'quit')];
    equal(loadRecords(storage), []);
    equal(all.map(r => finishGame(storage, r)), [1, 2, 3]);
    equal(loadRecords(storage), all);
  });
  test('記録', '見送りは数えず、練習と正式な記録は別に数える', () => {
    const storage = makeStorage(), add = (result, version) => finishGame(storage, record(1, result, version));
    equal([add('cleared', 1), add('skipped', 1), add('stuck', 1)], [1, 1, 2], '練習');
    equal([add('skipped', 2), add('quit', 2), add('cleared', 2)], [0, 1, 2], '正式な記録');
    equal([add('quit', 1), add('cleared', 3)], [3, 3], '版が混ざったとき');
    equal(loadRecords(storage).length, 8);
    ok(isPractice({}), '版が書かれていない古い記録は、練習とします');
    ok(!isPractice({ version: VERSION }), '今の版で配ったゲームが、練習になっています');
  });
  test('記録', '記録したゲームかどうかを、配置と配った日時で見分ける', () => {
    const storage = makeStorage(), { deal, startedAt } = record(3);
    equal(isRecorded(storage, { deal, startedAt }), false, 'まだ何も記録していないとき');
    for (const other of [2, 3, 4]) finishGame(storage, record(other));
    equal([{ deal, startedAt }, { deal, startedAt: startedAt + 1 }, { deal: 5, startedAt }].map(game => isRecorded(storage, game)), [true, false, false]);
  });
  test('記録', '結果には、どれも日本語の名前がある', () => {
    equal(Object.keys(RESULTS), ['cleared', 'stuck', 'quit', 'skipped']);
  });
  test('記録', 'ファイルから読んだ記録は、まだない分だけを、終わった順のところに加える', () => {
    const storage = makeStorage(), show = () => loadRecords(storage).map(({ deal }) => deal);
    for (const deal of [2, 5, 7]) finishGame(storage, record(deal));
    const file = [record(8), record(5), record(1, 'skipped'), record(6), record(6), { ...record(2), startedAt: 5, endedAt: 1797900100003 }];
    equal(newRecords(storage, file).map(({ deal }) => deal), [8, 1, 6, 2]);
    equal(show(), [2, 5, 7], '調べただけのとき');
    addRecords(storage, file);
    equal(show(), [1, 2, 2, 5, 6, 7, 8]);
    equal(newRecords(storage, file), [], '同じファイルをもう一度読んだとき');
  });
  test('記録', 'ファイルから加えても、今ある記録の順番は変わらない', () => {
    const storage = makeStorage();
    for (const deal of [4, 2, 6]) finishGame(storage, record(deal));              // 端末の時計を、途中で戻したことがあるとき
    addRecords(storage, [record(7), record(5), record(3)]);
    equal(loadRecords(storage).map(({ deal }) => deal), [3, 4, 2, 5, 6, 7]);
  });
  test('記録', 'ファイルから加えても、今ある記録は書き換えない', () => {
    const storage = makeStorage(), mine = record(2);
    finishGame(storage, mine);
    addRecords(storage, [{ ...mine, result: 'quit', time: 1 }, record(3)]);
    equal(loadRecords(storage), [mine, record(3)]);
    const before = storage.getItem('solitaire.records');
    addRecords(storage, [{ ...mine, time: 1 }]);
    equal(storage.getItem('solitaire.records'), before);
  });
  test('記録', 'ファイルから加えるときに、これまでの記録を読めないか、空き容量がなければ、何も変えない', () => {
    for (const text of ['', '[{"won":tr', 'null', '{}']) {
      const storage = makeStorage();
      storage.setItem('solitaire.records', text);
      ok(throws(() => addRecords(storage, [record(1)])), `「${text}」に加えられたことになっています`);
      equal(storage.getItem('solitaire.records'), text);
    }
    const full = makeStorage({ full: 'solitaire.records' });
    full.values.set('solitaire.records', JSON.stringify([record(1)]));
    ok(throws(() => addRecords(full, [record(2)])), '加えられたことになっています');
    equal(loadRecords(full), [record(1)]);
  });
  test('記録', '記録すると、途中のゲームは消える', () => {
    const storage = makeStorage();
    saveGame(storage, halfway);
    finishGame(storage, record(1));
    equal(readGame(storage), null);
  });
  test('記録', 'これまでの記録を読めないときは、上書きしない', () => {
    for (const text of ['', '[{"won":tr', 'null', '{}']) {
      const storage = makeStorage();
      storage.setItem('solitaire.records', text);
      saveGame(storage, halfway);
      ok(throws(() => finishGame(storage, record(1))), `「${text}」に記録できたことになっています`);
      equal(storage.getItem('solitaire.records'), text);
      ok(readGame(storage) !== null, '記録できなかったのに、途中のゲームが消えています');
    }
  });
  test('記録', '空き容量がなくて記録できないときは、途中のゲームを残す', () => {
    const storage = makeStorage({ full: 'solitaire.records' });
    saveGame(storage, halfway);
    ok(throws(() => finishGame(storage, record(1))), '記録できたことになっています');
    ok(readGame(storage) !== null, '途中のゲームが消えています');
  });
}
