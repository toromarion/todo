import {installReorderHandle} from './reorder.js';
import {openDatabase,readTasks,readTemplates,readRoutines,readWishes,addTask,addTaskFromWish,updateTask,deleteTask,addTemplate,updateTemplate,deleteTemplate,addRoutine,updateRoutine,deleteRoutine,addWish,updateWish,deleteWish,materializeDueRoutines,addRoutineTaskNow,addCompletedRoutineTask,setTaskCompleted,setTaskSchedule,restoreTask,readDraft,saveDraft,readDisplayOrder,saveDisplayOrder,importRecords} from './db.js';
import {createTask,createTemplate,normalizeTask,orderTasks,orderTemplates,insertTaskOrder,mergeVisibleOrder,localDateValue,dueLabel} from './task-model.js';
import {createRoutine,normalizeRoutine,orderRoutines,routineScheduleLabel} from './routine-model.js';
import {createWish,orderWishes} from './wish-model.js';
import {spanLabel,shortDateLabel,scheduleCells,scheduleFromCells} from './schedule-model.js';
import {createScheduleView} from './schedule-view.js';

const $=selector=>document.querySelector(selector);
const taskDialog=$('#task-dialog'),taskForm=$('#task-form'),templateDialog=$('#template-dialog'),templateForm=$('#template-form'),routineDialog=$('#routine-dialog'),routineForm=$('#routine-form'),routineDoneDialog=$('#routine-done-dialog'),routineDoneForm=$('#routine-done-form'),completionDialog=$('#completion-dialog'),completionForm=$('#completion-form'),wishDialog=$('#wish-dialog'),wishForm=$('#wish-form'),list=$('#task-list');
let tasks=[],templates=[],routines=[],wishes=[],displayOrder={todo:[],shopping:[],templates:[],routines:[],shoppingRoutines:[],wishes:[]},expanded=new Set(),ready=false,saving=false,draftQueue=Promise.resolve(),toastTimer,offlineReady=false,taskFilters={todo:'all',shopping:'all'};
const SNAPSHOT_KEY='todo/fast-start-v1';
let formState={mode:'create',item:null,returnView:'todo',list:'todo'},actionTarget=null;
const pending=new Set();
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('todo/changes'):null;
const views=new Set(['todo','shopping','schedule','done','templates','routines','shopping-routines','wishes']);
const view=()=>{const name=location.hash.replace('#','');return views.has(name)?name:'todo';};
const svg=paths=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const calendar=svg('<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4m8-4v4M4 11h16"/>');
const chevron=svg('<path d="m7 10 5 5 5-5"/>');

function loadSnapshot(){
  try{const value=JSON.parse(localStorage.getItem(SNAPSHOT_KEY));return value&&Array.isArray(value.tasks)&&Array.isArray(value.templates)?value:null;}catch{return null;}
}
function saveSnapshot(){
  try{localStorage.setItem(SNAPSHOT_KEY,JSON.stringify({tasks,templates,routines,wishes,displayOrder,savedAt:Date.now()}));}catch{}
}

function notify(message,{error=false,actionLabel='',onAction=null,duration=4000}={}){
  clearTimeout(toastTimer);$('#toast-message').textContent=message;$('#toast').classList.toggle('error',error);$('#toast').hidden=false;
  const button=$('#toast-action');button.hidden=!actionLabel;button.textContent=actionLabel;button.onclick=onAction?async()=>{button.disabled=true;try{await onAction();$('#toast').hidden=true;}finally{button.disabled=false;}}:null;
  toastTimer=setTimeout(()=>{$('#toast').hidden=true;},error?7000:duration);
}

function setExpandedButton(title,details,id){
  title.addEventListener('click',event=>{if(title.dataset.longPressed==='true'){title.dataset.longPressed='false';event.preventDefault();return;}expanded.has(id)?expanded.delete(id):expanded.add(id);details.hidden=!expanded.has(id);title.setAttribute('aria-expanded',String(!details.hidden));});
}

function normalizeDisplayOrder(value){return Object.fromEntries(['todo','shopping','templates','routines','shoppingRoutines','wishes'].map(key=>[key,Array.isArray(value?.[key])?value[key].filter(id=>typeof id==='string'):[]]));}

function existingOrder(key,extraId=''){
  const existing=new Set(key==='templates'?templates.map(item=>item.id):key==='routines'?routines.filter(item=>item.targetList!=='shopping').map(item=>item.id):key==='shoppingRoutines'?routines.filter(item=>item.targetList==='shopping').map(item=>item.id):key==='wishes'?wishes.map(item=>item.id):tasks.filter(item=>item.list===key).map(item=>item.id));if(extraId)existing.add(extraId);
  return displayOrder[key].filter(id=>existing.has(id));
}

function displayOrderWithNewTask(task){
  const key=task.list,current=orderTasks(tasks,false,key,displayOrder[key]).map(item=>item.id);
  const nextVisible=insertTaskOrder(current,task.id,task.timing);
  return {...displayOrder,[key]:mergeVisibleOrder(existingOrder(key,task.id),nextVisible)};
}

function persistCurrentOrder(key){
  const visible=[...list.querySelectorAll('.task-row')].map(row=>row.dataset.id);
  displayOrder={...displayOrder,[key]:mergeVisibleOrder(existingOrder(key),visible)};saveSnapshot();
  saveDisplayOrder(displayOrder).then(()=>channel?.postMessage('changed')).catch(()=>notify('並び順を保存できませんでした。',{error:true}));
}

