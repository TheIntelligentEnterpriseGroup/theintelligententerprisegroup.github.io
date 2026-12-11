/**
 * AI True-Cost Simulator -- Auto-Discovering JSON Localization & Language Detection (v3.2.4 + RTL)
 *
 * Automatically discovers all <code>.json language packs in wwwroot/i18n/ via /api/languages
 * (when served by ASP.NET Core / Program.cs), and gracefully falls back to bundled languages
 * (en, nl, fr, de, es, pt-br, zh-cn, ja, ar + any extra keys in window.__FALLBACK_I18N__) in offline file:// mode.
 *
 * Auto-detection priority:
 *   1. URL parameter:  ?lang=nl | ?lang=fr | ?lang=de | ?lang=en | ?lang=<any discovered code>
 *   2. Saved user choice in localStorage ("ai_cost_sim_v1_lang")
 *   3. Browser preference (navigator.languages / navigator.language)
 *   4. Fallback to English ("en")
 */

window.SimulatorI18n = (function () {
    "use strict";

    const STORAGE_KEY_LANG = "ai_cost_sim_v1_lang";
    const DEFAULT_SUPPORTED = [
        { code: "en", short: "EN", label: "EN \u2014 English", hasManual: true },
        { code: "nl", short: "NL", label: "NL \u2014 Nederlands", hasManual: true },
        { code: "fr", short: "FR", label: "FR \u2014 Fran\u00e7ais", hasManual: true },
        { code: "de", short: "DE", label: "DE \u2014 Deutsch", hasManual: true },
        { code: "es", short: "ES", label: "ES \u2014 Espa\u00f1ol", hasManual: true },
        { code: "pt-br", short: "PT-BR", label: "PT-BR \u2014 Portugu\u00eas (Brasil)", hasManual: true },
        { code: "zh-cn", short: "\u4e2d\u6587", label: "ZH \u2014 \u7b80\u4f53\u4e2d\u6587", hasManual: true },
        { code: "ja", short: "\u65e5\u672c\u8a9e", label: "JA \u2014 \u65e5\u672c\u8a9e", hasManual: true },
        { code: "ar", short: "\u0627\u0644\u0639\u0631\u0628\u064a\u0629", label: "AR \u2014 \u0627\u0644\u0639\u0631\u0628\u064a\u0629", hasManual: true }
    ];

    let supported = DEFAULT_SUPPORTED.slice();
    let supportedCodes = supported.map(l => l.code);
    let discoverySource = "default";

    const cache = {};
    let currentLang = "en";
    let initialized = false;

    function rebuildCodes() {
        supportedCodes = supported.map(l => l.code);
    }

    function normalizeCode(raw) {
        if (!raw || typeof raw !== "string") return null;
        const clean = raw.trim().toLowerCase().replace(/_/g, "-");
        if (supportedCodes.includes(clean)) return clean;
        const base = clean.split("-")[0];
        if (supportedCodes.includes(base)) return base;
        // Match region-specific packs when browser sends base/script tag (e.g. "zh" or "zh-Hans-CN" -> "zh-cn")
        return supportedCodes.find(c => c.startsWith(base + "-")) || null;
    }

    async function discoverLanguages() {
        const endpoints = [
            { url: "i18n/languages.json", source: "manifest" },
            { url: "api/languages", source: "api" }
        ];
        for (const ep of endpoints) {
            try {
                const res = await fetch(ep.url, { cache: "no-store" });
                if (!res.ok) continue;
                const list = await res.json();
                if (Array.isArray(list) && list.length > 0) {
                    const valid = list
                        .filter(item => item && typeof item.code === "string" && item.code.trim())
                        .map(item => ({
                            code: item.code.trim().toLowerCase(),
                            short: item.short || item.code.toUpperCase(),
                            label: item.label || item.code.toUpperCase(),
                            hasManual: Boolean(item.hasManual)
                        }));
                    if (valid.length > 0) {
                        supported = valid;
                        rebuildCodes();
                        discoverySource = ep.source;
                        return supported.slice();
                    }
                }
            } catch { /* try next endpoint */ }
        }
        {
            // Static / offline file:// fallback: merge defaults + any extra packs in __FALLBACK_I18N__
            const merged = DEFAULT_SUPPORTED.slice();
            if (window.__FALLBACK_I18N__ && typeof window.__FALLBACK_I18N__ === "object") {
                Object.entries(window.__FALLBACK_I18N__).forEach(([code, pack]) => {
                    const c = code.toLowerCase();
                    if (!merged.some(x => x.code === c)) {
                        merged.push({
                            code: c,
                            short: (pack && pack["meta.short"]) || c.toUpperCase(),
                            label: (pack && pack["meta.label"]) || c.toUpperCase(),
                            hasManual: Boolean(window.__FALLBACK_MANUAL__ && window.__FALLBACK_MANUAL__[c])
                        });
                    }
                });
            }
            supported = merged;
            rebuildCodes();
            discoverySource = "fallback";
        }
        return supported.slice();
    }

    function detectPreferredLanguage(overrideNavigatorLangs) {
        // 1. URL query param (?lang=nl) & 2. Saved localStorage preference
        // (both skipped when unit-testing custom navigator language lists)
        if (!overrideNavigatorLangs) {
            try {
                const params = new URLSearchParams(window.location.search);
                const q = normalizeCode(params.get("lang"));
                if (q) return q;
            } catch { /* ignore */ }

            try {
                const saved = normalizeCode(localStorage.getItem(STORAGE_KEY_LANG));
                if (saved) return saved;
            } catch { /* ignore */ }
        }

        // 3. Browser languages list
        const navList = Array.isArray(overrideNavigatorLangs)
            ? overrideNavigatorLangs
            : (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"]);

        for (let i = 0; i < navList.length; i++) {
            const matched = normalizeCode(navList[i]);
            if (matched) return matched;
        }

        return supportedCodes.includes("en") ? "en" : supportedCodes[0];
    }

    async function loadLanguagePack(code) {
        const safeCode = normalizeCode(code) || "en";
        if (cache[safeCode]) return cache[safeCode];

        try {
            const res = await fetch(`i18n/${safeCode}.json`, { cache: "no-store" });
            if (!res.ok) throw new Error("HTTP " + res.status);
            const data = await res.json();
            cache[safeCode] = data;
            return data;
        } catch {
            if (window.__FALLBACK_I18N__ && window.__FALLBACK_I18N__[safeCode]) {
                cache[safeCode] = structuredClone(window.__FALLBACK_I18N__[safeCode]);
                return cache[safeCode];
            }
            return {};
        }
    }

    async function init() {
        await discoverLanguages();
        await loadLanguagePack("en");
        const detected = detectPreferredLanguage();
        await loadLanguagePack(detected);
        currentLang = detected;
        initialized = true;
        applyStaticDom();
        return currentLang;
    }

    async function setLanguage(code, options) {
        const persist = !(options && options.persist === false);
        const safeCode = normalizeCode(code) || "en";
        await loadLanguagePack("en");
        await loadLanguagePack(safeCode);
        currentLang = safeCode;
        if (persist) {
            try { localStorage.setItem(STORAGE_KEY_LANG, safeCode); } catch { /* ignore */ }
        }
        applyStaticDom();
        return currentLang;
    }

    function getLanguage() {
        return currentLang;
    }

    function getSupportedLanguages() {
        return supported.slice();
    }

    function getNumberLocale() {
        const pack = cache[currentLang] || cache.en || {};
        return pack["meta.numberLocale"] || "en-US";
    }

    function getDateLocale() {
        const pack = cache[currentLang] || cache.en || {};
        return pack["meta.dateLocale"] || "en-GB";
    }

    function getDirection(code) {
        const c = code || currentLang;
        const pack = cache[c] || (window.__FALLBACK_I18N__ && window.__FALLBACK_I18N__[c]) || {};
        if (pack["meta.dir"] === "rtl" || pack["meta.dir"] === "ltr") return pack["meta.dir"];
        return /^(ar|he|fa|ur)(-|$)/i.test(c) ? "rtl" : "ltr";
    }

    function t(key, vars) {
        const pack = cache[currentLang] || {};
        const fallback = cache.en || (window.__FALLBACK_I18N__ && window.__FALLBACK_I18N__.en) || {};
        let str = (pack[key] !== undefined) ? pack[key] : (fallback[key] !== undefined ? fallback[key] : key);
        if (vars && typeof vars === "object") {
            Object.entries(vars).forEach(([k, v]) => {
                str = str.split(`{${k}}`).join(v == null ? "" : String(v));
            });
        }
        return str;
    }

    function hasKey(key, code) {
        const c = code || currentLang;
        const pack = cache[c] || (window.__FALLBACK_I18N__ && window.__FALLBACK_I18N__[c]) || {};
        return Object.prototype.hasOwnProperty.call(pack, key);
    }

    function fmtNumber(val, decimals) {
        const num = Number(val);
        if (!Number.isFinite(num)) return "0";
        const loc = getNumberLocale();
        if (typeof decimals === "number") {
            return num.toLocaleString(loc, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
        }
        return Math.round(num).toLocaleString(loc);
    }

    function fmtMoney(val, sym) {
        const num = Number(val);
        if (!Number.isFinite(num)) return `${sym}0`;
        const sign = num < 0 ? "-" : "";
        return `${sign}${sym}${Math.round(Math.abs(num)).toLocaleString(getNumberLocale())}`;
    }

    function fmtSignedMoney(val, sym) {
        const num = Number(val);
        if (!Number.isFinite(num) || Math.abs(num) < 0.5) return `${sym}0`;
        const sign = num > 0 ? "+" : "-";
        return `${sign}${sym}${Math.round(Math.abs(num)).toLocaleString(getNumberLocale())}`;
    }

    function procField(proc, field) {
        if (!proc) return "";
        const map = { department: "dept", name: "name", description: "desc", unitLabel: "unit" };
        const suffix = map[field] || field;
        const key = `proc.${proc.id}.${suffix}`;
        if (hasKey(key)) return t(key);
        return proc[field] || "";
    }

    function gridLabel(preset) {
        if (!preset) return "";
        const key = `grid.${preset.id}`;
        return hasKey(key) ? t(key) : preset.label;
    }

    function tierLabel(tier) {
        if (!tier) return "";
        const key = `tier.${tier.id}`;
        return hasKey(key) ? t(key) : tier.name;
    }

    function complexityLabel(compKey, fallbackLabel) {
        const key = `complexity.${compKey}`;
        return hasKey(key) ? t(key) : (fallbackLabel || compKey);
    }

    function syncLanguageDropdown() {
        const langSel = document.getElementById("selLanguage");
        if (!langSel) return;
        const currentOpts = Array.from(langSel.options).map(o => o.value).join(",");
        const targetOpts = supported.map(l => l.code).join(",");
        if (currentOpts !== targetOpts) {
            langSel.innerHTML = supported.map(l =>
                `<option value="${l.code}" title="${l.label}">${l.short}</option>`
            ).join("");
        }
        langSel.value = currentLang;
    }

    function applyStaticDom() {
        document.documentElement.setAttribute("lang", currentLang);
        document.documentElement.setAttribute("dir", getDirection());
        document.title = t("app.pageTitle");

        document.querySelectorAll("[data-i18n]").forEach(el => {
            const key = el.getAttribute("data-i18n");
            if (key) el.textContent = t(key);
        });
        document.querySelectorAll("[data-i18n-html]").forEach(el => {
            const key = el.getAttribute("data-i18n-html");
            if (key) el.innerHTML = t(key);
        });
        document.querySelectorAll("[data-i18n-aria]").forEach(el => {
            const key = el.getAttribute("data-i18n-aria");
            if (key) el.setAttribute("aria-label", t(key));
        });

        syncLanguageDropdown();
    }

    return {
        get SUPPORTED() { return supported; },
        get SUPPORTED_CODES() { return supportedCodes; },
        STORAGE_KEY_LANG,
        init,
        discoverLanguages,
        getDiscoverySource: () => discoverySource,
        getSupportedLanguages,
        setLanguage,
        getLanguage,
        getNumberLocale,
        getDateLocale,
        getDirection,
        detectPreferredLanguage,
        loadLanguagePack,
        applyStaticDom,
        t,
        hasKey,
        fmtNumber,
        fmtMoney,
        fmtSignedMoney,
        procField,
        gridLabel,
        tierLabel,
        complexityLabel,
        isInitialized: () => initialized
    };
})();
