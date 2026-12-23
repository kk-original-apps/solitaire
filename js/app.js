// ゲームの画面。盤面を描き、指やマウスの操作をルール（rules.js）に伝え、続きと記録と設定を端末に残す（store.js）。

(() => {
  'use strict';

  const DRAG_START = 8;         // 押したままこれより大きく動いたら、ドラッグとみなす（px）
  const DOUBLE_TAP = 300;       // 同じ場所をこれより短い間隔で押したら、ダブルクリックとみなす（ミリ秒）

  const GLANCE = 500;           // 配ってから、「新しいゲーム」を受け付けるまで（ミリ秒）。続けて押したときに、見ていない配置を見送りにしない

  // カードが滑る時間（ミリ秒）。遠くへ動くときほど、少し長くする
  const SLIDE_TIME = 200;       // どの動きにもかける時間
  const SLIDE_PER_CARD = 30;    // カードの幅1枚分の距離ごとに足す時間

  // 自動で仕上げるときの間合い（ミリ秒）
  const FINISH_DELAY = 500;     // 最後のカードが表に返ってから、仕上げを始めるまで
  const FINISH_STEP = 60;       // 1枚飛ばしてから、次の1枚を飛ばすまで
  const CLEAR_DELAY = 600;      // 最後の1枚を飛ばしてから、クリア画面を出すまで

  // 行き詰まりの判定（ミリ秒）
  const CHECK_SLICE = 6;        // 続けて調べる時間。これより長く調べるときは、画面の動きが止まらないように区切る
  const STUCK_DELAY = 500;      // 動かしたカードが着いて見えるまで、知らせを待つ時間
  const QUICK_LIMIT = 20000;    // 調べ終わる前にやめたとき、その場で調べる盤面の数の上限。これより多く調べるのは、1万局面に1〜2回

  const $ = id => document.getElementById(id);
  const board = $('board'), confirmDialog = $('confirmDialog'), stuckDialog = $('stuckDialog'), clearDialog = $('clearDialog'), overDialog = $('overDialog'), settingsDialog = $('settingsDialog');
  const gameDialogs = [confirmDialog, stuckDialog, clearDialog, overDialog];       // 今のゲームについての画面。どれも、新しいゲームに移るボタンがある

  let game;                     // 今の盤面
  let steps;                    // 配ってから今までの操作と、その時刻（steps.jsの、書く前の形）
  let past;                     // 「1手戻す」で戻れる盤面（steps.jsの書き方）
  let dealt;                    // 配ったときの版と日時
  let over;                     // 同じゲームが、別のタブで先に終わったか
  let layout;                   // 今の盤面を描く位置
  let settings;                 // 設定（store.jsの書き方）

  let timer;                    // 次に自動で起こすこと（仕上げ、行き詰まりの判定、知らせ）の予約。同時に1つだけ

  const finished = () => over || Rules.isAllFaceUp(game);           // 終わったか。場札がすべて表向きになればクリアで、あとは自動で仕上げる
  const playing = () => steps.length > 0 && !finished();            // 最初の1手から、終わるまでの間か

  // ---------- カードと、カード置き場を作る ----------
  const shape = (id, name = '') => `<svg class="${name}" aria-hidden="true"><use href="#${id}"/></svg>`;

  function make(className, html = '') {
    const element = document.createElement('div');
    element.className = className;
    element.innerHTML = html;
    return element;
  }

  const slotElements = {
    stock: make('slot stock', shape('recycle')),
    waste: make('slot'),
    foundation: Rules.SUITS.map((_, suit) => make('slot', shape(`suit${suit}`))),
    tableau: Array.from({ length: 7 }, () => make('slot')),
  };

  const cardElements = Array.from({ length: 52 }, (_, card) => {
    const suit = `suit${Rules.suitOf(card)}`;
    const element = make('card', `<b>${Rules.RANKS[Rules.rankOf(card) - 1]}</b>${shape(suit, 'small')}${shape(suit, 'large')}`);
    element.classList.toggle('red', Rules.isRed(card));
    element.dataset.card = card;
    return element;
  });

  const stockCount = make('count');                             // 山札の残り枚数

  board.replaceChildren(...Object.values(slotElements).flat(), ...cardElements, stockCount);

  // ---------- 描く ----------
  const at = ({ x, y }) => `translate(${x}px, ${y}px)`;

  // 盤面を描き直す。動かしたカード（moved）を渡すと、今見えている位置から新しい位置まで滑らせる。
  // 配り直したときや、画面の大きさが変わったときは、渡さずにすぐ新しい位置へ置く。
  function render(moved = []) {
    const before = moved.length > 0 ? cardElements.map(seenAt) : null, oldLayout = layout;
    layout = Layout.arrange(game, board.clientWidth, board.clientHeight, settings.stockSide);
    board.style.setProperty('--w', `${layout.w}px`);
    board.style.setProperty('--h', `${layout.h}px`);

    for (const name of Object.keys(slotElements)) {
      const places = [layout.slots[name]].flat();
      [slotElements[name]].flat().forEach((element, i) => { element.style.transform = at(places[i]); });
    }
    slotElements.stock.classList.toggle('empty', game.waste.length === 0);
    stockCount.style.transform = at(layout.slots.stock);
    stockCount.textContent = game.stock.length || '';           // 0枚なら出さない（style.cssの:empty）

    layout.cards.forEach((place, card) => {
      const element = cardElements[card];
      element.style.transform = at(place);
      element.style.zIndex = place.z;
      element.classList.toggle('unseen', !place.shown);
      element.classList.toggle('down', !place.faceUp);
      element.classList.toggle('stock', place.from !== null && place.from.pile === 'stock');
      element.classList.remove('lifted');
    });
    if (before) slide(moved, before, oldLayout); else cardElements.forEach(stopSliding);

    $('moves').textContent = game.moves;
    $('undo').disabled = past.length === 0 || finished();
    showTime();
  }

  // ---------- カードを滑らせる ----------
  // 盤面の計算は先に終わっていて、見た目だけが後から追いつく。だから、滑っている間も次の操作ができる。

  // カードが今見えている位置。滑っている途中やドラッグの途中なら、その時点の位置
  function seenAt(element) {
    const card = element.getBoundingClientRect(), origin = board.getBoundingClientRect();
    return { x: card.left - origin.left, y: card.top - origin.top };
  }

  const stopSliding = element => element.getAnimations().forEach(animation => animation.cancel());

  function slide(moved, before, oldLayout) {
    const start = before[moved[0]], end = layout.cards[moved[0]];
    const duration = SLIDE_TIME + SLIDE_PER_CARD * Math.hypot(end.x - start.x, end.y - start.y) / layout.w;
    const both = value => [value, value];                       // 滑っている間、同じ値のままにする

    layout.cards.forEach((place, card) => {
      const travels = moved.includes(card), old = oldLayout.cards[card];
      if (!travels && place.x === old.x && place.y === old.y) return;
      const element = cardElements[card];
      stopSliding(element);
      element.animate({ transform: [at(before[card]), at(place)] }, { duration, easing: 'cubic-bezier(.4, 0, .2, 1)' });
      if (!travels) return;                                     // 列の間隔が変わって、少しずれるだけのカード
      // 動かしたカードは、ほかのカードの上を通す。着くまでは押せないようにして、下にあるカードや山札を押せるようにする。
      // 着く前に次のカードが上に重なって、描かなくてよい枚数に入っても、着くまでは消さない
      element.animate({
        zIndex: both(100 + place.z), boxShadow: both('var(--lifted)'), pointerEvents: both('none'),
        visibility: both(place.shown ? 'visible' : 'hidden'),
      }, duration);
    });
    // 空だった山札にカードが戻るときは、着いてから枚数を出す
    const wasEmpty = !oldLayout.cards.some(({ from }) => from?.pile === 'stock');
    if (wasEmpty && game.stock.length > 0) stockCount.animate({ visibility: both('hidden') }, duration);
  }

  // ---------- 時間 ----------
  // 配った時点から計り、クリアしたら止める。別のタブを見ている間や、画面を消している間も止める。
  let measured = 0;             // 配ってから今までの時間（ミリ秒）
  let since = null;             // 最後にmeasuredへ足した時刻。止まっている間はnull

  function measure() {
    if (since === null) return;
    const now = performance.now();
    if (now - since < 3000) measured += now - since;            // 0.2秒ごとに足すので、3秒もあくのはPCがスリープしていたとき
    since = now;
  }
  const startClock = () => { if (since === null) since = performance.now(); };
  const stopClock = () => { measure(); since = null; };

  // 画面と成績に出す時間（ミリ秒）。最初の1手から計る
  const playTime = () => steps.length > 0 ? measured - steps[0].at : 0;

  function timeText() {
    const seconds = Math.floor(playTime() / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
  const showTime = () => { measure(); $('time').textContent = timeText(); };

  setInterval(showTime, 200);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopClock();
      if (!finished()) withStorage(storage => Store.saveTime(storage, content()));
    } else {
      catchUp();
      if (!finished()) startClock();
    }
  });

  // ---------- 端末への保存 ----------
  let saved = null;             // 最後に読み書きした、途中のゲームの保存内容
  let recordNumber;             // 最後に終わったゲームが何回目か。記録できなかったらundefined

  // 保存場所を使う処理。使えなかったら、画面で知らせてundefinedを返す。保存できなくても、遊ぶことはできる
  function withStorage(action) {
    try {
      return action(localStorage);
    } catch {
      $('notice').hidden = false;
      return undefined;
    }
  }

  // 途中のゲームの、保存する内容
  const content = () => ({ deal: game.deal, ...dealt, time: Math.round(measured), steps });

  function save() {
    measure();
    saved = withStorage(storage => Store.saveGame(storage, content())) ?? saved;
  }

  // 前に画面を離れたときの時間が残っていれば、そこから計る
  function takeTime() {
    measured = Math.max(measured, withStorage(storage => Store.loadTime(storage, content())) ?? 0);
  }

  // 終わったゲームを記録する。resultは結果（store.jsの書き方）
  function record(result) {
    stopClock();
    recordNumber = withStorage(storage => Store.finishGame(storage, {
      deal: game.deal, ...dealt, endedAt: Date.now(), result,
      time: Math.floor(playTime()), moves: game.moves,
      foundation: result === 'cleared' ? 52 : game.foundation.reduce((sum, count) => sum + count),
      undos: steps.filter(({ move }) => move.type === 'undo').length,
      stockSide: settings.stockSide,
      steps: Steps.write(steps),
    }));
    if (recordNumber !== undefined) saved = null;
    navigator.storage?.persist?.().catch(() => {});             // 空き容量が減っても消されにくいように、ブラウザに頼む
  }

  // クリアせずに終えるゲームを記録する
  function recordUnfinished() {
    const result = steps.length === 0 ? 'skipped' : (stuck ?? Stuck.isStuck(game, QUICK_LIMIT)) ? 'stuck' : 'quit';
    stopClock();
    steps.push({ move: { type: 'quit' }, at: measured });
    record(result);
  }

  // 同じゲームを別のタブで進めていたら、そちらに合わせる。
  // 別のタブで終わっていたら、知らせるだけにして、まだ配らない。配って保存すると、別のタブに出ているクリア画面が閉じてしまい、
  // 保存しないと、眺めただけで記録に残らない配置ができてしまう。
  // 続きも記録もないとき（サイトのデータを消したときなど）は、今のゲームをそのまま続ける。次の1手で、また保存される。
  function catchUp() {
    const latest = withStorage(Store.readGame);
    if (latest === undefined) return;
    if (latest === saved) {
      takeTime();
      return;
    }
    const found = Store.restoreGame(latest);
    if (found) {
      saved = latest;
      begin(found);
    } else if (withStorage(storage => Store.isRecorded(storage, content()))) {
      saved = latest;
      clearTimeout(timer);
      closeGameDialogs();
      over = true;
      press = null;
      stopClock();
      render();
      open(overDialog);
    }
  }
  addEventListener('storage', catchUp);

  // ---------- ゲームを進める ----------
  function begin(from) {
    clearTimeout(timer);
    closeGameDialogs();
    over = false;
    press = null;
    ({ game, steps, past } = from);
    // まだ1手も動かしていなければ、配ったのが前の版のときでも、今の版のゲームとして扱う
    dealt = { version: steps.length > 0 ? from.version : Store.VERSION, startedAt: from.startedAt };
    measured = from.time;
    takeTime();
    since = null;
    told = false;
    if (!document.hidden) startClock();
    render();
    if (finished()) finish(); else check();                     // 前の版では、場札がすべて表向きになっても続きがあった
  }

  // 新しく配る。すぐ保存し、1手も動かさずに閉じても、次に同じ配置から始まるようにする
  function dealNew() {
    begin({ game: Rules.newGame(Rules.randomDealNumber()), steps: [], past: [], version: Store.VERSION, startedAt: Date.now(), time: 0 });
    save();
  }

  function nextGame() {
    if (!finished()) recordUnfinished();
    dealNew();
  }

  // その手で動くカード。boardは動かす前の盤面
  const cardsOf = (board, move) => move.type === 'draw' ? board.stock.slice(-1)
    : move.type === 'recycle' ? board.waste
    : Rules.cardsToMove(board, move.from);

  function play(move) {
    const moved = cardsOf(game, move);
    startClock();                                               // ふつうは動いている。万一止まっていても、ここから計る
    measure();
    past.push({ game, move });
    game = Rules.play(game, move);
    steps.push({ move, at: measured });
    if (finished()) {
      finish();
    } else {
      save();
      check();
    }
    render(moved);
  }

  // 1手戻す。時間は戻らず、戻したことも操作の1つとして残る
  $('undo').addEventListener('click', () => {
    const { game: before, move } = past.pop();
    press = null;
    measure();
    game = Rules.undo(game, before);
    steps.push({ move: { type: 'undo' }, at: measured });
    save();
    check();
    render(cardsOf(before, move));
  });

  // ---------- 自動で仕上げ ----------
  // 場札がすべて表向きになったら、その時点でクリアとして記録する。残りのカードは、その後で組札へ飛ばして見せる。
  // 1枚飛ばすたびに手数が1つ増える。記録に残すのは手で動かした分だけで、成績では自動の分を足して見せる（store.jsのautoMoves）
  function finish() {
    record('cleared');
    clearTimeout(timer);
    timer = setTimeout(finishNext, FINISH_DELAY);
  }

  function finishNext() {
    if (Rules.isWon(game)) {
      timer = setTimeout(whenFree, CLEAR_DELAY, showClear);
      return;
    }
    const next = Rules.finishStep(game);
    game = next.game;
    render([next.card]);
    timer = setTimeout(finishNext, FINISH_STEP);
  }

  function showClear() {
    $('clearTime').textContent = timeText();
    $('clearMoves').textContent = game.moves;
    $('clearNote').textContent = recordNumber === undefined
      ? 'このゲームは記録できませんでした。'
      : `${Store.isPractice(dealt) ? '練習' : '通算'}${recordNumber}回目のゲームとして記録しました。`;
    open(clearDialog);
  }

  // ---------- 行き詰まりのお知らせ ----------
  let stuck;                    // 今の盤面が行き詰まりか。調べていないときと、調べ終わっていないときはundefined
  let told;                     // 今の行き詰まりを、もう知らせたか

  // 今の盤面を少しずつ調べ、行き詰まりなら知らせる。調べ終わる前に次の手を動かしたら、その盤面で調べ直す。
  // 山札をひととおり見終わるまでは、まだ見ていないカードのことを教えてしまうので、調べない。
  function check() {
    clearTimeout(timer);
    stuck = undefined;
    if (!game.stockSeen) return;
    const search = Stuck.search(game), notBefore = performance.now() + STUCK_DELAY;
    timer = setTimeout(function look() {
      const until = performance.now() + CHECK_SLICE;
      let step = search.next();
      while (!step.done && performance.now() < until) step = search.next();
      if (!step.done) {
        timer = setTimeout(look);
        return;
      }
      stuck = step.value === 'no';
      if (!stuck) told = false;
      else if (!told) timer = setTimeout(whenFree, notBefore - performance.now(), tellStuck);
    });
  }

  function tellStuck() {
    told = true;
    open(stuckDialog);
  }

  // ---------- 画面の上に開くもの ----------
  function open(dialog) {
    dialog.returnValue = '';
    dialog.showModal();
  }
  const closeGameDialogs = () => gameDialogs.forEach(dialog => dialog.close());

  // 自動で画面を開くとき、カードを動かしている間や、ほかの画面を開いている間は、終わるのを待つ
  function whenFree(action) {
    if (press || document.querySelector('dialog[open]')) timer = setTimeout(whenFree, 300, action);
    else action();
  }
  for (const dialog of gameDialogs) {
    dialog.addEventListener('close', () => { if (dialog.returnValue === 'new') nextGame(); });
  }
  $('newGame').addEventListener('click', () => {
    measure();
    if (playing()) open(confirmDialog);
    else if (finished() || measured >= GLANCE) nextGame();
  });
  // Enterを押し続けたときに、ボタンを何度も押したことにしない
  addEventListener('keydown', event => { if (event.repeat && event.key === 'Enter') event.preventDefault(); });

  // ---------- 設定 ----------
  // 選んだらすぐ盤面に反映する。設定の画面を閉じるのを待たない
  $('settings').addEventListener('click', () => {
    settingsDialog.querySelector(`[value=${settings.stockSide}]`).checked = true;
    open(settingsDialog);
  });
  settingsDialog.addEventListener('change', event => {
    settings = { ...withStorage(Store.loadSettings), stockSide: event.target.value };       // ほかの項目は、成績の画面で変わっていることがある
    withStorage(storage => Store.saveSettings(storage, settings));
    render();
  });

  // ---------- 操作 ----------
  let press = null;             // 押している最中の操作
  let lastTap = { time: -Infinity };

  // 指で押すと、ブラウザは少し遅れて「クリック」も起こす。その間にクリア画面が開くと、
  // 画面のボタンを勝手に押してしまうことがあるので、盤面の上ではこの処理を止める。
  board.addEventListener('touchstart', event => event.preventDefault(), { passive: false });

  board.addEventListener('pointerdown', event => {
    if (press || finished() || !event.isPrimary || event.button !== 0) return;
    const element = event.target.closest('.card, .slot');
    if (!element) return;
    const from = element === slotElements.stock ? { pile: 'stock' }
      : element.dataset.card ? layout.cards[element.dataset.card].from
      : null;
    if (!from) return;
    press = {
      id: event.pointerId, x: event.clientX, y: event.clientY, from, dragging: false,
      cards: from.pile === 'stock' ? [] : Rules.cardsToMove(game, from),
    };
  });

  addEventListener('pointermove', event => {
    if (!press || event.pointerId !== press.id) return;
    if (event.buttons === 0) { cancelPress(); return; }         // ウィンドウの外でボタンを離していたとき
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    if (!press.dragging) {
      if (press.cards.length === 0 || Math.hypot(dx, dy) < DRAG_START) return;
      press.dragging = true;
      press.cards.forEach(card => stopSliding(cardElements[card]));
    }
    press.cards.forEach((card, i) => {
      const { x, y } = layout.cards[card], element = cardElements[card];
      element.style.transform = at({ x: x + dx, y: y + dy });
      element.style.zIndex = 100 + i;
      element.classList.add('lifted');
    });
  });

  addEventListener('pointerup', event => {
    if (!press || event.pointerId !== press.id) return;
    const { from, cards, dragging } = press;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    press = null;
    if (from.pile === 'stock') {
      if (Math.hypot(dx, dy) < layout.w / 2) tapStock();
    } else if (dragging) {
      const { x, y } = layout.cards[cards[0]];
      const move = Layout.moveForDrop(game, layout, from, x + dx, y + dy);
      if (move) play(move); else render(cards);                 // 置けない場所なら、元の位置に戻る
    } else {
      tapCard(from, cards, event);
    }
  });

  addEventListener('pointercancel', event => { if (press && event.pointerId === press.id) cancelPress(); });

  function cancelPress() {
    const { cards } = press;
    press = null;
    render(cards);
  }

  function tapStock() {
    const move = { type: game.stock.length > 0 ? 'draw' : 'recycle' };
    if (Rules.canPlay(game, move)) play(move);
  }

  function tapCard(from, cards, { timeStamp: time, clientX: x, clientY: y }) {
    // ダブルクリックの2回目は無視する。1回目で動いたカードの下から出てきた、別のカードまで動いてしまうため
    if (time - lastTap.time < DOUBLE_TAP && Math.hypot(x - lastTap.x, y - lastTap.y) < DRAG_START) return;
    lastTap = { time, x, y };

    const move = Rules.moveForTap(game, from);
    if (move) play(move); else cards.forEach(shake);
  }

  function shake(card) {
    cardElements[card].animate({ translate: ['0', '-5px', '5px', '-3px', '3px', '0'] }, { duration: 300 });
  }

  // ---------- 始める ----------
  settings = withStorage(Store.loadSettings) ?? Store.DEFAULT_SETTINGS;
  saved = withStorage(Store.openGame) ?? null;
  const found = Store.restoreGame(saved);                       // 途中のゲーム。なければnull
  if (found) begin(found); else dealNew();
  new ResizeObserver(() => { press = null; render(); }).observe(board);     // 画面の大きさが変わったら描き直す

  // ---------- オフライン ----------
  // 公開したページでは、アプリのファイルを端末に残し、通信できないときも開けるようにする（sw.js）。
  // PCで作っている間（http:）は使わない。直したファイルの代わりに、残しておいた古いファイルが出てくるため
  const worker = location.protocol === 'https:' ? navigator.serviceWorker : undefined;
  worker?.register('sw.js').catch(() => {});
  worker?.ready.then(() => { $('offline').hidden = false; });
})();