let reorderActive=false;
function addReorderButton(row,key,name){
  row.classList.add('reorderable');
  const handle=document.createElement('button');handle.type='button';handle.className='reorder-handle';handle.setAttribute('aria-label',`${name}の順番を移動`);handle.title='ドラッグして並べ替え';handle.innerHTML=svg('<path d="M5 7h14M5 12h14M5 17h14"/>');
  row.append(handle);
  installReorderHandle(handle,row,list,()=>persistCurrentOrder(key),active=>{reorderActive=active;if(!active)render();});
}
function addLongPress(element,target){
  let timer,startX=0,startY=0;
  const cancel=()=>{clearTimeout(timer);timer=null;};
  const open=()=>{cancel();element.dataset.longPressed='true';openActions(target);};
  element.addEventListener('pointerdown',event=>{if(event.button!==0||!event.isPrimary)return;cancel();element.dataset.longPressed='false';startX=event.clientX;startY=event.clientY;timer=setTimeout(open,650);});
  element.addEventListener('pointermove',event=>{if(Math.hypot(event.clientX-startX,event.clientY-startY)>10)cancel();});
  for(const type of ['pointerup','pointercancel','pointerleave'])element.addEventListener(type,cancel);
  element.addEventListener('contextmenu',event=>{event.preventDefault();if(element.dataset.longPressed!=='true')open();});
  element.addEventListener('selectstart',event=>event.preventDefault());element.addEventListener('dragstart',event=>event.preventDefault());
}

function detailLine(task,done){
  const meta=document.createElement('div');meta.className='task-meta';
  if(task.timing==='scheduled'){
    const info=dueLabel(task.dueAt),due=document.createElement('span');due.className=`due-date ${done?'':info.status}`;due.innerHTML=calendar;
    const text=document.createElement('span');text.textContent=(done?'期限 ':'')+info.text;due.append(text);meta.append(due);
  }else{const tag=document.createElement('span');tag.className='timing-label';tag.textContent=task.timing==='urgent'?'緊急':task.timing==='now'?'すぐ':'あとで';meta.append(tag);}
  return meta;
}

const shortDate=timestamp=>{const date=new Date(timestamp);return `${date.getMonth()+1}/${date.getDate()}`;};

function renderTask(task,done,reorderKey=''){
  const row=document.createElement('article');row.className='task-row';row.dataset.id=task.id;
  if(!done&&task.timing==='scheduled'&&task.dueAt<Date.now())row.classList.add('overdue');
  if(task.routineId&&!done)row.classList.add('routine-task');
  if(!done&&task.timing==='urgent')row.classList.add('urgent-task');
  if(!done&&task.timing==='later')row.classList.add('later-task');
  const check=document.createElement('button');check.type='button';check.className=`check-task${done?' is-done':''}`;check.setAttribute('role','checkbox');check.setAttribute('aria-checked',String(done));check.setAttribute('aria-label',`${task.name}を${done?'未完了に戻す':'完了にする'}`);check.disabled=pending.has(task.id);check.addEventListener('click',()=>complete(task.id,!done));
  const content=document.createElement('div'),title=document.createElement('button');title.className='task-title-button';title.type='button';title.setAttribute('aria-expanded',String(expanded.has(task.id)));
  const group=document.createElement('span');group.className='task-name-group';
  const name=document.createElement('span');name.className='task-name';name.textContent=task.name;group.append(name);title.append(group);
  if(done&&task.list==='shopping'){const badge=document.createElement('span');badge.className='source-badge';badge.textContent='買い物';name.append(' ',badge);}
  if(task.routineId){const routine=routines.find(item=>item.id===task.routineId);const badge=document.createElement('span');badge.className='routine-last-badge';badge.textContent=routine?.lastCompletedAt?`前回 ${shortDate(routine.lastCompletedAt)}`:'ルーティーン';group.append(badge);}
  if(task.schedule&&!done){const line=document.createElement('span');line.className='schedule-line';line.textContent=`${shortDateLabel(task.schedule.date,localDateValue(new Date()))} ${spanLabel(task.schedule)}`;group.append(line);}
  title.insertAdjacentHTML('beforeend',chevron);
  const details=document.createElement('div');details.id=`details-${task.id}`;details.className='task-details';details.hidden=!expanded.has(task.id);details.append(detailLine(task,done));
  if(task.memo){const memo=document.createElement('p');memo.className='task-memo';memo.textContent=task.memo;details.append(memo);}
  title.setAttribute('aria-controls',details.id);setExpandedButton(title,details,task.id);
  if(!done)addLongPress(title,{kind:'task',item:task});
  content.append(title,details);row.append(check,content);if(!done)addReorderButton(row,reorderKey,task.name);return row;
}

function renderTemplate(template){
  const row=document.createElement('article');row.className='task-row template-row';row.dataset.id=template.id;
  const check=document.createElement('button');check.type='button';check.className='check-task';check.setAttribute('aria-label',`${template.name}からタスクを作る`);check.addEventListener('click',()=>openTaskForm({template}));
  const content=document.createElement('div'),title=document.createElement('button');title.className='task-title-button';title.type='button';title.setAttribute('aria-expanded',String(expanded.has(template.id)));
  const name=document.createElement('span');name.textContent=template.name;title.append(name);title.insertAdjacentHTML('beforeend',chevron);
  const details=document.createElement('div');details.id=`details-${template.id}`;details.className='task-details';details.hidden=!expanded.has(template.id);
  if(template.memo){const memo=document.createElement('p');memo.className='task-memo';memo.textContent=template.memo;details.append(memo);}
  title.setAttribute('aria-controls',details.id);setExpandedButton(title,details,template.id);addLongPress(title,{kind:'template',item:template});
  content.append(title,details);row.append(check,content);addReorderButton(row,'templates',template.name);return row;
}

