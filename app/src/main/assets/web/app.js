'use strict';
const $=id=>document.getElementById(id);
const native=window.LedgerNative;
/* 动画速度跟随系统「动画程序时长缩放」：0=关闭，0.5=半速时长，1=默认，最高 10 倍 */
const QizhangMotion=(()=>{let scale=1;function apply(value){const n=Number(value);scale=Number.isFinite(n)&&n>=0?Math.min(n,10):1;document.documentElement.style.setProperty('--motion-scale',String(scale));document.documentElement.classList.toggle('motion-reduced',scale===0);return scale}function sync(){try{const value=Number(window.LedgerNative?.animatorScale?.());if(Number.isFinite(value))apply(value)}catch(_){}}function duration(ms){return Math.max(0,Math.round(Number(ms||0)*scale))}function reduced(){return scale===0||!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)}sync();return{apply,sync,duration,reduced,get scale(){return scale}}})();
window.QizhangMotion=QizhangMotion;
/* 显示与偏好：只保存在本机 WebView localStorage，默认值保持原有行为 */
const QizhangPrefs={maskAssets:false,hideZero:false,haptics:true,ledgerFilter:'all',theme:'system',defaultPage:'ledger',statsType:'balance'};
try{const saved=JSON.parse(localStorage.getItem('qizhang.prefs.v1')||'{}');if(saved&&typeof saved==='object'){for(const key of ['maskAssets','hideZero','haptics'])if(typeof saved[key]==='boolean')QizhangPrefs[key]=saved[key];if(['all','expense','income'].includes(saved.ledgerFilter))QizhangPrefs.ledgerFilter=saved.ledgerFilter;if(['system','light','dark'].includes(saved.theme))QizhangPrefs.theme=saved.theme;if(['ledger','stats','assets','settings'].includes(saved.defaultPage))QizhangPrefs.defaultPage=saved.defaultPage;if(['balance','expense','income'].includes(saved.statsType))QizhangPrefs.statsType=saved.statsType}}catch(_){}
let systemDarkOverride=null;
try{const nativePrefs=native?.uiPreferences?JSON.parse(native.uiPreferences()):null;if(nativePrefs?.ok){if(['system','light','dark'].includes(nativePrefs.theme))QizhangPrefs.theme=nativePrefs.theme;if(['ledger','stats','assets','settings'].includes(nativePrefs.defaultPage))QizhangPrefs.defaultPage=nativePrefs.defaultPage;if(['balance','expense','income'].includes(nativePrefs.statsType))QizhangPrefs.statsType=nativePrefs.statsType;if(typeof nativePrefs.systemDark==='boolean')systemDarkOverride=nativePrefs.systemDark}}catch(_){}
window.QizhangPrefs=QizhangPrefs;
function saveQizhangPrefs(){try{localStorage.setItem('qizhang.prefs.v1',JSON.stringify(QizhangPrefs))}catch(_){}try{native?.setUiPreference?.('theme',QizhangPrefs.theme);native?.setUiPreference?.('defaultPage',QizhangPrefs.defaultPage);native?.setUiPreference?.('statsType',QizhangPrefs.statsType)}catch(_){}}
const systemDark=()=>systemDarkOverride!=null?systemDarkOverride:!!(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);
function resolvedTheme(){return QizhangPrefs.theme==='system'?(systemDark()?'dark':'light'):QizhangPrefs.theme}
function applyTheme(notifyNative=true){const theme=resolvedTheme();document.documentElement.dataset.theme=theme;if(notifyNative){try{native?.setTheme?.(QizhangPrefs.theme)}catch(_){}}return theme}
applyTheme();if(window.matchMedia)matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{if(QizhangPrefs.theme==='system')applyTheme()});
// Android 11 may ship an older WebView that supports grid gap but not flex gap.
const gapProbe=document.createElement('div');gapProbe.style.cssText='display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';gapProbe.innerHTML='<div style="height:1px"></div><div style="height:1px"></div>';document.body.append(gapProbe);document.body.classList.toggle('no-flex-gap',gapProbe.scrollHeight!==3);gapProbe.remove();
let query='',searching=false;
let ledgerView=null,viewKey='',viewLimit=200,searchTimer,undoTimer;
let statsRenderKey='',statsPeriod='month',statsStart=0,statsEnd=0;
let dataRevision='',loadedScope='',loadingPage=false,editorBaseline=null,recordReturnControl=null;
const listScope=()=>JSON.stringify([month,query,filter]);
let recognitionTasks=[],recordPanelOpen=false,recordPanelClosing=false,recordAnchor=null,recordHome=null,startupPageApplied=false;
let ledgerTouchActive=false,ledgerRenderPending=false;
let lastControl=null,lastControlAt=0,sheetAnchor=null,sheetClosing=false,manualOpen=false,manualClosing=false,manualHome=null,manualAnchor=null,manualReturnControl=null,sheetDismissAction=null;
function controlBounds(control){if(!control?.getBoundingClientRect)return null;const r=control.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height,radius:parseFloat(getComputedStyle(control).borderTopLeftRadius)||Math.min(r.width,r.height)/2}}
function clickOrigin(){return Date.now()-lastControlAt<1200?controlBounds(lastControl):null}
function nativeOrigin(control){const r=controlBounds(control);if(!r)return '{}';const left=Math.max(0,r.left),top=Math.max(0,r.top),width=Math.max(0,Math.min(innerWidth,r.left+r.width)-left),height=Math.max(0,Math.min(innerHeight,r.top+r.height)-top);return JSON.stringify({left,top,width,height,radius:Math.min(r.radius,width/2,height/2),viewportWidth:innerWidth})}
document.addEventListener('click',e=>{const control=e.target.closest('button,[role="button"]');if(control){lastControl=control;lastControlAt=Date.now()}},true);
let automatic={enabled:false,applications:[]},screenshotStorage={},captureHealth={enabled:false,ready:false};
let records=[],channels={},accounts=[],bankOptions=[],customCategories={expense:[],income:[]},automationRunning=false,filter=(['all','expense','income'].includes(QizhangPrefs.ledgerFilter)?QizhangPrefs.ledgerFilter:'all'),page=QizhangPrefs.defaultPage||'ledger',month=localMonth(Date.now()),draft=null,working=false,importError='',previewUrl='',timer;
const captureName=r=>r.captureMode==='page'||['page_auto','wechat_auto','payment_auto'].some(origin=>String(r.origin||'').startsWith(origin))||/^(page_auto|wechat_auto|payment_auto)/.test(String(r.diagnostic?.trigger||''))?'自动记账':sourceNames[r.source];
const sourceNames={OCR:'摇一摇',IMAGE:'图片导入',SMS:'自动 · 短信',NOTIFICATION:'自动 · 通知',MANUAL:'手动'};
const amountFormatter=new Intl.NumberFormat('en-US',{minimumFractionDigits:0,maximumFractionDigits:2});
const money=cents=>amountFormatter.format(Number(cents||0)/100);
const amountPrefix=income=>`${income?'+':'−'} ¥`;
const signedMoney=(cents,income=false)=>`${amountPrefix(income)} ${money(cents)}`;
function escapeText(value){const e=document.createElement('span');e.textContent=value??'';return e.innerHTML.replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
function localTime(time){const d=new Date(time),pad=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`}
function localMonth(time){const d=new Date(time),value=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;return value.length<7?localTime(time).slice(0,7):value.slice(0,7)}
function monthRecords(){return records.filter(r=>r.state==='POSTED'&&localMonth(r.occurredAt)===month)}
function statisticalAmount(r){return Number(r.statisticalAmountCents??r.amountCents??0)}
function sums(list){return list.reduce((a,r)=>{a[r.direction==='INCOME'?'income':'expense']+=statisticalAmount(r);return a},{income:0,expense:0})}
function notify(text){const t=document.querySelector('.toast');t.textContent=text;t.classList.add('show');clearTimeout(timer);timer=setTimeout(()=>t.classList.remove('show'),2600)}
function showUndo(deletion){let bar=$('delete-undo');clearTimeout(undoTimer);if(!deletion||deletion.expiresAt<=Date.now()){bar?.remove();return}if(!bar){bar=document.createElement('div');bar.id='delete-undo';bar.className='delete-undo';bar.setAttribute('role','status');document.body.append(bar)}bar.innerHTML='<span>已删除</span><button type="button">撤销</button>';bar.querySelector('button').onclick=()=>{try{const result=JSON.parse(native.undoDelete(deletion.id));if(!result.ok){notify(result.error||'撤销时间已过');bar.remove();return}bar.remove();viewKey='';refresh();if(page==='stats')drawStats();notify('已恢复账单')}catch(_){notify('恢复失败，请重试')}};undoTimer=setTimeout(()=>bar.remove(),deletion.expiresAt-Date.now())}
function loadedTotals(){return ledgerView?.summary?.totals||sums(monthRecords())}
function remember(){try{native?.remember(JSON.stringify(getState()))}catch(_){}}
function getState(){return {page,recordPanel:recordPanelOpen,manualPanel:manualOpen,accountDetail:AccountExperience.state(),manualSelection:RecordExperience.state(),month,filter,billReport:BillReportUI.state(),editorBaseline,draft:draft?{...draft,...readDraft()}:null,previewUrl,manual:{amount:$('manual-amount').value,note:$('manual-note').value,type:manualType,category:manualCategory,sub:manualSub,cur:manualCur,calcAcc:manualAcc,calcOp:manualOp,transferFromUid,transferToUid},statsType,statsReimbursement,rankingType,assetsHidden,statsPeriod,statsStart,statsEnd}}
function go(id){if(window.RewardUI&&RewardUI.isOpen())RewardUI.close();closeSheet(false);$('stats-reimbursement').open=false;if(manualOpen||manualClosing)closeManual(false);if(recordPanelOpen||recordPanelClosing)closeRecordPanel(false);if(id!=='ledger'&&searching)setSearchOpen(false,false);page=id;document.querySelectorAll('.screen').forEach(s=>s.classList.toggle('mobile-active',s.id===id));if(id==='ledger')MonthlyBudget.open();if(id==='import'&&!draft)newDraft();if(id==='manual'){drawCategories();RecordExperience.manualFields()}if(id==='stats'){const preferred=['balance','expense','income'].includes(QizhangPrefs.statsType)?QizhangPrefs.statsType:'balance';statsType=preferred;if(preferred!=='balance')rankingType=preferred;drawStats();}if(id==='assets')drawAssets();if(id==='account-detail')AccountExperience.renderDetail();remember()}
function categoryStyle(r){return [iconForCategory(r.category),r.direction==='INCOME'?'pink':/交通|停车|高速/.test(r.category)?'blue':/购物|服饰|日用/.test(r.category)?'orange':'green']}
function ledgerIcon(r,pending=false){
 const wechat=r.paymentProvider==='wechat'&&['','其他','其他收入'].includes(String(r.category||'').trim());
 const [icon,color]=wechat?['weixin','green']:pending?['wand-magic-sparkles','blue']:categoryStyle(r);
 const fallback=icon?`<i class="${wechat?'fa-brands':'fa-solid'} fa-${icon}" aria-hidden="true"></i>`:`<span class="category-initial" aria-hidden="true">${escapeText(Array.from(r.category||'其他')[0])}</span>`;
 if(!r.hasMerchantIcon||!/^[a-f0-9]{64}$/.test(r.merchantIconKey||''))return `<span class="category-icon ${color}">${fallback}</span>`;
 return `<span class="category-icon ${color} merchant-icon"><img src="https://appassets.androidplatform.net/merchant-icon/${r.merchantIconKey}.img?v=${r.merchantIconRevision||0}" alt="" decoding="async"/>${fallback}</span>`;
}

function render(){
 const list=monthRecords(),total=loadedTotals(),[y,m]=month.split('-');
 document.querySelector('#month h1').textContent=`${y}年${Number(m)}月`;
 const selected=filter==='all'?'all':filter==='income'?'income':'expense',direction=selected==='income'?'INCOME':selected==='expense'?'EXPENSE':'';
 const net=total.income-total.expense,balanceValue=selected==='all'?net:total[selected];
 document.querySelector('.balance-title').textContent=selected==='all'?'本月结余':selected==='income'?'本月收入':'本月支出';
 const balanceEl=document.querySelector('.balance-number');
 balanceEl.classList.toggle('negative',selected==='all'&&net<0);
 balanceEl.innerHTML=selected==='all'?`<small>${net<0?'−':''}¥</small> ${money(Math.abs(net))}`:`<small>¥</small> ${money(total[selected])}`;
 const count=selected==='all'?((total.incomeCount??list.filter(r=>r.direction==='INCOME').length)+(total.expenseCount??list.filter(r=>r.direction!=='INCOME').length)):(total[selected+'Count']??list.filter(r=>r.direction===direction).length);
 $('home-count').textContent=`共 ${count} 笔${selected==='all'?'收支':selected==='income'?'收入':'消费'}`;
 document.querySelector('.totals').innerHTML=`<div>收入 ¥ ${money(total.income)}</div><div>支出 ¥ ${money(total.expense)}</div>`;
 drawChart(list,new Date(),ledgerView?.summary?.days);
 const previous=localMonth(new Date(Number(y),Number(m)-2,1).getTime()),previousTotals=ledgerView?.summary?.previous,fallbackPrevious=sums(records.filter(r=>r.state==='POSTED'&&localMonth(r.occurredAt)===previous));
 const before=selected==='all'?(previousTotals?(previousTotals.income-previousTotals.expense):(fallbackPrevious.income-fallbackPrevious.expense)):(previousTotals?.[selected]??fallbackPrevious[selected]);
 $('home-change').textContent=before?`较上月 ${balanceValue>=before?'↑':'↓'} ${Math.abs((balanceValue-before)/Math.abs(before)*100).toFixed(0)}%`:'本月每日趋势';
 MonthlyBudget.render(total.expense,selected==='income',month);
 const shown=records.filter(r=>(r.state==='POSTED'||r.state==='REVIEW')&&(query||localMonth(r.occurredAt)===month)
  &&(selected==='all'||(selected==='income'?r.direction==='INCOME':r.direction!=='INCOME'))
  &&(!query||FuzzyMatch.test(query,[r.merchant,r.category,r.note,r.transactionId,sourceNames[r.source]])));
 const timeline=shown.map(record=>({record,time:record.occurredAt,id:record.id})).sort((a,b)=>b.time-a.time||b.id-a.id);
 const groups=new Map();for(const item of timeline){const key=localTime(item.time).slice(0,10);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item)}
 const dailyTotals=new Map();if(!query&&ledgerView?.summary?.days)for(const row of ledgerView.summary.days){
  if(selected==='all')dailyTotals.set(row.day,(dailyTotals.get(row.day)||0)+(row.direction==='INCOME'?row.amount:-row.amount));
  else if(row.direction===direction)dailyTotals.set(row.day,(dailyTotals.get(row.day)||0)+row.amount);
 }
 const today=localTime(Date.now()).slice(0,10),yesterday=localTime(Date.now()-86400000).slice(0,10);
 const timelineMarkup=[...groups].map(([key,items])=>{
  const rows=items.filter(item=>item.record).map(item=>item.record),d=new Date(items[0].time);
  const label=key===today?'今天':key===yesterday?'昨天':['星期日','星期一','星期二','星期三','星期四','星期五','星期六'][d.getDay()];
  const pending=rows.filter(r=>r.state==='REVIEW').length;
  const daySums=sums(rows.filter(r=>r.state==='POSTED'));
  const dayTotal=!query&&ledgerView?.summary?.days?(dailyTotals.get(d.getDate())||0):(selected==='all'?daySums.income-daySums.expense:daySums[selected]);
  const dayText=selected==='all'?`${dayTotal<0?'−':''}¥ ${money(Math.abs(dayTotal))}`:'¥ '+money(dayTotal);
  return `<div class="date-line day-header"><span>${d.getMonth()+1}月${d.getDate()}日　${label}</span><span>${pending?pending+' 笔待确认':rows.some(r=>r.state==='POSTED')?dayText:'识别记录'}</span></div><section class="card transactions">`+items.map(item=>{
   const r=item.record;
   const pending=r.state==='REVIEW',income=r.direction==='INCOME',source=captureName(r)||'手动',aiSource=['OCR','IMAGE'].includes(r.source);
   return swipeRow(`<button class="transaction entry ${pending?'ai-pending-entry':''}" ${pending?'data-pending':'data-record'}="${r.id}" aria-label="${pending?'':'编辑'}${escapeText(r.merchant||'待补全商户')}，${pending?'待确认记账':(income?'收入':'支出')+money(r.amountCents)+'元'}，${escapeText(r.category||'其他')}，${escapeText(source)}">${ledgerIcon(r,pending)}<span class="record-main entry-text"><span class="record-name entry-title">${escapeText(r.merchant||'待补全商户')}</span><span class="record-meta entry-subtitle"><span class="record-time">${localTime(r.occurredAt).slice(11)}</span><span class="record-category">${escapeText(r.category||'其他')}</span>${BillLabels.badge(r)}${r.refund?.refundedCents?`<span class="tag refunded">已退 ¥${money(r.refund.refundedCents)}</span>`:''}${r.isReimbursementRepayment?`<span class="tag reimbursement-received">含报销到账 ¥${money(r.reimbursementReceivedCents)}</span>`:""}<span class="tag ${aiSource?'ai':r.source==='MANUAL'?'manual':''}">${escapeText(source)}</span></span></span>${pending?'<span class="pending tag">待确认</span>':`<span class="amount entry-amount ${income?'positive':''}">${signedMoney(r.amountCents,income)}</span>`}<span class="chevron" aria-hidden="true">›</span></button>`,r.id,false,r.merchant||'账单',false,!pending&&!income);
  }).join('').replace(/data-swipe-key="record:/g,'data-swipe-key="record:')+'</section>';
 }).join('');
 renderTimeline((query?'<p class="search-scope">搜索全部月份</p>':'')+(timelineMarkup||`<div class="empty-state">${query?'未找到匹配的账单':'这个月还没有'+(selected==='income'?'收入':'支出')+'账单'}<br>点击底部 + 手动记账或导入账单截图</div>`)+(ledgerView?.hasMore?'<button type="button" id="load-more-records" class="load-more-records">加载更多账单</button>':''));
 if($('load-more-records'))$('load-more-records').onclick=loadMoreRecords;
 $('entries').querySelectorAll('.merchant-icon img').forEach(img=>{const failed=()=>{img.parentElement.classList.remove('merchant-icon');img.remove()};img.onerror=failed;if(img.complete&&!img.naturalWidth)failed()});
 $('entries').querySelectorAll('[data-record],[data-pending]').forEach(e=>e.onclick=()=>openRecord(Number(e.dataset.record||e.dataset.pending),false,e.getBoundingClientRect()));
 $('entries').querySelectorAll('[data-task]').forEach(e=>e.onclick=()=>openTask(Number(e.dataset.task),e.getBoundingClientRect()));
 bindSwipeRows();
 document.querySelectorAll('[data-filter]').forEach(e=>{e.classList.toggle('active',e.dataset.filter===filter);e.setAttribute('aria-pressed',String(e.dataset.filter===filter))});
 drawSettings();
 document.documentElement.classList.remove('booting');
}
// Keep unchanged rows alive across native snapshot updates. Replacing a button
// between touch-down and touch-up cancels its click in Android WebView.
function renderTimeline(markup){
 if(ledgerTouchActive){ledgerRenderPending=true;return}
 if($('entries')._timelineMarkup===markup)return;
 const existing=new Map(Array.from($('entries').querySelectorAll('.swipe-row')).map(row=>[row.dataset.swipeKey,row]));
 const template=document.createElement('template');template.innerHTML=markup;
 template.content.querySelectorAll('.swipe-row').forEach(row=>{const previous=existing.get(row.dataset.swipeKey),html=row.outerHTML;if(previous&&previous._timelineMarkup===html)row.replaceWith(previous);else row._timelineMarkup=html});
 // Avoid detaching the touch target at all when the timeline has not changed.
 $('entries').textContent='';$('entries').appendChild(template.content);$('entries')._timelineMarkup=markup;
}
const taskNames={QUEUED:'等待识别',CAPTURING:'正在截图',RECOGNIZING:'AI 识别中',FAILED:'识别失败',NO_BILL:'未识别到账单',DUPLICATE:'已跳过重复',CANCELLED:'已停止',REVIEW:'待确认',SUCCEEDED:'已记账'};
function swipeRow(content,id,task,label,busy=false,refundable=false){return `<div class="swipe-row${refundable?' has-refund':''}" data-swipe-key="${task?'task':'record'}:${id}"><div class="swipe-actions">${refundable?`<button class="swipe-refund" type="button" tabindex="-1" aria-hidden="true" aria-label="退款${escapeText(label)}" data-refund-id="${id}"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i><span>退款</span></button>`:''}<button class="swipe-delete" type="button" tabindex="-1" aria-hidden="true" aria-label="删除${escapeText(label)}" data-delete-id="${id}" data-delete-task="${task}" ${busy?'disabled':''}><i class="fa-regular fa-trash-can" aria-hidden="true"></i><span>${busy?'识别中':'删除'}</span></button></div>${content}</div>`}
function setSwipeOpen(row,open){row.classList.toggle('swipe-open',open);row.classList.remove('swipe-dragging');row.querySelectorAll('.swipe-actions button').forEach(b=>{b.tabIndex=open?0:-1;b.setAttribute('aria-hidden',String(!open))});row.querySelector('.entry').style.removeProperty('transform')}
function closeSwipeRows(except=null){$('entries').querySelectorAll('.swipe-open').forEach(row=>{if(row!==except)setSwipeOpen(row,false)})}
function bindSwipeRows(){
 $('entries').querySelectorAll('.swipe-row').forEach(row=>{
  if(row._swipeBound)return;row._swipeBound=true;
  const entry=row.querySelector('.entry'),remove=row.querySelector('.swipe-delete'),refund=row.querySelector('.swipe-refund');let gesture=null,suppressUntil=0;
  if(refund)refund.onclick=()=>showRefundSheet(Number(refund.dataset.refundId));
  const actionWidth=()=>row.classList.contains('has-refund')?-156:-80;
  entry.addEventListener('pointerdown',e=>{if(e.isPrimary===false||e.button>0)return;closeSwipeRows(row);gesture={id:e.pointerId,x:e.clientX,y:e.clientY,base:row.classList.contains('swipe-open')?actionWidth():0,axis:''}});
  entry.addEventListener('pointermove',e=>{if(!gesture||e.pointerId!==gesture.id)return;const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;if(!gesture.axis&&Math.max(Math.abs(dx),Math.abs(dy))>10){gesture.axis=Math.abs(dx)>Math.abs(dy)*1.3?'x':'y';if(gesture.axis==='x')try{entry.setPointerCapture(e.pointerId)}catch(_){}}if(gesture.axis!=='x')return;row.classList.add('swipe-dragging');e.preventDefault();entry.style.transform=`translateX(${Math.max(actionWidth(),Math.min(0,gesture.base+dx))}px)`;suppressUntil=Date.now()+400});
  const finish=e=>{if(!gesture||e.pointerId!==gesture.id)return;if(gesture.axis==='x'){const open=e.type!=='pointercancel'&&gesture.base+e.clientX-gesture.x<-36;setSwipeOpen(row,open);suppressUntil=Date.now()+400}gesture=null};
  // Android implicitly captures the original text/icon target. Its release bubbles
  // when capture moves to this button; that is not cancellation of our gesture.
  entry.addEventListener('pointerup',finish);entry.addEventListener('pointercancel',finish);entry.addEventListener('lostpointercapture',e=>{if(e.target===entry&&gesture){row.classList.remove('swipe-dragging');entry.style.removeProperty('transform');gesture=null}});
  entry.addEventListener('click',e=>{if(Date.now()<suppressUntil||row.classList.contains('swipe-open')){e.preventDefault();e.stopImmediatePropagation();if(Date.now()>=suppressUntil)setSwipeOpen(row,false)}},true);
  row.addEventListener('keydown',e=>{if(e.key==='Escape')setSwipeOpen(row,false)});
  const activateDelete=()=>{if(row.classList.contains('swipe-open')&&!remove.disabled)deleteEntry(Number(remove.dataset.deleteId),remove.dataset.deleteTask==='true')};
  let deletePress=null,pointerHandled=false;
  remove.addEventListener('pointerdown',e=>{pointerHandled=true;if(e.isPrimary===false||e.button>0||remove.disabled||!row.classList.contains('swipe-open'))return;deletePress={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};try{remove.setPointerCapture(e.pointerId)}catch(_){}});
  remove.addEventListener('pointermove',e=>{if(deletePress?.id===e.pointerId&&Math.hypot(e.clientX-deletePress.x,e.clientY-deletePress.y)>10)deletePress.moved=true});
  remove.addEventListener('pointercancel',()=>{deletePress=null});
  // Recent Android WebViews can omit click immediately after a swipe. Activate
  // a genuine tap on pointer-up; ignore its later compatibility click.
  remove.addEventListener('pointerup',e=>{if(deletePress?.id!==e.pointerId)return;const press=deletePress;deletePress=null;const r=remove.getBoundingClientRect();if(press.moved||Math.hypot(e.clientX-press.x,e.clientY-press.y)>10||e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return;e.preventDefault();activateDelete()});
  remove.onclick=e=>{if(!pointerHandled||e.detail===0)activateDelete()};
 });
}
$('entries').addEventListener('pointerdown',e=>{if(!e.target.closest('.swipe-row'))closeSwipeRows()});
$('entries').addEventListener('pointerdown',e=>{if(e.isPrimary!==false)ledgerTouchActive=true},true);
function finishLedgerTouch(){ledgerTouchActive=false;if(ledgerRenderPending){ledgerRenderPending=false;setTimeout(()=>render(),80)}}
document.addEventListener('pointerup',finishLedgerTouch,true);document.addEventListener('pointercancel',finishLedgerTouch,true);window.addEventListener('blur',finishLedgerTouch);
function openTask(id,anchor=null){if(recordPanelClosing)closeRecordPanel(false);recordReturnControl=document.activeElement;editorBaseline=null;const t=recognitionTasks.find(t=>t.id===id);if(!t){notify('识别记录已不存在');return}if(t.recordId){openRecord(t.recordId,false,anchor);return}draft={id:0,recognitionTaskId:t.id,taskStatus:t.status,source:t.source,captureMode:/^(page_auto|wechat_auto|payment_auto)/.test(String(t.origin||''))?'page':'',amount:'',merchant:'',category:'其他',direction:'EXPENSE',occurredAt:t.createdAt,note:'',reason:t.message,state:'REVIEW',rawText:''};working=['CAPTURING','QUEUED','RECOGNIZING'].includes(t.status);importError=t.status==='FAILED'?t.message:'';previewUrl=t.hasScreenshot?'https://appassets.androidplatform.net/task-capture/'+t.id+'.jpg':'';updateEditor();showRecordPanel(anchor);remember()}
function syncTaskEditor(){if((!recordPanelOpen&&page!=='import')||!draft?.recognitionTaskId)return;const t=recognitionTasks.find(t=>t.id===draft.recognitionTaskId);if(!t)return;if(t.recordId&&working){const r=records.find(r=>r.id===t.recordId);if(r){applyRecord(r);remember()}return}if(t.status!==draft.taskStatus||(!previewUrl&&t.hasScreenshot)){draft={...draft,...readDraft(),taskStatus:t.status,reason:t.message};working=['CAPTURING','QUEUED','RECOGNIZING'].includes(t.status);importError=t.status==='FAILED'?t.message:'';if(t.hasScreenshot)previewUrl='https://appassets.androidplatform.net/task-capture/'+t.id+'.jpg';updateEditor();remember()}}
function capsuleBounds(){return {left:innerWidth/2-80,top:innerHeight-90,width:160,height:52}}
function fluidPanel(panel,origin,reverse=false,done=()=>{}){
 FluidMotion.run(panel,origin,reverse,done,$('record-shade'));
}
function showRecordPanel(origin){if(page==='import')go('ledger');if(recordPanelOpen)return;closeSheet(false);const panel=$('record-panel');recordAnchor=origin?{left:origin.left,top:origin.top,width:origin.width,height:origin.height}:capsuleBounds();recordHome=document.createComment('record-editor-home');$('import').before(recordHome);panel.querySelector('.record-panel-content').append($('import'));recordPanelOpen=true;panel.hidden=false;panel.open=true;$('record-shade').hidden=false;PanelFocus.activate(panel,recordReturnControl);fluidPanel(panel,recordAnchor);remember()}
function closeRecordPanel(animate=true,done=()=>{}){const panel=$('record-panel');if(!panel.open){done();return}recordPanelOpen=false;recordPanelClosing=true;const finish=()=>{FluidMotion.stop(panel);panel.removeAttribute('style');panel.classList.remove('morphing');panel._fade?.cancel();panel._fade=null;panel.querySelector('.record-panel-content').style.opacity='1';panel.hidden=true;panel.open=false;$('capture-preview').removeAttribute('src');$('capture-gallery').innerHTML='';$('record-shade').hidden=true;document.querySelector('.workspace').removeAttribute('aria-hidden');if(recordHome){recordHome.replaceWith($('import'));recordHome=null}PanelFocus.release(panel);recordPanelClosing=false;remember();done()};if(animate)fluidPanel(panel,recordAnchor,true,finish);else finish()}
function settingsHelp(){showSheet('如何记账',`<div class="settings-help"><h3>自动记支出</h3><p>开启微信或支付宝开关并授权页面识别，支付成功后自动截图识别入账。</p><h3>摇一摇补录</h3><p>打开支付结果或账单详情，摇动手机补录；收入可用手动记账或导入截图记录。</p><h3>数据保存在本机</h3><p>识别与账本都在本机完成，截图不上传、不联网。</p></div>`)}
function drawSettings(){
 for(const toggle of document.querySelectorAll('[data-payment-app]')) {
  const app=(automatic.applications||[]).find(a=>a.packageName===toggle.dataset.paymentApp);
  toggle.setAttribute('aria-checked',String(!!(automatic.enabled&&app?.selected)));
  toggle.disabled=!!app&&!app.installed&&!app.selected;
  toggle.title=app&&!app.installed?'请先安装'+app.label:'';
 }
 $('automatic-status-label').textContent=automatic.enabled?(!channels.ocr?.permitted?'等待页面识别授权':automationRunning?'已开启 · 仅识别所选应用的支付成功页':'正在启动识别服务'):'首次开启，将引导完成页面识别授权';
 for(const toggle of document.querySelectorAll('[data-channel]')){
  const key=toggle.dataset.channel,state=channels[key]||{enabled:false,permitted:false};
  toggle.setAttribute('aria-checked',String(!!state.enabled));
  let label=state.enabled?'已开启':'已关闭';
  if(state.enabled&&!state.permitted)label='等待授权';
  else if(state.enabled&&state.permitted)label=key==='ocr'?(captureHealth.shakeMessage||'正在启动摇动监听'):key==='sms'?'等待交易短信':state.connected?'已连接':'等待连接';
  const detail=!state.enabled&&state.permitted?'系统仍授权':key==='ocr'?(state.enabled?'检查后台设置':'截图识别'):key==='sms'?'银行交易短信':'交易通知';
  const copy=toggle.dataset.channel==='ocr'?document.querySelector('[data-channel-info=ocr]'):toggle.parentElement.querySelector('.setting-copy');
  copy.querySelector('.permission').textContent=`${label} · ${detail}`;
  copy.setAttribute('aria-label',`${toggle.getAttribute('aria-label')}，${label}，${detail}`);
 }
}
function drawChart(list,now=new Date(),aggregated=null){
 const [year,mo]=month.split('-').map(Number),days=new Date(year,mo,0).getDate(),current=localMonth(now.getTime());
 const eligible=list.filter(r=>r.state==='POSTED'&&localMonth(r.occurredAt)===month&&Number.isSafeInteger(r.amountCents)&&r.amountCents>0&&['INCOME','EXPENSE'].includes(r.direction));
 // Current months stop at today, except explicitly dated future records. Past months use the full month.
 const lastDay=month<current?days:Math.max(month===current?now.getDate():1,...(aggregated?aggregated.map(r=>r.day):eligible.map(r=>new Date(r.occurredAt).getDate())));
 const mode=filter==='income'?'income':'expense',name=mode==='income'?'累计收入':'累计支出',values=Array(lastDay).fill(0);
 if(aggregated)aggregated.filter(r=>r.direction===(mode==='income'?'INCOME':'EXPENSE')).forEach(r=>values[r.day-1]+=r.amount);else eligible.filter(r=>r.direction===(mode==='income'?'INCOME':'EXPENSE')).forEach(r=>values[new Date(r.occurredAt).getDate()-1]+=statisticalAmount(r));
 let sum=0;const cumulative=[0,...values.map(v=>sum+=v)];
 // A simple sparkline: zero at the beginning, cumulative values with a little headroom.
 const max=Math.max(sum,100)*1.08,y=v=>54-v/max*46,points=cumulative.map((v,i)=>[i*250/lastDay,y(v)]),zero=y(0);
 const path=points.map(([x,y],i)=>`${i?'L':'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' '),svg=document.querySelector('.chart svg');
 svg.querySelectorAll('path')[0].setAttribute('d',`${path} V${zero} H0Z`);svg.querySelectorAll('path')[1].setAttribute('d',path);
 svg.querySelector('g').innerHTML=[0,lastDay].map(d=>`<circle cx="${points[d][0]}" cy="${points[d][1]}" r="1.5"/>`).join('');
 svg.setAttribute('role','img');svg.setAttribute('aria-label',`${year}年${mo}月每日${name}，月初从零开始，截至${mo}月${lastDay}日，${name}${money(sum)}元。仅计入已确认账单。`);
 let caption=document.querySelector('.trend-caption');if(!caption){caption=document.createElement('button');caption.className='trend-caption';caption.type='button';document.querySelector('.chart').prepend(caption)}caption.textContent=`每日${name} · 查看明细`;caption.onclick=showTrendDetails;caption.setAttribute('aria-label',`查看每日${name}明细`);
 const buckets=Array(8).fill(0);values.forEach((v,i)=>buckets[Math.min(7,Math.floor(i/lastDay*8))]+=v);const peak=Math.max(1,...buckets);
 $('home-bars').innerHTML=buckets.map((v,i)=>`<i style="height:${v?Math.max(6,v/peak*51):3}px;--bar-index:${i}" aria-hidden="true"></i>`).join('');
 $('home-bars').setAttribute('aria-label',`${name}${money(sum)}元，按日期分为八段`);
 svg.dataset.endDay=lastDay;svg.dataset.endCents=sum;svg.dataset.maxCents=max;svg.dataset.dailyCents=JSON.stringify(cumulative);
}
function showTrendDetails(){
 const svg=document.querySelector('.chart svg'),last=Number(svg.dataset.endDay),[year,mo]=month.split('-').map(Number),list=monthRecords(),mode=filter==='income'?'income':'expense',label=mode==='income'?'收入':'支出';let cumulative=0;
 const rows=Array.from({length:last},(_,i)=>{const day=i+1,total=ledgerView?.summary?.days?ledgerView.summary.days.filter(r=>r.day===day&&r.direction===(mode==='income'?'INCOME':'EXPENSE')).reduce((s,r)=>s+r.amount,0):sums(list.filter(r=>new Date(r.occurredAt).getDate()===day))[mode];cumulative+=total;return `<tr><th scope="row">${mo}/${day}</th><td>${money(total)}</td><td>${money(cumulative)}</td></tr>`}).join('');
 showSheet(`${year}年${mo}月每日${label}`,`<div class="trend-curve">${svg.outerHTML}</div><p class="sheet-copy">仅计入已确认${label}账单。月初从 0 开始，逐日累加${label}金额；待确认及失败的识别不计入。</p><div class="trend-table-wrap"><table class="trend-table"><thead><tr><th scope="col">日期</th><th scope="col">当日${label}（元）</th><th scope="col">累计${label}（元）</th></tr></thead><tbody>${rows}</tbody></table></div>`);
}

function refresh(){
 if(!native){render();return true}
 try{
  const scope=listScope();
  const directionKey=filter==='all'?'':filter==='income'?'INCOME':'EXPENSE';
  const result=JSON.parse(native.snapshotFirst?native.snapshotFirst(month,query,directionKey,viewKey):native.snapshotView?native.snapshotView(month,query,viewLimit,directionKey,viewKey):native.snapshot());
  if(result.error||result.ok===false)throw Error(result.error);
  if(result.unchanged)return false;
  const retainTail=!!native.snapshotFirst&&loadedScope===scope&&dataRevision===result.dataRevision&&records.length>(result.records||[]).length;
  const previousView=ledgerView;
  records=retainTail?[...result.records,...records.slice(result.records.length)]:result.records;
  viewKey=result.viewKey||'';dataRevision=result.dataRevision||'';loadedScope=scope;
  ledgerView=result.ledgerView||null;
  if(retainTail&&ledgerView){ledgerView.hasMore=previousView.hasMore;ledgerView.nextCursor=previousView.nextCursor}
  recognitionTasks=result.recognitionTasks||[];channels=result.channels;accounts=result.accounts||[];bankOptions=result.bankOptions||[];customCategories=result.customCategories||{expense:[],income:[]};try{if(typeof CategoryTree!=='undefined')CategoryTree.mergeNative(customCategories)}catch(_){}automationRunning=!!result.automationRunning;automatic=result.automatic||{enabled:false,applications:[]};screenshotStorage=result.screenshotStorage||{};captureHealth=result.captureHealth||{enabled:false,ready:false};
  MonthlyBudget.update(result.monthlyBudgetCents);
  showUndo(result.pendingDeletion);render();syncTaskEditor();syncRecordHistory();syncBooksHeader();return true;
 }catch(_){notify('账本读取失败，请重试');return false}
}
function loadMoreRecords(){
 if(loadingPage)return;
 if(!native?.recordPage){viewLimit+=200;refresh();return}
 const cursor=ledgerView?.nextCursor;if(!cursor)return;
 loadingPage=true;
 try{
  const result=JSON.parse(native.recordPage(month,query,filter==='all'?'':filter==='income'?'INCOME':'EXPENSE',cursor.occurredAt,cursor.id,dataRevision));
  if(!result.ok)throw Error(result.error);
  if(result.reset){viewKey='';refresh();notify('账本已更新，请继续加载');return}
  const knownIds=new Set(records.map(r=>r.id));records.push(...result.records.filter(r=>!knownIds.has(r.id)));
  ledgerView.hasMore=result.ledgerView.hasMore;ledgerView.nextCursor=result.ledgerView.nextCursor;render();
 }catch(_){notify('更多账单读取失败，请重试')}finally{loadingPage=false}
}
function newDraft(){editorBaseline=null;draft={id:0,amount:'',direction:'EXPENSE',merchant:'',category:'餐饮',occurredAt:Date.now(),note:'',state:'REVIEW',source:'MANUAL',reason:'',rawText:''};previewUrl='';importError='';updateEditor()}
function recordWithDetails(record){
 if(record._detailsLoaded||!native?.recordDetails)return {...record};
 try{const details=JSON.parse(native.recordDetails(record.id));if(!details.ok)throw Error(details.error);return {...record,...details.record,rawText:details.rawText,history:details.history}}
 catch(_){notify('详情读取失败，请重新打开');return {...record,history:[],rawText:''}}
}
function syncRecordHistory(){
 if(!draft?.id||(!recordPanelOpen&&page!=='import'))return;
 const current=records.find(r=>r.id===draft.id);if(!current)return;
 const revision=r=>JSON.stringify([r.refund,r.historyRevision,r.hasScreenshot,r._storedMerchant??r.merchant,r.hasMerchantIcon,r.merchantIconKey,r.merchantIconRevision,r.iconStatus,r.paymentProvider,r.tags,r.requiresReimbursement]);
 if(revision(current)===revision(draft))return;
 const wasDirty=editorDirty(),edits=readDraft(),financialChanged=current.amountCents!==draft.amountCents;
 const merchant=edits.merchant===(draft._storedMerchant??draft.merchant)?current.merchant:edits.merchant;
 const tags=JSON.stringify(edits.tags)===JSON.stringify(draft.tags||[])?current.tags:edits.tags;
 const requiresReimbursement=edits.requiresReimbursement===!!draft.requiresReimbursement?!!current.requiresReimbursement:edits.requiresReimbursement;
 draft={...draft,...recordWithDetails(current),...edits,merchant,tags,requiresReimbursement,_storedMerchant:current.merchant,amount:financialChanged?String(current.amountCents/100):edits.amount};
 updateEditor();if(!wasDirty)editorBaseline=JSON.stringify(readDraft());remember();
}
function readDraft(){return {merchant:$('merchant').value,category:$('category').textContent,amount:$('amount').value,direction:$('direction').dataset.value,occurredAt:draft&&(draft.refund||localTime(draft.occurredAt)===$('occurred-at').value)?draft.occurredAt:new Date($('occurred-at').value).getTime(),note:$('note').value,tags:BillLabels.read(),requiresReimbursement:$('reimbursement-yes').getAttribute('aria-pressed')==='true',...(draft?.accountSelectionSpecified?{accountUid:draft.accountUid}:{} )}}
function updateEditor(){if(!draft)return;$('merchant').value=draft.merchant||'';$('category').textContent=draft.category||'其他';$('occurred-at').value=localTime(draft.occurredAt||Date.now());updateTimeChip();$('amount').parentElement.classList.remove('error-field');$('amount').value=draft.amount??(draft.amountCents!=null?String(draft.amountCents/100):'');$('note').value=draft.note||'';$('direction').dataset.value=draft.direction||'EXPENSE';$('direction').textContent=draft.direction==='INCOME'?'收入':'支出';updateAmountSign();syncRecordDirectionTabs();$('source-label').textContent=draft.captureMode==='page'?'交易自动识别':({OCR:'摇一摇识别',IMAGE:'截图识别',SMS:'短信记账',NOTIFICATION:'通知记账',MANUAL:'手动记账'})[draft.source]||'';
 BillLabels.renderEditor(draft,working);
 document.querySelectorAll('#bill-reimbursement-editor [data-reimbursement]').forEach(button=>{button.setAttribute('aria-pressed',String((button.dataset.reimbursement==='true')===!!draft.requiresReimbursement));button.disabled=working});
 const posted=draft.state==='POSTED';
 const editor=$('import'),automatic=['SMS','NOTIFICATION'].includes(draft.source),aiRecord=['OCR','IMAGE'].includes(draft.source);
 editor.classList.toggle('standard-record',!!draft.id&&(automatic||draft.source==='MANUAL'));editor.classList.toggle('ai-record',aiRecord);editor.classList.toggle('posted-record',posted);
 editor.classList.toggle('compact-record',!!(draft.id||draft.recognitionTaskId));
 const hero=editor.querySelector('.record-hero');hero.hidden=!draft.id;hero.innerHTML=draft.id?ledgerIcon(draft):'';
 const original=$('original-message');original.hidden=true;original.querySelector('p').textContent=draft.rawText||'';
document.querySelector('#import .pending').textContent=draft.recognitionTaskId?(taskNames[draft.taskStatus]||'识别记录'):(posted?'已入账':'待确认');$('editor-title').textContent=captureName(draft)||'手动记账';$('delete-record').hidden=(!draft.id&&!draft.recognitionTaskId)||working;$('delete-record').textContent=draft.recognitionTaskId?'删除识别记录':'删除账单';$('raw-text-button').hidden=!draft.rawText;document.querySelector('.editor-tools').style.display=draft.rawText?'flex':'none';$('review-reason').hidden=!draft.reason;$('review-reason').textContent=draft.reason||'';
 const scanner=document.querySelector('.scanner');scanner.hidden=draft.source==='MANUAL'&&!!draft.id;const canPick=!working&&!draft.id&&!draft.recognitionTaskId,canView=!!previewUrl&&!working;scanner.setAttribute('aria-disabled',String(!canPick&&!canView));scanner.setAttribute('aria-label',canView?'查看原始截图':canPick?'选择支付截图':'暂无原始截图');scanner.tabIndex=canPick||canView?0:-1;scanner.classList.toggle('placeholder',!previewUrl);scanner.classList.toggle('has-preview',!!previewUrl);$('capture-preview').hidden=!previewUrl;if(previewUrl)$('capture-preview').src=previewUrl;else $('capture-preview').removeAttribute('src');
 document.querySelector('.scanning').textContent=working?(draft.taskStatus==='CAPTURING'?'正在获取账单截图…':draft.taskStatus==='QUEUED'?'已获取截图，等待识别…':'正在识别账单…'):importError||(previewUrl?'本次识别截图 · 请核对记账信息':draft.id?(draft.source==='OCR'||draft.source==='IMAGE'?'这笔历史记录未保存原始截图，可查看识别原文并核对字段':'此记录来自'+(captureName(draft)||'手动记账')+'，没有截图'):'点击上方选择支付截图，自动识别');
 document.querySelector('.scanner').classList.toggle('no-record-image',!!(draft.id||draft.recognitionTaskId)&&!previewUrl);
 document.querySelector('#import .page-title h1').textContent=draft.recognitionTaskId?'识别记录':draft.id?'账单详情':'截图智能导入';
 document.querySelector('#import .subtitle').textContent=draft.id?(posted?'已自动入账，可编辑或删除':'请补全提示项后保存'):'主动选择支付截图，自动识别后本地记账';
 document.querySelector('#import .subtitle').hidden=!!draft.id;
 document.querySelector('.scanning').classList.toggle('recognition-error',!!importError);document.querySelector('.scanning').hidden=!!draft.id||!!draft.recognitionTaskId&&!working;document.querySelector('.dots').hidden=!!draft.id;
 document.querySelectorAll('.dots span').forEach((e,i)=>e.classList.toggle('active',working?i===0:i===1));scanner.classList.toggle('working',working);
 const refundPending=!!draft.refund&&!posted;
 document.querySelector('#import-form .primary').disabled=working;document.querySelector('#import-form .primary').hidden=refundPending;document.querySelector('#import-form .primary').textContent=working?'识别中，请稍候':posted?'保存修改':'确认记账';document.querySelectorAll('#merchant,#amount,#note,#category,#time-label').forEach(e=>e.disabled=working);
 $('amount').readOnly=!!draft.refund;$('amount').min=posted&&draft.refund?'0':'0.01';$('merchant').readOnly=!!draft.refund;$('time-label').disabled=working||!!draft.refund;
 $('category').setAttribute('aria-label',draft.refund?'修改分类':'修改分类与收支方向');
 $('refund-match').hidden=!refundPending||!(draft.refundCandidateCount>0);$('refund-match').disabled=working;
 $('refund-summary').hidden=!draft.refund;
 if(draft.refund){const r=draft.refund;$('refund-summary').textContent=refundPending?`原付 ¥${money(r.originalAmountCents)} · ${r.mode==='single'?'本次':'累计'}成功退款 ¥${money(r.refundedCents)}`:`${r.refundedCents===r.originalAmountCents?'已全额退款 · ':''}原付 ¥${money(r.originalAmountCents)} · 已退 ¥${money(r.refundedCents)} · 实付 ¥${money(draft.amountCents)}`}
 renderCaptureGallery();RecordExperience.render();if($('rename-record'))$('rename-record').hidden=!draft?.id;
}
function historyKind(item){return ({payment:'付款截图',payment_supplement:'补充截图',refund_pending:'退款截图',partial_refund:'退款截图',full_refund:'退款截图',refund_supplement:'退款补图'})[item.kind]||'账单截图'}
function renderCaptureGallery(){
 const history=draft?.history||[],section=$('capture-gallery'),scroll=section.querySelector('.capture-thumbnails')?.scrollLeft||0;
 section.hidden=!draft?.id||history.length===0||draft.source==='MANUAL';
 if(section.hidden){section.innerHTML='';return}
 document.querySelector('.scanner').hidden=true;
 const available=history.filter(item=>item.hasScreenshot).length;
 section.innerHTML=`<div class="capture-gallery-heading"><b>原始截图 <span>${available} 张</span></b><small>${history.length>2?'左右滑动 · 点击放大':'点击放大'}</small></div><div class="capture-thumbnails" tabindex="0" aria-label="账单截图，可左右滑动">${history.map(item=>`<button type="button" class="history-image${item.hasScreenshot?'':' missing-image'}" data-history-sequence="${item.sequence}" aria-label="查看${historyKind(item)}，第 ${item.sequence} 张">${item.hasScreenshot?`<img loading="lazy" src="https://appassets.androidplatform.net${escapeText(item.screenshotUrl)}" alt="${historyKind(item)}"/>`:'<i class="fa-regular fa-image" aria-hidden="true"></i>'}<span><b>${historyKind(item)}</b><small>${item.hasScreenshot?'点击查看':'未保存或已清理'}</small></span></button>`).join('')}</div>`;
 section.querySelector('.capture-thumbnails').scrollLeft=scroll;
 section.querySelectorAll('[data-history-sequence]').forEach(button=>button.onclick=()=>viewHistory(Number(button.dataset.historySequence)));
}
function viewHistory(sequence){
 const history=draft?.history||[],index=history.findIndex(item=>item.sequence===sequence);if(index<0)return;
 showSheet('原始截图',`<div id="capture-pages" class="capture-pages" tabindex="0" aria-label="左右滑动切换截图">${history.map(item=>`<figure class="capture-page">${item.hasScreenshot?`<img class="capture-full" loading="lazy" src="https://appassets.androidplatform.net${escapeText(item.screenshotUrl)}" alt="${historyKind(item)}，第 ${item.sequence} 张"/>`:'<p class="sheet-copy">本次截图未保存或已清理。</p>'}</figure>`).join('')}</div><div class="capture-navigation"><button type="button" id="capture-previous" aria-label="上一张截图">‹</button><span id="capture-position" role="status" aria-live="polite"></span><button type="button" id="capture-next" aria-label="下一张截图">›</button></div><div id="capture-description"></div>`);
 $('sheet').classList.add('capture-viewer');
 const pages=$('capture-pages');let current=index;
 const describe=()=>{const item=history[current];$('sheet-title').textContent=`${historyKind(item)} · ${current+1} / ${history.length}`;$('capture-position').textContent=`${current+1} / ${history.length}`;$('capture-previous').disabled=current===0;$('capture-next').disabled=current===history.length-1;$('capture-description').innerHTML=`<p class="capture-caption">${localTime(item.at).replace('T',' ')}${item.refundedCents?` · 已退 ¥${money(item.refundedCents)} · 实付 ¥${money(item.amountCents)}`:''}</p>${item.rawText?`<details class="capture-original"><summary>查看识别原文</summary><div class="raw-text">${escapeText(item.rawText)}</div></details>`:''}`};
 const move=delta=>pages.scrollTo({left:Math.max(0,Math.min(history.length-1,current+delta))*pages.clientWidth,behavior:(window.QizhangMotion?.reduced?.()||matchMedia('(prefers-reduced-motion: reduce)').matches)?'auto':'smooth'});
 $('capture-previous').onclick=()=>move(-1);$('capture-next').onclick=()=>move(1);
 pages.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1)}};
 pages.onscroll=()=>{const next=Math.max(0,Math.min(history.length-1,Math.round(pages.scrollLeft/Math.max(1,pages.clientWidth))));if(next!==current){current=next;describe()}};
 pages.scrollLeft=index*pages.clientWidth;describe();
}
function chooseRefundTarget(){if(!native||!draft?.id)return;try{const result=JSON.parse(native.refundCandidates(draft.id));if(!result.ok){notify(result.error||'无法读取原账单');return}showSheet('选择退款对应的原账单',`<p class="sheet-copy">核对商户、原付款金额和时间，确认后将更新原账单，并保留两次识别截图。</p>${result.candidates.map(r=>`<button type="button" class="sheet-row" data-refund-target="${r.id}"><span>${escapeText(r.merchant)}<br><small>${localTime(r.occurredAt).replace('T',' ')} · 原付 ¥${money(r.originalAmountCents)}</small></span><span>选择 ›</span></button>`).join('')||'<p class="sheet-copy">没有找到可关联的原账单。请先记录原付款，或核对支付平台和原付款金额后重新识别。</p>'}`);document.querySelectorAll('[data-refund-target]').forEach(button=>button.onclick=()=>confirmRefundTarget(Number(button.dataset.refundTarget)))}catch(_){notify('读取失败，请稍后重试')}}
function confirmRefundTarget(targetId){const target=records.find(r=>r.id===targetId);if(!draft?.refund||!target)return;const pendingId=draft.id;showSheet('确认更新原账单？',`<p class="sheet-copy">${escapeText(target.merchant)} · ${localTime(target.occurredAt).replace('T',' ')}<br>原付 ¥${money(draft.refund.originalAmountCents)}，${draft.refund.mode==='single'?'本次':'累计'}成功退款 ¥${money(draft.refund.refundedCents)}。将按原账单已记录的退款核算实付金额，重复退款不会再次扣减，原分类和备注继续保留。</p><div class="sheet-actions"><button type="button" id="refund-back">返回选择</button><button type="button" id="confirm-refund" class="primary">确认更新原账单</button></div>`);$('refund-back').onclick=chooseRefundTarget;$('confirm-refund').onclick=()=>{try{const result=JSON.parse(native.confirmRefund(pendingId,targetId));if(!result.ok){notify(result.error||'退款更新失败，请重新核对');return}closeSheet();refresh();const updated=records.find(r=>r.id===result.id);if(updated){applyRecord(updated);remember()}notify(result.updated?'退款已更新，原账单截图已保留':'该退款已记录，无需重复扣减')}catch(_){notify('退款更新失败，请重试')}}}
function updateTimeChip(){$('time-label').textContent=$('occurred-at').value.replace('T',' ').replace(/-/g,'/');$('time-label').title='修改交易时间：'+$('time-label').textContent}
function updateAmountSign(){$('amount-sign').textContent=amountPrefix($('direction').dataset.value==='INCOME')}
function syncRecordDirectionTabs(){
 const current=$('direction').dataset.value==='INCOME'?'INCOME':'EXPENSE';
 document.querySelectorAll('#record-type [data-direction]').forEach(b=>{
  const active=b.dataset.direction===current;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));
  b.disabled=!!draft?.refund||!!working;
 });
}
function setRecordDirection(dir){
 if(draft?.refund)return;
 dir=dir==='INCOME'?'INCOME':'EXPENSE';
 $('direction').dataset.value=dir;$('direction').textContent=dir==='INCOME'?'收入':'支出';
 if(draft)draft.direction=dir;
 const list=typeof CategoryTree!=='undefined'?CategoryTree.list(dir==='INCOME'?'income':'expense'):[];
 const currentMain=recordCategorySplit($('category').textContent).main;
 if(list.length&&!list.some(c=>c.name===currentMain))$('category').textContent=list[0].name;
 updateAmountSign();syncRecordDirectionTabs();RecordExperience.render();remember();
}
function applyRecord(r,keepPreview=false){draft={...recordWithDetails(r),_storedMerchant:r.merchant};previewUrl=r.hasScreenshot?'https://appassets.androidplatform.net/record-capture/'+r.id+'.jpg':'';working=false;importError='';updateEditor();editorBaseline=JSON.stringify(readDraft())}
function openRecord(id,keepPreview=false,anchor=null){
 if(recordPanelClosing)closeRecordPanel(false);
 const control=document.querySelector(`[data-pending="${id}"],[data-record="${id}"]`),origin=anchor||controlBounds(control);
 let r=records.find(x=>x.id===id);
 if(!r&&native?.recordDetails){try{const detail=JSON.parse(native.recordDetails(id));if(detail.ok)r={...detail.record,rawText:detail.rawText,history:detail.history,_detailsLoaded:true}}catch(_){}}
 if(!r){notify('账单已不存在');return}
 const targetMonth=localMonth(r.occurredAt),targetFilter=r.direction==='INCOME'?'income':'expense';
 if(month!==targetMonth||(filter!=='all'&&filter!==targetFilter)){month=targetMonth;if(filter!=='all')filter=targetFilter;viewLimit=200;viewKey='';refresh()}
 if(page!=='ledger'&&page!=='stats'&&page!=='account-detail')go('ledger');
 recordReturnControl=control||document.activeElement;applyRecord(records.find(x=>x.id===id)||r,keepPreview);showRecordPanel(origin);remember();
}
function pickImage(){if(draft?.id||draft?.recognitionTaskId){notify('原始截图仅供核对，不能替换；请从新增入口导入新截图');return}if(working){notify('正在识别，请稍候');return}if(native)native.importImage();else notify('请在 Android 应用中导入截图')}
function viewOrPickImage(){if(previewUrl&&!working){showSheet('原始截图',`<img class="capture-full" src="${escapeText(previewUrl)}" alt="本笔账单的原始截图"/><p class="sheet-copy">仅供查看，原始截图不可替换。</p>`);$('sheet').classList.add('capture-viewer');return}pickImage()}
function editorDirty(){return !!draft?.id&&editorBaseline!==null&&JSON.stringify(readDraft())!==editorBaseline}
function cancelEditor(force=false){
 if(!force&&editorDirty()){
  showSheet('保留这次修改？','<p class="sheet-copy">账单内容已修改，还没有保存。</p><div class="sheet-actions"><button type="button" id="keep-editing">继续编辑</button><button type="button" id="discard-edits">放弃修改</button></div>');
  $('keep-editing').onclick=()=>closeSheet();$('discard-edits').onclick=()=>{closeSheet(false);cancelEditor(true)};return;
 }
 const returnPage=recordPanelOpen?page:'ledger',done=()=>{draft=null;editorBaseline=null;working=false;previewUrl='';go(returnPage)};
 if(recordPanelOpen)closeRecordPanel(true,done);else done();
}
function setChannel(key,enabled){if(native){native.setChannel(key,enabled);setTimeout(refresh,100)}else notify('系统权限需要在 Android 应用中开启')}
function revokeChannel(key){if(native){native.revokeChannel(key);setTimeout(refresh,100)}else notify('请在 Android 应用中管理系统授权')}
function privacy(){if(native?.privacyFrom)native.privacyFrom(nativeOrigin(document.querySelector('.privacy-banner')));else if(native)native.privacy();else showSheet('隐私与许可','<p class="sheet-copy">数据仅存本机 · 不联网 · 免责声明</p><p class="sheet-copy">柒账不联网、不注册账号、不含任何统计与埋点。全部账目、账户、分类、截图与设置只保存在这台设备；卸载或清除应用数据即删除，请主动导出备份。</p><p class="sheet-copy">识别在本机完成，截图不上传。只检查你主动开启并选择的应用的支付成功页，不读取短信或其他应用通知，不代你操作付款。</p><p class="sheet-copy">本应用按「现状」提供，不对记账结果的准确性、完整性作出担保；不构成任何财务、税务或投资建议。</p>')}
function showSheet(title,html){
 if(title!=='账单汇总'&&document.getElementById('report-root'))BillReportUI.closed();
 sheetDismissAction=null;
 const panel=$('sheet'),wasOpen=panel.open,wasClosing=sheetClosing;sheetClosing=false;panel.classList.remove('sheet-closing','capture-viewer','native-picker-sheet','account-editor-sheet','account-picker-sheet','account-library-sheet');delete panel.dataset.fileOperation;
 RecordExperience.restoreSupplement();UiScroll.clear($('sheet-content'));$('sheet-title').textContent=title;$('sheet-content').innerHTML=html;$('sheet-content').scrollTop=0;
 if(wasOpen){if(wasClosing||panel._morph)FluidMotion.run(panel,sheetAnchor,false,()=>{},null);return}
 sheetAnchor=clickOrigin()||capsuleBounds();panel._returnControl=lastControl;panel.classList.add('fluid-pending');panel.showModal();
 // Establish the transparent backdrop before removing the pending state.
 getComputedStyle(panel,'::backdrop').opacity;
 // Delay one frame so callers can finish bank fields, image-viewer class and title.
 requestAnimationFrame(()=>{if(panel.open&&!sheetClosing){if(panel.classList.contains('bill-receipt-screen'))FluidMotion.stop(panel);else FluidMotion.run(panel,sheetAnchor,false,()=>{},null)}});
}
function closeSheet(animate=true){
 const panel=$('sheet');if(!panel?.open)return;if(sheetClosing&&animate)return;if(panel.classList.contains('bill-receipt-screen'))animate=false;BillReportUI.closed();sheetClosing=true;sheetDismissAction=null;panel.classList.add('sheet-closing');
 const finish=()=>{FluidMotion.stop(panel);panel.close();RecordExperience.restoreSupplement();UiScroll.clear($('sheet-content'));$('sheet-content').textContent='';panel.classList.remove('capture-viewer','sheet-closing','native-picker-sheet');sheetClosing=false;if(panel._returnControl?.isConnected)panel._returnControl.focus({preventScroll:true})};
 if(animate)FluidMotion.run(panel,sheetAnchor,true,finish,null);else finish();
}
$('sheet').addEventListener('cancel',e=>{e.preventDefault();if(!BillReportUI.back())closeSheet()});
$('wheel-sheet').addEventListener('cancel',e=>{e.preventDefault();dismissWheelSheet()});
$('wheel-sheet').addEventListener('click',e=>{const p=$('wheel-sheet');if(e.target!==p)return;const r=p.getBoundingClientRect();if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)return;const act=p._wheelConfirm;p._wheelConfirm=null;if(act)act();else closeWheelSheet()});
$('sheet').addEventListener('click',e=>{if(e.target===$('sheet')){const r=$('sheet').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom){const action=sheetDismissAction;sheetDismissAction=null;if(action)action();else closeSheet()}}});
function about(){if(native?.aboutFrom)native.aboutFrom(nativeOrigin(document.querySelector('.about-app')));else if(native)native.about();else showSheet('关于柒账','<p class="sheet-copy">柒账 · 每一笔都有数</p><p class="sheet-copy">本地离线记账：支付后自动识别，漏记可摇一摇或导入截图补录；识别、账本与统计都在本机完成。</p><p class="sheet-copy">作者 柒七 · GitHub：https://github.com/qiqi2333333</p>')}
function submitDraft(confirmDuplicate=false){if(draft?.refund&&draft.state!=='POSTED'){chooseRefundTarget();return}if(working){notify('正在识别，请稍候');return}const values=readDraft();$('amount').parentElement.classList.remove('error-field');if(!/^\d+(\.\d{1,2})?$/.test(values.amount)||(Number(values.amount)<0||(Number(values.amount)===0&&!(draft?.refund&&draft.state==='POSTED'&&draft.amountCents===0)))){$('amount').parentElement.classList.add('error-field');$('amount').focus();notify('请输入大于零、最多两位小数的金额');return}if(!Number.isFinite(values.occurredAt)){$('occurred-at').focus();notify('请选择有效交易时间');return}if(!native){notify('请在 Android 应用中保存账单');return}const result=JSON.parse(native.save(JSON.stringify({...values,id:draft?.id||0,recognitionTaskId:draft?.recognitionTaskId||0,confirmDuplicate})));if(result.duplicateRequired){showSheet('疑似重复，仍然保存？','<p class="sheet-copy">这笔账单可能已从其他渠道记录，请核对后再确认。</p><div class="sheet-actions"><button onclick="closeSheet()">返回核对</button><button class="primary" id="confirm-duplicate">仍然保存</button></div>');$('confirm-duplicate').onclick=()=>submitDraft(true);return}if(!result.ok){notify(result.error||'保存失败，请重试');return}const edited=draft?.state==='POSTED';if(filter!=='all')filter=values.direction==='INCOME'?'income':'expense';refresh();cancelEditor(true);notify(edited?'修改已保存':'记账成功')}
function restoreState(state){if(!state)return;month=/^\d{4}-\d{2}$/.test(state.month)?state.month:month;filter=state.filter==='all'?'all':state.filter==='income'?'income':'expense';draft=state.draft||null;editorBaseline=typeof state.editorBaseline==='string'?state.editorBaseline:null;if(draft)updateEditor();previewUrl=state.previewUrl||'';if(state.manual){manualType=['expense','income','transfer'].includes(state.manual.type)?state.manual.type:'expense';transferFromUid=state.manual.transferFromUid||null;transferToUid=state.manual.transferToUid||null;manualCategory=state.manual.category||'餐饮';manualSub=state.manual.sub||'';manualCur=typeof state.manual.cur==='string'?state.manual.cur:(/^\d+(\.\d{1,2})?$/.test(state.manual.amount||'')?state.manual.amount:'');manualAcc=Number.isFinite(state.manual.calcAcc)?state.manual.calcAcc:null;manualOp=['add','sub','mul','div'].includes(state.manual.calcOp)?state.manual.calcOp:null;if(typeof syncManualDisplay==='function')syncManualDisplay();$('manual-note').value=state.manual.note||'';$('manual-note-count').textContent=$('manual-note').value.length+'/500'}statsType=['expense','income','balance'].includes(state.statsType)?state.statsType:(QizhangPrefs.statsType||'balance');statsReimbursement=['','required','notRequired'].includes(state.statsReimbursement)?state.statsReimbursement:'';statsPeriod=['month','year','custom'].includes(state.statsPeriod)?state.statsPeriod:'month';statsStart=Number.isFinite(state.statsStart)?state.statsStart:0;statsEnd=Number.isFinite(state.statsEnd)?state.statsEnd:0;rankingType=state.rankingType==='income'?'income':'expense';assetsHidden=!!state.assetsHidden;const savedPage=['ledger','import','settings','manual','stats','assets','account-detail'].includes(state.page)?state.page:'ledger';const validDefault=['ledger','stats','assets','settings'].includes(QizhangPrefs.defaultPage)?QizhangPrefs.defaultPage:'ledger';go(state.draft||state.recordPanel||state.manualPanel?savedPage:validDefault);startupPageApplied=true;refresh();if(draft){updateEditor();if(state.recordPanel)showRecordPanel(null)}if(state.manualPanel)beginManual(false);RecordExperience.restore(state.manualSelection);AccountExperience.restore(state.accountDetail);BillReportUI.restore(state.billReport);remember()}
window.LedgerUI={setSystemDark(v){systemDarkOverride=!!v;if(QizhangPrefs.theme==='system')applyTheme(false);return true},getState,back(){if(dismissWheelSheet())return true;if(window.RewardUI&&RewardUI.isOpen()){RewardUI.close();return true}if(BillReportUI.back())return true;if($('stats-reimbursement').open){$('stats-reimbursement').open=false;$('stats-reimbursement').querySelector('summary').focus();return true}if(window.LedgerSetup?.isOpen()){window.LedgerSetup.close();return true}if($('sheet').open){closeSheet();return true}if(manualOpen||manualClosing){if(!manualClosing)closeManual();return true}if(recordPanelOpen||recordPanelClosing){if(!recordPanelClosing)cancelEditor();return true}if(searching){setSearchOpen(false);return true}if(page==='account-detail'){go('assets');return true}if(page!=='ledger'){go('ledger');return true}return false},event(type,data){switch(type){case'billReport':BillReportUI.result(data);break;case'reportExport':BillReportUI.exportResult(data);break;case'fileOperation':if(data){showSheet('文件处理中',`<div class="export-progress" role="status"><span class="recognition-spinner" aria-hidden="true"></span><p>${escapeText(data)}…</p></div>`);$('sheet').dataset.fileOperation='true'}else if($('sheet').dataset.fileOperation){closeSheet();delete $('sheet').dataset.fileOperation}break;case'permissionSetup':window.LedgerSetup?.render(data);break;case'fontScale':document.body.classList.toggle('large-text',data>=1.4);document.body.style.setProperty('--scaled-fab-font',`${35/Math.max(1,data)}px`);break;case'refresh':if(refresh()){if(page==='stats')drawStats();if(page==='assets')drawAssets();if(page==='account-detail')AccountExperience.renderDetail();if(page==='manual')drawCategories()}break;case'navigate':if(data==='manual'){beginManual()}else if(data==='search'){go('ledger');setSearchOpen(true)}else{go(data)}break;case'message':notify(data);break;case'restoreState':restoreState(data);break;case'openRecord':openRecord(data,true);break;case'preview':previewUrl=data.url;updateEditor();break;case'importStatus':working=!!data.working;if(working){newDraft();if(data.taskId){draft.recognitionTaskId=data.taskId;draft.taskStatus='CAPTURING'}go('import')}if(data.error)importError=String(data.error);updateEditor();break;case'importError':working=false;importError=typeof data==='string'?data:String(data?.error||'识别失败，请重新选择截图重试');updateEditor();break}}};
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;viewLimit=200;refresh();remember()});
document.querySelectorAll('[data-channel]').forEach(s=>s.onclick=()=>setChannel(s.dataset.channel,s.getAttribute('aria-checked')!=='true'));
function wheelItems(values,index){return values.map((v,i)=>`<div class="wheel-item${i===index?' active':''}">${escapeText(String(v))}</div>`).join('')}
function bindWheel(picker,onSettle){
 const cols=Array.from(picker.querySelectorAll('.wheel-col'));
 const read=col=>Math.max(0,Math.min(col.children.length-1,Math.round(col.scrollTop/42)));
 const mark=()=>cols.forEach(col=>{const idx=read(col);Array.from(col.children).forEach((el,i)=>el.classList.toggle('active',i===idx))});
 const settle=()=>{mark();if(onSettle)onSettle(cols,read)};
 cols.forEach(col=>{let t;col.addEventListener('scroll',()=>{mark();clearTimeout(t);t=setTimeout(settle,90)},{passive:true})});
 return {cols,read,mark,settle};
}
function openMonthWheel(current,onPick){
 const [cy,cm]=String(current||month).split('-').map(Number);
 const years=[];for(let y=2000;y<=2100;y++)years.push(y);
 const months=[];for(let m=1;m<=12;m++)months.push(m);
 const yi=Math.max(0,years.indexOf(cy)),mi=Math.max(0,months.indexOf(cm));
 showSheet('选择月份',`<div class="wheel-units" aria-hidden="true"><span>年</span><span>月</span></div><div class="wheel-picker" id="wheel-picker" role="group" aria-label="选择月份"><div class="wheel-col" data-col="0">${wheelItems(years,yi)}</div><div class="wheel-col" data-col="1">${wheelItems(months,mi)}</div><div class="wheel-indicator" aria-hidden="true"></div><div class="wheel-mask top" aria-hidden="true"></div><div class="wheel-mask bottom" aria-hidden="true"></div></div><div class="sheet-actions"><button type="button" id="wheel-cancel">取消</button><button type="button" class="primary" id="wheel-confirm">确定</button></div>`);
 const picker=$('wheel-picker'),ctl=bindWheel(picker);
 const apply=()=>{const yi2=ctl.read(ctl.cols[0]),mi2=ctl.read(ctl.cols[1]);if(!years[yi2]||!months[mi2])return;const value=`${years[yi2]}-${String(months[mi2]).padStart(2,'0')}`;sheetDismissAction=null;closeSheet();onPick(value)};
 requestAnimationFrame(()=>{ctl.cols[0].scrollTop=yi*42;ctl.cols[1].scrollTop=mi*42;ctl.mark()});
 $('wheel-confirm').onclick=apply;$('wheel-cancel').onclick=()=>{sheetDismissAction=null;closeSheet()};sheetDismissAction=apply;
}
function closeWheelSheet(){const p=$('wheel-sheet');if(!p)return;if(p.open)p.close();p._wheelCancel=null;p._wheelConfirm=null}
function dismissWheelSheet(){const p=$('wheel-sheet');if(!p?.open)return false;const act=p._wheelCancel;p._wheelCancel=null;if(act)act();else closeWheelSheet();return true}
function openDateTimeWheel(currentValue,onPick,onCancel,title){
 const base=new Date(currentValue||Date.now());let y=base.getFullYear(),m=base.getMonth()+1,d=base.getDate(),hh=base.getHours(),mm=base.getMinutes();
 if(!(y>=2000&&y<=2100)){y=2026;m=1;d=1;hh=0;mm=0}
 const years=[];for(let i=2000;i<=2100;i++)years.push(i);
 const months=[];for(let i=1;i<=12;i++)months.push(i);
 const hours=[];for(let i=0;i<24;i++)hours.push(String(i).padStart(2,'0'));
 const minutes=[];for(let i=0;i<60;i++)minutes.push(String(i).padStart(2,'0'));
 const daysFor=(yy,mo)=>new Date(yy,mo,0).getDate();
 const dayValues=(yy,mo)=>Array.from({length:daysFor(yy,mo)},(_,i)=>i+1);
 const days=dayValues(y,m);if(d>days.length)d=days.length;
 const indicators='<div class="wheel-indicator" aria-hidden="true"></div><div class="wheel-mask top" aria-hidden="true"></div><div class="wheel-mask bottom" aria-hidden="true"></div>';
 $('wheel-sheet-title').textContent=title||'修改交易时间';
 $('wheel-sheet-content').innerHTML=`<div class="time-wheels"><section class="time-group"><div class="wheel-group-title">日期</div><div class="wheel-units" aria-hidden="true"><span>年</span><span>月</span><span>日</span></div><div class="wheel-picker compact" id="wheel-date" role="group" aria-label="选择日期"><div class="wheel-col" data-col="0">${wheelItems(years,years.indexOf(y))}</div><div class="wheel-col" data-col="1">${wheelItems(months,months.indexOf(m))}</div><div class="wheel-col" data-col="2">${wheelItems(days,d-1)}</div>${indicators}</div></section><section class="time-group"><div class="wheel-group-title">时间</div><div class="wheel-units" aria-hidden="true"><span>时</span><span>分</span></div><div class="wheel-picker compact" id="wheel-time" role="group" aria-label="选择时间"><div class="wheel-col" data-col="3">${wheelItems(hours,hh)}</div><div class="wheel-col" data-col="4">${wheelItems(minutes,mm)}</div>${indicators}</div></section></div><div class="sheet-actions"><button type="button" id="wheel-cancel">取消</button><button type="button" class="primary" id="wheel-confirm">确定</button></div>`;
 const wheelPanel=$('wheel-sheet');if(!wheelPanel.open)wheelPanel.showModal();
 const datePicker=$('wheel-date'),timePicker=$('wheel-time');
 const dateCtl=bindWheel(datePicker,(cols,read)=>{
  const ny=years[read(cols[0])],nm=months[read(cols[1])];
  if(ny!==y||nm!==m){
   y=ny;m=nm;
   const values=dayValues(y,m),cur=Math.min(read(cols[2]),values.length-1);
   if(values.length!==cols[2].children.length||cur!==read(cols[2])){cols[2].innerHTML=wheelItems(values,cur);cols[2].scrollTop=cur*42}
   dateCtl.mark();
  }
 });
 const timeCtl=bindWheel(timePicker);
 const apply=()=>{const r=dateCtl.cols.map(dateCtl.read),t=timeCtl.cols.map(timeCtl.read);const Y=years[r[0]],M=months[r[1]],maxD=daysFor(Y,M),D=Math.min(r[2]+1,maxD);const value=`${Y}-${String(M).padStart(2,'0')}-${String(D).padStart(2,'0')}T${hours[t[0]]}:${minutes[t[1]]}`;closeWheelSheet();onPick(value)};
 requestAnimationFrame(()=>{const dv=[years.indexOf(y),months.indexOf(m),d-1],tv=[hh,mm];dateCtl.cols.forEach((col,i)=>col.scrollTop=dv[i]*42);timeCtl.cols.forEach((col,i)=>col.scrollTop=tv[i]*42);dateCtl.mark();timeCtl.mark()});
 const confirm=()=>{wheelPanel._wheelCancel=null;apply()};$('wheel-confirm').onclick=confirm;const cancel=()=>{closeWheelSheet();if(onCancel)onCancel()};$('wheel-cancel').onclick=cancel;wheelPanel._wheelCancel=cancel;wheelPanel._wheelConfirm=confirm;
}
function formatDateTimeLabel(value){return String(value||'').replace('T',' ').replace(/-/g,'/')}
$('month').onclick=()=>openMonthWheel(month,value=>{month=value;viewLimit=200;refresh();drawStats();remember()});
function recordCategorySplit(value){const text=String(value==null?'':value).trim(),m=/^(.*?)\s*[\/／]\s*(.+)$/.exec(text);return m?{main:m[1].trim(),sub:m[2].trim()}:{main:text,sub:''}}
function recordCategoryType(){return $('direction').dataset.value==='INCOME'?'income':'expense'}
function recordCategoryApply(value){$('category').textContent=value;RecordExperience.render();remember()}
let recordCategoryMain='';
function drawRecordCategoryPicker(){
 const host=$('record-cat-picker');if(!host||typeof CategoryTree==='undefined')return;
 const type=recordCategoryType();
 try{CategoryTree.mergeNative(typeof customCategories!=='undefined'?customCategories:null)}catch(_){}
 const list=CategoryTree.list(type),current=recordCategorySplit($('category').textContent);
 if(!recordCategoryMain||!list.some(c=>c.name===recordCategoryMain))recordCategoryMain=list.some(c=>c.name===current.main)?current.main:list[0].name;
 const active=list.find(c=>c.name===recordCategoryMain)||list[0],subs=active.subs||[];
 const choice=c=>`<button aria-pressed="${c.name===recordCategoryMain}" class="record-cat-choice ${c.name===recordCategoryMain?'active':''}" data-record-cat="${escapeText(c.name)}" type="button"><span><i aria-hidden="true" class="fa-solid fa-${escapeText(c.icon||'tag')}"></i></span><em>${escapeText(c.name)}</em></button>`;
 let html=`<div aria-label="${type==='income'?'收入分类':'支出分类'}" class="record-cat-grid" role="group">`;
 for(let i=0;i<list.length;i+=5){
  const row=list.slice(i,i+5);
  html+='<div class="record-cat-row">'+row.map(choice).join('')+'</div>';
  if(row.includes(active)&&subs.length)html+=`<div aria-label="子分类" class="record-cat-subs" role="group">${subs.map(sub=>`<button aria-pressed="${current.main===active.name&&current.sub===sub}" class="record-cat-sub ${current.main===active.name&&current.sub===sub?'active':''}" data-record-sub="${escapeText(sub)}" type="button">${escapeText(sub)}</button>`).join('')}</div>`;
 }
 html+='</div>';
 host.innerHTML=html;
 host.querySelectorAll('[data-record-cat]').forEach(btn=>btn.onclick=()=>{
  const name=btn.dataset.recordCat,cat=list.find(c=>c.name===name),cur=recordCategorySplit($('category').textContent);
  if(name===recordCategoryMain&&cur.main===name&&!cur.sub){closeSheet();return}
  if(name===recordCategoryMain&&cur.main===name&&cur.sub){recordCategoryApply(name);drawRecordCategoryPicker();return}
  recordCategoryMain=name;recordCategoryApply(name);
  if(cat&&cat.subs&&cat.subs.length)drawRecordCategoryPicker();else closeSheet();
 });
 host.querySelectorAll('[data-record-sub]').forEach(btn=>btn.onclick=()=>{recordCategoryApply(recordCategoryMain+' / '+btn.dataset.recordSub);closeSheet()});
}
function openRecordCategorySheet(){
 const refund=!!draft?.refund;recordCategoryMain='';
 const directionHtml=refund?'':`<div class="direction-choices"><button type="button" data-direction="EXPENSE" class="${$('direction').dataset.value==='EXPENSE'?'active':''}">支出</button><button type="button" data-direction="INCOME" class="${$('direction').dataset.value==='INCOME'?'active':''}">收入</button></div>`;
 showSheet(refund?'分类':'分类与收支方向',directionHtml+'<div class="record-cat-picker" id="record-cat-picker"></div>');
 drawRecordCategoryPicker();
 document.querySelectorAll('#sheet .direction-choices [data-direction]').forEach(b=>b.onclick=()=>{
  setRecordDirection(b.dataset.direction);
  if($('record-more-button'))$('record-more-button').hidden=b.dataset.direction==='INCOME';
  document.querySelectorAll('#sheet .direction-choices [data-direction]').forEach(e=>{e.classList.toggle('active',e===b);e.setAttribute('aria-pressed',String(e===b))});
  const list=typeof CategoryTree!=='undefined'?CategoryTree.list(recordCategoryType()):[],cur=recordCategorySplit($('category').textContent);
  if(list.length&&!list.some(c=>c.name===cur.main)){recordCategoryMain=list[0].name;recordCategoryApply(list[0].name)}else recordCategoryMain=cur.main;
  drawRecordCategoryPicker();remember();
 });
 if(draft?.id){const more=document.createElement('button');more.type='button';more.id='record-more-button';more.className='sheet-row';more.hidden=$('direction').dataset.value==='INCOME';more.textContent='标签与更多信息 ›';more.onclick=()=>RecordExperience.showSupplement();$('sheet-content').append(more)}
}
$('category').onclick=()=>openRecordCategorySheet();
$('direction').onclick=()=>{if(draft?.refund)return;setRecordDirection($('direction').dataset.value==='INCOME'?'EXPENSE':'INCOME')};
document.querySelectorAll('#record-type [data-direction]').forEach(b=>b.onclick=()=>setRecordDirection(b.dataset.direction));
$('time-label').onclick=()=>openDateTimeWheel($('occurred-at').value,value=>{$('occurred-at').value=value;updateTimeChip();remember()});
$('import-form').onsubmit=e=>{e.preventDefault();submitDraft()};$('import-form').oninput=remember;
$('refund-match').onclick=chooseRefundTarget;
function merchantIconExplanation(record){
const reason=record?.iconDetails?.match(/(?:^|;\s*)reason=(\w+)/)?.[1];
const cropReason={image_size:'截图大小不符合裁剪要求',image_dimensions:'截图尺寸无效',out_of_bounds:'图标位置超出截图范围',too_small:'图标区域太小',aspect_ratio:'区域比例不符合图标要求',too_large:'图标区域过大',decode_failed:'截图无法读取',no_detail:'定位区域接近纯色，未保存为图标',encode_failed:'图标保存失败',processing_failed:'图标处理失败'}[reason];
return record?.iconStatus==='crop_rejected'&&cropReason?cropReason:{cached:'已使用本机商家图标',saved:'已提取并保存',missing_field:'未找到图标位置',not_visible:'未找到明确的商家图标',invalid_metadata:'图标位置信息无效',wrong_kind:'区域内容不是商家图标',confidence_low:'图标位置不够明确',invalid_box_or_confidence:'图标坐标、单位或置信度无效',crop_rejected:'定位区域未通过图片校验'}[record?.iconStatus];
}
$('raw-text-button').onclick=()=>{const status=merchantIconExplanation(draft);showSheet('识别原文',`${status?`<p class="sheet-copy">商家图标：${escapeText(status)}</p>`:''}<div class="raw-text">${escapeText(draft?.rawText||'')}</div>`)};
function showRefundSheet(id,prefill=null){
 const record=records.find(r=>r.id===id);if(!record){notify('账单已不存在');return}
 const original=record.refund?.originalAmountCents??record.amountCents??0,refunded=record.refund?.refundedCents??0,remaining=original-refunded;
 if(remaining<=0){notify('这笔账单已全额退款');return}
 const full=remaining,partial=Math.max(1,Math.floor(full/2));
 const p=prefill||{},at=p.at||localTime(Date.now()),amount=p.amount??money(full),note=p.note||'',mode=p.mode||'full';
 const modeHtml=[['full','全部退款',full],['partial','部分退款',partial]].map(([v,l,amt])=>`<button type="button" class="refund-mode pref-seg-btn${v===mode?' active':''}" data-refund-mode="${v}" aria-pressed="${v===mode}"><span>${l}</span><b>¥ ${money(amt)}</b></button>`).join('');
 showSheet('标记退款',`<p class="sheet-copy">原付 ¥ ${money(original)} · 已退 ¥ ${money(refunded)} · 可退 ¥ ${money(remaining)}</p><div class="pref-segment refund-modes" role="group" aria-label="退款方式">${modeHtml}</div><form id="refund-form" class="recurring-form" style="margin-top:12px"><label>退款金额<input id="refund-amount" inputmode="decimal" value="${escapeText(amount)}" required/></label><label>退款时间<button type="button" id="refund-at-label" class="time-pick">${formatDateTimeLabel(at)}</button><input id="refund-at" type="hidden" value="${escapeText(at)}"/></label><label>备注（可选）<input id="refund-note" maxlength="500" value="${escapeText(note)}"/></label><p id="refund-error" role="alert" hidden></p><div class="sheet-actions"><button type="button" onclick="closeSheet()">取消</button><button type="submit" class="primary">确认退款</button></div></form>`);
 $('refund-at-label').onclick=()=>openDateTimeWheel($('refund-at').value,v=>{$('refund-at').value=v;$('refund-at-label').textContent=formatDateTimeLabel(v)},null,'退款时间');
 document.querySelectorAll('#sheet [data-refund-mode]').forEach(btn=>btn.onclick=()=>{const m=btn.dataset.refundMode;document.querySelectorAll('#sheet [data-refund-mode]').forEach(b=>{const on=b===btn;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))});$('refund-amount').value=money(m==='full'?full:partial)});
 $('refund-form').onsubmit=e=>{
  e.preventDefault();
  const text=$('refund-amount').value.replace(/[^\d.]/g,''),cents=Math.round(Number(text)*100),at=new Date($('refund-at').value).getTime();
  if(!Number.isFinite(cents)||cents<1||cents>remaining){const err=$('refund-error');err.textContent=`请输入 0.01 至 ${money(remaining)} 之间的金额`;err.hidden=false;return}
  if(!Number.isFinite(at)||at<=0){const err=$('refund-error');err.textContent='请选择有效退款时间';err.hidden=false;return}
  try{const res=JSON.parse(native.markRefund(id,JSON.stringify({amount:cents,at,note:$('refund-note').value})));if(!res.ok){const err=$('refund-error');err.textContent=res.error||'退款失败';err.hidden=false;return}closeSheet();refresh();if(page==='stats')drawStats();notify('退款已记录')}catch(_){notify('退款失败，请重试')}
 };
}
function showRenameSheet(id){
 const record=records.find(r=>r.id===id);if(!record){notify('账单已不存在');return}
 showSheet('重命名账单',`<form id="rename-form" class="recurring-form"><label>账单名称<input id="rename-name" maxlength="120" value="${escapeText(record.merchant||'')}" required/></label><p id="rename-error" role="alert" hidden></p><div class="sheet-actions"><button type="button" onclick="closeSheet()">取消</button><button type="submit" class="primary">保存</button></div></form>`);
 $('rename-form').onsubmit=e=>{
  e.preventDefault();const name=$('rename-name').value.trim();
  if(!name||Array.from(name).length>120){const err=$('rename-error');err.textContent='名称需为 1 至 120 个字符';err.hidden=false;return}
  try{const res=JSON.parse(native.renameRecord(id,name));if(!res.ok){const err=$('rename-error');err.textContent=res.error||'保存失败';err.hidden=false;return}closeSheet();refresh();if(page==='stats')drawStats();notify('账单已重命名')}catch(_){notify('保存失败，请重试')}
 };
}
function requestDelete(id,task=false){
 if(!Number.isSafeInteger(id)||id<=0){notify('记录编号无效');return}
 const record=task?recognitionTasks.find(t=>t.id===id):records.find(r=>r.id===id);
 if(task&&['CAPTURING','QUEUED','RECOGNIZING'].includes(record?.status)){notify('正在识别，请稍后再删除');return}
 showSheet(task?'删除这次识别记录？':'删除这笔账单？',`<p class="sheet-copy">${task?'删除这次未入账的识别记录及本机截图，不影响其他账单。':`${escapeText(record?.merchant||'这笔账单')}${record?' · ¥ '+money(record.amountCents):''}，删除后将重新计算收支汇总。`}</p><div class="sheet-actions"><button onclick="closeSheet()">取消</button><button class="danger" id="confirm-delete">确认删除</button></div>`);
 $('confirm-delete').onclick=()=>deleteEntry(id,task);
}
function deleteEntry(id,task=false){
 if(!Number.isSafeInteger(id)||id<=0){notify('记录编号无效');return}
 if(task&&['CAPTURING','QUEUED','RECOGNIZING'].includes(recognitionTasks.find(t=>t.id===id)?.status)){notify('正在识别，请稍后再删除');return}
 if(!native){notify('请在 Android 应用中删除记录');return}
 try{const result=JSON.parse(task?native.deleteTask(id):native.delete(id));if(!result.ok){notify(result.error||'删除失败');return}closeSheet();closeSwipeRows();viewKey='';refresh();if(page==='stats')drawStats();if(recordPanelOpen&&(task?draft?.recognitionTaskId===id:draft?.id===id))cancelEditor(true);if(!task&&result.expiresAt)showUndo({id,expiresAt:result.expiresAt});else notify('已删除')}catch(_){notify('删除失败，请重试')}
}
$('delete-record').onclick=()=>requestDelete(draft?.recognitionTaskId||draft?.id,!!draft?.recognitionTaskId);
function showBillImportExport(){
 const item=(id,title,sub)=>`<button class="sheet-row" id="${id}" type="button"><span><b>${title}</b><small>${sub}</small></span><span aria-hidden="true">›</span></button>`;
 showSheet('账单导入与导出',
  `<p class="sheet-copy">支持支付宝、微信官方账单，钱迹 V10 模板，记账鸭导出的 xls / xlsx，以及随手记、鲨鱼记账、一木记账等其他记账软件导出的 CSV / Excel；导入前可预览，自动跳过重复。</p>`+
  `<div class="io-group-label">导入账单</div>`+
  item('import-alipay','导入支付宝账单','支付宝导出的账单明细 xlsx 或 CSV')+
  item('import-wechat','导入微信账单','微信支付导出的账单明细 xlsx 或 CSV')+
  item('import-qianji','导入钱迹模板','钱迹 V10 模板 CSV，保留商户与交易订单号')+
  item('import-duck','导入记账鸭账单','记账鸭导出的 xls / xlsx，自动识别支出、收入、退款并跳过转账')+
  item('import-auto','导入其他记账软件','按表头自动识别列名，支持常见记账软件导出的 CSV / Excel')+
  `<div class="io-group-label">导出账单</div>`+
  item('export-general','导出通用 CSV','保留商户、订单号、备注、退款与周期明细')+
  item('export-alipay','导出支付宝格式','交易时间 / 交易分类 / 收/支 / 金额等官方列（CSV）')+
  item('export-wechat','导出微信格式','交易时间 / 交易类型 / 收/支 / 金额(元)等官方列（CSV）')+
  item('export-qianji','导出钱迹模板','按钱迹官方模板整理，可直接导入钱迹（CSV）'));
 const importFormat={'import-alipay':'alipay','import-wechat':'wechat','import-qianji':'qianji','import-duck':'duck','import-auto':'auto'};
 Object.entries(importFormat).forEach(([id,format])=>{ $(id).onclick=()=>{ if(!native?.importBills){notify('请在 Android 应用中导入');return} closeSheet(); native.importBills(format); }; });
 const exportFormat={'export-general':'general','export-alipay':'alipay','export-wechat':'wechat','export-qianji':'qianji'};
 Object.entries(exportFormat).forEach(([id,format])=>{ $(id).onclick=()=>{ if(!native?.exportBills){notify('请在 Android 应用中导出');return} closeSheet(); native.exportBills(format); }; });
}
function showBackupRestore(){
 showSheet('备份与恢复',
  `<p class="sheet-copy">完整备份会保存全部账本的账单、账户、分类、截图与周期规则；恢复将覆盖当前数据，建议先导出备份。</p>`+
  `<button class="sheet-row" id="export-backup" type="button"><span><b>完整备份</b><small>ZIP · 含截图、账户与周期规则</small></span><span aria-hidden="true">›</span></button>`+
  `<button class="sheet-row" id="restore-backup" type="button"><span><b>恢复备份</b><small>ZIP / 旧版 JSON · 覆盖当前数据</small></span><span aria-hidden="true">›</span></button>`);
 $('export-backup').onclick=()=>{ if(!native?.backup){notify('请在 Android 应用中备份');return} closeSheet(); native.backup('export'); };
 $('restore-backup').onclick=()=>{ if(!native?.backup){notify('请在 Android 应用中恢复备份');return} closeSheet(); native.backup('restore'); };
}
function showPreferences(){
 const rows=[
  ['maskAssets','资产金额打码','资产页总资产、负债与余额用星号显示'],
  ['hideZero','隐藏零余额账户','资产列表不显示余额为 0 的账户'],
  ['haptics','触感反馈','点击按钮、开关与导航时使用系统触感反馈']
 ];
 const rowHtml=rows.map(([key,title,sub])=>{const on=!!QizhangPrefs[key];return `<button type="button" class="pref-row" data-pref="${key}" role="switch" aria-checked="${on}"><span class="pref-text"><b>${title}</b><small>${sub}</small></span><span class="switch ${on?'':'off'}" aria-hidden="true" aria-checked="${on}"></span></button>`}).join('');
 const defaultFilter=['all','expense','income'].includes(QizhangPrefs.ledgerFilter)?QizhangPrefs.ledgerFilter:'all';
 const filterHtml=[['all','全部'],['expense','支出'],['income','收入']].map(([value,label])=>`<button type="button" class="pref-seg-btn${value===defaultFilter?' active':''}" data-default-filter="${value}" aria-pressed="${value===defaultFilter}">${label}</button>`).join('');
 const themeHtml=[['system','跟随系统'],['light','浅色'],['dark','深色']].map(([value,label])=>`<button type="button" class="pref-seg-btn${value===QizhangPrefs.theme?' active':''}" data-theme-mode="${value}" aria-pressed="${value===QizhangPrefs.theme}">${label}</button>`).join('');
 const pageHtml=[['ledger','首页'],['stats','统计'],['assets','资产'],['settings','我的']].map(([value,label])=>`<button type="button" class="pref-seg-btn${value===QizhangPrefs.defaultPage?' active':''}" data-default-page="${value}" aria-pressed="${value===QizhangPrefs.defaultPage}">${label}</button>`).join('');
 const statsHtml=[['balance','结余'],['expense','支出'],['income','收入']].map(([value,label])=>`<button type="button" class="pref-seg-btn${value===QizhangPrefs.statsType?' active':''}" data-stats-mode="${value}" aria-pressed="${value===QizhangPrefs.statsType}">${label}</button>`).join('');
 showSheet('显示与偏好',`<div class="pref-default"><div class="pref-default-label"><b>外观主题</b><small>深色模式在夜间记账更柔和</small></div><div class="pref-segment" role="group" aria-label="外观主题">${themeHtml}</div></div><div class="pref-default"><div class="pref-default-label"><b>默认页面</b><small>打开应用时首先显示的页面</small></div><div class="pref-segment" role="group" aria-label="默认页面">${pageHtml}</div></div><div class="pref-default"><div class="pref-default-label"><b>统计默认页签</b><small>打开统计页时默认选中的分类</small></div><div class="pref-segment" role="group" aria-label="统计默认页签">${statsHtml}</div></div><div class="pref-default"><div class="pref-default-label"><b>账本默认显示</b><small>打开账本页时默认选中的筛选</small></div><div class="pref-segment" role="group" aria-label="账本默认显示">${filterHtml}</div></div><div class="pref-list">${rowHtml}</div>`);
 document.querySelectorAll('#sheet [data-theme-mode]').forEach(btn=>btn.onclick=()=>{const value=btn.dataset.themeMode;if(!['system','light','dark'].includes(value))return;QizhangPrefs.theme=value;saveQizhangPrefs();applyTheme();document.querySelectorAll('#sheet [data-theme-mode]').forEach(b=>{const on=b.dataset.themeMode===value;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))});notify(value==='system'?'已跟随系统主题':value==='dark'?'已切换到深色主题':'已切换到浅色主题')});
 document.querySelectorAll('#sheet [data-default-page]').forEach(btn=>btn.onclick=()=>{const value=btn.dataset.defaultPage;if(!['ledger','stats','assets','settings'].includes(value))return;QizhangPrefs.defaultPage=value;saveQizhangPrefs();document.querySelectorAll('#sheet [data-default-page]').forEach(b=>{const on=b.dataset.defaultPage===value;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))});notify('已设置默认页面')});
 document.querySelectorAll('#sheet [data-stats-mode]').forEach(btn=>btn.onclick=()=>{const value=btn.dataset.statsMode;if(!['balance','expense','income'].includes(value))return;QizhangPrefs.statsType=value;saveQizhangPrefs();document.querySelectorAll('#sheet [data-stats-mode]').forEach(b=>{const on=b.dataset.statsMode===value;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))});notify('已设置统计默认页签')});
 document.querySelectorAll('#sheet [data-default-filter]').forEach(btn=>btn.onclick=()=>{
  const value=btn.dataset.defaultFilter;if(!['all','expense','income'].includes(value))return;
  QizhangPrefs.ledgerFilter=value;saveQizhangPrefs();
  document.querySelectorAll('#sheet [data-default-filter]').forEach(b=>{const on=b.dataset.defaultFilter===value;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))});
  filter=value;viewLimit=200;viewKey='';refresh();remember();haptic('switch');
 });
 document.querySelectorAll('#sheet .pref-row').forEach(row=>row.onclick=()=>{
  const key=row.dataset.pref;QizhangPrefs[key]=!QizhangPrefs[key];saveQizhangPrefs();
  const on=!!QizhangPrefs[key];
  row.setAttribute('aria-checked',String(on));
  const sw=row.querySelector('.switch');if(sw){sw.classList.toggle('off',!on);sw.setAttribute('aria-checked',String(on))}
  if(key==='maskAssets'||key==='hideZero')drawAssets();
  if(key==='haptics'&&on)haptic('switch');
 });
}
function openDiagnostics(){
 if(native?.diagnostics){native.diagnostics();return}
 notify('请在 Android 应用中查看问题诊断');
}
function confirmClearBills(){
 if(!native?.clearBills){notify('请在 Android 应用中清空账单');return}
 showSheet('清空全部账单',`<p class="sheet-copy">将删除全部账单流水，资金账户、分类与设置会保留。此操作不可撤销，建议先做一次完整备份。</p><button type="button" class="sheet-row" id="clear-backup"><span><b>先导出完整备份</b><small>前往「备份与恢复」导出 ZIP</small></span><span aria-hidden="true">›</span></button><button type="button" class="sheet-row sheet-row-danger" id="clear-continue"><span><b>我已了解，继续</b><small>下一步需要再次确认</small></span><span aria-hidden="true">›</span></button>`);
 $('clear-backup').onclick=()=>{closeSheet();showBackupRestore()};
 $('clear-continue').onclick=()=>{
  showSheet('再次确认',`<p class="sheet-copy">删除后无法恢复，确定要永久清空全部账单吗？</p><div class="sheet-actions"><button type="button" onclick="closeSheet()">取消</button><button type="button" class="danger" id="clear-forever">永久清空全部账单</button></div>`);
  $('clear-forever').onclick=()=>{
   try{
    const result=JSON.parse(native.clearBills());
    if(!result.ok){notify(result.error||'清空失败，请重试');return}
    closeSheet();refresh();if(page==='stats')drawStats();notify(result.removed?`已清空 ${result.removed} 笔账单`:'账单已经是空的');
   }catch(_){notify('清空失败，请重试')}
  };
 };
}

