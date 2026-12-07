import {clamp, fullFrame, validFrame, detect, rectify, estimateLighting, clean, makePdf} from './scan.js';

const byId=id=>document.getElementById(id);
const canvas=byId('canvas'), ctx=canvas.getContext('2d',{willReadFrequently:true});
const overlay=byId('overlay'), status=byId('status'), filter=byId('filter');
const pages=[];
const strength=byId('strength'), compare=byId('compare');
let lighting, rendered, comparing=false, paintFrame=0;
const loupe=byId('loupe'), zoomCanvas=byId('zoomCanvas');
const zoomContext=zoomCanvas.getContext('2d');
let activePointer=null;
let photo, corners, corrected, busy=false;
const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
svg.setAttribute('viewBox','0 0 1000 1000');
svg.setAttribute('preserveAspectRatio','none');
svg.setAttribute('aria-hidden','true');
const shade=document.createElementNS(svg.namespaceURI,'path');
shade.setAttribute('fill','#10292088');
shade.setAttribute('fill-rule','evenodd');
shade.setAttribute('stroke','#8cf0cd');
shade.setAttribute('stroke-width','2');
shade.setAttribute('vector-effect','non-scaling-stroke');
svg.append(shade);
overlay.append(svg);

const labels=['supérieur gauche','supérieur droit','inférieur droit','inférieur gauche'];
const handles=labels.map((label,i)=>{
  const button=document.createElement('button');
  button.className='handle';
  button.setAttribute('aria-label','Coin '+label);
  let grabOffset;
  button.onpointerdown=event=>{
    if(activePointer!==null || event.button!==0) return;
    const rect=overlay.getBoundingClientRect();
    const [x,y]=corners[i];
    grabOffset=[event.clientX-(rect.left+x*rect.width),event.clientY-(rect.top+y*rect.height)];
    button.setPointerCapture(event.pointerId);
    activePointer=event.pointerId;
    drawLoupe(event,corners[i],rect);
  };
  button.onpointermove=event=>{
    if(!grabOffset || activePointer!==event.pointerId) return;
    const rect=overlay.getBoundingClientRect();
    corners[i]=[
      clamp((event.clientX-grabOffset[0]-rect.left)/rect.width,0,1),
      clamp((event.clientY-grabOffset[1]-rect.top)/rect.height,0,1)
    ];
    drawFrame();
    drawLoupe(event,corners[i],rect);
  };
  const endDrag=event=>{
    if(!grabOffset || activePointer!==event.pointerId) return;
    grabOffset=null;
    activePointer=null;
    loupe.hidden=true;
  };
  button.onpointerup=endDrag;
  button.onpointercancel=endDrag;
  button.onlostpointercapture=endDrag;
  button.onkeydown=event=>{
    const moves={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(!moves[event.key]) return;
    event.preventDefault();
    const step=event.shiftKey?.025:.005;
    corners[i]=corners[i].map((value,k)=>clamp(value+moves[event.key][k]*step,0,1));
    drawFrame();
  };
  overlay.append(button);
  return button;
});

function drawLoupe(event, [x,y], rect){
  loupe.hidden=false;
  const size=loupe.offsetWidth, gap=28;
  const left=clamp(event.clientX-size/2,8,Math.max(8,window.innerWidth-size-8));
  const above=event.clientY-size-gap;
  const top=above>=8?above:event.clientY+gap;
  loupe.style.left=left+'px';
  loupe.style.top=clamp(top,8,Math.max(8,window.innerHeight-size-8))+'px';

  const target=zoomCanvas.width;
  const width=canvas.width*size/(rect.width*3);
  const height=canvas.height*size/(rect.height*3);
  zoomContext.fillStyle='#172b27';
  zoomContext.fillRect(0,0,target,target);
  zoomContext.drawImage(canvas,x*canvas.width-width/2,y*canvas.height-height/2,width,height,0,0,target,target);
}

function drawFrame(){
  const polygon=corners.map(([x,y])=>[x*1000,y*1000].join(' ')).join(' L ');
  shade.setAttribute('d','M0 0H1000V1000H0Z M '+polygon+' Z');
  corners.forEach(([x,y],i)=>{
    handles[i].style.left=x*100+'%';
    handles[i].style.top=y*100+'%';
  });
}

function showCrop(){
  byId('step').textContent='Ajuster le cadre';
  byId('guide').textContent='Placez les quatre poignées sur les coins de la feuille.';
  byId('edit').hidden=false;
  byId('home').hidden=true;
  byId('cropControls').hidden=false;
  byId('resultControls').hidden=true;
  overlay.hidden=false;
  canvas.width=photo.width;
  canvas.height=photo.height;
  ctx.putImageData(photo,0,0);
  drawFrame();
  byId('step').focus();
}

async function load(file){
  if(!file || busy) return;
  busy=true;
  status.textContent='Ouverture de la photo…';
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();
    img.src=url;
    await img.decode();
    if(img.naturalWidth<2 || img.naturalHeight<2) throw new Error('Dimensions invalides');
    const scale=Math.min(1,2200/Math.max(img.naturalWidth,img.naturalHeight));
    const buffer=document.createElement('canvas'), context=buffer.getContext('2d',{willReadFrequently:true});
    buffer.width=Math.max(2,Math.round(img.naturalWidth*scale));
    buffer.height=Math.max(2,Math.round(img.naturalHeight*scale));
    context.fillStyle='white';
    context.fillRect(0,0,buffer.width,buffer.height);
    context.drawImage(img,0,0,buffer.width,buffer.height);
    photo=context.getImageData(0,0,buffer.width,buffer.height);
    const sample=Math.min(1,240/Math.max(buffer.width,buffer.height));
    buffer.width=Math.max(2,Math.round(buffer.width*sample));
    buffer.height=Math.max(2,Math.round(buffer.height*sample));
    context.fillStyle='white';
    context.fillRect(0,0,buffer.width,buffer.height);
    context.drawImage(img,0,0,buffer.width,buffer.height);
    const found=detect(context.getImageData(0,0,buffer.width,buffer.height));
    corners=found??fullFrame();
    status.textContent=found?'':'Cadre à ajuster. La feuille est plus facile à détecter sur un fond sombre.';
    showCrop();
  }catch{
    status.textContent='Cette image ne peut pas être ouverte. Essayez une nouvelle photo ou un fichier JPEG ou PNG.';
  }finally{
    URL.revokeObjectURL(url);
    busy=false;
  }
}