function renderRoutine(routine,orderKey){
  const row=document.createElement('article');row.className='task-row routine-row';row.dataset.id=routine.id;
  const mark=document.createElement('span');mark.className='routine-mark';mark.setAttribute('aria-hidden','true');mark.textContent='↻';
  const content=document.createElement('div'),title=document.createElement('button');title.className='task-title-button';title.type='button';title.setAttribute('aria-expanded',String(expanded.has(routine.id)));
  const name=document.createElement('span');name.className='task-name';name.textContent=routine.name;title.append(name);title.insertAdjacentHTML('beforeend',chevron);
  const details=document.createElement('div');details.id=`details-${routine.id}`;details.className='task-details';details.hidden=!expanded.has(routine.id);
  const frequency=document.createElement('p');frequency.className='routine-meta';frequency.textContent=`${routineScheduleLabel(routine)}${routine.lastCompletedAt?` ・ 最終完了 ${shortDate(routine.lastCompletedAt)}`:''}`;details.append(frequency);
  if(routine.memo){const memo=document.createElement('p');memo.className='task-memo';memo.textContent=routine.memo;details.append(memo);}
  if(routine.history?.length){const history=document.createElement('p');history.className='routine-history';history.textContent=`直近の完了日: ${routine.history.map(shortDate).join('、')}`;details.append(history);}
  title.setAttribute('aria-controls',details.id);setExpandedButton(title,details,routine.id);addLongPress(title,{kind:'routine',item:routine});
  const menu=document.createElement('button');menu.type='button';menu.className='row-menu';menu.setAttribute('aria-label',`${routine.name}のメニュー`);menu.textContent='⋯';menu.addEventListener('click',()=>openActions({kind:'routine',item:routine}));
  content.append(title,details);row.append(mark,content,menu);addReorderButton(row,orderKey,routine.name);return row;
}

function renderWish(wish){
  const row=document.createElement('article');row.className='task-row wish-row';row.dataset.id=wish.id;
  const check=document.createElement('button');check.type='button';check.className='check-task';check.setAttribute('aria-label',`${wish.name}を買い物に追加`);check.addEventListener('click',()=>openTaskForm({wish}));
  const content=document.createElement('div'),title=document.createElement('button');title.className='task-title-button';title.type='button';title.setAttribute('aria-expanded',String(expanded.has(wish.id)));
  const group=document.createElement('span');group.className='task-name-group';const name=document.createElement('span');name.textContent=wish.name;const badge=document.createElement('span');badge.className='wish-timing';badge.textContent=wish.buyTiming==='date'?shortDate(new Date(`${wish.buyDate}T12:00:00`).getTime()):wish.buyTiming==='sale'?'セール':'悩み中';group.append(name,badge);title.append(group);title.insertAdjacentHTML('beforeend',chevron);
  const details=document.createElement('div');details.id=`details-${wish.id}`;details.className='task-details';details.hidden=!expanded.has(wish.id);
  if(wish.memo){const memo=document.createElement('p');memo.className='task-memo';memo.textContent=wish.memo;details.append(memo);}
  title.setAttribute('aria-controls',details.id);setExpandedButton(title,details,wish.id);addLongPress(title,{kind:'wish',item:wish});
  content.append(title,details);row.append(check,content);addReorderButton(row,'wishes',wish.name);return row;
}

