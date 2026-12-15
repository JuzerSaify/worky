import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { MAC_KEY_CODES, MODIFIERS, windowsVk, xdotoolKey } from '@shared/computer'

/**
 * Native mouse, keyboard and window access, per platform, without native modules:
 *  - Windows: one long-lived PowerShell that compiles a small C# helper (SendInput, UI Automation).
 *  - macOS: JXA (osascript) with CoreGraphics events and System Events.
 *  - Linux (X11): xdotool and wmctrl; the accessibility tree through AT-SPI (python3-gi) when present.
 * Coordinates here are native screen coordinates (physical pixels on Windows and Linux, points on macOS).
 */

export interface WindowInfo {
  title: string
  app: string
  active?: boolean
}

export interface UiElement {
  role: string
  name: string
  value?: string
  x: number
  y: number
  width: number
  height: number
  enabled: boolean
  focused?: boolean
}

export type Button = 'left' | 'right' | 'middle'

export interface InputDriver {
  /** null when ready, or why computer use can't work here. */
  check(): Promise<string | null>
  move(x: number, y: number): Promise<void>
  click(x: number, y: number, button: Button, count: number, modifiers: string[]): Promise<void>
  drag(x1: number, y1: number, x2: number, y2: number): Promise<void>
  type(text: string): Promise<void>
  keys(keys: string[], repeat: number): Promise<void>
  scroll(x: number, y: number, direction: 'up' | 'down' | 'left' | 'right', amount: number): Promise<void>
  open(target: string): Promise<void>
  focus(title: string): Promise<string | null>
  windows(): Promise<WindowInfo[]>
  /**
   * Elements of the foreground window (controls and visible text), or null where the platform or
   * the app doesn't expose them.
   */
  elements(): Promise<UiElement[] | null>
  /** Set a field's value directly through accessibility (element index from the last elements()). false if it can't. */
  setValue(index: number, text: string): Promise<boolean>
  /** Press (invoke) an element through accessibility, for apps that don't report where it is. false if it can't. */
  press(index: number): Promise<boolean>
  dispose(): void
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64')

function run(cmd: string, args: string[], timeout = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).toString().trim().slice(0, 400)))
      else resolve(stdout.toString())
    })
  })
}

// ───────────────────────────── Windows ─────────────────────────────

