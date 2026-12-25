import {isRoutineDue,routineTask,updateRoutineHistory} from './routine-model.js';

const DB_NAME = 'todo/data';
let connection;

export function openDatabase() {
  if(connection) return connection;
  connection = new Promise((resolve,reject) => {
    const request = indexedDB.open(DB_NAME,4);
    request.onupgradeneeded = () => {
      const db=request.result;
      if(!db.objectStoreNames.contains('tasks')) db.createObjectStore('tasks',{keyPath:'id'});
      if(!db.objectStoreNames.contains('meta')) db.createObjectStore('meta',{keyPath:'key'});
      if(!db.objectStoreNames.contains('templates')) db.createObjectStore('templates',{keyPath:'id'});
      if(!db.objectStoreNames.contains('routines')) db.createObjectStore('routines',{keyPath:'id'});
      if(!db.objectStoreNames.contains('wishes')) db.createObjectStore('wishes',{keyPath:'id'});
    };
    request.onerror=()=>{connection=undefined;reject(request.error);};
    request.onblocked=()=>{connection=undefined;reject(new Error('別の画面を閉じて再試行してください。'));};
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();connection=undefined;};resolve(db);};
  });
  return connection;
}

async function transaction(stores,mode,action) {
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{
    let tx; try{tx=db.transaction(stores,mode);}catch(error){reject(error);return;}
    let result;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(tx.error||new Error('保存を中断しました。'));
    tx.onerror=()=>{};
    try{action(tx,value=>{result=value;});}catch(error){tx.abort();reject(error);}
  });
}

const readAll = store => transaction([store],'readonly',(tx,set)=>{tx.objectStore(store).getAll().onsuccess=e=>set(e.target.result);});
const put = (store,value) => transaction([store],'readwrite',tx=>tx.objectStore(store).put(value));
const remove = (store,id) => transaction([store],'readwrite',tx=>tx.objectStore(store).delete(id));
export const readTasks=()=>readAll('tasks');
export const readTemplates=()=>readAll('templates');
export const readRoutines=()=>readAll('routines');
export const readWishes=()=>readAll('wishes');
export const addTask=(task,clearSavedDraft=false,displayOrder=null)=>transaction(clearSavedDraft||displayOrder?['tasks','meta']:['tasks'],'readwrite',tx=>{tx.objectStore('tasks').add(task);if(clearSavedDraft)tx.objectStore('meta').delete('draft');if(displayOrder)tx.objectStore('meta').put({key:'display-order',value:displayOrder});});
export const addTaskFromWish=(task,wishId,displayOrder)=>transaction(['tasks','wishes','meta'],'readwrite',tx=>{tx.objectStore('tasks').add(task);tx.objectStore('wishes').delete(wishId);tx.objectStore('meta').put({key:'display-order',value:displayOrder});});
export const updateTask=task=>put('tasks',task);
export const deleteTask=id=>remove('tasks',id);
export const addTemplate=template=>transaction(['templates'],'readwrite',tx=>tx.objectStore('templates').add(template));
export const updateTemplate=template=>put('templates',template);
export const deleteTemplate=id=>remove('templates',id);
export const addRoutine=routine=>transaction(['routines'],'readwrite',tx=>tx.objectStore('routines').add(routine));
export const updateRoutine=routine=>put('routines',routine);
export const deleteRoutine=id=>remove('routines',id);
export const addWish=wish=>transaction(['wishes'],'readwrite',tx=>tx.objectStore('wishes').add(wish));
export const updateWish=wish=>put('wishes',wish);
export const deleteWish=id=>remove('wishes',id);
export function setTaskCompleted(id,completed,completedAt=Date.now()){return transaction(['tasks','routines'],'readwrite',(tx,set)=>{
  const store=tx.objectStore('tasks'),request=store.get(id);
  request.onsuccess=()=>{
    const previous=request.result;if(!previous){tx.abort();return;}
    if(Boolean(previous.completedAt)===completed){set(previous);return;}
    const updated={...previous,completedAt:completed?completedAt:null};store.put(updated);set(updated);
    if(previous.routineId){const routines=tx.objectStore('routines'),routineRequest=routines.get(previous.routineId);
      routineRequest.onsuccess=()=>{if(routineRequest.result)routines.put(updateRoutineHistory(routineRequest.result,completed?updated.completedAt:previous.completedAt,!completed));};}
  };
});}
// スケジュールだけを書き換える。別の画面での完了や編集を、古い内容で上書きしない。
export function setTaskSchedule(id,schedule){return transaction(['tasks'],'readwrite',(tx,set)=>{
  const store=tx.objectStore('tasks'),request=store.get(id);
  request.onsuccess=()=>{
    if(!request.result){tx.abort();return;}
    const updated={...request.result};if(schedule)updated.schedule=schedule;else delete updated.schedule;
    store.put(updated);set(updated);
  };
});}
// 削除の取り消し。その間に同じルーティーンから自動登録された未完了タスクがあれば、重複しないよう置き換える。
export function restoreTask(task){return transaction(['tasks'],'readwrite',tx=>{
  const store=tx.objectStore('tasks'),request=store.getAll();
  request.onsuccess=()=>{if(task.routineId&&!task.completedAt)for(const item of request.result)if(item.routineId===task.routineId&&!item.completedAt)store.delete(item.id);store.put(task);};
});}
export function addCompletedRoutineTask(task,completedAt){return transaction(['tasks','routines'],'readwrite',(tx,set)=>{
  const request=tx.objectStore('routines').get(task.routineId);
  request.onsuccess=()=>{if(!request.result){tx.abort();return;}const completed={...task,completedAt};tx.objectStore('tasks').add(completed);tx.objectStore('routines').put(updateRoutineHistory(request.result,completedAt));set(completed);};
});}
export function readDraft(){return transaction(['meta'],'readonly',(tx,set)=>{tx.objectStore('meta').get('draft').onsuccess=e=>set(e.target.result?.value);});}
export function saveDraft(value){return transaction(['meta'],'readwrite',tx=>tx.objectStore('meta').put({key:'draft',value}));}
export function clearDraft(){return transaction(['meta'],'readwrite',tx=>tx.objectStore('meta').delete('draft'));}
export function readDisplayOrder(){return transaction(['meta'],'readonly',(tx,set)=>{tx.objectStore('meta').get('display-order').onsuccess=e=>set(e.target.result?.value);});}
export function saveDisplayOrder(value){return transaction(['meta'],'readwrite',tx=>tx.objectStore('meta').put({key:'display-order',value}));}
export function importRecords(records){const withRoutines=Array.isArray(records.routines)&&records.routines.length,withWishes=Array.isArray(records.wishes)&&records.wishes.length;const stores=['tasks','templates',...(withRoutines?['routines']:[]),...(withWishes?['wishes']:[])];return transaction(stores,'readwrite',tx=>{for(const task of records.tasks)tx.objectStore('tasks').add(task);for(const template of records.templates)tx.objectStore('templates').add(template);if(withRoutines)for(const routine of records.routines)tx.objectStore('routines').add(routine);if(withWishes)for(const wish of records.wishes)tx.objectStore('wishes').add(wish);});}

