// ルールのテスト。1項目が、仕様書の決まりごと1つに対応する。
{
  const { test, ok, equal, card, names, board, legalMoves, checkBoard } = Tests;
  const { newGame, shuffledDeck, canPlay, play, undo, moveForTap, isWon, isAllFaceUp, finishStep, nameOf, rankOf, suitOf } = Rules;

  const ALL = Array.from({ length: 52 }, (_, c) => c);
  const draw = { type: 'draw' }, recycle = { type: 'recycle' };
  const move = (from, to) => ({ type: 'move', from, to });
  const waste = { pile: 'waste' }, foundation = { pile: 'foundation' };
  const column = (col, index = 0) => ({ pile: 'tableau', col, index });
  const up = (game, col) => names(game.tableau[col].up);
  // めくり札のmovingを、場札のtargetの上に置けるか
  const canStack = (moving, target) => canPlay(board({ columns: [target], waste: moving }), move(waste, column(0)));

  // ---------- 配り方 ----------
  test('配り方', '52枚のカードが1枚ずつある', () => {
    for (let deal = 0; deal < 200; deal++) checkBoard(newGame(deal));
  });
  test('配り方', '場札は左の列から1枚、2枚、……、7枚で、一番手前だけが表向き', () => {
    equal(newGame(1).tableau.map(c => [c.down.length, c.up.length]), [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]]);
  });
  test('配り方', '残りの24枚が山札になり、めくり札と組札は空', () => {
    const game = newGame(1);
    equal([game.stock.length, game.waste.length, game.foundation, game.moves], [24, 0, [0, 0, 0, 0], 0]);
  });
  test('配り方', '番号が違えば、配置も違う（10,000個の番号で確認）', () => {
    const seen = new Set();
    for (let deal = 0; deal < 10000; deal++) seen.add(shuffledDeck(deal).join());
    equal(seen.size, 10000);
  });
  // 記録には配置の番号だけを残すので、対応が変わると、過去の記録から配置を再現できなくなる。
  test('配り方', '番号と配置の対応は、これからも変わらない', () => {
    equal(names(shuffledDeck(1)), '♥A ♣A ♣5 ♥K ♥J ♥9 ♥8 ♦9 ♣2 ♥Q ♥7 ♣3 ♠8 ♦J ♠2 ♥6 ♣4 ♣10 ♣7 ♠A ♥2 ♠Q ♦2 ♥5 ♥4 ♣Q ♦3 ♦8 ♠6 ♠J ♦10 ♠4 ♣J ♦A ♠9 ♦Q ♠10 ♣K ♦4 ♠3 ♣6 ♣9 ♥3 ♣8 ♦5 ♠K ♠5 ♦K ♠7 ♦6 ♥10 ♦7');
    equal(names(shuffledDeck(4294967295)), '♥6 ♠K ♥7 ♠J ♠8 ♦8 ♣4 ♠6 ♥A ♦7 ♥2 ♠10 ♣7 ♦J ♦10 ♦Q ♦A ♥4 ♠9 ♣10 ♣6 ♣2 ♣K ♦K ♥10 ♦6 ♦3 ♥3 ♣J ♣A ♥8 ♠Q ♣3 ♠4 ♥9 ♣8 ♥5 ♣5 ♣Q ♥Q ♣9 ♦2 ♦4 ♠A ♦5 ♦9 ♠5 ♠2 ♠3 ♥K ♠7 ♥J');
  });
  test('配り方', 'どのカードも、どの位置にも同じくらいの回数で出る（52,000回配って確認）', () => {
    const DEALS = 52000, count = new Int32Array(52 * 52), expected = DEALS / 52;
    for (let deal = 0; deal < DEALS; deal++) shuffledDeck(deal).forEach((c, position) => { count[position * 52 + c]++; });
    // カイ二乗検定。偏りがなければ、zはおよそ-4〜4に収まる。
    const chi2 = count.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0) * 51 / 52;
    const z = (chi2 - 51 * 51) / Math.sqrt(2 * 51 * 51);
    ok(Math.abs(z) < 4, `偏りがあります（z = ${z.toFixed(2)}）`);
    return `2,704通りの組み合わせが、それぞれ${Math.min(...count)}〜${Math.max(...count)}回（期待は1,000回）`;
  });
  test('配り方', 'となりの番号どうしでも、配置は似ていない', () => {
    let same = 0;
    for (let deal = 0; deal < 10000; deal++) {
      const next = shuffledDeck(deal + 1);
      shuffledDeck(deal).forEach((c, i) => { if (c === next[i]) same++; });
    }
    ok(Math.abs(same / 10000 - 1) < .05, `同じ位置に同じカードが平均${same / 10000}枚あります`);
    return `同じ位置に同じカードが来るのは平均${(same / 10000).toFixed(2)}枚（偶然なら1枚）`;
  });

  // ---------- 山札 ----------
  test('山札', '1枚ずつめくれて、めくったカードがめくり札の一番手前になる', () => {
    const game = play(play(board({ stock: '♠2 ♥3 ♦4' }), draw), draw);
    equal([names(game.stock), names(game.waste)], ['♠2', '♦4 ♥3']);
  });
  test('山札', '最後までめくってから戻すと、同じ順番でもう一度めくれる', () => {
    let game = newGame(1);
    const round = () => { const order = []; while (canPlay(game, draw)) { game = play(game, draw); order.push(game.waste[game.waste.length - 1]); } return order; };
    const first = round();
    equal(first.length, 24);
    for (let i = 0; i < 20; i++) { game = play(game, recycle); equal(round(), first, `${i + 2}周目`); }
  });
  test('山札', '山札が残っている間は、めくり札を戻せない', () => {
    ok(!canPlay(board({ stock: '♠2', waste: '♥3' }), recycle), '戻せてしまいます');
  });
  test('山札', '山札もめくり札も空なら、めくることも戻すこともできない', () => {
    const game = board({ columns: ['♠5'] });
    ok(!canPlay(game, draw) && !canPlay(game, recycle), '操作できてしまいます');
  });
  test('山札', '「ひととおり見た」ことになるのは、最後の1枚をめくったとき', () => {
    let game = newGame(1);
    for (let i = 0; i < 23; i++) game = play(game, draw);
    ok(!game.stockSeen, '23枚目で見終わったことになっています');
    game = play(game, draw);
    ok(game.stockSeen && play(game, recycle).stockSeen, '24枚目をめくっても、見終わったことになりません');
  });

  // ---------- 場札 ----------
  test('場札', '赤の8の上に、黒の7を置ける', () => {
    for (const moving of ['♠7', '♣7']) for (const target of ['♥8', '♦8']) ok(canStack(moving, target), `${target}に${moving}を置けません`);
  });
  test('場札', '黒の8の上に、黒の7は置けない', () => {
    ok(!canStack('♠7', '♠8') && !canStack('♠7', '♣8'), '同じ色のカードを置けてしまいます');
  });
  test('場札', '赤の8の上に、黒の6や8や9は置けない', () => {
    for (const moving of ['♠6', '♠8', '♠9']) ok(!canStack(moving, '♥8'), `♥8に${moving}を置けてしまいます`);
  });
  test('場札', '重ねられる組み合わせは、全部でちょうど96通り', () => {
    const expected = [], actual = [];
    for (let i = 0; i < 12; i++) for (const black of '♠♣') for (const red of '♥♦') {
      expected.push(`${black}${Rules.RANKS[i]}→${red}${Rules.RANKS[i + 1]}`, `${red}${Rules.RANKS[i]}→${black}${Rules.RANKS[i + 1]}`);
    }
    for (const a of ALL) for (const b of ALL) if (a !== b && canStack(nameOf(a), nameOf(b))) actual.push(`${nameOf(a)}→${nameOf(b)}`);
    equal(actual.length, 96);
    equal(actual.sort(), expected.sort());
  });
  test('場札', '空いた列に置けるのはKだけ', () => {
    const allowed = ALL.filter(c => canPlay(board({ columns: [nameOf((c + 1) % 52)], waste: nameOf(c) }), move(waste, column(1))));
    equal(names(allowed), '♠K ♥K ♦K ♣K');
  });
  test('場札', '表向きに続いたカードは、途中の1枚から手前をまとめて動かせる', () => {
    const game = play(board({ columns: ['♥9 ♠8 ♦7 ♣6', '♦9'] }), move(column(0, 1), column(1)));
    equal([up(game, 0), up(game, 1)], ['♥9', '♦9 ♠8 ♦7 ♣6']);
  });
  test('場札', 'まとめて動かすときも、先頭のカードが置けなければ動かせない', () => {
    const game = board({ columns: ['♥9 ♠8 ♦7 ♣6', '♦9'] });
    ok(!canPlay(game, move(column(0, 0), column(1))) && !canPlay(game, move(column(0, 2), column(1))), '動かせてしまいます');
  });
  test('場札', '裏向きのカードは動かせない', () => {
    const game = board({ columns: ['♠5', '♥6'] });
    for (let col = 0; col < 7; col++) for (const index of [-1, -2, 1]) ok(!canPlay(game, move(column(0, index), column(col))), '動かせてしまいます');
  });
  test('場札', '表向きのカードがなくなった列は、裏向きの一番手前が自動で表になる', () => {
    const before = board({ columns: ['♠5', '♥6'] }), hidden = before.tableau[0].down;
    const after = play(before, move(column(0), column(1)));
    equal(after.tableau[0], { down: hidden.slice(0, -1), up: hidden.slice(-1) });
    equal(up(after, 1), '♥6 ♠5');
  });
  test('場札', '裏向きのカードがない列からすべて動かすと、空いた列になる', () => {
    const after = play(board({ columns: ['♠5', '♥6', '♣5'] }), move(column(2), column(1)));
    equal(after.tableau[2], { down: [], up: [] });
  });

  // ---------- 組札 ----------
  test('組札', '同じマークを、Aから順に1枚ずつ置ける', () => {
    for (let suit = 0; suit < 4; suit++) for (let count = 0; count <= 13; count++) {
      const piled = c => suitOf(c) === suit && rankOf(c) <= count;
      const allowed = ALL.filter(c => !piled(c) && canPlay(board({ waste: nameOf(c), foundation: { [Rules.SUITS[suit]]: count } }), move(waste, foundation)));
      const expected = [0, 1, 2, 3].map(s => s === suit ? (count < 13 ? s * 13 + count : null) : s * 13).filter(c => c !== null);
      equal(names(allowed), names(expected), `${Rules.SUITS[suit]}を${count}枚積んだとき`);
    }
  });
  test('組札', '上にカードが載っているカードは、組札に置けない', () => {
    const game = board({ columns: ['♠5', '♥2 ♠A'], foundation: { '♥': 1 } });
    ok(!canPlay(game, move(column(1, 0), foundation)), '♥2を置けてしまいます');
    ok(canPlay(play(game, move(column(1, 1), foundation)), move(column(1, 0), foundation)), '♠Aをどけても♥2を置けません');
  });
  test('組札', '場札から組札に置いたときも、下の裏向きのカードが表になる', () => {
    const before = board({ columns: ['♠A'] }), after = play(before, move(column(0), foundation));
    equal([after.foundation, after.tableau[0].up], [[1, 0, 0, 0], before.tableau[0].down.slice(-1)]);
  });
  test('組札', '一番手前のカードは、場札に戻せる', () => {
    const after = play(board({ columns: ['♠5', '♣7'], foundation: { '♥': 6 } }), move({ pile: 'foundation', suit: 1 }, column(1)));
    equal([after.foundation[1], up(after, 1)], [5, '♣7 ♥6']);
  });

  // ---------- タップ ----------
  const tap = (game, from) => { const m = moveForTap(game, from); return m && (m.to.pile === 'foundation' ? '組札' : `${m.to.col + 1}列目`); };
  test('タップ', '組札にも場札にも置けるカードは、組札に移る', () => {
    equal(tap(board({ columns: ['♥2', '♠3'], foundation: { '♥': 1 } }), column(0)), '組札');
    equal(tap(board({ columns: ['♠5', '♠3'], waste: '♥2', foundation: { '♥': 1 } }), waste), '組札');
  });
  test('タップ', '組札に置けなければ場札に移り、置ける列が2つあれば左の列に移る', () => {
    equal(tap(board({ columns: ['♠2', '♥8', '♠7', '♦8'] }), column(2)), '2列目');
  });
  test('タップ', '途中のカードを押すと、そこから手前をまとめて動かす', () => {
    const game = board({ columns: ['♥9 ♠8 ♦7', '♦9'] });
    equal(up(play(game, moveForTap(game, column(0, 1))), 1), '♦9 ♠8 ♦7');
  });
  test('タップ', '動かせる場所がなければ、動かない', () => {
    equal(tap(board({ columns: ['♠5', '♣6', '♥7'] }), column(0)), null);
  });
  test('タップ', 'Kは空いた列に移るが、すでに列の一番奥にあるなら動かない', () => {
    const game = board({ columns: ['♠K', '♥K', '♦2'], waste: '♣K' });
    equal([tap(game, column(0)), tap(game, waste)], ['4列目', '4列目'], '裏向きのカードの上のKと、めくり札のK');
    equal(tap(game, column(1)), null, '列の一番奥のK');
  });
  test('タップ', '列の一番奥にあっても、K以外のカードとまとめて置ける場所があれば動く', () => {
    equal(tap(board({ columns: ['♠2', '♥Q ♠J', '♠K'] }), column(1)), '3列目');
  });
  test('タップ', '組札のカードは場札に戻り、置ける列が2つあれば左の列に移る', () => {
    const hearts = { pile: 'foundation', suit: 1 };
    const game = board({ columns: ['♠5', '♣7', '♠7'], foundation: { '♥': 6 } }), after = play(game, moveForTap(game, hearts));
    equal([up(after, 1), after.foundation[1], after.moves - game.moves], ['♣7 ♥6', 5, 1]);
    equal(tap(after, column(1, 1)), '組札', '戻したカードを、もう一度タップしたとき');
    equal(tap(board({ columns: ['♠5'], foundation: { '♥': 13 } }), hearts), '2列目', '空いた列があるときのK');
  });
  test('タップ', '組札のカードは、置ける列がなければ動かない', () => {
    equal(tap(board({ columns: ['♠5', '♦7', '♣8'], foundation: { '♥': 6 } }), { pile: 'foundation', suit: 1 }), null);
  });

  // ---------- 1手戻す ----------
  test('1手戻す', '動かす前の盤面に戻り、手数も1つ減る', () => {
    const game = newGame(7), next = play(game, draw);
    equal([next.moves, undo(next, game)], [1, game]);
  });
  test('1手戻す', '山札をひととおり見た後は、見る前まで戻っても、見たままになる', () => {
    const before = { ...board({ columns: ['♠5'], stock: '♣2' }), stockSeen: false }, after = play(before, draw);
    equal(undo(after, before), { ...before, stockSeen: true });
  });

  // ---------- 自動で仕上げ ----------
  // 場札がすべて表向きになった盤面から、最後まで仕上げる。1枚積むたびにcheckを呼び、積んだカードを順に返す
  function finishAll(game, check = () => {}) {
    const order = [];
    while (!isWon(game)) {
      const { card, game: next } = finishStep(game);
      check(game, card, next);
      order.push(card);
      game = next;
    }
    return order;
  }
  test('自動で仕上げ', '残りのカードを、小さい数字から順に組札に積む', () => {
    const game = board({ columns: ['♠K ♥Q', '♥K ♠Q ♥J'], waste: '♠J', stock: '♠10 ♦K', foundation: { '♠': 9, '♥': 10, '♦': 12, '♣': 13 } });
    equal(names(finishAll(game)), '♠10 ♠J ♥J ♠Q ♥Q ♠K ♥K ♦K');
  });
  // 場札がすべて表向きの盤面を、でたらめに作る。大きい数字から順に、置ける列か、山札か、めくり札に入れていく
  function faceUpBoard(random) {
    const home = Rules.SUITS.map(() => random(8)), piles = Array.from({ length: 6 }, () => []);      // 4つの列と、山札と、めくり札
    for (let rank = 13; rank >= 1; rank--) for (let suit = 0; suit < 4; suit++) {
      if (rank <= home[suit]) continue;
      const name = nameOf(suit * 13 + rank - 1);
      const open = piles.filter((list, i) => i >= 4 || (rank === 13 ? list.length === 0 : list.length > 0 && canStack(name, list[list.length - 1])));
      const list = open[random(open.length)];
      if (piles.indexOf(list) < 4) list.push(name); else list.splice(random(list.length + 1), 0, name);
    }
    const [stock, wasted, ...columns] = [...piles.slice(4), ...piles.slice(0, 4)].map(list => list.join(' '));
    return board({ columns, stock, waste: wasted, foundation: Object.fromEntries(Rules.SUITS.map((suit, i) => [suit, home[i]])) });
  }
  test('自動で仕上げ', '積むカードは、本物のルールでも組札に置けるカードだけで、1枚ごとに手数が1つ増え、必ずクリアになる', () => {
    let count = 0, seed = 1;
    const random = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    for (let i = 0; i < 200; i++) {
      const game = faceUpBoard(random);
      ok(isAllFaceUp(game), '裏向きのカードが残っています');
      finishAll(game, (now, moved, next) => {
        const col = now.tableau.findIndex(({ up }) => up.includes(moved));
        const from = col >= 0 ? column(col, now.tableau[col].up.indexOf(moved)) : waste;
        ok(canPlay({ ...now, waste: [moved] }, move(from, foundation)), `${nameOf(moved)}は、組札に置けません`);
        equal(next.moves, now.moves + 1, '手数');
        checkBoard(next);
        count++;
      });
    }
    return `200個の盤面で、合わせて${count.toLocaleString()}枚`;
  });

  // ---------- ゲーム全体 ----------
  test('ゲーム全体', '52枚すべてを組札に積むと、クリアになる', () => {
    const last = board({ waste: '♣K', foundation: { '♠': 13, '♥': 13, '♦': 13, '♣': 12 } });
    ok(!isWon(last), '1枚残っているのにクリアになっています');
    ok(isWon(play(last, move(waste, foundation))), 'クリアになりません');
  });
  test('ゲーム全体', 'めくる、戻す、動かすをそれぞれ1手と数え、まとめて動かしても1手', () => {
    let game = board({ columns: ['♥9 ♠8 ♦7', '♦9'], stock: '♠2' });
    game = play(play(play(game, draw), recycle), move(column(0, 1), column(1)));
    equal(game.moves, 3);
  });
  test('ゲーム全体', 'ルールに反する手は受け付けない', () => {
    let refused = false;
    try { play(board({ columns: ['♠5', '♣6'] }), move(column(0), column(1))); } catch { refused = true; }
    ok(refused, '受け付けてしまいます');
  });
  test('ゲーム全体', 'でたらめに300ゲーム動かしても、カードの過不足や並びのくずれが起きない', () => {
    const freeze = value => { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(freeze); } return value; };
    let seed = 1, played = 0;
    const random = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const kinds = {};
    for (let deal = 0; deal < 300; deal++) {
      let game = freeze(newGame(deal));                      // 盤面を固めて、書き換えたらエラーになるようにする
      for (let i = 0; i < 150; i++) {
        const moves = legalMoves(game);
        if (moves.length === 0) break;
        const m = moves[random(moves.length)], next = freeze(play(game, m));
        checkBoard(next);
        equal(next.moves, game.moves + 1, '手数');
        const kind = m.type === 'move' ? `${m.from.pile}→${m.to.pile}` : m.type;
        kinds[kind] = (kinds[kind] || 0) + 1;
        game = next; played++;
      }
    }
    equal(Object.keys(kinds).length, 7, '試せた動かし方の種類');
    return `7種類の動かし方を、合わせて${played.toLocaleString()}手`;
  });
}