const CSHARP = String.raw`
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Windows.Automation;

public static class WK {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);

  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }

  static void Send(INPUT i) { SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))); }
  static INPUT Mouse(uint flags, uint data) { var i = new INPUT(); i.type = 0; i.u.mi.dwFlags = flags; i.u.mi.mouseData = data; return i; }
  static INPUT Key(ushort vk, ushort scan, uint flags) { var i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i; }

  public static void Move(int x, int y) { SetCursorPos(x, y); }
  public static void Button(string b, bool down) {
    uint f = b == "right" ? (down ? 0x0008u : 0x0010u) : b == "middle" ? (down ? 0x0020u : 0x0040u) : (down ? 0x0002u : 0x0004u);
    Send(Mouse(f, 0));
  }
  public static void Wheel(int notches, bool horizontal) { Send(Mouse(horizontal ? 0x01000u : 0x0800u, (uint)(notches * 120))); }
  public static void KeyDown(int vk, bool ext) { Send(Key((ushort)vk, 0, ext ? 1u : 0u)); }
  public static void KeyUp(int vk, bool ext) { Send(Key((ushort)vk, 0, (ext ? 1u : 0u) | 2u)); }
  public static void Text(string s) {
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n') { KeyDown(0x0D, false); KeyUp(0x0D, false); continue; }
      Send(Key(0, c, 4u));
      Send(Key(0, c, 4u | 2u));
      System.Threading.Thread.Sleep(4);
    }
  }
  public static bool Focus(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    // Alt nudge lets a background process take the foreground.
    KeyDown(0x12, false); KeyUp(0x12, false);
    return SetForegroundWindow(h);
  }

  static string Clean(string s) { return (s ?? "").Replace("\t", " ").Replace("\r", " ").Replace("\n", " ").Trim(); }
  static string Cut(string s, int n) { s = Clean(s); return s.Length > n ? s.Substring(0, n) : s; }

  static List<AutomationElement> last = new List<AutomationElement>();

  public static bool SetValue(int i, string v) {
    if (i < 0 || i >= last.Count) return false;
    try {
      object p;
      if (last[i].TryGetCurrentPattern(ValuePattern.Pattern, out p) && !((ValuePattern)p).Current.IsReadOnly) { ((ValuePattern)p).SetValue(v); return true; }
    } catch { }
    return false;
  }

  public static bool Press(int i) {
    if (i < 0 || i >= last.Count) return false;
    try {
      object p;
      if (last[i].TryGetCurrentPattern(InvokePattern.Pattern, out p)) { ((InvokePattern)p).Invoke(); return true; }
      if (last[i].TryGetCurrentPattern(TogglePattern.Pattern, out p)) { ((TogglePattern)p).Toggle(); return true; }
      if (last[i].TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) { ((SelectionItemPattern)p).Select(); return true; }
    } catch { }
    return false;
  }

  public static string Elements(int limit) {
    last.Clear();
    var sb = new StringBuilder();
    IntPtr fg = GetForegroundWindow();
    if (fg == IntPtr.Zero) return "";
    AutomationElement root;
    try { root = AutomationElement.FromHandle(fg); } catch { return ""; }
    var walker = TreeWalker.ControlViewWalker;
    var queue = new Queue<KeyValuePair<AutomationElement, int>>();
    queue.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));
    int count = 0, visited = 0;
    var started = DateTime.UtcNow;
    while (queue.Count > 0 && count < limit && visited < 4000 && (DateTime.UtcNow - started).TotalMilliseconds < 4000) {
      var pair = queue.Dequeue();
      var el = pair.Key;
      visited++;
      try {
        var info = el.Current;
        var type = info.ControlType.ProgrammaticName.Replace("ControlType.", "");
        bool interesting = type == "Button" || type == "Edit" || type == "MenuItem" || type == "TabItem" || type == "Hyperlink" || type == "CheckBox" || type == "RadioButton" || type == "ComboBox" || type == "ListItem" || type == "TreeItem" || type == "SplitButton" || type == "Slider" || type == "Document" || type == "DataItem" || type == "HeaderItem" || type == "Header" || (type == "Text" && !string.IsNullOrWhiteSpace(info.Name));
        if (pair.Value > 0 && interesting && !info.IsOffscreen) {
          var r = info.BoundingRectangle;
          if (!r.IsEmpty && r.Width > 1 && r.Height > 1) {
            string value = "";
            try { object p; if (el.TryGetCurrentPattern(ValuePattern.Pattern, out p)) value = ((ValuePattern)p).Current.Value; } catch { }
            if (type == "Document" && string.IsNullOrEmpty(value)) {
              try { object tp; if (el.TryGetCurrentPattern(TextPattern.Pattern, out tp)) value = ((TextPattern)tp).DocumentRange.GetText(4000); } catch { }
            }
            try { object tg; if (string.IsNullOrEmpty(value) && el.TryGetCurrentPattern(TogglePattern.Pattern, out tg)) value = ((TogglePattern)tg).Current.ToggleState == ToggleState.On ? "on" : "off"; } catch { }
            last.Add(el);
            sb.Append(type).Append('\t').Append(Cut(info.Name, 300)).Append('\t').Append(Cut(value, type == "Document" || type == "Edit" ? 4000 : 300)).Append('\t')
              .Append((int)r.X).Append('\t').Append((int)r.Y).Append('\t').Append((int)r.Width).Append('\t').Append((int)r.Height).Append('\t')
              .Append(info.IsEnabled ? "1" : "0").Append('\t').Append(info.HasKeyboardFocus ? "1" : "0").Append('\n');
            count++;
          }
        }
        if (pair.Value < 25) {
          var child = walker.GetFirstChild(el);
          while (child != null) { queue.Enqueue(new KeyValuePair<AutomationElement, int>(child, pair.Value + 1)); child = walker.GetNextSibling(child); }
        }
      } catch { }
    }
    return sb.ToString();
  }
}
`

const PS_WINDOWS =
  "$fg = [WK]::GetForegroundWindow(); Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | ForEach-Object { $a = '0'; if ($_.MainWindowHandle -eq $fg) { $a = '1' }; ($_.MainWindowTitle -replace \"`t\", ' ') + \"`t\" + $_.ProcessName + \"`t\" + $a }"

class WindowsDriver implements InputDriver {
  private ps: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private queue: Promise<unknown> = Promise.resolve()
  private seq = 0
  private pending: { marker: string; resolve: (s: string) => void; reject: (e: Error) => void } | null = null
  private ready: Promise<void> | null = null

