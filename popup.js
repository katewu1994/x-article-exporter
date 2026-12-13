const statusEl = document.querySelector('#status');
const buttons = [...document.querySelectorAll('button')];
async function start(mode) {
  buttons.forEach(b=>b.disabled=true); statusEl.className=''; statusEl.textContent='正在读取当前文章…';
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
    if (!tab?.id) throw new Error('没有找到当前标签页。');
    const url = new URL(tab.url || 'about:blank');
    if(url.protocol !== 'https:' || !['x.com','www.x.com'].includes(url.hostname)) throw new Error('此插件仅支持 X（x.com）。');
    const [result] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:extractArticle});
    if (result?.result?.error) throw new Error(result.result.error);
    if (!result?.result) throw new Error('文章读取脚本未返回结果，请刷新 X 页面后重试。');
    const id = crypto.randomUUID();
    await saveCapture({...result.result,id,savedAt:Date.now()});
    statusEl.textContent='已读取，正在打开导出预览…';
    await chrome.tabs.create({url:chrome.runtime.getURL(`viewer.html?id=${encodeURIComponent(id)}&mode=${mode}`)});
    window.close();
  } catch(error) { statusEl.className='error'; statusEl.textContent=error.message || String(error); buttons.forEach(b=>b.disabled=false); }
}
for(const b of buttons) b.addEventListener('click',()=>start(b.id));