for(const id of ['camera','import']) byId(id).onchange=event=>{
  const input=event.currentTarget;
  const file=input.files[0];
  input.value='';
  load(file);
};

function paint(){
  cancelAnimationFrame(paintFrame);
  if(!corrected) return;
  const amount=Number(strength.value);
  byId('strengthValue').value=amount+' %';
  byId('lightingControls').hidden=filter.value==='original';
  compare.setAttribute('aria-pressed',String(comparing));
  compare.textContent=comparing?'Voir la correction':'Voir l’original';
  if(comparing || filter.value==='original'){
    ctx.putImageData(corrected,0,0);
    return;
  }
  clean(corrected,rendered,filter.value,amount/100,lighting);
  ctx.putImageData(rendered,0,0);
}

function closeEditor(){
  loupe.hidden=true;
  photo=corrected=rendered=lighting=null;
  canvas.width=canvas.height=1;
  byId('edit').hidden=true;
  byId('home').hidden=false;
  byId('camera').focus();
}

byId('preview').onclick=()=>{
  if(!validFrame(corners)){
    status.textContent='Les coins doivent former un cadre sans croisement.';
    return;
  }
  status.textContent='';
  try{
    corrected=rectify(photo,corners,canvas);
    lighting=estimateLighting(corrected);
    rendered=ctx.createImageData(corrected.width,corrected.height);
    comparing=false;
    strength.value=strength.defaultValue;
    filter.value='color';
    paint();
    loupe.hidden=true;
    overlay.hidden=true;
    byId('cropControls').hidden=true;
    byId('resultControls').hidden=false;
    byId('step').textContent='Vérifier la page';
    byId('guide').textContent='Choisissez le rendu le plus lisible.';
    byId('step').focus();
  }catch{
    showCrop();
    status.textContent='Le redressement a échoué. Ajustez les coins ou reprenez la photo.';
  }
};
byId('reset').onclick=()=>{corners=fullFrame();drawFrame();status.textContent='';};
byId('homeButton').onclick=()=>{
  if(byId('edit').hidden) return;
  status.textContent='';
  closeEditor();
};
byId('back').onclick=()=>{
  status.textContent='';
  if(byId('resultControls').hidden){
    closeEditor();
    return;
  }
  corrected=rendered=lighting=null;
  showCrop();
};
filter.onchange=()=>{
  comparing=false;
  paint();
};
strength.oninput=()=>{
  comparing=false;
  cancelAnimationFrame(paintFrame);
  paintFrame=requestAnimationFrame(paint);
};
compare.onclick=()=>{
  comparing=!comparing;
  paint();
};

