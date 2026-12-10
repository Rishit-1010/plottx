/* ==========================================================================
   PLOTTX · mathparse.js
   Math engine for the Graph Calculator:
     text -> tokens -> AST -> closures   (no eval / new Function, so it also
     works under a strict Content-Security-Policy).
   Supports implicit multiplication, |abs|, factorial, f'(x), user functions,
   restrictions {0<x<3}, derivative / integral / sum helpers and statement
   classification (function, implicit, inequality, parametric, polar, ...).
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});
  const M = (PX.Math = { deg: false });
  const D2R = Math.PI / 180;

  /* ---------- numeric helpers ---------- */
  function gamma(z) {                       // Lanczos approximation
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
    z -= 1;
    const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    let x = c[0];
    for (let i = 1; i < 9; i++) x += c[i] / (z + i);
    const t = z + 7.5;
    return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
  }
  const fact = (n) => {
    if (Number.isInteger(n) && n >= 0 && n <= 170) { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }
    return gamma(n + 1);
  };
  const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
  const tr = (f) => (x) => f(M.deg ? x * D2R : x);          // trig in degrees or radians
  const itr = (f) => (x) => { const v = f(x); return M.deg ? v / D2R : v; };

  const FUNCS = {
    sin: tr(Math.sin), cos: tr(Math.cos), tan: tr(Math.tan),
    sec: (x) => 1 / tr(Math.cos)(x), csc: (x) => 1 / tr(Math.sin)(x), cot: (x) => 1 / tr(Math.tan)(x),
    asin: itr(Math.asin), acos: itr(Math.acos), atan: itr(Math.atan),
    arcsin: itr(Math.asin), arccos: itr(Math.acos), arctan: itr(Math.atan),
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
    ln: Math.log, log: Math.log10, log2: Math.log2, exp: Math.exp,
    sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round,
    sign: Math.sign, sgn: Math.sign, fact: fact, gamma: gamma,
    min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
    mod: (a, b) => ((a % b) + b) % b, atan2: Math.atan2, gcd: gcd,
    lcm: (a, b) => Math.abs(a * b) / gcd(a, b),
    nCr: (n, k) => fact(n) / (fact(k) * fact(n - k)), nPr: (n, k) => fact(n) / fact(n - k),
    nthroot: (n, x) => (x < 0 && n % 2 ? -Math.pow(-x, 1 / n) : Math.pow(x, 1 / n)),
    mean: (...a) => a.reduce((s, v) => s + v, 0) / a.length,
  };
  // Functions whose arguments are expressions that need special evaluation.
  const SPECIAL = new Set(['deriv', 'derivative', 'int', 'integral', 'sum', 'prod']);
  const CONSTS = { pi: Math.PI, tau: 2 * Math.PI, e: Math.E };
  const RESERVED = new Set(['x', 'y', 't', 'theta', 'r']);
  const FN_NAMES = Object.keys(FUNCS).concat([...SPECIAL]).sort((a, b) => b.length - a.length);
  const isFn = (n) => n in FUNCS || SPECIAL.has(n);
  M.FUNCS = FUNCS; M.CONSTS = CONSTS; M.RESERVED = RESERVED;

  /* ---------- tokenizer ---------- */
  function normalize(s) {
    return s.replace(/−/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/≤/g, '<=').replace(/≥/g, '>=')
      .replace(/π/g, 'pi').replace(/θ/g, 'theta').replace(/√/g, 'sqrt').replace(/²/g, '^2').replace(/³/g, '^3')
      .replace(/d\/dx\s*\(/g, 'deriv(')
      .replace(/∫\s*_?\(?([^\s^)]+)\)?\s*\^\s*\(?([^\s)]+)\)?\s+(.+?)\s*dx/g, (m, a, b, f) => `int(${f},${a},${b})`);
  }
  function err(msg, pos) { const e = new Error(msg); e.pos = pos; e.isMath = true; throw e; }

  function levenshtein(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  M.suggest = (name) => {
    let best = null, bd = 3;
    Object.keys(FUNCS).forEach((f) => { const d = levenshtein(name, f); if (d < bd) { bd = d; best = f; } });
    return best;
  };

  /** ctx = { vars:Set, fns:Set } names defined by other rows. */
  function tokenize(src, ctx) {
    src = normalize(src);
    const toks = [];
    let i = 0;
    const known = (w) => isFn(w) || w in CONSTS || RESERVED.has(w) || ctx.vars.has(w) || ctx.fns.has(w);
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      let m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (m) { toks.push({ t: 'num', v: parseFloat(m[0]), p: i }); i += m[0].length; continue; }
      m = /^[A-Za-z]+(_[A-Za-z0-9]+)?/.exec(src.slice(i));
      if (m) {
        let word = m[0], sub = '';
        const us = word.indexOf('_');
        if (us >= 0) { sub = word.slice(us); word = word.slice(0, us); }
        const p0 = i;
        // "sinn(2)": a long unknown word directly followed by "(" is most likely a mistyped function.
        if (!sub && word.length >= 3 && !known(word) && src[i + m[0].length] === '(') {
          const sg = M.suggest(word.toLowerCase());
          if (sg) err(`Unknown function "${word}". Did you mean ${sg}?`, p0);
        }
        if (known(word + sub) || (known(word) && !sub)) {
          toks.push({ t: 'id', v: word + sub, p: p0 });
        } else {
          // Split "xy" -> x*y, "sinx" -> sin x, "2pix"... using longest known prefixes.
          let rest = word;
          while (rest) {
            let hit = null;
            for (const f of FN_NAMES) if (rest.startsWith(f) && f.length > 1) { hit = f; break; }
            if (!hit) for (const k of ['theta', 'tau', 'pi']) if (rest.startsWith(k)) { hit = k; break; }
            if (!hit) for (const k of ctx.fns) if (rest.startsWith(k)) { hit = k; break; }
            if (!hit) hit = rest[0];
            rest = rest.slice(hit.length);
            toks.push({ t: 'id', v: hit + (rest ? '' : sub), p: p0 });
          }
        }
        i += m[0].length; continue;
      }
      m = /^(<=|>=|<|>|=|~)/.exec(src.slice(i));
      if (m) { toks.push({ t: 'cmp', v: m[0], p: i }); i += m[0].length; continue; }
      if ('+-*/^(),|!\'{}'.includes(c)) { toks.push({ t: c, v: c, p: i }); i++; continue; }
      err(`Unexpected character "${c}"`, i);
    }
    return toks;
  }

  /* ---------- parser (recursive descent) ---------- */
  class Parser {
    constructor(toks, ctx) { this.k = toks; this.i = 0; this.ctx = ctx; this.absDepth = 0; }
    peek(o = 0) { return this.k[this.i + o]; }
    next() { return this.k[this.i++]; }
    is(t) { const p = this.peek(); return p && p.t === t; }
    eat(t, msg) { if (!this.is(t)) err(msg || `Expected "${t}"`, (this.peek() || {}).p); return this.next(); }
    done() { return this.i >= this.k.length; }

    parseAll() {
      if (this.done()) err('Empty expression', 0);
      const e = this.add();
      if (!this.done()) {
        const p = this.peek();
        err(p.t === ')' ? 'Unmatched ")"' : `Unexpected "${p.v}"`, p.p);
      }
      return e;
    }
    add() {
      let l = this.term();
      while (this.is('+') || this.is('-')) { const op = this.next().t; l = { t: 'bin', op, l, r: this.term() }; }
      return l;
    }
    startsPrimary(noFn) {
      const p = this.peek();
      if (!p) return false;
      if (p.t === 'num' || p.t === '(') return true;
      if (p.t === 'id') return !(noFn && (isFn(p.v) || this.ctx.fns.has(p.v)));
      if (p.t === '|') return this.absDepth === 0;
      return false;
    }
    term() {
      let l = this.unary();
      for (;;) {
        if (this.is('*') || this.is('/')) { const op = this.next().t; l = { t: 'bin', op, l, r: this.unary() }; }
        else if (this.startsPrimary(false)) l = { t: 'bin', op: '*', l, r: this.unary() };
        else break;
      }
      return l;
    }
    unary() {
      if (this.is('-')) { this.next(); return { t: 'neg', e: this.unary() }; }
      if (this.is('+')) { this.next(); return this.unary(); }
      return this.power();
    }
    power() {
      const b = this.postfix();
      if (this.is('^')) { this.next(); return { t: 'bin', op: '^', l: b, r: this.unary() }; }
      return b;
    }
    postfix() {
      let e = this.primary();
      while (this.is('!')) { this.next(); e = { t: 'call', f: 'fact', args: [e] }; }
      return e;
    }
    args() {                                         // after "(" has been consumed
      const out = [];
      if (!this.is(')')) { do { out.push(this.add()); } while (this.is(',') && this.next()); }
      this.eat(')', 'Missing ")"');
      return out;
    }
    primary() {
      const p = this.peek();
      if (!p) err('Unexpected end of input', 0);
      if (p.t === 'num') { this.next(); return { t: 'num', v: p.v }; }
      if (p.t === '(') {
        this.next();
        const items = [this.add()];
        while (this.is(',')) { this.next(); items.push(this.add()); }
        this.eat(')', 'Missing ")"');
        return items.length > 1 ? { t: 'tuple', items } : items[0];
      }
      if (p.t === '|') {
        this.next(); this.absDepth++;
        const e = this.add();
        this.absDepth--;
        this.eat('|', 'Missing closing "|"');
        return { t: 'call', f: 'abs', args: [e] };
      }
      if (p.t === 'id') {
        this.next();
        const name = p.v;
        if (isFn(name)) {
          let pow = null;
          if (this.is('^')) { this.next(); pow = this.unary(); }      // sin^2(x)
          let args;
          if (this.is('(')) { this.next(); args = this.args(); }
          else {                                                     // "sin x", "sin 2x"
            if (!this.startsPrimary(false)) err(`"${name}" needs an argument`, p.p);
            let a = this.power();
            while (this.startsPrimary(true)) a = { t: 'bin', op: '*', l: a, r: this.power() };
            args = [a];
          }
          const call = { t: 'call', f: name, args };
          return pow ? { t: 'bin', op: '^', l: call, r: pow } : call;
        }
        if (this.ctx.fns.has(name)) {                                // user function f(x), f'(x)
          let primes = 0;
          while (this.is("'")) { this.next(); primes++; }
          if (this.is('(')) { this.next(); return { t: 'ucall', f: name, args: this.args(), primes }; }
          err(`"${name}" is a function; write ${name}(x)`, p.p);
        }
        return { t: 'var', n: name, p: p.p };
      }
      err(p.t === ')' ? 'Unmatched ")"' : `Unexpected "${p.v}"`, p.p);
    }
  }

  /* ---------- AST utilities ---------- */
  function walk(n, fn) {
    if (!n) return;
    fn(n);
    if (n.l) walk(n.l, fn);
    if (n.r) walk(n.r, fn);
    if (n.e) walk(n.e, fn);
    if (n.args) n.args.forEach((a) => walk(a, fn));
    if (n.items) n.items.forEach((a) => walk(a, fn));
  }
  /** Free variable names of an AST. Handles the bound variables of sum/prod/int. */
  function freeNames(n, bound, out = new Set()) {
    if (!n) return out;
    switch (n.t) {
      case 'var': if (!bound.has(n.n) && !(n.n in CONSTS)) out.add(n.n); break;
      case 'neg': freeNames(n.e, bound, out); break;
      case 'bin': freeNames(n.l, bound, out); freeNames(n.r, bound, out); break;
      case 'tuple': n.items.forEach((a) => freeNames(a, bound, out)); break;
      case 'ucall': n.args.forEach((a) => freeNames(a, bound, out)); break;
      case 'call': {
        const a = n.args;
        if ((n.f === 'sum' || n.f === 'prod') && a.length >= 4) {
          freeNames(a[2], bound, out); freeNames(a[3], bound, out);
          freeNames(a[0], new Set([...bound, a[1].n]), out);
        } else if ((n.f === 'int' || n.f === 'integral') && a.length >= 3) {
          freeNames(a[1], bound, out); freeNames(a[2], bound, out);
          freeNames(a[0], new Set([...bound, a[3] ? a[3].n : 'x']), out);
        } else if ((n.f === 'deriv' || n.f === 'derivative') && a.length) {
          freeNames(a[0], bound, out);
        } else a.forEach((q) => freeNames(q, bound, out));
      }
    }
    return out;
  }
  const usesVar = (n, name) => freeNames(n, new Set()).has(name);
  const freeVars = (n, bound = new Set()) => freeNames(n, bound);

  /* ---------- compiler: AST -> closure(S) -> number ----------
     S is the scope object: { x, y, t, theta, r, ...sliders }. User functions are
     looked up in ctx.fnTable at call time so that rows may be defined in any order. */
  function compile(n, ctx) {
    switch (n.t) {
      case 'num': { const v = n.v; return () => v; }
      case 'var': {
        const nm = n.n;
        if (nm in CONSTS) { const v = CONSTS[nm]; return () => v; }
        return (S) => { const v = S[nm]; return v === undefined ? NaN : v; };
      }
      case 'neg': { const e = compile(n.e, ctx); return (S) => -e(S); }
      case 'bin': {
        const l = compile(n.l, ctx), r = compile(n.r, ctx);
        switch (n.op) {
          case '+': return (S) => l(S) + r(S);
          case '-': return (S) => l(S) - r(S);
          case '*': return (S) => l(S) * r(S);
          case '/': return (S) => l(S) / r(S);
          default: return (S) => {                    // real-valued powers: (-8)^(1/3) = -2
            const a = l(S), b = r(S);
            if (a < 0 && !Number.isInteger(b)) {
              const q = 1 / b;
              if (Number.isInteger(q) && q % 2 !== 0) return -Math.pow(-a, b);
            }
            return Math.pow(a, b);
          };
        }
      }
      case 'tuple': err('A point or pair is not allowed here', 0); break;
      case 'ucall': {
        const args = n.args.map((a) => compile(a, ctx));
        const name = n.f, primes = n.primes;
        const callOnce = (S, vals) => {
          const fd = ctx.fnTable[name];
          if (!fd) return NaN;
          const saved = fd.params.map((p) => S[p]);
          fd.params.forEach((p, i) => { S[p] = vals[i]; });
          const v = fd.body(S);
          fd.params.forEach((p, i) => { S[p] = saved[i]; });
          return v;
        };
        if (!primes) return (S) => callOnce(S, args.map((a) => a(S)));
        return (S) => {                                // numeric derivative of user function
          const x0 = args[0](S);
          const d1 = (x) => { const h = 1e-3 * Math.max(1, Math.abs(x)); return (-callOnce(S, [x + 2 * h]) + 8 * callOnce(S, [x + h]) - 8 * callOnce(S, [x - h]) + callOnce(S, [x - 2 * h])) / (12 * h); };
          if (primes === 1) return d1(x0);
          const h = 1e-2 * Math.max(1, Math.abs(x0));
          return (callOnce(S, [x0 + h]) - 2 * callOnce(S, [x0]) + callOnce(S, [x0 - h])) / (h * h);
        };
      }
      case 'call': return compileCall(n, ctx);
    }
    err('Cannot evaluate expression', 0);
  }

  function varName(node) { if (node.t !== 'var') err('Expected a variable name', 0); return node.n; }

  function compileCall(n, ctx) {
    const f = n.f;
    if (f === 'deriv' || f === 'derivative') {                    // deriv(expr[, var])
      const e = compile(n.args[0], ctx), v = n.args[1] ? varName(n.args[1]) : 'x';
      return (S) => {
        const x0 = S[v], h = 1e-3 * Math.max(1, Math.abs(x0));
        const at = (d) => { S[v] = x0 + d; return e(S); };
        const r = (-at(2 * h) + 8 * at(h) - 8 * at(-h) + at(-2 * h)) / (12 * h);
        S[v] = x0; return r;
      };
    }
    if (f === 'int' || f === 'integral') {                        // int(expr, a, b[, var]) – Simpson's rule
      const e = compile(n.args[0], ctx), a = compile(n.args[1], ctx), b = compile(n.args[2], ctx);
      const v = n.args[3] ? varName(n.args[3]) : 'x';
      return (S) => {
        const A = a(S), B = b(S), saved = S[v], N = 800, h = (B - A) / N;
        let s = 0;
        for (let i = 0; i <= N; i++) { S[v] = A + i * h; const w = i === 0 || i === N ? 1 : i % 2 ? 4 : 2; s += w * e(S); }
        S[v] = saved; return (s * h) / 3;
      };
    }
    if (f === 'sum' || f === 'prod') {                            // sum(expr, i, a, b)
      const e = compile(n.args[0], ctx), v = varName(n.args[1]);
      const a = compile(n.args[2], ctx), b = compile(n.args[3], ctx), isSum = f === 'sum';
      return (S) => {
        const A = Math.round(a(S)), B = Math.round(b(S)), saved = S[v];
        let acc = isSum ? 0 : 1;
        if (B - A > 100000) return NaN;
        for (let i = A; i <= B; i++) { S[v] = i; acc = isSum ? acc + e(S) : acc * e(S); }
        S[v] = saved; return acc;
      };
    }
    const fn = FUNCS[f], args = n.args.map((a) => compile(a, ctx));
    if (args.length === 1) { const a0 = args[0]; return (S) => fn(a0(S)); }
    return (S) => fn(...args.map((a) => a(S)));
  }

  /* ---------- statement analysis ---------- */
  function splitTop(toks, pred) {                      // split on tokens at paren depth 0
    const out = [[]]; const ops = []; let d = 0;
    toks.forEach((t) => {
      if (t.t === '(' || t.t === '{') d++;
      if (t.t === ')' || t.t === '}') d--;
      if (d === 0 && pred(t)) { ops.push(t); out.push([]); } else out[out.length - 1].push(t);
    });
    return { parts: out, ops };
  }
  const parseExpr = (toks, ctx) => new Parser(toks, ctx).parseAll();

  /** Compile restriction list {a<x<b, y>0} into one predicate and an optional parameter range. */
  function parseRestriction(toks, ctx) {
    const groups = splitTop(toks, (t) => t.t === ',').parts.filter((g) => g.length);
    const conds = [], range = {};
    groups.forEach((g) => {
      const { parts, ops } = splitTop(g, (t) => t.t === 'cmp');
      if (!ops.length) err('Restriction needs a comparison, e.g. {x>0}', 0);
      const exprs = parts.map((p) => parseExpr(p, ctx));
      const fns = exprs.map((e) => compile(e, ctx));
      conds.push((S) => {
        for (let i = 0; i < ops.length; i++) {
          const a = fns[i](S), b = fns[i + 1](S), o = ops[i].v;
          if (!(o === '<' ? a < b : o === '>' ? a > b : o === '<=' ? a <= b : o === '>=' ? a >= b : a === b)) return false;
        }
        return true;
      });
      // Extract numeric bounds for parameters: lo <= t <= hi
      exprs.forEach((e, idx) => {
        if (e.t === 'var' && (e.n === 't' || e.n === 'theta')) {
          const probe = {};
          const lo = ops[idx - 1], hi = ops[idx];
          try {
            if (lo && (lo.v === '<=' || lo.v === '<')) range.lo = fns[idx - 1](probe);
            if (hi && (hi.v === '<=' || hi.v === '<')) range.hi = fns[idx + 1](probe);
            if (lo && (lo.v === '>=' || lo.v === '>')) range.hi = fns[idx - 1](probe);
            if (hi && (hi.v === '>=' || hi.v === '>')) range.lo = fns[idx + 1](probe);
          } catch (x) { /* non-constant bound */ }
        }
      });
    });
    return { test: (S) => conds.every((c) => c(S)), range };
  }

  /**
   * Analyse one algebra row.
   * `defs` = { vars:Set, fns:Set, fnTable } built from the other rows.
   * Returns { ok:true, kind, ... } or { ok:false, error, pos, hint }.
   */
  M.analyze = function (text, defs) {
    const ctx = { vars: defs.vars, fns: defs.fns, fnTable: defs.fnTable };
    text = text.trim();
    if (!text) return { ok: true, kind: 'empty' };
    try {
      // table / keywords are handled by the UI layer; here: restrictions first.
      let toks = tokenize(text, ctx), restr = null;
      const ob = toks.findIndex((t) => t.t === '{');
      if (ob >= 0) {
        if (toks[toks.length - 1].t !== '}') err('Missing "}"', toks[toks.length - 1].p);
        restr = parseRestriction(toks.slice(ob + 1, -1), ctx);
        toks = toks.slice(0, ob);
      }
      // Function definition  f(x)=...
      if (toks.length > 4 && toks[0].t === 'id' && toks[1].t === '(' && !isFn(toks[0].v) && !(toks[0].v in CONSTS)) {
        const close = toks.findIndex((t) => t.t === ')');
        const eq = toks[close + 1];
        const params = toks.slice(2, close).filter((t) => t.t === 'id').map((t) => t.v);
        if (close > 0 && eq && eq.t === 'cmp' && eq.v === '=' && params.length === toks.slice(2, close).filter((t) => t.t !== ',').length && params.length) {
          const name = toks[0].v;
          const c2 = { ...ctx, fns: new Set([...ctx.fns, name]) };
          const ast = parseExpr(toks.slice(close + 2), c2);
          const bound = new Set(params);
          const unknown = [...freeVars(ast, bound)].filter((v) => !RESERVED.has(v) && !ctx.vars.has(v));
          return { ok: true, kind: 'fndef', name, params, ast, body: compile(ast, ctx), unknown, restr };
        }
      }
      // Regression  y_1 ~ m*x_1 + b
      const tilde = toks.findIndex((t) => t.t === 'cmp' && t.v === '~');
      if (tilde > 0) {
        const lhs = parseExpr(toks.slice(0, tilde), ctx), rhs = parseExpr(toks.slice(tilde + 1), ctx);
        return { ok: true, kind: 'regress', lhs, rhs, toks };
      }
      const { parts, ops } = splitTop(toks, (t) => t.t === 'cmp');
      if (ops.length === 0) return classifyExpr(toks, ctx, restr);
      if (ops.length > 1) err('Only one comparison is allowed in a row (use { } for ranges)', ops[1].p);
      return classifyRelation(parts[0], ops[0].v, parts[1], ctx, restr);
    } catch (e) {
      if (!e.isMath) throw e;
      return { ok: false, error: e.message, pos: e.pos };
    }
  };

  function finish(res, asts, ctx, extraBound) {
    const bound = new Set(extraBound || []);
    const names = new Set();
    asts.forEach((a) => freeVars(a, bound).forEach((v) => names.add(v)));
    res.unknown = [...names].filter((v) => !RESERVED.has(v) && !ctx.vars.has(v));
    res.uses = [...names];
    // Detect unknown functions like "foo(2)" typed with an undefined name.
    return res;
  }

  function classifyExpr(toks, ctx, restr) {
    const ast = parseExpr(toks, ctx);
    if (ast.t === 'tuple') {
      if (ast.items.length !== 2) err('Points need exactly two coordinates', 0);
      const fx = compile(ast.items[0], ctx), fy = compile(ast.items[1], ctx);
      const isParam = ast.items.some((a) => usesVar(a, 't'));
      return finish({ ok: true, kind: isParam ? 'param' : 'point', fx, fy, restr, ast }, ast.items, ctx);
    }
    const f = compile(ast, ctx);
    const hasX = usesVar(ast, 'x'), hasY = usesVar(ast, 'y');
    if (hasY) err('Add an "=" or an inequality to graph an expression with y', 0);
    if (usesVar(ast, 'theta')) return finish({ ok: true, kind: 'polar', f, restr, ast }, [ast], ctx);
    return finish({ ok: true, kind: hasX ? 'func' : 'value', f, restr, ast }, [ast], ctx);
  }

  function classifyRelation(L, op, R, ctx, restr) {
    if (!L.length || !R.length) err('Both sides of "' + op + '" need an expression', 0);
    const l = parseExpr(L, ctx), r = parseExpr(R, ctx);
    const lf = compile(l, ctx), rf = compile(r, ctx);
    const base = { restr, lhs: l, rhs: r };
    if (op === '=') {
      // y = f(x)
      if (l.t === 'var' && l.n === 'y' && !usesVar(r, 'y')) return finish({ ok: true, kind: 'func', f: rf, ...base }, [r], ctx);
      // x = c   (vertical line)
      if (l.t === 'var' && l.n === 'x' && !usesVar(r, 'x') && !usesVar(r, 'y')) return finish({ ok: true, kind: 'vline', f: rf, ...base }, [r], ctx);
      // r = f(theta)
      if (l.t === 'var' && l.n === 'r' && !usesVar(r, 'r') && (usesVar(r, 'theta') || !usesVar(r, 'x'))) return finish({ ok: true, kind: 'polar', f: rf, ...base }, [r], ctx);
      // a = 3  (slider variable)
      if (l.t === 'var' && !RESERVED.has(l.n) && !(l.n in CONSTS) && !usesVar(r, 'x') && !usesVar(r, 'y')) {
        return finish({ ok: true, kind: 'vardef', name: l.n, f: rf, ...base }, [r], ctx, [l.n]);
      }
      if (usesVar(l, 'x') || usesVar(l, 'y') || usesVar(r, 'x') || usesVar(r, 'y')) {
        return finish({ ok: true, kind: 'implicit', f: (S) => lf(S) - rf(S), ...base }, [l, r], ctx);
      }
      err('Nothing to graph: use x or y, or define a variable like a=2', 0);
    }
    // inequality
    if (!(usesVar(l, 'x') || usesVar(l, 'y') || usesVar(r, 'x') || usesVar(r, 'y'))) err('Inequality needs x or y', 0);
    const strict = op === '<' || op === '>';
    const less = op === '<' || op === '<=';
    return finish({ ok: true, kind: 'ineq', f: (S) => lf(S) - rf(S), less, strict, ...base }, [l, r], ctx);
  }

  /* ---------- evaluation helpers used by the graph ---------- */
  M.evalConst = function (text, defs) {
    const a = M.analyze(text, defs);
    if (!a.ok || !a.f) return NaN;
    try { return a.f({}); } catch (e) { return NaN; }
  };

  /** Tidy number formatting (up to `sig` significant digits, no trailing zeros). */
  M.fmt = function (v, sig = 6) {
    if (!isFinite(v)) return v > 0 ? '∞' : v < 0 ? '−∞' : 'undefined';
    if (Math.abs(v) < 1e-12) return '0';
    const s = Math.abs(v) >= 1e9 || Math.abs(v) < 1e-5 ? v.toExponential(sig - 1) : String(+v.toPrecision(sig));
    return s.replace('e+', '×10^').replace('e-', '×10^-').replace('-', '−');
  };

  /** Try to express v exactly: integers, simple fractions, multiples of π, square roots. */
  M.exact = function (v) {
    if (!isFinite(v)) return null;
    const tol = 1e-9 * Math.max(1, Math.abs(v));
    if (Math.abs(v) < tol) return '0';
    if (Math.abs(v - Math.round(v)) < tol) return null;                 // already clean
    for (let d = 2; d <= 12; d++) {
      const n = Math.round(v * d);
      if (Math.abs(v - n / d) < tol) return `${n < 0 ? '−' : ''}${Math.abs(n)}/${d}`;
    }
    const k = v / Math.PI;
    for (let d = 1; d <= 12; d++) {
      const n = Math.round(k * d);
      if (n && Math.abs(k - n / d) < 1e-9) {
        const a = Math.abs(n), sign = n < 0 ? '−' : '';
        return `${sign}${a === 1 ? '' : a}π${d > 1 ? '/' + d : ''}`;
      }
    }
    const sq = v * v;
    for (let b = 2; b <= 50; b++) {
      for (let a = 1; a <= 6; a++) {
        const t = (a * a * b);
        if (Math.abs(sq - t) < 1e-8 * Math.max(1, t)) return `${v < 0 ? '−' : ''}${a === 1 ? '' : a}√${b}`;
        for (let d = 2; d <= 4; d++) if (Math.abs(sq - (a * a * b) / (d * d)) < 1e-8) return `${v < 0 ? '−' : ''}${a === 1 ? '' : a}√${b}/${d}`;
      }
    }
    return null;
  };

  M.compileAst = function (ast, defs) { return compile(ast, { vars: defs.vars, fns: defs.fns, fnTable: defs.fnTable }); };
  M.usesVar = usesVar;
  M.tokenize = tokenize;
})();
