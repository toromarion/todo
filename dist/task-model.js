export function localDateValue(date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
export function createTask(input) {
  if(!input || typeof input.name !== 'string' || !input.name.trim()) throw new Error('タスク名を入力してください。');
  if(input.name.trim().length > 200) throw new Error('タスク名は200文字以内で入力してください。');
  if(typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || typeof input.time !== 'string' || !/^\d{2}:\d{2}$/.test(input.time)) throw new Error('期限の日付と時刻を入力してください。');
  const due = new Date(`${input.date}T${input.time}:00`);
  if(!Number.isFinite(due.getTime()) || localDateValue(due) !== input.date || `${String(due.getHours()).padStart(2,'0')}:${String(due.getMinutes()).padStart(2,'0')}` !== input.time) throw new Error('有効な期限の日付と時刻を入力してください。');
  if(input.memo !== undefined && (typeof input.memo !== 'string' || input.memo.length > 10000)) throw new Error('メモは10,000文字以内で入力してください。');
  return {id:crypto.randomUUID(),name:input.name.trim(),dueAt:due.getTime(),memo:input.memo || '',createdAt:Date.now(),completedAt:null};
}
export function orderTasks(tasks, completed = false) { return tasks.filter(task => Boolean(task.completedAt) === completed).sort((a,b) => completed ? b.completedAt-a.completedAt || a.createdAt-b.createdAt || a.id.localeCompare(b.id) : a.dueAt-b.dueAt || a.createdAt-b.createdAt || a.id.localeCompare(b.id)); }
export function dueLabel(timestamp, now = new Date()) {
  const due = new Date(timestamp), today = localDateValue(due) === localDateValue(now), tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate()+1);
  const isTomorrow = localDateValue(due) === localDateValue(tomorrow);
  const day = today ? '今日' : isTomorrow ? '明日' : new Intl.DateTimeFormat('ja-JP',{year:due.getFullYear()===now.getFullYear()?undefined:'numeric',month:'numeric',day:'numeric',weekday:'short'}).format(due);
  const time = new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit',hour12:false}).format(due), overdue = timestamp < now.getTime();
  return {text:`${day} ${time}${overdue ? ' · 期限超過' : ''}`,status:overdue?'overdue':today?'today-due':''};
}