  private start(): Promise<void> {
    if (this.ready) return this.ready
    this.ready = new Promise<void>((resolve, reject) => {
      const ps = spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { windowsHide: true })
      this.ps = ps
      ps.stdout.setEncoding('utf8')
      ps.stdout.on('data', (chunk: string) => {
        this.buffer += chunk
        const p = this.pending
        if (!p) return
        const at = this.buffer.indexOf(p.marker)
        if (at === -1) return
        const out = this.buffer.slice(0, at)
        this.buffer = this.buffer.slice(at + p.marker.length).replace(/^\r?\n/, '')
        this.pending = null
        const err = /^ERR:(.*)$/m.exec(out)
        if (err) p.reject(new Error(err[1].trim()))
        else p.resolve(out)
      })
      ps.on('error', (e) => {
        this.ready = null
        reject(e)
      })
      ps.on('exit', () => {
        this.ps = null
        this.ready = null
        this.pending?.reject(new Error('The Windows input helper stopped.'))
        this.pending = null
      })
      const boot = [
        '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
        `$src = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(CSHARP)}'))`,
        "Add-Type -TypeDefinition $src -ReferencedAssemblies UIAutomationClient,UIAutomationTypes,WindowsBase",
        '[void][WK]::SetProcessDPIAware()'
      ].join('; ')
      this.raw(boot, 30000).then(() => resolve(), reject)
    })
    return this.ready
  }

  private raw(cmd: string, timeout = 15000): Promise<string> {
    const marker = `<<WK${++this.seq}>>`
    return new Promise<string>((resolve, reject) => {
      if (!this.ps) return reject(new Error('The Windows input helper is not running.'))
      const timer = setTimeout(() => {
        if (this.pending?.marker === marker) this.pending = null
        reject(new Error('The Windows input helper timed out.'))
      }, timeout)
      this.pending = {
        marker,
        resolve: (s) => (clearTimeout(timer), resolve(s)),
        reject: (e) => (clearTimeout(timer), reject(e))
      }
      this.ps.stdin.write(`try { ${cmd} } catch { Write-Output ('ERR:' + $_.Exception.Message) }; Write-Output '${marker}'\n`)
    })
  }

  /** Commands run one at a time, in order. */
  private exec(cmd: string, timeout?: number): Promise<string> {
    const next = this.queue.then(async () => {
      await this.start()
      return this.raw(cmd, timeout)
    })
    this.queue = next.catch(() => {})
    return next
  }

  async check() {
    try {
      await this.exec('Write-Output ok')
      return null
    } catch (e) {
      return `Windows input helper failed to start: ${(e as Error).message}`
    }
  }
  async move(x: number, y: number) {
    await this.exec(`[WK]::Move(${Math.round(x)}, ${Math.round(y)})`)
  }
  async click(x: number, y: number, button: Button, count: number, modifiers: string[]) {
    const mods = modifiers.map((m) => windowsVk(m)).filter(Boolean) as Array<{ vk: number; extended: boolean }>
    const parts = [`[WK]::Move(${Math.round(x)}, ${Math.round(y)})`, 'Start-Sleep -Milliseconds 40']
    for (const m of mods) parts.push(`[WK]::KeyDown(${m.vk}, $${m.extended})`)
    for (let i = 0; i < count; i++) parts.push(`[WK]::Button('${button}', $true)`, `[WK]::Button('${button}', $false)`, 'Start-Sleep -Milliseconds 60')
    for (const m of [...mods].reverse()) parts.push(`[WK]::KeyUp(${m.vk}, $${m.extended})`)
    await this.exec(parts.join('; '))
  }
  async drag(x1: number, y1: number, x2: number, y2: number) {
    const steps: string[] = [`[WK]::Move(${Math.round(x1)}, ${Math.round(y1)})`, "[WK]::Button('left', $true)", 'Start-Sleep -Milliseconds 80']
    for (let i = 1; i <= 12; i++) steps.push(`[WK]::Move(${Math.round(x1 + ((x2 - x1) * i) / 12)}, ${Math.round(y1 + ((y2 - y1) * i) / 12)})`, 'Start-Sleep -Milliseconds 16')
    steps.push('Start-Sleep -Milliseconds 80', "[WK]::Button('left', $false)")
    await this.exec(steps.join('; '))
  }
  async type(text: string) {
    await this.exec(`[WK]::Text([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(text)}')))`, 60000)
  }
  async keys(keys: string[], repeat: number) {
    const codes = keys.map((k) => windowsVk(k))
    const bad = keys.filter((_, i) => !codes[i])
    if (bad.length) throw new Error(`Unknown key: ${bad.join(', ')}`)
    const list = codes as Array<{ vk: number; extended: boolean }>
    const once = [...list.map((c) => `[WK]::KeyDown(${c.vk}, $${c.extended})`), ...[...list].reverse().map((c) => `[WK]::KeyUp(${c.vk}, $${c.extended})`)].join('; ')
    await this.exec(Array.from({ length: repeat }, () => once).join('; Start-Sleep -Milliseconds 30; '))
  }
  async scroll(x: number, y: number, direction: 'up' | 'down' | 'left' | 'right', amount: number) {
    const horizontal = direction === 'left' || direction === 'right'
    const sign = direction === 'up' || direction === 'right' ? 1 : -1
    await this.exec(`[WK]::Move(${Math.round(x)}, ${Math.round(y)}); Start-Sleep -Milliseconds 30; [WK]::Wheel(${sign * amount}, $${horizontal})`)
  }
  async open(target: string) {
    await this.exec(`Start-Process ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(target)}')))`, 20000)
  }
  async focus(title: string) {
    const out = await this.exec(
      `$q = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(title)}')); $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.MainWindowTitle -like "*$q*" -or $_.ProcessName -like "*$q*") } | Select-Object -First 1; if ($p) { [void][WK]::Focus($p.MainWindowHandle); Write-Output $p.MainWindowTitle }`
    )
    return out.trim() || null
  }
  async windows() {
    const out = await this.exec(PS_WINDOWS)
    return out
      .split(/\r?\n/)
      .filter((l) => l.includes('\t'))
      .map((l) => {
        const [title, app, active] = l.split('\t')
        return { title, app, active: active === '1' }
      })
  }
  async elements() {
    const out = await this.exec('Write-Output ([WK]::Elements(400))', 20000)
    return parseRows(out)
  }
  async setValue(index: number, text: string) {
    const out = await this.exec(`Write-Output ([WK]::SetValue(${Math.round(index)}, [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(text)}'))))`)
    return /True/.test(out)
  }
  async press(index: number) {
    const out = await this.exec(`Write-Output ([WK]::Press(${Math.round(index)}))`)
    return /True/.test(out)
  }
  dispose() {
    this.ps?.kill()
    this.ps = null
  }
}

