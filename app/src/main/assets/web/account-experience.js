/* Account presentation. Native storage owns every balance, preference and transfer. */
const AccountExperience=(()=>{
 let detail=null;
 const icon=(name)=>`<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;
 const parse=value=>{const result=JSON.parse(value);if(!result.ok)throw Error(result.error||'操作失败，请重试');return result};
 const find=uid=>accounts.find(a=>a.uid===uid);
 const symbol=a=>`<span class="account-app-symbol">${accountSymbol(a||{kind:'custom'})}</span>`;
 const fmt=cents=>assetsHidden?'****':cents<0?signedMoney(Math.abs(cents)):'¥ '+money(cents);
 const preferred=a=>!!(a.isDefault||a.isWechatDefault||a.isAlipayDefault);
 const orderedAccounts=()=>[...accounts].sort((a,b)=>Number(preferred(b))-Number(preferred(a)));

 function assets(){
  const pref=window.QizhangPrefs||{},masked=!!pref.maskAssets,hideZero=!!pref.hideZero,mask=value=>masked?'****':value;
  const included=accounts.filter(a=>a.includedInAssets!==false),total=type=>included.filter(a=>a.type===type).reduce((s,a)=>s+a.amountCents,0);
  $('net-amount').innerHTML=assetsHidden||masked?'****':`${total('ASSET')<total('LIABILITY')?'− ':''}<small>¥</small>${money(Math.abs(total('ASSET')-total('LIABILITY')))}`;
  $('asset-summary').innerHTML=`<div>总资产<b>${mask(fmt(total('ASSET')))}</b></div><div>总负债<b>${mask(fmt(total('LIABILITY')))}</b></div>`;
  $('account-count').textContent=`共 ${accounts.length} 个账户`;
  $('account-preferences').innerHTML='<h2 class="sr-only" id="account-preferences-title">默认记账扣款偏好</h2><div class="preference-controls" role="group" aria-labelledby="account-preferences-title">'+[['common','通用','wallet','isDefault'],['wechat','微信','','isWechatDefault'],['alipay','支付宝','','isAlipayDefault']].map(([channel,label,glyph,flag])=>{
   const account=accounts.find(a=>a[flag]);return `<button type="button" data-preference="${channel}" aria-label="${label}默认扣款，当前${escapeText(account?.name||(channel==='common'?'未设置':'跟随通用'))}，点击设置"><span class="preference-surface">${channel==='common'?icon(glyph):symbol({kind:channel})}<span>默认扣款</span>${icon('chevron-down')}</span></button>`;
  }).join('')+'</div>';
  $('account-preferences').querySelectorAll('[data-preference]').forEach(b=>b.onclick=()=>choosePreference(b.dataset.preference));
  const listedAccounts=orderedAccounts().filter(a=>!hideZero||a.amountCents!==0);
  const emptyAccounts=hideZero&&accounts.length?'<div class="empty-state">零余额账户已隐藏<br>可在「我的 → 显示与偏好」中关闭</div>':'<div class="empty-state">还没有账户<br>添加常用账户，让收支各有所属</div>';
  $('accounts').innerHTML=listedAccounts.map(a=>`<button type="button" class="reference-account-row" data-account="${a.id}" aria-label="查看账户 ${escapeText(a.name)}">${symbol(a)}<span class="account-identity"><b>${escapeText(a.name)}</b>${accountDefaultRoles(a).length?`<small>${escapeText(accountDefaultRoles(a).join(' · '))}</small>`:a.type==='LIABILITY'?'<small>信用账户 · 负债</small>':a.includedInAssets===false?'<small>不计入总资产</small>':''}</span><strong>${mask(fmt(a.amountCents))}</strong>${icon('chevron-right')}</button>`).join('')||emptyAccounts;
  $('accounts').querySelectorAll('[data-account]').forEach(b=>b.onclick=()=>open(Number(b.dataset.account)));
  $('hide-assets').setAttribute('aria-label',assetsHidden?'显示资产':'隐藏资产');$('hide-assets').setAttribute('aria-pressed',String(assetsHidden));$('hide-assets').innerHTML=icon(assetsHidden?'eye-slash':'eye');
  if(detail&&page==='account-detail')renderDetail(false);
 }
 function choose(title,current,onChoose,allowNone=true,noneLabel='不关联账户'){
  showSheet(title,`${allowNone?`<button class="account-choice" data-account-uid="">${icon('ban')}<span>${noneLabel}</span>${!current?icon('check'):''}</button>`:''}<div class="account-picker">${orderedAccounts().map(a=>`<button class="account-choice ${a.uid===current?'selected':''}" data-account-uid="${a.uid}" aria-label="${escapeText(a.name)}，余额${money(a.amountCents)}">${symbol(a)}<span><b>${escapeText(a.name)}</b><small>${fmt(a.amountCents)}</small></span>${a.uid===current?icon('check'):''}</button>`).join('')||'<p class="sheet-copy">请先在资产页添加账户。</p>'}</div>`);
  $('sheet').classList.add('account-picker-sheet');
  UiScroll.mount(document.querySelector('.account-picker'),5);
  $('sheet-content').querySelectorAll('[data-account-uid]').forEach(b=>b.onclick=()=>{try{onChoose(b.dataset.accountUid||null);closeSheet();}catch(error){notify(error.message)}});
 }
 function choosePreference(channel){
  const key={common:'isDefault',wechat:'isWechatDefault',alipay:'isAlipayDefault'}[channel];
  choose(`${{common:'通用',wechat:'微信',alipay:'支付宝'}[channel]}默认账户`,accounts.find(a=>a[key])?.uid,uid=>{
   if(!native)throw Error('请在 Android 应用中设置账户');parse(native.setAccountPreference(channel,uid||''));refresh();assets();
  },channel!=='common','跟随通用默认');
 }
 let libraryDraft=null;
 const libraryGroups=new Set(['ewallet']);
 const CHIP_DEFS=[['savings','储蓄卡'],['ewallet','电子钱包'],['cash','现金'],['lend','借出'],['credit','信用卡'],['borrow','借入']];
 function libraryItems(){
  return [
   {id:'ewallet',title:'电子账户',search:false,items:[{kind:'wechat',label:'微信支付'},{kind:'alipay',label:'支付宝'},{kind:'unionpay',label:'云闪付'},{kind:'jdpay',label:'京东支付'},{kind:'meituan',label:'美团支付'},{kind:'douyin',label:'抖音支付'},{kind:'applepay',label:'Apple Pay'},{kind:'googlepay',label:'Google Pay'},{kind:'paypal',label:'PayPal'}]},
   {id:'bank',title:'银行卡',search:true,items:bankOptions.map(b=>({kind:b.kind,label:b.label}))},
   {id:'cash',title:'现金与其他',search:false,items:[{kind:'cash',label:'现金'},{kind:'mealcard',label:'饭卡'},{kind:'transit',label:'交通卡'},{kind:'stored',label:'储值卡'}]}
  ];
 }
 function libraryRow(item){
  return `<button type="button" class="acct-inst-row" data-lib-kind="${escapeText(item.kind)}" data-lib-label="${escapeText(item.label)}"><span class="acct-logo">${accountSymbol(item.kind)}</span><span class="acct-inst-name">${escapeText(item.label)}</span><i class="fa-solid fa-chevron-right acct-chev" aria-hidden="true"></i></button>`;
 }
 function openLibrary(){
  const groups=libraryItems();
  $('sheet').classList.remove('account-editor-sheet');
  showSheet('',`<div class="acct-lib">
   <div class="acct-lib-nav"><button type="button" class="acct-icon-btn" id="acct-lib-back" aria-label="返回"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><button type="button" class="acct-pill-btn" id="acct-lib-custom">＋ 自定义</button></div>
   <div class="acct-lib-body">
    <button type="button" class="acct-lib-card acct-upload-row" id="acct-lib-upload"><span class="acct-badge soft"><i class="fa-solid fa-plus" aria-hidden="true"></i></span><span class="acct-row-main"><b>上传本地图片</b><small>支持 PNG、JPG 与 SVG 矢量图</small></span><i class="fa-solid fa-chevron-right acct-chev" aria-hidden="true"></i></button>
    ${groups.map(g=>{const open=libraryGroups.has(g.id);return `<div class="acct-lib-group${open?' open':''}" data-lib-group="${g.id}"><button type="button" class="acct-lib-card acct-group-head" data-lib-toggle="${g.id}" aria-expanded="${open}"><b>${g.title}</b><span class="acct-count">${g.items.length}</span><i class="fa-solid fa-chevron-${open?'up':'down'} acct-chev" aria-hidden="true"></i></button><div class="acct-group-list" data-lib-list="${g.id}"${open?'':' hidden'}>${g.search?'<label class="acct-bank-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="acct-bank-search" maxlength="20" placeholder="搜索银行名称" autocomplete="off" aria-label="搜索银行名称" type="search"/></label>':''}<div class="acct-group-rows" data-lib-rows="${g.id}">${g.items.map(libraryRow).join('')}</div></div></div>`}).join('')}
    <p class="acct-lib-hint">图形来自公开品牌素材；未收录的机构将显示通用图标。</p>
   </div>
  </div>`);
  $('sheet').classList.add('account-library-sheet');
  $('sheet-content').scrollTop=0;
  $('acct-lib-back').onclick=()=>{if(libraryDraft){const d=libraryDraft;libraryDraft=null;edit(0,{kind:d.pickKind,label:d.label||''},true,d)}else closeSheet()};
  $('acct-lib-upload').onclick=()=>pickAccountIcon('library');
  $('acct-lib-custom').onclick=()=>{const d=libraryDraft;libraryDraft=null;edit(0,{kind:d&&d.pickKind?d.pickKind:'custom',label:''},true,d)};
  document.querySelectorAll('[data-lib-toggle]').forEach(btn=>btn.onclick=()=>{
   const id=btn.dataset.libToggle,open=!libraryGroups.has(id);
   if(open)libraryGroups.add(id);else libraryGroups.delete(id);
   const list=document.querySelector(`[data-lib-list="${id}"]`),chev=btn.querySelector('i.acct-chev');
   if(list)list.hidden=!open;btn.setAttribute('aria-expanded',String(open));btn.classList.toggle('open',open);
   if(chev)chev.className=`fa-solid fa-chevron-${open?'up':'down'} acct-chev`;
  });
  const search=$('acct-bank-search');
  if(search)search.oninput=()=>{
   const q=search.value.trim().toLowerCase();
   document.querySelectorAll('[data-lib-rows="bank"] .acct-inst-row').forEach(row=>{row.hidden=!!q&&!row.dataset.libLabel.toLowerCase().includes(q)});
  };
  document.querySelectorAll('.acct-inst-row').forEach(row=>row.onclick=()=>{
   const d=libraryDraft;libraryDraft=null;if(d)d.icon='';
   const t=(row.dataset.libKind==='bank_visa'||row.dataset.libKind==='bank_mastercard')?'LIABILITY':'ASSET';
   edit(0,{kind:row.dataset.libKind,label:row.dataset.libLabel,type:t},true,d);
  });
 }
 let editingIcon='',iconTarget='form',refreshEditorPreview=null;
 function iconInput(){
  let input=$('account-icon-input');
  if(!input){input=document.createElement('input');input.type='file';input.id='account-icon-input';input.accept='image/png,image/jpeg,image/webp,image/svg+xml';input.hidden=true;input.style.display='none';document.body.appendChild(input);input.addEventListener('change',onIconFile)}
  return input;
 }
 function pickAccountIcon(target){iconTarget=target;const input=iconInput();input.value='';input.click()}
 function readIconFile(file){
  return new Promise((resolve,reject)=>{
   if(!file||!(/^image\//.test(file.type||'')||/\.(png|jpe?g|webp|svg)$/i.test(file.name||''))){reject(new Error('请选择图片文件'));return}
   if(file.size>8*1024*1024){reject(new Error('图片过大，请选择 8 MB 以内的图片'));return}
   const url=URL.createObjectURL(file),img=new Image();
   img.onload=()=>{try{
    const sw=img.naturalWidth||img.width||1,sh=img.naturalHeight||img.height||1,scale=Math.min(1,256/Math.max(sw,sh));
    const w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale));
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,w,h);
    URL.revokeObjectURL(url);resolve(canvas.toDataURL('image/png'));
   }catch(_){URL.revokeObjectURL(url);reject(new Error('图片处理失败，请换一张图片'))}};
   img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('无法读取所选图片'))};
   img.src=url;
  });
 }
 async function onIconFile(){
  const input=$('account-icon-input'),file=input&&input.files&&input.files[0];if(!file)return;
  try{
   if(!native?.saveAccountIcon)throw new Error('请在 Android 应用中选择图片');
   const dataUrl=await readIconFile(file);
   const result=parse(native.saveAccountIcon(dataUrl));
   const url=result.url;
   if(iconTarget==='library'){libraryDraft=null;edit(0,{kind:'custom',label:'',type:'ASSET',icon:url},true,null)}
   else{
    editingIcon=url;
    const hint=document.querySelector('#acct-upload-icon small');if(hint)hint.textContent='已选择本地图片，点击可更换';
    if(refreshEditorPreview)refreshEditorPreview();
   }
   notify('图片已选择，保存后生效');
  }catch(error){notify(error.message||'图片处理失败')}
  finally{input.value=''}
 }
 function formSnapshot(){
  const hidden=$('account-kind').value;
  return {pickKind:hidden==='bank'?$('account-bank').value:hidden,label:'',type:$('account-type').value,name:$('account-name').value,description:$('account-description').value,amount:$('account-amount').value,included:$('account-included').value==='1',icon:editingIcon};
 }
 function edit(id=0,prefill=null,fromLibrary=false,draft=null){
  const existing=id?accounts.find(a=>a.id===id):null;
  if(!existing&&!draft&&!prefill)libraryDraft=null;
  let a=existing||{id:0,name:'',description:'',amountCents:0,type:'ASSET',kind:(prefill&&prefill.kind)||'custom',includedInAssets:true};
  if(!existing&&prefill){
   a={...a,kind:prefill.kind||'custom',name:'',description:'',type:prefill.type||'ASSET',includedInAssets:true};
   if(draft){a.name=draft.name||'';a.description=draft.description||'';a.type=draft.type||'ASSET';a.includedInAssets=draft.included!==false}
   if(!a.name&&prefill.label&&prefill.kind!=='cash'&&prefill.kind!=='custom')a.name=prefill.label;
   if(!a.name&&prefill.kind==='cash')a.name='现金';
  }
  editingIcon=existing?(existing.icon||''):((prefill&&prefill.icon)||(draft&&draft.icon)||'');
  const amountInit=existing?String(existing.amountCents/100):(draft&&draft.amount!==undefined?draft.amount:'0');
  const descInit=existing?existing.description:((draft&&draft.description)||'');
  const nameLimit=20;
  const bank=!!accountBank(a.kind)||a.kind==='bank';
  $('sheet').classList.remove('account-library-sheet','account-editor-sheet');
  showSheet(id?'修改资金账户':'新建资金账户',`<form id="account-form" class="reference-account-form plugin-account-form" novalidate>
   <div class="acct-nav"><button type="button" class="acct-icon-btn" id="acct-form-back" aria-label="返回"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><b class="acct-nav-title">${id?'修改资金账户':'新建资金账户'}</b><button type="submit" class="acct-pill-btn" id="save-account">保存</button></div>
   <div class="acct-form-body">
    <div class="account-preview"><span class="account-preview-avatar" id="account-preview-avatar">${symbol({kind:bank?'bank':a.kind})}</span><span class="account-preview-name" id="account-preview-name">${escapeText(a.name||'未命名账户')}</span></div>
    <div class="account-form-card">
     <label class="account-field-row" for="account-name"><span class="account-field-label">名称</span><input id="account-name" maxlength="40" value="${escapeText(a.name)}" placeholder="例如：招商银行、饭卡" aria-describedby="account-name-count account-name-error"/><span id="account-name-count" class="account-name-count" aria-live="polite"></span></label>
     <label class="account-field-row" for="account-description"><span class="account-field-label">备注</span><input id="account-description" maxlength="80" value="${escapeText(descInit)}" placeholder="尾号或完整卡号，如 2233 0006 0707 0123"/></label>
     <label class="account-field-row account-balance-field" for="account-amount"><span class="account-field-label">当前余额</span><input id="account-amount" aria-label="当前账户余额" inputmode="decimal" type="text" maxlength="15" value="${escapeText(String(amountInit))}" placeholder="0" aria-describedby="account-amount-error"/></label>
    </div>
    <input id="account-kind" type="hidden" value="${bank?'bank':escapeText(a.kind)}"/>
    <input id="account-included" type="hidden" value="${a.includedInAssets!==false?'1':'0'}"/>
    <div id="account-bank-field" class="account-bank-fields" hidden><select id="account-bank">${bankOptions.map(b=>`<option value="${escapeText(b.kind)}">${escapeText(b.label)}</option>`).join('')}<option value="bank">其他银行</option></select><select id="account-type"><option value="ASSET">储蓄卡</option><option value="LIABILITY">信用卡</option></select></div>
    <p id="account-name-error" role="alert" class="account-field-error" hidden></p>
    <p id="account-amount-error" role="alert" class="account-field-error" hidden></p>
    <div class="account-section-label">账户类型</div>
    <div class="account-type-chips" id="account-type-chips" role="group" aria-label="账户类型"></div>
    <div class="account-section-label">图标</div>
    <div class="acct-icon-panel">
     <button type="button" class="acct-icon-row" id="acct-pick-icon"><span class="acct-badge soft"><i class="fa-solid fa-building-columns" aria-hidden="true"></i></span><span class="acct-row-main"><b>从图标库选择</b><small>银行、电子钱包、现金等 ${bankOptions.length+3} 个图标</small></span><i class="fa-solid fa-chevron-right acct-chev" aria-hidden="true"></i></button>
     <button type="button" class="acct-icon-row" id="acct-upload-icon"><span class="acct-badge well"><i class="fa-solid fa-plus" aria-hidden="true"></i></span><span class="acct-row-main"><b>上传本地图片</b><small>支持 PNG、JPG 与 SVG 矢量图</small></span><i class="fa-solid fa-chevron-right acct-chev" aria-hidden="true"></i></button>
    </div>
   </div>
  </form>`);
  $('sheet').classList.add('account-editor-sheet');
  $('sheet-content').scrollTop=0;
  const bankSel=bank?(a.kind==='bank'||accountBank(a.kind)?a.kind:'bank'):(bankOptions[0]?.kind||'bank');
  $('account-bank').value=bankSel;$('account-type').value=a.type==='LIABILITY'?'LIABILITY':'ASSET';
  function autoName(kind){if(kind==='bank')return accountBank($('account-bank').value)?.label||'银行卡';return ({wechat:'微信支付',alipay:'支付宝',unionpay:'云闪付',jdpay:'京东支付',meituan:'美团支付',douyin:'抖音支付',applepay:'Apple Pay',googlepay:'Google Pay',paypal:'PayPal',cash:'现金',mealcard:'饭卡',transit:'交通卡',stored:'储值卡',custom:'其他账户'}[kind]||'其他账户')}
  let lastName=autoName($('account-kind').value);
  function syncPreview(){
   const hidden=$('account-kind').value,shown=hidden==='bank'?($('account-bank').value||'bank'):hidden;
   const avatar=$('account-preview-avatar'),nameEl=$('account-preview-name');
   if(avatar)avatar.innerHTML=accountSymbol(editingIcon?{kind:shown,icon:editingIcon}:shown);
   if(nameEl)nameEl.textContent=$('account-name').value.trim()||'未命名账户';
  }
  function renderChips(){
   const kind=$('account-kind').value,type=$('account-type').value,isBank=kind==='bank';
   const isWallet=['wechat','alipay','unionpay','jdpay','meituan','douyin','applepay','googlepay','paypal','mealcard','transit','stored'].includes(kind);
   const state={
    savings:{enabled:isBank,on:isBank&&type==='ASSET'},
    ewallet:{enabled:isWallet,on:isWallet},
    cash:{enabled:kind==='cash'||kind==='custom',on:kind==='cash'||kind==='custom'},
    lend:{enabled:false,on:false},
    credit:{enabled:isBank,on:isBank&&type==='LIABILITY'},
    borrow:{enabled:false,on:false}
   };
   const box=$('account-type-chips');if(!box)return;
   box.innerHTML=CHIP_DEFS.map(([id,label])=>{const s=state[id];return `<button type="button" class="acct-chip${s.on?' on':''}" data-chip="${id}" aria-pressed="${s.on}"${s.enabled?'':' disabled'}>${label}</button>`}).join('');
   box.querySelectorAll('.acct-chip').forEach(btn=>btn.onclick=()=>{
    const id=btn.dataset.chip;if(id==='savings')$('account-type').value='ASSET';else if(id==='credit')$('account-type').value='LIABILITY';else return;
    renderChips();
   });
  }
  function updateKind(){
   const kind=$('account-kind').value,name=autoName(kind);
   if(!$('account-name').value.trim()||$('account-name').value===lastName)$('account-name').value=name;lastName=name;
   updateNameCount();renderChips();syncPreview();
  }
  $('account-bank').onchange=()=>{if($('account-kind').value==='bank')updateKind()};
  $('account-kind').onchange=updateKind;
  $('acct-form-back').onclick=()=>{if(fromLibrary){libraryDraft=formSnapshot();openLibrary()}else closeSheet()};
  $('acct-pick-icon').onclick=()=>{libraryDraft=formSnapshot();openLibrary()};
  $('acct-upload-icon').onclick=()=>pickAccountIcon('form');
  refreshEditorPreview=syncPreview;
  if(editingIcon){const iconHint=document.querySelector('#acct-upload-icon small');if(iconHint)iconHint.textContent='已选择本地图片，点击可更换'}
  renderChips();syncPreview();
  $('sheet-content').querySelectorAll('[data-account-kind]').forEach(b=>b.onclick=()=>{$('account-kind').value=b.dataset.accountKind;updateKind()});
  const validate=()=>{const v=$('account-amount').value.trim(),error=!v?'请输入余额，可填 0':!/^-?\d+(\.\d{1,2})?$/.test(v)?'请输入有效余额，最多两位小数':Math.abs(Number(v))>999999999.99?'账户余额过大':'';$('account-amount-error').textContent=error;$('account-amount-error').hidden=!error;$('account-amount').setAttribute('aria-invalid',String(!!error));return !error};
  const nameError=message=>{const input=$('account-name');$('account-name-error').textContent=message;$('account-name-error').hidden=!message;input.setAttribute('aria-invalid',String(!!message));return !message};
  const nameTooLong=()=>Array.from($('account-name').value.trim()).length>nameLimit && !(id&&$('account-name').value===a.name);
  function updateNameCount(){const value=$('account-name').value.trim(),count=Array.from(value).length;$('account-name-count').textContent=`${count}/${nameLimit}${count>nameLimit&&!nameTooLong()?' · 原名称可保留':''}`;$('account-name-count').classList.toggle('over-limit',nameTooLong())}
  const validateName=()=>nameError(!$('account-name').value.trim()?'请输入账户名称':nameTooLong()?'账户名称最多 20 个字符':'');
  $('account-name').onblur=validateName;$('account-name').oninput=()=>{updateNameCount();syncPreview();if(nameTooLong()||$('account-name').getAttribute('aria-invalid')==='true')validateName()};updateNameCount();syncPreview();
  $('account-amount').onblur=validate;
  $('account-form').onsubmit=e=>{e.preventDefault();if(!validateName()){$('account-name').focus();return}if(!validate()){$('account-amount').focus();return}try{
   const kind=$('account-kind').value;parse(native.saveAccount(JSON.stringify({id:a.id,name:$('account-name').value,kind:kind==='bank'?$('account-bank').value:kind,type:kind==='bank'?$('account-type').value:id?a.type:'ASSET',amount:$('account-amount').value,description:$('account-description').value,includedInAssets:$('account-included').value==='1',icon:editingIcon||''})));
   libraryDraft=null;closeSheet();refresh();assets();if(id&&detail)renderDetail();notify('账户已保存');
  }catch(error){if(['账户名称已存在，请使用其他名称','账户名称最多 20 个字符'].includes(error.message)){nameError(error.message);$('account-name').focus()}else notify(error.message||'保存失败，内容已保留')}};
 }
 function open(id){
  const a=accounts.find(a=>a.id===id);if(!a){notify('账户已不存在');return}
  detail={uid:a.uid,month:localMonth(Date.now()),filter:'all',offset:0,rows:[]};go('account-detail');renderDetail();remember();
 }
 function renderDetail(reload=true,append=false){
  if(!detail)return;const a=find(detail.uid);if(!a){detail=null;go('assets');return}
  if(reload){if(!append)detail.offset=0;try{const result=parse(native.accountDetails(a.uid,detail.month,detail.filter,detail.offset));detail.rows=append?[...detail.rows,...result.rows]:result.rows;detail.hasMore=result.hasMore;detail.nextOffset=result.nextOffset;detail.expense=result.expenseCents;detail.income=result.incomeCents;detail.error=''}catch(error){detail.error=error.message}}
  $('account-detail').innerHTML=`<header class="account-detail-header"><button aria-label="返回我的资产" id="account-back">${icon('chevron-left')}<span>我的资产</span></button><h1>${escapeText(a.name)}</h1><button aria-label="账户操作" id="account-overflow">${icon('ellipsis')}</button></header>
   <section class="account-detail-balance"><div class="account-detail-identity">${symbol(a)}<span class="account-detail-name"><b>${escapeText(a.name)}</b><span class="account-detail-tags">${[accountBank(a.kind)||a.kind==='bank'?(a.type==='LIABILITY'?'信用卡':'储蓄卡'):({wechat:'微信账户',alipay:'支付宝账户',cash:'现金账户'}[a.kind]||(a.type==='LIABILITY'?'负债账户':'资产账户')),...accountDefaultRoles(a),...(a.includedInAssets===false?['不计入总资产']:[])].map(label=>`<span>${escapeText(label)}</span>`).join('')}</span></span></div><div class="account-detail-actions"><button id="account-add-bill" class="reference-primary">+ 记一笔</button><button id="account-calibrate">校准余额</button></div><div class="account-balance-line"><div><strong>${fmt(a.amountCents)}</strong><p>${a.type==='LIABILITY'?'当前账户待还金额':'当前账户可用余额'}</p></div></div><div class="account-month-totals"><div>本月支出<b>¥ ${money(detail.expense)}</b></div><div>本月收入<b>¥ ${money(detail.income)}</b></div></div></section>
   <div class="account-detail-toolbar"><button id="account-month">${detail.month.replace('-','年')}月 ${icon('chevron-down')}</button><div role="group" aria-label="账户明细筛选">${[['all','全部'],['expense','支出'],['income','收入'],['transfer','转账']].map(([value,label])=>`<button data-account-filter="${value}" class="${detail.filter===value?'active':''}" aria-pressed="${detail.filter===value}">${label}</button>`).join('')}</div></div>
   <div id="account-detail-rows">${detail.error?`<p class="empty-state" role="alert">${escapeText(detail.error)}<button id="account-retry">重新加载</button></p>`:detailRows()}</div>${detail.hasMore?'<button class="load-more-records" id="account-more">加载更多</button>':''}
   <footer class="account-detail-footer"><button class="reference-primary" id="account-add-expense">${icon('pen')} 为此账户记一笔支出</button></footer>`;
  $('account-back').onclick=()=>go('assets');$('account-overflow').onclick=overflow;$('account-calibrate').onclick=()=>edit(a.id);
  $('account-add-bill').onclick=$('account-add-expense').onclick=()=>{beginManual();RecordExperience.setManualAccount(a.uid);};
  $('account-month').onclick=()=>{showSheet('选择账户月份',`<input id="account-month-picker" class="month-input" type="month" min="2000-01" max="2100-12" value="${detail.month}"/><div class="sheet-actions"><button onclick="closeSheet()">取消</button><button id="account-month-apply" class="primary">确定</button></div>`);$('sheet').classList.add('native-picker-sheet');$('account-month-apply').onclick=()=>{const v=$('account-month-picker').value;if(!$('account-month-picker').checkValidity()||!v)return;detail.month=v;detail.offset=0;renderDetail();closeSheet();remember()}};
  $('account-detail').querySelectorAll('[data-account-filter]').forEach(b=>b.onclick=()=>{detail.filter=b.dataset.accountFilter;detail.offset=0;renderDetail();remember()});
  $('account-detail').querySelectorAll('[data-account-record]').forEach(b=>b.onclick=()=>openRecord(Number(b.dataset.accountRecord)));
  $('account-detail').querySelectorAll('[data-transfer-uid]').forEach(b=>b.onclick=()=>transfer(b.dataset.transferUid));
  if($('account-more'))$('account-more').onclick=()=>{detail.offset=detail.nextOffset;renderDetail(true,true);remember()};if($('account-retry'))$('account-retry').onclick=()=>renderDetail();
 }
 function detailRows(){let day='';return detail.rows.map(r=>{const date=localTime(r.occurredAt),key=date.slice(0,10),heading=key===day?'':`<h2 class="account-day">${key.replace(/-/g,'/')}</h2>`;day=key;const transfer=r.kind==='transfer',income=transfer?r.direction==='IN':r.direction==='INCOME',name=transfer?(income?'从 '+r.fromName+' 转入':'转至 '+r.toName):r.merchant;return heading+`<button class="account-detail-row" ${transfer?`data-transfer-uid="${r.uid}"`:`data-account-record="${r.id}"`}>${transfer?`<span class="category-icon">${icon('right-left')}</span>`:ledgerIcon(r)}<span><b>${escapeText(name)}</b><small>${date.slice(11)} · ${escapeText(r.category)}${r.requiresReimbursement?' · 待报销':''}</small></span><strong class="${income?'income':''}">${signedMoney(r.amountCents,income)}</strong></button>`}).join('')||'<div class="empty-state">这个月还没有相关明细</div>'}
 function overflow(){const a=find(detail.uid);showSheet('账户操作',`<button class="sheet-row" id="account-edit-action">编辑账户 ${icon('pen')}</button><button class="sheet-row" id="account-transfer-action">账户间转账 ${icon('right-left')}</button><button class="sheet-row danger" id="account-delete-action">删除账户 ${icon('trash-can')}</button>`);$('account-edit-action').onclick=()=>edit(a.id);$('account-transfer-action').onclick=()=>transfer();$('account-delete-action').onclick=()=>{showSheet('删除这个账户？','<p class="sheet-copy">已有账单会保留；存在转账记录时，请先处理相关转账。</p><div class="sheet-actions"><button onclick="closeSheet()">取消</button><button class="primary" id="account-delete-confirm">删除账户</button></div>');$('account-delete-confirm').onclick=()=>{try{parse(native.deleteAccount(a.id));detail=null;closeSheet();refresh();go('assets');notify('账户已删除')}catch(e){notify(e.message)}}}}
 function transfer(uid=''){
  const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=[...bytes].map(n=>n.toString(16).padStart(2,'0')).join(''),commandUid=uid||`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  let saving=false;
  let value=null;try{if(uid)value=parse(native.transferDetails(uid)).transfer}catch(e){notify(e.message);return}
  const options=selected=>accounts.map(a=>`<option value="${a.uid}" ${a.uid===selected?'selected':''}>${escapeText(a.name)}</option>`).join('');
  const from=value?.fromUid||detail?.uid||accounts[0]?.uid,to=value?.toUid||accounts.find(a=>a.uid!==from)?.uid;
  showSheet(uid?'转账详情':'账户间转账',`<form id="transfer-form" class="transfer-form"><p class="sheet-copy">同步更新两个账户余额，不计入收入和支出。</p><label>转出账户<select id="transfer-from">${options(from)}</select></label><label>转入账户<select id="transfer-to">${options(to)}</select></label><label>转账金额<input id="transfer-amount" inputmode="decimal" value="${value?value.amountCents/100:''}" placeholder="0" required/></label><label>交易时间<input type="datetime-local" id="transfer-time" value="${localTime(value?.occurredAt||Date.now())}" required/></label><label>备注<input id="transfer-note" maxlength="500" value="${escapeText(value?.note||'')}"/></label><p id="transfer-error" role="alert" hidden></p><div class="sheet-actions">${uid?'<button type="button" id="transfer-delete">删除转账</button>':'<button type="button" onclick="closeSheet()">取消</button>'}<button class="primary" type="submit">保存转账</button></div></form>`);
  $('transfer-form').onsubmit=e=>{e.preventDefault();if(saving)return;saving=true;try{parse(native.saveTransfer(JSON.stringify({uid:commandUid,fromUid:$('transfer-from').value,toUid:$('transfer-to').value,amount:$('transfer-amount').value,occurredAt:new Date($('transfer-time').value).getTime(),note:$('transfer-note').value})));closeSheet();refresh();if(detail){detail.offset=0;renderDetail()}notify('转账已保存')}catch(error){saving=false;$('transfer-error').textContent=error.message;$('transfer-error').hidden=false}};
  if(uid)$('transfer-delete').onclick=()=>{showSheet('删除这笔转账？','<p class="sheet-copy">删除后将同时撤回两个账户的余额变动。</p><div class="sheet-actions"><button onclick="closeSheet()">取消</button><button class="primary" id="transfer-delete-confirm">删除转账</button></div>');$('transfer-delete-confirm').onclick=()=>{try{parse(native.deleteTransfer(uid));closeSheet();refresh();if(detail){detail.offset=0;renderDetail()}notify('转账已删除')}catch(e){notify(e.message)}}};
 }
 function state(){return detail?{uid:detail.uid,month:detail.month,filter:detail.filter}:null}
 function restore(value){if(!value||!find(value.uid))return;detail={uid:value.uid,month:/^\d{4}-\d{2}$/.test(value.month)?value.month:localMonth(Date.now()),filter:['all','expense','income','transfer'].includes(value.filter)?value.filter:'all',rows:[],offset:0};renderDetail()}
 function init(){$('add-account').innerHTML=icon('plus')+'<span>添加账户</span>';assets()}
 return {assets,edit,pick:openLibrary,open,choose,symbol,parse,init,state,restore,renderDetail};
})();
