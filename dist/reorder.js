// The handle owns the gesture; the title remains available for native scrolling.
export function installReorderHandle(handle,row,container,onDrop,onActive){
  let state=null;
  function place(){
    const s=state;if(!s?.ghost)return;
    s.ghost.style.transform=`translate3d(${s.x-s.startX}px,${s.y-s.startY}px,0)`;
    const siblings=[...container.children].filter(item=>item!==row);
    const before=siblings.find(item=>{const r=item.getBoundingClientRect();return s.y<r.top+r.height/2;});
    if(before){if(row.nextElementSibling!==before)container.insertBefore(row,before);}
    else if(container.lastElementChild!==row)container.append(row);
  }
  function frame(){
    const s=state;if(!s?.ghost)return;
    const edge=64,delta=s.y<edge?-Math.ceil((edge-s.y)/5):s.y>innerHeight-edge?Math.ceil((s.y-innerHeight+edge)/5):0;
    if(delta)window.scrollBy(0,Math.max(-16,Math.min(16,delta)));
    place();s.frame=requestAnimationFrame(frame);
  }
  function move(event){
    const s=state;if(!s||event.pointerId!==s.id)return;
    event.preventDefault();s.x=event.clientX;s.y=event.clientY;
    if(!s.ghost&&Math.hypot(s.x-s.startX,s.y-s.startY)<3)return;
    if(!s.ghost){
      const ghost=row.cloneNode(true);ghost.classList.remove('dragging');ghost.classList.add('drag-ghost');ghost.removeAttribute('data-id');ghost.setAttribute('aria-hidden','true');ghost.inert=true;
      ghost.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
      Object.assign(ghost.style,{left:`${s.rect.left}px`,top:`${s.rect.top}px`,width:`${s.rect.width}px`,height:`${s.rect.height}px`});
      s.ghost=ghost;document.body.append(ghost);row.classList.add('dragging');document.body.classList.add('reordering');s.frame=requestAnimationFrame(frame);
    }
    place();
  }
  function finish(cancelled=false){
    const s=state;if(!s)return;state=null;
    cancelAnimationFrame(s.frame);s.ghost?.remove();row.classList.remove('dragging');document.body.classList.remove('reordering');
    window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',cancel);window.removeEventListener('hashchange',cancel);
    if(document.body.hasPointerCapture?.(s.id))document.body.releasePointerCapture(s.id);
    if(cancelled){if(s.next?.parentNode===container)container.insertBefore(row,s.next);else container.append(row);}
    else if(s.ghost)onDrop();
    onActive(false);
  }
  const up=event=>{if(event.pointerId===state?.id)finish();};
  const cancel=()=>finish(true);
  handle.addEventListener('pointerdown',event=>{
    if(state||!event.isPrimary||event.button!==0)return;
    event.preventDefault();event.stopPropagation();
    state={id:event.pointerId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,rect:row.getBoundingClientRect(),next:row.nextElementSibling,ghost:null,frame:0};
    onActive(true);document.body.setPointerCapture(event.pointerId);
    window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',cancel);window.addEventListener('blur',cancel);window.addEventListener('hashchange',cancel);
  });
  for(const name of ['click','contextmenu','dragstart','selectstart'])handle.addEventListener(name,event=>event.preventDefault());
  // Keyboard users can reorder with the same control.
  handle.addEventListener('keydown',event=>{
    if(state||!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();const adjacent=event.key==='ArrowUp'?row.previousElementSibling:row.nextElementSibling;
    if(!adjacent)return;
    if(event.key==='ArrowUp')container.insertBefore(row,adjacent);else container.insertBefore(adjacent,row);
    handle.focus();onDrop();
  });
}
