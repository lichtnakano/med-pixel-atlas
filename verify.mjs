// Med Pixel Atlas v2  |  Node.js 20+  |  CC0 1.0
// node verify.mjs [path/to/med-pixel-atlas.html] [--sheet] [--assets]
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const flags=process.argv.slice(2);
const src=flags.find(s=>!s.startsWith('--'))|| (fs.existsSync('med-pixel-atlas.html')?'med-pixel-atlas.html':'index.html');
const bytes=fs.readFileSync(src),html=bytes.toString('utf8');
const idBlock=id=>html.split('id="'+id+'">')[1].split('</script>')[0];
const db=JSON.parse(idBlock('atlas'));
const api=vm.runInNewContext(idBlock('pixel-core')+'\nPixels',{Math,Uint8ClampedArray,Number,Array,Set,parseInt}, {timeout:1500});
const sha=buf=>createHash('sha256').update(buf).digest('hex');
const specs=[['8bit',16,4],['16bit',32,15],['1bit',32,1]];
const master=["#666666","#002A88","#1412A8","#3B00A4","#5C007E","#6E0040","#6C0600","#561D00","#333500","#0B4800","#005200","#004F08","#00404D","#000000","#ADADAD","#155FD9","#4240FF","#7527FE","#A01ACC","#B71E7B","#B53120","#994E00","#6B6D00","#388700","#0C9300","#008F32","#007C8D","#FFFEFF","#64B0FF","#9290FF","#C676FF","#F36AFF","#FE6ECC","#FE8170","#EA9E22","#BCBE00","#88D800","#5CE430","#45E082","#48CDDE","#4E4E4E","#C0DFFF","#D3D2FF","#E8C8FF","#FBC2FF","#FEC4EA","#FECCC5","#F7D8A5","#E4E594","#CFEF96","#BDF4AB","#B3F3CC","#B5EBF2","#B8B8B8"];
const quantized=new Set(Array.from({length:32},(_,i)=>Math.round(i*255/31)));
assert.deepEqual(db.styles.map(s=>[s.key,s.size,s.max]),specs);
assert.deepEqual(db.NES,master);assert.equal(new Set(master).size,54);
assert.equal(db.categories.length,6);
assert.equal(new Set(db.items.map(m=>m.id)).size,db.items.length);
assert.equal(new Set(db.items.map(m=>m.jp)).size,db.items.length);
assert(db.items.length>=48&&db.items.length<=60);
assert(!/requestAnimationFrame|setInterval\s*\(|\b(?:hi[- ]?bit|isometric|iso|pastel|blueprint|sprite[- ]?sheet|bayer|gif)\b|animation\s*:|filter\s*:|<script[^>]+src=|<img\b|@import|url\(\s*['"]?https?:|fetch\s*\(/i.test(html));
assert(html.includes('image-rendering:pixelated'));
assert(!/\b(?:NaN|Infinity)\b/.test(html));
console.log('MED PIXEL ATLAS v2   |   STATIC ARTWORK AUDIT');
console.log('HTML SHA-256  '+sha(bytes));
console.log('Strict matrices, independent palette scan, border and alpha checks, SVG round trip, PNG scaling.');
console.log('Styles: 8bit / 16bit / 1bit   |   NES 54/54 unique   |   RGB555: 32 levels/channel');
const groups=db.categories.map((name,i)=>{
  const g=db.items.filter(m=>m.cat===i);assert(g.length>=8&&g.length<=10);console.log(name+'  '+g.length);return g;
});
assert.equal(groups.flat().length,db.items.length);
console.log('\nID                   STYLE   PIXELS     COLORS   INK PX   RESULT');
const counts=[[],[],[]],seen=new Set(),pics=new Map();
const px=(buf,i)=>buf[i]*16777216+buf[i+1]*65536+buf[i+2]*256+buf[i+3];
let passed=0,failed=0;
for(const m of db.items){
  assert.equal(m.pics.length,3);assert(/^[a-z0-9-]+$/.test(m.id));
  let trio=[];pics.set(m.id,trio);
  for(const [s,[key,n,limit]] of specs.entries()){
    try{
      const [declared,data]=m.pics[s];
      const rows=data.split('/');
      assert.equal(rows.length,n);assert.equal(new Set(declared).size,declared.length);
      assert(rows.every(r=>r.length<=n&&/^[.1-9a-f]*$/.test(r)),'Unexpected coordinate or index');
      const frame=api.decode(m,db.styles[s],s);trio.push(frame);
      const rgba=frame.bytes;assert.equal(frame.n,n);assert.equal(rgba.length,n*n*4);
      const used=new Set(),occupied=new Map();
      for(let y=0;y<n;y++)for(let x=0;x<n;x++){
        const a=(y*n+x)*4,alpha=rgba[a+3],c=rows[y][x]||'.';
        assert(alpha===0||alpha===255,'Non-binary alpha');
        if(c==='.'){assert.equal(px(rgba,a),0,'Background leak');continue}
        assert.equal(alpha,255);
        const rgb='#'+Buffer.from(rgba.subarray(a,a+3)).toString('hex').toUpperCase();
        assert.equal(rgb,declared[parseInt(c,16)-1]);
        used.add(rgb);occupied.set(y*n+x,rgb);
        if(s===0)assert(master.includes(rgb),'Not an NES color: '+rgb);
        if(s===1){
          for(const v of rgba.slice(a,a+3))assert(quantized.has(v),'Channel outside RGB555');
          assert.notEqual(rgb,'#000000');
        }
        if(s<2){
          let links=0;
          for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)
            if((i||j)&&x+i>=0&&x+i<n&&y+j>=0&&y+j<n&&rgba[((y+j)*n+x+i)*4+3])links++;
          assert(links>0,'Stray pixel at '+x+','+y);
        }
      }
      assert(occupied.size>=n&&occupied.size<n*n,'Empty or filled canvas');
      for(const i of [0,n-1,n*(n-1),n*n-1])assert(!occupied.has(i),'Corner leak');
      assert(used.size>0&&used.size<=limit);
      assert.equal(used.size,declared.length);
      assert.deepEqual([...used],[...frame.colors]);if(s===2)assert.equal(used.size,1);
      const fingerprint=sha(rgba);assert(!seen.has(fingerprint),'Identical image');seen.add(fingerprint);
      const svg=api.vector(frame);assert(svg.includes('viewBox="0 0 '+n+' '+n+'"'));
      const pixels=new Map();
      for(const match of svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="1" height="1" fill="(#[0-9a-f]{6})"\/>/g)){
        const x=+match[1],y=+match[2];assert(x<n&&y<n);
        assert(!pixels.has(y*n+x));pixels.set(y*n+x,match[3].toUpperCase());
      }
      assert.deepEqual(pixels,occupied);
      for(const k of [1,2,4,8,16]){
        const out=api.magnify(frame,k);
        assert.equal(out.n,n*k);assert.equal(out.bytes.length,n*n*k*k*4);
        for(let y=0;y<out.n;y++)for(let x=0;x<out.n;x++){
          const pos=4*(Math.floor(y/k)*n+Math.floor(x/k));
          if(px(out.bytes,(y*out.n+x)*4)!==px(rgba,pos))throw Error('Non-integer resampling');
        }
        if(flags.includes('--assets')&&(k===1||k===16)){
          const dir='assets/'+key+'/png-'+k+'x';fs.mkdirSync(dir,{recursive:true});
          fs.writeFileSync(dir+'/'+m.id+'.png',png(out.n,out.n,out.bytes));
        }
      }
      if(flags.includes('--assets')){
        const dir='assets/'+key+'/svg';fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(dir+'/'+m.id+'.svg',svg);
      }
      console.log(m.id.padEnd(21)+key.padEnd(8)+(n+'x'+n).padEnd(11)+(used.size+'/'+limit).padEnd(9)+String(occupied.size).padEnd(9)+'PASS');
      counts[s].push(used.size);passed++;
    }catch(e){failed++;console.error('FAIL '+m.id+' '+key+': '+e.message)}
  }
}
for(const [i,[key,n,max]] of specs.entries()){
  const samples=counts[i];console.log(key+'  '+n+'x'+n+'  colors excl. alpha: '+Math.min(...samples)+'-'+Math.max(...samples)+' (limit '+max+')   '+samples.length+'/'+db.items.length);
}
if(failed)process.exitCode=1;
else if(flags.includes('--sheet'))contactSheet();
console.log('\n'+(failed?'FAIL':'ALL PASS')+'  '+passed+'/'+(db.items.length*3)+'   errors='+failed);

function png(w,h,rgba){
  const be=value=>{const b=Buffer.alloc(4);b.writeUInt32BE(value>>>0);return b};
  function chunk(name,body){
    const bytes=Buffer.concat([Buffer.from(name),body]);let crc=-1;
    for(const byte of bytes){crc^=byte;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
    return Buffer.concat([be(body.length),bytes,be(~crc)]);
  }
  const rows=Buffer.alloc(h*(w*4+1));
  for(let y=0;y<h;y++)rows.set(rgba.subarray(y*w*4,(y+1)*w*4),1+y*(1+w*4));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([be(w),be(h),Buffer.from([8,6,0,0,0])])),chunk('IDAT',deflateSync(rows,{level:8})),chunk('IEND',Buffer.alloc(0))]);
}
function contactSheet(){
  const font=Object.fromEntries('A:0e11111f111111 B:1e11111e11111e C:0f10101010100f D:1e11111111111e E:1f10101e10101f F:1f10101e101010 G:0f10101711110f H:1111111f111111 I:0e04040404040e J:0702020212120c K:11121418141211 L:1010101010101f M:111b1515111111 N:11191515131111 O:0e11111111110e P:1e11111e101010 Q:0e11111115120d R:1e11111e141211 S:0f10100e01011e T:1f040404040404 U:1111111111110e V:11111111110a04 W:11111115151b11 X:11110a040a1111 Y:11110a04040404 Z:1f01020408101f 0:0e11131519110e 1:040c040404040e 2:0e11010204081f 3:1e01010e01011e 4:02060a121f0202 5:1f101e0101011e 6:0610101e11110e 7:1f010204080808 8:0e11110e11110e 9:0e11110f01010c -:0000001f000000 /:01010204081010 &:0c12140c15120d .:00000000000c0c +:0004041f040400 (:02040808080402 ):08040202020408'.split(' ').map(s=>s.split(':')));
  const width=1344,height=115+groups.reduce((sum,g)=>sum+56+Math.ceil(g.length/3)*206,0);
  const dest=Buffer.alloc(width*height*4);
  function box(x,y,w,h,hex){
    const pixel=Buffer.from(hex+'ff','hex');
    for(let j=y;j<y+h;j++)dest.fill(pixel,(j*width+x)*4,(j*width+x+w)*4);
  }
  function print(str,x,y,col,scale=2){
    for(const c of str.toUpperCase()){
      if(font[c])font[c].match(/../g).forEach((v,row)=>{for(let b=0;b<5;b++)if(parseInt(v,16)&(16>>b))box(x+b*scale,y+row*scale,scale,scale,col)});
      x+=6*scale;
    }
  }
  const ink='17354a',teal='007b74',bg='f1f7f7',line='d1e0e3';
  box(0,0,width,height,bg);box(0,0,width,84,ink);
  print('MED PIXEL ATLAS',24,19,'f4fffe',4);print('V2',404,22,'88ecce',3);
  print('55 MOTIFS / 165 STATIC SPRITES',26,57,'acdae2');
  print('4X / NEAREST NEIGHBOR',1056,23,'94edce');print('CC0 1.0',1224,51,'ecf8ff');
  const heads=['ANATOMY','CELLS / TISSUES / DEVELOPMENT','MICROBIOLOGY / IMMUNITY','SURGERY / PROCEDURES','EQUIPMENT / DIAGNOSTICS','MEDICATION / CLINICAL CARE'];
  let y=92,index=0;
  for(let i=0;i<groups.length;i++){
    const g=groups[i];box(24,y+13,4,23,teal);print('0'+(i+1)+'  '+heads[i],40,y+17,teal);y+=48;
    for(let j=0;j<g.length;j++){
      const x=24+(j%3)*436,r=y+Math.floor(j/3)*206,m=g[j];
      box(x,r,424,195,line);box(x+1,r+1,422,193,'ffffff');
      print(String(++index).padStart(2,'0'),x+14,r+12,teal);
      print(m.id==='aed'?'AED / DEFIBRILLATOR':m.en,x+51,r+12,ink);
      for(const [s,frame] of pics.get(m.id).entries()){
        const out=api.magnify(frame,4),left=[58,181,342][s];
        const sx=x+left-out.n/2,sy=r+102-out.n/2;
        if(s>0)box(x+[0,106,261][s],r+40,1,139,line);
        for(let v=0;v<out.n;v++)for(let u=0;u<out.n;u++){
          const src=4*(v*out.n+u);
          if(out.bytes[src+3])dest.set(out.bytes.subarray(src,src+4),4*((sy+v)*width+sx+u));
        }
        const label=specs[s][0]+' / '+frame.colors.length+'C';
        print(label,x+left-3*label.length,r+176,'456674',1);
      }
    }
    y+=Math.ceil(g.length/3)*206+8;
  }
  fs.writeFileSync('contact-sheet.png',png(width,height,dest));
  console.log('contact-sheet.png  '+width+'x'+height+'  4x nearest');
}
