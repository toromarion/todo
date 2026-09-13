export function localDateValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

export function normalizeTask(task) {
  const timing = ['now','scheduled','later'].includes(task?.timing) ? task.timing : Number.isFinite(task?.dueAt) ? 'scheduled' : 'later';
  return {...task, timing, dueAt: timing === 'scheduled' && Number.isFinite(task?.dueAt) ? task.dueAt : null, list: task?.list === 'shopping' ? 'shopping' : 'todo'};
}

function dueFromInput(input) {
  if(typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || typeof input.time !== 'string' || !/^\d{2}:\d{2}$/.test(input.time)) throw new Error('期限の日付と時刻を入力してください。');
  const due = new Date(`${input.date}T${input.time}:00`);
  if(!Number.isFinite(due.getTime()) || localDateValue(due) !== input.date || `${String(due.getHours()).padStart(2,'0')}:${String(due.getMinutes()).padStart(2,'0')}` !== input.time) throw new Error('有効な期限の日付と時刻を入力してください。');
  return due.getTime();
}

export function createTask(input, existing = {}) {
  if(!input || typeof input.name !== 'string' || !input.name.trim()) throw new Error('タスク名を入力してください。');
  if(input.name.trim().length > 200) throw new Error('タスク名は200文字以内で入力してください。');
  if(!['now','scheduled','later'].includes(input.timing)) throw new Error('「すぐ」「期限」「あとで」のいずれか1つを選んでください。');
  if(input.memo !== undefined && (typeof input.memo !== 'string' || input.memo.length > 10000)) throw new Error('メモは10,000文字以内で入力してください。');
  const dueAt = input.timing === 'scheduled' ? dueFromInput(input) : null;
  return {
    id: existing.id || crypto.randomUUID(), name: input.name.trim(), memo: input.memo || '', timing: input.timing,
    dueAt, list: input.list === 'shopping' ? 'shopping' : existing.list === 'shopping' ? 'shopping' : 'todo',
    createdAt: Number.isFinite(existing.createdAt) ? existing.createdAt : Date.now(), completedAt: existing.completedAt ?? null
  };
}

export function createTemplate(input, existing = {}) {
  if(!input || typeof input.name !== 'string' || !input.name.trim()) throw new Error('タスク名を入力してください。');
  if(input.name.trim().length > 200) throw new Error('タスク名は200文字以内で入力してください。');
  if(input.memo !== undefined && (typeof input.memo !== 'string' || input.memo.length > 10000)) throw new Error('メモは10,000文字以内で入力してください。');
  return {id:existing.id || crypto.randomUUID(), name:input.name.trim(), memo:input.memo || '', createdAt:Number.isFinite(existing.createdAt)?existing.createdAt:Date.now()};
}

export function orderTasks(tasks, completed = false, list = 'todo') {
  const normalized = tasks.map(normalizeTask).filter(task => Boolean(task.completedAt) === completed && (completed || task.list === list));
  return normalized.sort((a,b) => {
    if(completed) return b.completedAt-a.completedAt || a.createdAt-b.createdAt || a.id.localeCompare(b.id);
    const rank = {now:0,scheduled:1,later:2};
    return rank[a.timing]-rank[b.timing] || (a.timing === 'scheduled' ? a.dueAt-b.dueAt : a.createdAt-b.createdAt) || a.id.localeCompare(b.id);
  });
}

export function orderTemplates(templates) { return [...templates].sort((a,b) => a.createdAt-b.createdAt || a.id.localeCompare(b.id)); }

export function dueLabel(timestamp, now = new Date()) {
  const due = new Date(timestamp), today = localDateValue(due) === localDateValue(now), tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate()+1);
  const isTomorrow = localDateValue(due) === localDateValue(tomorrow);
  const day = today ? '今日' : isTomorrow ? '明日' : new Intl.DateTimeFormat('ja-JP',{year:due.getFullYear()===now.getFullYear()?undefined:'numeric',month:'numeric',day:'numeric',weekday:'short'}).format(due);
  const time = new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit',hour12:false}).format(due);
  return {text:`${day} ${time}`,status:timestamp < now.getTime()?'overdue':today?'today-due':''};
}
