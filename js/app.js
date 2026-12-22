// ゲームの画面。盤面を描き、指やマウスの操作をルール（rules.js）に伝え、続きと記録と設定を端末に残す（store.js）。

(() => {
  'use strict';

  const DRAG_START = 8;         // 押したままこれより大きく動いたら、ドラッグとみなす（px）
  const DOUBLE_TAP = 300;       // 同じ場所をこれより短い間隔で押したら、ダブルクリックとみなす（ミリ秒）

  // カードが滑る時間（ミリ秒）。遠くへ動くときほど、少し長くする
  const SLIDE_TIME = 200;       // どの動きにもかける時間
  const SLIDE_PER_CARD = 30;    // カードの幅1枚分の距離ごとに足す時間
  const CLEAR_DELAY = 450;      // 最後の1枚が組札に収まってから、クリア画面を出すまで待つ時間

  const $ = id => document.getElementById(id);
  const board = $('board'), confirmDialog = $('confirmDialog'), clearDialog = $('clearDialog'), settingsDialog = $('settingsDialog');

  let game;                     // 今の盤面
  let steps;                    // 配ってから今までの操作と、その時刻（steps.jsの、書く前の形）
  let dealt;                    // 配ったときの版と日時
  let layout;                   // 今の盤面を描く位置
  let settings;                 // 設定（store.jsの書き方）

  const playing = () => steps.length > 0 && !Rules.isWon(game);     // 最初の1手からクリアまでの間か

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

  board.replaceChildren(...Object.values(slotElements).flat(), ...cardElements);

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

    layout.cards.forEach((place, card) => {
      const travels = moved.includes(card), old = oldLayout.cards[card];
      if (!travels && place.x === old.x && place.y === old.y) return;
      const element = cardElements[card];
      stopSliding(element);
      element.animate({ transform: [at(before[card]), at(place)] }, { duration, easing: 'cubic-bezier(.4, 0, .2, 1)' });
      if (!travels) return;                                     // 列の間隔が変わって、少しずれるだけのカード
      // 動かしたカードは、ほかのカードの上を通す。着くまでは押せないようにして、下にあるカードや山札を押せるようにする
      const both = value => [value, value];
      element.animate({ zIndex: both(100 + place.z), boxShadow: both('var(--lifted)'), pointerEvents: both('none') }, duration);
    });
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
      if (!Rules.isWon(game)) save();
    } else {
      catchUp();
      if (!Rules.isWon(game)) startClock();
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

  function save() {
    measure();
    saved = withStorage(storage => Store.saveGame(storage, { deal: game.deal, ...dealt, time: Math.round(measured), steps })) ?? saved;
  }

  // 終わったゲームを記録する。resultは結果（store.jsの書き方）
  function record(result) {
    stopClock();
    recordNumber = withStorage(storage => Store.finishGame(storage, {
      deal: game.deal, ...dealt, endedAt: Date.now(), result,
      time: Math.floor(playTime()), moves: game.moves,
      foundation: game.foundation.reduce((sum, count) => sum + count),
      undos: 0,                                                 // 「1手戻す」は、まだない
      steps: Steps.write(steps),
    }));
    if (recordNumber !== undefined) saved = null;
    navigator.storage?.persist?.().catch(() => {});             // 空き容量が減っても消されにくいように、ブラウザに頼む
  }

  // クリアせずに終えるゲームを記録する
  function recordUnfinished() {
    const result = steps.length === 0 ? 'skipped' : Stuck.isStuck(game) ? 'stuck' : 'quit';
    stopClock();
    steps.push({ move: { type: 'quit' }, at: measured });
    record(result);
  }

  // 途中のゲームがあれば続きから始めて、trueを返す。なければ新しく配って、falseを返す
  function openGame() {
    saved = withStorage(Store.readGame) ?? null;
    const found = Store.restoreGame(saved);
    begin(found ?? newDeal());
    return found !== null;
  }

  // 同じゲームを別のタブで進めていたら、そちらに合わせる。
  // 別のタブで終わっていたら新しく配るが、すぐには保存しない。保存すると、別のタブに出ているクリア画面が閉じてしまう。
  function catchUp() {
    const latest = withStorage(Store.readGame);
    if (latest === undefined || latest === saved) return;
    press = null;
    confirmDialog.close();
    clearDialog.close();
    openGame();
  }
  addEventListener('storage', catchUp);

  // ---------- ゲームを進める ----------
  const newDeal = () => ({
    game: Rules.newGame(Rules.randomDealNumber()), steps: [], version: Store.VERSION, startedAt: Date.now(), time: 0,
  });

  function begin(from) {
    ({ game, steps } = from);
    dealt = { version: from.version, startedAt: from.startedAt };
    measured = from.time;
    since = null;
    if (!document.hidden) startClock();
    render();
  }

  // 新しいゲームへ移る。配ったらすぐ保存し、1手も動かさずに閉じても、次に同じ配置から始まるようにする
  function nextGame() {
    if (!Rules.isWon(game)) recordUnfinished();
    begin(newDeal());
    save();
  }

  function play(move) {
    const moved = move.type === 'draw' ? game.stock.slice(-1)
      : move.type === 'recycle' ? game.waste
      : Rules.cardsToMove(game, move.from);
    startClock();                                               // ふつうは動いている。万一止まっていても、ここから計る
    measure();
    game = Rules.play(game, move);
    steps.push({ move, at: measured });
    if (Rules.isWon(game)) {
      record('cleared');
      setTimeout(showClear, CLEAR_DELAY);
    } else {
      save();
    }
    render(moved);
  }

  function showClear() {
    if (!Rules.isWon(game)) return;                             // 待っている間に、新しいゲームを始めていたとき
    $('clearTime').textContent = timeText();
    $('clearMoves').textContent = game.moves;
    $('clearNote').textContent = recordNumber === undefined
      ? 'このゲームは記録できませんでした。'
      : `${Store.isPractice(dealt) ? '練習' : '通算'}${recordNumber}回目のゲームとして記録しました。`;
    open(clearDialog);
  }

  function open(dialog) {
    dialog.returnValue = '';
    dialog.showModal();
  }
  for (const dialog of [confirmDialog, clearDialog]) {
    dialog.addEventListener('close', () => { if (dialog.returnValue === 'new') nextGame(); });
  }
  $('newGame').addEventListener('click', () => { if (playing()) open(confirmDialog); else nextGame(); });

  // ---------- 設定 ----------
  // 選んだらすぐ盤面に反映する。設定の画面を閉じるのを待たない
  $('settings').addEventListener('click', () => {
    settingsDialog.querySelector(`[value=${settings.stockSide}]`).checked = true;
    open(settingsDialog);
  });
  settingsDialog.addEventListener('change', event => {
    settings = { stockSide: event.target.value };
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
    if (press || !event.isPrimary || event.button !== 0) return;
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
    if (move) play(move);
    else if (from.pile !== 'foundation') cards.forEach(shake);
  }

  function shake(card) {
    cardElements[card].animate({ translate: ['0', '-5px', '5px', '-3px', '3px', '0'] }, { duration: 300 });
  }

  // ---------- 始める ----------
  settings = withStorage(Store.loadSettings) ?? Store.DEFAULT_SETTINGS;
  if (!openGame()) save();
  new ResizeObserver(() => { press = null; render(); }).observe(board);     // 画面の大きさが変わったら描き直す
})();