// ───────────────────────────── macOS ─────────────────────────────

const JXA_PRELUDE = `ObjC.import('CoreGraphics');
function P(x,y){return $.CGPointMake(x,y)}
function post(e){$.CGEventPost($.kCGHIDEventTap,e)}
function mouse(type,x,y,btn,clicks){var e=$.CGEventCreateMouseEvent(null,type,P(x,y),btn);if(clicks)$.CGEventSetIntegerValueField(e,$.kCGMouseEventClickState,clicks);post(e)}
function delay(ms){$.NSThread.sleepForTimeInterval(ms/1000)}
`

class MacDriver implements InputDriver {
  private jxa(body: string) {
    return run('osascript', ['-l', 'JavaScript', '-e', JXA_PRELUDE + body])
  }
  private apple(script: string) {
    return run('osascript', ['-e', script])
  }
  async check() {
    try {
      await this.apple('tell application "System Events" to get name of first process whose frontmost is true')
      return null
    } catch (e) {
      return `macOS blocked control of the computer. Allow Worky in System Settings → Privacy & Security → Accessibility (and Screen Recording), then try again. (${(e as Error).message})`
    }
  }
  async move(x: number, y: number) {
    await this.jxa(`mouse($.kCGEventMouseMoved,${x},${y},$.kCGMouseButtonLeft,0)`)
  }
  async click(x: number, y: number, button: Button, count: number, modifiers: string[]) {
    const [down, up, btn] =
      button === 'right'
        ? ['$.kCGEventRightMouseDown', '$.kCGEventRightMouseUp', '$.kCGMouseButtonRight']
        : button === 'middle'
          ? ['$.kCGEventOtherMouseDown', '$.kCGEventOtherMouseUp', '$.kCGMouseButtonCenter']
          : ['$.kCGEventLeftMouseDown', '$.kCGEventLeftMouseUp', '$.kCGMouseButtonLeft']
    const flags = modifiers
      .map((m) => ({ ctrl: '$.kCGEventFlagMaskControl', shift: '$.kCGEventFlagMaskShift', alt: '$.kCGEventFlagMaskAlternate', meta: '$.kCGEventFlagMaskCommand' })[m])
      .filter(Boolean)
    const body = [`mouse($.kCGEventMouseMoved,${x},${y},${btn},0);delay(40);`]
    for (let i = 1; i <= count; i++) {
      if (flags.length) {
        body.push(
          `var d=$.CGEventCreateMouseEvent(null,${down},P(${x},${y}),${btn});$.CGEventSetIntegerValueField(d,$.kCGMouseEventClickState,${i});$.CGEventSetFlags(d,${flags.join('|')});post(d);`,
          `var u=$.CGEventCreateMouseEvent(null,${up},P(${x},${y}),${btn});$.CGEventSetIntegerValueField(u,$.kCGMouseEventClickState,${i});$.CGEventSetFlags(u,${flags.join('|')});post(u);`
        )
      } else body.push(`mouse(${down},${x},${y},${btn},${i});mouse(${up},${x},${y},${btn},${i});`)
      body.push('delay(50);')
    }
    await this.jxa(body.join(''))
  }
  async drag(x1: number, y1: number, x2: number, y2: number) {
    const body = [`mouse($.kCGEventMouseMoved,${x1},${y1},$.kCGMouseButtonLeft,0);mouse($.kCGEventLeftMouseDown,${x1},${y1},$.kCGMouseButtonLeft,1);delay(80);`]
    for (let i = 1; i <= 12; i++) body.push(`mouse($.kCGEventLeftMouseDragged,${x1 + ((x2 - x1) * i) / 12},${y1 + ((y2 - y1) * i) / 12},$.kCGMouseButtonLeft,0);delay(16);`)
    body.push(`mouse($.kCGEventLeftMouseUp,${x2},${y2},$.kCGMouseButtonLeft,1);`)
    await this.jxa(body.join(''))
  }
  async type(text: string) {
    // Line by line, with Return between, so multi-line text works in every app.
    const lines = text.split(/\r?\n/)
    const script = lines
      .map((l, i) => `${l ? `keystroke ${JSON.stringify(l)}` : ''}${i < lines.length - 1 ? '\nkey code 36' : ''}`)
      .join('\n')
    await this.apple(`tell application "System Events"\n${script}\nend tell`)
  }
  async keys(keys: string[], repeat: number) {
    const mods = keys.filter((k) => MODIFIERS.has(k)).map((m) => ({ ctrl: 'control down', shift: 'shift down', alt: 'option down', meta: 'command down' })[m]!)
    const main = keys.filter((k) => !MODIFIERS.has(k))
    if (main.length !== 1) throw new Error('Press one key at a time, with any modifiers (e.g. "cmd+shift+4").')
    const k = main[0]
    const using = mods.length ? ` using {${mods.join(', ')}}` : ''
    const stroke = MAC_KEY_CODES[k] !== undefined ? `key code ${MAC_KEY_CODES[k]}${using}` : `keystroke ${JSON.stringify(k.length === 1 ? k : k)}${using}`
    await this.apple(`tell application "System Events"\nrepeat ${repeat} times\n${stroke}\ndelay 0.03\nend repeat\nend tell`)
  }
  async scroll(x: number, y: number, direction: 'up' | 'down' | 'left' | 'right', amount: number) {
    const v = direction === 'up' ? amount : direction === 'down' ? -amount : 0
    const h = direction === 'left' ? amount : direction === 'right' ? -amount : 0
    await this.jxa(`mouse($.kCGEventMouseMoved,${x},${y},$.kCGMouseButtonLeft,0);delay(30);for(var i=0;i<${Math.max(1, amount)};i++){post($.CGEventCreateScrollWheelEvent2(null,1,2,${Math.sign(v)},${Math.sign(h)},0));delay(15)}`)
  }
  async open(target: string) {
    if (/^(https?:|mailto:)/i.test(target) || target.startsWith('/') || target.startsWith('~')) await run('open', [target.replace(/^~/, process.env.HOME ?? '~')])
    else await run('open', ['-a', target])
  }
  async focus(title: string) {
    const out = await this.apple(
      `tell application "System Events"\nset ps to (every process whose background only is false)\nrepeat with p in ps\nif (name of p contains ${JSON.stringify(title)}) then\nset frontmost of p to true\nreturn name of p\nend if\ntry\nrepeat with w in windows of p\nif (name of w contains ${JSON.stringify(title)}) then\nset frontmost of p to true\nperform action "AXRaise" of w\nreturn name of w\nend if\nend repeat\nend try\nend repeat\nend tell\nreturn ""`
    )
    return out.trim() || null
  }
  async windows() {
    const out = await this.apple(
      `set out to ""\ntell application "System Events"\nset front to name of first process whose frontmost is true\nrepeat with p in (every process whose background only is false)\ntry\nrepeat with w in windows of p\nset out to out & (name of w) & tab & (name of p) & tab & (name of p is front) & linefeed\nend repeat\nend try\nend repeat\nend tell\nreturn out`
    )
    return out
      .split(/\r?\n/)
      .filter((l) => l.includes('\t'))
      .map((l) => {
        const [t, app, active] = l.split('\t')
        return { title: t, app, active: active === 'true' }
      })
  }
  async elements() {
    const out = await run('osascript', ['-l', 'JavaScript', '-e', MAC_ELEMENTS], 25000).catch(() => null)
    if (out === null) return null
    return parseRows(out)
  }
  async setValue() {
    return false
  }
  async press() {
    return false
  }
  dispose() {}
}

