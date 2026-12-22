// 端末への保存のテスト。本物の保存場所の代わりに、同じ使い方ができる入れ物を使う。
{
  const { test, ok, equal, legalMoves } = Tests;
  const { isPractice } = Store;
  const { readGame, saveGame, restoreGame, loadRecords, finishGame, loadSettings, saveSettings } = Store;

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
    time: 61000 + deal, moves: 1, foundation: result === 'cleared' ? 52 : deal, undos: 0, steps: '5n',
  });
  const halfway = { deal: 1, version: 1, startedAt: 1797900000000, time: 500, steps: [{ move: { type: 'draw' }, at: 500 }] };

  // ---------- 途中のゲーム ----------
  test('途中の保存', '何手目で保存しても、読み込むと同じ盤面と時間に戻る', () => {
    let boards = 0;
    for (let deal = 0; deal < 20; deal++) {
      const storage = makeStorage(), steps = [], start = { version: 1, startedAt: 1797900000000 + deal };
      let game = Rules.newGame(deal);
      for (let i = 0; i < 120; i++) {
        const moves = legalMoves(game), move = moves[(i * 7 + deal) % moves.length];
        game = Rules.play(game, move);
        steps.push({ move, at: i * 1200 });
        const time = i * 1200 + deal * 11;                    // 最後の操作から、少し考えている
        saveGame(storage, { deal, ...start, time, steps });
        equal(restoreGame(readGame(storage)), { game, steps, ...start, time }, `配置${deal}の${i + 1}手目`);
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
    equal(restoreGame(readGame(storage)), { game: Rules.newGame(77), steps: [], ...start, time: 4321 });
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

  // ---------- 設定 ----------
  test('設定', '山札の位置は、はじめは右で、変えると次からその位置になる', () => {
    const storage = makeStorage();
    equal(loadSettings(storage), { stockSide: 'right' }, 'まだ変えていないとき');
    for (const stockSide of ['left', 'right', 'left']) {
      saveSettings(storage, { stockSide });
      equal(loadSettings(storage), { stockSide });
    }
  });
  test('設定', '内容が壊れていたら、はじめの設定に戻す', () => {
    for (const text of ['', '{', 'null', '3', '[]', '{}', '{"stockSide":"up"}', '{"stockSide":null}']) {
      const storage = makeStorage();
      storage.setItem('solitaire.settings', text);
      equal(loadSettings(storage), { stockSide: 'right' }, text);
    }
  });

  // ---------- 記録 ----------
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
