import {openDatabase, readTasks, addTask, setTaskCompleted, readDraft, saveDraft} from './db.js';
import {createTask, orderTasks, localDateValue, dueLabel} from './task-model.js';
const $ = selector => document.querySelector(selector);
const dialog = $('#task-dialog'), form = $('#task-form'), list = $('#task-list');
let tasks = [], expanded = new Set(), ready = false, saving = false, draftQueue = Promise.resolve(), toastTimer, offlineReady = false;
const pending = new Set();
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('hibi-todo-changes') : null;
const view = () => location.hash === '#done' ? 'done' : 'todo';
const svg = paths => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const calendar = svg('<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v4m8-4v4M4 11h16"/>');
const chevron = svg('<path d="m7 10 5 5 5-5"/>');
function notify(message, error = false) {
  clearTimeout(toastTimer); $('#toast-message').textContent = message;
  $('#toast').classList.toggle('error', error); $('#toast').hidden = false;
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, error ? 7000 : 3500);
}
function render() {
  const done = view() === 'done', visible = orderTasks(tasks, done);
  $('#today').textContent = new Intl.DateTimeFormat('ja-JP', {month:'long', day:'numeric', weekday:'long'}).format(new Date());
  $('#page-title').replaceChildren(document.createTextNode(done ? '済' : 'やること'));
  const dot = document.createElement('span'); dot.className = 'heading-dot'; dot.textContent = '.'; $('#page-title').append(dot);
  $('#page-description').textContent = done ? 'できたことを、ここに。' : 'ひとつずつ、進めていこう。';
  $('#todo-count').textContent = tasks.filter(t => !t.completedAt).length;
  $('#done-count').textContent = tasks.filter(t => t.completedAt).length;
  $('#list-count').textContent = visible.length;
  $('#list-heading').firstChild.textContent = done ? '完了したタスク ' : 'すべてのタスク ';
  $('#sort-label').lastChild.textContent = done ? '完了した順（新しい順）' : '期限が早い順';
  $('#list-hint').textContent = done ? 'チェックを外すと「やること」に戻せます。' : 'タスク名をタップすると、メモが開きます。';
  document.querySelectorAll('[data-view]').forEach(link => { const active = link.dataset.view === view(); link.classList.toggle('active', active); if(active) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current'); });
  list.replaceChildren(); list.setAttribute('aria-busy', String(!ready)); $('#add-task').disabled = !ready;
  if (!ready) { list.innerHTML = '<div class="empty-state"><div class="empty-icon" aria-hidden="true">…</div><h3>タスクを読み込んでいます</h3></div>'; return; }
  if (!visible.length) {
    list.innerHTML = done
      ? '<div class="empty-state"><div class="empty-icon" aria-hidden="true">✓</div><h3>できたことが、ここに並びます。</h3><p>完了したタスクをいつでも振り返れます。</p></div>'
      : '<div class="empty-state"><div class="empty-icon" aria-hidden="true">✓</div><h3>ここから、今日の一歩を。</h3><p>やることを追加して、頭の中をすっきり。<br>タスクは期限が早い順に並びます。</p><button class="secondary" id="empty-add">タスクを追加</button></div>';
    $('#empty-add')?.addEventListener('click', openForm); return;
  }
  for (const task of visible) {
    const row = document.createElement('article'); row.className = 'task-row'; row.dataset.id = task.id;
    const check = document.createElement('button'); check.type = 'button'; check.className = `check-task${done ? ' is-done' : ''}`;
    check.setAttribute('role', 'checkbox'); check.setAttribute('aria-checked', String(done)); check.setAttribute('aria-label', `${task.name}を${done ? '未完了に戻す' : '完了にする'}`); check.disabled = pending.has(task.id);
    check.addEventListener('click', () => complete(task.id, !done).catch(() => {}));
    const content = document.createElement('div');
    const title = document.createElement('button'); title.className = 'task-title-button'; title.type = 'button'; title.setAttribute('aria-expanded', String(expanded.has(task.id))); title.setAttribute('aria-controls', `memo-${task.id}`);
    const name = document.createElement('span'); name.textContent = task.name; title.append(name); title.insertAdjacentHTML('beforeend', chevron);
    const meta = document.createElement('div'); meta.className = 'task-meta';
    const due = document.createElement('span'), dateInfo = dueLabel(task.dueAt); due.className = `due-date ${done ? '' : dateInfo.status}`; due.innerHTML = calendar;
    const dueText = document.createElement('span'); dueText.textContent = (done ? '期限 ' : '') + dateInfo.text; due.append(dueText); meta.append(due);
    if(task.memo) { const indicator = document.createElement('span'); indicator.className = 'memo-indicator'; indicator.textContent = 'メモあり'; meta.append(indicator); }
    const memo = document.createElement('p'); memo.id = `memo-${task.id}`; memo.className = 'task-memo'; memo.textContent = task.memo || 'メモはありません。'; memo.hidden = !expanded.has(task.id);
    title.addEventListener('click', () => { if(expanded.has(task.id)) expanded.delete(task.id); else expanded.add(task.id); memo.hidden = !expanded.has(task.id); title.setAttribute('aria-expanded', String(!memo.hidden)); });
    content.append(title, meta, memo); row.append(check, content); list.append(row);
  }
}
async function refresh() { tasks = await readTasks(); render(); }
async function complete(id, completed) {
  if (!ready) throw new Error('保存領域の準備ができていません。');
  if (typeof id !== 'string' || typeof completed !== 'boolean') throw new Error('タスクIDと完了状態を確認してください。');
  if(pending.has(id)) throw new Error('このタスクを保存中です。');
  const activeRow = document.activeElement?.closest('.task-row');
  const focusedIndex = activeRow?.dataset.id === id ? [...list.children].indexOf(activeRow) : -1;
  pending.add(id); render();
  try {
    const updated = await setTaskCompleted(id, completed);
    tasks = tasks.map(task => task.id === id ? updated : task); render(); channel?.postMessage('changed');
    notify(completed ? 'タスクを「済」に移動しました' : '「やること」に戻しました');
    if (focusedIndex >= 0) { const rows = list.querySelectorAll('.check-task'); (rows[Math.min(focusedIndex, rows.length - 1)] || $('#empty-add') || $('#add-task')).focus(); }
    return {id, completed};
  } catch(error) { notify('保存できませんでした。空き容量や保存設定を確認してください。', true); throw error; }
  finally { pending.delete(id); list.querySelectorAll('.check-task').forEach(button => button.disabled = pending.has(button.closest('.task-row').dataset.id)); }
}
function defaultDraft() { const next = new Date(); next.setHours(next.getHours() + 1, 0, 0, 0); return {name:'', date:localDateValue(next), time:`${String(next.getHours()).padStart(2,'0')}:00`, memo:''}; }
function formValues() { return Object.fromEntries(new FormData(form)); }
function showFormError(message) { $('#form-error').textContent = message; $('#form-error').hidden = !message; }
async function openForm() {
  if (!ready || dialog.open) return;
  try { await draftQueue.catch(() => {}); const draft = await readDraft() || defaultDraft(); for(const field of ['name','date','time','memo']) form.elements.namedItem(field).value = draft[field] || ''; showFormError(''); dialog.showModal(); $('#task-name').focus(); }
  catch { notify('登録画面を開けませんでした。もう一度お試しください。', true); }
}
function queueDraft() {
  const draft = formValues(); draftQueue = draftQueue.catch(() => {}).then(() => saveDraft(draft));
  draftQueue.catch(() => showFormError('入力内容の一時保存に失敗しました。画面を閉じず、空き容量や保存設定を確認してください。'));
}
async function createAndRefresh(input) {
  if (!ready) throw new Error('保存領域の準備ができていません。');
  const task = createTask(input); await addTask(task); tasks = [...tasks, task]; render(); channel?.postMessage('changed'); return task;
}
form.addEventListener('input', queueDraft);
form.addEventListener('submit', async event => {
  event.preventDefault(); if(saving || !form.reportValidity()) return;
  let task; try { task = createTask(formValues()); } catch(error) { showFormError(error.message); return; }
  saving = true; showFormError(''); for(const input of form.elements) input.disabled = true; $('#save-task').textContent = '保存中…';
  try {
    await draftQueue.catch(() => {}); await addTask(task, true);
    dialog.close(); form.reset(); if(location.hash !== '#todo') location.hash = 'todo';
    tasks = [...tasks, task]; render(); channel?.postMessage('changed'); notify('タスクを追加しました');
    if(navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  } catch { showFormError('保存できませんでした。入力は残っています。端末の空き容量や保存設定を確認して、もう一度お試しください。'); }
  finally { saving = false; for(const input of form.elements) input.disabled = false; $('#save-task').textContent = '追加する'; }
});
$('#add-task').addEventListener('click', openForm);
document.querySelectorAll('.close-dialog').forEach(button => button.addEventListener('click', () => { if(!saving) dialog.close(); }));
dialog.addEventListener('cancel', event => { if(saving) event.preventDefault(); });
$('#install-help').addEventListener('click', () => $('#help-dialog').showModal());
$('#close-help').addEventListener('click', () => $('#help-dialog').close());
$('#retry-storage').addEventListener('click', () => location.reload());
window.addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible' && ready) refresh().catch(() => notify('タスクを読み込めませんでした。', true)); });
if(channel) channel.onmessage = () => { if(ready) refresh().catch(() => {}); };
setInterval(() => { if(ready && !dialog.open && document.visibilityState === 'visible') render(); }, 60000);
function updateConnection() { $('#connection-status').textContent = !navigator.onLine ? 'オフライン・端末に保存します' : offlineReady ? 'オフラインでも、いつも通り。' : 'オフラインの準備をしています'; }
window.addEventListener('online', updateConnection); window.addEventListener('offline', updateConnection);
async function prepareOffline() {
  if(!('serviceWorker' in navigator)) { $('#offline-readiness').textContent = 'この環境ではオフライン起動を利用できません。HTTPSでアプリを開いてください。'; return; }
  try { await navigator.serviceWorker.register('./sw.js', {scope:'./'}); await navigator.serviceWorker.ready; offlineReady = true; $('#offline-readiness').textContent = 'オフラインの準備ができました。通信がなくても起動・登録・チェックできます。'; updateConnection(); }
  catch { $('#offline-readiness').textContent = 'オフラインの準備に失敗しました。オンラインで再読み込みしてください。'; $('#connection-status').textContent = 'オフライン起動の準備は未完了です'; }
}
function registerTools() {
  const context = document.modelContext; if(!context?.registerTool) return;
  const lifecycle = new AbortController();
  const definitions = [
    {name:'list_tasks', title:'タスク一覧を読む', description:'この端末に保存されたタスクを期限順で読みます。', inputSchema:{type:'object',properties:{completed:{type:'boolean'}},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true},execute:async(input={})=>{if(input.completed !== undefined && typeof input.completed !== 'boolean') throw new Error('completed must be boolean'); await refresh(); return orderTasks(tasks, input.completed ?? false);}},
    {name:'create_task', title:'タスクを追加', description:'名前・期限の日付と時刻・メモを使い、この端末に新しいタスクを保存します。', inputSchema:{type:'object',properties:{name:{type:'string',maxLength:200},date:{type:'string',description:'YYYY-MM-DD'},time:{type:'string',description:'HH:mm'},memo:{type:'string',maxLength:10000}},required:['name','date','time'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},execute:async input=>{const task = await createAndRefresh(input); notify('タスクを追加しました'); return {id:task.id,name:task.name,dueAt:task.dueAt};}},
    {name:'set_task_completed', title:'タスクの完了状態を変更', description:'タスクを「済」に移動するか、「やること」に戻します。',inputSchema:{type:'object',properties:{id:{type:'string'},completed:{type:'boolean'}},required:['id','completed'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:false},execute:input=>complete(input.id,input.completed)}
  ];
  for(const tool of definitions) { try { Promise.resolve(context.registerTool(tool,{signal:lifecycle.signal})).catch(() => {}); } catch {} }
}
render(); updateConnection(); prepareOffline();
try { await openDatabase(); tasks = await readTasks(); ready = true; render(); registerTools(); }
catch { $('#storage-error').hidden = false; list.innerHTML = '<div class="empty-state"><h3>保存領域を利用できません</h3><p>上の案内をご確認ください。</p></div>'; list.setAttribute('aria-busy','false'); }