document.querySelectorAll('[data-payment-app]').forEach(button=>button.onclick=()=>{if(!native?.setPaymentApplication){notify('请在 Android 应用中设置支付自动识别');return}native.setPaymentApplication(button.dataset.paymentApp,button.getAttribute('aria-checked')!=='true');});
document.querySelectorAll('[data-channel-info]').forEach(b=>b.onclick=()=>{const key=b.dataset.channelInfo,state=channels[key]||{};if(key==='ocr'&&state.enabled&&captureHealth.enabled&&!captureHealth.ready&&native?.repairCapture){native.repairCapture();return}if(key==='ocr'&&state.enabled&&native?.shakeStatus){native.shakeStatus();return}if(!state.enabled&&state.permitted)revokeChannel(key);else setChannel(key,!state.enabled)});
document.querySelector('.scanner').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();viewOrPickImage()}};
document.querySelectorAll('i').forEach(i=>i.setAttribute('aria-hidden','true'));

// The second reference adds dedicated manual entry, statistics and local asset accounts.
let manualType='expense',manualCategory='餐饮',manualSub='',manualCur='',manualAcc=null,manualOp=null,statsType=QizhangPrefs.statsType||'balance',rankingType=QizhangPrefs.statsType==='income'?'income':'expense',assetsHidden=false,statsReimbursement='',statsSummary=null;
const expenseCategories=[['餐饮','utensils'],['交通','bus'],['购物','bag-shopping'],['娱乐','gamepad'],['居住','house'],['医疗','plus'],['教育','graduation-cap'],['服饰','shirt'],['日用','basket-shopping'],['通讯','phone'],['人情','gift'],['其他','ellipsis']];
const incomeCategories=[['工资','briefcase'],['奖金','trophy'],['礼物','gift'],['退款','rotate-left'],['理财收益','chart-line'],['报销入账','file-invoice'],['兼职外快','laptop'],['其他收入','ellipsis']];
let transferFromUid=null,transferToUid=null;
const chartColors=['#48b99c','#87baff','#a6d0ff','#a8e4d6','#c5b9ff','#d9deeb'];
function beginManual(reset=true){
 if(manualOpen)return;if(manualClosing)closeManual(false);closeSheet(false);if(recordPanelOpen)closeRecordPanel(false);
 if(reset){manualType='expense';manualCategory='餐饮';manualSub='';manualCur='';manualAcc=null;manualOp=null;transferFromUid=accounts.find(a=>a.isDefault)?.uid||accounts[0]?.uid||null;transferToUid=accounts.find(a=>a.uid!==transferFromUid)?.uid||null;$('manual-form').reset();$('manual-note-count').textContent='0/500';syncManualDisplay()}try{CategoryUI.close()}catch(_){}drawCategories();
 manualReturnControl=lastControl;manualAnchor=clickOrigin()||capsuleBounds();manualHome=document.createComment('manual-home');$('manual').before(manualHome);$('manual-panel').querySelector('.manual-panel-content').append($('manual'));
 RecordExperience.manualFields(reset);manualOpen=true;$('manual-panel').hidden=false;$('manual-shade').hidden=false;PanelFocus.activate($('manual-panel'),manualReturnControl);
 FluidMotion.run($('manual-panel'),manualAnchor,false,()=>{$('manual-panel').focus({preventScroll:true})},$('manual-shade'));remember();
}
function closeManual(animate=true){
 if(!manualOpen&&!manualClosing)return;manualOpen=false;manualClosing=true;
 const finish=()=>{try{CategoryUI.close()}catch(_){}FluidMotion.stop($('manual-panel'));$('manual-panel').hidden=true;$('manual-shade').hidden=true;if(manualHome){manualHome.replaceWith($('manual'));manualHome=null}manualClosing=false;PanelFocus.release($('manual-panel'));remember()};
 if(animate)FluidMotion.run($('manual-panel'),manualAnchor,true,finish,$('manual-shade'));else finish();
}
$('manual-shade').onclick=()=>saveAndCloseManual();
$('manual').querySelector('.back').onclick=()=>manualOpen?closeManual():go('ledger');
const manualOpSymbol={add:'+',sub:'−',mul:'×',div:'÷'};
function manualCalc(a,op,b){if(op==='add')return a+b;if(op==='sub')return a-b;if(op==='mul')return a*b;if(op==='div')return b===0?a:a/b;return b}
function manualFormatNumber(value){return String(Math.round(Number(value)*100)/100)}
function syncManualDisplay(){const input=$('manual-amount');if(!input)return;let text='';if(manualOp!==null&&manualAcc!==null){text=manualFormatNumber(manualAcc)+' '+manualOpSymbol[manualOp]+(manualCur?' '+manualCur:'')}else if(manualCur!==''){text=manualCur}else if(manualAcc!==null){text=manualFormatNumber(manualAcc)}input.value=text;const wrap=input.parentElement;if(wrap)wrap.classList.toggle('calc-expr',manualOp!==null)}
function manualTotal(){let total;if(manualOp!==null&&manualAcc!==null)total=manualCalc(manualAcc,manualOp,Number(manualCur||0));else if(manualCur!=='')total=Number(manualCur);else total=manualAcc;if(total===null||total===undefined||!Number.isFinite(total))return null;return Math.round(total*100)/100}
function clearManualAmount(){manualCur='';manualAcc=null;manualOp=null;syncManualDisplay();remember()}
function manualKey(key){
 if(key==='add'||key==='sub'||key==='mul'||key==='div'){
  if(manualCur!==''){const value=Number(manualCur)||0;const base=manualAcc===null?value:manualCalc(manualAcc,manualOp,value);manualAcc=Math.round(base*100)/100;manualCur=''}
  else if(manualAcc===null){manualAcc=0}
  manualOp=key;syncManualDisplay();remember();return
 }
 if(key==='backspace'){
  if(manualCur!=='')manualCur=manualCur.slice(0,-1);
  else if(manualOp!==null){manualOp=null;if(manualAcc!==null){manualCur=manualFormatNumber(manualAcc);manualAcc=null}}
  else if(manualAcc!==null)manualAcc=null;
  syncManualDisplay();remember();return
 }
 if(key==='.'){if(manualCur.includes('.'))return;manualCur=(manualCur||'0')+'.';syncManualDisplay();remember();return}
 const next=manualCur+key;if(next.length>14||next.includes('.')&&next.split('.')[1].length>2)return;
 manualCur=next.replace(/^0+(?=\d)/,'');syncManualDisplay();remember()
}
function drawCategories(){
 if(manualType==='transfer'){
  $('manual-panel').classList.add('transfer-mode');
  const grid=$('category-grid');
  const from=accounts.find(a=>a.uid===transferFromUid),to=accounts.find(a=>a.uid===transferToUid);
  grid.setAttribute('aria-label','转账账户');
  grid.innerHTML=`<div class="manual-transfer-form"><button type="button" class="transfer-account" id="manual-transfer-from"><span>${from?AccountExperience.symbol(from):'<i class="fa-solid fa-wallet"></i>'}</span><b>转出：${escapeText(from?.name||'请选择账户')}</b><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button><button type="button" class="transfer-swap" id="manual-transfer-swap" aria-label="交换账户"><i class="fa-solid fa-arrow-right-arrow-left" aria-hidden="true"></i></button><button type="button" class="transfer-account" id="manual-transfer-to"><span>${to?AccountExperience.symbol(to):'<i class="fa-solid fa-wallet"></i>'}</span><b>转入：${escapeText(to?.name||'请选择账户')}</b><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button><p class="sheet-copy">转账同步更新两个账户余额，不计入收入与支出。</p></div>`;
  $('manual-transfer-from').onclick=()=>AccountExperience.choose('选择转出账户',transferFromUid,uid=>{if(uid===transferToUid)transferToUid=transferFromUid;transferFromUid=uid;drawCategories();remember()},false);
  $('manual-transfer-to').onclick=()=>AccountExperience.choose('选择转入账户',transferToUid,uid=>{if(uid===transferFromUid)transferFromUid=transferToUid;transferToUid=uid;drawCategories();remember()},false);
  $('manual-transfer-swap').onclick=()=>{const a=transferFromUid;transferFromUid=transferToUid;transferToUid=a;drawCategories();remember()};
  document.querySelectorAll('#manual-type button').forEach(b=>b.classList.toggle('active',b.dataset.type===manualType));
  return;
 }
 $('manual-panel').classList.remove('transfer-mode');
 if(typeof CategoryTree==='undefined')return;
 CategoryTree.mergeNative(customCategories);
 const list=CategoryTree.list(manualType);
 const cat=list.find(c=>c.name===manualCategory)||list[0];manualCategory=cat.name;
 const subs=cat.subs||[];
 if(manualSub&&!subs.includes(manualSub))manualSub='';
 if(!manualSub&&subs.length)manualSub=subs[0];
 const grid=$('category-grid');
 grid.setAttribute('aria-label',manualType==='income'?'收入分类':'支出分类');
 const items=list.map(c=>({name:c.name,icon:c.icon,gear:false}));items.push({name:'',icon:'gear',gear:true});
 const rows=[];for(let i=0;i<items.length;i+=5)rows.push(items.slice(i,i+5));
 const activeRow=rows.findIndex(row=>row.some(it=>!it.gear&&it.name===manualCategory));
 const choiceHtml=c=>c.gear?`<button aria-label="分类管理" class="category-choice category-gear" data-cat-action="manage" type="button"><span><i aria-hidden="true" class="fa-solid fa-gear"></i></span>设置</button>`:`<button aria-label="${escapeText(c.name)}" aria-pressed="${c.name===manualCategory}" class="category-choice ${c.name===manualCategory?'active':''}" data-category="${escapeText(c.name)}" type="button"><span><i aria-hidden="true" class="fa-solid fa-${c.icon}"></i></span>${escapeText(c.name)}</button>`;
 const subHtml=()=>`<div aria-label="子分类" class="subcategory-panel" id="subcategory-panel" role="group"><div class="subcategory-grid" id="subcategory-grid">${subs.map(sub=>`<button aria-label="子类 ${escapeText(sub)}" aria-pressed="${sub===manualSub}" class="subcategory-choice ${sub===manualSub?'active':''}" data-sub="${escapeText(sub)}" type="button"><span class="sub-disc">${escapeText(Array.from(sub)[0]||'')}</span><span class="sub-name">${escapeText(sub)}</span></button>`).join('')}</div></div>`;
 let html='';
 rows.forEach((row,index)=>{
  html+=`<div class="category-row-group" role="presentation">${row.map(choiceHtml).join('')}</div>`;
  if(index===activeRow&&subs.length)html+=subHtml();
 });
 grid.innerHTML=html;
 grid.querySelectorAll('.category-choice').forEach(b=>b.onclick=()=>{if(b.dataset.catAction==='manage'){CategoryUI.open(manualType);return}manualCategory=b.dataset.category;manualSub='';drawCategories();remember()});
 grid.querySelectorAll('.subcategory-choice').forEach(b=>b.onclick=()=>{manualSub=b.dataset.sub;drawCategories();remember()});
 document.querySelectorAll('#manual-type button').forEach(b=>b.classList.toggle('active',b.dataset.type===manualType));
}
document.querySelectorAll('#manual-type button').forEach(b=>b.onclick=()=>{manualType=b.dataset.type;manualCategory=manualType==='income'?'工资':'餐饮';manualSub='';drawCategories();if(typeof RecordExperience.manualFields==='function')RecordExperience.manualFields();remember()});
$('manual-form').oninput=e=>{if(e.target&&e.target.id==='manual-amount'){let cleaned=e.target.value.replace(/[^\d.]/g,'');const dot=cleaned.indexOf('.');if(dot>=0)cleaned=cleaned.slice(0,dot+1)+cleaned.slice(dot+1).replace(/\./g,'');cleaned=cleaned.slice(0,14);if(cleaned!==e.target.value)e.target.value=cleaned;manualCur=cleaned;manualAcc=null;manualOp=null;e.target.parentElement.classList.remove('calc-expr')}$('manual-note-count').textContent=$('manual-note').value.length+'/500';remember()};
function saveManual(keepOpen){
 const total=manualTotal();
 if(total===null||!(total>0)){notify('请输入大于 0 的金额');$('manual-amount').focus();return false}
 const amount=manualFormatNumber(total);
 if(!/^\d+(\.\d{1,2})?$/.test(amount)){notify('请输入有效金额，最多两位小数');return false}
 if(!native){notify('请在 Android 应用中保存账单');return false}
 if(manualType==='transfer'){
  if(!transferFromUid||!transferToUid||transferFromUid===transferToUid){notify('请选择两个不同的转账账户');return false}
  const time=RecordExperience.manualValues().occurredAt;
  const result=JSON.parse(native.saveTransfer(JSON.stringify({uid:null,fromUid:transferFromUid,toUid:transferToUid,amount,occurredAt:time,note:$('manual-note').value.trim()})));
  if(!result.ok){notify(result.error||'保存失败');return false}
  manualCur='';manualAcc=null;manualOp=null;syncManualDisplay();
  $('manual-form').reset();refresh();go('ledger');notify('转账已保存');return true
 }
 const cat=CategoryTree.find(manualType,manualCategory);
 const sub=manualSub&&cat&&cat.subs.includes(manualSub)?manualSub:'';
 const category=sub?manualCategory+' / '+sub:manualCategory;
 const result=JSON.parse(native.save(JSON.stringify({id:0,amount,direction:manualType==='income'?'INCOME':'EXPENSE',merchant:manualCategory,category,...RecordExperience.manualValues(),note:$('manual-note').value,confirmDuplicate:false})));
 if(!result.ok){notify(result.error||'保存失败');return false}
 month=localMonth(RecordExperience.manualValues().occurredAt);if(filter!=='all')filter=manualType;
 manualCur='';manualAcc=null;manualOp=null;syncManualDisplay();
 if(keepOpen){$('manual-note').value='';$('manual-note-count').textContent='0/500';refresh();remember();notify('已保存，可继续记账')}
 else{$('manual-form').reset();refresh();go('ledger');notify('保存成功')}
 return true
}
$('manual-form').onsubmit=e=>{e.preventDefault();saveManual(false)};
function saveManualAgain(){saveManual(true)}
$('manage-category').onclick=()=>{CategoryUI.open(manualType)};
const categoryAliases=[
 [/停车|泊车/,'square-parking'],[/高速|路桥|过路|通行/,'road'],[/母婴|亲子|育儿|奶粉|宝宝/,'baby'],[/宠物/,'paw'],
 [/咖啡|茶饮|奶茶/,'mug-saucer'],[/餐|美食|饮食|食品|外卖|零食|吃饭/,'utensils'],[/交通|打车|公交|地铁|出行|车费/,'bus'],
 [/汽车|加油|充电|养车/,'car'],[/购物|网购|数码|电器|淘宝|拼多多/,'bag-shopping'],[/日用|生活用品|超市/,'basket-shopping'],
 [/服饰|衣|鞋|包|配饰/,'shirt'],[/医疗|药|健康|看病/,'briefcase-medical'],[/教育|学习|培训|书/,'graduation-cap'],
 [/居住|住房|房租|物业|家居/,'house'],[/生活缴费|水电|燃气|电费/,'bolt'],[/通讯|通信|话费|网络/,'phone'],[/娱乐|游戏|电影/,'gamepad'],
 [/运动|健身/,'dumbbell'],[/旅行|旅游|酒店/,'suitcase'],[/美容|护肤|美妆/,'spa'],[/红包/,'envelope'],
 [/人情|礼物|礼品|赠/,'gift'],[/转账/,'money-bill-transfer'],[/工资|薪资/,'wallet'],[/奖金|奖励/,'award'],[/退款|退货/,'rotate-left'],
 [/投资|理财|利息/,'chart-line'],[/办公|工作/,'briefcase']
];
function iconForCategory(name){const value=String(name||'其他').trim(),parent=value.split(/\s*[/／]\s*/)[0];const fromTree=typeof CategoryTree!=='undefined'?CategoryTree.iconFor(parent):'';return [...expenseCategories,...incomeCategories].find(c=>c[0]===parent)?.[1]||fromTree||categoryAliases.find(([pattern])=>pattern.test(parent))?.[1]||categoryAliases.find(([pattern])=>pattern.test(value))?.[1]||''}
function categoryBadge(name){const icon=iconForCategory(name),key=icon||String(name||'其他'),tone=Array.from(key).reduce((sum,c)=>sum+c.codePointAt(0),0)%5;return `<span class="circle category-icon category-tone-${tone}">${icon?`<i class="fa-solid fa-${icon}" aria-hidden="true"></i>`:`<span class="category-initial" aria-hidden="true">${escapeText(Array.from(String(name||'其他'))[0])}</span>`}</span>`}

