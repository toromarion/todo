import {openDatabase,readTasks,readTemplates,addTask,updateTask,deleteTask,addTemplate,updateTemplate,deleteTemplate,setTaskCompleted,readDraft,saveDraft,readDisplayOrder,saveDisplayOrder,importRecords} from './db.js';
import {createTask,createTemplate,normalizeTask,orderTasks,orderTemplates,insertTaskOrder,mergeVisibleOrder,localDateValue,dueLabel} from './task-model.js';

const $=selector=>document.querySelector(selector);
const taskDialog=$('#task-dialog'),taskForm=$('#task-form'),templateDialog=$('#template-dialog'),templateForm=$('#template-form'),list=$('#task-list');
let tasks=[],templates=[],displayOrder={todo:[],shopping:[],templates:[]},expanded=new Set(),ready=false,saving=false,draftQueue=Promise.resolve(),toastTimer,offlineReady=false;
const SNAPSHOT_KEY='todo-fast-start-v1';
let formState={mode:'create',item:null,returnView:'todo',list:'todo'},actionTarget=null;
const pending=new Set();
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('hibi-todo-changes'):null;
const views=new Set(['todo','shopping','done','templates']);
const view=()=>{const name=location.hash.replace('#','');return views.has(name)?name:'todo';};
const svg=paths=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const calendar=svg('<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4m8-4v4M4 11h16"/>');
const chevron=svg('<path d="m7 10 5 5 5-5"/>');

function loadSnapshot(){
  try{const value=JSON.parse(localStorage.getItem(SNAPSHOT_KEY));return value&&Array.isArray(value.tasks)&&Array.isArray(value.templates)?value:null;}catch{return null;}
}
function saveSnapshot(){
  try{localStorage.setItem(SNAPSHOT_KEY,JSON.stringify({tasks,templates,displayOrder,savedAt:Date.now()}));}catch{}
}

function notify(message,{error=false,actionLabel='',onAction=null,duration=4000}={}){
  clearTimeout(toastTimer);$('#toast-message').textContent=message;$('#toast').classList.toggle('error',error);$('#toast').hidden=false;
  const button=$('#toast-action');button.hidden=!actionLabel;button.textContent=actionLabel;button.onclick=onAction?async()=>{button.disabled=true;try{await onAction();$('#toast').hidden=true;}finally{button.disabled=false;}}:null;
  toastTimer=setTimeout(()=>{$('#toast').hidden=true;},error?7000:duration);
}

function setExpandedButton(title,details,id){
  title.addEventListener('click',event=>{if(title.dataset.longPressed==='true'){title.dataset.longPressed='false';event.preventDefault();return;}expanded.has(id)?expanded.delete(id):expanded.add(id);details.hidden=!expanded.has(id);title.setAttribute('aria-expanded',String(!details.hidden));});
}

function normalizeDisplayOrder(value){return Object.fromEntries(['todo','shopping','templates'].map(key=>[key,Array.isArray(value?.[key])?value[key].filter(id=>typeof id==='string'):[]]));}

function existingOrder(key,extraId=''){
  const existing=new Set(key==='templates'?templates.map(item=>item.id):tasks.filter(item=>item.list===key).map(item=>item.id));if(extraId)existing.add(extraId);
  return displayOrder[key].filter(id=>existing.has(id));
}

function displayOrderWithNewTask(task){
  const key=task.list,current=orderTasks(tasks,false,key,displayOrder[key]).map(item=>item.id);
  const nextVisible=insertTaskOrder(current,task.id,task.timing);
  return {...displayOrder,[key]:mergeVisibleOrder(existingOrder(key,task.id),nextVisible)};
}

function moveDraggedRow(row,clientY){
  const others=[...list.querySelectorAll('.task-row:not(.dragging)')],before=others.find(item=>clientY<item.getBoundingClientRect().top+item.getBoundingClientRect().height/2);
  before?list.insertBefore(row,before):list.append(row);
  if(clientY<80)window.scrollBy(0,-14);else if(clientY>innerHeight-80)window.scrollBy(0,14);
}