function render(){
  if(reorderActive||schedule.isDragging())return;
  const current=view(),isTemplates=current==='templates',isRoutines=current==='routines'||current==='shopping-routines',isWishes=current==='wishes';
  document.querySelectorAll('[data-view]').forEach(link=>{const active=link.dataset.view===current;link.classList.toggle('active',active);active?link.setAttribute('aria-current','page'):link.removeAttribute('aria-current');});
  const heading={templates:'テンプレート',routines:'ルーティーン','shopping-routines':'ルーティーン（買い物）',wishes:'ほしいもの'}[current]||'';$('#view-heading').textContent=heading;$('#view-heading').hidden=!heading;
  $('#task-filters').hidden=!['todo','shopping'].includes(current);document.querySelectorAll('[data-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.filter===(taskFilters[current]||'all'))));
  const onSchedule=current==='schedule';document.body.classList.toggle('schedule-view',onSchedule&&ready);$('#schedule').hidden=!onSchedule;if(!onSchedule)schedule.leave();
  list.replaceChildren();list.setAttribute('aria-busy',String(!ready));$('#add-task').disabled=!ready;$('#add-task').hidden=current==='done';
  if(!ready){list.innerHTML='<div class="empty-state"><p>読み込んでいます</p></div>';return;}
  if(onSchedule){schedule.render();return;}
  const routineList=current==='shopping-routines'?'shopping':'todo',orderKey=isTemplates?'templates':current==='routines'?'routines':current==='shopping-routines'?'shoppingRoutines':isWishes?'wishes':current==='shopping'?'shopping':current==='todo'?'todo':'';
  let visible=isTemplates?orderTemplates(templates,displayOrder.templates):isRoutines?orderRoutines(routines.filter(item=>item.targetList===routineList),displayOrder[orderKey]):isWishes?orderWishes(wishes,displayOrder.wishes):orderTasks(tasks,current==='done',current==='shopping'?'shopping':'todo',displayOrder[orderKey]||[]);
  const activeFilter=taskFilters[current]||'all';if(['todo','shopping'].includes(current)&&activeFilter!=='all')visible=visible.filter(task=>activeFilter==='routine'?Boolean(task.routineId):!task.routineId);
  if(!visible.length){list.innerHTML=`<div class="empty-state"><p>${current==='done'?'完了したタスクはありません':isTemplates?'テンプレートはありません':isRoutines?'ルーティーンはありません':isWishes?'ほしいものはありません':'タスクはありません'}</p></div>`;return;}
  for(const item of visible)list.append(isTemplates?renderTemplate(item):isRoutines?renderRoutine(item,orderKey):isWishes?renderWish(item):renderTask(item,current==='done',orderKey));
}

async function refresh(){await materializeDueRoutines();[tasks,templates,routines,wishes,displayOrder]=await Promise.all([readTasks(),readTemplates(),readRoutines(),readWishes(),readDisplayOrder().then(normalizeDisplayOrder)]);tasks=tasks.map(normalizeTask);routines=routines.map(normalizeRoutine);saveSnapshot();render();}
function defaultDraft(){const next=new Date();next.setHours(next.getHours()+1,0,0,0);return{name:'',timing:'now',date:localDateValue(next),time:`${String(next.getHours()).padStart(2,'0')}:00`,memo:''};}
function taskValues(){return Object.fromEntries(new FormData(taskForm));}
function setTaskForm(values){for(const field of ['name','date','time','memo'])taskForm.elements.namedItem(field).value=values[field]||'';for(const radio of taskForm.elements.timing)radio.checked=radio.value===values.timing;updateDateFields();}
function updateDateFields(){const scheduled=taskForm.elements.timing.value==='scheduled';$('#date-fields').hidden=!scheduled;taskForm.elements.date.required=scheduled;taskForm.elements.time.required=scheduled;}
function showError(selector,message){$(selector).textContent=message;$(selector).hidden=!message;}

async function openTaskForm({task=null,template=null,wish=null,listName=null}={}){
  if(!ready||taskDialog.open)return;
  const current=view();formState=task?{mode:'edit',item:task,returnView:current,list:task.list}:template?{mode:'template',item:template,returnView:'templates',list:'todo'}:wish?{mode:'wish',item:wish,returnView:'wishes',list:'shopping'}:{mode:'create',item:null,returnView:current,list:listName||(current==='shopping'?'shopping':'todo')};
  let values=defaultDraft();
  if(task){const due=task.dueAt?new Date(task.dueAt):null;values={name:task.name,memo:task.memo,timing:task.timing,date:due?localDateValue(due):values.date,time:due?`${String(due.getHours()).padStart(2,'0')}:${String(due.getMinutes()).padStart(2,'0')}`:values.time};}
  else if(template)values={...values,name:template.name,memo:template.memo};
  else if(wish)values={...values,name:wish.name,memo:wish.memo,timing:wish.buyTiming==='date'?'scheduled':'later',date:wish.buyDate||values.date};
  else{try{await draftQueue.catch(()=>{});values={...values,...(await readDraft()||{})};if(!['urgent','now','scheduled','later'].includes(values.timing))values.timing='now';}catch{}}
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
    else{if(mode==='create')await draftQueue.catch(()=>{});const nextOrder=displayOrderWithNewTask(task);if(mode==='wish'){await addTaskFromWish(task,formState.item.id,nextOrder);wishes=wishes.filter(item=>item.id!==formState.item.id);}else await addTask(task,mode==='create',nextOrder);tasks=[...tasks,task];displayOrder=nextOrder;}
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

function parseRoutineHistory(value,existing=[]){
  const lines=value.split(/[\r\n,、]+/).map(line=>line.trim()).filter(Boolean);
  if(lines.length>10)throw new Error('完了日付は直近10件まで入力してください。');
  const available=[...existing];return lines.map(line=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(line))throw new Error('完了日付は「年-月-日」で入力してください。');const date=new Date(`${line}T12:00:00`);if(!Number.isFinite(date.getTime())||localDateValue(date)!==line)throw new Error('有効な完了日付を入力してください。');const old=available.findIndex(timestamp=>localDateValue(new Date(timestamp))===line);return old<0?date.getTime():available.splice(old,1)[0];});
}
function openRoutineForm(routine=null){
  const current=view(),targetList=routine?.targetList==='shopping'||current==='shopping-routines'?'shopping':'todo';
  formState={mode:routine?'edit-routine':'create-routine',item:routine,returnView:targetList==='shopping'?'shopping-routines':'routines',targetList};routineForm.reset();
  routineForm.elements.name.value=routine?.name||'';routineForm.elements.frequencyDays.value=routine?.frequencyDays||1;
  routineForm.elements.scheduleType.value=routine?.scheduleType||'interval';routineForm.elements.weekday.value=String(routine?.weekday??new Date().getDay());routineForm.elements.monthDay.value=routine?.monthDay||new Date().getDate();updateRoutineScheduleFields();
  routineForm.elements.memo.value=routine?.memo||'';routineForm.elements.history.value=(routine?.history||[]).map(value=>localDateValue(new Date(value))).join('\n');
  $('#routine-form-title').textContent=routine?'ルーティーンを編集':'ルーティーンを追加';$('#save-routine').textContent=routine?'保存する':'追加する';showError('#routine-error','');routineDialog.showModal();routineForm.elements.name.focus();
}
function updateRoutineScheduleFields(){const type=routineForm.elements.scheduleType.value;for(const [field,kind] of [['frequencyDays','interval'],['weekday','weekly'],['monthDay','monthly']]){const input=routineForm.elements.namedItem(field);input.disabled=type!==kind;input.required=type===kind;$(`#routine-${kind}-fields`).hidden=type!==kind;}}
routineForm.elements.scheduleType.addEventListener('change',updateRoutineScheduleFields);
routineForm.addEventListener('submit',async event=>{
  event.preventDefault();if(saving||!routineForm.reportValidity())return;
  let routine;try{const values=Object.fromEntries(new FormData(routineForm));routine=createRoutine({...values,targetList:formState.targetList,history:parseRoutineHistory(values.history,formState.item?.history)},formState.item||{});}catch(error){showError('#routine-error',error.message);return;}
  const editing=formState.mode==='edit-routine';saving=true;
  try{if(editing){await updateRoutine(routine);routines=routines.map(item=>item.id===routine.id?routine:item);}else{await addRoutine(routine);routines=[...routines,routine];}
    const generated=await materializeDueRoutines();if(generated.created.length)await refresh();else{saveSnapshot();render();}
    routineDialog.close();channel?.postMessage('changed');notify(editing?'ルーティーンを更新しました':'ルーティーンを追加しました');
  }catch{showError('#routine-error','保存できませんでした。');}finally{saving=false;}
});

