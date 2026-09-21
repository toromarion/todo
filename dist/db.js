const DB_NAME = 'hibi-todo';
let connection;

export function openDatabase() {
  if(connection) return connection;
  connection = new Promise((resolve,reject) => {
    const request = indexedDB.open(DB_NAME,2);
    request.onupgradeneeded = () => {
      const db=request.result;
      if(!db.objectStoreNames.contains('tasks')) db.createObjectStore('tasks',{keyPath:'id'});
      if(!db.objectStoreNames.contains('meta')) db.createObjectStore('meta',{keyPath:'key'});
      if(!db.objectStoreNames.contains('templates')) db.createObjectStore('templates',{keyPath:'id'});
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
export const addTask=(task,clearSavedDraft=false,displayOrder=null)=>transaction(clearSavedDraft||displayOrder?['tasks','meta']:['tasks'],'readwrite',tx=>{tx.objectStore('tasks').add(task);if(clearSavedDraft)tx.objectStore('meta').delete('draft');if(displayOrder)tx.objectStore('meta').put({key:'display-order',value:displayOrder});});
export const updateTask=task=>put('tasks',task);
export const deleteTask=id=>remove('tasks',id);
export const addTemplate=template=>transaction(['templates'],'readwrite',tx=>tx.objectStore('templates').add(template));
export const updateTemplate=template=>put('templates',template);
export const deleteTemplate=id=>remove('templates',id);
export function setTaskCompleted(id,completed){return transaction(['tasks'],'readwrite',(tx,set)=>{const store=tx.objectStore('tasks'),request=store.get(id);request.onsuccess=()=>{if(!request.result){tx.abort();return;}const updated={...request.result,completedAt:completed?Date.now():null};store.put(updated);set(updated);};});}
export function readDraft(){return transaction(['meta'],'readonly',(tx,set)=>{tx.objectStore('meta').get('draft').onsuccess=e=>set(e.target.result?.value);});}
export function saveDraft(value){return transaction(['meta'],'readwrite',tx=>tx.objectStore('meta').put({key:'draft',value}));}
export function clearDraft(){return transaction(['meta'],'readwrite',tx=>tx.objectStore('meta').delete('draft'));}
export function readDisplayOrder(){return transaction(['meta'],'readonly',(tx,set)=>{tx.objectStore('meta').get('display-order').onsuccess=e=>set(e.target.result?.value);});}
export function saveDisplayOrder(value){return transaction(['meta'],'readwrite',tx=>tx.objectStore('meta').put({key:'display-order',value}));}
export function importRecords(records){return transaction(['tasks','templates'],'readwrite',tx=>{for(const task of records.tasks)tx.objectStore('tasks').add(task);for(const template of records.templates)tx.objectStore('templates').add(template);});}