function persistCurrentOrder(key){
  const visible=[...list.querySelectorAll('.task-row')].map(row=>row.dataset.id);
  displayOrder={...displayOrder,[key]:mergeVisibleOrder(existingOrder(key),visible)};saveSnapshot();
  saveDisplayOrder(displayOrder).then(()=>channel?.postMessage('changed')).catch(()=>notify('並び順を保存できませんでした。',{error:true}));
}

function addLongPress(element,target,reorderKey=''){
  const row=element.closest('.task-row');let timer,startX=0,startY=0,lastTouchY=0,armed=false,dragging=false,pointerId=null,lastTouchAt=0,ghost=null,grabOffsetY=0;
  if(reorderKey)element.classList.add('can-reorder');
  element.addEventListener('selectstart',event=>event.preventDefault());element.addEventListener('dragstart',event=>event.preventDefault());
  const cancelTimer=()=>{clearTimeout(timer);timer=null;};
  const arm=()=>{armed=true;element.dataset.longPressed='true';navigator.vibrate?.(20);if(reorderKey)row.classList.add('reorder-ready');else openActions(target);};
  const clearDragVisuals=()=>{ghost?.remove();ghost=null;row.classList.remove('reorder-ready','dragging');document.body.classList.remove('reordering');};
  const beginDrag=clientY=>{if(dragging)return;dragging=true;const rect=row.getBoundingClientRect();grabOffsetY=clientY-rect.top;ghost=row.cloneNode(true);ghost.classList.remove('reorder-ready','dragging');ghost.classList.add('drag-ghost');ghost.removeAttribute('data-id');ghost.setAttribute('aria-hidden','true');ghost.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));ghost.style.left=`${rect.left}px`;ghost.style.top=`${rect.top}px`;ghost.style.width=`${rect.width}px`;ghost.style.height=`${rect.height}px`;row.classList.remove('reorder-ready');row.classList.add('dragging');document.body.classList.add('reordering');document.body.append(ghost);};
  const updateDrag=clientY=>{beginDrag(clientY);ghost.style.top=`${clientY-grabOffsetY}px`;moveDraggedRow(row,clientY);};
  const finish=()=>{cancelTimer();if(!reorderKey||!armed)return;if(dragging){clearDragVisuals();persistCurrentOrder(reorderKey);}else{clearDragVisuals();openActions(target);}armed=false;dragging=false;};
  const cancel=()=>{cancelTimer();clearDragVisuals();armed=false;dragging=false;};
  element.addEventListener('pointerdown',event=>{if(event.pointerType==='touch'||event.button!==0)return;pointerId=event.pointerId;startX=event.clientX;startY=event.clientY;timer=setTimeout(()=>{arm();if(reorderKey)element.setPointerCapture?.(pointerId);},650);});
  element.addEventListener('pointermove',event=>{if(event.pointerType==='touch')return;const moved=Math.hypot(event.clientX-startX,event.clientY-startY);if(!armed){if(moved>10)cancelTimer();return;}if(reorderKey&&moved>5){event.preventDefault();updateDrag(event.clientY);}});
  element.addEventListener('pointerup',event=>{if(event.pointerType!=='touch')finish();});element.addEventListener('pointercancel',event=>{if(event.pointerType!=='touch')cancel();});
  element.addEventListener('touchstart',event=>{if(event.touches.length!==1)return;lastTouchAt=Date.now();const touch=event.touches[0];startX=touch.clientX;startY=touch.clientY;lastTouchY=touch.clientY;timer=setTimeout(arm,650);},{passive:true});
  element.addEventListener('touchmove',event=>{const touch=event.touches[0];if(!touch)return;event.preventDefault();const moved=Math.hypot(touch.clientX-startX,touch.clientY-startY);if(!armed){if(moved>10)cancelTimer();if(Math.abs(touch.clientY-lastTouchY)>1)window.scrollBy(0,lastTouchY-touch.clientY);lastTouchY=touch.clientY;return;}if(reorderKey&&moved>5)updateDrag(touch.clientY);},{passive:false});
  element.addEventListener('touchend',finish);element.addEventListener('touchcancel',cancel);
  element.addEventListener('contextmenu',event=>{event.preventDefault();cancelTimer();if(Date.now()-lastTouchAt<1200)return;element.dataset.longPressed='true';if(!dragging)openActions(target);});
}

