import {localDateValue,orderTasks} from './task-model.js';
import {SCHEDULE_DEFAULT_MINUTES,shiftDate,clockLabel,spanLabel,durationLabel,shortDateLabel,scheduledOn,needsSchedule,layoutSchedule,freeStart,dragSchedule} from './schedule-model.js';

// スケジュール画面。描画と指の操作だけを受け持ち、保存は app.js から渡される actions に任せる。
export function createScheduleView({root,dialog,getData,actions}) {
  const HOUR_HEIGHT=72,PX=HOUR_HEIGHT/60,WEEKDAYS='日月火水木金土';
  const icon=paths=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>`&#${char.charCodeAt(0)};`);
  const find=selector=>root.querySelector(selector);
  const todayKey=()=>localDateValue(new Date());
  const minuteNow=()=>{const now=new Date();return now.getHours()*60+now.getMinutes();};
  const minuteOf=timestamp=>{const date=new Date(timestamp);return date.getHours()*60+date.getMinutes();};
  const localDay=key=>{const [year,month,day]=key.split('-').map(Number);return new Date(year,month-1,day);};
  const longDate=key=>{const date=localDay(key);return `${date.getMonth()+1}月${date.getDate()}日（${WEEKDAYS[date.getDay()]}）`;};

  let mode='day',lastToday=todayKey(),date=lastToday,filter='all',selected=null,newList='todo',slotStart=0;
  let painted='',paintedFoot='',scrollDate='',scrollTop=0,press=null,drag=null,ignoreClickUntil=0;

  const taskById=id=>getData().tasks.find(task=>task.id===id);
  const colorOf=task=>task.timing==='urgent'?'urgent':task.timing==='later'?'later':task.list;
  const sizeOf=minutes=>minutes*PX<26?'sc-tiny':minutes*PX<48?'sc-small':'';
  function waiting(){
    const {tasks,displayOrder}=getData(),today=todayKey();
    return ['todo','shopping'].flatMap(list=>orderTasks(tasks,false,list,displayOrder[list])).filter(task=>needsSchedule(task,date,today));
  }
  function note(task){
    if(task.schedule)return `${shortDateLabel(task.schedule.date,todayKey())} の残り`;
    if(task.timing==='scheduled')return `期限 ${shortDateLabel(localDateValue(new Date(task.dueAt)),todayKey())} ${clockLabel(minuteOf(task.dueAt))}`;
    return `${{urgent:'緊急',now:'すぐ',later:'あとで'}[task.timing]}${task.list==='shopping'?'・買い物':''}`;
  }

  function toolbar(title){
    return `<div class="sc-bar"><div class="sc-modes" role="group" aria-label="表示の切り替え"><button type="button" data-sc-mode="month" aria-pressed="${mode==='month'}">月</button><button type="button" data-sc-mode="day" aria-pressed="${mode==='day'}">日</button></div><h1>${title}</h1><button type="button" class="sc-today" data-sc-act="today">今日</button><button type="button" class="sc-arrow" data-sc-act="previous" aria-label="${mode==='day'?'前の日':'前の月'}">${icon('<path d="m14 7-5 5 5 5"/>')}</button><button type="button" class="sc-arrow" data-sc-act="next" aria-label="${mode==='day'?'次の日':'次の月'}">${icon('<path d="m10 7 5 5-5 5"/>')}</button></div>`;
  }
  function block(task,{column,columns}){
    const {start,minutes}=task.schedule,done=Boolean(task.completedAt),name=escapeHtml(task.name);
    return `<div class="sc-block sc-${colorOf(task)} ${sizeOf(minutes)}${columns>1?' sc-narrow':''}${done?' sc-done':''}" data-sc-task="${escapeHtml(task.id)}" tabindex="0" role="group" aria-label="${name} ${spanLabel(task.schedule)}" style="top:${start*PX}px;height:${minutes*PX-2}px;left:${column/columns*100}%;width:calc(${100/columns}% - ${columns>1?3:0}px)"><button type="button" class="sc-check" role="checkbox" aria-checked="${done}" aria-label="${name}を${done?'未完了に戻す':'完了にする'}"></button><div class="sc-text"><b>${name}</b><small>${spanLabel(task.schedule)}</small></div><button type="button" class="sc-grip" tabindex="-1" aria-label="${name}の時間を動かす">${icon('<path d="M6 8h12M6 12h12M6 16h12"/>')}</button><div class="sc-edge sc-edge-top"></div><div class="sc-edge sc-edge-bottom"></div></div>`;
  }

  function paintDay(){
    const {tasks}=getData(),items=scheduledOn(tasks,date),columns=layoutSchedule(items),today=todayKey();
    if(selected&&!items.some(task=>task.id===selected))selected=null;
    const dues=tasks.filter(task=>!task.completedAt&&task.timing==='scheduled'&&localDateValue(new Date(task.dueAt))===date).sort((a,b)=>a.dueAt-b.dueAt);
    const day=localDay(date);
    const html=toolbar(`${day.getMonth()+1}/${day.getDate()}（${WEEKDAYS[day.getDay()]}）`)
      +(dues.length?`<div class="sc-dues">${dues.map(task=>`<span>期限 ${clockLabel(minuteOf(task.dueAt))}　${escapeHtml(task.name)}</span>`).join('')}</div>`:'')
      +`<div class="sc-day"><div class="sc-scroll"><div class="sc-line">${Array.from({length:25},(_,hour)=>`<div class="sc-hour${hour===24?' sc-hour-end':''}" style="top:${hour*HOUR_HEIGHT}px"><span>${hour}:00</span></div>`).join('')}<div class="sc-lane">${items.map(task=>block(task,columns.get(task.id))).join('')}</div>${date===today?'<div class="sc-now"></div>':''}</div></div><div class="sc-pill" aria-hidden="true" hidden></div></div><div class="sc-foot"></div>`;
    if(html!==painted){
      root.innerHTML=html;painted=html;paintedFoot='';
      const scroll=find('.sc-scroll');
      paintFoot();
      if(scrollDate!==date){const first=items.find(task=>!task.completedAt)||items[0];scrollDate=date;scrollTop=Math.max(0,date===today?minuteNow()*PX-120:first?first.schedule.start*PX-60:8*HOUR_HEIGHT);}
      scroll.scrollTop=scrollTop;scroll.addEventListener('scroll',()=>{scrollTop=scroll.scrollTop;},{passive:true});
    }else paintFoot();
    markSelected();moveNow();
  }
  function paintFoot(){
    const foot=find('.sc-foot');if(!foot)return;
    const task=selected&&taskById(selected);let html;
    if(task)html=`<div class="sc-panel"><div class="sc-panel-top"><div><h2>${escapeHtml(task.name)}</h2><p>${spanLabel(task.schedule)}　${durationLabel(task.schedule.minutes)}</p></div><button type="button" class="icon-button" data-sc-act="unselect" aria-label="選択をやめる">×</button></div><div class="sc-actions"><button type="button" class="sc-main-action" data-sc-act="complete">${task.completedAt?'未完了へ':'済にする'}</button><label>別の日へ<input type="date" class="sc-move-date" value="${task.schedule.date}" aria-label="別の日へ移す"></label><button type="button" data-sc-act="unschedule">時間を外す</button><button type="button" class="sc-delete" data-sc-act="delete">削除</button></div></div>`;
    else{
      const all=waiting(),shown=all.filter(item=>filter==='all'||item.list===filter);
      html=`<div class="sc-foot-heading"><strong>時間が未定 ${all.length}件</strong>${[['all','すべて'],['todo','やること'],['shopping','買い物']].map(([key,label])=>`<button type="button" data-sc-filter="${key}" aria-pressed="${filter===key}">${label}</button>`).join('')}</div><div class="sc-tray">${shown.map(item=>`<button type="button" class="sc-chip sc-${colorOf(item)}" data-sc-chip="${escapeHtml(item.id)}"><b>${escapeHtml(item.name)}</b><small>${note(item)}</small></button>`).join('')||'<p>未定のタスクはありません</p>'}</div><p class="sc-hint">上へ引っぱって置く。軽く押すと、空いている時間に入る</p>`;
    }
    if(html!==paintedFoot){const left=foot.querySelector('.sc-tray')?.scrollLeft||0;foot.innerHTML=html;paintedFoot=html;const tray=foot.querySelector('.sc-tray');if(tray)tray.scrollLeft=left;}
    document.documentElement.style.setProperty('--sc-foot',`${foot.offsetHeight}px`);
  }
  function moveNow(){const line=find('.sc-now');if(line)line.style.top=`${minuteNow()*PX}px`;}

  function paintMonth(){
    const {tasks}=getData(),picked=localDay(date),year=picked.getFullYear(),month=picked.getMonth(),today=todayKey();
    const offset=new Date(year,month,1).getDay(),weeks=Math.ceil((offset+new Date(year,month+1,0).getDate())/7),first=shiftDate(localDateValue(new Date(year,month,1)),-offset);
    const cell=index=>{
      const key=shiftDate(first,index),items=scheduledOn(tasks,key),weekday=index%7;
      return `<button type="button" class="sc-date${weekday===0?' sc-sunday':weekday===6?' sc-saturday':''}${localDay(key).getMonth()!==month?' sc-outside':''}${key===today?' sc-current':''}${key===date?' sc-picked':''}" data-sc-date="${key}" aria-pressed="${key===date}" aria-label="${longDate(key)} ${items.length}件"><i>${localDay(key).getDate()}</i><span class="sc-dots">${items.slice(0,4).map(task=>`<s class="sc-dot-${task.completedAt?'done':colorOf(task)}"></s>`).join('')}</span></button>`;
    };
    const items=scheduledOn(tasks,date);
    const html=toolbar(`${year}年${month+1}月`)+`<div class="sc-month"><div class="sc-weekdays" aria-hidden="true">${[...WEEKDAYS].map(day=>`<span>${day}</span>`).join('')}</div><div class="sc-grid">${Array.from({length:weeks*7},(_,index)=>cell(index)).join('')}</div><div class="sc-agenda-heading"><h2>${longDate(date)}</h2><button type="button" data-sc-act="open-day">日で開く</button></div><div class="sc-agenda">${items.map(task=>`<button type="button" class="${task.completedAt?'sc-done':''}" data-sc-open="${escapeHtml(task.id)}"><time>${spanLabel(task.schedule)}</time><span>${escapeHtml(task.name)}</span></button>`).join('')||'<p>予定はありません</p>'}</div></div>`;
    if(html!==painted){const top=find('.sc-month')?.scrollTop||0;root.innerHTML=html;painted=html;paintedFoot='';find('.sc-month').scrollTop=top;}
    document.documentElement.style.setProperty('--sc-foot','env(safe-area-inset-bottom)');
  }

  function render(){
    if(drag)return;
    // 開いたまま日付が変わったら、「今日」を見ていた場合だけ新しい今日へ進める。
    const today=todayKey();if(today!==lastToday){if(date===lastToday)date=today;lastToday=today;}
    mode==='day'?paintDay():paintMonth();
  }
  function leave(){cancelGesture();selected=null;painted='';paintedFoot='';root.replaceChildren();if(dialog.open)dialog.close();}

  function markSelected(){root.querySelectorAll('.sc-block').forEach(item=>item.classList.toggle('sc-selected',item.dataset.scTask===selected));}
  function reveal({start,minutes}){
    const scroll=find('.sc-scroll');if(!scroll)return;
    const top=start*PX,bottom=(start+minutes)*PX+70;
    if(top<scroll.scrollTop+30)scroll.scrollTop=top-50;else if(bottom>scroll.scrollTop+scroll.clientHeight)scroll.scrollTop=Math.min(top-50,bottom-scroll.clientHeight);
  }
  function select(id){selected=id;markSelected();paintFoot();const task=id&&taskById(id);if(task)reveal(task.schedule);}
  async function place(id,schedule,{show=true}={}){
    selected=id;
    if(await actions.schedule(id,schedule,`${spanLabel(schedule)} に置きました`)){if(show)reveal(schedule);}
  }

  root.addEventListener('click',event=>{
    if(performance.now()<ignoreClickUntil)return;
    const near=selector=>event.target.closest(selector);
    const modeButton=near('[data-sc-mode]'),day=near('[data-sc-date]'),filterButton=near('[data-sc-filter]'),chip=near('[data-sc-chip]'),open=near('[data-sc-open]'),target=near('[data-sc-task]'),act=near('[data-sc-act]')?.dataset.scAct;
    if(modeButton){mode=modeButton.dataset.scMode;selected=null;return render();}
    if(day){date=day.dataset.scDate;return render();}
    if(filterButton){filter=filterButton.dataset.scFilter;return paintFoot();}
    if(open){mode='day';selected=open.dataset.scOpen;render();const task=taskById(selected);if(task)reveal(task.schedule);return;}
    if(chip)return place(chip.dataset.scChip,{date,start:freeStart(scheduledOn(getData().tasks,date),date===todayKey()?minuteNow():540),minutes:SCHEDULE_DEFAULT_MINUTES});
    if(near('.sc-check')){const task=taskById(target.dataset.scTask);if(task){selected=null;actions.complete(task.id,!task.completedAt);}return;}
    if(act){
      const task=selected&&taskById(selected);
      if(act==='unselect')return select(null);
      if(act==='open-day'){mode='day';return render();}
      if(act==='today')date=todayKey();
      else if(act==='previous'||act==='next'){
        const step=act==='next'?1:-1;
        if(mode==='day')date=shiftDate(date,step);
        else{const current=localDay(date),start=localDateValue(new Date(current.getFullYear(),current.getMonth()+step,1)),today=todayKey();date=today.slice(0,7)===start.slice(0,7)?today:start;}
      }else if(task){
        selected=null;
        if(act==='complete')actions.complete(task.id,!task.completedAt);
        if(act==='unschedule')actions.schedule(task.id,null,'時間を外しました。タスクは残っています');
        if(act==='delete')actions.remove(task.id);
        return;
      }
      selected=null;if(act==='today')scrollDate='';if(act==='today')painted='';
      return render();
    }
    if(target)return select(target.dataset.scTask===selected?null:target.dataset.scTask);
    if(near('.sc-line')){if(selected)return select(null);openSlot(Math.max(0,Math.min(1410,Math.floor(minuteAt(event.clientY)/30)*30)));}
  });
  root.addEventListener('change',async event=>{
    if(!event.target.classList.contains('sc-move-date'))return;
    const task=taskById(selected),next=event.target.value;if(!task||!next||next===task.schedule.date)return;
    const previous=date;date=next;scrollDate='';
    if(!await actions.schedule(task.id,{...task.schedule,date:next},`${longDate(next)}へ移しました`)){date=previous;render();}else reveal(task.schedule);
  });
  root.addEventListener('keydown',async event=>{
    const target=event.target;if(!target.matches('.sc-block'))return;
    const id=target.dataset.scTask,task=taskById(id);if(!task)return;
    if(event.key==='Enter'||event.key===' '){event.preventDefault();select(selected===id?null:id);return;}
    if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
    event.preventDefault();const step=event.key==='ArrowDown'?15:-15,{start,minutes}=task.schedule;
    const next=event.shiftKey?dragSchedule(task.schedule,'bottom',start+minutes+step):dragSchedule(task.schedule,'move',start+step);
    selected=id;if(await actions.schedule(id,next))[...root.querySelectorAll('.sc-block')].find(item=>item.dataset.scTask===id)?.focus();
  });

  // 空いている時間を押したとき：登録済みから選ぶか、新しく追加する。
  const slot=selector=>dialog.querySelector(selector);
  function markNewList(){dialog.querySelectorAll('[data-sc-list]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.scList===newList)));}
  function openSlot(start){
    slotStart=start;slot('h2').textContent=`${clockLabel(start)} に入れる`;slot('form').reset();markNewList();
    slot('.sc-choices').innerHTML=waiting().map(task=>`<button type="button" class="sc-${colorOf(task)}" data-sc-choose="${escapeHtml(task.id)}">${escapeHtml(task.name)}<small>${note(task)}</small></button>`).join('')||'<p>未定のタスクはありません</p>';
    dialog.showModal();dialog.focus();
  }
  dialog.addEventListener('click',event=>{
    if(event.target===dialog||event.target.closest('.sc-slot-close'))return dialog.close();
    const list=event.target.closest('[data-sc-list]'),choice=event.target.closest('[data-sc-choose]');
    if(list){newList=list.dataset.scList;markNewList();}
    if(choice){dialog.close();place(choice.dataset.scChoose,{date,start:slotStart,minutes:SCHEDULE_DEFAULT_MINUTES});}
  });
  slot('form').addEventListener('submit',async event=>{
    event.preventDefault();const name=slot('input').value.trim();if(!name){slot('input').focus();return;}
    const schedule={date,start:slotStart,minutes:SCHEDULE_DEFAULT_MINUTES},id=await actions.add(name,newList,schedule);
    if(id){dialog.close();select(id);}
  });

  // 指での操作。≡ とつまみはすぐ、本体は長押しで動く。素早くなぞった場合は普通のスクロールになる。
  const minuteAt=y=>(y-find('.sc-line').getBoundingClientRect().top)/PX;
  root.addEventListener('pointerdown',event=>{
    if(event.button!==0||!event.isPrimary||drag||mode!=='day')return;
    ignoreClickUntil=0;clearTimeout(press?.timer);press=null;
    const chip=event.target.closest('.sc-chip'),element=event.target.closest('.sc-block'),mouse=event.pointerType==='mouse';
    const base={pointer:event.pointerId,x:event.clientX,y:event.clientY,mouse};
    if(chip){press={...base,chip,id:chip.dataset.scChip};return;}
    if(!element||event.target.closest('.sc-check'))return;
    const task=taskById(element.dataset.scTask),edge=event.target.closest('.sc-edge');if(!task)return;
    const start={...base,element,id:task.id,schedule:task.schedule};
    if(edge){const type=edge.classList.contains('sc-edge-top')?'top':'bottom';begin({...start,type,offset:minuteAt(event.clientY)-(type==='top'?task.schedule.start:task.schedule.start+task.schedule.minutes)});return;}
    press={...start,type:'move',offset:minuteAt(event.clientY)-task.schedule.start,now:mouse||Boolean(event.target.closest('.sc-grip'))};
    if(!press.now)press.timer=setTimeout(()=>{const held=press;press=null;if(held)begin(held);},260);
  });
  function begin(state){
    drag={...state,pointX:state.x,pointY:state.y,moved:false,next:state.schedule};document.body.classList.add('reordering');
    if(drag.type==='new'){
      const ghost=drag.chip.cloneNode(true);ghost.classList.add('sc-ghost');ghost.removeAttribute('data-sc-chip');ghost.setAttribute('aria-hidden','true');ghost.style.width=`${drag.chip.offsetWidth}px`;document.body.append(ghost);drag.ghost=ghost;drag.chip.classList.add('sc-taken');
      const task=taskById(drag.id);drag.element=document.createElement('div');drag.element.className=`sc-block sc-lifted sc-small sc-${task?colorOf(task):'todo'}`;drag.element.innerHTML='<div class="sc-text"><b></b></div>';drag.element.querySelector('b').textContent=task?.name||'';find('.sc-lane').append(drag.element);
    }else{selected=drag.id;markSelected();drag.element.classList.add('sc-lifted');drag.element.classList.toggle('sc-resizing',drag.type!=='move');}
    update();requestAnimationFrame(autoScroll);
  }
  function update(){
    const state=drag,pill=find('.sc-pill');if(!state||!pill)return;
    if(state.type==='new'){
      // 指で隠れないよう、指より少し上に置く位置を出す。
      const area=find('.sc-scroll').getBoundingClientRect(),y=state.pointY-50,inside=y>area.top&&y<area.bottom;
      state.ghost.style.left=`${Math.max(6,Math.min(innerWidth-state.ghost.offsetWidth-6,state.pointX-state.ghost.offsetWidth/2))}px`;state.ghost.style.top=`${state.pointY-84}px`;state.ghost.style.opacity=inside?0:1;
      state.element.hidden=!inside;pill.hidden=!inside;
      state.next=inside?dragSchedule({date,start:0,minutes:SCHEDULE_DEFAULT_MINUTES},'move',minuteAt(state.pointY-60)):null;
      if(!inside)return;
    }else{
      state.next=dragSchedule(state.schedule,state.type,minuteAt(state.pointY)-state.offset);pill.hidden=false;
      state.element.classList.remove('sc-small','sc-tiny');const size=sizeOf(state.next.minutes);if(size)state.element.classList.add(size);
      state.element.querySelector('small').textContent=spanLabel(state.next);
    }
    state.element.style.top=`${state.next.start*PX}px`;state.element.style.height=`${state.next.minutes*PX-2}px`;
    pill.textContent=`${spanLabel(state.next)}　${durationLabel(state.next.minutes)}`;
  }
  function autoScroll(){
    if(!drag)return;
    const scroll=find('.sc-scroll');
    if(scroll&&drag.moved){
      const area=scroll.getBoundingClientRect(),y=drag.pointY-(drag.type==='new'?50:0),edge=46;
      const speed=y<area.top+edge?(y-area.top-edge)/5:y>area.bottom-edge&&(drag.type!=='new'||y<area.bottom)?(y-area.bottom+edge)/5:0;
      if(speed){scroll.scrollTop+=Math.max(-11,Math.min(11,speed));update();}
    }
    requestAnimationFrame(autoScroll);
  }
  window.addEventListener('pointermove',event=>{
    if(drag){if(event.pointerId!==drag.pointer)return;drag.pointX=event.clientX;drag.pointY=event.clientY;if(Math.abs(event.clientY-drag.y)>3)drag.moved=true;update();return;}
    if(!press||event.pointerId!==press.pointer)return;
    const x=Math.abs(event.clientX-press.x),up=press.y-event.clientY,distance=Math.hypot(x,up),held=press;
    if(held.chip){if((up>9&&up>x)||(held.mouse&&distance>9)){press=null;begin({...held,type:'new'});}else return;}
    else{if(distance<=7)return;clearTimeout(held.timer);press=null;if(!held.now)return;begin(held);}
    drag.pointX=event.clientX;drag.pointY=event.clientY;drag.moved=true;update();
  });
  function endDrag(){
    const state=drag;drag=null;document.body.classList.remove('reordering');state.ghost?.remove();painted='';ignoreClickUntil=performance.now()+350;return state;
  }
  function cancelGesture(){clearTimeout(press?.timer);press=null;if(drag)endDrag();}
  window.addEventListener('pointerup',event=>{
    if(press?.pointer===event.pointerId){clearTimeout(press.timer);press=null;}
    if(!drag||event.pointerId!==drag.pointer)return;
    const {type,id,schedule,next}=endDrag();
    if(!next||!taskById(id)||(type!=='new'&&next.start===schedule.start&&next.minutes===schedule.minutes)){render();return;}
    if(type==='new')place(id,next,{show:false});else actions.schedule(id,next);
  });
  window.addEventListener('pointercancel',event=>{
    if(press?.pointer===event.pointerId||drag?.pointer===event.pointerId){const active=Boolean(drag);cancelGesture();if(active)render();}
  });
  root.addEventListener('touchmove',event=>{if(drag)event.preventDefault();},{passive:false});
  for(const type of ['contextmenu','selectstart','dragstart'])root.addEventListener(type,event=>{if(event.target.nodeType!==1||event.target.closest('.sc-block,.sc-chip'))event.preventDefault();});
  setInterval(moveNow,30000);

  return {render,leave,isDragging:()=>Boolean(drag)};
}
