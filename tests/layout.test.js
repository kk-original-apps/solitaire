// カードを描く位置と、ドラッグで指を離した場所の判定のテスト
{
  const { test, ok, equal, board, legalMoves } = Tests;
  const { arrange, moveForDrop } = Layout;

  // 盤面に使える幅と高さ（px）。画面全体から、上の表示と下のボタンの分を引いた大きさ
  const PHONES = [[308, 400], [348, 450], [348, 530], [381, 620], [400, 680], [418, 800]];
  const SCREENS = [...PHONES, [756, 900], [1012, 640], [1354, 540], [1908, 830], [2548, 1300]];

  // 裏向きがdown枚、表向きがup枚の列が1つだけある盤面
  function oneColumn(down, up) {
    const cards = Array.from({ length: down + up }, (_, c) => c);
    const empty = Array.from({ length: 6 }, () => ({ down: [], up: [] }));
    return { stock: [], waste: [], foundation: [0, 0, 0, 0], tableau: [{ down: cards.slice(0, down), up: cards.slice(down) }, ...empty] };
  }
  function eachColumn(screens, body) {
    for (const [width, height] of screens) for (let down = 0; down <= 6; down++) for (let up = 1; up <= 13; up++) {
      const layout = arrange(oneColumn(down, up), width, height);
      body(layout, layout.cards.slice(0, down + up), down, `${width}×${height}、裏${down}枚と表${up}枚`);
    }
  }

  // ---------- カードの位置 ----------
  test('カードの位置', '小さいスマートフォンから大きいPCの画面まで、19枚の列でも画面からはみ出さない', () => {
    for (const [width, height] of SCREENS) {
      const { w, slots } = arrange(oneColumn(0, 1), width, height), xs = slots.tableau.map(slot => slot.x);
      ok(xs[0] >= 0 && xs[6] + w <= width, `${width}×${height}で、横にはみ出します`);
    }
    eachColumn(SCREENS, ({ h }, column, down, label) => {
      const bottom = column[column.length - 1].y + h, height = Number(label.split(/[×、]/)[1]);
      ok(bottom <= height, `${label}：下に${bottom - height}pxはみ出します`);
    });
    return `${SCREENS.length}種類の画面`;
  });
  test('カードの位置', 'スマートフォンの縦画面では、19枚の列でも重なったカードの数字が隠れない', () => {
    eachColumn(PHONES, ({ w }, column, down, label) => {
      for (let i = down + 1; i < column.length; i++) ok(column[i].y - column[i - 1].y >= w * .45, `${label}：${i}枚目の数字が隠れます`);
    });
  });
  test('カードの位置', 'PCの横長の画面では、長い列は裏向きの間から先に詰め、19枚でも数字の半分以上が見える', () => {
    eachColumn(SCREENS, ({ w }, column, down, label) => {
      for (let i = down + 1; i < column.length; i++) ok(column[i].y - column[i - 1].y >= w * .28, `${label}：${i}枚目の数字がほとんど隠れます`);
    });
  });
  test('カードの位置', 'どの画面でも、列の中のカードは奥から手前へ順に、少しずつ下にずれている', () => {
    eachColumn(SCREENS, (layout, column, down, label) => {
      for (let i = 1; i < column.length; i++) ok(column[i].y > column[i - 1].y && column[i].z > column[i - 1].z, `${label}：${i}枚目`);
    });
  });
  test('カードの位置', 'となりの列のカードとは重ならない', () => {
    for (const [width, height] of SCREENS) {
      const { w, slots } = arrange(oneColumn(0, 1), width, height), xs = slots.tableau.map(slot => slot.x);
      for (let col = 1; col < 7; col++) ok(xs[col] - xs[col - 1] > w, `${width}×${height}`);
    }
  });
  test('カードの位置', '山札は選んだ側の端に、めくり札はその隣に、組札は反対側に♠♥♦♣の順で並ぶ', () => {
    for (const [width, height] of SCREENS) {
      const right = arrange(oneColumn(3, 5), width, height, 'right'), left = arrange(oneColumn(3, 5), width, height, 'left');
      const columnsOf = ({ slots }) => [slots.stock, slots.waste, ...slots.foundation].map(slot => slots.tableau.findIndex(({ x }) => x === slot.x) + 1);
      equal(columnsOf(right), [7, 6, 1, 2, 3, 4], `${width}×${height}で、右に置いたとき`);
      equal(columnsOf(left), [1, 2, 4, 5, 6, 7], `${width}×${height}で、左に置いたとき`);
      const rest = ({ w, h, slots, cards }) => [w, h, slots.tableau, cards.slice(0, 8)];
      equal(rest(right), rest(left), '場札の並びまで変わっています');
    }
    equal(arrange(oneColumn(0, 1), 400, 680), arrange(oneColumn(0, 1), 400, 680, 'right'), '何も選んでいなければ、右');
  });
  test('カードの位置', '遊んでいる途中のどの盤面でも、52枚の表裏と置き場所が正しく描かれる', () => {
    let count = 0;
    for (let deal = 0; deal < 30; deal++) {
      let game = Rules.newGame(deal);
      for (let i = 0; i < 80; i++) {
        const { cards } = arrange(game, 400, 680, deal % 2 ? 'left' : 'right');
        const faceUp = new Set([...game.waste, ...game.tableau.flatMap(c => c.up)]);
        game.foundation.forEach((n, suit) => { for (let k = 0; k < n; k++) faceUp.add(suit * 13 + k); });
        cards.forEach((card, c) => equal(card.faceUp, faceUp.has(c), `配置${deal}の${Rules.nameOf(c)}の表裏`));
        // 場札の表向きのカードと、めくり札・組札の一番手前は、押すとそのカード自身が動く
        const movable = [...game.waste.slice(-1), ...game.tableau.flatMap(c => c.up), ...game.foundation.flatMap((n, suit) => n > 0 ? [suit * 13 + n - 1] : [])];
        for (const c of movable) equal(Rules.cardsToMove(game, cards[c].from)[0], c, `配置${deal}の${Rules.nameOf(c)}を押したとき`);
        // 上の段の束は、一番上のカードをドラッグしている間、その下のカードも見える
        const beneath = [game.stock, game.waste].flatMap(list => list.slice(-2));
        ok([...movable, ...beneath, ...game.tableau.flatMap(c => c.down)].every(c => cards[c].shown), `配置${deal}：見えるはずのカードが描かれていません`);
        const moves = legalMoves(game);
        if (moves.length === 0) break;
        game = Rules.play(game, moves[(i * 7 + deal) % moves.length]);
        count++;
      }
    }
    return `${count.toLocaleString()}局面`;
  });

  // ---------- ドラッグ ----------
  // gameのfromにあるカードを、列（1〜7）の横位置まで動かして離したときの行き先。aboutは、そこからのずれ（カードの幅を1とする）
  const place = move => move && (move.to.pile === 'foundation' ? '組札' : `${move.to.col + 1}列目`);
  const column = (number, index = 0) => ({ pile: 'tableau', col: number - 1, index });
  // 山札が右にあるときと左にあるときの両方で調べ、行き先が同じことも確かめる
  function drop(game, from, target, { right = 0, down = 0 } = {}) {
    const [a, b] = ['right', 'left'].map(stockSide => {
      const layout = arrange(game, 400, 680, stockSide);
      return place(moveForDrop(game, layout, from, target(layout).x + right * layout.w, target(layout).y + down * layout.w));
    });
    equal(a, b, '山札の位置によって、行き先が変わっています');
    return a;
  }
  const onColumn = number => layout => layout.slots.tableau[number - 1];
  const onSuit = suit => layout => layout.slots.foundation[Rules.SUITS.indexOf(suit)];

  test('ドラッグ', '置ける列の上で離すと、そこに移る', () => {
    const game = board({ columns: ['♣7', '♠9', '♥8'] });
    equal(drop(game, column(1), onColumn(3)), '3列目', 'ちょうど重ねたとき');
    equal(drop(game, column(1), onColumn(3), { right: .5, down: 1 }), '3列目', '右下にずれたとき');
    equal(drop(game, column(1), onColumn(3), { down: 8 }), '3列目', 'カードよりずっと下で離したとき');
  });
  test('ドラッグ', '置けない列の上や、何もない場所で離すと、元に戻る', () => {
    const game = board({ columns: ['♣7', '♠9', '♥8'] });
    equal(drop(game, column(1), onColumn(2)), null, '置けない列');
    equal(drop(game, column(1), onColumn(5)), null, '空いた列');
    equal(drop(game, column(1), layout => layout.slots.waste), null, 'めくり札');
    equal(drop(game, column(1), onColumn(3), { right: 9 }), null, '画面の外');
  });
  test('ドラッグ', '置ける列に少ししか重なっていなければ、元に戻る', () => {
    const game = board({ columns: ['♣7', '♠9', '♥8'] });
    equal(drop(game, column(1), onColumn(2), { right: .25 }), null, 'カードの幅の1割5分だけ重なったとき');
    equal(drop(game, column(1), onColumn(2), { right: .55 }), '3列目', '4割5分重なったとき');
  });
  test('ドラッグ', '置ける列がとなりにあっても、少し動かしただけなら元に戻る', () => {
    const game = board({ columns: ['♣7', '♥8'] });
    equal(drop(game, column(1), onColumn(1), { right: .4 }), null, '列の幅の4割だけ動かしたとき');
    equal(drop(game, column(1), onColumn(1), { right: .8 }), '2列目', '8割動かしたとき');
  });
  test('ドラッグ', '置ける列が2つ並んでいたら、大きく重なっているほうに移る', () => {
    const game = board({ columns: ['♣7', '♠2', '♥8', '♦8'] });
    equal(drop(game, column(1), onColumn(3), { right: .4 }), '3列目');
    equal(drop(game, column(1), onColumn(3), { right: .7 }), '4列目');
  });
  test('ドラッグ', '組札へは、同じマークの置き場で離したときだけ移る', () => {
    const game = board({ columns: ['♥A'] });
    equal(drop(game, column(1), onSuit('♥')), '組札');
    equal(drop(game, column(1), onSuit('♠')), null);
  });
  test('ドラッグ', '組札の一番手前のカードは、ドラッグなら場札に戻せる', () => {
    const game = board({ columns: ['♠5', '♣7'], foundation: { '♥': 6 } });
    equal(drop(game, { pile: 'foundation', suit: 1 }, onColumn(2)), '2列目');
    equal(drop(game, { pile: 'foundation', suit: 1 }, onColumn(1)), null);
  });
  test('ドラッグ', '続いたカードをまとめて動かすときは、先頭のカードの位置で決まる', () => {
    const game = board({ columns: ['♥9 ♠8 ♦7', '♠2', '♦9'] });
    equal(drop(game, column(1, 1), onColumn(3), { down: 1 }), '3列目');
  });
}