function renderPages(focusIndex, focusAction){
  byId('pages').hidden=!pages.length;
  byId('count').textContent='('+pages.length+')';
  let nextFocus;
  byId('list').replaceChildren(...pages.map((page,i)=>{
    const row=document.createElement('li');
    const img=document.createElement('img');
    img.src=page.url;
    img.alt='';
    const name=document.createElement('span');
    name.textContent='Page '+(i+1);
    const remove=document.createElement('button');
    remove.textContent='Supprimer';
    remove.setAttribute('aria-label','Supprimer la page '+(i+1));
    remove.onclick=()=>{
      URL.revokeObjectURL(page.url);
      pages.splice(i,1);
      renderPages();
      status.textContent='Page supprimée.';
      byId('camera').focus();
    };
    const actions=document.createElement('div');
    actions.className='page-actions';
    for(const [delta,label] of [[-1,'Monter'],[1,'Descendre']]){
      const move=document.createElement('button');
      move.textContent=label;
      move.setAttribute('aria-label',label+' la page '+(i+1));
      const destination=i+delta;
      move.disabled=destination<0 || destination>=pages.length;
      move.onclick=()=>{
        if(move.disabled) return;
        pages.splice(i,1);
        pages.splice(destination,0,page);
        renderPages(destination,label);
        status.textContent='Page '+(i+1)+' déplacée en position '+(destination+1)+'.';
      };
      if(i===focusIndex && !move.disabled && (!nextFocus || label===focusAction)) nextFocus=move;
      actions.append(move);
    }
    actions.append(remove);
    row.append(img,name,actions);
    return row;
  }));
  nextFocus?.focus();
}

byId('add').onclick=async()=>{
  const buttons=[byId('add'),byId('back'),byId('homeButton'),filter,strength,compare];
  buttons.forEach(el=>{el.disabled=true;});
  try{
    comparing=false;
    paint();
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));
    if(!blob) throw new Error('JPEG indisponible');
    const jpeg=new Uint8Array(await blob.arrayBuffer());
    pages.push({width:canvas.width,height:canvas.height,jpeg,url:URL.createObjectURL(blob)});
    renderPages();
    closeEditor();
    status.textContent='Page ajoutée. Vous pouvez en prendre une autre ou télécharger le PDF.';
  }catch{
    status.textContent='Impossible d’ajouter la page. Réessayez.';
  }finally{
    buttons.forEach(el=>{el.disabled=false;});
  }
};

byId('download').onclick=()=>{
  if(!pages.length) return;
  const url=URL.createObjectURL(makePdf(pages));
  const link=document.createElement('a');
  link.href=url;
  link.download='scan-'+new Date().toISOString().slice(0,10)+'.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
};