function updateRoutineDoneDateFields(){const scheduled=routineDoneForm.elements.timing.value==='scheduled';$('#routine-done-date-fields').hidden=!scheduled;routineDoneForm.elements.date.required=scheduled;routineDoneForm.elements.time.required=scheduled;}
function openRoutineDoneForm(routine){
  actionTarget={kind:'routine',item:routine};const values=defaultDraft();routineDoneForm.reset();
  routineDoneForm.elements.name.value=routine.name;routineDoneForm.elements.memo.value=routine.memo;routineDoneForm.elements.date.value=values.date;routineDoneForm.elements.time.value=values.time;routineDoneForm.elements.completedDate.value=localDateValue(new Date());routineDoneForm.elements.timing.value='now';updateRoutineDoneDateFields();showError('#routine-done-error','');routineDoneDialog.showModal();routineDoneForm.elements.name.focus();
}
routineDoneForm.addEventListener('input',event=>{if(event.target.name==='timing')updateRoutineDoneDateFields();});
routineDoneForm.addEventListener('submit',async event=>{
  event.preventDefault();if(saving||!routineDoneForm.reportValidity())return;
  const routine=actionTarget?.item;let task,completedAt;
  try{const values=Object.fromEntries(new FormData(routineDoneForm));task=createTask({...values,list:routine.targetList}, {routineId:routine.id});const date=new Date(`${values.completedDate}T12:00:00`);if(!Number.isFinite(date.getTime())||localDateValue(date)!==values.completedDate)throw new Error('有効な完了日を入力してください。');completedAt=date.getTime();}catch(error){showError('#routine-done-error',error.message);return;}
  saving=true;try{await addCompletedRoutineTask(task,completedAt);routineDoneDialog.close();await refresh();channel?.postMessage('changed');notify('「済」に追加しました');}catch{showError('#routine-done-error','保存できませんでした。');}finally{saving=false;}
});

function updateWishDateField(){const dated=wishForm.elements.buyTiming.value==='date';$('#wish-date-field').hidden=!dated;wishForm.elements.buyDate.required=dated;}
function openWishForm(wish=null){
  formState={mode:wish?'edit-wish':'create-wish',item:wish,returnView:'wishes'};wishForm.reset();wishForm.elements.name.value=wish?.name||'';wishForm.elements.memo.value=wish?.memo||'';wishForm.elements.buyTiming.value=wish?.buyTiming||'date';wishForm.elements.buyDate.value=wish?.buyDate||localDateValue(new Date());updateWishDateField();$('#wish-form-title').textContent=wish?'ほしいものを編集':'ほしいものを追加';$('#save-wish').textContent=wish?'保存する':'追加する';showError('#wish-error','');wishDialog.showModal();wishForm.elements.name.focus();
}
wishForm.addEventListener('input',event=>{if(event.target.name==='buyTiming')updateWishDateField();});
wishForm.addEventListener('submit',async event=>{
  event.preventDefault();if(saving||!wishForm.reportValidity())return;let wish;
  try{wish=createWish(Object.fromEntries(new FormData(wishForm)),formState.item||{});}catch(error){showError('#wish-error',error.message);return;}
  const editing=formState.mode==='edit-wish';saving=true;try{if(editing){await updateWish(wish);wishes=wishes.map(item=>item.id===wish.id?wish:item);}else{await addWish(wish);wishes=[...wishes,wish];}saveSnapshot();wishDialog.close();render();channel?.postMessage('changed');notify(editing?'ほしいものを更新しました':'ほしいものを追加しました');}catch{showError('#wish-error','保存できませんでした。');}finally{saving=false;}
});