function createRoutineTasks(selectedId=null,now=Date.now()) {
  return transaction(['tasks','routines','meta'],'readwrite',(tx,set)=>{
    const taskRequest=tx.objectStore('tasks').getAll(),routineRequest=tx.objectStore('routines').getAll(),orderRequest=tx.objectStore('meta').get('display-order');
    let remaining=3;const ready=()=>{if(--remaining)return;
      const tasks=taskRequest.result,routines=routineRequest.result;
      const pending=new Set(tasks.filter(task=>!task.completedAt&&task.routineId).map(task=>task.routineId));
      const created=[];
      for(const routine of routines){if(selectedId&&routine.id!==selectedId)continue;
        if(pending.has(routine.id)||(!selectedId&&!isRoutineDue(routine,now)))continue;
        const task=routineTask(routine,now);tx.objectStore('tasks').add(task);created.push(task);pending.add(routine.id);
      }
      if(created.length){const order=orderRequest.result?.value||{todo:[],shopping:[],templates:[]};
        const todo=created.filter(task=>task.list==='todo').map(task=>task.id),shopping=created.filter(task=>task.list==='shopping').map(task=>task.id);
        const next={...order,todo:[...todo,...(Array.isArray(order.todo)?order.todo:[])],shopping:[...shopping,...(Array.isArray(order.shopping)?order.shopping:[])]};
        tx.objectStore('meta').put({key:'display-order',value:next});set({created,displayOrder:next});}
      else set({created:[],displayOrder:orderRequest.result?.value||null});
    };
    taskRequest.onsuccess=ready;routineRequest.onsuccess=ready;orderRequest.onsuccess=ready;
  });
}
export const materializeDueRoutines=(now=Date.now())=>createRoutineTasks(null,now);
export const addRoutineTaskNow=id=>createRoutineTasks(id);
