// Run with: node scripts/test-reorder-browser.mjs <playwright/index.mjs> <browser.exe>
// Uses an isolated browser profile and local fixture data only.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(resolve(process.argv[2])));
const root=resolve('dist');
const server=http.createServer(async(req,res)=>{
  try{const path=new URL(req.url,'http://localhost').pathname,file=resolve(root,'.'+(path==='/'?'/index.html':path));if(!file.startsWith(root))throw Error();res.setHeader('Content-Type',extname(file)==='.js'?'text/javascript':extname(file)==='.html'?'text/html':'text/plain');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({executablePath:process.argv[3],headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(()=>!document.querySelector('#add-task').disabled);
  await page.evaluate(async()=>{
    const db=await import('/db.js');
    for(const list of ['todo','shopping'])for(let i=0;i<3;i++)await db.addTask({id:`${list}-${i}`,name:`${list} task ${i}`,timing:'now',memo:'Memo',list,createdAt:i+1,completedAt:null});
    for(let i=0;i<3;i++)await db.addTemplate({id:`template-${i}`,name:`template ${i}`,memo:'Memo',createdAt:i+1});
  });
  await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.reorder-handle').length===3);
  const cdp=await context.newCDPSession(page);
  const ids=()=>page.locator('#task-list > .task-row').evaluateAll(rows=>rows.map(r=>r.dataset.id));
  const point=async locator=>{const b=await locator.boundingBox();return{x:b.x+b.width/2,y:b.y+b.height/2};};
  for(const key of ['todo','shopping','templates']){
    await page.evaluate(key=>location.hash=key,key);await page.waitForTimeout(100);
    const before=await ids(),start=await point(page.locator('.reorder-handle').first()),end=await point(page.locator('.reorder-handle').last());
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x,y:start.y+10}]});
    await page.waitForSelector('.drag-ghost');
    const y1=await page.locator('.drag-ghost').evaluate(el=>el.getBoundingClientRect().top);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x,y:start.y+18}]});
    const y2=await page.locator('.drag-ghost').evaluate(el=>el.getBoundingClientRect().top);assert.ok(Math.abs(y2-y1-8)<1,'ghost must track small finger movement');
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:end.x,y:end.y+20}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    const expected=[before[1],before[2],before[0]];assert.deepEqual(await ids(),expected);
    await page.waitForFunction(async({key,expected})=>{const db=await import('/db.js');return JSON.stringify((await db.readDisplayOrder())[key])===JSON.stringify(expected);},{key,expected});
    await page.reload();await page.waitForFunction(()=>document.querySelectorAll('.reorder-handle').length===3);assert.deepEqual(await ids(),expected);
    const title=await point(page.locator('.task-title-button').first());
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[title]});await page.waitForTimeout(750);
    assert.equal(await page.locator('#action-dialog').evaluate(el=>el.open),true,'long press opens edit/delete');
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.locator('#close-action').click();
    console.log(`${key}: touch drag, fine movement, reload persistence, long press OK`);
  }
  const before=await ids(),start=await point(page.locator('.reorder-handle').last()),end=await point(page.locator('.reorder-handle').first());
  await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y-15,{steps:10});await page.mouse.up();
  assert.deepEqual(await ids(),[before[2],before[0],before[1]]);
  const cancelOrder=await ids(),cancelStart=await point(page.locator('.reorder-handle').first()),cancelEnd=await point(page.locator('.reorder-handle').last());
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[cancelStart]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:cancelEnd.x,y:cancelEnd.y+20}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  assert.deepEqual(await ids(),cancelOrder);assert.equal(await page.locator('.drag-ghost').count(),0);
  await page.locator('.task-title-button').first().tap();assert.equal(await page.locator('.task-title-button').first().getAttribute('aria-expanded'),'true');
  await page.locator('.reorder-handle').first().focus();await page.keyboard.press('ArrowDown');assert.deepEqual(await ids(),[cancelOrder[1],cancelOrder[0],cancelOrder[2]]);
  console.log('Cancelled drag restores order; title tap and keyboard reorder OK');
  for(const [taskList,completedDate] of [['todo','2026-09-20'],['shopping','2026-09-21']]){
    await page.evaluate(taskList=>location.hash=taskList,taskList);await page.waitForTimeout(100);
    const taskId=await page.locator('.task-row').first().getAttribute('data-id'),title=await point(page.locator('.task-title-button').first());
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[title]});await page.waitForTimeout(750);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert.equal(await page.locator('#complete-with-date').isVisible(),true);await page.locator('#complete-with-date').click();
    assert.equal(await page.locator('#completion-date').inputValue(),new Date().toLocaleDateString('sv-SE'));await page.locator('#completion-date').fill(completedDate);await page.locator('#completion-form button[type="submit"]').click();
    await page.waitForFunction(()=>!document.querySelector('#completion-dialog').open);
    const saved=await page.evaluate(async taskId=>(await (await import('/db.js')).readTasks()).find(task=>task.id===taskId),taskId);
    assert.equal(new Date(saved.completedAt).toLocaleDateString('sv-SE'),completedDate);
  }
  console.log('Todo and shopping tasks can be completed with a selected date');
  await page.screenshot({path:'.sites-runtime/reorder-handles.png',fullPage:true});
  assert.deepEqual(errors,[]);console.log('Mouse drag OK; no JavaScript errors');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
