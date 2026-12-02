/* OCTA web app — 4.17 推演沙盤: a crowd of characters plays out how something will go, and you get a forecast report.
   Opened with 「/推演」 in a chat (or 「幫我推演…」 in plain words). The bot does it with its own AI; afterwards
   「跟〇〇聊：…」 talks to one of the characters. */
'use strict';
function simSheet(){const c=conv(cur);if(!c)return;
  const sh=openSheet(`${sheetHead(I18N.t('推演沙盤'),I18N.t('用一群模擬角色推演一件事接下來會怎麼發展：誰會支持、誰會反對、風向怎麼變，最後給你一份預測報告。用的是這個機器人自己的 AI，不用另外付費。'))}
    <label class="field"><span>${I18N.t('想預測什麼')}</span><textarea id="simQ" rows="2" maxlength="1000" placeholder="${esc(I18N.t('例如：貳宿下個月平日房價調漲 10%，熟客和網友會有什麼反應？'))}"></textarea></label>
    <label class="field"><span>${I18N.t('背景資料（可不填）')}</span><textarea id="simSeed" rows="5" maxlength="30000" placeholder="${esc(I18N.t('貼上新聞、公告草稿、評論、數據…；也可以先在對話裡傳檔案，它會一起讀'))}"></textarea></label>
    <div class="row2"><label class="field"><span>${I18N.t('角色數')}</span><select id="simN">${[12,24,48,100].map(v=>`<option value="${v}"${v===24?' selected':''}>${v} ${I18N.t('個')}</option>`).join('')}</select></label>
    <label class="field"><span>${I18N.t('回合數')}</span><select id="simR">${[3,5,8].map(v=>`<option value="${v}"${v===5?' selected':''}>${v} ${I18N.t('回合')}</option>`).join('')}</select></label></div>
    <label class="field"><span>${I18N.t('要測試的變數（可不填）')}</span><input id="simV" maxlength="1000" placeholder="${esc(I18N.t('例如：如果同時推出熟客 9 折呢？'))}"></label>
    <p class="hmuted">${I18N.t('角色和回合越多越準，也越花額度。做完後可以說「跟〇〇聊：問題」，直接問推演裡的某個角色。')}</p>
    <div class="errmsg" id="simErr" role="alert"></div>
    <div class="acts"><button type="button" class="ghost" id="sx">取消</button><button type="button" class="btn" id="simGo">${ic('sparkle')}<span>${I18N.t('開始推演')}</span></button></div>`,'sm');
  paintIcons(sh);$('sx').onclick=closeSheet;$('simQ').focus();
  $('simGo').onclick=async()=>{const b=$('simGo');b.disabled=true;$('simErr').textContent='';
    try{await api('sim/'+cur,'POST',{question:$('simQ').value.trim(),seed:$('simSeed').value.trim(),agents:+$('simN').value,rounds:+$('simR').value,vars:$('simV').value.trim()});
      closeSheet(true);toast(I18N.t('開始推演了，做完會在對話裡回報'));refresh()}
    catch(e){$('simErr').textContent=e.message;b.disabled=false}}}
