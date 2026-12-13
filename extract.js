// Runs in an isolated world, only after the user clicks the extension.
function extractArticle() {
  const url = new URL(location.href);
  if (url.protocol !== 'https:' || !['x.com','www.x.com'].includes(url.hostname)) return {error:'请先打开 X 上的一篇文章。'};
  const route = url.pathname.match(/^\/([^/]+)\/(article|status)\/\d+\/?$/);
  if (!route) return {error:'请打开 X 的完整文章详情页。'};
  const text = el => (el?.innerText || el?.textContent || '').trim();
  const visible = el => el && el.getClientRects().length > 0;
  const first = (root, selectors) => { for (const s of selectors) { const el = [...root.querySelectorAll(s)].find(visible); if (el) return el; } return null; };
  const bodySelectors = ['[data-testid="twitterArticleRichTextView"]','[data-article-body-html]','[data-testid="articleReadView"] [data-testid="richTextView"]','[data-testid="twitterArticleReadView"] .DraftEditor-root'];
  const standalone = route[2] === 'article';
  const heading = standalone && first(document, ['h1','[role="heading"][aria-level="1"]']);
  const root = heading?.closest?.('main, [role="main"]') || (standalone ? document : first(document, ['[data-testid="primaryColumn"]','main']) || document);
  // Reader mode can render a separate page with no timeline test IDs. Walk
  // up from a paragraph or section heading, stopping before the surrounding UI.
  function readerBody() {
    if (!heading) return null;
    const excluded = 'aside,nav,footer,header,button,[role="navigation"],[role="complementary"],[aria-hidden="true"],[data-testid="tweet"],[contenteditable="true"]';
    const blocks = 'p,h2,h3,h4,blockquote,pre,[data-block],.longform-unstyled,[role="heading"]';
    const afterTitle = el => (heading.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      && !heading.contains(el) && visible(el) && !el.closest(excluded) && !el.isContentEditable && text(el);
    const editor = [...root.querySelectorAll('[data-contents="true"],.public-DraftEditor-content,.DraftEditor-root')].find(afterTitle);
    if (editor) return editor;
    const boundary = 'header,footer,aside,nav,[role="navigation"],[data-testid="User-Name"],[data-testid="tweet"],a[href$="/analytics"],a[href$="/articles"]';
    const seeds = [...root.querySelectorAll(blocks)].filter(afterTitle);
    for (const seed of seeds) {
      let node = seed.parentElement;
      if (!node || node.contains(heading) || node.querySelector(boundary)) continue;
      while (node.parentElement && node !== root && !node.parentElement.contains(heading)
        && !node.parentElement.querySelector(boundary)) node = node.parentElement;
      if (seeds.some(other => other !== seed && node.contains(other))) return node;
    }
    return null;
  }
  const bodies = bodySelectors.flatMap(s => [...root.querySelectorAll(s)]).filter(el => visible(el) && text(el).length > 0 && !el.isContentEditable);
  const body = bodies[0] || (standalone && readerBody());
  if (!body) return {error:standalone ? '未找到文章正文。请等标题和正文加载完成后重试。' : '没有检测到 X 长文章正文。请点进完整文章后重试。'};
  const scope = body.closest('article') || body.closest('[data-testid="twitterArticleReadView"], [data-testid="articleReadView"], .x-article') || (standalone ? root : body.parentElement?.parentElement || root);
  const titleSelectors = ['[data-testid="twitterArticleTitle"]','[data-testid="articleTitle"]','.x-article-title','h1'];
  const titleEl = heading || first(scope,titleSelectors) || first(root,titleSelectors.slice(0,3));
  const metaTitle = document.querySelector('meta[property="og:title"]')?.content;
  const title = text(titleEl) || (metaTitle && !/^X$|^Twitter$/i.test(metaTitle) ? metaTitle.replace(/\s+\/\s+X$/, '') : '') || 'X Article';
  const authorEl = first(scope,['[data-testid="User-Name"]','[data-testid="UserName"]','.x-article-author']);
  const author = text(authorEl).replace(/\s*\n\s*/g,' · ') || (/^\/(?!i\/)[^/]+\/(?:article|status)\//.test(url.pathname) ? '@'+url.pathname.split('/')[1] : '');
  const timeEl = first(scope,['time[datetime]']);
  const published = timeEl?.getAttribute('datetime') || '';
  const safeURL = (v) => { try { const u = new URL(v,location.href); return ['https:','http:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
  const imageURL = el => {
    const v = el.currentSrc || el.getAttribute('src') || el.getAttribute('data-src') || el.getAttribute('poster') || '';
    if (!v) return '';
    if (/^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(v)) return v;
    return safeURL(v);
  };
  const images = new Set();
  const out = document.createElement('div');
  const allowed = new Set('P H1 H2 H3 H4 H5 H6 BLOCKQUOTE PRE CODE UL OL LI TABLE THEAD TBODY TFOOT TR TH TD STRONG B EM I U S DEL MARK SUP SUB A FIGURE FIGCAPTION HR BR IMG DIV SPAN'.split(' '));
  const drop = new Set('SCRIPT STYLE NOSCRIPT TEMPLATE BUTTON INPUT TEXTAREA SELECT FORM SVG CANVAS IFRAME OBJECT EMBED AUDIO SOURCE TRACK'.split(' '));
  function appendImage(parent, src, alt) {
    if (!src) return;
    const img = document.createElement('img'); img.dataset.exportSrc = src; img.alt = alt || '';
    parent.append(img); images.add(src);
  }
  function clean(node, dest) {
    if (node.nodeType === Node.TEXT_NODE) { dest.append(document.createTextNode(node.nodeValue)); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    let tag = node.tagName.toUpperCase();
    const originalTag = tag;
    const classes = node.classList;
    if (classes.contains('longform-unstyled')) tag='P';
    else if (classes.contains('longform-header-one')) tag='H2';
    else if (classes.contains('longform-header-two')) tag='H3';
    else if (classes.contains('longform-blockquote')) tag='BLOCKQUOTE';
    else if (classes.contains('longform-code-block')) tag='PRE';
    if (drop.has(originalTag) || node.getAttribute('aria-hidden') === 'true' || node.hidden || node.matches('[data-testid="placementTracking"], [data-testid="caret"], [data-testid="socialContext"], [role="button"]:not(a), [role="navigation"]')) return;
    if (tag === 'IMG' || tag === 'VIDEO') { appendImage(dest,imageURL(node),node.getAttribute('alt') || (tag === 'VIDEO' ? 'Video poster' : '')); return; }
    // X sometimes renders media as a CSS background instead of an <img>.
    const bg = node.style?.backgroundImage || '';
    const match = bg.match(/^url\(["']?(https:\/\/pbs\.twimg\.com\/media\/[^"')]+)["']?\)$/i);
    if (match && !node.querySelector('img,video')) { appendImage(dest,safeURL(match[1]),node.getAttribute('aria-label')); return; }
    if (!allowed.has(tag)) { for (const c of node.childNodes) clean(c,dest); return; }
    const el = document.createElement(tag.toLowerCase());
    if (tag === 'A') { const href = safeURL(node.getAttribute('href') || ''); if (node.getAttribute('href') && href) { el.href = href; el.rel = 'noopener noreferrer'; } }
    if (['TH','TD'].includes(tag)) for (const a of ['colspan','rowspan']) { const v = Number(node.getAttribute(a)); if (v > 1 && v <= 100) el.setAttribute(a,String(v)); }
    if (tag === 'OL' && node.hasAttribute('start')) { const n = Number(node.getAttribute('start')); if (Number.isSafeInteger(n)) el.start = n; }
    if (tag === 'DIV' && node.hasAttribute('data-block')) el.className = 'article-block';
    if (tag === 'SPAN' || tag === 'DIV') { const s = getComputedStyle(node); const parentStyle = node.parentElement ? getComputedStyle(node.parentElement) : null; if ((s?.fontWeight === 'bold' || Number(s?.fontWeight) >= 600) && s.fontWeight !== parentStyle?.fontWeight) el.style.fontWeight = 'bold'; if (s?.fontStyle === 'italic') el.style.fontStyle = 'italic'; if (s?.textDecorationLine === 'underline' || s?.textDecoration === 'underline') el.style.textDecoration = 'underline'; }
    for (const c of node.childNodes) clean(c,el);
    if (tag === 'DIV' && !el.childNodes.length) return;
    dest.append(el);
  }
  // Include the cover only when it precedes the actual body and belongs to the article scope.
  const cover = [...scope.querySelectorAll('img')].find(el => !body.contains(el) && (el.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING) && /pbs\.twimg\.com\/media\//.test(imageURL(el)));
  if (cover) { const fig = document.createElement('figure'); fig.className = 'cover'; appendImage(fig,imageURL(cover),cover.alt); out.append(fig); }
  for (const node of body.childNodes) clean(node,out);
  if (!out.textContent.trim()) return {error:'正文为空，请等待页面加载后重试。'};
  return {title,author,published,source: url.origin + url.pathname, captured:new Date().toISOString(), html:out.innerHTML, imageCount:images.size, chars:out.textContent.trim().length};
}
