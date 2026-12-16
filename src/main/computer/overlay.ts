import { BrowserWindow, screen } from 'electron'

/**
 * A click-through, always-on-top window over the screen while an agent uses the computer: a soft
 * glowing edge, the agent's cursor gliding to each target with the target outlined, a pill with
 * what Worky is doing (and, in voice mode, what it heard) and Stop, a card that pauses before
 * anything that can't be undone, and marks that point things out (a circle, box or arrow with a
 * few words). In a Live session the pill gives way to the Live bar. It is left out of the agent's screenshots. Only the pill and the
 * card take the mouse: hovering them flips the window to clickable through a hash change, and
 * their buttons navigate to worky-stop:, worky-go: or worky-cancel:.
 */

const HTML = (label: string, hotkey: string) => `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
html,body{width:100%;height:100%;overflow:hidden;background:transparent;font:500 13px/1.2 'Segoe UI',system-ui,-apple-system,sans-serif;-webkit-user-select:none;cursor:default}
#edge{position:fixed;inset:0;border-radius:10px;box-shadow:inset 0 0 0 2px rgba(86,159,255,.85),inset 0 0 36px 4px rgba(86,159,255,.35);animation:pulse 2.4s ease-in-out infinite}
@keyframes pulse{50%{box-shadow:inset 0 0 0 2px rgba(86,159,255,.65),inset 0 0 22px 2px rgba(86,159,255,.22)}}
#pill{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:6px 6px 6px 14px;border-radius:999px;background:rgba(18,18,20,.92);color:#f1f2f3;box-shadow:0 0 0 1px rgba(255,255,255,.08),0 12px 32px -8px rgba(0,0,0,.6);backdrop-filter:blur(12px)}
#dot{width:8px;height:8px;border-radius:50%;background:#569fff;box-shadow:0 0 0 0 rgba(86,159,255,.7);animation:ping 1.6s infinite}
@keyframes ping{70%{box-shadow:0 0 0 8px rgba(86,159,255,0)}100%{box-shadow:0 0 0 0 rgba(86,159,255,0)}}
#what{max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#c9cbcf;font-weight:400}
#stop{border:0;border-radius:999px;padding:6px 12px;background:#f1f2f3;color:#101214;font:600 12.5px 'Segoe UI',system-ui,sans-serif;cursor:pointer}
#stop:hover{background:#fff}
#stop small{font-weight:500;opacity:.55;margin-left:6px}
#cur{position:fixed;left:-100px;top:-100px;transition-property:left,top;transition-duration:.32s;transition-timing-function:cubic-bezier(.22,1,.36,1);pointer-events:none;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35))}
#mark{position:fixed;display:none;border-radius:8px;box-shadow:0 0 0 2px #569fff,0 0 0 6px rgba(86,159,255,.25);pointer-events:none;transition:all .18s ease-out}
#heard{display:none;max-width:420px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#fff;font-weight:500}
#heard:before{content:'“';opacity:.6}#heard:after{content:'”';opacity:.6}
#ask{position:fixed;display:none;width:340px;padding:14px 14px 12px;border-radius:16px;background:rgba(18,18,20,.96);color:#f1f2f3;box-shadow:0 0 0 1px rgba(255,255,255,.1),0 18px 48px -12px rgba(0,0,0,.7)}
#ask h4{font:600 13.5px/1.35 'Segoe UI',system-ui,sans-serif;margin:0 0 4px}
#ask p{font:400 12.5px/1.4 'Segoe UI',system-ui,sans-serif;color:#b9bcc1;margin:0 0 10px}
#ask .bar{height:3px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden;margin:0 0 10px}
#ask .bar i{display:block;height:100%;width:100%;background:#569fff;transform-origin:left}
#ask .row{display:flex;gap:8px;justify-content:flex-end}
#ask button{border:0;border-radius:999px;padding:6px 14px;font:600 12.5px 'Segoe UI',system-ui,sans-serif;cursor:pointer}
#ask .no{background:#f1f2f3;color:#101214}#ask .yes{background:rgba(255,255,255,.12);color:#f1f2f3}
#cur .tag{position:absolute;left:20px;top:20px;padding:3px 8px;border-radius:999px;background:#569fff;color:#fff;font-size:11.5px;font-weight:600;white-space:nowrap}
.ripple{position:fixed;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:2px solid #569fff;pointer-events:none;animation:rip .55s ease-out forwards}
@keyframes rip{from{transform:scale(.2);opacity:1}to{transform:scale(1.4);opacity:0}}
#notes{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
#notes .ink{fill:none;stroke:#569fff;stroke-width:3.5;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 6px rgba(86,159,255,.55));stroke-dasharray:1;stroke-dashoffset:1;animation:draw .45s cubic-bezier(.22,1,.36,1) forwards}
@keyframes draw{to{stroke-dashoffset:0}}
.note{position:fixed;max-width:280px;padding:5px 10px;border-radius:10px;background:#569fff;color:#fff;font:600 13px/1.3 'Segoe UI',system-ui,-apple-system,sans-serif;box-shadow:0 8px 24px -8px rgba(0,0,0,.5);opacity:0;transform:translateY(4px);animation:pop .25s .2s ease-out forwards}
@keyframes pop{to{opacity:1;transform:none}}
body.live #pill{display:none}
@media (prefers-reduced-motion:reduce){#edge,#dot{animation:none}#cur{transition:none}#notes .ink{animation:none;stroke-dashoffset:0}.note{animation:none;opacity:1;transform:none}}
</style></head><body>
<div id="edge"></div>
<div id="pill"><span id="dot"></span><span><b id="who"></b> is using your computer</span><span id="heard"></span><span id="what"></span><button id="stop" title="Esc twice, or ${hotkey}">Stop<small>Esc Esc</small></button></div>
<div id="mark"></div>
<svg id="notes"></svg><div id="labels"></div>
<div id="ask"><h4 id="askt"></h4><p id="askp"></p><div class="bar" id="askbar"><i id="askfill"></i></div><div class="row"><button class="yes" id="askyes"></button><button class="no" id="askno">Stop</button></div></div>
<div id="cur"><svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2.5l15.5 9.2-6.6 1.6 3.9 7-2.9 1.6-3.9-7-4.9 4.6z" fill="#569fff" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="tag" id="tag"></span></div>
<script>
const who=document.getElementById('who');who.textContent=${JSON.stringify(label)};
const tag=document.getElementById('tag');tag.textContent=${JSON.stringify(label)};
const pill=document.getElementById('pill'),ask=document.getElementById('ask'),mark=document.getElementById('mark');
for(const el of [pill,ask]){el.addEventListener('mouseenter',()=>{location.hash='hot'});el.addEventListener('mouseleave',()=>{location.hash='cold'})}
document.getElementById('stop').addEventListener('click',()=>{location.href='worky-stop:now'});
document.getElementById('askyes').addEventListener('click',()=>{location.href='worky-go:now'});
document.getElementById('askno').addEventListener('click',()=>{location.href='worky-cancel:now'});
window.__wk={
  move(x,y,ms){const c=document.getElementById('cur');if(ms!=null)c.style.transitionDuration=(ms/1000)+'s';c.style.left=x+'px';c.style.top=y+'px'},
  click(x,y){this.move(x,y);setTimeout(()=>{const r=document.createElement('div');r.className='ripple';r.style.left=x+'px';r.style.top=y+'px';document.body.appendChild(r);setTimeout(()=>r.remove(),600)},80)},
  mark(r){if(!r){mark.style.display='none';return}mark.style.display='block';mark.style.left=(r.x-3)+'px';mark.style.top=(r.y-3)+'px';mark.style.width=(r.width+6)+'px';mark.style.height=(r.height+6)+'px'},
  say(t){document.getElementById('what').textContent=t?'· '+t:''},
  heard(t){const h=document.getElementById('heard');h.style.display=t?'inline':'none';h.textContent=t||''},
  who(t){who.textContent=t;tag.textContent=t},
  live(on){document.body.classList.toggle('live',!!on)},
  note(o){
    const NS='http://www.w3.org/2000/svg',svg=document.getElementById('notes'),W=window.innerWidth,H=window.innerHeight;
    const pad=8,cx=o.x+o.w/2,cy=o.y+o.h/2;let el,lx=cx,ly=o.y+o.h+pad+12,below=ly+34<H;
    if(o.style==='box'){el=document.createElementNS(NS,'rect');el.setAttribute('x',o.x-pad);el.setAttribute('y',o.y-pad);el.setAttribute('width',o.w+pad*2);el.setAttribute('height',o.h+pad*2);el.setAttribute('rx',10)}
    else if(o.style==='arrow'){
      const fx=cx-130<12?cx+130:cx-130,fy=cy+90>H-12?cy-90:cy+90,tx=fx<cx?o.x-6:o.x+o.w+6,ty=fy>cy?o.y+o.h+6:o.y-6;
      const a=Math.atan2(ty-fy,tx-fx),h=14,qx=(fx+tx)/2+(ty-fy)*.18,qy=(fy+ty)/2-(tx-fx)*.18;
      el=document.createElementNS(NS,'path');
      el.setAttribute('d','M'+fx+' '+fy+' Q'+qx+' '+qy+' '+tx+' '+ty+' M'+(tx-h*Math.cos(a-.45))+' '+(ty-h*Math.sin(a-.45))+' L'+tx+' '+ty+' L'+(tx-h*Math.cos(a+.45))+' '+(ty-h*Math.sin(a+.45)));
      lx=fx;ly=fy+(fy>cy?10:-44);below=true
    } else {el=document.createElementNS(NS,'ellipse');el.setAttribute('cx',cx);el.setAttribute('cy',cy);el.setAttribute('rx',o.w/2+pad+6);el.setAttribute('ry',o.h/2+pad+2);ly=cy+o.h/2+pad+14;below=ly+34<H}
    el.setAttribute('class','ink');el.setAttribute('pathLength','1');svg.appendChild(el);
    if(o.label){const d=document.createElement('div');d.className='note';d.textContent=o.label;document.getElementById('labels').appendChild(d);
      const r=d.getBoundingClientRect();d.style.left=Math.min(Math.max(8,lx-r.width/2),W-r.width-8)+'px';d.style.top=(below?ly:Math.max(8,o.y-pad-12-r.height))+'px'}
  },
  clearNotes(){document.getElementById('notes').innerHTML='';document.getElementById('labels').innerHTML=''},
  ask(o){
    if(!o){ask.style.display='none';location.hash='cold';return}
    document.getElementById('askt').textContent=o.title;
    document.getElementById('askp').textContent=o.pay?'Worky is waiting for your OK before it pays or buys anything.':'This can’t be undone. Worky goes ahead when the bar runs out; Esc or Stop cancels it.';
    document.getElementById('askyes').textContent=o.pay?'Allow':'Go now';
    const bar=document.getElementById('askbar'),fill=document.getElementById('askfill');
    bar.style.display=o.ms?'block':'none';fill.style.transition='none';fill.style.transform='scaleX(1)';
    const w=window.innerWidth,h=window.innerHeight,r=o.rect;
    let x=r?Math.min(Math.max(8,r.x+r.width/2-170),w-348):w/2-170, y=r?(r.y+r.height+14+170<h?r.y+r.height+14:Math.max(56,r.y-150)):64;
    ask.style.left=x+'px';ask.style.top=y+'px';ask.style.display='block';
    if(o.ms)requestAnimationFrame(()=>requestAnimationFrame(()=>{fill.style.transition='transform '+(o.ms/1000)+'s linear';fill.style.transform='scaleX(0)'}));
  }
};
</script></body></html>`

