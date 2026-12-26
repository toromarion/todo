import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const project=resolve(import.meta.dirname,'..');
const indexPath=resolve(project,'dist/index.html');
const html=await readFile(indexPath,'utf8');
const css=await readFile(resolve(project,'dist/styles.css'),'utf8');
const moduleFiles=['routine-model.js','wish-model.js','schedule-model.js','db.js','task-model.js','reorder.js','schedule-view.js','app.js'];
const modules=[];
for(const file of moduleFiles){
  const source=await readFile(resolve(project,'dist',file),'utf8');
  modules.push(`// ${file}\n${source.replace(/^import .*;\r?\n/gm,'').replace(/^export\s+/gm,'')}`);
}
const styleBlock=`<!-- INLINE_STYLE_START -->\n<style>\n${css}\n</style>\n<!-- INLINE_STYLE_END -->`;
const scriptBlock=`<!-- INLINE_APP_START -->\n<script type="module">\n${modules.join('\n\n')}\n</script>\n<!-- INLINE_APP_END -->`;
const hasStyleMarker=html.includes('<!-- INLINE_STYLE_START -->');
const hasScriptMarker=html.includes('<!-- INLINE_APP_START -->');
let output=hasStyleMarker
  ? html.replace(/<!-- INLINE_STYLE_START -->[\s\S]*?<!-- INLINE_STYLE_END -->/,styleBlock)
  : html.replace('<link rel="stylesheet" href="./styles.css">',styleBlock);
output=hasScriptMarker
  ? output.replace(/<!-- INLINE_APP_START -->[\s\S]*?<!-- INLINE_APP_END -->/,scriptBlock)
  : output.replace('<script type="module" src="./app.js"></script>',scriptBlock);
if(!hasStyleMarker&&!html.includes('<link rel="stylesheet" href="./styles.css">'))throw new Error('Style build marker was not found.');
if(!hasScriptMarker&&!html.includes('<script type="module" src="./app.js"></script>'))throw new Error('Script build marker was not found.');
await writeFile(indexPath,output);
