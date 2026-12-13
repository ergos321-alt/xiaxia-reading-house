// R2 cylindrical sheet. Invert the two branches of the cylinder per fragment,
// so the back face and penumbra need no tessellation or framebuffer readback.
(()=>{
const $=s=>document.querySelector(s),host=$('#chapter-content'),reduced=matchMedia('(prefers-reduced-motion: reduce)')
const vertex=`#version 300 es
out vec2 uv;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0.,1.);}`
const fragment=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 result;
uniform sampler2D front,adjacent;
uniform vec2 size;
uniform float direction,spread,t,tilt;
const float pi=3.14159265;
vec2 coord(vec2 p){vec2 q=p/size;if(direction<0.)q.x=1.-q.x;return q;}
void main(){
 vec2 p=coord(uv*size)*size;
 float spine=spread*size.x*.5,w=size.x-spine;
 float k=sin(pi*t),radius=max(2.,w*.072*k);
 float angle=tilt*k;
 vec2 n=vec2(cos(angle),sin(angle));
 float axis=spine+w*(1.-t)-.5*pi*radius;
 float limit=max(0.,min(axis-spine,size.x-axis));
 n.y=clamp(n.y,-limit*n.x*2./size.y,limit*n.x*2./size.y);
 n=normalize(n);
 float d=dot(p-vec2(axis,size.y*.5),n);
 vec3 paper=texture(front,coord(vec2(1.,1.))).rgb;
 vec3 under=p.x<spine?texture(front,uv).rgb:texture(adjacent,uv).rgb;
 float shadow=.32*k*exp(-abs(d-radius)/(4.+24.*k));
 vec3 col=under*(1.-shadow);
 if(d<=radius){
 float z=max(d,0.)/radius;
 float a=asin(min(z,1.))*radius;
 for(int side=1;side>=0;--side){
 bool back=side==1;
 float s=back?pi*radius-(d>0.?a:d):(d>0.?a:d);
 vec2 q=p+n*(s-d);
 if(q.x<spine||q.x>=size.x||q.y<0.||q.y>=size.y)continue;
 vec3 ink=texture(front,coord(q)).rgb;
 if(back){
 if(spread>.5) ink=mix(texture(adjacent,coord(vec2(size.x-q.x,q.y))).rgb,paper,.34*k);
 else ink=mix(ink,paper,.87);
 }
 float light=1.-.27*z*z+.06*exp(-pow(abs(z-.31)*4.,2.));
 col=ink*light;break;
 }}
 result=vec4(col,1.);
}`
let engine,prefs,blocked,job,ctx,disabled,notified=false,skip=0
const enabled=()=>prefs?.turn==='卷页'&&!reduced.matches&&window.turnPaper&&(engine?engine.flow==='paginated':document.body.classList.contains('reader-paginated'))
function fallback(reason){
 document.body.dataset.turnFallback=reason
 if(notified)return
 notified=true
 const note=document.createElement('div')
 note.role='status';note.textContent=reason+'，本次使用原生翻页'
 note.className='turn-notice';document.body.append(note);setTimeout(()=>note.remove(),3200)
}
function graphics(){
 const canvas=document.createElement('canvas')
 canvas.id='turn-surface';canvas.ariaHidden=true
 const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false})
 if(!gl)throw Error('设备不支持 WebGL2')
 canvas.addEventListener('webglcontextlost',()=>{disabled='图形上下文失效';abort();ctx=null;fallback(disabled)})
 const program=gl.createProgram()
 for(const [kind,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
 const shader=gl.createShader(kind);gl.shaderSource(shader,src);gl.compileShader(shader)
 if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('卷页着色器不可用')
 gl.attachShader(program,shader);gl.deleteShader(shader)
 }
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('卷页着色器不可用')
 gl.useProgram(program)
 const uniform=name=>gl.getUniformLocation(program,name)
 let textures=[]
 function clear(){canvas.remove();textures.forEach(tex=>gl.deleteTexture(tex));textures=[];canvas.width=canvas.height=1}
 function load(j,pages){
 const {box:b,sign,spread}=j
 Object.assign(canvas.style,{top:b.top+'px',left:b.left+'px',width:b.width+'px',height:b.height+'px'})
 canvas.width=pages[0].width;canvas.height=pages[0].height
 gl.viewport(0,0,canvas.width,canvas.height)
 gl.uniform2f(uniform('size'),b.width,b.height)
 gl.uniform1f(uniform('spread'),spread?1:0);gl.uniform1f(uniform('direction'),sign)
 pages.forEach((page,i)=>{
 const tex=gl.createTexture();textures.push(tex)
 gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex)
 for(const prop of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,prop,gl.CLAMP_TO_EDGE)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,page)
 gl.uniform1i(uniform(i?'adjacent':'front'),i)
 page.width=1
 })
 if(gl.getError()!==gl.NO_ERROR)throw Error('显存不足')
 }
 function draw(t,angle){
 gl.uniform1f(uniform('t'),t);gl.uniform1f(uniform('tilt'),angle);gl.drawArrays(gl.TRIANGLES,0,3)
 if(!canvas.isConnected){document.body.append(canvas);document.body.classList.add('turning')}
 }
 return {load,draw,clear}
}
// The live paginated document already contains adjacent columns. Copy only
// visible glyph boxes into two scratch surfaces. Never navigate to preview.
function surfaces(j){
 const {box,sign,dir}=j,renderer=engine?.view?.renderer
 const current=renderer?.getContents?.()[0],doc=current?.doc||document
 if(engine&&(!current||engine.book.rendition?.layout==='pre-paginated'||renderer.vertical))throw Error('特殊版式')
 const root=engine?doc.body:host
 const origin=engine?doc.defaultView.frameElement.getBoundingClientRect():{left:0,top:0}
 const step=engine?renderer.size:host.clientWidth+parseFloat(getComputedStyle(host).columnGap)
 const index=engine?renderer.page-1:Math.round(host.scrollLeft/step)
 const count=engine?renderer.pages-2:Math.round((host.scrollWidth+step-host.clientWidth)/step)
 if(index+dir<0||index+dir>=count)throw Error('章节边界')
 if(!step||doc.fonts.status!=='loaded'||doc.fonts.size||prefs.image||root.querySelector('img,video,svg,math,canvas,table,iframe,ruby,pre,ol,ul'))throw Error('图文或嵌入字体')
 const dpr=Math.min(devicePixelRatio,2)
 if(box.width*box.height*dpr*dpr>5000000)throw Error('页面分辨率过高')
 const pair=[0,1].map(i=>{
 const c=document.createElement('canvas');c.width=Math.round(box.width*dpr);c.height=Math.round(box.height*dpr)
 const g=c.getContext('2d');g.scale(dpr,dpr);g.fillStyle=bookStyle.paper;g.fillRect(0,0,box.width,box.height)
 return {g,offset:box.left+i*sign*step,marks:0}
 })
 const left=Math.min(...pair.map(p=>p.offset)),right=Math.max(...pair.map(p=>p.offset))+box.width
 const range=doc.createRange(),walker=doc.createTreeWalker(root,NodeFilter.SHOW_TEXT)
 let examined=0
 while(walker.nextNode()){
 const node=walker.currentNode
 if(!node.data.trim())continue
 if(++examined>4000)throw Error('章节过长')
 range.selectNodeContents(node)
 if(!Array.from(range.getClientRects()).some(r=>origin.left+r.right>left&&origin.left+r.left<right))continue
 const css=doc.defaultView.getComputedStyle(node.parentElement)
 if(css.writingMode!=='horizontal-tb'||css.transform!=='none'||css.backgroundImage!=='none'||node.data.length>6000||/[\u0590-\u0dff\u0300-\u036f]/.test(node.data))throw Error('复杂排版')
 for(const {g} of pair){
 g.font=[css.fontStyle,css.fontWeight,css.fontSize,css.fontFamily].join(' ')
 g.textBaseline='middle';g.fillStyle=css.color
 }
 for(let i=0;i<node.length;){
 const ch=String.fromCodePoint(node.data.codePointAt(i))
 range.setStart(node,i);i+=ch.length;range.setEnd(node,i)
 const r=range.getBoundingClientRect(),y=origin.top+r.top-box.top+r.height/2
 if(!r.width||!ch.trim()||y<0||y>=box.height)continue
 for(const p of pair){
 const x=origin.left+r.left-p.offset
 if(x+r.width/2<0||x+r.width/2>=box.width)continue
 p.g.fillText(ch,x,y);p.marks++
 if(node.parentElement.closest('mark'))p.g.fillRect(x,y+r.height/2,r.width,1)
 }
 }
 }
 if(pair.some(p=>!p.marks))throw Error('无法核对相邻页')
 if(engine)for(const entry of engine.decorations.values()){
 if(Number(entry.locator.spine_index??entry.locator.section_index)!==current.index)continue
 const resolved=engine.view.resolveNavigation(entry.value)
 const mark=resolved.anchor(doc)
 for(const rect of mark.getClientRects())for(const p of pair){
 p.g.fillStyle=window.leaf.tone(entry.kind);p.g.fillRect(rect.left+origin.left-p.offset,origin.top+rect.bottom-box.top-1,rect.width,1.5)
 }
 }
 return pair.map(p=>p.g.canvas)
}
function release(j){
 if(job!==j)return
 ctx?.clear();document.body.classList.remove('turning')
 job=null;window.leaf.update()
}
function abort(){if(job&&!job.committing)release(job)}
function prepare(j){
 const r=engine?.view?.renderer
 if(j.dir===1?r?.atEnd:r?.atStart){j.boundary=true;return}
 if(j.ready||j.reason)return
 try{
 if(disabled)throw Error(disabled)
 ctx??=graphics()
 ctx.load(j,surfaces(j));j.ready=true
 }catch(e){ctx?.clear();j.reason=e.message||'不支持该页面';fallback(j.reason)}
}
// Count slow animation frames, never the time a reader holds the corner still.
function monitor(j){
 function frame(now){
 if(job!==j||j.settling||!j.ready)return
 if(j.drawn&&j.tick&&now-j.tick>28)j.misses=(j.misses||0)+1
 else j.misses=0
 j.tick=now;j.drawn=false
 if(j.misses>=8){
 disabled='绘制过慢';j.ready=false;ctx.clear()
 document.body.classList.remove('turning');fallback(disabled);return
 }
 requestAnimationFrame(frame)
 }
 requestAnimationFrame(frame)
}
function paint(j){
 if(!j.ready||job!==j)return
 j.drawn=true;ctx.draw(j.t,j.angle)
}
function startJob(sign){
 const box=host.getBoundingClientRect()
 const dir=engine?.book?.dir==='rtl'?-sign:sign
 return job={sign,dir,box,origin:engine?.getCurrentLocator().cfi,spread:document.body.classList.contains('spread'),angle:.23,t:0,slow:0}
}
async function commit(j){
 if(job!==j||blocked()||j.boundary)return release(j)
 j.committing=true
 const renderer=engine?.view?.renderer
 const animated=renderer?.hasAttribute('animated')
 if(j.ready)renderer?.removeAttribute('animated')
 window.turnController.committing=j.ready
 try{
 if(engine && j.origin!==engine.getCurrentLocator().cfi)return

 let timer
 try{
 await Promise.race([window.turnPaper(j.dir),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error("timeout")),2500))])
 }finally{clearTimeout(timer)}
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
 }catch{if(j.origin)await engine.goTo(j.origin).catch(()=>{});fallback('翻页未完成')}
 finally{
 if(animated)renderer.setAttribute('animated','')
 window.turnController.committing=false
 release(j)
 }
}
function settle(j,finish){
 if(job!==j||j.settling)return
 j.settling=true
 if(!j.ready)return finish?commit(j):release(j)
 const a=j.t,begin=performance.now(),duration=finish?180+140*(1-a):180
 function step(now){
 if(job!==j)return
 if(blocked())return release(j)
 if(j.lastFrame&&now-j.lastFrame>28)j.slow++;else j.slow=0
 if(j.slow>=8){disabled='绘制过慢';fallback(disabled);ctx.clear();j.ready=false;return finish?commit(j):release(j)}
 j.lastFrame=now
 const u=Math.min(1,Math.max(0,(now-begin)/duration))
 j.t=a+(Number(finish)-a)*(1-(1-u)**3)
 paint(j)
 if(u<1)requestAnimationFrame(step)
 else if(finish)commit(j)
 else release(j)
 }
 requestAnimationFrame(step)
}
function bind(doc){
 const local=doc===document
 doc.addEventListener('selectstart',e=>{if(job?.doc===doc&&job.drag)e.preventDefault()},true)
 const point=e=>e.clientX+(local?0:doc.defaultView.frameElement.getBoundingClientRect().left)
 doc.addEventListener('pointerdown',e=>{
 if(job&&!e.isPrimary)return abort()
 if(!job)skip=0
 if(job||!enabled()||!e.isPrimary||e.button||blocked()||visualViewport?.scale>1)return
 if(!e.target.closest('.page-turn')&&(e.target.closest('a,mark,button,input,select,textarea,dialog,img,svg,nav,aside,[role=button]')||local&&!host.contains(e.target)))return
 const b=host.getBoundingClientRect(),x=point(e)
 if(x<12||x>innerWidth-12)return
 const f=(x-b.left)/b.width
 if(f>.14&&f<.86)return
 if(e.pointerType==='mouse'&&!e.shiftKey)e.preventDefault()
 else if(e.shiftKey)return
 const j=startJob(f<.5?-1:1)
 Object.assign(j,{doc,id:e.pointerId,x,y:e.clientY,at:e.timeStamp,history:[[e.timeStamp,0]]})
 },true)
 doc.addEventListener('pointermove',e=>{
 const j=job
 if(!j||j.doc!==doc||j.id!==e.pointerId||j.settling)return
 const dx=(j.x-point(e))*j.sign,dy=j.y-e.clientY
 if(!j.drag){
 if(blocked()||Math.abs(dy)>8&&Math.abs(dy)*1.3>Math.abs(dx)||dx< -8)return abort()
 if(dx<8||dx<Math.abs(dy)*1.3)return
 j.drag=true;monitor(j)
 e.target.setPointerCapture?.(e.pointerId)
 prepare(j)
 }
 if(blocked())return abort()
 e.preventDefault()
 j.history.push([e.timeStamp,dx])
 while(j.history.length>1&&e.timeStamp-j.history[0][0]>80)j.history.shift()
 j.t=Math.min(1,Math.max(0,dx/j.box.width))
 j.angle=Math.max(-.55,Math.min(.55,Math.atan2(dy,Math.max(32,dx))))
 if(!j.pending){j.pending=true;requestAnimationFrame(now=>{
 j.pending=false;if(job!==j||j.settling)return

 paint(j)
 })}
 },true)
 doc.addEventListener('pointerup',e=>{
 const j=job
 if(!j||j.doc!==doc||j.id!==e.pointerId||j.settling)return
 if(!j.drag)return release(j)
 skip=performance.now()+350
 const dx=(j.x-point(e))*j.sign,[ts,start]=j.history[0],dt=e.timeStamp-ts
 settle(j,!blocked()&&(dx>=j.box.width*.42||dx>32&&dt<=80&&(dx-start)/Math.max(1,dt)>.55))
 },true)
 doc.addEventListener('pointercancel',()=>{if(job?.drag&&!job.settling)settle(job,false);else abort()},true)
 for(const type of ['touchstart','touchmove','touchend']){
 doc.addEventListener(type,e=>{
 if(e.touches.length>1){abort();return}
 if(job?.doc===doc&&job.drag||performance.now()<skip){
 if(e.cancelable&&type==='touchmove')e.preventDefault()
 e.stopImmediatePropagation()
 }
 },{capture:true,passive:false})
 }
 doc.addEventListener('click',e=>{
 if(!enabled())return
 if(performance.now()<skip&&e.detail){e.preventDefault();e.stopImmediatePropagation();return}
 const b=e.target.closest('.page-turn')
 if(!b)return
 e.stopImmediatePropagation();e.preventDefault()
 if(job||blocked()||b.disabled)return
 const j=startJob(b.id==='page-next'?1:-1)
 prepare(j);settle(j,true)
 },true)
 doc.addEventListener('keydown',e=>{
 if(!enabled()||blocked()||!['ArrowLeft','ArrowRight'].includes(e.key)||e.target.closest('input,textarea,select,dialog'))return
 e.stopImmediatePropagation();e.preventDefault()
 $(e.key==='ArrowRight'?'#page-next':'#page-previous').click()
 },true)
}
function start(adapter,settings,active){
 engine=adapter;prefs=settings;blocked=active
 if(settings.turn==='卷页')document.body.classList.add('turn-mode')
}
for(const event of ['resize','orientationchange','pagehide'])addEventListener(event,abort)
addEventListener('blur',()=>{if(!document.hasFocus())abort()})
reduced.addEventListener('change',abort)
window.turnController={start,bind}
})()