/** The overlay's page, for tests: the pointer, marks, notes and the pause card. */
export const overlayPage = (label: string, hotkey: string) => HTML(label, hotkey)

export class ComputerOverlay {
  private win: BrowserWindow | null = null
  private origin = { x: 0, y: 0 }
  /** The pause card on screen, waiting for its answer. */
  private answer: ((a: 'go' | 'stop') => void) | null = null

  constructor(private onStop: () => void) {}

  /** Linux X11 without a compositor draws transparent windows black, so the overlay is Windows and macOS only. */
  get supported() {
    return process.platform === 'win32' || process.platform === 'darwin'
  }

  show(label: string, hotkey: string, opts: { live?: boolean } = {}) {
    if (!this.supported) return
    if (this.win && !this.win.isDestroyed()) {
      void this.exec(`__wk.who(${JSON.stringify(label)})`)
      void this.exec(`__wk.live(${opts.live ? 'true' : 'false'})`)
      if (!this.win.isVisible()) this.win.showInactive()
      return
    }
    const d = screen.getPrimaryDisplay()
    this.origin = { x: d.bounds.x, y: d.bounds.y }
    const win = new BrowserWindow({
      ...d.bounds,
      transparent: true,
      frame: false,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      fullscreenable: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    this.win = win
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.setIgnoreMouseEvents(true, { forward: true })
    // Left out of screen captures, so the agent sees the screen, not its own overlay.
    win.setContentProtection(true)
    win.webContents.on('will-navigate', (e, url) => {
      e.preventDefault()
      if (url.startsWith('worky-stop:')) this.onStop()
      else if (url.startsWith('worky-go:')) this.answer?.('go')
      else if (url.startsWith('worky-cancel:')) this.answer?.('stop')
    })
    win.webContents.on('did-navigate-in-page', (_e, url) => {
      if (!this.win || this.win.isDestroyed()) return
      this.win.setIgnoreMouseEvents(!url.endsWith('#hot'), { forward: true })
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(HTML(label, hotkey)))
    if (opts.live) win.webContents.once('did-finish-load', () => void this.exec('__wk.live(true)'))
    win.once('ready-to-show', () => win.showInactive())
  }

  private exec(js: string) {
    if (!this.win || this.win.isDestroyed()) return Promise.resolve()
    return this.win.webContents.executeJavaScript(`window.__wk && (${js})`, true).catch(() => {})
  }

  /** Move the cursor to a point on the screen, in DIPs, gliding for `ms`. */
  move(x: number, y: number, ms?: number) {
    return this.exec(`__wk.move(${Math.round(x - this.origin.x)}, ${Math.round(y - this.origin.y)}${ms != null ? `, ${Math.max(0, Math.round(ms))}` : ''})`)
  }

  /** Outline the control Worky is about to use (null clears it). */
  mark(r: { x: number; y: number; width: number; height: number } | null) {
    return this.exec(`__wk.mark(${r ? JSON.stringify({ x: Math.round(r.x - this.origin.x), y: Math.round(r.y - this.origin.y), width: Math.round(r.width), height: Math.round(r.height) }) : 'null'})`)
  }

  /** In voice mode: what Worky heard the person say. */
  heard(text: string) {
    return this.exec(`__wk.heard(${JSON.stringify(text.slice(-120))})`)
  }

  /**
   * Pause before a click that can't be undone. A payment waits for Allow (and is refused after two
   * minutes); a send or delete goes ahead when `ms` runs out unless the person stops it.
   */
  confirm(o: { title: string; kind: 'pay' | 'irreversible'; ms: number; rect?: { x: number; y: number; width: number; height: number } }): Promise<'go' | 'stop'> {
    if (!this.win || this.win.isDestroyed()) return Promise.resolve('stop')
    this.answer?.('stop')
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(o.ms ? 'go' : 'stop'), o.ms || 120_000)
      const finish = (a: 'go' | 'stop') => {
        clearTimeout(timer)
        if (this.answer !== finish) return
        this.answer = null
        void this.exec('__wk.ask(null)')
        if (this.win && !this.win.isDestroyed()) this.win.setIgnoreMouseEvents(true, { forward: true })
        resolve(a)
      }
      this.answer = finish
      const rect = o.rect ? { x: o.rect.x - this.origin.x, y: o.rect.y - this.origin.y, width: o.rect.width, height: o.rect.height } : null
      void this.exec(`__wk.ask(${JSON.stringify({ title: o.title.slice(0, 90), pay: o.kind === 'pay', ms: o.ms, rect })})`)
    })
  }