function openActions(target){actionTarget=target;$('#action-name').textContent=target.item.name;const routine=target.kind==='routine',task=target.kind==='task'&&!target.item.completedAt;$('#add-routine-task').hidden=!routine;$('#add-routine-done').hidden=!routine;$('#complete-with-date').hidden=!task;if(routine)$('#add-routine-task').textContent=target.item.targetList==='shopping'?'買い物に追加':'Todoに追加';$('#action-dialog').showModal();}
$('#add-routine-task').addEventListener('click',async()=>{const target=actionTarget;$('#action-dialog').close();if(target?.kind!=='routine')return;try{const result=await addRoutineTaskNow(target.item.id);if(result.created.length){await refresh();channel?.postMessage('changed');notify(target.item.targetList==='shopping'?'「買い物」に追加しました':'「やること」に追加しました');}else notify('未完了のタスクが既にあります');}catch{notify('追加できませんでした。',{error:true});}});
$('#add-routine-done').addEventListener('click',()=>{const target=actionTarget;$('#action-dialog').close();if(target?.kind==='routine')openRoutineDoneForm(target.item);});
$('#complete-with-date').addEventListener('click',()=>{const target=actionTarget;$('#action-dialog').close();if(target?.kind!=='task')return;completionForm.reset();completionForm.elements.completedDate.value=localDateValue(new Date());$('#completion-name').textContent=target.item.name;showError('#completion-error','');completionDialog.showModal();});
completionForm.addEventListener('submit',async event=>{
  event.preventDefault();if(saving||!completionForm.reportValidity())return;const target=actionTarget;if(target?.kind!=='task')return;
  const value=completionForm.elements.completedDate.value,date=new Date(`${value}T12:00:00`);if(!Number.isFinite(date.getTime())||localDateValue(date)!==value){showError('#completion-error','有効な日付を入力してください。');return;}
  const original=target.item;saving=true;for(const input of completionForm.elements)input.disabled=true;
  try{const updated=await setTaskCompleted(original.id,true,date.getTime());tasks=tasks.map(task=>task.id===original.id?normalizeTask(updated):task);if(original.routineId)routines=await readRoutines();saveSnapshot();completionDialog.close();render();channel?.postMessage('changed');notify('指定した日で「済」に移動しました',{actionLabel:'元に戻す',duration:6000,onAction:async()=>{const restored=await setTaskCompleted(original.id,false);tasks=tasks.map(task=>task.id===original.id?normalizeTask(restored):task);if(original.routineId)routines=await readRoutines();saveSnapshot();render();channel?.postMessage('changed');notify('元に戻しました');}});}catch{showError('#completion-error','保存できませんでした。');}finally{saving=false;for(const input of completionForm.elements)input.disabled=false;}
});
$('#edit-item').addEventListener('click',()=>{const target=actionTarget;$('#action-dialog').close();if(target?.kind==='routine')openRoutineForm(target.item);else if(target?.kind==='template')openTemplateForm(target.item);else if(target?.kind==='wish')openWishForm(target.item);else if(target)openTaskForm({task:target.item});});
$('#delete-item').addEventListener('click',async()=>{const target=actionTarget;if(!target)return;$('#action-dialog').close();try{if(target.kind==='template'){await deleteTemplate(target.item.id);templates=templates.filter(item=>item.id!==target.item.id);}else if(target.kind==='routine'){await deleteRoutine(target.item.id);routines=routines.filter(item=>item.id!==target.item.id);}else if(target.kind==='wish'){await deleteWish(target.item.id);wishes=wishes.filter(item=>item.id!==target.item.id);}else{await deleteTask(target.item.id);tasks=tasks.filter(item=>item.id!==target.item.id);}expanded.delete(target.item.id);saveSnapshot();render();channel?.postMessage('changed');notify(target.kind==='template'?'テンプレートを削除しました':target.kind==='routine'?'ルーティーンを削除しました':target.kind==='wish'?'ほしいものを削除しました':'タスクを削除しました');}catch{notify('削除できませんでした。',{error:true});}});

async function complete(id,completed){
  if(!ready||pending.has(id))return;const original=tasks.find(task=>task.id===id);if(!original)return;pending.add(id);
  const row=list.querySelector(`[data-id="${CSS.escape(id)}"]`),started=performance.now();
  if(completed&&row){row.querySelector('.check-task')?.classList.add('is-done');row.classList.add('completing');}
  try{
    const updated=await setTaskCompleted(id,completed);
    if(completed&&row)await new Promise(resolve=>setTimeout(resolve,Math.max(0,600-(performance.now()-started))));
    tasks=tasks.map(task=>task.id===id?normalizeTask(updated):task);if(original.routineId)routines=await readRoutines();saveSnapshot();render();channel?.postMessage('changed');
    if(completed)notify('タスクを「済」に移動しました',{actionLabel:'元に戻す',duration:6000,onAction:async()=>{const restored=await setTaskCompleted(id,false);tasks=tasks.map(task=>task.id===id?normalizeTask(restored):task);if(original.routineId)routines=await readRoutines();saveSnapshot();render();channel?.postMessage('changed');notify('元に戻しました');}});
    else notify(original.list==='shopping'?'「買い物」に戻しました':'「やること」に戻しました');
  }catch{render();notify('保存できませんでした。',{error:true});}
  finally{pending.delete(id);render();}
}

// スケジュール画面からの保存。成功したら true を返す。
async function scheduleTask(id,next,message=''){
  const previous=tasks.find(task=>task.id===id)?.schedule||null;
  try{
    const updated=await setTaskSchedule(id,next);tasks=tasks.map(task=>task.id===id?normalizeTask(updated):task);saveSnapshot();render();channel?.postMessage('changed');
    if(message)notify(message,{actionLabel:'元に戻す',duration:6000,onAction:()=>scheduleTask(id,previous)});
    return true;
  }catch{render();notify('保存できませんでした。',{error:true});return false;}
}
async function addScheduledTask(name,listName,next){
  try{
    const task=createTask({name,timing:'now',list:listName},{schedule:next}),nextOrder=displayOrderWithNewTask(task);
    await addTask(task,false,nextOrder);tasks=[...tasks,task];displayOrder=nextOrder;saveSnapshot();render();channel?.postMessage('changed');notify('タスクを追加しました');return task.id;
  }catch{notify('保存できませんでした。',{error:true});return null;}
}
async function removeScheduledTask(id){
  const original=tasks.find(task=>task.id===id);if(!original)return;
  try{
    await deleteTask(id);tasks=tasks.filter(task=>task.id!==id);expanded.delete(id);saveSnapshot();render();channel?.postMessage('changed');
    notify('タスクを削除しました',{actionLabel:'元に戻す',duration:6000,onAction:async()=>{try{await restoreTask(original);await refresh();channel?.postMessage('changed');}catch{notify('元に戻せませんでした。',{error:true});}}});
  }catch{render();notify('削除できませんでした。',{error:true});}
}

