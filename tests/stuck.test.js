// 行き詰まりの判定と、クリアまで進められるかのテスト
{
  const { test, ok, equal, board, legalMoves } = Tests;
  const { newGame, canPlay, play, isWon, isAllFaceUp } = Rules;
  const { search, canFlipMore, isStuck } = Stuck;

  // ---------- 手で作った盤面 ----------
  // 1列目だけに裏向きのカードがあり、一番手前の♠5を動かせれば1枚めくれる。
  test('行き詰まり', '♠5を載せられる赤の6が見えていなければ、行き詰まり', () => {
    ok(isStuck(board({ columns: ['♠5', '♥9'], stock: '♣2 ♦J' })), '行き詰まりになりません');
  });
  test('行き詰まり', '赤の6が山札にあっても、それを置く場所がなければ行き詰まり', () => {
    ok(isStuck(board({ columns: ['♠5', '♥9'], stock: '♣2 ♦J ♥6' })), '行き詰まりになりません');
  });
  test('行き詰まり', '山札の♥6を♣7に載せれば♠5を動かせるので、行き詰まりではない', () => {
    equal(canFlipMore(board({ columns: ['♠5', '♣7'], stock: '♣2 ♥6' })), 'yes');
  });
  test('行き詰まり', '山札のカードを2枚はさめば♠5を動かせるので、行き詰まりではない', () => {
    equal(canFlipMore(board({ columns: ['♠5', '♦8'], stock: '♥6 ♣2 ♣7' })), 'yes');
  });
  test('行き詰まり', '組札の♥6を♣7に戻せば♠5を動かせるので、行き詰まりではない', () => {
    equal(canFlipMore(board({ columns: ['♠5', '♣7'], stock: '♣2', foundation: { '♥': 6 } })), 'yes');
  });
  test('行き詰まり', '♥6に載った♣5を♦6へ移せば♥6を組札に置けるので、行き詰まりではない', () => {
    equal(canFlipMore(board({ columns: ['♥6 ♣5', '♠7 ♦6'], foundation: { '♥': 5 } })), 'yes');
  });
  test('行き詰まり', 'Kの下のカードは、空いた列があればめくれ、なければめくれない', () => {
    equal(canFlipMore(board({ columns: ['♠K', '♥2', '♦2', '♥4', '♦4', '♥6'] })), 'yes', '空いた列が1つあるとき');
    equal(canFlipMore(board({ columns: ['♠K', '♥2', '♦2', '♥4', '♦4', '♥6', '♦6'] })), 'no', '空いた列がないとき');
  });
  test('行き詰まり', '裏向きのカードが残っていなければ、行き詰まりにはならない', () => {
    ok(!isStuck(board({ columns: ['♠K', '♥K', '♦K', '♣K'], foundation: { '♠': 12, '♥': 12, '♦': 12, '♣': 12 } })), '行き詰まりになっています');
  });

  test('行き詰まり', '調べきれなかったときは、間違った知らせを出さない', () => {
    const game = board({ columns: ['♠5', '♥9', '♣10 ♦9'], stock: '♣2 ♦J ♠8 ♣8 ♥7' });
    ok(isStuck(game), '本来は行き詰まりの盤面です');
    equal(canFlipMore(game, 1), 'unknown', '1局面であきらめたとき');
    ok(!isStuck(game, 1), '調べきれていないのに知らせてしまいます');
  });

  // 調べることが特に多い行き詰まりの盤面。前もって、たくさんのゲームの中から選んである
  const HEAVY = [6200968, '0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0n0cz0r0n0wz0bd0bz0az0ea0ea0ga0n0n0n0n0n0n0n0n0n0n0n0n0n0n0wa0da0dc0dz0ce0ef0ez'];
  test('行き詰まり', '時間がかかる盤面では、画面の動きが止まらないように、こまめに区切って調べる', () => {
    const work = search(Steps.read(...HEAVY).game);
    let count = 1, step = work.next();
    for (; !step.done; step = work.next()) count++;
    equal(step.value, 'no');
    ok(count > 100, `${count}回にしか区切っていません`);
    return `${count}回に区切って確認`;
  });

  // ---------- 自動プレイで、別の調べ方と答え合わせ ----------
  // 速さは気にせず、本物のルール（canPlayとplay）だけを使って、できる手をすべて試す。
  // 山札は何度でもめくれるので、残りのどのカードも、めくり札の一番手前に出せるものとして扱う。
  const hiddenCount = game => game.tableau.reduce((sum, { down }) => sum + down.length, 0);
  const targets = [{ pile: 'foundation' }, ...Array.from({ length: 7 }, (_, col) => ({ pile: 'tableau', col }))];

  function searchPlainly(game, limit) {
    const before = hiddenCount(game);
    const keyOf = g => g.tableau.map(({ down, up }) => (down.length > 0 ? '裏' : '') + up.join()).sort().join('/') + '|' + g.foundation.join();
    const seen = new Set([keyOf(game)]), queue = [game];
    for (const now of queue) {
      if (seen.size > limit) return { answer: 'unknown' };
      const tries = legalMoves(now).filter(m => m.type === 'move').map(m => [now, m]);
      const pool = [...now.stock, ...now.waste];
      for (const top of pool) {
        const view = { ...now, stock: [], waste: [...pool.filter(c => c !== top), top] };
        for (const to of targets) {
          const m = { type: 'move', from: { pile: 'waste' }, to };
          if (canPlay(view, m)) tries.push([view, m]);
        }
      }
      for (const [view, m] of tries) {
        const next = play(view, m);
        if (hiddenCount(next) < before) return { answer: 'yes', next };
        const key = keyOf(next);
        if (!seen.has(key)) { seen.add(key); queue.push(next); }
      }
    }
    return { answer: 'no' };
  }

  // 裏向きのカードをめくれる手順を探しては進める、機械的な自動プレイ。
  // 素朴な調べ方でも短時間で調べきれる配置を、前もって480ゲームの中から選んである。
  const STUCK_DEALS = [9, 26, 38, 92, 128, 134, 185, 196, 208, 224, 260, 263, 282, 308, 337, 343, 359, 376, 408, 454, 461, 479];
  const CLEAR_DEALS = [1, 30, 97, 172, 180, 192, 212, 221, 230, 238, 240, 269, 276, 293, 303, 307, 317, 319, 358, 363, 387, 421, 433, 470];

  function autoPlay(deal) {
    const positions = [];
    let game = newGame(deal);
    while (!isAllFaceUp(game)) {
      const { answer, next } = searchPlainly(game, 3000);
      positions.push({ game, answer });
      if (answer !== 'yes') return { positions, finished: null };
      game = next;
    }
    return { positions, finished: game };
  }
  let cache = null;
  const autoPlays = () => cache = cache || [...STUCK_DEALS, ...CLEAR_DEALS].map(autoPlay);

  test('行き詰まり', '46ゲームの自動プレイの全局面で、1手ずつ試す別の調べ方と答えが一致する', () => {
    let same = 0, stuck = 0;
    for (const { positions } of autoPlays()) for (const { game, answer } of positions) {
      equal(canFlipMore(game), answer, `配置${game.deal}`);
      equal(isStuck(game), answer === 'no', `配置${game.deal}の知らせ`);
      same++;
      if (answer === 'no') stuck++;
    }
    equal(stuck, STUCK_DEALS.length, '行き詰まりで終わったゲームの数');
    return `${same}局面で一致（うち行き詰まり${stuck}局面）`;
  });
  test('行き詰まり', '裏向きのカードの中身を入れ替えても、答えは変わらない（中身をのぞいていない）', () => {
    let count = 0;
    for (const { positions } of autoPlays()) for (const { game } of positions) {
      const hidden = game.tableau.flatMap(c => c.down).reverse();
      const swapped = { ...game, tableau: game.tableau.map(c => ({ down: c.down.map(() => hidden.pop()), up: c.up })) };
      const reversed = { ...swapped, tableau: swapped.tableau.map(c => ({ down: [...c.down].reverse(), up: c.up })) };
      equal(canFlipMore(reversed), canFlipMore(game), `配置${game.deal}`);
      count++;
    }
    return `${count}局面で確認`;
  });

  // ---------- クリアまで ----------
  test('クリアまで', '場札がすべて表向きになったゲームは、積める札を積むだけで必ずクリアできる', () => {
    let won = 0;
    for (const { finished } of autoPlays()) {
      if (!finished) continue;
      let game = finished;
      for (let i = 0; i < 3000 && !isWon(game); i++) {
        const fronts = game.tableau.map((c, col) => ({ pile: 'tableau', col, index: c.up.length - 1 }));
        const home = [{ pile: 'waste' }, ...fronts].map(from => ({ type: 'move', from, to: { pile: 'foundation' } })).find(m => canPlay(game, m));
        game = play(game, home || (game.stock.length > 0 ? { type: 'draw' } : { type: 'recycle' }));
      }
      ok(isWon(game), `配置${game.deal}がクリアできません`);
      won++;
    }
    equal(won, CLEAR_DEALS.length, '最後まで進んだゲームの数');
    return `${won}ゲームを最後まで進めてクリア`;
  });
}