function detailLine(task,done){
  const meta=document.createElement('div');meta.className='task-meta';
  if(task.timing==='scheduled'){
    const info=dueLabel(task.dueAt),due=document.createElement('span');due.className=`due-date ${done?'':info.status}`;due.innerHTML=calendar;
    const text=document.createElement('span');text.textContent=(done?'期限 ':'')+info.text;due.append(text);meta.append(due);
  }else{const tag=document.createElement('span');tag.className='timing-label';tag.textContent=task.timing==='now'?'すぐ':'あとで';meta.append(tag);}
  return meta;
}

function renderTask(task,done,reorderKey=''){
  const row=document.createElement('article');row.className='task-row';row.dataset.id=task.id;
  if(!done&&task.timing==='scheduled'&&task.dueAt<Date.now())row.classList.add('overdue');
  const check=document.createElement('button');check.type='button';check.className=`check-task${done?' is-done':''}`;check.setAttribute('role','checkbox');check.setAttribute('aria-checked',String(done));check.setAttribute('aria-label',`${task.name}を${done?'未完了に戻す':'完了にする'}`);check.disabled=pending.has(task.id);check.addEventListener('click',()=>complete(task.id,!done));
  const content=document.createElement('div'),title=document.createElement('button');title.className='task-title-button';title.type='button';title.setAttribute('aria-expanded',String(expanded.has(task.id)));
  const name=document.createElement('span');name.className='task-name';name.textContent=task.name;title.append(name);
  if(done&&task.list==='shopping'){const badge=document.createElement('span');badge.className='source-badge';badge.textContent='買い物';name.append(' ',badge);}
  title.insertAdjacentHTML('beforeend',chevron);
  const details=document.createElement('div');details.id=`details-${task.id}`;details.className='task-details';details.hidden=!expanded.has(task.id);details.append(detailLine(task,done));
  if(task.memo){const memo=document.createElement('p');memo.className='task-memo';memo.textContent=task.memo;details.append(memo);}
  title.setAttribute('aria-controls',details.id);setExpandedButton(title,details,task.id);
  if(!done)addLongPress(title,{kind:'task',item:task},reorderKey);
  content.append(title,details);row.append(check,content);return row;
}

function renderTemplate(template){
  const row=document.createElement('article');row.className='task-row template-row';row.dataset.id=template.id;
  const check=document.createElement('button');check.type='button';check.className='check-task';check.setAttribute('aria-label',`${template.name}からタスクを作る`);check.addEventListener('click',()=>openTaskForm({template}));
  const content=document.createElement('div'),title=document.createElement('button');title.className='task-title-button';title.type='button';title.setAttribute('aria-expanded',String(expanded.has(template.id)));
  const name=document.createElement('span');name.textContent=template.name;title.append(name);title.insertAdjacentHTML('beforeend',chevron);
  const details=document.createElement('div');details.id=`details-${template.id}`;details.className='task-details';details.hidden=!expanded.has(template.id);
  if(template.memo){const memo=document.createElement('p');memo.className='task-memo';memo.textContent=template.memo;details.append(memo);}
  title.setAttribute('aria-controls',details.id);setExpandedButton(title,details,template.id);addLongPress(title,{kind:'template',item:template},'templates');
  content.append(title,details);row.append(check,content);return row;
}

