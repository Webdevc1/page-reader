// Turns written text into something that sounds right out loud. Used inside pages and by the tests.
(function (root) {
  const ALWAYS = /(?:^|[\s(\[“"])(?:Drs?|Mr|Mrs|Ms|Prof|Figs?|Eqs?|Secs?|Refs?|Tab|Nos?|Vol|Ch|vs|e\.g|i\.e|cf|viz|approx|St|Jr|Sr|Gen|Lt|Sgt|Rev)\.\s*$|(?:^|\s)(?:[A-Z]\.)+\s*$/;
  const MAYBE = /(?:\bet al|\betc|\bInc|\bLtd|\bCorp|\bCo|\bU\.S|\bU\.K|\bPh\.D|\ba\.m|\bp\.m)\.\s*$/;
  const seg = new Intl.Segmenter('en', { granularity: 'sentence' });
  const MAX = 280;

  // [start, end] pairs into text, one per sentence.
  function split(text) {
    const parts = [];
    for (const { index, segment } of seg.segment(text)) {
      const prev = parts[parts.length - 1];
      const before = prev && text.slice(prev[0], prev[1]);
      const glue = prev && (ALWAYS.test(before) || (MAYBE.test(before) && /^[a-z(\[,;]/.test(segment)) ||
        before.trim().length < 12 || /^\s*[)\]”"']*\s*$/.test(segment) || /^\s*(?:\[[\d,\s–-]+\]\s*)+$/.test(segment));
      if (glue) prev[1] = index + segment.length;
      else parts.push([index, index + segment.length]);
    }
    const out = [];
    for (let [a, b] of parts) {
      while (b - a > MAX) {
        const chunk = text.slice(a, a + MAX);
        let cut = -1;
        for (const re of [/[;:]\s/g, /[,–—]\s/g, /\)\s/g, /\s/g]) {
          for (const m of chunk.matchAll(re)) if (m.index > MAX * 0.4) cut = m.index + 1;
          if (cut > 0) break;
        }
        if (cut <= 0) cut = MAX;
        out.push([a, a + cut]); a += cut;
      }
      out.push([a, b]);
    }
    return out.map(([a, b]) => {
      while (a < b && /\s/.test(text[a])) a++;
      while (b > a && /\s/.test(text[b - 1])) b--;
      return [a, b];
    }).filter(([a, b]) => b > a);
  }

  // Which language is this? The script settles Hindi; the small words settle the rest.
  const SMALL = {
    en: 'the of and to in is that for it with as was on are this be by from or an at which you not have',
    es: 'el la de que y en los se del las un por con no una su para es al lo como más pero sus le ya este',
    fr: 'le la les de des et en un une du est que dans qui pour par sur pas plus au ce il sont avec ne aux',
    it: 'il di che la e un a per è una in sono non con si da come le dei del della più nel anche al gli ha',
    pt: 'o a de que e do da em um para é com não uma os no se na por mais as dos como mas ao das foi são',
    de: 'der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden',
    nl: 'de het een en van ik te dat die in is niet op zijn voor met aan er maar om ook als bij nog wordt',
  };
  for (const k in SMALL) SMALL[k] = new Set(SMALL[k].split(' '));
  function detect(text, hint = '') {
    text = text.slice(0, 20000); const letters = (text.match(/\p{L}/gu) || []).length; if (letters < 40) return 'en';
    const part = re => (text.match(re) || []).length / letters;
    if (part(/\p{Script=Devanagari}/gu) > 0.3) return /^(mr|ne|sa)\b/i.test(hint) ? hint.slice(0, 2).toLowerCase() : 'hi';
    if (part(/\p{Script=Latin}/gu) < 0.5) return /^[a-z]{2}\b/i.test(hint) && !/^en/i.test(hint) ? hint.slice(0, 2).toLowerCase() : 'other';
    const w = text.toLowerCase().match(/\p{L}+/gu) || [], score = {};
    for (const k in SMALL) score[k] = w.reduce((n, x) => n + SMALL[k].has(x), 0) / w.length;
    const [best, second] = Object.entries(score).sort((a, b) => b[1] - a[1]);
    if (best[1] < 0.08) return /^[a-z]{2}\b/i.test(hint) && !/^en/i.test(hint) && best[1] < 0.04 ? hint.slice(0, 2).toLowerCase() : 'en';
    return best[1] - second[1] < 0.02 && score[hint.slice(0, 2).toLowerCase()] >= second[1] ? hint.slice(0, 2).toLowerCase() : best[0];
  }

  const host = u => u.replace(/^[a-z]+:\/\//i, '').replace(/^www\./, '').split(/[/?#]/)[0];
  function clean(text, { citations = false, lang = 'en' } = {}) {
    // the zero-width joiners matter in Hindi
    let t = ' ' + text.replace(lang === 'en' ? /[\u00ad\u200b-\u200f\u2060\ufeff]/g : /[\u00ad\u200b\u200e\u200f\u2060\ufeff]/g, '') + ' ';
    if (!citations) t = t.replace(/\s?\[(?:\d{1,3}(?:\s?[-–,]\s?\d{1,3})*|citation needed|note \d+|[a-z]|edit)\]/gi, '');
    if (lang !== 'en') {     // the replacements below are English words
      t = t.replace(/https?:\/\/[^\s)\]>”"]+/gi, u => ` ${host(u)} `).replace(/[\p{Extended_Pictographic}\u{fe0f}]/gu, m => (/[©®™\d#*]/.test(m) ? '' : ' ')).replace(/[•▪◦‣·|¶§†‡^*#<>\\{}~`_]+/g, ' ').replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+([,.;:!?।])/g, '$1').replace(/\s+/g, ' ').trim();
      return /[\p{L}\p{N}]/u.test(t) ? t : '';
    }
    t = t.replace(/https?:\/\/[^\s)\]>”"]+/gi, u => ` link to ${host(u)} `)
      .replace(/\be\.g\.,?/gi, 'for example,').replace(/\bi\.e\.,?/gi, 'that is,')
      .replace(/\bvs\.?(?=\s)/gi, 'versus').replace(/\bcf\.(?=\s)/gi, 'compare')
      .replace(/\bet al\.?/gi, 'and others').replace(/\bapprox\.(?=\s)/gi, 'approximately')
      .replace(/\bFigs?\.(?=\s?\d)/gi, m => (/s/i.test(m) ? 'Figures' : 'Figure')).replace(/\bEqs?\.(?=\s?[(\d])/g, m => (/s/.test(m) ? 'Equations' : 'Equation'))
      .replace(/\bSecs?\.(?=\s?\d)/g, 'Section').replace(/\bNo\.(?=\s?\d)/g, 'Number').replace(/\bRefs?\.(?=\s?\d)/g, 'Reference')
      .replace(/(\d)\s?×\s?(?=\d)/g, '$1 by ').replace(/(\d)\s?[×x](?=[\s,.;)])/g, '$1 times')
      .replace(/\s?(?:->|→|⇒|⟶)\s?/g, ' to ').replace(/≈|~(?=\s?\d)/g, ' about ').replace(/±/g, ' plus or minus ')
      .replace(/≤|<=/g, ' at most ').replace(/≥|>=/g, ' at least ').replace(/≠/g, ' is not equal to ')
      .replace(/\s=\s/g, ' equals ').replace(/\s\+\s/g, ' plus ').replace(/(?<=\s)[−-](?=\d)/g, 'minus ').replace(/°C\b/g, ' degrees Celsius').replace(/°F\b/g, ' degrees Fahrenheit').replace(/°/g, ' degrees ')
      .replace(/₹\s?([\d.,]*\d)((?:\s(?:lakh|crore|thousand|million|billion))*)/gi, '$1$2 rupees').replace(/€\s?([\d.,]*\d)((?:\s(?:thousand|million|billion))*)/gi, '$1$2 euros')
      .replace(/\s&\s/g, ' and ').replace(/(\w)\/(?=[A-Za-z])/g, '$1 slash ').replace(/\band slash or\b/gi, 'and or')
      .replace(/(\w)_(?=\w)/g, '$1 ')
      .replace(/[\p{Extended_Pictographic}\u{fe0f}]/gu, m => (/[©®™\d#*]/.test(m) ? '' : ' '))
      .replace(/[•▪◦‣·|¶§†‡^*#<>\\{}~`_]+/g, ' ')
      .replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/\s+/g, ' ').trim();
    return /[\p{L}\p{N}]/u.test(t) ? t : '';
  }

  // Enough LaTeX for formulas in articles and papers to make sense out loud.
  const WORDS = { cdot: 'times', times: 'times', le: 'at most', leq: 'at most', ge: 'at least', geq: 'at least', neq: 'is not equal to', ne: 'is not equal to', approx: 'is about', equiv: 'is equivalent to', sim: 'is distributed as', propto: 'is proportional to', in: 'in', notin: 'not in', to: 'to', rightarrow: 'to', infty: 'infinity', sum: 'the sum', prod: 'the product', int: 'the integral', partial: 'partial', nabla: 'gradient of', pm: 'plus or minus', forall: 'for all', exists: 'there exists', mid: 'given', cup: 'union', cap: 'intersection', subset: 'subset of', ldots: 'and so on', cdots: 'and so on', dots: 'and so on', varepsilon: 'epsilon', varphi: 'phi', log: 'log', ln: 'natural log', exp: 'exp', max: 'max', min: 'min', arg: 'arg', sin: 'sine', cos: 'cosine', tan: 'tangent', lim: 'the limit', top: 'transpose', prime: 'prime', div: 'divided by' };
  function math(tex) {
    let t = String(tex || '').replace(/^\s*\{\\(?:displaystyle|textstyle)\s*([\s\S]*)\}\s*$/, '$1');
    if (/\\begin\{/.test(t)) return 'an equation';
    t = t.replace(/[∑∏∫∂∇∞×⋅·±≤≥≠≈∈→⋯…∀∃∝∼]/g, c => ({ '∑': '\\sum ', '∏': '\\prod ', '∫': '\\int ', '∂': '\\partial ', '∇': '\\nabla ', '∞': '\\infty ', '×': '\\times ', '⋅': '\\cdot ', '·': '\\cdot ', '±': '\\pm ', '≤': '\\leq ', '≥': '\\geq ', '≠': '\\neq ', '≈': '\\approx ', '∈': '\\in ', '→': '\\to ', '⋯': '\\dots ', '…': '\\dots ', '∀': '\\forall ', '∃': '\\exists ', '∝': '\\propto ', '∼': '\\sim ' }[c]));
    t = t.replace(/\\(?:displaystyle|textstyle|limits|left|right|big|Big|bigl|bigr|Bigl|Bigr|bigg|Bigg|quad|qquad|nolimits)\b/g, ' ').replace(/\\[,;:! ]/g, ' ').replace(/\\[|]|\\Vert|\\lVert|\\rVert/g, ' norm ')
      .replace(/\\(?:mathrm|mathbf|mathit|mathcal|mathbb|mathsf|boldsymbol|bm|text|textbf|textit|operatorname\*?|hat|bar|tilde|vec|overline|widehat|widetilde)\b\s*/g, '');
    const big = { sum: 'the sum', prod: 'the product', int: 'the integral' };
    t = t.replace(/\\(sum|prod|int)\s*_\s*(?:\{([^{}]*)\}|(\\?\w))\s*\^\s*(?:\{([^{}]*)\}|(\\?\w+))/g, (_, w, a, b, c, d) => ` ${big[w]} from ${a ?? b} to ${c ?? d} of `)
      .replace(/\\(sum|prod|int)\s*_\s*(?:\{([^{}]*)\}|(\\?\w))/g, (_, w, a, b) => ` ${big[w]} over ${a ?? b} of `);
    for (let i = 0; i < 12; i++) {
      const b = t;
      t = t.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, ' $1 over $2 ').replace(/\\sqrt\s*\{([^{}]*)\}/g, ' square root of $1 ')
        .replace(/\^\s*(?:\{\s*2\s*\}|2(?!\d))/g, ' squared ').replace(/\^\s*(?:\{\s*3\s*\}|3(?!\d))/g, ' cubed ').replace(/\^\s*(?:\{\s*(?:T|\\top)\s*\}|T\b|\\top\b)/g, ' transpose ')
        .replace(/\^\s*\{([^{}]*)\}/g, ' to the $1 ').replace(/\^\s*(\\?\w)/g, ' to the $1 ')
        .replace(/_\s*\{([^{}]*)\}/g, ' $1 ').replace(/_\s*(\\?\w)/g, ' $1 ');
      if (t === b) { const c = t.replace(/(^|[^\\a-zA-Z])\{([^{}]*)\}/g, '$1 $2 '); if (c === t) break; t = c; }
    }
    t = t.replace(/\\([a-zA-Z]+)/g, (_, w) => ` ${WORDS[w] || w} `).replace(/=/g, ' equals ').replace(/\+/g, ' plus ').replace(/(^|\s)[-−](?=\s*\w)/g, ' minus ').replace(/[-−]/g, ' minus ')
      .replace(/</g, ' is less than ').replace(/>/g, ' is greater than ').replace(/\//g, ' over ').replace(/[{}\\$&]/g, ' ').replace(/\bfrac\b/g, ' ').replace(/\s+([,.;)])/g, '$1').replace(/\(\s+/g, '(').replace(/\s+/g, ' ').trim();
    if (t.length > 160) return 'a long equation';
    return t;
  }

  const api = { split, clean, math, detect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.__speech = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
