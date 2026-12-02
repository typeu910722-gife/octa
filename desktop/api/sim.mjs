// 4.17 推演沙盤 (in the spirit of MiroFish, built on the bot's own AI — no extra API key, no extra service):
// from background material and a question, the bot builds a crowd of characters, plays several rounds of how they react
// to each other, and writes a forecast report. Afterwards you can talk to any character.
//   POST sim/<conv> {question, seed?, agents (12|24|48|100), rounds (3|5|8), vars?}
// It is one job for the bot: the method below is its instruction; the files go to its 輸出 folder.
import { addJob, addMsg, bump, loadAll } from './db.mjs';
import { clean, err } from './util.mjs';

export const SIM_TAG = '〔推演〕';
export const SIM_AGENTS = [12, 24, 48, 100];
export const SIM_ROUNDS = [3, 5, 8];

export function simPlan(b) {
  const question = clean(b?.question, 1000);
  if (!question) return { error: '要推演什麼？請寫下想預測的問題' };
  return {
    question,
    seed: clean(b?.seed, 30000),
    agents: SIM_AGENTS.includes(+b?.agents) ? +b.agents : 24,
    rounds: SIM_ROUNDS.includes(+b?.rounds) ? +b.rounds : 5,
    vars: clean(b?.vars, 1000)
  };
}
// the method (the same steps as MiroFish: material → characters → rounds → report → talk to anyone)
export function simPrompt(p) {
  return [
    `${SIM_TAG}請幫我做一次「推演沙盤」：用一群模擬角色，推演下面這件事接下來會怎麼發展。`,
    `要預測的問題：${p.question}`,
    p.vars ? `要測試的變數（上帝視角，從第 2 回合開始加進去，比較加入前後的差別）：${p.vars}` : '',
    p.seed ? `背景資料：\n${p.seed}` : '背景資料：用這段對話裡我給的訊息和附件；不夠的部分可以上網查證（要寫出處），查不到的不要編。',
    '',
    '照這幾步做，檔案都存到你的輸出資料夾：',
    '1. 讀背景：整理出關鍵事實、時間點、會受影響或會出聲的群體（客人、網友、員工、競爭對手、媒體、主管機關…）。事實和推測分開寫。',
    `2. 建角色：建立 ${p.agents} 個角色，比例照真實世界各群體的大小和聲量分配。每個角色寫：名字、身分、所屬群體、一開始的立場（支持／中立／反對，加 -2 到 +2 的分數）、在乎什麼、說話風格、影響力（1～5）、跟誰有關係。存成「推演_角色.json」。`,
    `3. 逐一實測：讓 ${p.agents} 個角色「每一個」都獨立回答一次這個問題（像一對一訪談，不看別人怎麼說），記錄：角色名字、群體、會不會買單／接受（是／看情況／否）、立場分數、最在意的點、一句原話。${p.agents > 24 ? '角色多，請分批做（每批 25 個），每批做完就寫進檔案，不能用估的或複製貼上湊數，' : ''}全部 ${p.agents} 筆都要有，存成「推演_實測.csv」。`,
    `4. 跑回合：一共 ${p.rounds} 回合（每回合代表一段時間，例如半天或一天，自己定並寫出來）。每回合依上一回合發生的事，讓角色各自行動：發文、留言、轉傳、私下討論、改變立場或保持沉默。要考慮意見領袖帶風向、從眾、反彈、資訊沒傳到的人、有人出面回應之後的變化。每回合記錄：發生了什麼、最有影響的 3～5 句發言（誰說的）、立場分數的平均與分佈（支持／中立／反對各幾人）、轉折點。全部寫進「推演_過程.md」。`,
    `5. 寫報告：存成「推演報告.md」，內容：一句話結論；${p.agents} 位虛擬分身實測匯總（接受／看情況／不接受各幾人和百分比、各群體的分佈表、平均立場分數、最常見的 5 個理由和代表原話）；最可能的 2～3 種結局和各自的機率；立場分佈每回合怎麼變（表格）；關鍵轉折和原因；最有影響力的角色；風險和機會；建議我怎麼做（先做什麼、要避免什麼、該說什麼話）；這次推演的不確定性和盲點。`,
    `6. 回覆我：只寫 5 到 8 行重點（結論、${p.agents} 人實測的接受比例、機率最高的結局、最大風險、第一個建議），告訴我完整報告在「推演報告.md」，最後一行列出 3 個值得聊的角色名字，提醒我可以說「跟〇〇聊：問題」直接問那個角色。`,
    '',
    '注意：這是模擬，不是事實。角色是虛構的代表人物，不要用真實的個人姓名；機率是你的判斷，要寫出依據。資料不足就照實說，不要硬湊。這件工作不要對外送出任何訊息或發文。',
    '之後我說「跟〇〇聊：…」時，讀「推演_角色.json」和「推演_過程.md」，用那個角色的身分、立場和說話風格回答（不要跳出角色，除非我說「回到你自己」）。'
  ]
    .filter(x => x !== '')
    .join('\n');
}

export async function simRoutes(c) {
  const { db, path, m, body, U, ok } = c;
  const sm = path.match(/^sim\/([^/]{1,64})$/);
  if (!sm || m !== 'POST') return null;
  const { bots, groups } = await loadAll(db, U);
  const conv = sm[1],
    bot = bots.find(b => b.id === conv),
    group = groups.find(g => g.id === conv);
  const who = bot ? bot.id : group ? group.members.find(id => bots.some(b => b.id === id)) : null;
  if (!who) return err('找不到這個機器人', 404);
  const plan = simPlan(body);
  if (plan.error) return err(plan.error);
  // what you see in the chat: a short line; the bot gets the whole method
  await addMsg(db, U, conv, 'me', `🔮 推演：${plan.question}（${plan.agents} 個角色 · ${plan.rounds} 回合${plan.vars ? ' · 測試：' + plan.vars : ''}）`);
  const job = await addJob(db, U, conv, [who], simPrompt(plan));
  await bump(db, U);
  return ok({ ok: true, job });
}
