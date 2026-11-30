import { transform } from 'sucrase'
import type { ArtifactType } from '@shared/types'

/**
 * Builds the page a sandboxed artifact frame loads. Pure functions (no Electron) so they can be
 * unit tested. Every page gets a small bridge that reports errors to Worky and opens links in
 * the user's browser instead of navigating the frame.
 */

export const RUNTIME_BASE = 'worky-artifact://app/runtime/'

/** Content Security Policy for artifact pages: inline code and a few public CDNs, nothing local. */
export const ARTIFACT_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' worky-artifact: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com",
  "style-src 'unsafe-inline' worky-artifact: https://fonts.googleapis.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com",
  'font-src data: https://fonts.gstatic.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com',
  'img-src data: blob: https: http:',
  'media-src data: blob: https:',
  'connect-src https:',
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'"
].join('; ')

const BRIDGE = `<script>(function(){
  function report(m){try{parent.postMessage({source:'worky-artifact',kind:'error',message:String(m).slice(0,4000)},'*')}catch(e){}}
  window.addEventListener('error',function(e){report(e.error&&e.error.stack||e.message)});
  window.addEventListener('unhandledrejection',function(e){var r=e.reason;report(r&&r.stack||r)});
  document.addEventListener('click',function(e){
    var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(!a)return;
    var h=a.getAttribute('href')||'';if(h.charAt(0)==='#')return;
    if(/^(https?:|mailto:)/i.test(a.href)){e.preventDefault();window.open(a.href,'_blank')}
  },true);
  parent.postMessage({source:'worky-artifact',kind:'ready'},'*');
})();</script>`

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Inline script text must not close its own <script> tag. */
function scriptSafe(s: string): string {
  return s.replace(/<(\/?)(script)/gi, '<\\$1$2').replace(/<!--/g, '<\\!--')
}

/** Compile a React component (JSX/TSX, ES modules) into CommonJS the runtime can run. */
export function compileReact(source: string): { code: string } | { error: string } {
  try {
    const { code } = transform(source, {
      transforms: ['jsx', 'typescript', 'imports'],
      jsxRuntime: 'automatic',
      production: true,
      filePath: 'artifact.tsx'
    })
    // Components that aren't exported (`function App() {}`) are still found.
    const fallback = `\n;if(!module.exports.default){try{if(typeof App==='function')module.exports.default=App}catch(e){}}`
    return { code: code + fallback }
  } catch (err: any) {
    return { error: String(err?.message ?? err) }
  }
}

function page(head: string, body: string, theme: 'light' | 'dark', extraClass = ''): string {
  return `<!doctype html><html class="${theme === 'dark' ? 'dark' : ''} ${extraClass}" style="color-scheme:${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${BRIDGE}${head}</head><body>${body}</body></html>`
}

const BASE_STYLE = (theme: 'light' | 'dark') =>
  `<style>html,body{margin:0;min-height:100%;background:${theme === 'dark' ? '#0b0b0c' : '#ffffff'};color:${theme === 'dark' ? '#ededed' : '#111'};font-family:Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}</style>`

