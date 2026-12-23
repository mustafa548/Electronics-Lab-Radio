const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const checks=[],errors=[];
const check=(name,pass,detail)=>{checks.push({name,pass:!!pass,...(detail===undefined?{}:{detail})});if(!pass)console.error('FAIL:',name,detail||'');};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpeg':'image/jpeg','.jpg':'image/jpeg','.mp4':'video/mp4','.pdf':'application/pdf','.woff2':'font/woff2'};
(async()=>{
 const server=http.createServer((req,res)=>{
   const pathname=decodeURIComponent(new URL(req.url,'http://local').pathname);
   const file=path.resolve(root,'.'+(pathname.endsWith('/')?pathname+'index.html':pathname));
   if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
   try{
     const type=types[path.extname(file)]||'application/octet-stream',stat=fs.statSync(file),range=req.headers.range,head={'Content-Type':type,'Accept-Ranges':'bytes'};
     if(range){
       const m=/^bytes=(\d*)-(\d*)$/.exec(range.trim());let start=0,end=stat.size-1;
       if(m){if(m[1]===''){start=Math.max(0,stat.size-parseInt(m[2],10));}else{start=parseInt(m[1],10);if(m[2]!=='')end=Math.min(end,parseInt(m[2],10));}}
       if(start>end||start>=stat.size){res.writeHead(416,{'Content-Range':`bytes */${stat.size}`});res.end();return;}
       res.writeHead(206,{...head,'Content-Range':`bytes ${start}-${end}/${stat.size}`,'Content-Length':end-start+1});
       if(req.method==='HEAD')res.end();else fs.createReadStream(file,{start,end}).pipe(res);
     }else{
       res.writeHead(200,{...head,'Content-Length':stat.size});
       if(req.method==='HEAD')res.end();else fs.createReadStream(file).pipe(res);
     }
   }catch{res.writeHead(404);res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}/`;
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const pages=[
   {file:'m2.html',current:'m2.html',evidence:1,videos:0,shot:'docs-m2.png',trimmed:false},
   {file:'m3.html',current:'m3.html',evidence:2,videos:1,shot:'docs-m3.png',trimmed:true,videoFullWidth:true},
   {file:'m4.html',current:'m4.html',evidence:2,videos:1,shot:'docs-m4.png',trimmed:true,videoFullWidth:true},
   {file:'final.html',current:'final.html',evidence:3,videos:1,shot:'docs-final.png',trimmed:true,videoFullWidth:false}
  ];
  for(const p of pages){
   const context=await browser.newContext({viewport:{width:1440,height:1000}});
   const page=await context.newPage();
   const local=[];
   page.on('pageerror',e=>local.push(`pageerror: ${e.message}`));
   page.on('console',m=>{if(m.type()==='error')local.push(`console: ${m.text()}`);});
   page.on('requestfailed',r=>{const f=r.failure()?.errorText||'';if(/\.mp4(\?|$)/i.test(r.url())&&/ERR_ABORTED/.test(f))return;local.push(`requestfailed: ${r.url()} (${f})`);});
   await page.goto(base+p.file,{waitUntil:'networkidle'});
   const name=p.file;
   check(`${name}: five milestone tabs`,await page.locator('.milestone-tabs a').count()===5);
   check(`${name}: current tab marked`,await page.locator('.milestone-tabs a[aria-current=page]').getAttribute('href')===p.current);
   check(`${name}: circuit image loads`,await page.locator('.circuit-figure img').evaluate(e=>e.complete&&e.naturalWidth>0));
   check(`${name}: no record box, download button or save status`,await page.locator('.build-notes, #export-record, #save-status, textarea, [data-record]').count()===0);
   if(p.trimmed){
     check(`${name}: top build guide removed`,await page.locator('.workspace, .figure-panel, .step-list, #step-nav').count()===0);
     check(`${name}: bottom source note removed`,await page.locator('.capture-note').count()===0);
     check(`${name}: record section has no tables`,await page.locator('#record table').count()===0);
     check(`${name}: no record script loaded`,await page.locator('script[src="record.js"]').count()===0);
   }
   await page.locator('#evidence').scrollIntoViewIfNeeded();
   await page.waitForTimeout(400);
   check(`${name}: evidence items`,await page.locator('.evidence-item').count()===p.evidence);
   check(`${name}: evidence images load`,await page.locator('.evidence-item img').evaluateAll(imgs=>imgs.every(e=>e.complete&&e.naturalWidth>0)));
   if(p.videos){
     const video=page.locator('.evidence-item video').first();
     await video.scrollIntoViewIfNeeded();
     await page.waitForFunction(()=>document.querySelector('.evidence-item video')?.readyState>=1,{timeout:15000});
     const info=await video.evaluate(v=>({w:v.videoWidth,h:v.videoHeight,controls:v.controls,poster:v.poster,src:v.currentSrc}));
     check(`${name}: video metadata loaded`,info.w>0&&info.h>0,info);
     check(`${name}: video has controls and poster`,info.controls&&/poster\.jpg$/.test(info.poster));
     const posterOk=await page.evaluate(src=>new Promise(r=>{const i=new Image();i.onload=()=>r(i.naturalWidth>0);i.onerror=()=>r(false);i.src=src;}),info.poster);
     check(`${name}: video poster loads`,posterOk);
     const layout=await video.evaluate(v=>{const box=v.closest('.evidence-image'),item=v.closest('.evidence-item'),gallery=v.closest('.evidence-gallery'),cs=getComputedStyle(box),br=box.getBoundingClientRect(),ir=item.getBoundingClientRect(),gr=gallery.getBoundingClientRect();return {vw:v.getBoundingClientRect().width,cw:box.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight),bw:br.width,bc:br.left+br.width/2,ic:ir.left+ir.width/2,iw:ir.width,gw:gr.width};});
     if(p.videoFullWidth)check(`${name}: video fills the full evidence width`,Math.abs(layout.vw-layout.cw)<1.5&&Math.abs(layout.iw-layout.gw)<1.5,layout);
     else check(`${name}: portrait video is smaller and centered`,Math.abs(layout.vw-layout.cw)<1.5&&layout.bw<layout.gw*0.6&&Math.abs(layout.bc-layout.ic)<1.5,layout);
   }
   if(p.file==='m2.html'){
     const m2TableText=(await page.locator('#measurement-tables table').allInnerTexts()).join(' ');
     check(`${name}: measured tables are static, not inputs`,await page.locator('#measurement-tables table input, #measurement-tables table textarea, #measurement-tables button').count()===0);
     check(`${name}: measured rows only`,await page.locator('#measurement-tables .record-table').count()===3&&['2.476','3.795','1354','672','109','156.25','742','503'].every(v=>m2TableText.includes(v))&&!/Hand|Qucs-S|Table 7/.test(m2TableText));
     check(`${name}: table photo removed, one board photo left`,await page.locator('.evidence-item').count()===1&&await page.locator('img[src*="m2-table"]').count()===0);
   }
   if(p.file==='final.html'){
     const recordText=await page.locator('#record').innerText();
     check(`${name}: checklist and station log removed`,!/Final system checklist|Final station log/.test(recordText)&&typeof recordText==='string');
     check(`${name}: module summary table remains`,await page.locator('#modules table').count()===1);
   }
   check(`${name}: no page errors`,local.length===0,local);
   for(const w of [390,768,992,1200,1440,1728,1920]){
     await page.setViewportSize({width:w,height:1000});await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(120);
     check(`${name}: no horizontal overflow at ${w}`,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>{document.querySelectorAll('.evidence-item img').forEach(i=>{i.loading='eager';});});await page.waitForFunction(()=>[...document.querySelectorAll('.evidence-item img')].every(i=>i.complete&&i.naturalWidth>0),{timeout:15000});await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(150);
   await page.screenshot({path:path.join(__dirname,p.shot),fullPage:true});
   if(p.file==='m3.html'){
     await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(150);
     await page.screenshot({path:path.join(__dirname,'docs-m3-mobile.png')});
   }
   if(p.file==='final.html'){
     await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(150);
     await page.screenshot({path:path.join(__dirname,'docs-final-mobile.png')});
   }
   await context.close();
  }
  check('No uncaught test errors',errors.length===0,errors);
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
 const report={date:new Date().toISOString(),passed:checks.filter(c=>c.pass).length,total:checks.length,checks};
 fs.writeFileSync(path.join(__dirname,'docs-results.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({passed:report.passed,total:report.total,failed:checks.filter(c=>!c.pass).map(c=>c.name)}));
 if(checks.some(c=>!c.pass))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