/** JXA: the front window's contents through System Events, one tab-separated row each. */
const MAC_ELEMENTS = `(function(){
var se=Application('System Events');
var p=se.processes.whose({frontmost:true})[0];
var ws=p.windows();
if(!ws.length)return '';
var all=ws[0].entireContents();
var out=[];var t0=Date.now();
function c(s){return String(s==null?'':s).replace(/[\\t\\r\\n]+/g,' ').trim()}
for(var i=0;i<all.length&&out.length<400&&Date.now()-t0<15000;i++){
 try{
  var e=all[i];var pr=e.properties();
  var role=String(pr.role||'').replace(/^AX/,'');
  if(/^(Group|ScrollArea|SplitGroup|Splitter|Unknown|Toolbar|Window|Sheet|Layout|Matte|Grow)/.test(role))continue;
  var name=c(pr.title||pr.description||pr.name||'');
  var v=pr.value;var value=(typeof v==='string'||typeof v==='number')?c(v):'';
  if(role==='StaticText'&&!name){name=value;value=''}
  if(!name&&!value&&!/Button|TextField|TextArea|CheckBox|PopUp|ComboBox|MenuItem|Link|Tab|Row|Cell/.test(role))continue;
  var pos=pr.position||[0,0];var sz=pr.size||[0,0];
  if(sz[0]<2||sz[1]<2)continue;
  out.push([role,name.slice(0,300),value.slice(0,role==='TextArea'?4000:300),Math.round(pos[0]),Math.round(pos[1]),Math.round(sz[0]),Math.round(sz[1]),pr.enabled===false?'0':'1',pr.focused?'1':'0'].join('\\t'));
 }catch(x){}
}
return out.join('\\n');
})()`

