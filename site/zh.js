// 把介面文字換成簡體（用語也換成大陸習慣）；影片和貼文的標題保持原文
const WORDS = [['長影片', '长视频'], ['短影片', '短视频'], ['影片', '视频'], ['貼文', '帖子'], ['限動', '快拍'], ['留言', '评论'], ['海巡', '互动'], ['持平', '不变'], ['篩選', '筛选'], ['資料', '数据'], ['數據', '数据'], ['點擊', '点击'], ['標題', '标题']];
const FROM = '並併來個偵傳內凍別則剛動區單圍圖執報對帳幾後從愛態應戰捨掛換擇擊擋據敗數斷時會條標檢殘沒減測滿為無爾狀現當發監確禮積筆範篩簡紀約純組結給統絲經網總續與舊萬蓋薦號補裡覽觀訂計記試認誤請識讀變讚貼資較載輪輸這連週進過選還鈕錄長閉開間閱關隊響頁頂項預頻顆題類體麼黃點齊龐';
const TO = '并并来个侦传内冻别则刚动区单围图执报对帐几后从爱态应战舍挂换择击挡据败数断时会条标检残没减测满为无尔状现当发监确礼积笔范筛简纪约纯组结给统丝经网总续与旧万盖荐号补里览观订计记试认误请识读变赞贴资较载轮输这连周进过选还钮录长闭开间阅关队响页顶项预频颗题类体么黄点齐庞';
const MAP = new Map([...FROM].map((c, i) => [c, TO[i]]));

let on = false;
const before = new Map(); // 節點 → 原文，切回其他隊時還原
export function toHans(text) {
  for (const [a, b] of WORDS) text = text.replaceAll(a, b);
  return [...text].map(c => MAP.get(c) ?? c).join('');
}
export const zhHans = text => (on ? toHans(text) : text);

function convert(root) {
  if (root.nodeType === 3) {
    const p = root.parentElement;
    if (!p || p.closest('a, #teams, script, style')) return;
    const next = toHans(root.data);
    if (next !== root.data) { before.set(root, root.data); root.data = next; }
    return;
  }
  if (root.nodeType !== 1) return;
  for (const e of [root, ...root.querySelectorAll('[aria-label]')]) {
    const v = e.getAttribute('aria-label');
    if (v) e.setAttribute('aria-label', toHans(v));
  }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  nodes.forEach(convert);
}

let watcher;
export function simplify(want) {
  if (want === on) return;
  on = want;
  document.documentElement.lang = on ? 'zh-Hans' : 'zh-Hant';
  if (on) {
    convert(document.body);
    watcher = new MutationObserver(list => { for (const m of list) m.addedNodes.forEach(convert); });
    watcher.observe(document.body, { childList: true, subtree: true });
  } else {
    watcher.disconnect();
    for (const [node, text] of before) if (node.isConnected) node.data = text;
    before.clear();
  }
  document.title = zhHans('頻道例行公事');
}
