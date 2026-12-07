export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
export const fullFrame = () => [[0,0],[1,0],[1,1],[0,1]];
export const validFrame = points => points.every(([x,y], i) => {
  const [a,b] = points[(i+1)%4];
  const [c,d] = points[(i+2)%4];
  return (a-x)*(d-b)-(b-y)*(c-a) > .0005;
});

export function detect({data, width, height}) {
  const size = width * height;
  const gray = new Uint8Array(size);
  const hist = new Uint32Array(256);
  let total = 0;
  for (let i=0; i<size; i++) {
    const j=i*4;
    const value = (77*data[j]+150*data[j+1]+29*data[j+2]) >> 8;
    gray[i]=value;
    hist[value]++;
    total+=value;
  }
  let threshold=0, weight=0, sum=0, best=0;
  for (let i=0; i<255; i++) {
    weight+=hist[i];
    sum+=hist[i]*i;
    if (!weight || weight===size) continue;
    const diff=sum/weight-(total-sum)/(size-weight);
    const score=weight*(size-weight)*diff*diff;
    if (score>best) { best=score; threshold=i; }
  }
  const queue=new Int32Array(size);
  let largest=0, frame;
  for (let start=0; start<size; start++) {
    if (gray[start]<=threshold) continue;
    let tail=1, boundary=0;
    const scores=[Infinity,Infinity,Infinity,Infinity], corners=[];
    queue[0]=start;
    gray[start]=0;
    for (let head=0; head<tail; head++) {
      const i=queue[head], x=i%width, y=(i/width)|0;
      const nx=x/(width-1), ny=y/(height-1);
      const values=[nx+ny,ny-nx,-nx-ny,nx-ny];
      values.forEach((v,k)=>{if(v<scores[k]){scores[k]=v;corners[k]=[nx,ny];}});
      if (!x || !y || x===width-1 || y===height-1) boundary++;
      for (const n of [x?i-1:-1,x<width-1?i+1:-1,i-width,i+width]) {
        if (gray[n]>threshold) {gray[n]=0;queue[tail++]=n;}
      }
    }
    if (tail>largest && tail>size*.12 && boundary<(width+height)*.3 && validFrame(corners)) {
      largest=tail;
      frame=corners;
    }
  }
  return frame;
}

export function rectify(source, corners, output) {
  const {width:w,height:h,data}=source;
  const [p,q,r,s]=corners.map(([x,y])=>[x*(w-1),y*(h-1)]);
  const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  output.width=Math.max(2,Math.round(Math.max(length(p,q),length(s,r))));
  output.height=Math.max(2,Math.round(Math.max(length(p,s),length(q,r))));
  const ctx=output.getContext('2d');
  const result=ctx.createImageData(output.width,output.height);
  const dx1=q[0]-r[0], dx2=s[0]-r[0], dx3=p[0]-q[0]+r[0]-s[0];
  const dy1=q[1]-r[1], dy2=s[1]-r[1], dy3=p[1]-q[1]+r[1]-s[1];
  const det=dx1*dy2-dx2*dy1;
  const g=(dx3*dy2-dx2*dy3)/det, k=(dx1*dy3-dx3*dy1)/det;
  const a=q[0]-p[0]+g*q[0], b=s[0]-p[0]+k*s[0];
  const d=q[1]-p[1]+g*q[1], e=s[1]-p[1]+k*s[1];
  for(let y=0;y<output.height;y++){
    const v=y/(output.height-1);
    for(let x=0;x<output.width;x++){
      const u=x/(output.width-1), div=g*u+k*v+1;
      const sx=clamp((a*u+b*v+p[0])/div,0,w-1), sy=clamp((d*u+e*v+p[1])/div,0,h-1);
      const ix=Math.floor(sx), iy=Math.floor(sy), fx=sx-ix, fy=sy-iy;
      const left=(iy*w+ix)*4, right=left+(ix<w-1?4:0), down=iy<h-1?w*4:0;
      const dest=(y*output.width+x)*4;
      for(let c=0;c<3;c++){
        result.data[dest+c]=(data[left+c]*(1-fx)+data[right+c]*fx)*(1-fy)
          +(data[left+down+c]*(1-fx)+data[right+down+c]*fx)*fy;
      }
      result.data[dest+3]=255;
    }
  }
  return result;
}

export function estimateLighting({width:w,height:h,data}) {
  const step=Math.max(8,Math.round(Math.min(w,h)/64));
  const cols=Math.ceil(w/step), rows=Math.ceil(h/step);
  const levels=new Float32Array(cols*rows);
  const hist=new Uint32Array(256);
  for(let ty=0;ty<rows;ty++) for(let tx=0;tx<cols;tx++){
    hist.fill(0);
    let count=0;
    for(let y=ty*step;y<Math.min(h,(ty+1)*step);y+=2){
      for(let x=tx*step;x<Math.min(w,(tx+1)*step);x+=2){
        const i=(y*w+x)*4;
        hist[(77*data[i]+150*data[i+1]+29*data[i+2])>>8]++;
        count++;
      }
    }
    let level=255, seen=hist[255];
    while(level>0 && seen<count*.25) seen+=hist[--level];
    levels[ty*cols+tx]=Math.max(48,level);
  }
  // Tiles across a shadow boundary can contain mostly lit paper. Keep a nearby
  // dark-paper estimate so the boundary can be corrected on its shaded side.
  const darkLevels=new Float32Array(levels.length);
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++){
    let dark=levels[y*cols+x];
    for(let ty=Math.max(0,y-1);ty<=Math.min(rows-1,y+1);ty++){
      for(let tx=Math.max(0,x-1);tx<=Math.min(cols-1,x+1);tx++){
        dark=Math.min(dark,levels[ty*cols+tx]);
      }
    }
    darkLevels[y*cols+x]=dark;
  }
  return {step,cols,rows,levels,darkLevels};
}