function categoryTotals(list){const groups={};list.forEach(r=>groups[r.category]=(groups[r.category]||0)+statisticalAmount(r));return Object.entries(groups).sort((a,b)=>b[1]-a[1]).map(([name,amount])=>({name,amount}))}
function statsWindow(){
 if(statsPeriod==='month'){const [y,m]=month.split('-').map(Number);const start=new Date(y,m-1,1).getTime(),end=new Date(y,m,1).getTime();return {start,end,label:`${y}年${m}月`,short:'本月'}}
 if(statsPeriod==='year'){const y=Number(month.slice(0,4));return {start:new Date(y,0,1).getTime(),end:new Date(y+1,0,1).getTime(),label:`${y}年`,short:'本年'}}
 return {start:statsStart||new Date(new Date(month+'-01').getFullYear(),0,1).getTime(),end:statsEnd||Date.now(),label:`${localTime(statsStart||Date.now()).slice(0,10)} 至 ${localTime(statsEnd||Date.now()).slice(0,10)}`,short:'自定义'}
}
function statsRecords(){const w=statsWindow();return records.filter(r=>r.state==='POSTED'&&r.occurredAt>=w.start&&r.occurredAt<w.end&&(!statsReimbursement||!!r.requiresReimbursement===(statsReimbursement==='required')))}
function statsCategories(type){return statsSummary?.categories?.filter(r=>r.direction===(type==='income'?'INCOME':'EXPENSE'))||categoryTotals(statsRecords().filter(r=>r.direction===(type==='income'?'INCOME':'EXPENSE')))}
function statsMode(){return statsType==='balance'?'balance':statsType==='income'?'income':'expense'}
function drawStats(force){
 const w=statsWindow(),statsKeyNow=dataRevision?`${dataRevision}|${statsPeriod}|${w.start}|${w.end}|${statsType}|${statsReimbursement}`:'';
 if(!force&&statsKeyNow&&statsKeyNow===statsRenderKey)return;
 const mode=statsMode();
 let failed=false;statsSummary=null;
 const emptySummary={totals:{income:0,expense:0,incomeCount:0,expenseCount:0},categories:[],previous:{income:0,expense:0}};
 const readSummary=reader=>{try{const result=JSON.parse(reader());if(!result.ok)throw Error(result.error);statsSummary=result.summary}catch(_){failed=true;statsSummary=emptySummary}};
 if(statsPeriod==='month'&&native?.statistics)readSummary(()=>native.statistics(month,statsReimbursement));
 else if(native?.statisticsRange)readSummary(()=>native.statisticsRange(w.start,w.end,statsReimbursement));
 const list=statsRecords(),totals=statsSummary?.totals||sums(list);
 const income=totals.income||0,expense=totals.expense||0,net=income-expense;
 const kindTotal={income,expense,balance:net}[mode];
 const countOf=kind=>statsSummary?(totals[kind+'Count']||0):list.filter(r=>r.direction===(kind==='income'?'INCOME':'EXPENSE')).length;
 const name={income:'收入',expense:'支出',balance:'结余'}[mode];
 $('stats-month').textContent=w.label;$('stats-period-label').textContent=w.short;
 $('stats-balance-income').textContent='¥ '+money(income);
 $('stats-balance-expense').textContent='¥ '+money(expense);
 $('stats-balance-net').textContent=`${net<0?'−':''}¥ ${money(Math.abs(net))}`;
 $('stats-balance-net').classList.toggle('negative',net<0);
 $('stats-label').textContent='总'+name;
 $('analysis-label').textContent=`${w.short}${name}总计`;
 const sign=kindTotal<0?'−':'';
 $('stats-total').textContent=sign+'¥ '+money(Math.abs(kindTotal));
 $('analysis-total').innerHTML=`<small>${sign}¥</small> ${money(Math.abs(kindTotal))}`;
 $('analysis-total').classList.toggle('negative',kindTotal<0);
 $('stats-count').textContent=`共 ${mode==='balance'?countOf('income')+countOf('expense'):countOf(mode)} 笔`;
 const previous=statsSummary?.previous||{income:0,expense:0};
 const prior=mode==='balance'?(previous.income||0)-(previous.expense||0):(previous[mode]||0);
 $('stats-change').textContent=failed?'统计读取失败，请重新切换筛选重试':prior?`较上期${kindTotal>=prior?'增加':'减少'} ${Math.abs((kindTotal-prior)/Math.abs(prior)*100).toFixed(0)}%`:'暂无上期数据可比较';
 let labels,total;
 if(mode==='balance'){
  if(income<=0&&expense<=0){labels=[];total=0}
  else if(net>=0){labels=[{name:'支出',amount:expense,color:'#E88878'},{name:'结余',amount:net,color:'#6E93FF'}].filter(d=>d.amount>0);total=income}
  else{labels=[{name:'收入',amount:income,color:'#48B99C'},{name:'超支',amount:-net,color:'#E88878'}].filter(d=>d.amount>0);total=expense}
 }else{
  const data=statsCategories(mode);total=data.reduce((sum,d)=>sum+d.amount,0);
  labels=(data.length>6?[...data.slice(0,5),{name:'其他分类',amount:data.slice(5).reduce((sum,d)=>sum+d.amount,0)}]:data).map((d,i)=>({...d,color:chartColors[i%chartColors.length]}));
 }
 const dotColor=d=>d.color||d;
 let end=0;
 $('donut').style.background=total&&labels.length?'conic-gradient('+labels.map(d=>{const start=end;end+=d.amount/total*100;return `${dotColor(d)} ${start}% ${end}%`}).join(',')+')':'var(--well)';
 const legendRows=labels.map(d=>`<div class="legend-row"><i class="dot" style="background:${dotColor(d)}" aria-hidden="true"></i><span>${escapeText(d.name)}</span><span>${(d.amount/(total||1)*100).toFixed(0)}%</span></div>`).join('');
 $('chart-labels').innerHTML=(legendRows||'<span class="muted small">暂无分类数据</span>')+`<div class="legend-row legend-balance"><i class="dot" aria-hidden="true"></i><span>结余</span><span class="${net<0?'negative':''}">${net<0?'−':''}¥ ${money(Math.abs(net))}</span></div>`;
 const ranked=statsCategories(rankingType),rankTotal=ranked.reduce((sum,d)=>sum+d.amount,0);
 $('ranking').innerHTML=ranked.map((d,i)=>`<button type="button" data-ranking-category="${escapeText(d.name)}" class="category-row ranking-row" aria-label="查看${escapeText(d.name)}${rankingType==='income'?'收入':'支出'}明细">${categoryBadge(d.name)}<span class="category-middle ranking-info"><span class="category-name">${escapeText(d.name)}</span><span class="progress-row"><span class="progress"><i style="width:${d.amount/(rankTotal||1)*100}%;background:${chartColors[i%chartColors.length]}"></i></span><span class="percentage">${(d.amount/(rankTotal||1)*100).toFixed(0)}%</span></span></span><span class="category-amount">¥ ${money(d.amount)}</span><span class="chevron" aria-hidden="true">›</span></button>`).join('')||'<div class="empty-state">本月暂无这类账单</div>';
 $('ranking').querySelectorAll('[data-ranking-category]').forEach(b=>b.onclick=()=>showCategoryDetails(b.dataset.rankingCategory,rankingType));
 document.querySelectorAll('#stats-type button').forEach(b=>{b.classList.toggle('active',b.dataset.type===statsType);b.setAttribute('aria-pressed',String(b.dataset.type===statsType))});
 document.querySelectorAll('#stats-reimbursement button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.reimbursement===statsReimbursement)));
 $('stats-reimbursement-value').textContent=statsReimbursement==='required'?'需要报销':statsReimbursement==='notRequired'?'不需要报销':'报销：全部';
 document.querySelectorAll('#ranking-type button').forEach(b=>{b.classList.toggle('active',b.dataset.type===rankingType);b.setAttribute('aria-pressed',String(b.dataset.type===rankingType))});
 statsRenderKey=failed?'':statsKeyNow;
}
function showCategoryDetails(category,type){
 let list=[],more=false;
 function load(){const range=statsWindow();if(statsPeriod!=='month'&&native?.statisticsRangeRecords){try{const result=JSON.parse(native.statisticsRangeRecords(range.start,range.end,category,type==='income'?'INCOME':'EXPENSE',list.length,statsReimbursement));if(!result.ok)throw Error();list.push(...result.records.filter(r=>r.state==='POSTED'));more=result.hasMore}catch(_){notify('明细读取失败');return}}else if(native?.statisticsRecords){try{const result=JSON.parse(native.statisticsRecords(month,category,type==='income'?'INCOME':'EXPENSE',list.length,statsReimbursement));if(!result.ok)throw Error();list.push(...result.records.filter(r=>r.state==='POSTED'));more=result.hasMore}catch(_){notify('明细读取失败');return}}else list=statsRecords().filter(r=>r.category===category&&r.direction===(type==='income'?'INCOME':'EXPENSE')).sort((a,b)=>b.occurredAt-a.occurredAt||b.id-a.id);draw()}
 function draw(){const summary=statsCategories(type).find(r=>r.name===category);showSheet(`${category} · ${type==='income'?'收入':'支出'}明细`,`<p class="sheet-copy">${statsWindow().label} · ${summary?.count??list.length} 笔 · 合计 ¥ ${money(summary?.amount??list.reduce((sum,r)=>sum+statisticalAmount(r),0))}</p><div class="category-detail-list">${list.map(r=>`<button type="button" class="category-detail-row" data-category-record="${r.id}">${ledgerIcon(r)}<span><b>${escapeText(r.merchant||'待补全商户')}</b><small>${localTime(r.occurredAt).replace('T',' ')}</small></span><strong>${signedMoney(statisticalAmount(r),type==='income')}</strong><span class="chevron" aria-hidden="true">›</span></button>`).join('')||'<p class="empty-state">暂无账单</p>'}</div>${more?'<button id="category-more" class="load-more-records">加载更多</button>':''}`);$('sheet-content').querySelectorAll('[data-category-record]').forEach(b=>b.onclick=()=>{const anchor=b.getBoundingClientRect();closeSheet();openRecord(Number(b.dataset.categoryRecord),false,anchor)});if($('category-more'))$('category-more').onclick=load}
 load();
}
document.querySelectorAll('#stats-reimbursement button').forEach(button=>button.onclick=()=>{statsReimbursement=button.dataset.reimbursement;$('stats-reimbursement').open=false;drawStats();remember();$('stats-reimbursement').querySelector('summary').focus({preventScroll:true})});
$('stats-reimbursement').onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();$('stats-reimbursement').open=false;$('stats-reimbursement').querySelector('summary').focus({preventScroll:true})}};
document.addEventListener('click',e=>{if(!e.target.closest('#stats-reimbursement'))$('stats-reimbursement').open=false});
document.querySelectorAll('#bill-reimbursement-editor [data-reimbursement]').forEach(button=>button.onclick=()=>{document.querySelectorAll('#bill-reimbursement-editor [data-reimbursement]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));document.getElementById('bill-reimbursement-editor').dispatchEvent(new Event('input',{bubbles:true}));remember()});
document.querySelectorAll('#stats-type button').forEach(b=>b.onclick=()=>{const type=['expense','income','balance'].includes(b.dataset.type)?b.dataset.type:'expense';statsType=type;if(type!=='balance')rankingType=type;drawStats();remember()});document.querySelectorAll('#ranking-type button').forEach(b=>b.onclick=()=>{rankingType=b.dataset.type;drawStats();remember()});
function chooseStatsMonth(){$('month').click()}
function chooseStatsRange(){
 const now=new Date(),year=Number(month.slice(0,4)),m=Number(month.slice(5,7));
 const options=[['month','本月'],['year','本年'],['custom','自定义区间']].map(([v,l])=>`<button type="button" class="pref-seg-btn${v===statsPeriod?' active':''}" data-stats-period="${v}" aria-pressed="${v===statsPeriod}">${l}</button>`).join('');
 const startValue=localTime(statsStart||new Date(year,m-1,1).getTime()).slice(0,10),endValue=localTime(statsEnd||Date.now()).slice(0,10);
 showSheet('统计时间范围',`<div class="pref-segment" role="group" aria-label="统计时间范围">${options}</div><form id="stats-range-form" class="recurring-form" ${statsPeriod==='custom'?'':'hidden'}><label>开始日期<input type="date" id="stats-range-start" value="${startValue}" required/></label><label>结束日期<input type="date" id="stats-range-end" value="${endValue}" required/></label><p id="stats-range-error" role="alert" hidden></p><div class="sheet-actions"><button type="button" onclick="closeSheet()">取消</button><button type="submit" class="primary">应用</button></div></form>`);
 document.querySelectorAll('#sheet [data-stats-period]').forEach(btn=>btn.onclick=()=>{const value=btn.dataset.statsPeriod;if(!['month','year','custom'].includes(value))return;statsPeriod=value;if(value==='month'){const [yy,mm]=month.split('-').map(Number);statsStart=new Date(yy,mm-1,1).getTime();statsEnd=new Date(yy,mm,1).getTime()}else if(value==='year'){statsStart=new Date(year,0,1).getTime();statsEnd=new Date(year+1,0,1).getTime()}saveQizhangPrefs();closeSheet();statsRenderKey='';drawStats(true);remember();notify('统计范围已更新')});
 const form=$('stats-range-form');if(form)form.onsubmit=e=>{e.preventDefault();const start=new Date($('stats-range-start').value+'T00:00:00').getTime(),end=new Date($('stats-range-end').value+'T23:59:59').getTime()+1;if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end){const err=$('stats-range-error');err.textContent='结束日期需晚于开始日期';err.hidden=false;return}statsPeriod='custom';statsStart=start;statsEnd=end;saveQizhangPrefs();closeSheet();statsRenderKey='';drawStats(true);remember();notify('统计范围已更新')};
}
// The same month selector drives the ledger and statistics from one real data set.
const accountStyles={bank:['credit-card','#fa5469','#ffe8eb'],alipay:['alipay','#fff','#2199ff'],wechat:['weixin','#fff','#22cc86'],cash:['wallet','#fa6b32','#ffeadf'],custom:['wallet','#2488ed','#e6f1ff']};
function accountBank(kind){return bankOptions.find(bank=>bank.kind===kind)}
const walletBrands={wechat:'brands/wechat.svg',alipay:'brands/alipay.svg',unionpay:'brands/unionpay.svg',jdpay:'brands/jdpay.svg',meituan:'brands/meituan.svg',douyin:'brands/douyin.svg',applepay:'brands/applepay.svg',googlepay:'brands/googlepay.svg',paypal:'brands/paypal.svg',mealcard:'brands/mealcard.svg',transit:'brands/transit.svg',stored:'brands/stored.svg'};
function accountSymbol(target){
 const account=target&&typeof target==='object'?target:null;
 if(account&&account.icon)return `<img class="account-bank-logo account-custom-logo" src="${escapeText(account.icon)}" alt="" width="36" height="36"/>`;
 const kind=account?(account.kind||'custom'):target;
 const bank=accountBank(kind);if(bank)return `<img class="account-bank-logo" src="${escapeText(bank.icon)}" alt="" width="36" height="36"/>`;
 const brand=walletBrands[kind];if(brand)return `<img class="account-bank-logo" src="${brand}" alt="" width="36" height="36"/>`;
 const [icon,color,bg]=accountStyles[kind]||accountStyles.custom;
 return `<i class="fa-solid fa-${icon}" style="color:${color}" aria-hidden="true"></i>`;
}
function accountDefaultRoles(account){return [account.isDefault?'通用默认':'',account.isWechatDefault?'微信默认':'',account.isAlipayDefault?'支付宝默认':''].filter(Boolean)}
function drawAssets(){AccountExperience.assets()}
$('hide-assets').onclick=()=>{assetsHidden=!assetsHidden;drawAssets();remember()};
$('add-account').onclick=()=>editAccount();
function editAccount(id=0){if(id)AccountExperience.edit(id);else AccountExperience.pick()}
/* 从「我的 → 分类管理」进入：先打开承载分类管理层的记账面板，返回时一并收起回到我的 */
function openCategoryManager(){
 if(typeof CategoryUI==='undefined')return;
 if(manualOpen){CategoryUI.open(manualType);return}
 beginManual(true);
 CategoryUI.open('expense',{fromSettings:true,onClose:()=>{closeManual(false);go('settings')}});
}
/* 前端异常上报给原生日志，随诊断包导出便于定位 WebView 问题 */
(function(){
 let reported=0;
 function report(kind,message,stack){
  if(reported>=20)return;reported++;
  try{const bridge=window.LedgerNative;if(bridge&&bridge.clientError)bridge.clientError(String(kind)+': '+String(message==null?'unknown':message).slice(0,240),String(stack==null?'':stack).slice(0,1800))}catch(_){}
 }
 window.addEventListener('error',event=>{report('error',event.message,(event.error&&event.error.stack)||((event.filename||'')+':'+(event.lineno||0)+':'+(event.colno||0)))});
 window.addEventListener('unhandledrejection',event=>{const reason=event.reason;report('unhandledrejection',(reason&&reason.message)||String(reason),(reason&&reason.stack)||'')});
})();

function applySearch(){clearTimeout(searchTimer);query=$('ledger-search').value.slice(0,200);viewLimit=200;refresh()}
function setSearchOpen(open,returnFocus=true){
 clearTimeout(searchTimer);searching=open;
 const header=$('search-toggle').closest('header');
 header.classList.toggle('is-searching',open);$('ledger-search-form').hidden=!open;
 $('search-toggle').setAttribute('aria-expanded',String(open));
 if(open){$('ledger-search').focus();return}
 $('ledger-search').blur();$('ledger-search').value='';$('search-clear').hidden=true;
 query='';viewLimit=200;refresh();
 if(returnFocus)$('search-toggle').focus({preventScroll:true});
}
$('search-toggle').onclick=()=>setSearchOpen(true);
$('search-cancel').onclick=()=>setSearchOpen(false);
$('search-clear').onclick=()=>{$('ledger-search').value='';$('search-clear').hidden=true;applySearch();$('ledger-search').focus()};
$('ledger-search').oninput=()=>{$('search-clear').hidden=!$('ledger-search').value;clearTimeout(searchTimer);searchTimer=setTimeout(applySearch,180)};
$('ledger-search-form').onsubmit=e=>{e.preventDefault();applySearch();$('ledger-search').blur()};
$('ledger-search-form').onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();setSearchOpen(false)}};

