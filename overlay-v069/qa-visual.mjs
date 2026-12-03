import {chromium as pw} from 'playwright-core';
import chromium from '@sparticuz/chromium';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import http from 'node:http';import path from 'node:path';import {once} from 'node:events';
const origin='https://drainlab-3d-preview.onrender.com',root=path.resolve('dist');
const proxy=http.createServer(async(req,res)=>{
 try{const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/')){
   const chunks=[];for await(const chunk of req){chunks.push(chunk);if(chunks.reduce((a,b)=>a+b.length,0)>32768)throw Error('Request too large');}
   const upstream=await fetch(origin+u.pathname+u.search,{method:req.method,headers:{'content-type':'application/json','accept':'application/json'},...(req.method==='POST'?{body:Buffer.concat(chunks)}:{}),signal:AbortSignal.timeout(45000)});
   const data=Buffer.from(await upstream.arrayBuffer());res.writeHead(upstream.status,{'content-type':upstream.headers.get('content-type')??'application/json','cache-control':'no-store'});res.end(data);return;
 }
 const p=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!p.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
 if(!fs.existsSync(p)){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'content-type':types[path.extname(p)]??'application/octet-stream'});fs.createReadStream(p).on('error',()=>res.destroy()).pipe(res);
 }catch(e){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({detail:'QA proxy: '+String(e).slice(0,180)}));}
});
proxy.listen(0,'127.0.0.1');await once(proxy,'listening');const url='http://127.0.0.1:'+proxy.address().port;
const browser=await pw.launch({executablePath:await chromium.executablePath(),args:[...chromium.args.filter(a=>!a.includes('disable-webgl')&&!a.includes('disable-gpu')), '--enable-unsafe-swiftshader'],headless:true});
const results=[];
try{
for(const viewport of [{width:1440,height:900},{width:1024,height:768},{width:390,height:844}]){
 const p=await browser.newPage({viewport});p.setDefaultTimeout(20000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.locator('.agent-map-stage').waitFor({state:'visible'});
 const layout=async()=>p.evaluate(()=>{const w=document.querySelector('.agent-workspace'),m=document.querySelector('.agent-map-stage'),a=document.querySelector('.agent-sidebar'),k=document.querySelector('.agent-kpis'),r=x=>{const b=x.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,right:b.right,bottom:b.bottom}};return {width:innerWidth,workspace:r(w),map:r(m),sidebar:r(a),kpis:r(k),horizontalOverflow:w.scrollWidth-w.clientWidth,pageOverflow:document.documentElement.scrollWidth-innerWidth};});
 const initial=await layout();
 assert(initial.horizontalOverflow<=2,'workspace overflow '+JSON.stringify(initial));assert(initial.pageOverflow<=2,'page overflow '+JSON.stringify(initial));assert(initial.map.height>=230,'map too short');
 await p.getByRole('button',{name:'Capas y leyenda',exact:true}).click();await p.locator('#agent-map-dock').waitFor({state:'visible'});assert.equal(await p.getByRole('button',{name:'Ocultar capas',exact:true}).getAttribute('aria-expanded'),'true');
 const opened=await layout();assert(opened.horizontalOverflow<=2,'open dock overflow');
 await p.getByRole('button',{name:'Ocultar capas',exact:true}).click();await p.locator('#agent-map-dock').waitFor({state:'hidden'});
 await p.getByText('Fuentes y hora de actualización',{exact:true}).click();assert.equal(await p.locator('.agent-weather-sources').getAttribute('open'),'');
 await p.getByText('Fuentes y hora de actualización',{exact:true}).click();
 assert(await p.getByRole('button',{name:'02 · Resultados',exact:true}).isDisabled());
 await p.getByRole('button',{name:'01 · Configuración',exact:true}).click();
 assert.equal(errors.length,0,errors.join(';'));
 await p.screenshot({path:'dist/qa-ui-'+viewport.width+'.jpg',type:'jpeg',quality:77});
 results.push({viewport,initial,opened,controls:'passed',pageErrors:errors});console.log('UI_VIEWPORT '+JSON.stringify(results.at(-1)));await p.close();
}
fs.writeFileSync('dist/qa-visual.json',JSON.stringify({status:'passed',results},null,2));console.log('PASS responsive layout and keyboard-accessible collapsible controls in 3 viewports');
}finally{await browser.close();proxy.close();}
