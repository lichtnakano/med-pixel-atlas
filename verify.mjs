// Run with Node.js 18+ from any directory: node verify.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const html = fs.readFileSync(new URL('index.html',import.meta.url),'utf8');
assert(!/<img\b|<script[^>]*\bsrc=|url\(\s*['"]?https?:|data:image\//i.test(html),'External or embedded images/scripts');
const code = html.split('<script id="atlas-core">')[1].split('</script>')[0];
const {atlas,styles,groups,render} = vm.runInThisContext('(()=>{'+code+';return {atlas,styles,groups,render}})()');
const counts=groups.map((_,g)=>atlas.filter(m=>m.group===g).length);
assert(counts.every(n=>n>=20));
assert.equal(new Set(atlas.map(m=>m.id)).size,atlas.length);
assert.equal(styles.length,5);
const signatures=new Set(),problems=[],review=[];
let tested=0,minimum=Infinity,worst=0;
function stats({data,size:n}){
  assert.equal(data.length,4*n*n);
  let count=0,sumX=0,sumY=0,edge=0,mask=0,swatches=new Set();
  const pixels=new Uint32Array(data.buffer);
  for(let k=0;k<pixels.length;k++){
    const p=pixels[k];if(!p)continue;
    assert.equal(p>>>24,255);swatches.add(p);
    const x=k%n,y=k/n|0;
    if(!x||!y||x===n-1||y===n-1)edge++;
    sumX+=x;sumY+=y;count++;
    mask=(Math.imul(mask,31)+p+k)|0;
  }
  return {count,x:sumX/count,y:sumY/count,edge,mask,pixels,colors:swatches.size};
}
function difference(a,b){
  let diff=0;for(let k=0;k<a.pixels.length;k++)if(a.pixels[k]!==b.pixels[k])diff++;
  return {diff,jump:Math.hypot(a.x-b.x,a.y-b.y)};
}
for(const m of atlas)for(const [s,[name,size]] of styles.entries()){
  const id=m.id+'/'+name;
  try{
    assert(m.ja&&m.en&&m.tags&&m.fps>0);
    const frames=[];
    for(let f=0;f<24;f++){
      const data=render(m.draw,s,f);assert.equal(data.size,size);
      const frame=stats(data);
      assert.ok(frame.count>size*size*.02&&frame.count<size*size*.92,'Unexpected alpha coverage '+frame.count);
      assert.ok(Number.isFinite(frame.x+frame.y),'Invalid centroid');
      assert.ok(frame.colors>=2,'Empty or flat');
      if(s===2)assert.equal(frame.colors,2);
      minimum=Math.min(minimum,frame.count);
      frames.push(frame);tested++;
    }
    assert.deepEqual(render(m.draw,s,24).data,new Uint8ClampedArray(frames[0].pixels.buffer),'Loop mismatch');
    const signature=frames.map(f=>f.mask).join('.');
    assert(!signatures.has(signature),'Duplicate sequence');signatures.add(signature);
    assert.ok(new Set(frames.map(f=>f.mask)).size>1,'Static animation');
    const edge=Math.max(...frames.map(f=>f.edge));
    if(edge)review.push(id+' border '+edge);
    let maxDiff=0,maxJump=0;
    for(let k=0;k<23;k++){const {diff,jump}=difference(frames[k],frames[k+1]);maxDiff=Math.max(diff,maxDiff);maxJump=Math.max(jump,maxJump)}
    const seam=difference(frames[23],frames[0]);worst=Math.max(worst,seam.jump*64/size);
    if(seam.jump*64/size>1.6||seam.diff>Math.max(25,maxDiff*1.45))review.push(id+' seam '+seam.jump.toFixed(2)+' diff '+seam.diff+'/'+maxDiff);
    if(maxJump*64/size>2.15)review.push(id+' shift '+(maxJump*64/size).toFixed(2));
  }catch(e){problems.push(id+' '+e.message)}
}
console.log(JSON.stringify({counts,motifs:atlas.length,styles:styles.length,combinations:signatures.size,frames:tested,minOpaquePixels:minimum,maxLoopCentroidShiftOn64Grid:+worst.toFixed(3),review,problems},null,2));
if(problems.length||review.length)process.exitCode=1;
// Check copy-and-paste output and round-trip GIF data without libraries.
const exportCode=html.slice(html.indexOf('function encodeGIF('),html.indexOf('async function copyCode('));
const {encodeGIF,snippet}=vm.runInThisContext('(()=>{'+code+exportCode+';return {encodeGIF,snippet}})()');
function checkGIF(bytes,m,s,k){
 const n=styles[s][1],w=n*k;
 const word=p=>bytes[p]+256*bytes[p+1];
 assert.equal(Buffer.from(bytes.subarray(0,6)).toString(),'GIF89a');
 assert.equal(word(6),w);assert.equal(word(8),w);
 let p=13+768+19,duration=0;
 for(let f=0;f<24;f++){
   assert.equal(bytes[p],33);assert.equal(bytes[p+3],9);duration+=word(p+4);
   p+=8;assert.equal(bytes[p],44);assert.equal(word(p+5),w);assert.equal(word(p+7),w);
   p+=10;assert.equal(bytes[p++],8);
   let payload=[];while(bytes[p]){let len=bytes[p++];payload.push(...bytes.subarray(p,p+len));p+=len}p++;
   let acc=0,bits=0,idx=0,dict=Array.from({length:256},(_,i)=>[i]),last=null,pixels=0;
   const data=render(m.draw,s,f).data;
   for(;;){
     while(bits<9){assert(idx<payload.length);acc|=payload[idx++]<<bits;bits+=8}
     const sym=acc&511;acc>>>=9;bits-=9;
     if(sym===256){dict.length=258;last=null;continue}
     if(sym===257)break;
     const seq=sym===dict.length?[...last,last[0]]:dict[sym];
     assert(seq);
     for(const ci of seq){
       const src=4*(Math.floor(pixels%w/k)+n*Math.floor(pixels/w/k));pixels++;
       if(!ci){assert.equal(data[src+3],0);continue}
       const rgb=13+3*ci;
       assert.equal(data[src+3],255);
       for(let c=0;c<3;c++)assert.equal(data[src+c],bytes[rgb+c]);
     }
     if(last)dict.push([...last,seq[0]]);
     last=seq
   }
   assert.equal(pixels,w*w);
 }
 assert.equal(duration,Math.round(2400/m.fps));
 assert.equal(bytes[p],59)
}
if(process.argv.includes('--exports')){
 let gifs=0,copies=0;
 for(const m of atlas)for(let s=0;s<styles.length;s++){
   for(const htmlMode of [false,true]){
     let script=snippet(m,s,2,htmlMode);
     if(htmlMode){assert(script.startsWith('<script>'));assert(script.endsWith('</script>'));script=script.slice(8,-9)}
     const ctx={putImageData(im){this.output=im.data}};
     const canvas={style:{},setAttribute(){},isConnected:true,getContext(){return ctx}};
     const body={append(el){assert.equal(el,canvas)}};
     const world={document:{body,createElement(){return canvas}},ImageData:class{constructor(data){this.data=data}},setTimeout(){}};
     vm.runInNewContext(script,world);
     assert(Buffer.from(ctx.output).equals(Buffer.from(render(m.draw,s,0).data)));copies++;
   }
   checkGIF(encodeGIF(m,s,1),m,s,1);gifs++;
 }
 for(const [id,s,k] of [[0,0,2],[1,1,4],[82,2,8],[113,3,4],[61,4,8]]){checkGIF(encodeGIF(atlas[id],s,k),atlas[id],s,k);gifs++}
 console.log('Verified '+gifs+' full GIF files (24 frames each) and '+copies+' standalone snippets.');
}