/* 账本切换与最近改动 */
let ledgerBooks=null;
function syncBooksHeader(){
 try{
  if(!native?.books)return;
  const info=JSON.parse(native.books());
  if(!info?.ok)return;
  ledgerBooks=info;
  const current=(info.books||[]).find(b=>b.id===info.current);
  const title=document.querySelector('#ledger .ledger-title h1');
  if(title&&current&&title.textContent!==current.name)title.textContent=current.name;
 }catch(_){}
}
function showBookRenameSheet(id,name){
 if(!native?.renameBook){notify('请在 Android 应用中使用账本');return}
 showSheet('重命名账本',`<form id="book-rename-form" class="recurring-form"><label>账本名称<input id="book-rename-input" maxlength="20" value="${escapeText(name)}" autocomplete="off" required/></label><p id="book-rename-error" role="alert" hidden></p><div class="sheet-actions"><button type="button" id="book-rename-cancel">取消</button><button type="submit" class="primary">保存</button></div></form>`);
 const input=$('book-rename-input');try{input.focus();input.setSelectionRange(input.value.length,input.value.length)}catch(_){}
 $('book-rename-cancel').onclick=()=>showBooksSheet();
 $('book-rename-form').onsubmit=e=>{
  e.preventDefault();
  const clean=(input.value||'').trim(),err=$('book-rename-error');
  if(!clean||Array.from(clean).length>20){err.textContent='账本名称需为 1 至 20 个字符';err.hidden=false;return}
  try{
   const res=JSON.parse(native.renameBook(id,clean));
   if(!res.ok){err.textContent=res.error||'重命名失败';err.hidden=false;return}
   syncBooksHeader();showBooksSheet();notify('账本已重命名');
  }catch(_){err.textContent='重命名失败，请重试';err.hidden=false}
 };
}
function showBooksSheet(){
 if(!native?.books){notify('请在 Android 应用中使用账本');return}
 let info;try{info=JSON.parse(native.books())}catch(_){notify('账本读取失败，请重试');return}
 if(!info.ok){notify(info.error||'账本读取失败');return}
 ledgerBooks=info;
 const current=info.current;
 const rows=(info.books||[]).map(b=>{
  const isCurrent=b.id===current,initial=escapeText(Array.from(String(b.name||'账'))[0]||'账');
  return `<div class="book-card${isCurrent?' is-current':''}"><button type="button" class="book-main" data-book-id="${escapeText(b.id)}" aria-label="${isCurrent?'当前账本 ':'切换到账本 '}${escapeText(b.name)}"><span class="book-avatar" aria-hidden="true">${initial}</span><span class="book-info"><span class="book-name">${escapeText(b.name)}${isCurrent?'<em class="book-current-tag">当前</em>':''}</span><small>${b.id==='default'?'默认账本 · 始终保留':'独立账本 · 数据独立保存'}</small></span><span class="book-state" aria-hidden="true">${isCurrent?'<i class="fa-solid fa-check"></i>':'<i class="fa-solid fa-chevron-right"></i>'}</span></button><button type="button" class="book-rename" data-book-rename="${escapeText(b.id)}" aria-label="重命名账本 ${escapeText(b.name)}"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>${b.id==='default'?'':`<button type="button" class="book-delete" data-book-delete="${escapeText(b.id)}" aria-label="删除账本 ${escapeText(b.name)}"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>`}</div>`;
 }).join('');
 showSheet('切换账本',`<div class="book-list">${rows}</div><div class="book-create"><div class="book-create-title"><i class="fa-solid fa-plus" aria-hidden="true"></i><span>新建账本</span></div><form id="new-book-form" class="book-new-form"><input id="new-book-name" maxlength="20" placeholder="输入新账本名称" aria-label="新账本名称" autocomplete="off"/><button type="submit" class="primary">创建</button></form></div><p class="sheet-copy book-hint">账本之间数据独立，可在左上角随时切换；默认账本不可删除。</p>`);
 document.querySelectorAll('#sheet [data-book-id]').forEach(b=>b.onclick=()=>{
  if(b.dataset.bookId===current){closeSheet();return}
  try{
   const res=JSON.parse(native.switchBook(b.dataset.bookId));
   if(!res.ok){notify(res.error||'切换失败');return}
   viewKey='';dataRevision='';loadedScope='';records=[];ledgerView=null;viewLimit=200;
   closeSheet();refresh();if(page==='stats')drawStats();if(page==='assets')drawAssets();syncBooksHeader();remember();notify('已切换账本');
  }catch(_){notify('切换账本失败，请重试')}
 });
 document.querySelectorAll('#sheet [data-book-rename]').forEach(btn=>btn.onclick=()=>{
  const id=btn.dataset.bookRename,book=(info.books||[]).find(x=>x.id===id);
  showBookRenameSheet(id,book?.name||'');
 });
 document.querySelectorAll('#sheet [data-book-delete]').forEach(btn=>btn.onclick=()=>{
  const id=btn.dataset.bookDelete,book=(info.books||[]).find(x=>x.id===id),wasCurrent=current===id;
  showSheet('删除账本？',`<p class="sheet-copy">删除「${escapeText(book?.name||'')}」后，其中的全部账单、账户与截图都会被清除，且无法恢复。</p><div class="sheet-actions"><button type="button" id="book-delete-cancel">取消</button><button type="button" class="danger" id="book-delete-confirm">删除账本</button></div>`);
  $('book-delete-cancel').onclick=()=>showBooksSheet();
  $('book-delete-confirm').onclick=()=>{
   try{
    const res=JSON.parse(native.deleteBook(id));
    if(!res.ok){notify(res.error||'删除账本失败');return}
    viewKey='';dataRevision='';loadedScope='';records=[];ledgerView=null;viewLimit=200;
    refresh();if(page==='stats')drawStats();if(page==='assets')drawAssets();syncBooksHeader();remember();
    showBooksSheet();notify(wasCurrent?'已删除并切回首页账本':'已删除账本');
   }catch(_){notify('删除账本失败，请重试')}
  };
 });
 const form=$('new-book-form');
 if(form)form.onsubmit=e=>{
  e.preventDefault();
  const input=$('new-book-name'),name=(input.value||'').trim();
  if(!name){notify('请输入账本名称');input.focus();return}
  try{
   const res=JSON.parse(native.createBook(name));
   if(!res.ok){notify(res.error||'新建账本失败');return}
   viewKey='';dataRevision='';loadedScope='';records=[];ledgerView=null;viewLimit=200;
   closeSheet();refresh();if(page==='stats')drawStats();if(page==='assets')drawAssets();syncBooksHeader();remember();notify('已新建并切换到「'+name+'」');
  }catch(_){notify('新建账本失败，请重试')}
 };
}
function changeActionIcon(kind,type){
 if(type==='create')return 'fa-plus';
 if(type==='delete')return 'fa-trash-can';
 const text=String(kind||'');
 if(text.includes('分类'))return 'fa-tag';
 if(text.includes('方向'))return 'fa-right-left';
 if(text.includes('报销'))return 'fa-receipt';
 if(text.includes('账户'))return 'fa-wallet';
 return 'fa-pen';
}
function changeLogTime(at){
 const d=new Date(at),now=new Date(),pad=n=>String(n).padStart(2,'0'),hm=`${pad(d.getHours())}:${pad(d.getMinutes())}`;
 const same=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();
 if(same(d,now))return `今天 ${hm}`;
 const yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1);
 if(same(d,yesterday))return `昨天 ${hm}`;
 return d.getFullYear()===now.getFullYear()?`${d.getMonth()+1}月${d.getDate()}日 ${hm}`:`${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日 ${hm}`;
}