function render(){
  const current=view(),isTemplates=current==='templates';
  document.querySelectorAll('[data-view]').forEach(link=>{const active=link.dataset.view===current;link.classList.toggle('active',active);active?link.setAttribute('aria-current','page'):link.removeAttribute('aria-current');});
  list.replaceChildren();list.setAttribute('aria-busy',String(!ready));$('#add-task').disabled=!ready;$('#add-task').hidden=current==='done';
  if(!ready){list.innerHTML='<div class="empty-state"><p>読み込んでいます</p></div>';return;}
  const orderKey=isTemplates?'templates':current==='shopping'?'shopping':current==='todo'?'todo':'';
  const visible=isTemplates?orderTemplates(templates,displayOrder.templates):orderTasks(tasks,current==='done',current==='shopping'?'shopping':'todo',displayOrder[orderKey]||[]);
  if(!visible.length){list.innerHTML=`<div class="empty-state"><p>${current==='done'?'完了したタスクはありません':isTemplates?'テンプレートはありません':'タスクはありません'}</p></div>`;return;}
  for(const item of visible)list.append(isTemplates?renderTemplate(item):renderTask(item,current==='done',orderKey));
}

async function refresh(){[tasks,templates,displayOrder]=await Promise.all([readTasks(),readTemplates(),readDisplayOrder().then(normalizeDisplayOrder)]);tasks=tasks.map(normalizeTask);saveSnapshot();render();}
function defaultDraft(){const next=new Date();next.setHours(next.getHours()+1,0,0,0);return{name:'',timing:'now',date:localDateValue(next),time:`${String(next.getHours()).padStart(2,'0')}:00`,memo:''};}
function taskValues(){return Object.fromEntries(new FormData(taskForm));}
function setTaskForm(values){for(const field of ['name','date','time','memo'])taskForm.elements.namedItem(field).value=values[field]||'';for(const radio of taskForm.elements.timing)radio.checked=radio.value===values.timing;updateDateFields();}
function updateDateFields(){const scheduled=taskForm.elements.timing.value==='scheduled';$('#date-fields').hidden=!scheduled;taskForm.elements.date.required=scheduled;taskForm.elements.time.required=scheduled;}
function showError(selector,message){$(selector).textContent=message;$(selector).hidden=!message;}

async function openTaskForm({task=null,template=null,listName=null}={}){
  if(!ready||taskDialog.open)return;
  const current=view();formState=task?{mode:'edit',item:task,returnView:current,list:task.list}:template?{mode:'template',item:template,returnView:'templates',list:'todo'}:{mode:'create',item:null,returnView:current,list:listName||(current==='shopping'?'shopping':'todo')};
  let values=defaultDraft();
  if(task){const due=task.dueAt?new Date(task.dueAt):null;values={name:task.name,memo:task.memo,timing:task.timing,date:due?localDateValue(due):values.date,time:due?`${String(due.getHours()).padStart(2,'0')}:${String(due.getMinutes()).padStart(2,'0')}`:values.time};}
  else if(template)values={...values,name:template.name,memo:template.memo};
  else{try{await draftQueue.catch(()=>{});values={...values,...(await readDraft()||{})};if(!['now','scheduled','later'].includes(values.timing))values.timing='now';}catch{}}
  $('#form-title').textContent=task?'タスクを編集':'タスクを追加';$('#save-task').textContent=task?'保存する':'追加する';setTaskForm(values);showError('#form-error','');taskDialog.showModal();$('#task-name').focus();
}

