from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory
import base64
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a3sAAAAASUVORK5CYII='
# Generate known valid test image (avoid external network).
from PIL import Image
from io import BytesIO
buf=BytesIO(); Image.new('RGB',(400,180),'#387d8b').save(buf,format='PNG'); png=base64.b64encode(buf.getvalue()).decode()
fixture=f'''<main data-testid="primaryColumn"><article data-testid="twitterArticleReadView"><h1 data-testid="twitterArticleTitle">Sample &amp; Test</h1><div data-testid="User-Name">Alice @alice</div><time datetime="2026-12-01">Dec 1</time><div data-testid="twitterArticleRichTextView"><div class="longform-header-one">Section</div><p>Hello <strong>world</strong>.</p><img src="data:image/png;base64,{png}" alt="Example figure"><pre>print(1)</pre><a href="https://example.com/">Reference</a><button>Like</button></div></article><aside>Trending topic</aside><div>Reply from another user</div></main>'''
with TemporaryDirectory() as d, sync_playwright() as p:
    browser=p.chromium.launch(executable_path=which('chromium'),headless=True)
    page=browser.new_page(); page.set_content(fixture)
    extractor=(root/'extract.js').read_text()
    # Mock location in a lexical scope; no requests to X or extension installation.
    def run(url):
        return page.evaluate('(url)=>{const location={href:url};'+extractor+';try{return extractArticle()}catch(e){return {error:e.message}}}',url)
    capture=run('https://x.com/alice/article/123');assert capture['title']=='Sample & Test';assert capture['author']=='Alice @alice';assert '<h2>Section</h2>' in capture['html'];assert 'Trending topic' not in capture['html'] and 'Reply from' not in capture['html'] and '>Like<' not in capture['html'];assert capture['imageCount']==1
    assert run('https://example.org/alice/article/123')['error'];assert run('https://x.com/home')['error']
    page.set_content('<main><article>Normal post</article></main>');assert run('https://x.com/alice/status/123')['error']
    page.set_content('<main data-testid="primaryColumn"><article><h1>Semantic article</h1><section data-article-body-html><p>Semantic text</p></section></article></main>');assert run('https://x.com/alice/article/456')['title']=='Semantic article'
    # Standalone reader: metadata, rich content and author recommendations are siblings.
    page.set_content(f'''<main><h1>Standalone reader</h1>
        <div><button>Follow</button><div role="group"><a href="/alice/status/456/analytics">Views</a></div></div>
        <div><div><p>First paragraph.</p><h3>Section</h3><img src="data:image/png;base64,{png}">
        <p>Last paragraph.</p></div></div>
        <div><a href="/alice">Alice</a><a href="/alice/articles">More Articles</a></div></main>''')
    reader=run('https://x.com/alice/article/456')
    assert reader.get('title')=='Standalone reader', reader.get('error')
    assert reader['author']=='@alice' and reader['imageCount']==1
    assert all(s in reader['html'] for s in ['First paragraph.', '<h3>Section</h3>', 'Last paragraph.'])
    assert not any(s in reader['html'] for s in ['Standalone reader','Follow','Views','More Articles'])
    assert run('https://x.com/alice/status/456')['error']
    page.set_content('<h1>Reader</h1><div class="DraftEditor-root"><div data-contents="true"><div data-block="true">Draft paragraph</div></div></div>')
    assert 'Draft paragraph' in run('https://x.com/alice/article/456')['html']
    page.set_content('<main><h1>Loading</h1><aside><p>Unrelated</p><p>Related</p></aside></main>')
    missing=run('https://x.com/alice/article/456')
    assert '未找到文章正文' in missing['error']
    # A failed injection must carry an error string back across the Chrome
    # boundary. The popup should neither store it as an article nor open a tab.
    page.set_content('<button id="html">HTML</button><button id="pdf">PDF</button><p id="status"></p>')
    page.evaluate("""(result) => {
        window.chrome = {
            tabs: {query: async () => [{id:1, url:'https://x.com/alice/article/456'}]},
            scripting: {executeScript: async () => [{result}]}
        };
        window.extractArticle = () => result;
        window.saveCapture = () => {window.saved = true};
    }""", missing)
    page.add_script_tag(content=(root/'popup.js').read_text())
    page.click('#html')
    assert page.locator('#status').inner_text()==missing['error']
    assert not page.evaluate('()=>!!window.saved')
    assert page.is_enabled('#html') and page.is_enabled('#pdf')
    print('PASS: standalone reader, missing body and popup error handling')
    page.goto('about:blank')
    page.set_content('<header class="toolbar"><span id="status"></span><button id="html" disabled>HTML</button><button id="pdf" disabled>PDF</button></header><main class="paper" id="paper" hidden></main>')
    css=(root/'reader.css').read_text(); page.add_style_tag(content=css+(root/'viewer.css').read_text())
    # Run the actual viewer with a mocked local database and CSS resource.
    page.evaluate('(args)=>{const [capture,css,code]=args;window.readCapture=async()=>capture;window.chrome={runtime:{getURL:()=>"reader.css"}};window.fetch=async()=>({text:async()=>css});window.exportedBlob=null;URL.createObjectURL=(blob)=>{window.exportedBlob=blob;return "blob:mock"};HTMLAnchorElement.prototype.click=function(){};const script=document.createElement("script");script.textContent=code;document.body.append(script);}',[capture,css,(root/'viewer.js').read_text()])
    page.wait_for_function('!document.querySelector("#html").disabled');assert '1 张图片已内嵌' in page.locator('#status').inner_text();assert page.locator('.article-content img').evaluate('(i)=>i.complete&&i.naturalWidth===400')
    page.click('#html'); html=page.evaluate('()=>window.exportedBlob.text()');assert 'data:image/png;base64,' in html;assert 'Trending topic' not in html;assert 'toolbar' not in html;assert 'Sample &amp; Test' in html
    page.set_content(html);assert page.locator('img').evaluate('(i)=>i.complete&&i.naturalWidth===400');assert page.locator('h1').inner_text()=='Sample & Test'
    page.screenshot(path=Path(d)/'preview.png')
    try:
        pdf=page.pdf(format='A4',print_background=True,prefer_css_page_size=True);assert pdf.startswith(b'%PDF');print('PASS: PDF rendering')
    except Exception as e: print('PDF rendering not available:',e)
    browser.close()
    print('PASS: X-only/Article-only guards, rich-text extraction, standalone HTML with embedded image (mocked browser test)')
