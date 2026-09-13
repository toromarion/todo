const DB_NAME = 'hibi-todo';
let connection;
export function openDatabase() {
  if(connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { const db = request.result; db.createObjectStore('tasks', {keyPath:'id'}); db.createObjectStore('meta', {keyPath:'key'}); };
    request.onerror = () => { connection = undefined; reject(request.error); };
    request.onblocked = () => { connection = undefined; reject(new Error('別の画面を閉じて再試行してください。')); };
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); connection = undefined; }; resolve(db); };
  });
  return connection;
}
async function transaction(stores, mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    // Resolve on transaction commit, never on request success alone.
    let tx;
    try { tx = db.transaction(stores, mode); } catch(error) { reject(error); return; }
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error || new Error('保存を中断しました。'));
    tx.onerror = () => {};
    try { action(tx, value => { result = value; }); } catch(error) { tx.abort(); reject(error); }
  });
}
export function readTasks() { return transaction(['tasks'],'readonly',(tx,set) => { tx.objectStore('tasks').getAll().onsuccess = event => set(event.target.result); }); }
export function addTask(task, clearDraft = false) { return transaction(clearDraft?['tasks','meta']:['tasks'],'readwrite',tx => { tx.objectStore('tasks').add(task); if(clearDraft) tx.objectStore('meta').delete('draft'); }); }
export function setTaskCompleted(id, completed) { return transaction(['tasks'],'readwrite',(tx,set) => { const store = tx.objectStore('tasks'), request = store.get(id); request.onsuccess = () => { if(!request.result) { tx.abort(); return; } const updated = {...request.result,completedAt:completed?Date.now():null}; store.put(updated); set(updated); }; }); }
export function readDraft() { return transaction(['meta'],'readonly',(tx,set) => { tx.objectStore('meta').get('draft').onsuccess = event => set(event.target.result?.value); }); }
export function saveDraft(value) { return transaction(['meta'],'readwrite',tx => { tx.objectStore('meta').put({key:'draft',value}); }); }