function queueDraft(){if(formState.mode!=='create')return;const draft=taskValues();draftQueue=draftQueue.catch(()=>{}).then(()=>saveDraft(draft));}
taskForm.addEventListener('input',event=>{if(event.target.name==='timing')updateDateFields();queueDraft();});
taskForm.addEventListener('submit',async event=>{
  event.preventDefault();if(saving||!taskForm.reportValidity())return;
  let task;try{task=createTask({...taskValues(),list:formState.list},formState.mode==='edit'?formState.item:{});}catch(error){showError('#form-error',error.message);return;}
  const mode=formState.mode,returning=formState.returnView;
  let savedAndKeptOpen=false;
  saving=true;showError('#form-error','');for(const input of taskForm.elements)input.disabled=true;
  try{
    if(mode==='edit'){await updateTask(task);tasks=tasks.map(item=>item.id===task.id?task:item);}
    else{if(mode==='create')await draftQueue.catch(()=>{});const nextOrder=displayOrderWithNewTask(task);await addTask(task,mode==='create',nextOrder);tasks=[...tasks,task];displayOrder=nextOrder;}
    saveSnapshot();
    if(mode==='create'){setTaskForm(defaultDraft());savedAndKeptOpen=true;}
    else{taskDialog.close();taskForm.reset();location.hash=returning;}
    render();channel?.postMessage('changed');notify(mode==='edit'?'タスクを更新しました':'タスクを追加しました');navigator.storage?.persist?.().catch(()=>{});
  }catch{showError('#form-error','保存できませんでした。入力内容は残っています。');}
  finally{saving=false;for(const input of taskForm.elements)input.disabled=false;if(savedAndKeptOpen)$('#task-name').focus();}
});

function openTemplateForm(template=null){
  formState={mode:template?'edit-template':'create-template',item:template,returnView:'templates',list:'todo'};templateForm.reset();templateForm.elements.name.value=template?.name||'';templateForm.elements.memo.value=template?.memo||'';$('#template-form-title').textContent=template?'テンプレートを編集':'テンプレートを追加';$('#save-template').textContent=template?'保存する':'追加する';showError('#template-error','');templateDialog.showModal();templateForm.elements.name.focus();
}
templateForm.addEventListener('submit',async event=>{event.preventDefault();if(saving||!templateForm.reportValidity())return;let template;try{template=createTemplate(Object.fromEntries(new FormData(templateForm)),formState.item||{});}catch(error){showError('#template-error',error.message);return;}saving=true;try{if(formState.mode==='edit-template'){await updateTemplate(template);templates=templates.map(item=>item.id===template.id?template:item);}else{await addTemplate(template);templates=[...templates,template];}saveSnapshot();templateDialog.close();render();channel?.postMessage('changed');notify(formState.mode==='edit-template'?'テンプレートを更新しました':'テンプレートを追加しました');}catch{showError('#template-error','保存できませんでした。');}finally{saving=false;}});

function openActions(target){actionTarget=target;$('#action-name').textContent=target.item.name;$('#action-dialog').showModal();}
$('#edit-item').addEventListener('click',()=>{const target=actionTarget;$('#action-dialog').close();target?.kind==='template'?openTemplateForm(target.item):openTaskForm({task:target.item});});
$('#delete-item').addEventListener('click',async()=>{const target=actionTarget;if(!target)return;$('#action-dialog').close();try{if(target.kind==='template'){await deleteTemplate(target.item.id);templates=templates.filter(item=>item.id!==target.item.id);}else{await deleteTask(target.item.id);tasks=tasks.filter(item=>item.id!==target.item.id);}expanded.delete(target.item.id);saveSnapshot();render();channel?.postMessage('changed');notify(target.kind==='template'?'テンプレートを削除しました':'タスクを削除しました');}catch{notify('削除できませんでした。',{error:true});}});