function parseRows(out: string): UiElement[] {
  return out
    .split(/\r?\n/)
    .filter((l) => l.split('\t').length >= 9)
    .map((l) => {
      const [role, name, value, x, y, w, h, enabled, focused] = l.split('\t')
      return { role, name, value: value || undefined, x: +x, y: +y, width: +w, height: +h, enabled: enabled === '1', focused: focused === '1' }
    })
}

/** AT-SPI walk of the active window (python3-gi). Prints NOATSPI when it isn't available. */
const LINUX_ELEMENTS = String.raw`
import sys, time
try:
    import gi
    gi.require_version('Atspi', '2.0')
    from gi.repository import Atspi
except Exception:
    print('NOATSPI'); sys.exit(0)
S = Atspi.StateType
def clean(s, n):
    s = ' '.join(str(s or '').split())
    return s[:n]
desk = Atspi.get_desktop(0)
active = None
for i in range(desk.get_child_count()):
    app = desk.get_child_at_index(i)
    if app is None: continue
    for j in range(app.get_child_count()):
        w = app.get_child_at_index(j)
        try:
            if w is not None and w.get_state_set().contains(S.ACTIVE):
                active = w; break
        except Exception: pass
    if active: break
# No window manager marks a window active: match the X focus window's title, else the newest window.
hint = sys.argv[1].strip() if len(sys.argv) > 1 else ''
if active is None:
    showing = []
    for i in range(desk.get_child_count()):
        app = desk.get_child_at_index(i)
        if app is None: continue
        for j in range(app.get_child_count()):
            w = app.get_child_at_index(j)
            try:
                if w is not None and w.get_state_set().contains(S.SHOWING): showing.append(w)
            except Exception: pass
    match = [w for w in showing if hint and (w.get_name() or '').strip() == hint]
    active = match[0] if match else (showing[-1] if showing else None)
if active is None:
    print('NOACTIVE'); sys.exit(0)
SKIP = {'filler', 'panel', 'scroll pane', 'viewport', 'split pane', 'layered pane', 'root pane', 'frame', 'window', 'separator', 'unknown', 'redundant object', 'section', 'tool bar', 'menu bar'}
out = []; nodes = []; t0 = time.time()
def walk(e, depth, parent=''):
    if e is None or len(out) >= 400 or depth > 40 or time.time() - t0 > 12: return
    try:
        role = e.get_role_name(); st = e.get_state_set()
        if not st.contains(S.SHOWING): return
        if role == 'text': role = 'entry' if st.contains(S.EDITABLE) else 'label'
        name = clean(e.get_name(), 300); value = ''
        try:
            ti = e.get_text_iface()
            if ti is not None:
                value = clean(Atspi.Text.get_text(ti, 0, min(4000, Atspi.Text.get_character_count(ti))), 4000)
        except Exception: pass
        try:
            vi = e.get_value_iface()
            if vi is not None and not value: value = str(Atspi.Value.get_current_value(vi))
        except Exception: pass
        if value == name: value = ''
        if not name and role in ('push button', 'toggle button', 'menu item', 'link', 'check box', 'radio button', 'page tab'):
            for k in range(min(e.get_child_count(), 5)):
                c = e.get_child_at_index(k)
                if c is not None and c.get_name(): name = clean(c.get_name(), 300); break
                try:
                    ct = c.get_text_iface() if c is not None else None
                    if ct is not None:
                        name = clean(Atspi.Text.get_text(ct, 0, min(300, Atspi.Text.get_character_count(ct))), 300)
                        if name: break
                except Exception: pass
        own = name
        if role == 'label' and parent and (name or value) in (parent,): name = ''; value = ''
        if role not in SKIP and (name or value or role in ('push button', 'text', 'entry', 'check box', 'combo box', 'menu item', 'link')):
            ext = e.get_extents(Atspi.CoordType.SCREEN)
            if ext.width > 1 and ext.height > 1:
                if role in ('label', 'static', 'paragraph', 'heading') and not name: name, value = value, ''
                enabled = st.contains(S.ENABLED) or st.contains(S.SENSITIVE)
                out.append('\t'.join([role, name, value, str(ext.x), str(ext.y), str(ext.width), str(ext.height), '1' if enabled else '0', '1' if st.contains(S.FOCUSED) else '0']))
                nodes.append(e)
        for k in range(min(e.get_child_count(), 300)):
            walk(e.get_child_at_index(k), depth + 1, own)
    except Exception: pass
walk(active, 0)
# Acting: argv = [title, 'press'|'set', index, text]. The same walk finds the same element.
if len(sys.argv) > 3:
    e = nodes[int(sys.argv[3])] if int(sys.argv[3]) < len(nodes) else None
    ok = False
    try:
        if e is not None and sys.argv[2] == 'set':
            et = e.get_editable_text_iface()
            if et is not None: ok = Atspi.EditableText.set_text_contents(et, sys.argv[4] if len(sys.argv) > 4 else '')
        elif e is not None and sys.argv[2] == 'press':
            ai = e.get_action_iface()
            if ai is not None and Atspi.Action.get_n_actions(ai) > 0: ok = Atspi.Action.do_action(ai, 0)
            elif e.get_component_iface() is not None: ok = Atspi.Component.grab_focus(e.get_component_iface())
    except Exception: ok = False
    print('OK' if ok else 'FAIL'); sys.exit(0)
print('\n'.join(out))
`