export function clean(source, target, mode, strength, lighting) {
  if(mode==='original' || (mode==='color' && strength===0)){
    target.data.set(source.data);
    return;
  }
  const {width:w,height:h,data}=source;
  const {step,cols,rows,levels,darkLevels}=lighting;
  const luminance=(i)=>(77*data[i]+150*data[i+1]+29*data[i+2])/256;
  const radius=Math.max(3,Math.round(step/2));
  for(let y=0;y<h;y++){
    const ty=clamp(y/step-.5,0,rows-1), y0=Math.floor(ty), y1=Math.min(rows-1,y0+1), fy=ty-y0;
    for(let x=0;x<w;x++){
      const tx=clamp(x/step-.5,0,cols-1), x0=Math.floor(tx), x1=Math.min(cols-1,x0+1), fx=tx-x0;
      const i=(y*w+x)*4;
      const gray=luminance(i);
      const i00=y0*cols+x0, i01=y0*cols+x1;
      const i10=y1*cols+x0, i11=y1*cols+x1;
      const top=levels[i00]*(1-fx)+levels[i01]*fx;
      const bottom=levels[i10]*(1-fx)+levels[i11]*fx;
      let background=top*(1-fy)+bottom*fy;
      const dark=Math.min(darkLevels[i00],darkLevels[i01],darkLevels[i10],darkLevels[i11]);
      const edge=clamp((background-dark-2)/6,0,1);
      const nearPaper=clamp((36-Math.abs(gray-dark))/18,0,1);
      if(edge && nearPaper){
        // Keep narrow dark marks surrounded by lit paper from being lifted
        // as if they were part of the shadow.
        const left=luminance((y*w+Math.max(0,x-radius))*4);
        const right=luminance((y*w+Math.min(w-1,x+radius))*4);
        const above=luminance((Math.max(0,y-radius)*w+x)*4);
        const below=luminance((Math.min(h-1,y+radius)*w+x)*4);
        const surrounding=Math.max(Math.min(left,right),Math.min(above,below));
        if(surrounding>gray+45) background=Math.max(background,surrounding);
        else background+=(Math.max(dark-5,gray)-background)*edge*nearPaper;
      }
      background=Math.max(background,gray);
      const gain=Math.max(1,248/background);
      if(mode==='mono'){
        const value=gray*(1+(gain-1)*strength)>170?255:0;
        target.data[i]=target.data[i+1]=target.data[i+2]=value;
      }else{
        // Lift paper tones more than dark ink, and scale RGB together to retain color.
        const tone=clamp((gray/background-.25)/.55,0,1);
        const scale=1+(gain-1)*strength*(.18+.82*tone);
        target.data[i]=data[i]*scale;
        target.data[i+1]=data[i+1]*scale;
        target.data[i+2]=data[i+2]*scale;
      }
      target.data[i+3]=255;
    }
  }
}

export function makePdf(pages) {
  const encoder=new TextEncoder(), chunks=[], offsets=[0];
  let length=0;
  const write=value=>{
    const bytes=typeof value==='string'?encoder.encode(value):value;
    chunks.push(bytes);
    length+=bytes.byteLength;
  };
  const object=(id, parts)=>{
    offsets[id]=length;
    write(id+' 0 obj\n');
    parts.forEach(write);
    write('\nendobj\n');
  };
  write('%PDF-1.4\n');
  write(new Uint8Array([37,226,227,207,211,10]));
  object(1,['<< /Type /Catalog /Pages 2 0 R >>']);
  object(2,['<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>']);
  pages.forEach(({width,height,jpeg},i)=>{
    const id=3+i*3, landscape=width>height;
    const pw=landscape?842:595, ph=landscape?595:842;
    const scale=Math.min(pw/width,ph/height), w=(width*scale).toFixed(3), h=(height*scale).toFixed(3);
    const x=((pw-w)/2).toFixed(3), y=((ph-h)/2).toFixed(3);
    const stream='q\n'+w+' 0 0 '+h+' '+x+' '+y+' cm\n/Scan Do\nQ\n';
    object(id,['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pw+' '+ph+'] /Resources << /XObject << /Scan '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R >>']);
    object(id+1,['<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.byteLength+' >>\nstream\n',jpeg,'\nendstream']);
    object(id+2,['<< /Length '+stream.length+' >>\nstream\n',stream,'endstream']);
  });
  const start=length;
  write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  offsets.slice(1).forEach(offset=>write(String(offset).padStart(10,'0')+' 00000 n \n'));
  write('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'});
}
