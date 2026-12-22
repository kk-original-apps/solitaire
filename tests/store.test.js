// 端末への保存のテスト。本物の保存場所の代わりに、同じ使い方ができる入れ物を使う。
{
  const { test, ok, equal, legalMoves } = Tests;
  const { readGame, saveGame, restoreGame, loadRecords, finishGame } = Store;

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
  const record = (deal, won = true) => ({ endedAt: 1797900000000 + deal, won, time: 61000 + deal, moves: 100 + deal, foundation: won ? 52 : deal, undos: 0, deal });
  const draw = { type: 'draw' };

  // ---------- 途中のゲーム ----------
  test('途中の保存', '何手目で保存しても、読み込むと同じ盤面と時間に戻る', () => {
    let boards = 0;
    for (let deal = 0; deal < 20; deal++) {
      const storage = makeStorage(), plays = [];
      let game = Rules.newGame(deal);
      for (let i = 0; i < 120; i++) {
        const moves = legalMoves(game), move = moves[(i * 7 + deal) % moves.length];
        game = Rules.play(game, move);
        plays.push(move);
        saveGame(storage, { deal, plays, time: i * 1234 });
        equal(restoreGame(readGame(storage)), { game, plays, time: i * 1234 }, `配置${deal}の${i + 1}手目`);
        boards++;
      }
    }
    return `${boards.toLocaleString()}個の盤面で確認`;
  });
  test('途中の保存', '保存していなければ、続きはない', () => {
    equal([readGame(makeStorage()), restoreGame(null)], [null, null]);
  });
  test('途中の保存', '内容が壊れていたら、続きはないものとして扱う', () => {
    const good = { deal: 1, plays: [draw], time: 0 };
    ok(restoreGame(JSON.stringify(good)), '正しい内容まで読めません');
    const broken = ['', '{', '[]', 'null', '3', '{}', ...[
      { deal: -1 }, { deal: '1' }, { plays: null }, { plays: [{}] }, { time: null }, { time: -1 }, { time: undefined },
      { plays: [{ type: 'recycle' }] },                       // 山札が残っているのに戻している
      { plays: Array(25).fill(draw) },                        // 24枚しかない山札を25回めくっている
    ].map(change => JSON.stringify({ ...good, ...change }))];
    for (const text of broken) equal(restoreGame(text), null, text);
  });

  // ---------- 記録 ----------
  test('記録', '1件ずつ後ろに加わり、通し番号が返る', () => {
    const storage = makeStorage(), all = [record(5), record(3, false), record(9)];
    equal(loadRecords(storage), []);
    equal(all.map(r => finishGame(storage, r)), [1, 2, 3]);
    equal(loadRecords(storage), all);
  });
  test('記録', '記録すると、途中のゲームは消える', () => {
    const storage = makeStorage();
    saveGame(storage, { deal: 1, plays: [draw], time: 0 });
    finishGame(storage, record(1));
    equal(readGame(storage), null);
  });
  test('記録', 'これまでの記録を読めないときは、上書きしない', () => {
    for (const text of ['', '[{"won":tr', 'null', '{}']) {
      const storage = makeStorage();
      storage.setItem('solitaire.records', text);
      saveGame(storage, { deal: 1, plays: [draw], time: 0 });
      ok(throws(() => finishGame(storage, record(1))), `「${text}」に記録できたことになっています`);
      equal(storage.getItem('solitaire.records'), text);
      ok(readGame(storage) !== null, '記録できなかったのに、途中のゲームが消えています');
    }
  });
  test('記録', '空き容量がなくて記録できないときは、途中のゲームを残す', () => {
    const storage = makeStorage({ full: 'solitaire.records' });
    saveGame(storage, { deal: 1, plays: [draw], time: 0 });
    ok(throws(() => finishGame(storage, record(1))), '記録できたことになっています');
    ok(readGame(storage) !== null, '途中のゲームが消えています');
  });
}
