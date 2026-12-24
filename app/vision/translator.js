const { buildAnnotations } = require("./understanding");

const BUILTIN_PHRASES = {
  es: {
    save: "Guardar",
    cancel: "Cancelar",
    settings: "Configuración",
    search: "Buscar",
  },
  fr: {
    save: "Enregistrer",
    cancel: "Annuler",
    settings: "Paramètres",
    search: "Rechercher",
  },
  de: {
    save: "Speichern",
    cancel: "Abbrechen",
    settings: "Einstellungen",
    search: "Suchen",
  },
};

async function translateScreen({
  ocrLines = [],
  targetLang = "en",
  translator = null,
}) {
  const lang = String(targetLang || "en").toLowerCase();
  const translated = [];

  for (const line of ocrLines) {
    const text = String(line.text || "").trim();
    if (!text) continue;
    let out;
    if (typeof translator === "function") {
      out = await translator(text, lang);
    } else {
      const dict = BUILTIN_PHRASES[lang];
      out = dict?.[text.toLowerCase()] || `[${lang}] ${text}`;
    }
    translated.push({
      original: text,
      translated: out,
      x: line.x ?? 0,
      y: line.y ?? 0,
      w: line.w ?? 80,
      h: line.h ?? 24,
    });
  }

  const annotations = translated.map((t) => ({
    action: "translate",
    x: t.x,
    y: t.y,
    w: t.w,
    h: t.h,
    text: t.translated,
  }));

  return { targetLang: lang, items: translated, annotations };
}

class TranslationAssistant {
  constructor() {
    this.records = [];
  }

  detectLanguage(text = "") {
    const s = String(text || "").trim();
    if (!s) return "unknown";
    if (/[가-힣]/.test(s)) return "ko";
    if (/[\u4e00-\u9fff]/.test(s)) return "zh";
    if (/[áéíóúñ¿¡]/i.test(s)) return "es";
    if (/[àâçéèêëîïôûùü]/i.test(s)) return "fr";
    return "en";
  }

  async translate({
    text,
    sourceType = "text",
    targetLang = "en",
    preserveTerms = [],
    provider = "local",
    cloudAuthorized = false,
    translator = null,
  }) {
    if (provider === "cloud" && cloudAuthorized !== true) {
      throw Error("Cloud translation requires explicit user authorization.");
    }
    let work = String(text || "");
    const tokens = [];
    preserveTerms.forEach((term, i) => {
      const marker = `__TERM_${i}__`;
      tokens.push([marker, term]);
      work = work.split(term).join(marker);
    });
    let out =
      typeof translator === "function"
        ? await translator(work, targetLang)
        : `[${targetLang}] ${work}`;
    for (const [marker, term] of tokens) {
      out = out.split(marker).join(term);
    }
    const entry = {
      sourceType,
      detectedLang: this.detectLanguage(text),
      targetLang,
      provider,
      original: String(text || ""),
      translated: out,
      sideBySide: { original: String(text || ""), translated: out },
      at: Date.now(),
    };
    this.records.push(entry);
    return entry;
  }

  replaceContent(original, translated, { approved = false } = {}) {
    if (approved !== true)
      throw Error("Replacing original content requires explicit approval.");
    return translated;
  }

  history() {
    return [...this.records];
  }

  exportHistory(format = "json") {
    if (format === "md") {
      return this.records
        .map(
          (r) =>
            `- (${r.detectedLang} -> ${r.targetLang}): ${r.original} => ${r.translated}`,
        )
        .join("\n");
    }
    return JSON.stringify(this.records, null, 2);
  }
}

module.exports = { translateScreen, TranslationAssistant };
