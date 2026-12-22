// 操作と時刻の書き方のテスト
{
  const { test, ok, equal, legalMoves } = Tests;
  const { write, read, isWritten, tally } = Steps;

  const draw = { type: 'draw' }, undo = { type: 'undo' }, quit = { type: 'quit' };
  const move = (from, to) => ({ type: 'move', from, to });
  const throws = action => { try { action(); return false; } catch { return true; } };

  // 規則正しく手を選んで進めた、操作と時刻の並び。時刻は0.1秒の倍数にする。ときどき、何手か続けて戻す。
  // 1手ごとに、その盤面でできるすべての動かし方をcheckに渡す
  function playOut(deal, count, check) {
    const steps = [], past = [];
    let game = Rules.newGame(deal), at = 0;
    for (let i = 0; i < count; i++) {
      const moves = legalMoves(game), back = past.length > 0 && (i * 11 + deal) % 50 < 12;
      const chosen = back ? undo : moves[(i * 7 + deal) % moves.length];
      check(moves);
      if (back) {
        game = Rules.undo(game, past.pop().game);
      } else {
        past.push({ game, move: chosen });
        game = Rules.play(game, chosen);
      }
      at += ((i * 13 + deal) % 60) * 100;
      steps.push({ move: chosen, at });
    }
    return { game, steps, past };
  }

  test('操作と時刻', '説明の例のとおりに書かれる', () => {
    const steps = [{ move: draw, at: 2500 }, { move: draw, at: 3300 }, { move: move({ pile: 'waste' }, { pile: 'tableau', col: 2 }), at: 4700 }];
    equal(write(steps), '25n8n14wc');
  });
  test('操作と時刻', 'すべての置き場所と操作が、決めた記号になる', () => {
    const letters = [
      [draw, 'n'], [{ type: 'recycle' }, 'r'], [undo, 'u'], [quit, 'q'],
      [move({ pile: 'waste' }, { pile: 'foundation' }), 'wz'],
      [move({ pile: 'tableau', col: 0, index: 3 }, { pile: 'tableau', col: 6 }), 'ag'],
      [move({ pile: 'tableau', col: 5, index: 0 }, { pile: 'foundation' }), 'fz'],
      ...['S', 'H', 'D', 'C'].map((letter, suit) => [move({ pile: 'foundation', suit }, { pile: 'tableau', col: suit }), letter + 'abcd'[suit]]),
    ];
    for (const [action, expected] of letters) equal(write([{ move: action, at: 0 }]), `0${expected}`);
  });
  test('操作と時刻', '書いた文字から、手数と、戻した回数と、やめて終わったかと、組札にあった枚数がわかる', () => {
    for (let deal = 0; deal < 30; deal++) {
      const { game, steps } = playOut(deal, 200, () => {}), text = write(steps), undos = steps.filter(({ move }) => move === undo).length;
      const home = game.foundation.reduce((sum, count) => sum + count);
      ok(isWritten(text), text);
      equal(tally(text), { moves: game.moves, undos, quit: false, home }, `配置${deal}`);
      equal(tally(`${text}7q`), { moves: game.moves, undos, quit: true, home }, `配置${deal}で、やめたとき`);
    }
    equal(tally('31q'), { moves: 0, undos: 0, quit: true, home: 0 }, '1手も動かさなかったとき');
    equal(tally('5az5bz5u5Sa5cz5dz').home, 2, '3枚積んで1枚戻し、もう1枚は「1手戻す」で戻したとき');
  });
  test('操作と時刻', '書いて読むと、同じ盤面、同じ操作、同じ時刻に戻り、同じところまで「1手戻す」で戻れる', () => {
    let count = 0, groups = 0;
    const kinds = new Set();
    // まとめて動かした枚数を書かなくてよいのは、できる操作どうしの記号が、どの盤面でも重ならないから
    const check = moves => {
      const letters = moves.map(move => write([{ move, at: 0 }]));
      ok(new Set(letters).size === letters.length, `違う操作が、同じ記号になっています：${letters.join(' ')}`);
    };
    for (let deal = 0; deal < 150; deal++) {
      const played = playOut(deal, 200, check), { steps } = played;
      equal(read(deal, write(steps)), played, `配置${deal}`);
      for (const { move } of steps) {
        kinds.add(move.type === 'move' ? `${move.from.pile}→${move.to.pile}` : move.type);
        if (move.from?.index > 0) groups++;
      }
      count += steps.length;
    }
    equal([...kinds].sort(), ['draw', 'foundation→tableau', 'recycle', 'tableau→foundation', 'tableau→tableau', 'undo', 'waste→foundation', 'waste→tableau'], '試した操作の種類');
    ok(groups > 100, `列の途中から動かした操作が、${groups}個しかありません`);
    return `${count.toLocaleString()}個の操作で確認`;
  });
  test('操作と時刻', '1手戻すと、盤面と手数は戻るが、戻したことも操作の1つとして時刻と一緒に残る', () => {
    const { game, steps, past } = read(3, '10n5n42u');
    equal([game, past.length], [read(3, '10n').game, 1]);
    equal([steps.length, steps[2]], [3, { move: undo, at: 5700 }]);
    equal(read(3, '10n5n42u8u').game, Rules.newGame(3), '配った直後まで戻したとき');
  });
  test('操作と時刻', '0.1秒より細かい時間は、何手続けても合計がずれない', () => {
    const steps = Array.from({ length: 24 }, (_, i) => ({ move: draw, at: (i + 1) * 166.6 })), back = read(1, write(steps)).steps;
    back.forEach(({ at }, i) => ok(at <= steps[i].at && steps[i].at - at < 100, `${i + 1}手目の時刻が、${steps[i].at}から${at}に変わりました`));
    equal(write(back), write(steps), '読んだものを書き直しても、同じになります');
  });
  test('操作と時刻', 'やめた時刻も残り、盤面は変わらない', () => {
    const { game, steps } = read(3, '10n5n42q');
    equal([game.moves, steps.length, steps[2]], [2, 3, { move: quit, at: 5700 }]);
    equal(read(3, '35q').steps, [{ move: quit, at: 3500 }], '1手も動かさなかったとき');
  });
  test('操作と時刻', '読めない文字や、ルールに反する操作があれば、例外が起きる', () => {
    const broken = ['n', '5', '5x', '5n ', ' 5n', '5n5', '-5n', '5nn', '5zz', '5az5', 'null',
      '5r',                                      // 山札が残っているのに戻している
      '5n'.repeat(25),                           // 24枚しかない山札を25回めくっている
      '5Sa',                                     // 空の組札から動かしている
      '5ab5ab5ab5ab5ab5ab5ab5ab',                // 置けないカードを動かしている
      '5u', '5n5u5u',                            // 戻せる手がないのに戻している
    ];
    for (const text of broken) ok(throws(() => read(1, text)), `「${text}」を読めたことになっています`);
    ok(throws(() => read(-1, '5n')), '正しくない配置の番号を読めたことになっています');
    equal(read(1, '').steps, [], 'まだ1手も動かしていないとき');
  });
}