/* 周期账单管理 */
function recurringCycleLabel(cycle){return ({DAILY:'每天',WEEKLY:'每周',MONTHLY:'每月',YEARLY:'每年'})[cycle]||cycle}
function recurringDirectionLabel(direction){return direction==='INCOME'?'收入':direction==='TRANSFER'?'转账':'支出'}
function recurringIcon(direction){return direction==='INCOME'?'fa-arrow-down':direction==='TRANSFER'?'fa-right-left':'fa-arrow-up'}
function recurringAccountName(uid){return accounts.find(a=>a.uid===uid)?.name||'未关联账户'}
function recurringSummary(rule){
 const amount=`¥ ${money(rule.amount)}`;
 if(rule.direction==='TRANSFER')return recurringAccountName(rule.accountUid)+' → '+recurringAccountName(rule.toAccountUid);
 return `${rule.merchant||'周期账单'} · ${rule.category||'其他'}`;
}
function showRecurringSheet(){
 if(!native?.recurring){notify('请在 Android 应用中使用周期账单');return}
 try{native.recurringGenerate()}catch(_){}
 let data;try{data=JSON.parse(native.recurring())}catch(_){notify('读取失败，请重试');return}
 if(!data.ok){notify(data.error||'读取失败');return}
 const items=data.items||[];
 const rows=items.map(rule=>{const account=accounts.find(a=>a.uid===(rule.accountUid||rule.toAccountUid));const symbol=account?AccountExperience.symbol(account):`<span class="recurring-icon" aria-hidden="true"><i class="fa-solid ${recurringIcon(rule.direction)}"></i></span>`;return `<div class="recurring-row${rule.active?'':' is-paused'}">${symbol}<div class="recurring-body"><div class="recurring-head"><b>${escapeText(recurringDirectionLabel(rule.direction))} · ¥ ${money(rule.amount)}</b><small>${recurringCycleLabel(rule.cycle)}</small></div><p>${escapeText(recurringSummary(rule))}</p><small>下次添加：${localTime(rule.nextAt).replace('T',' ')}</small></div><div class="recurring-actions"><button type="button" class="recurring-switch ${rule.active?'':'off'}" role="switch" aria-checked="${!!rule.active}" data-recurring-toggle="${rule.uid}" aria-label="${rule.active?'暂停':'启用'}周期账单"></button><button type="button" class="recurring-edit" data-recurring-edit="${rule.uid}" aria-label="编辑">编辑</button><button type="button" class="recurring-remove" data-recurring-delete="${rule.uid}" aria-label="删除">删除</button></div></div>`}).join('');
 showSheet('周期账单',items.length?`<p class="sheet-copy">周期账单会在应用打开时自动生成；已生成的账单不会重复创建。</p><div class="recurring-list">${rows}</div><button type="button" class="recurring-add" id="recurring-add"><i class="fa-solid fa-plus" aria-hidden="true"></i> 新建周期账单</button>`:`<div class="change-empty"><span class="change-empty-icon" aria-hidden="true"><i class="fa-solid fa-repeat"></i></span><b>还没有周期账单</b><small>固定收入、定期转账或日常支出都可以自动记账</small></div><button type="button" class="recurring-add" id="recurring-add"><i class="fa-solid fa-plus" aria-hidden="true"></i> 新建周期账单</button>`);
 $('recurring-add').onclick=()=>showRecurringEditor();
 document.querySelectorAll('#sheet [data-recurring-toggle]').forEach(btn=>btn.onclick=()=>{
  try{const res=JSON.parse(native.recurringSetActive(btn.dataset.recurringToggle,btn.getAttribute('aria-checked')!=='true'));if(!res.ok){notify(res.error||'操作失败');return}showRecurringSheet();notify('已更新周期状态')}catch(_){notify('操作失败，请重试')}
 });
 document.querySelectorAll('#sheet [data-recurring-edit]').forEach(btn=>btn.onclick=()=>showRecurringEditor(items.find(r=>r.uid===btn.dataset.recurringEdit)));
 document.querySelectorAll('#sheet [data-recurring-delete]').forEach(btn=>btn.onclick=()=>{
  showSheet('删除周期账单？','<p class="sheet-copy">删除后不再自动生成；已经生成的账单会保留。</p><div class="sheet-actions"><button type="button" onclick="showRecurringSheet()">取消</button><button type="button" class="danger" id="recurring-delete-confirm">删除</button></div>');
  $('recurring-delete-confirm').onclick=()=>{try{const res=JSON.parse(native.recurringDelete(btn.dataset.recurringDelete));if(!res.ok){notify(res.error||'删除失败');return}showRecurringSheet();notify('已删除周期账单')}catch(_){notify('删除失败，请重试')}};
 });
}
function showRecurringEditor(rule=null,prefill=null){
 const p=prefill||{},startAt=p.startAt||localTime(rule?.startAt||Date.now());
 const direction=p.direction||rule?.direction||'EXPENSE',cycle=p.cycle||rule?.cycle||'MONTHLY';
 const isTransfer=direction==='TRANSFER';
 const accountOptions=accounts.map(a=>`<option value="${escapeText(a.uid)}" ${a.uid===(p.accountUid||(rule?.accountUid||accounts.find(x=>x.isDefault)?.uid))?'selected':''}>${escapeText(a.name)}</option>`).join('');
 const toOptions=accounts.map(a=>`<option value="${escapeText(a.uid)}" ${a.uid===(p.toAccountUid||(rule?.toAccountUid||accounts.find(x=>x.isDefault&&x.uid!==rule?.accountUid)?.uid))?'selected':''}>${escapeText(a.name)}</option>`).join('');
 const cats=CategoryTree.list(isTransfer?'expense':(direction==='INCOME'?'income':'expense'));
 const catOptions=cats.map(c=>`<option value="${escapeText(c.name)}" ${c.name===(p.category||(rule?.category||cats[0]?.name))?'selected':''}>${escapeText(c.name)}</option>`).join('');
 const dirs=[['EXPENSE','支出'],['INCOME','收入'],['TRANSFER','转账']].map(([v,l])=>`<button type="button" data-recurring-direction="${v}" class="pref-seg-btn${direction===v?' active':''}" aria-pressed="${direction===v}">${l}</button>`).join('');
 const cycles=[['DAILY','每天'],['WEEKLY','每周'],['MONTHLY','每月'],['YEARLY','每年']].map(([v,l])=>`<button type="button" data-recurring-cycle="${v}" class="pref-seg-btn${cycle===v?' active':''}" aria-pressed="${cycle===v}">${l}</button>`).join('');
 showSheet(rule?'编辑周期账单':'新建周期账单',`<form id="recurring-form" class="recurring-form"><div class="pref-default-label"><b>收支类型</b></div><div class="pref-segment" role="group" aria-label="收支类型">${dirs}</div><div class="pref-default-label" style="margin-top:12px"><b>重复周期</b></div><div class="pref-segment" role="group" aria-label="重复周期">${cycles}</div><label>金额<input id="recurring-amount" inputmode="decimal" value="${escapeText(p.amount??(rule?money(rule.amount):''))}" placeholder="0" required/></label><label>商户 / 名称<input id="recurring-merchant" maxlength="120" value="${escapeText(p.merchant??(rule?.merchant||''))}" placeholder="例如房租、生活费"/></label><label id="recurring-category-field" ${isTransfer?'hidden':''}>分类<select id="recurring-category">${catOptions}</select></label><label id="recurring-from-field">${isTransfer?'转出账户':'账户'}<select id="recurring-account">${accountOptions}</select></label><label id="recurring-to-field" ${isTransfer?'':'hidden'}>转入账户<select id="recurring-to-account">${toOptions}</select></label><label>下次添加时间<button type="button" id="recurring-start-label" class="time-pick">${formatDateTimeLabel(startAt)}</button><input id="recurring-start" type="hidden" value="${escapeText(startAt)}"/></label><label>备注（可选）<input id="recurring-note" maxlength="500" value="${escapeText(p.note??(rule?.note||''))}"/></label><p id="recurring-error" role="alert" hidden></p><div class="sheet-actions"><button type="button" onclick="showRecurringSheet()">取消</button><button type="submit" class="primary">${rule?'保存修改':'创建'}</button></div></form>`);
 $('recurring-start-label').onclick=()=>openDateTimeWheel($('recurring-start').value,v=>{$('recurring-start').value=v;$('recurring-start-label').textContent=formatDateTimeLabel(v)},null,'下次添加时间');
 let dir=p.direction||rule?.direction||'EXPENSE',cyc=p.cycle||rule?.cycle||'MONTHLY';
 const sync=()=>{const transfer=dir==='TRANSFER';$('recurring-category-field').hidden=transfer;$('recurring-to-field').hidden=!transfer;$('recurring-from-field').firstChild.textContent=transfer?'转出账户':'账户';const cats2=CategoryTree.list(dir==='INCOME'?'income':'expense');$('recurring-category').innerHTML=cats2.map(c=>`<option value="${escapeText(c.name)}">${escapeText(c.name)}</option>`).join('')};
 document.querySelectorAll('#sheet [data-recurring-direction]').forEach(b=>b.onclick=()=>{dir=b.dataset.recurringDirection;document.querySelectorAll('#sheet [data-recurring-direction]').forEach(x=>{const on=x===b;x.classList.toggle('active',on);x.setAttribute('aria-pressed',String(on))});sync()});
 document.querySelectorAll('#sheet [data-recurring-cycle]').forEach(b=>b.onclick=()=>{cyc=b.dataset.recurringCycle;document.querySelectorAll('#sheet [data-recurring-cycle]').forEach(x=>{const on=x===b;x.classList.toggle('active',on);x.setAttribute('aria-pressed',String(on))})});
 $('recurring-form').onsubmit=e=>{
  e.preventDefault();
  const amount=$('recurring-amount').value.trim(),merchant=$('recurring-merchant').value.trim(),startAt=new Date($('recurring-start').value).getTime();
  if(!/^\d+(\.\d{1,2})?$/.test(amount)||Number(amount)<=0){const err=$('recurring-error');err.textContent='请输入大于 0 的金额';err.hidden=false;return}
  if(!merchant){const err=$('recurring-error');err.textContent='请输入商户或名称';err.hidden=false;return}
  if(!Number.isFinite(startAt)||startAt<=0){const err=$('recurring-error');err.textContent='请选择有效时间';err.hidden=false;return}
  try{
   const payload={uid:rule?.uid||null,direction:dir,cycle:cyc,amount,merchant,category:dir==='TRANSFER'?'转账':(dir==='INCOME'?$('recurring-category').value:($('recurring-category').value||'其他')),note:$('recurring-note').value,accountUid:$('recurring-account').value,toAccountUid:dir==='TRANSFER'?$('recurring-to-account').value:null,startAt,createdAt:rule?.createdAt||null};
   const res=JSON.parse(native.recurringSave(JSON.stringify(payload)));
   if(!res.ok){const err=$('recurring-error');err.textContent=res.error||'保存失败';err.hidden=false;return}
   showRecurringSheet();notify(rule?'周期账单已更新':'周期账单已创建');
  }catch(_){notify('保存失败，请重试')}
 };
}