// ───────────────────────────── Linux (X11) ─────────────────────────────

class LinuxDriver implements InputDriver {
  private xdo(args: string[]) {
    return run('xdotool', args)
  }
  async check() {
    if (process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) return 'Computer use needs an X11 session (Wayland blocks apps from controlling the mouse and keyboard).'
    try {
      await this.xdo(['getmouselocation'])
      return null
    } catch {
      return 'Computer use on Linux needs xdotool. Install it (for example: sudo apt install xdotool wmctrl) and try again.'
    }
  }
  async move(x: number, y: number) {
    await this.xdo(['mousemove', String(Math.round(x)), String(Math.round(y))])
  }
  async click(x: number, y: number, button: Button, count: number, modifiers: string[]) {
    const btn = button === 'right' ? '3' : button === 'middle' ? '2' : '1'
    const mods = modifiers.map(xdotoolKey)
    const args = ['mousemove', String(Math.round(x)), String(Math.round(y))]
    if (mods.length) args.push('keydown', mods.join('+'))
    args.push('click', '--repeat', String(count), '--delay', '60', btn)
    if (mods.length) args.push('keyup', mods.join('+'))
    await this.xdo(args)
  }
  async drag(x1: number, y1: number, x2: number, y2: number) {
    await this.xdo(['mousemove', String(x1), String(y1), 'mousedown', '1', 'sleep', '0.08', 'mousemove', String(Math.round((x1 + x2) / 2)), String(Math.round((y1 + y2) / 2)), 'sleep', '0.05', 'mousemove', String(x2), String(y2), 'sleep', '0.08', 'mouseup', '1'])
  }
  async type(text: string) {
    await run('xdotool', ['type', '--delay', '8', '--', text], 60000)
  }
  async keys(keys: string[], repeat: number) {
    await this.xdo(['key', '--repeat', String(repeat), '--delay', '30', keys.map(xdotoolKey).join('+')])
  }
  async scroll(x: number, y: number, direction: 'up' | 'down' | 'left' | 'right', amount: number) {
    const btn = { up: '4', down: '5', left: '6', right: '7' }[direction]
    await this.xdo(['mousemove', String(Math.round(x)), String(Math.round(y)), 'click', '--repeat', String(amount), '--delay', '20', btn])
  }
  async open(target: string) {
    const child = spawn(/^(https?:|mailto:|\/|~)/.test(target) ? 'xdg-open' : target, /^(https?:|mailto:|\/|~)/.test(target) ? [target.replace(/^~/, process.env.HOME ?? '~')] : [], {
      detached: true,
      stdio: 'ignore'
    })
    await new Promise<void>((resolve, reject) => {
      child.once('error', (e) => reject(new Error(`Could not open ${target}: ${e.message}`)))
      child.once('spawn', () => resolve())
    })
    child.unref()
  }
  async focus(title: string) {
    try {
      await this.xdo(['search', '--onlyvisible', '--name', title, 'windowactivate', '--sync'])
      return title
    } catch {
      return null
    }
  }
  async windows() {
    const active = await this.xdo(['getactivewindow', 'getwindowname']).catch(() => '')
    const list = await run('wmctrl', ['-lx']).catch(() => '')
    if (!list) return active.trim() ? [{ title: active.trim(), app: '', active: true }] : []
    return list
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        const m = /^\S+\s+\S+\s+(\S+)\s+\S+\s+(.*)$/.exec(l)
        const title = m?.[2] ?? l
        return { title, app: (m?.[1] ?? '').split('.').pop() ?? '', active: title.trim() === active.trim() }
      })
  }
  async elements() {
    this.title = (await this.xdo(['getactivewindow', 'getwindowname']).catch(() => '')).trim()
    let out = 'NOATSPI'
    // The system Python usually has the GObject bindings; a python3 earlier on PATH (pyenv, conda) may not.
    for (const py of this.py ? [this.py] : ['/usr/bin/python3', 'python3'].filter((p) => p === 'python3' || existsSync(p))) {
      out = await run(py, ['-c', LINUX_ELEMENTS, this.title], 20000).catch(() => 'NOATSPI')
      if (!out.trim().startsWith('NOATSPI')) {
        this.py = py
        break
      }
    }
    if (/^NO(ATSPI|ACTIVE)/.test(out.trim())) return null
    return parseRows(out)
  }
  private title = ''
  private py: string | null = null
  private python() {
    return this.py ?? 'python3'
  }
  private async act(kind: 'press' | 'set', index: number, text = '') {
    const out = await run(this.python(), ['-c', LINUX_ELEMENTS, this.title, kind, String(index), text], 20000).catch(() => '')
    return out.trim().endsWith('OK')
  }
  async setValue(index: number, text: string) {
    return this.act('set', index, text)
  }
  async press(index: number) {
    return this.act('press', index)
  }
  dispose() {}
}

export function createDriver(): InputDriver {
  if (process.platform === 'win32') return new WindowsDriver()
  if (process.platform === 'darwin') return new MacDriver()
  return new LinuxDriver()
}

export { sleep }