  /** Point something out: a circle, box or arrow around a rectangle (in DIPs), with a few words. */
  note(r: { x: number; y: number; width: number; height: number }, label: string, style: 'circle' | 'box' | 'arrow') {
    return this.exec(
      `__wk.note(${JSON.stringify({ x: Math.round(r.x - this.origin.x), y: Math.round(r.y - this.origin.y), w: Math.round(r.width), h: Math.round(r.height), label: label.slice(0, 80), style })})`
    )
  }

  /** Take every mark off the screen. */
  clearNotes() {
    return this.exec('__wk.clearNotes()')
  }

  click(x: number, y: number) {
    return this.exec(`__wk.click(${Math.round(x - this.origin.x)}, ${Math.round(y - this.origin.y)})`)
  }

  say(text: string) {
    return this.exec(`__wk.say(${JSON.stringify(text.slice(0, 80))})`)
  }

  /** Fully transparent for a capture (content protection isn't honoured everywhere). */
  async hideForCapture<T>(fn: () => Promise<T>): Promise<T> {
    const w = this.win
    if (!w || w.isDestroyed() || !w.isVisible()) return fn()
    w.setOpacity(0)
    await new Promise((r) => setTimeout(r, 40))
    try {
      return await fn()
    } finally {
      if (!w.isDestroyed()) w.setOpacity(1)
    }
  }

  hide() {
    this.answer?.('stop')
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }
}