async function complete(id,completed){
  if(!ready||pending.has(id))return;const original=tasks.find(task=>task.id===id);if(!original)return;pending.add(id);
  const row=list.querySelector(`[data-id="${CSS.escape(id)}"]`),started=performance.now();
  if(completed&&row){row.querySelector('.check-task')?.classList.add('is-done');row.classList.add('completing');}
  try{
    const updated=await setTaskCompleted(id,completed);
    if(completed)await new Promise(resolve=>setTimeout(resolve,Math.max(0,600-(performance.now()-started))));
    tasks=tasks.map(task=>task.id===id?normalizeTask(updated):task);saveSnapshot();render();channel?.postMessage('changed');
    if(completed)notify('タスクを「済」に移動しました',{actionLabel:'元に戻す',duration:6000,onAction:async()=>{const restored=await setTaskCompleted(id,false);tasks=tasks.map(task=>task.id===id?normalizeTask(restored):task);saveSnapshot();render();channel?.postMessage('changed');notify('元に戻しました');}});
    else notify(original.list==='shopping'?'「買い物」に戻しました':'「やること」に戻しました');
  }catch{render();notify('保存できませんでした。',{error:true});}
  finally{pending.delete(id);render();}
}

function csvCell(value){const text=value==null?'':String(value);return /[",\r\n]/.test(text)?`"${text.replaceAll('"','""')}"`:text;}
function exportCsv(){
  const rows=[['record_type','id','name','memo','timing','due_at','list','created_at','completed_at']];
  for(const task of tasks)rows.push(['task',task.id,task.name,task.memo,task.timing,task.dueAt??'',task.list,task.createdAt,task.completedAt??'']);
  for(const template of templates)rows.push(['template',template.id,template.name,template.memo,'','','',template.createdAt,'']);
  const blob=new Blob(['\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`todo-${localDateValue(new Date())}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('CSVをエクスポートしました');
}
function parseCsv(text){let rows=[],row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const char=text[i];if(quoted){if(char==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(char==='"')quoted=false;else cell+=char;}else if(char==='"')quoted=true;else if(char===','){row.push(cell);cell='';}else if(char==='\n'){row.push(cell.replace(/\r$/,''));rows.push(row);row=[];cell='';}else cell+=char;}row.push(cell.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);return rows;}
function importedData(text){
  const rows=parseCsv(text.replace(/^\ufeff/,'')),header=rows.shift();if(!header||header[0]!=='record_type')throw new Error('このアプリから出力したCSVを選んでください。');const index=Object.fromEntries(header.map((name,i)=>[name,i])),result={tasks:[],templates:[]};
  for(const row of rows){const get=name=>row[index[name]]??'',type=get('record_type'),existing={id:crypto.randomUUID(),createdAt:Number(get('created_at'))||Date.now()};if(type==='template')result.templates.push(createTemplate({name:get('name'),memo:get('memo')},existing));else if(type==='task'){const timing=get('timing'),due=Number(get('due_at')),date=Number.isFinite(due)?new Date(due):null;const task=createTask({name:get('name'),memo:get('memo'),timing,date:date?localDateValue(date):'',time:date?`${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`:'',list:get('list')},existing);task.completedAt=Number(get('completed_at'))||null;result.tasks.push(task);}}
  return result;
}

$('#add-task').addEventListener('click',()=>view()==='templates'?openTemplateForm():openTaskForm());
document.querySelectorAll('.close-task').forEach(button=>button.addEventListener('click',()=>{if(!saving)taskDialog.close();}));document.querySelectorAll('.close-template').forEach(button=>button.addEventListener('click',()=>{if(!saving)templateDialog.close();}));
$('#close-action').addEventListener('click',()=>$('#action-dialog').close());$('#app-menu').addEventListener('click',()=>$('#menu-dialog').showModal());$('#close-menu').addEventListener('click',()=>$('#menu-dialog').close());
$('#open-templates').addEventListener('click',()=>{$('#menu-dialog').close();location.hash='templates';});$('#export-csv').addEventListener('click',()=>{exportCsv();$('#menu-dialog').close();});$('#import-csv').addEventListener('click',()=>$('#csv-file').click());
$('#csv-file').addEventListener('change',async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;try{const records=importedData(await file.text());await importRecords(records);await refresh();$('#menu-dialog').close();channel?.postMessage('changed');notify(`${records.tasks.length+records.templates.length}件をインポートしました`);}catch(error){notify(error.message||'インポートできませんでした。',{error:true});}});
$('#install-help').addEventListener('click',()=>{$('#menu-dialog').close();$('#help-dialog').showModal();});$('#close-help').addEventListener('click',()=>$('#help-dialog').close());$('#retry-storage').addEventListener('click',()=>location.reload());
window.addEventListener('hashchange',render);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&ready)refresh().catch(()=>notify('データを読み込めませんでした。',{error:true}));});if(channel)channel.onmessage=()=>{if(ready)refresh().catch(()=>{});};setInterval(()=>{if(ready&&document.visibilityState==='visible')render();},60000);
function updateConnection(){$('#connection-status').textContent=!navigator.onLine?'オフライン・端末に保存します':offlineReady?'オフラインでも使用できます':'オフラインの準備をしています';}
window.addEventListener('online',updateConnection);window.addEventListener('offline',updateConnection);
async function prepareOffline(){if(!('serviceWorker'in navigator))return;try{await navigator.serviceWorker.register('./sw.js',{scope:'./'});await navigator.serviceWorker.ready;offlineReady=true;$('#offline-readiness').textContent='オフラインの準備ができました。';updateConnection();}catch{$('#offline-readiness').textContent='オフラインの準備に失敗しました。オンラインで再読み込みしてください。';}}
function registerTools(){const context=document.modelContext;if(!context?.registerTool)return;const definitions=[{name:'list_tasks',title:'タスク一覧を読む',description:'端末に保存されたタスクを読みます。',inputSchema:{type:'object',properties:{completed:{type:'boolean'},list:{type:'string',enum:['todo','shopping']}},additionalProperties:false},annotations:{readOnlyHint:true},execute:async(input={})=>{await refresh();const listName=input.list||'todo';return orderTasks(tasks,input.completed??false,listName,displayOrder[listName]);}},{name:'create_task',title:'タスクを追加',description:'端末に新しいタスクを保存します。',inputSchema:{type:'object',properties:{name:{type:'string'},memo:{type:'string'},timing:{type:'string',enum:['now','scheduled','later']},date:{type:'string'},time:{type:'string'},list:{type:'string',enum:['todo','shopping']}},required:['name','timing'],additionalProperties:false},annotations:{readOnlyHint:false},execute:async input=>{const task=createTask(input),nextOrder=displayOrderWithNewTask(task);await addTask(task,false,nextOrder);tasks.push(task);displayOrder=nextOrder;saveSnapshot();render();return task;}}];for(const tool of definitions){try{Promise.resolve(context.registerTool(tool)).catch(()=>{});}catch{}}}
const startupSnapshot=loadSnapshot();
if(startupSnapshot){tasks=startupSnapshot.tasks.map(normalizeTask);templates=startupSnapshot.templates;displayOrder=normalizeDisplayOrder(startupSnapshot.displayOrder);ready=true;}
render();updateConnection();
async function initializeStoredData(){
  try{
    await openDatabase();const [storedTasks,storedTemplates,storedOrder]=await Promise.all([readTasks(),readTemplates(),readDisplayOrder()]);
    if(!storedTasks.length&&!storedTemplates.length&&startupSnapshot&&(startupSnapshot.tasks.length||startupSnapshot.templates.length)){await importRecords(startupSnapshot);tasks=startupSnapshot.tasks.map(normalizeTask);templates=startupSnapshot.templates;await saveDisplayOrder(displayOrder);}
    else{tasks=storedTasks.map(normalizeTask);templates=storedTemplates;displayOrder=normalizeDisplayOrder(storedOrder);}
    ready=true;saveSnapshot();render();registerTools();
  }catch{$('#storage-error').hidden=false;if(!ready){list.innerHTML='<div class="empty-state"><p>保存領域を利用できません</p></div>';list.setAttribute('aria-busy','false');}}
}
initializeStoredData();
prepareOffline();
