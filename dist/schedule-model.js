// タスクの schedule は {date:'YYYY-MM-DD', start:0時からの分, minutes:長さの分}。1日の中に収まる。
const DAY_MINUTES = 1440;
export const SCHEDULE_STEP = 15;
export const SCHEDULE_DEFAULT_MINUTES = 30;

export function normalizeSchedule(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value?.date ?? '');
  if (!match) return null;
  const [year,month,day] = match.slice(1).map(Number), date = new Date(Date.UTC(year,month-1,day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month-1 || date.getUTCDate() !== day) return null;
  const {start,minutes} = value;
  if (!Number.isInteger(start) || !Number.isInteger(minutes) || start < 0 || minutes < 1 || start+minutes > DAY_MINUTES) return null;
  return {date:value.date,start,minutes};
}

export function shiftDate(date, days) {
  const [year,month,day] = date.split('-').map(Number);
  return new Date(Date.UTC(year,month-1,day+days)).toISOString().slice(0,10);
}

export const clockLabel = minutes => `${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
export const spanLabel = ({start,minutes}) => `${clockLabel(start)}–${clockLabel(start+minutes)}`;
export function durationLabel(minutes) {
  if (minutes < 60) return `${minutes}分`;
  return `${Math.floor(minutes/60)}時間${minutes%60 ? `${minutes%60}分` : ''}`;
}
export function shortDateLabel(date, today) {
  if (date === today) return '今日';
  if (date === shiftDate(today,1)) return '明日';
  const [year,month,day] = date.split('-').map(Number);
  return `${year === Number(today.slice(0,4)) ? '' : `${year}/`}${month}/${day}`;
}

export function scheduledOn(tasks, date) {
  return tasks.filter(task => task.schedule?.date === date)
    .sort((a,b) => a.schedule.start-b.schedule.start || b.schedule.minutes-a.schedule.minutes || a.createdAt-b.createdAt || a.id.localeCompare(b.id));
}

// まだ置いていないタスクと、過ぎた日に置いたまま終わっていないタスク。後者もここに出さないと見失う。
export function needsSchedule(task, date, today) {
  return !task.completedAt && (!task.schedule || (task.schedule.date < today && task.schedule.date !== date));
}

// 時間が重なるタスクを横に並べる。scheduledOn の順で渡す。戻り値は id → {column, columns}。
export function layoutSchedule(items) {
  const result = new Map();
  let group = [], groupEnd = 0;
  const flush = () => {
    const ends = [];
    for (const {id,schedule} of group) {
      let column = ends.findIndex(end => end <= schedule.start);
      if (column < 0) column = ends.length;
      ends[column] = schedule.start+schedule.minutes;
      result.set(id,{column,columns:0});
    }
    for (const {id} of group) result.get(id).columns = ends.length;
    group = [];
  };
  for (const item of items) {
    if (group.length && item.schedule.start >= groupEnd) { flush(); groupEnd = 0; }
    group.push(item);
    groupEnd = Math.max(groupEnd,item.schedule.start+item.schedule.minutes);
  }
  flush();
  return result;
}

// from 以降で最初に空いている開始時刻。無ければ、重なっても1日に収まる時刻を返す。
export function freeStart(items, from, minutes = SCHEDULE_DEFAULT_MINUTES) {
  const first = Math.min(Math.ceil(from/SCHEDULE_STEP)*SCHEDULE_STEP,DAY_MINUTES-minutes);
  for (let start = first; start+minutes <= DAY_MINUTES; start += SCHEDULE_STEP) {
    if (!items.some(({schedule}) => start < schedule.start+schedule.minutes && schedule.start < start+minutes)) return start;
  }
  return first;
}

// ドラッグ中の位置（分）から、15分刻みで1日に収まる予定を求める。
export function dragSchedule(schedule, type, minute) {
  const snapped = Math.round(minute/SCHEDULE_STEP)*SCHEDULE_STEP, end = schedule.start+schedule.minutes;
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  if (type === 'top') { const start = clamp(snapped,0,Math.max(0,end-SCHEDULE_STEP)); return {...schedule,start,minutes:end-start}; }
  if (type === 'bottom') return {...schedule,minutes:clamp(snapped,Math.min(DAY_MINUTES,schedule.start+SCHEDULE_STEP),DAY_MINUTES)-schedule.start};
  return {...schedule,start:clamp(snapped,0,DAY_MINUTES-schedule.minutes)};
}

// CSV の schedule_date / schedule_start / schedule_minutes。表計算ソフトで開いて保存した 2026/1/5 や 9:00:00 も読む。
export const scheduleCells = schedule => schedule ? [schedule.date,clockLabel(schedule.start),schedule.minutes] : [];
export function scheduleFromCells(date, start, minutes) {
  if (!date && !start && !minutes) return null;
  const day = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(date.trim()), time = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(start.trim());
  const schedule = day && time && Number(time[2]) < 60 ? normalizeSchedule({date:`${day[1]}-${day[2].padStart(2,'0')}-${day[3].padStart(2,'0')}`,start:Number(time[1])*60+Number(time[2]),minutes:Number(minutes)}) : null;
  if (!schedule) throw new Error('スケジュールの日付・開始・長さが正しくありません。');
  return schedule;
}
