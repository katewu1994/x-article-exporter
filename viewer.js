const paper = document.querySelector('#paper');
const status = document.querySelector('#status');
const htmlButton = document.querySelector('#html');
const pdfButton = document.querySelector('#pdf');
const params = new URLSearchParams(location.search);
let capture, css;
const mimeTypes = new Set(['image/png','image/jpeg','image/gif','image/webp','image/avif']);
const cdn = new Set(['pbs.twimg.com','abs.twimg.com']);
const make = (tag, cls, value) => { const e = document.createElement(tag); if(cls) e.className=cls; if(value) e.textContent=value; return e; };
function fileData(blob) { return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob);}); }
async function inlineImage(src) {
  if (/^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(src)) return src;
  const u = new URL(src); if(u.protocol!=='https:'||!cdn.has(u.hostname)) throw Error('Unsupported image host');
  const response = await fetch(u.href,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok) throw Error('Image HTTP '+response.status);
  const blob=await response.blob(); if(!mimeTypes.has(blob.type)||blob.size>30*1024*1024) throw Error('Unsupported or oversized image');
  return fileData(blob);
}
function filename() { return (capture.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,100)||'X Article')+'.html'; }
function escapeHTML(s) { const el=make('span','',s); return el.innerHTML; }
function download() {
  const output='<!doctype html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>'+escapeHTML(capture.title)+'</title><style>'+css+'</style></head><body><main class="paper">'+paper.innerHTML+'</main></body></html>';
  const url=URL.createObjectURL(new Blob([output],{type:'text/html;charset=utf-8'})); const a=make('a'); a.href=url; a.download=filename(); document.body.append(a); a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function init() {
  try {
    capture=await readCapture(params.get('id')); if(!capture) throw Error('没有找到文章，请返回 X 重新导出。');
    css=await (await fetch(chrome.runtime.getURL('reader.css'))).text();
    document.title=capture.title;
    const header=make('header','article-header');header.append(make('h1','',capture.title));
    if(capture.author) header.append(make('p','meta',capture.author));
    if(capture.published) header.append(make('p','meta',capture.published));
    const source=make('a','',capture.source);source.href=capture.source;source.rel='noopener noreferrer';const meta=make('p','meta');meta.append(source);header.append(meta);
    const content=make('section','article-content');content.innerHTML=capture.html;
    paper.append(header,content);paper.hidden=false;
    const images=[...content.querySelectorAll('img[data-export-src]')]; const cache=new Map();let failed=0,done=0;
    status.textContent=`正在内嵌图片 0 / ${images.length}`;
    // Four concurrent requests max, only for image URLs present in the selected article.
    let cursor=0;
    async function worker(){while(cursor<images.length){const img=images[cursor++];const src=img.dataset.exportSrc;try{if(!cache.has(src))cache.set(src,inlineImage(src));img.src=await cache.get(src);delete img.dataset.exportSrc;await img.decode();}catch(e){failed++;const missing=make('span','missing-image','图片未能保存'+(img.alt?'：'+img.alt:''));img.replaceWith(missing);}finally{done++;status.textContent=`正在内嵌图片 ${done} / ${images.length}`;}}}
    await Promise.all(Array.from({length:Math.min(4,images.length)},worker));
    status.textContent=failed?`预览就绪 · ${failed} 张图片未能保存，请检查后导出`:`预览就绪 · ${images.length} 张图片已内嵌`;
    htmlButton.disabled=pdfButton.disabled=false;
    if(params.get('mode')==='pdf') pdfButton.focus();else htmlButton.focus();
    htmlButton.onclick=download; pdfButton.onclick=()=>window.print();
  }catch(e){status.textContent=e.message||String(e);}
}
init();
