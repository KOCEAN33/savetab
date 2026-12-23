
// Drives wireframe.html and prints the drop rules that fail. Run: node docs/plans/list-redesign/check.mjs [screenshot dir]
import { chromium } from '../../../apps/extension/node_modules/@playwright/test/index.mjs';
const OUT = process.argv[2] ?? '/tmp/savetab-wireframe';
const errs=[];const b=await chromium.launch();const U=new URL('./wireframe.html', import.meta.url).href;
for(const [w,h] of [[1280,800],[700,800],[390,844]]){const p=await b.newPage({viewport:{width:w,height:h}});p.setDefaultTimeout(5000);p.on('pageerror',e=>errs.push(w+' '+e));
 const go=async(st='ok')=>{await p.goto('about:blank');await p.goto(U+'#v=list&st='+st);const o=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);if(o>0)errs.push([w,st,'overflow',o].join(' '))};
 const bar=()=>p.locator('.bar').innerText({timeout:500}).catch(()=>'none');
 const want=async(s)=>{const t=await bar();if(!t.includes(s))errs.push(w+' want '+s+' got '+t)};
 const eq=(a,c,m)=>{if(a!==c)errs.push(w+' '+m+': '+a+' != '+c)};
 const tr=n=>p.locator('nav .tr',{hasText:n}).first();const L=t=>p.locator('main .l',{hasText:t});
 const sel=async(first,last)=>{await p.evaluate(()=>scrollTo(0,0));const a=await L(first).boundingBox(),z=await L(last).boundingBox();await p.mouse.move(a.x-10,a.y+a.height/2);await p.mouse.down();await p.mouse.move(z.x+100,z.y+z.height/2)};
 const drag=async(from,to,o={})=>{const a=await from.boundingBox();await p.mouse.move(a.x+60,a.y+a.height/2);await p.mouse.down();const c=await to.boundingBox();await p.mouse.move(c.x+60,c.y+c.height/2+(o.dy||0));if(!o.hold)await p.mouse.up()};
 const top=()=>p.evaluate(()=>scrollTo(0,0));const step=async(name,fn)=>{try{await fn()}catch(e){errs.push(w+' '+name+' threw '+String(e).split('\n')[0]);await p.mouse.up()}};
 for(const st of ['ok','down','kick'])await go(st);
 await go();await p.screenshot({path:OUT+'/list-'+w+'.png'});

 const sec=()=>p.locator('main section').count();const links=()=>p.locator('main .l').count();const ghost=()=>p.locator('.ghost').innerText();const nt=i=>p.locator('nav [data-nt]').nth(i);
 await step('to group',async()=>{await sel('파이어폭스','네이버');await p.mouse.up();await want('3개 선택');await drag(L('Entrypoints'),tr('키보드'));await want('3개를 키보드 그룹에 넣음');await tr('키보드').locator('.nm').click();const t=await p.locator('main .l a').allInnerTexts();eq(t.slice(-3).map(x=>x.slice(0,3)).join(),'파이어,Ent,네이버','order')});
 await step('to folder',async()=>{await go();await sel('Show HN','네이버');await p.mouse.up();await drag(L('Entrypoints'),nt(0),{hold:1});const g=await ghost();if(!g.includes('개발 폴더에 새 그룹 만들기'))errs.push(w+' ghost '+g);await p.screenshot({path:OUT+'/new-'+w+'.png'});await p.mouse.up();await want('5개를 개발 폴더의 새 그룹에 넣음');await p.screenshot({path:OUT+'/after-'+w+'.png'});await p.getByText('이름 붙이기').click();await p.locator('[data-ed]').fill('읽을 것');await p.keyboard.press('Enter');eq(await tr('읽을 것').count(),1,'named');eq(await sec(),4,'folder groups')});
 await step('folder name same',async()=>{await go();await drag(L('Show HN'),tr('개발'));await want('개발 폴더의 새 그룹');await p.getByText('되돌리기').click();eq(await links(),7,'undo');eq(await sec(),2,'undo saves')});

 const order=()=>p.locator('main section').evaluateAll(s=>s.map(x=>x.querySelectorAll('.l').length).join());
 const holdAt=async(from,x,y)=>{const a=await from.boundingBox();await p.mouse.move(a.x+60,a.y+a.height/2);await p.mouse.down();await p.mouse.move(x,y)};
 for(const where of ['root','folder'])await step('blank '+where,async()=>{
  const open=async()=>{await go();if(where==='folder')await tr('개발').locator('.nm').click()};const from=where==='root'?'Show HN':'Postgres';const say=where==='root'?'정리 안 함에 새 그룹 만들기':'개발 폴더에 새 그룹 만들기';
  await open();const n=await sec(),c=await links();
  await p.evaluate(()=>scrollTo(0,99999));const e=await p.locator('.end').boundingBox();const f=p.locator('main .l').last();const y0=await f.boundingBox();await holdAt(f,e.x+80,e.y+50);
  const y1=await f.boundingBox();eq(y1.y,y0.y,where+' nothing shifts');if(!(await ghost()).endsWith(say))errs.push(w+' '+where+' '+await ghost());await p.screenshot({path:OUT+'/blank-'+where+'-'+w+'.png'});await p.mouse.up();
  eq(await sec(),n+1,where+' group made');eq(await links(),c,where+' links kept');eq((await order()).split(',').at(-1),'1',where+' lands last');
  await p.getByText('이름 붙이기').click();await p.locator('[data-ed]').fill('나중에');await p.keyboard.press('Enter');eq((await p.locator('main').innerText()).includes('나중에'),true,where+' named');
  await open();await top();const g=await p.locator('main section').nth(1).boundingBox();await holdAt(L(from),g.x+100,g.y-12);await p.mouse.up();eq((await order()).split(',')[1],'1',where+' lands in the gap');await p.getByText('되돌리기').click();eq(await sec(),n,where+' undo')});
 await step('save to group',async()=>{await go();const a=await p.locator('main .gh').nth(1).locator('.nm').boundingBox();await p.mouse.move(a.x+20,a.y+8);await p.mouse.down();const c=await tr('쇼핑').boundingBox();await p.mouse.move(c.x+60,c.y+15);await p.mouse.up();await want('쇼핑 폴더에 넣음');eq(await sec(),1,'left inbox');eq(await p.getByText('이름 붙이기').count(),1,'offers name')});
 await step('back to unsorted',async()=>{await go();await tr('키보드').locator('.nm').click();await drag(L('쿠팡'),p.locator('nav .tr').first());await want('정리 안 함의 새 그룹에 넣음');await p.locator('nav .tr .nm').first().click();eq(await links(),8,'back')});
 await step('locked mix',async()=>{await go();await p.locator('[data-find]').fill('o');const all=p.locator('main .l');const n=await all.count();for(let i=0;i<n;i++)await all.nth(i).locator('.sq').click();await top();await drag(L('Show HN'),tr('키보드'));await want('그대로 둠');await tr('홈랩').locator('.nm').click();eq(await links(),2,'locked stay')});
 await step('cancel',async()=>{await go();await sel('Show HN','Entrypoints');await p.keyboard.press('Escape');await p.mouse.up();eq(await bar(),'none','esc');await sel('Show HN','Entrypoints');await p.mouse.up();await want('4개');await p.mouse.click(5,await p.locator('main .l').nth(1).boundingBox().then(r=>r.y+5));eq(await bar(),'none','clear')});
 await step('one level',async()=>{await go();await drag(tr('쇼핑'),tr('개발'));eq(await p.locator('nav .tr.f').count(),3,'folders');eq(await p.locator('nav .tr.f').evaluateAll(e=>e.every(x=>x.style.paddingLeft==='0px')),true,'one level')});
 await go();await tr('개발').locator('.nm').click();await p.screenshot({path:OUT+'/folder-'+w+'.png'});
 await p.close()}
await b.close();console.log('errors',errs);