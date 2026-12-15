// ZAP — asyncify fallback: rewrite blocking MicroPython into awaitable form (sleep -> await, def -> async def).
export function toAsyncSource(src: string): string {
  const lines = src.replace(/\t/g, '    ').split('\n');
  const funcNames = new Set<string>();
  const methodNames = new Set<string>();
  let classIndent = -1;
  for (const line of lines) {
    const ind = line.length - line.trimStart().length;
    const cm = /^\s*class\s+\w+/.exec(line);
    if (cm) { classIndent = ind; continue; }
    if (classIndent >= 0 && line.trim() && ind <= classIndent) classIndent = -1;
    const dm = /^\s*def\s+(\w+)\s*\(/.exec(line);
    if (dm && !dm[1].startsWith('__')) (classIndent >= 0 && ind > classIndent ? methodNames : funcNames).add(dm[1]);
  }
  const strRe = /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*)/g;
  const transformCode = (code: string) => {
    let out = code;
    out = out.replace(/(^|\n)(\s*)def\s+(?!__)(\w+)\s*\(/g, '$1$2async def $3(');
    out = out.replace(/(?<![\w.])(?:u?time\.)?(sleep_ms|sleep_us|sleep)\s*\(/g, (m, fn: string, off: number, full: string) => {
      const before = full.slice(Math.max(0, off - 10), off);
      if (/def\s+$/.test(before)) return m;
      return `await __z${fn}(`;
    });
    for (const n of funcNames) {
      out = out.replace(new RegExp(`(?<![\\w.])(?<!def )${n}\\s*\\(`, 'g'), `await ${n}(`);
    }
    for (const n of methodNames) {
      out = out.replace(new RegExp(`([A-Za-z_][\\w]*(?:\\.[A-Za-z_]\\w*)*)\\.${n}\\s*\\(`, 'g'), `await $1.${n}(`);
    }
    out = out.replace(/async def await /g, 'async def ');
    return out;
  };
  // transform code regions only (skip strings/comments)
  const joined = lines.join('\n');
  let result = '';
  let last = 0;
  for (const m of joined.matchAll(strRe)) {
    result += transformCode(joined.slice(last, m.index));
    result += m[0];
    last = (m.index ?? 0) + m[0].length;
  }
  result += transformCode(joined.slice(last));
  return result;
}