export function composeArtifact(type: ArtifactType, content: string, theme: 'light' | 'dark'): string {
  switch (type) {
    case 'html': {
      const doc = /<html[\s>]/i.test(content) ? content : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${content}</body></html>`
      // Put the bridge first in <head> so errors from the page's own scripts are reported.
      if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, (m) => `${m}<meta charset="utf-8">${BRIDGE}`)
      return doc.replace(/<html[^>]*>/i, (m) => `${m}<head><meta charset="utf-8">${BRIDGE}</head>`)
    }
    case 'react': {
      const compiled = compileReact(content)
      // dark: utilities follow Worky's theme (the class on <html>), not the OS setting.
      const head = `${BASE_STYLE(theme)}<style type="text/tailwindcss">@custom-variant dark (&:where(.dark, .dark *));</style><script src="${RUNTIME_BASE}tailwind.js"></script><script src="${RUNTIME_BASE}runtime.js"></script>`
      if ('error' in compiled) {
        return page(head, `<div id="root"></div><script>__worky.report(${JSON.stringify('Compile error: ' + compiled.error)});__worky.showError('This component doesn’t compile',${scriptSafe(JSON.stringify(compiled.error))})</script>`, theme)
      }
      return page(head, `<div id="root"></div><script>__worky.run(${scriptSafe(JSON.stringify(compiled.code))})</script>`, theme)
    }
    case 'mermaid': {
      const head = `${BASE_STYLE(theme)}<style>
        html,body{height:100%;overflow:hidden}
        #stage{position:fixed;inset:0;overflow:hidden;cursor:grab;touch-action:none}
        #stage.drag{cursor:grabbing}
        #d{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform}
        #d svg{display:block;max-width:none!important}
        #zoom{position:fixed;right:14px;bottom:14px;display:flex;gap:2px;padding:3px;border-radius:10px;background:${theme === 'dark' ? '#1c1c1f' : '#fff'};border:1px solid ${theme === 'dark' ? '#2e2e33' : '#e4e4e7'};box-shadow:0 1px 3px rgba(0,0,0,.08);font:12px/1 Inter,ui-sans-serif,system-ui,sans-serif}
        #zoom button{all:unset;cursor:pointer;min-width:26px;height:26px;padding:0 6px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border-radius:7px;color:inherit}
        #zoom button:hover{background:${theme === 'dark' ? '#2a2a2e' : '#f4f4f5'}}
        #pct{min-width:44px;opacity:.7}
      </style><script src="${RUNTIME_BASE}mermaid.js"></script>`
      const body = `<div id="stage"><div id="d"></div></div>
      <div id="zoom"><button id="out" title="Zoom out">−</button><button id="pct" title="Fit to view">100%</button><button id="in" title="Zoom in">+</button></div>
      <script>(function(){
        var src=${scriptSafe(JSON.stringify(content))};
        var stage=document.getElementById('stage'),d=document.getElementById('d'),pct=document.getElementById('pct');
        var s=1,x=0,y=0,w=0,h=0;
        function apply(){d.style.transform='translate('+x+'px,'+y+'px) scale('+s+')';pct.textContent=Math.round(s*100)+'%'}
        function fit(){if(!w)return;var W=stage.clientWidth-56,H=stage.clientHeight-56;s=Math.min(W/w,H/h,1.6);x=(stage.clientWidth-w*s)/2;y=Math.max(28,(stage.clientHeight-h*s)/2);apply()}
        function zoom(f,cx,cy){var n=Math.min(8,Math.max(0.1,s*f));cx=cx==null?stage.clientWidth/2:cx;cy=cy==null?stage.clientHeight/2:cy;x=cx-(cx-x)*n/s;y=cy-(cy-y)*n/s;s=n;apply()}
        stage.addEventListener('wheel',function(e){e.preventDefault();zoom(Math.exp(-e.deltaY*0.0015),e.clientX,e.clientY)},{passive:false});
        var drag=null;stage.addEventListener('pointerdown',function(e){drag={px:e.clientX,py:e.clientY,x:x,y:y};stage.setPointerCapture(e.pointerId);stage.classList.add('drag')});
        stage.addEventListener('pointermove',function(e){if(!drag)return;x=drag.x+e.clientX-drag.px;y=drag.y+e.clientY-drag.py;apply()});
        stage.addEventListener('pointerup',function(){drag=null;stage.classList.remove('drag')});
        stage.addEventListener('dblclick',fit);window.addEventListener('resize',fit);
        document.getElementById('in').onclick=function(){zoom(1.25)};document.getElementById('out').onclick=function(){zoom(0.8)};pct.onclick=fit;
        mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:${JSON.stringify(theme === 'dark' ? 'dark' : 'neutral')},fontFamily:'Inter,ui-sans-serif,system-ui,sans-serif'});
        mermaid.render('worky-diagram',src).then(function(r){
          d.innerHTML=r.svg;var svg=d.querySelector('svg');var vb=svg.viewBox&&svg.viewBox.baseVal;
          w=vb&&vb.width||svg.getBoundingClientRect().width;h=vb&&vb.height||svg.getBoundingClientRect().height;
          svg.removeAttribute('style');svg.setAttribute('width',w);svg.setAttribute('height',h);fit();
        }).catch(function(e){var m=e&&e.message||String(e);parent.postMessage({source:'worky-artifact',kind:'error',message:'Diagram error: '+m},'*');
          var p=document.createElement('pre');p.style.cssText='margin:24px;color:#b91c1c;white-space:pre-wrap;font:12px/1.55 ui-monospace,monospace';p.textContent=m;stage.replaceWith(p)});
      })()</script>`
      return page(head, body, theme)
    }
    default:
      return page(BASE_STYLE(theme), `<pre style="padding:16px;white-space:pre-wrap">${escapeHtml(content)}</pre>`, theme)
  }
}