function csvCell(value){const text=value==null?'':String(value);return /[",\r\n]/.test(text)?`"${text.replaceAll('"','""')}"`:text;}
function exportCsv(){
  const rows=[['record_type','id','name','memo','timing','due_at','list','created_at','completed_at','routine_id','frequency_days','history','last_completed_at','routine_target','buy_timing','buy_date','schedule_type','weekday','month_day','schedule_date','schedule_start','schedule_minutes']];
  for(const task of tasks){const row=['task',task.id,task.name,task.memo,task.timing,task.dueAt??'',task.list,task.createdAt,task.completedAt??'',task.routineId||'','','','','','',''];if(task.schedule){while(row.length<rows[0].indexOf('schedule_date'))row.push('');row.push(...scheduleCells(task.schedule));}rows.push(row);}
  for(const template of templates)rows.push(['template',template.id,template.name,template.memo,'','','',template.createdAt,'','','','','','','','']);
  for(const routine of routines)rows.push(['routine',routine.id,routine.name,routine.memo,'','','',routine.createdAt,'','',routine.frequencyDays,routine.history.join(';'),routine.lastCompletedAt??'',routine.targetList,'','',routine.scheduleType||'interval',routine.weekday??'',routine.monthDay??'']);
  for(const wish of wishes)rows.push(['wish',wish.id,wish.name,wish.memo,'','','',wish.createdAt,'','','','','','',wish.buyTiming,wish.buyDate||'']);
  const blob=new Blob(['\ufeff'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`todo-${localDateValue(new Date())}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('CSVをエクスポートしました');
}
function parseCsv(text){let rows=[],row=[],cell='',quoted=false;for(let i=0;i<text.length;i++){const char=text[i];if(quoted){if(char==='"'&&text[i+1]==='"'){cell+='"';i++;}else if(char==='"')quoted=false;else cell+=char;}else if(char==='"')quoted=true;else if(char===','){row.push(cell);cell='';}else if(char==='\n'){row.push(cell.replace(/\r$/,''));rows.push(row);row=[];cell='';}else cell+=char;}row.push(cell.replace(/\r$/,''));if(row.some(Boolean))rows.push(row);return rows;}
function importedData(text){
  const rows=parseCsv(text.replace(/^\ufeff/,'')),header=rows.shift();if(!header||header[0]!=='record_type')throw new Error('このアプリから出力したCSVを選んでください。');const index=Object.fromEntries(header.map((name,i)=>[name,i])),result={tasks:[],templates:[],routines:[],wishes:[]},routineIds=new Map();
  const get=(row,name)=>row[index[name]]??'';
  for(const row of rows)if(get(row,'record_type')==='routine'){
    const oldId=get(row,'id'),existing={id:crypto.randomUUID(),createdAt:Number(get(row,'created_at'))||Date.now()};
    const history=get(row,'history').split(';').filter(Boolean).map(Number);
    if(history.some(value=>!Number.isFinite(value)))throw new Error('ルーティーンの完了履歴が正しくありません。');
    const routine=createRoutine({name:get(row,'name'),memo:get(row,'memo'),frequencyDays:get(row,'frequency_days'),history,targetList:get(row,'routine_target'),scheduleType:get(row,'schedule_type')||'interval',weekday:get(row,'weekday')||'0',monthDay:get(row,'month_day')||'1'},existing);
    result.routines.push(routine);if(oldId)routineIds.set(oldId,routine.id);
  }
  for(const row of rows){const type=get(row,'record_type'),linkedId=routineIds.get(get(row,'routine_id')),existing={id:crypto.randomUUID(),createdAt:Number(get(row,'created_at'))||Date.now(),...(linkedId?{routineId:linkedId}:{})};
    if(type==='template')result.templates.push(createTemplate({name:get(row,'name'),memo:get(row,'memo')},existing));
    else if(type==='wish')result.wishes.push(createWish({name:get(row,'name'),memo:get(row,'memo'),buyTiming:get(row,'buy_timing'),buyDate:get(row,'buy_date')},existing));
    else if(type==='task'){const timing=get(row,'timing'),due=Number(get(row,'due_at')),date=Number.isFinite(due)?new Date(due):null;const task=createTask({name:get(row,'name'),memo:get(row,'memo'),timing,date:date?localDateValue(date):'',time:date?`${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`:'',list:get(row,'list')},{...existing,schedule:scheduleFromCells(get(row,'schedule_date'),get(row,'schedule_start'),get(row,'schedule_minutes'))});task.completedAt=Number(get(row,'completed_at'))||null;result.tasks.push(task);}}
  return result;
}

$('#add-task').addEventListener('click',()=>view()==='templates'?openTemplateForm():['routines','shopping-routines'].includes(view())?openRoutineForm():view()==='wishes'?openWishForm():openTaskForm());
document.querySelectorAll('.close-task').forEach(button=>button.addEventListener('click',()=>{if(!saving)taskDialog.close();}));document.querySelectorAll('.close-template').forEach(button=>button.addEventListener('click',()=>{if(!saving)templateDialog.close();}));
document.querySelectorAll('.close-routine').forEach(button=>button.addEventListener('click',()=>{if(!saving)routineDialog.close();}));
document.querySelectorAll('.close-routine-done').forEach(button=>button.addEventListener('click',()=>{if(!saving)routineDoneDialog.close();}));document.querySelectorAll('.close-wish').forEach(button=>button.addEventListener('click',()=>{if(!saving)wishDialog.close();}));
$('#close-action').addEventListener('click',()=>$('#action-dialog').close());document.querySelectorAll('.close-completion').forEach(button=>button.addEventListener('click',()=>completionDialog.close()));$('#app-menu').addEventListener('click',()=>$('#menu-dialog').showModal());$('#close-menu').addEventListener('click',()=>$('#menu-dialog').close());
$('#open-templates').addEventListener('click',()=>{$('#menu-dialog').close();location.hash='templates';});$('#open-routines').addEventListener('click',()=>{$('#menu-dialog').close();location.hash='routines';});$('#open-shopping-routines').addEventListener('click',()=>{$('#menu-dialog').close();location.hash='shopping-routines';});$('#open-wishes').addEventListener('click',()=>{$('#menu-dialog').close();location.hash='wishes';});$('#export-csv').addEventListener('click',()=>{exportCsv();$('#menu-dialog').close();});$('#import-csv').addEventListener('click',()=>$('#csv-file').click());
document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{const current=view();if(['todo','shopping'].includes(current))taskFilters[current]=button.dataset.filter;render();}));
$('#csv-file').addEventListener('change',async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;try{const records=importedData(await file.text());await importRecords(records);await refresh();$('#menu-dialog').close();channel?.postMessage('changed');notify(`${records.tasks.length+records.templates.length+records.routines.length+records.wishes.length}件をインポートしました`);}catch(error){notify(error.message||'インポートできませんでした。',{error:true});}});
$('#install-help').addEventListener('click',()=>{$('#menu-dialog').close();$('#help-dialog').showModal();});$('#close-help').addEventListener('click',()=>$('#help-dialog').close());$('#retry-storage').addEventListener('click',()=>location.reload());
window.addEventListener('hashchange',render);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&ready)refresh().catch(()=>notify('データを読み込めませんでした。',{error:true}));});if(channel)channel.onmessage=()=>{if(ready)refresh().catch(()=>{});};setInterval(()=>{if(ready&&document.visibilityState==='visible')refresh().catch(()=>{});},60000);
function updateConnection(){$('#connection-status').textContent=!navigator.onLine?'オフライン・端末に保存します':offlineReady?'オフラインでも使用できます':'オフラインの準備をしています';}
window.addEventListener('online',updateConnection);window.addEventListener('offline',updateConnection);
async function prepareOffline(){if(!('serviceWorker'in navigator))return;try{await navigator.serviceWorker.register('./sw.js',{scope:'./'});await navigator.serviceWorker.ready;offlineReady=true;$('#offline-readiness').textContent='オフラインの準備ができました。';updateConnection();}catch{$('#offline-readiness').textContent='オフラインの準備に失敗しました。オンラインで再読み込みしてください。';}}
function registerTools(){const context=document.modelContext;if(!context?.registerTool)return;const definitions=[{name:'list_tasks',title:'タスク一覧を読む',description:'端末に保存されたタスクを読みます。',inputSchema:{type:'object',properties:{completed:{type:'boolean'},list:{type:'string',enum:['todo','shopping']}},additionalProperties:false},annotations:{readOnlyHint:true},execute:async(input={})=>{await refresh();const listName=input.list||'todo';return orderTasks(tasks,input.completed??false,listName,displayOrder[listName]);}},{name:'create_task',title:'タスクを追加',description:'端末に新しいタスクを保存します。',inputSchema:{type:'object',properties:{name:{type:'string'},memo:{type:'string'},timing:{type:'string',enum:['urgent','now','scheduled','later']},date:{type:'string'},time:{type:'string'},list:{type:'string',enum:['todo','shopping']}},required:['name','timing'],additionalProperties:false},annotations:{readOnlyHint:false},execute:async input=>{const task=createTask(input),nextOrder=displayOrderWithNewTask(task);await addTask(task,false,nextOrder);tasks.push(task);displayOrder=nextOrder;saveSnapshot();render();return task;}}];for(const tool of definitions){try{Promise.resolve(context.registerTool(tool)).catch(()=>{});}catch{}}}
const schedule=createScheduleView({root:$('#schedule'),dialog:$('#slot-dialog'),getData:()=>({tasks,displayOrder}),actions:{schedule:scheduleTask,add:addScheduledTask,remove:removeScheduledTask,complete}});
const startupSnapshot=loadSnapshot();
if(startupSnapshot){tasks=startupSnapshot.tasks.map(normalizeTask);templates=startupSnapshot.templates;routines=(startupSnapshot.routines||[]).map(normalizeRoutine);wishes=startupSnapshot.wishes||[];displayOrder=normalizeDisplayOrder(startupSnapshot.displayOrder);ready=true;}
render();updateConnection();
async function initializeStoredData(){
  try{
    await openDatabase();const [storedTasks,storedTemplates,storedRoutines,storedWishes]=await Promise.all([readTasks(),readTemplates(),readRoutines(),readWishes()]);
    if(!storedTasks.length&&!storedTemplates.length&&!storedRoutines.length&&!storedWishes.length&&startupSnapshot&&(startupSnapshot.tasks.length||startupSnapshot.templates.length||startupSnapshot.routines?.length||startupSnapshot.wishes?.length)){
      await importRecords({...startupSnapshot,routines:startupSnapshot.routines||[],wishes:startupSnapshot.wishes||[]});await saveDisplayOrder(displayOrder);
    }
    await refresh();ready=true;render();registerTools();
  }catch{$('#storage-error').hidden=false;if(!ready){list.innerHTML='<div class="empty-state"><p>保存領域を利用できません</p></div>';list.setAttribute('aria-busy','false');}}
}
initializeStoredData();
prepareOffline();