function showChangeLog(){
 if(!native?.changeLog){notify('请在 Android 应用中查看最近改动');return}
 let result;try{result=JSON.parse(native.changeLog())}catch(_){notify('读取失败，请重试');return}
 if(!result.ok){notify(result.error||'读取失败');return}
 const items=(result.items||[]).slice().reverse();
 const rows=items.map(it=>{
  const summary=String(it.summary||''),cut=summary.indexOf('：'),action=cut>0?summary.slice(0,cut):(it.kind||'账单改动'),detail=cut>0?summary.slice(cut+1):summary,type=it.type||'edit';
  return `<div class="change-row tone-${escapeText(type)}"><span class="change-icon" aria-hidden="true"><i class="fa-solid ${changeActionIcon(it.kind,type)}"></i></span><div class="change-body"><div class="change-head"><b>${escapeText(action)}</b><small>${changeLogTime(it.at)}</small></div>${detail?`<p>${escapeText(detail)}</p>`:''}</div><button type="button" class="change-undo" data-change-undo="${it.id}" aria-label="撤销${escapeText(action)}"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i><span>撤销</span></button></div>`;
 }).join('');
 showSheet('最近改动',items.length?`<div class="change-meta"><span><i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i> 最近 ${items.length} 条</span><span>超出 30 条自动清理</span></div><div class="change-list">${rows}</div>`:`<div class="change-empty"><span class="change-empty-icon" aria-hidden="true"><i class="fa-solid fa-clock-rotate-left"></i></span><b>还没有账单改动</b><small>新增、修改或删除账单后会记录在这里</small></div>`);
 document.querySelectorAll('#sheet [data-change-undo]').forEach(btn=>btn.onclick=()=>{
  try{
   const res=JSON.parse(native.undoChange(Number(btn.dataset.changeUndo)));
   if(!res.ok){notify(res.error||'撤销失败');if($('sheet').open&&$('sheet-title').textContent==='最近改动')showChangeLog();return}
   refresh();if(page==='stats')drawStats();if(page==='assets')drawAssets();notify('已撤销该操作');if($('sheet').open&&$('sheet-title').textContent==='最近改动')showChangeLog();
  }catch(_){notify('撤销失败，请重试')}
 });
}
$('book-switch').onclick=showBooksSheet;
$('change-log-toggle').onclick=showChangeLog;

refresh();drawCategories();drawStats();drawAssets();RecordExperience.init();AccountExperience.init();
const summaryCard=document.querySelector('#ledger .balance');if(summaryCard){summaryCard.setAttribute('role','button');summaryCard.tabIndex=0;summaryCard.onclick=e=>{if(!e.target.closest('button')){lastControl=summaryCard;lastControlAt=Date.now();showTrendDetails()}};summaryCard.onkeydown=e=>{if((e.key==='Enter'||e.key===' ')&&e.target===summaryCard){e.preventDefault();lastControl=summaryCard;lastControlAt=Date.now();showTrendDetails()}}}

function saveAndCloseEditor(){
 if(!draft){cancelEditor(true);return}
 if(working){notify('正在识别，请稍候');return}
 if(draft.id&&!editorDirty()){cancelEditor(true);return}
 if(!draft.id&&!/\d/.test(String($('amount').value||''))){cancelEditor(true);return}
 submitDraft();
}
function saveAndCloseManual(){
 const total=manualTotal();
 if(total!==null&&total>0){saveManual(false);return}
 closeManual();
}
$('record-shade').onclick=()=>saveAndCloseEditor();

BillLabels.bind();


/* --------------------------------------------------------------------------
   触感反馈：把按钮/开关/底部导航点击交给原生 performHapticFeedback
   -------------------------------------------------------------------------- */
function haptic(kind){
 if(window.QizhangPrefs&&window.QizhangPrefs.haptics===false)return;
 try{if(window.LedgerNative&&window.LedgerNative.haptic)window.LedgerNative.haptic(kind||'tap')}catch(_){}
}
document.addEventListener('click',event=>{
 if(event.defaultPrevented||event.detail===0)return;
 const raw=event.target;
 const target=raw&&raw.closest?raw.closest('button,[role="switch"],[role="button"],.sheet-row'):null;
 if(!target||target.disabled)return;
 const cls=target.classList;
 const kind=cls.contains('nav-item')?'nav'
  :(cls.contains('primary')||cls.contains('reference-primary')||cls.contains('entry-save')||cls.contains('save-button'))?'confirm'
  :(cls.contains('switch')||target.getAttribute('role')==='switch')?'switch':'tap';
 haptic(kind);
},true);
