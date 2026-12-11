/**
 * AI True-Cost Simulator -- Application Controller (v3.2.4)
 * Loads editable JSON pricing, process libraries, and multi-language i18n JSON packs
 * (9 built-in languages + RTL with automatic browser language detection & live switching).
 */

(function () {
    "use strict";

    // Automated QA PDF Export Helper: active strictly on localhost / 127.0.0.1 / file://
    // (zero-risk in web production deployments, with no on-screen dev banner).
    function isLocalQaHost() {
        try {
            const host = (window.location.hostname || "").toLowerCase();
            return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || window.location.protocol === "file:";
        } catch {
            return false;
        }
    }

    const STORAGE_KEY_PRICING = "ai_cost_sim_v1_pricing";

    const APP_VERSION = "3.2.4";
    const DEFAULT_BRANDING = {
        companyName: "The Intelligent Enterprise Group",
        productName: "AI True-Cost Simulator",
        copyrightYears: "2026\u20132027",
        websiteUrl: ""
    };

    function getBranding() {
        const b = (state.pricing && state.pricing.branding) || {};
        return {
            companyName: (typeof b.companyName === "string" && b.companyName.trim()) ? b.companyName.trim() : DEFAULT_BRANDING.companyName,
            productName: (typeof b.productName === "string" && b.productName.trim()) ? b.productName.trim() : DEFAULT_BRANDING.productName,
            copyrightYears: (typeof b.copyrightYears === "string" && b.copyrightYears.trim()) ? b.copyrightYears.trim() : DEFAULT_BRANDING.copyrightYears,
            websiteUrl: typeof b.websiteUrl === "string" ? b.websiteUrl.trim() : ""
        };
    }

    function getCopyrightLine() {
        const b = getBranding();
        const rights = t("brand.rights");
        return `\u00a9 ${b.copyrightYears} ${b.companyName}. ${rights}`;
    }

    function cssStr(str) {
        return String(str == null ? "" : str)
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r?\n/g, " ");
    }

    function truncateText(str, maxLen) {
        const s = String(str == null ? "" : str).trim();
        return s.length > maxLen ? s.slice(0, maxLen - 1).trimEnd() + "\u2026" : s;
    }

    /**
     * Injects dynamic CSS @page margin boxes (running header on pages 2+,
     * localized copyright footer + "Page X of Y" counter on all pages).
     * Works natively in Chromium / Edge / Safari even with --no-pdf-header-footer.
     */
    function setPrintPageChrome(opts) {
        const b = getBranding();
        const o = opts || {};
        const docTitle = truncateText(o.docTitle || b.productName, 68);
        const topRight = truncateText(o.companyLabel || b.companyName, 48);
        const bottomLeft = truncateText(o.copyright || getCopyrightLine(), 82);
        const pageLabel = t("print.pageLabel");
        const ofLabel = t("print.ofLabel");

        let styleEl = document.getElementById("dynamicPrintPageStyle");
        if (!styleEl) {
            styleEl = document.createElement("style");
            styleEl.id = "dynamicPrintPageStyle";
            document.head.appendChild(styleEl);
        }

        const isRtl = window.SimulatorI18n && typeof window.SimulatorI18n.getDirection === "function"
            && window.SimulatorI18n.getDirection() === "rtl";
        const dirCss = isRtl ? "direction: rtl;" : "";
        const fontCss = '"Inter", "Noto Sans JP", "Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Noto Sans Arabic", "Segoe UI", system-ui, -apple-system, sans-serif';
        const pageCounterContent = `"${cssStr(pageLabel)}" counter(page) "${cssStr(ofLabel)}" counter(pages)`;
        const tlContent = isRtl ? `"${cssStr(topRight)}"` : `"${cssStr(docTitle)}"`;
        const trContent = isRtl ? `"${cssStr(docTitle)}"` : `"${cssStr(topRight)}"`;
        const tlWeight = isRtl ? "700" : "600";
        const trWeight = isRtl ? "600" : "700";
        const tlColor = isRtl ? "#1e3a8a" : "#475569";
        const trColor = isRtl ? "#475569" : "#1e3a8a";
        const blContent = isRtl ? pageCounterContent : `"${cssStr(bottomLeft)}"`;
        const brContent = isRtl ? `"${cssStr(bottomLeft)}"` : pageCounterContent;
        const blWeight = isRtl ? "700" : "500";
        const brWeight = isRtl ? "500" : "700";
        const blColor = isRtl ? "#334155" : "#64748b";
        const brColor = isRtl ? "#64748b" : "#334155";
        styleEl.textContent = `
@media print {
    @page {
        size: A4 portrait;
        margin: 18mm 13mm 18mm 13mm;
        background: #ffffff;
        @top-left {
            content: ${tlContent};
            ${dirCss}
            font-family: ${fontCss};
            font-size: 7.5pt;
            font-weight: ${tlWeight};
            color: ${tlColor};
            vertical-align: bottom;
            padding-bottom: 2.5mm;
            margin-bottom: 3mm;
            border-bottom: 0.5pt solid #cbd5e1;
        }
        @top-right {
            content: ${trContent};
            ${dirCss}
            font-family: ${fontCss};
            font-size: 7.5pt;
            font-weight: ${trWeight};
            color: ${trColor};
            vertical-align: bottom;
            padding-bottom: 2.5mm;
            margin-bottom: 3mm;
            border-bottom: 0.5pt solid #cbd5e1;
        }
        @bottom-left {
            content: ${blContent};
            ${dirCss}
            font-family: ${fontCss};
            font-size: 7.5pt;
            font-weight: ${blWeight};
            color: ${blColor};
            vertical-align: top;
            padding-top: 2.5mm;
            margin-top: 3mm;
            border-top: 0.5pt solid #cbd5e1;
        }
        @bottom-right {
            content: ${brContent};
            ${dirCss}
            font-family: ${fontCss};
            font-size: 7.5pt;
            font-weight: ${brWeight};
            color: ${brColor};
            vertical-align: top;
            padding-top: 2.5mm;
            margin-top: 3mm;
            border-top: 0.5pt solid #cbd5e1;
        }
    }
    @page :first {
        margin-top: 13mm;
        @top-left { content: none; border-bottom: none; }
        @top-right { content: none; border-bottom: none; }
    }
}
`;
    }

    function syncBrandingDom() {
        const b = getBranding();
        const orgEl = document.getElementById("brandCompanyName");
        if (orgEl) orgEl.textContent = b.companyName;
        const copyEl = document.getElementById("appFooterCopyright");
        if (copyEl) copyEl.textContent = getCopyrightLine();
        const prodEl = document.getElementById("appFooterProduct");
        if (prodEl) prodEl.textContent = `${t("app.title")} v${APP_VERSION} \u00b7 ${t("brand.localBadge")}`;
    }

    window.SimulatorPrint = {
        getBranding,
        getCopyrightLine,
        setPageChrome: setPrintPageChrome
    };

    const STORAGE_KEY_THEME = "ai_cost_sim_v1_theme";

    function t(key, vars) {
        return window.SimulatorI18n ? window.SimulatorI18n.t(key, vars) : key;
    }

    function fmtNum(val, dec) {
        if (window.SimulatorI18n) return window.SimulatorI18n.fmtNumber(val, dec);
        return typeof dec === "number" ? Number(val).toFixed(dec) : Math.round(val).toLocaleString("en-US");
    }

    function fmtDec(val) {
        const num = Number(val);
        if (!Number.isFinite(num)) return "0";
        return Number.isInteger(num) ? fmtNum(num, 0) : fmtNum(num, 1);
    }

    function esc(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function parseNonNeg(raw, fallback) {
        const v = parseFloat(raw);
        return (Number.isFinite(v) && v >= 0) ? v : fallback;
    }

    function parsePos(raw, fallback) {
        const v = parseFloat(raw);
        return (Number.isFinite(v) && v > 0) ? v : fallback;
    }

    const COMPANY_PRESETS = {
        enterprise: {
            labelKey: "preset.enterprise",
            titleKey: "preset.enterpriseTitle",
            onPremTierId: "dept-rack",
            cashFlow: {
                implementationEur: 75000,
                trainingEur: 35000,
                rampMonths: 6,
                startAdoptionPct: 15,
                laborRealizationPct: 30,
                includeOnPremCapexUpfront: false
            },
            overrides: {
                "support-triage":   { enabled: true, volume: 25000, complexity: "standard", deploymentMode: "api",    apiModelId: "claude-sonnet-5.5", seats: 80,  monthlyIntegrationOpsEur: 1200 },
                "legal-contracts":  { enabled: true, volume: 350,   complexity: "complex",  deploymentMode: "api",    apiModelId: "claude-opus-5.5",   seats: 24,  monthlyIntegrationOpsEur: 1400 },
                "office-copilot":   { enabled: true, volume: 900,   seats: 900, activeUtilizationPct: 45, complexity: "simple", deploymentMode: "seat", seatPlanId: "ms365-copilot-ent", monthlyIntegrationOpsEur: 2000 },
                "finance-invoices": { enabled: true, volume: 18000, complexity: "standard", deploymentMode: "api",    apiModelId: "gpt-6.2-sol",       seats: 35,  monthlyIntegrationOpsEur: 1200 },
                "sales-rfp":        { enabled: true, volume: 140,   complexity: "agentic",  deploymentMode: "api",    apiModelId: "claude-fable-5.2",  seats: 55,  monthlyIntegrationOpsEur: 1400 },
                "hr-recruitment":   { enabled: true, volume: 3000,  complexity: "standard", deploymentMode: "onprem", seats: 25,  monthlyIntegrationOpsEur: 900 },
                "it-engineering":   { enabled: true, volume: 150,   seats: 150, activeUtilizationPct: 85, complexity: "standard", deploymentMode: "hybrid", seatPlanId: "claude-enterprise-hybrid", apiModelId: "claude-sonnet-5.5", monthlyIntegrationOpsEur: 1600 }
            }
        },
        midmarket: {
            labelKey: "preset.midmarket",
            titleKey: "preset.midmarketTitle",
            onPremTierId: "sme-node",
            cashFlow: {
                implementationEur: 25000,
                trainingEur: 12000,
                rampMonths: 6,
                startAdoptionPct: 20,
                laborRealizationPct: 30,
                includeOnPremCapexUpfront: false
            },
            overrides: {
                "support-triage":   { enabled: true,  volume: 4000, complexity: "standard", deploymentMode: "api",    apiModelId: "gemini-3.8-flash", seats: 15, monthlyIntegrationOpsEur: 450 },
                "legal-contracts":  { enabled: true,  volume: 75,   complexity: "complex",  deploymentMode: "api",    apiModelId: "claude-opus-5.5",  seats: 6,  monthlyIntegrationOpsEur: 700 },
                "office-copilot":   { enabled: true,  volume: 180,  seats: 180, activeUtilizationPct: 45, complexity: "simple", deploymentMode: "seat", seatPlanId: "ms365-copilot-biz", monthlyIntegrationOpsEur: 800 },
                "finance-invoices": { enabled: true,  volume: 2500, complexity: "standard", deploymentMode: "api",    apiModelId: "gemini-3.8-flash", seats: 10, monthlyIntegrationOpsEur: 600 },
                "sales-rfp":        { enabled: false },
                "hr-recruitment":   { enabled: true,  volume: 450,  complexity: "standard", deploymentMode: "onprem", seats: 8,  monthlyIntegrationOpsEur: 450 },
                "it-engineering":   { enabled: false }
            }
        },
        small: {
            labelKey: "preset.small",
            titleKey: "preset.smallTitle",
            onPremTierId: "sme-node",
            cashFlow: {
                implementationEur: 14000,
                trainingEur: 6000,
                rampMonths: 4,
                startAdoptionPct: 25,
                laborRealizationPct: 30,
                includeOnPremCapexUpfront: false
            },
            overrides: {
                "support-triage":   { enabled: true,  volume: 2500, complexity: "standard", deploymentMode: "api",  apiModelId: "claude-sonnet-5.5", seats: 6, monthlyIntegrationOpsEur: 300 },
                "legal-contracts":  { enabled: true,  volume: 45,   complexity: "complex",  deploymentMode: "api",  apiModelId: "claude-opus-5.5",   seats: 3, monthlyIntegrationOpsEur: 350 },
                "office-copilot":   { enabled: true,  volume: 45,   seats: 45, activeUtilizationPct: 60, complexity: "simple", deploymentMode: "seat", seatPlanId: "ms365-copilot-biz", monthlyIntegrationOpsEur: 350 },
                "finance-invoices": { enabled: true,  volume: 1500, complexity: "standard", deploymentMode: "api",  apiModelId: "gpt-6.2-sol",       seats: 4, monthlyIntegrationOpsEur: 300 },
                "sales-rfp":        { enabled: true,  volume: 20,   complexity: "agentic",  deploymentMode: "api",  apiModelId: "claude-fable-5.2",  seats: 6, monthlyIntegrationOpsEur: 350 },
                "hr-recruitment":   { enabled: false },
                "it-engineering":   { enabled: false }
            }
        },
        micro: {
            labelKey: "preset.micro",
            titleKey: "preset.microTitle",
            onPremTierId: "small-team-box",
            cashFlow: {
                implementationEur: 6000,
                trainingEur: 2500,
                rampMonths: 3,
                startAdoptionPct: 30,
                laborRealizationPct: 30,
                includeOnPremCapexUpfront: false
            },
            overrides: {
                "support-triage":   { enabled: true,  volume: 600,  complexity: "standard", deploymentMode: "api",  apiModelId: "gemini-3.8-flash", seats: 3, monthlyIntegrationOpsEur: 150 },
                "legal-contracts":  { enabled: false },
                "office-copilot":   { enabled: true,  volume: 18,   seats: 18, activeUtilizationPct: 65, complexity: "simple", deploymentMode: "seat", seatPlanId: "ms365-copilot-biz", monthlyIntegrationOpsEur: 200 },
                "finance-invoices": { enabled: true,  volume: 300,  complexity: "standard", deploymentMode: "api",  apiModelId: "gemini-3.8-flash", seats: 2, monthlyIntegrationOpsEur: 150 },
                "sales-rfp":        { enabled: false },
                "hr-recruitment":   { enabled: false },
                "it-engineering":   { enabled: false }
            }
        }
    };

    const state = {
        pricing: null,
        defaultPricing: null,
        defaultTemplates: [],
        complexityProfiles: null,
        processes: [],
        currency: "EUR",
        gridPresetId: "be",
        onPremTierId: "sme-node",
        expandedProcessId: "support-triage",
        activeTab: "portfolio",
        activePreset: "enterprise",
        includeCloudInfra: true,
        showTechMath: false,
        scenarioTitle: "Enterprise AI True-Cost & Impact Assessment",
        scenarioPreparedBy: "The Intelligent Enterprise Group",
        scenarioNotes: "",
        cashFlow: window.SimulatorCashFlow
            ? structuredClone(window.SimulatorCashFlow.DEFAULT_SETTINGS)
            : { implementationEur: 25000, trainingEur: 10000, rampMonths: 6, startAdoptionPct: 15, laborRealizationPct: 30, includeOnPremCapexUpfront: false },
        scenarioCompare: {
            slotA: { mode: "live" },
            slotB: null,
            chartView: "cashout"
        }
    };

    let embedBridgeStarted = false;
    function attachEarlyEmbedThemeListener() {
        if (!isEmbedMode() || embedBridgeStarted) return;
        embedBridgeStarted = true;
        document.documentElement.setAttribute("data-embed", "1");

        window.addEventListener("message", e => {
            if (e.origin !== window.location.origin && window.location.origin !== "null") return;
            const d = e.data;
            if (!d || typeof d !== "object") return;
            if (d.type === "tieg-sim-theme" && (d.theme === "dark" || d.theme === "light")) {
                applyThemeValue(d.theme, false);
            } else if (d.type === "tieg-sim-viewport") {
                if (typeof d.maxHeight === "number" && Number.isFinite(d.maxHeight)) {
                    document.documentElement.style.setProperty("--embed-modal-max-h", `${Math.max(420, Math.round(d.maxHeight))}px`);
                }
                if (typeof d.topOffset === "number" && Number.isFinite(d.topOffset)) {
                    document.documentElement.style.setProperty("--embed-modal-top", `${Math.max(16, Math.round(d.topOffset))}px`);
                }
            } else if (d.type === "tieg-sim-request-height" && typeof window.__postTiegEmbedHeight === "function") {
                window.__postTiegEmbedHeight();
            }
        });

        window.addEventListener("storage", e => {
            if (e.key === "preferredTheme" && (e.newValue === "dark" || e.newValue === "light")) {
                applyThemeValue(e.newValue, false);
            }
        });
    }

    async function init() {
        attachEarlyEmbedThemeListener();
        applySavedTheme();
        if (window.SimulatorI18n) {
            await window.SimulatorI18n.init();
        }
        if (window.SimulatorManual && typeof window.SimulatorManual.prefetchPack === "function") {
            const initLang = window.SimulatorI18n ? window.SimulatorI18n.getLanguage() : "en";
            await window.SimulatorManual.prefetchPack(initLang);
        }

        const [pricingJson, processesJson] = await Promise.all([
            loadJsonWithFallback("data/pricing.json", window.__FALLBACK_PRICING__),
            loadJsonWithFallback("data/processes.json", window.__FALLBACK_PROCESSES__)
        ]);

        state.defaultPricing = structuredClone(pricingJson);
        state.defaultTemplates = structuredClone(processesJson.templates);

        const savedPricing = localStorage.getItem(STORAGE_KEY_PRICING);
        if (savedPricing) {
            try {
                const parsedSaved = JSON.parse(savedPricing);
                const savedVer = parsedSaved && parsedSaved.meta && parsedSaved.meta.version;
                const currentVer = pricingJson && pricingJson.meta && pricingJson.meta.version;
                if (savedVer && savedVer === currentVer) {
                    state.pricing = parsedSaved;
                } else {
                    localStorage.removeItem(STORAGE_KEY_PRICING);
                    state.pricing = structuredClone(pricingJson);
                }
            } catch {
                state.pricing = structuredClone(pricingJson);
            }
        } else {
            state.pricing = structuredClone(pricingJson);
        }

        if (!state.pricing.branding && state.defaultPricing.branding) {
            state.pricing.branding = structuredClone(state.defaultPricing.branding);
        }
        state.scenarioPreparedBy = getBranding().companyName;
        state.complexityProfiles = processesJson.complexityProfiles;
        state.currency = state.pricing.global.defaultCurrency || "EUR";
        state.gridPresetId = (state.pricing.gridPresets && state.pricing.gridPresets[0])
            ? state.pricing.gridPresets[0].id
            : "be";

        applyCompanyPreset("enterprise", { silent: true });
        bindGlobalControls();
        populateEnterpriseStrip();
        syncEnvironmentStripVisibility();
        renderAll();
        initEmbedBridge();

        if (isLocalQaHost()) {
            await applyQaUrlHook();
        }
    }

    /**
     * Automated QA PDF Export URL Hook (used by export-qa-pdfs.ps1 with headless Edge/Chrome).
     * Automatically active on localhost / 127.0.0.1 / file:// only; ignored on production hosts.
     * Examples:
     *   ?qa=report&preset=enterprise&lang=en
     *   ?qa=compare-local&preset=midmarket&lang=en
     *   ?qa=manual&lang=nl
     */
    async function applyQaUrlHook() {
        try {
            const params = new URLSearchParams(window.location.search);
            const qa = (params.get("qa") || "").toLowerCase();
            if (!qa) return;

            const preset = (params.get("preset") || "").toLowerCase();
            if (preset && COMPANY_PRESETS[preset]) {
                applyCompanyPreset(preset, { silent: true });
                populateEnterpriseStrip();
            }

            if (qa === "report") {
                state.activeTab = "report";
                document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === "report"));
                document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === "tab-report"));
                syncEnvironmentStripVisibility();
                renderAll();
                document.body.setAttribute("data-print-target", "report");
            } else if (qa === "compare-local") {
                state.activeTab = "scenarios";
                document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === "scenarios"));
                document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === "tab-scenarios"));
                syncEnvironmentStripVisibility();
                if (window.SimulatorScenarioCompare) {
                    state.scenarioCompare.slotA = window.SimulatorScenarioCompare.captureCurrentForLocalComparison(state, `${state.scenarioTitle || "Portfolio"} (A)`);
                    state.scenarioCompare.slotB = window.SimulatorScenarioCompare.captureAllLocalAlternative(state);
                    state.scenarioCompare.chartView = "cashout";
                }
                renderAll();
                document.body.setAttribute("data-print-target", "scenarios");
            } else if (qa === "manual") {
                state.activeTab = "manual";
                document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === "manual"));
                document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === "tab-manual"));
                syncEnvironmentStripVisibility();
                if (window.SimulatorManual && typeof window.SimulatorManual.prefetchPack === "function") {
                    const lang = window.SimulatorI18n ? window.SimulatorI18n.getLanguage() : "en";
                    await window.SimulatorManual.prefetchPack(lang);
                }
                renderAll();
                document.body.setAttribute("data-print-target", "manual");
            }
            document.documentElement.setAttribute("data-qa-ready", "1");
        } catch {
            // Never let QA hook errors disrupt normal app boot
        }
    }

    async function loadJsonWithFallback(url, fallback) {
        try {
            const res = await fetch(url, { cache: "no-store" });
            if (!res.ok) throw new Error("HTTP " + res.status);
            return await res.json();
        } catch {
            return structuredClone(fallback);
        }
    }

    function applyCompanyPreset(presetKey, options) {
        const silent = Boolean(options && options.silent);
        if (presetKey === "clear") {
            clearAllProcesses({ silent });
            return;
        }
        const preset = COMPANY_PRESETS[presetKey];
        if (!preset) return;

        state.activePreset = presetKey;
        state.onPremTierId = preset.onPremTierId;
        state.scenarioTitle = t(preset.titleKey);
        state.cashFlow = Object.assign(
            {},
            window.SimulatorCashFlow ? window.SimulatorCashFlow.DEFAULT_SETTINGS : state.cashFlow,
            preset.cashFlow
        );
        state.processes = structuredClone(state.defaultTemplates).map(tpl => {
            const ov = preset.overrides[tpl.id] || { enabled: false };
            return Object.assign({}, tpl, ov);
        });
        const firstEnabled = state.processes.find(p => p.enabled);
        state.expandedProcessId = firstEnabled ? firstEnabled.id : null;

        if (!silent) {
            populateEnterpriseStrip();
            renderAll();
            showToast(t("toast.presetLoaded", { label: t(preset.labelKey) }));
        }
    }

    function clearAllProcesses(options) {
        const silent = Boolean(options && options.silent);
        state.activePreset = "clear";
        if (!state.processes.length) {
            state.processes = structuredClone(state.defaultTemplates).map(tpl => Object.assign({}, tpl, { enabled: false }));
        } else {
            state.processes.forEach(p => { p.enabled = false; });
        }
        state.expandedProcessId = null;
        if (!silent) {
            syncPresetButtons();
            renderAll();
            showToast(t("toast.cleared"));
        }
    }

    function syncPresetButtons() {
        document.querySelectorAll(".preset-btn").forEach(btn => {
            btn.classList.toggle("active", btn.dataset.preset === state.activePreset);
        });
    }

    function syncEnvironmentStripVisibility() {
        const strip = document.getElementById("enterpriseStrip");
        const techWrap = document.getElementById("wrapTechMath");
        const tabsUsingStrip = new Set(["portfolio", "cashflow"]);
        if (strip) {
            strip.classList.toggle("is-hidden", !tabsUsingStrip.has(state.activeTab));
        }
        if (techWrap) {
            techWrap.style.display = state.activeTab === "portfolio" ? "" : "none";
        }
    }

    async function switchLanguage(code, options) {
        if (!window.SimulatorI18n) return;
        const silent = Boolean(options && options.silent);
        await window.SimulatorI18n.setLanguage(code, options);
        if (window.SimulatorManual && typeof window.SimulatorManual.prefetchPack === "function") {
            await window.SimulatorManual.prefetchPack(window.SimulatorI18n.getLanguage());
        }
        if (state.activePreset && COMPANY_PRESETS[state.activePreset]) {
            state.scenarioTitle = t(COMPANY_PRESETS[state.activePreset].titleKey);
        }
        updateThemeButton(document.documentElement.getAttribute("data-theme") || "light");
        populateEnterpriseStrip();
        renderAll();
        if (!silent) {
            showToast(t("toast.langChanged", { label: t("meta.label") }));
        }
    }

    function isEmbedMode() {
        try {
            const p = new URLSearchParams(window.location.search);
            return p.get("embed") === "1" || p.get("embed") === "true";
        } catch {
            return false;
        }
    }

    function applyThemeValue(theme, persist) {
        const safe = theme === "dark" ? "dark" : "light";
        document.documentElement.setAttribute("data-theme", safe);
        if (persist) {
            try { localStorage.setItem(STORAGE_KEY_THEME, safe); } catch { /* ignore */ }
        }
        updateThemeButton(safe);
    }

    function applySavedTheme() {
        let initial = null;
        try {
            const p = new URLSearchParams(window.location.search);
            const qTheme = (p.get("theme") || "").toLowerCase();
            if (qTheme === "dark" || qTheme === "light") initial = qTheme;
        } catch { /* ignore */ }

        if (!initial && isEmbedMode()) {
            try {
                const parentTheme = localStorage.getItem("preferredTheme");
                if (parentTheme === "dark" || parentTheme === "light") initial = parentTheme;
            } catch { /* ignore */ }
        }

        if (!initial) {
            initial = localStorage.getItem(STORAGE_KEY_THEME) || "light";
        }
        applyThemeValue(initial, false);
    }

    function initEmbedBridge() {
        if (!isEmbedMode()) return;
        attachEarlyEmbedThemeListener();

        let rafId = null;
        let lastHeight = 0;
        const targetOrigin = window.location.origin === "null" ? "*" : window.location.origin;

        function postEmbedHeight() {
            if (rafId) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
                const bodyH = document.body ? document.body.scrollHeight : 0;
                const docH = document.documentElement ? document.documentElement.offsetHeight : 0;
                const h = Math.max(760, Math.ceil(Math.max(bodyH, docH)) + 16);
                if (Math.abs(h - lastHeight) >= 4) {
                    lastHeight = h;
                    try {
                        window.parent.postMessage({ type: "tieg-sim-height", height: h }, targetOrigin);
                    } catch { /* ignore */ }
                }
            });
        }

        window.__postTiegEmbedHeight = postEmbedHeight;
        window.__requestTiegEmbedViewport = function () {
            try {
                window.parent.postMessage({ type: "tieg-sim-request-viewport" }, targetOrigin);
            } catch { /* ignore */ }
        };

        if (typeof ResizeObserver === "function" && document.body) {
            const ro = new ResizeObserver(postEmbedHeight);
            ro.observe(document.body);
        }
        if (typeof MutationObserver === "function" && document.body) {
            const mo = new MutationObserver(postEmbedHeight);
            mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
        }
        window.addEventListener("resize", postEmbedHeight);
        try {
            window.parent.postMessage({ type: "tieg-sim-ready" }, targetOrigin);
        } catch { /* ignore */ }
        postEmbedHeight();
        setTimeout(postEmbedHeight, 250);
        setTimeout(postEmbedHeight, 900);
    }

    function toggleTheme() {
        const current = document.documentElement.getAttribute("data-theme") || "light";
        const next = current === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem(STORAGE_KEY_THEME, next);
        updateThemeButton(next);
    }

    function updateThemeButton(theme) {
        const btn = document.getElementById("btnTheme");
        if (btn) btn.textContent = theme === "dark" ? t("header.lightMode") : t("header.darkMode");
    }

    function bindGlobalControls() {
        document.getElementById("btnTheme").addEventListener("click", toggleTheme);

        const langSel = document.getElementById("selLanguage");
        if (langSel) {
            langSel.addEventListener("change", e => {
                switchLanguage(e.target.value);
            });
        }

        window.addEventListener("afterprint", () => {
            document.body.removeAttribute("data-print-target");
        });

        document.querySelectorAll(".tab-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                state.activeTab = btn.dataset.tab;
                document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b === btn));
                document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `tab-${state.activeTab}`));
                syncEnvironmentStripVisibility();
                renderAll();
            });
        });

        document.querySelectorAll("[data-currency]").forEach(btn => {
            btn.addEventListener("click", () => {
                state.currency = btn.dataset.currency;
                syncCurrencyButtons();
                renderAll();
            });
        });

        document.getElementById("selGridPreset").addEventListener("change", e => {
            const preset = state.pricing.gridPresets.find(g => g.id === e.target.value);
            if (preset) {
                state.gridPresetId = preset.id;
                state.pricing.global.gridCarbonGCo2PerKwh = preset.carbon;
                state.pricing.global.electricityEurPerKwh = preset.electricityEur;
                state.pricing.global.gridRegionName = preset.label;
                renderAll();
            }
        });

        document.getElementById("selOnPremTier").addEventListener("change", e => {
            state.onPremTierId = e.target.value;
            renderAll();
        });

        const chkInfra = document.getElementById("chkIncludeCloudInfra");
        if (chkInfra) {
            chkInfra.addEventListener("change", e => {
                state.includeCloudInfra = e.target.checked;
                renderAll();
            });
        }

        document.getElementById("chkShowTechMath").addEventListener("change", e => {
            state.showTechMath = e.target.checked;
            renderAll();
        });

        document.querySelectorAll(".preset-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                applyCompanyPreset(btn.dataset.preset);
            });
        });

        document.getElementById("btnEnableAll").addEventListener("click", () => {
            state.activePreset = null;
            state.processes.forEach(p => p.enabled = true);
            syncPresetButtons();
            renderAll();
            showToast(t("toast.allEnabled"));
        });

        document.getElementById("btnClearAll").addEventListener("click", () => {
            clearAllProcesses();
        });

        document.getElementById("btnAddCustomProcess").addEventListener("click", addCustomProcess);

        document.getElementById("btnOpenSettings").addEventListener("click", openSettingsDrawer);
        document.getElementById("btnCloseSettings").addEventListener("click", closeSettingsDrawer);
        document.getElementById("settingsBackdrop").addEventListener("click", e => {
            if (e.target.id === "settingsBackdrop") closeSettingsDrawer();
        });
        document.addEventListener("keydown", e => {
            if (e.key === "Escape") {
                const sb = document.getElementById("settingsBackdrop");
                if (sb && sb.classList.contains("open")) closeSettingsDrawer();
            }
        });
        document.getElementById("btnSaveSettings").addEventListener("click", saveSettingsFromDrawer);
        document.getElementById("btnResetPricing").addEventListener("click", resetPricingToDefaults);
        document.getElementById("btnExportPricing").addEventListener("click", exportPricingJson);
        document.getElementById("fileImportPricing").addEventListener("change", importPricingJson);

        document.getElementById("btnExportScenario").addEventListener("click", exportScenarioReport);
        document.getElementById("fileLoadScenario").addEventListener("change", loadScenarioJson);

        let selfTestLoadPromise = null;
        function loadSelfTestScript() {
            if (window.SimulatorSelfTest) return Promise.resolve();
            if (selfTestLoadPromise) return selfTestLoadPromise;
            selfTestLoadPromise = new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = "js/selftest.js";
                script.onload = resolve;
                script.onerror = () => {
                    selfTestLoadPromise = null;
                    reject(new Error("Failed to load js/selftest.js"));
                };
                document.head.appendChild(script);
            });
            return selfTestLoadPromise;
        }

        const btnTests = document.getElementById("btnRunSelfTests");
        if (btnTests) {
            btnTests.addEventListener("click", async () => {
                btnTests.disabled = true;
                try {
                    await loadSelfTestScript();
                    closeSettingsDrawer();
                    if (window.SimulatorSelfTest) window.SimulatorSelfTest.run({ showModal: true });
                } catch (err) {
                    console.error(err);
                    showToast("Failed to load self-test suite.");
                } finally {
                    btnTests.disabled = false;
                }
            });
        }
    }

    function syncCurrencyButtons() {
        document.querySelectorAll("[data-currency]").forEach(b => {
            b.classList.toggle("active", b.dataset.currency === state.currency);
        });
    }

    function populateEnterpriseStrip() {
        const gridSel = document.getElementById("selGridPreset");
        gridSel.innerHTML = state.pricing.gridPresets.map(g => {
            const label = window.SimulatorI18n ? window.SimulatorI18n.gridLabel(g) : g.label;
            return `<option value="${esc(g.id)}" ${g.id === state.gridPresetId ? "selected" : ""}>${esc(label)}</option>`;
        }).join("");

        const onPremSel = document.getElementById("selOnPremTier");
        onPremSel.innerHTML = state.pricing.onPremiseTiers.map(tr => {
            const label = window.SimulatorI18n ? window.SimulatorI18n.tierLabel(tr) : tr.name;
            return `<option value="${esc(tr.id)}" ${tr.id === state.onPremTierId ? "selected" : ""}>${esc(label)}</option>`;
        }).join("");

        const chkInfra = document.getElementById("chkIncludeCloudInfra");
        if (chkInfra) chkInfra.checked = state.includeCloudInfra !== false;

        const chkTech = document.getElementById("chkShowTechMath");
        if (chkTech) chkTech.checked = Boolean(state.showTechMath);

        syncCurrencyButtons();
        syncPresetButtons();

        document.getElementById("pricingDateStamp").textContent =
            t("nav.benchmarkStamp", { date: state.pricing.meta.asOfDate });
    }

    function addCustomProcess() {
        const id = "custom-" + Date.now();
        state.processes.push({
            id,
            department: t("portfolio.customDept"),
            name: t("portfolio.customName"),
            description: t("portfolio.customDesc"),
            defaultEnabled: true,
            enabled: true,
            processType: "workflow",
            unitLabel: t("portfolio.customUnit"),
            volume: 1000,
            volumeMin: 50,
            volumeMax: 25000,
            volumeStep: 50,
            complexity: "standard",
            deploymentMode: "api",
            apiModelId: "gemini-3.8-flash",
            seatPlanId: "ms-copilot-studio",
            seats: 10,
            activeUtilizationPct: 80,
            manualMinutesPerUnit: 12,
            hitlReviewPct: 50,
            hitlReviewMinutes: 4,
            hourlyWageEur: 60,
            monthlyIntegrationOpsEur: 400,
            dataSensitivity: "medium",
            euResidencyRequired: true
        });
        state.activePreset = null;
        state.expandedProcessId = id;
        syncPresetButtons();
        renderAll();
        showToast(t("toast.addedCustom"));
    }

    function renderAll() {
        const sim = SimulatorEngine.simulatePortfolio(
            state.processes,
            state.pricing,
            state.complexityProfiles,
            { currency: state.currency, onPremTierId: state.onPremTierId, includeCloudInfra: state.includeCloudInfra !== false }
        );

        syncBrandingDom();
        if (state.activeTab !== "report" && state.activeTab !== "scenarios" && state.activeTab !== "manual") {
            setPrintPageChrome({ docTitle: `${t("app.title")} — ${t("print.docPortfolio")}` });
        }
        renderProcessList(sim);
        renderDashboard(sim);

        if (state.activeTab === "cashflow" && window.SimulatorCashFlow) {
            window.SimulatorCashFlow.renderPanel(document.getElementById("cashFlowContainer"), state, sim, renderAll);
        }
        if (state.activeTab === "scenarios" && window.SimulatorScenarioCompare) {
            window.SimulatorScenarioCompare.renderPanel(
                document.getElementById("scenarioCompareContainer"),
                state,
                { onUpdate: renderAll, onToast: showToast }
            );
        }
        if (state.activeTab === "methodology") {
            renderMethodologyTab(sim);
        }
        if (state.activeTab === "report" && window.SimulatorReport) {
            window.SimulatorReport.render(document.getElementById("reportContainer"), state, sim);
        }
        if (state.activeTab === "manual" && window.SimulatorManual) {
            window.SimulatorManual.render(document.getElementById("manualContainer"), state);
        }
    }

    function buildTechDisclosureInnerHtml(res, sym) {
        if (!res) return "";
        const ciDetail = (res.cloudInfraCost > 0.5 && res.cloudInfraDisplay)
            ? `<span><strong>${esc(t("portfolio.techCloudStack"))}</strong> ${SimulatorCharts.fmtMoney(res.cloudInfraCost, sym)} (RAG ${SimulatorCharts.fmtMoney(res.cloudInfraDisplay.ragDb, sym)} \u00b7 OCR ${SimulatorCharts.fmtMoney(res.cloudInfraDisplay.ocr, sym)} \u00b7 Host ${SimulatorCharts.fmtMoney(res.cloudInfraDisplay.hosting, sym)} \u00b7 Guard ${SimulatorCharts.fmtMoney(res.cloudInfraDisplay.guardrails, sym)})</span>`
            : "";
        const ovDetail = (res.seatOverageCost > 0.5)
            ? `<span style="color:var(--status-warn);"><strong>${esc(t("portfolio.techOverage"))}</strong> +${SimulatorCharts.fmtMoney(res.seatOverageCost, sym)} (${fmtNum(res.overageTokensMillions, 1)}M tok)</span>`
            : "";
        const lcDetail = res.longContextTriggered
            ? `<span style="color:var(--status-warn);"><strong>${esc(t("portfolio.techLongCtx"))}</strong> ${fmtNum(res.longContextMultiplierApplied, 1)}\u00d7</span>`
            : "";
        return `
            <span><strong>${esc(t("portfolio.techRuns"))}</strong> ${fmtNum(res.monthlyRuns)}</span>
            <span><strong>${esc(t("portfolio.techCalls"))}</strong> ${fmtNum(res.effectiveCallsPerRun || 1, 1)}\u00d7</span>
            <span><strong>${esc(t("portfolio.techTokens"))}</strong> ${fmtNum(res.totalTokensMillions, 1)}M</span>
            <span><strong>${esc(t("portfolio.techAi"))}</strong> ${SimulatorCharts.fmtMoney(res.llmCost ?? res.aiCost, sym)}</span>
            ${ciDetail}
            ${ovDetail}
            ${lcDetail}
            <span><strong>${esc(t("portfolio.techHitl"))}</strong> ${SimulatorCharts.fmtMoney(res.hitlCost, sym)}</span>
            <span><strong>${esc(t("portfolio.techNet"))}</strong> ${res.netSavings >= 0 ? "+" : ""}${SimulatorCharts.fmtMoney(res.netSavings, sym)}</span>
        `;
    }

    function renderProcessList(sim) {
        const container = document.getElementById("processList");
        const simMap = {};
        if (sim) sim.processes.forEach(r => simMap[r.id] = r);

        const sym = state.currency === "EUR" ? "\u20ac" : "$";
        const perMo = t("portfolio.perMo");
        const enabledCount = state.processes.filter(p => p.enabled).length;
        document.getElementById("activeProcessCounter").textContent =
            t("portfolio.activeCount", { enabled: enabledCount, total: state.processes.length });

        container.innerHTML = state.processes.map(proc => {
            const res = simMap[proc.id];
            const isExp = state.expandedProcessId === proc.id;
            const dept = window.SimulatorI18n ? window.SimulatorI18n.procField(proc, "department") : proc.department;
            const name = window.SimulatorI18n ? window.SimulatorI18n.procField(proc, "name") : proc.name;
            const desc = window.SimulatorI18n ? window.SimulatorI18n.procField(proc, "description") : proc.description;
            const unit = window.SimulatorI18n ? window.SimulatorI18n.procField(proc, "unitLabel") : proc.unitLabel;

            const costText = proc.enabled && res
                ? `${SimulatorCharts.fmtMoney(res.totalAiScenario, sym)}${perMo}`
                : t("portfolio.inactive");

            const modeBadge = t(`mode.${proc.deploymentMode}`);

            const apiOptions = state.pricing.apiModels.map(m =>
                `<option value="${esc(m.id)}" ${proc.apiModelId === m.id ? "selected" : ""}>${esc(m.provider)} \u2014 ${esc(m.name)} ($${m.inputPer1MUsd}/$${m.outputPer1MUsd} / 1M)</option>`
            ).join("");

            const seatOptions = state.pricing.seatPlans
                .filter(s => proc.deploymentMode === "credits" ? s.billingModel === "credits" : proc.deploymentMode === "hybrid" ? s.billingModel === "hybrid" : s.billingModel === "seat")
                .map(s => {
                    const priceLabel = s.billingModel === "credits" ? `$${s.packPriceUsd}/25k` : `$${s.pricePerSeatUsd}${perMo}`;
                    return `<option value="${esc(s.id)}" ${proc.seatPlanId === s.id ? "selected" : ""}>${esc(s.provider)} \u2014 ${esc(s.name)} (${esc(priceLabel)})</option>`;
                }).join("");

            const complexityOptions = Object.entries(state.complexityProfiles).map(([k, v]) => {
                const lbl = window.SimulatorI18n ? window.SimulatorI18n.complexityLabel(k, v.label) : v.label;
                return `<option value="${esc(k)}" ${proc.complexity === k ? "selected" : ""}>${esc(lbl)}</option>`;
            }).join("");

            const clusterTierName = (sim && sim.onPremCluster && sim.onPremCluster.tier && window.SimulatorI18n)
                ? window.SimulatorI18n.tierLabel(sim.onPremCluster.tier)
                : (sim && sim.onPremCluster && sim.onPremCluster.tier ? sim.onPremCluster.tier.name : "");

            const techLine = (state.showTechMath && res)
                ? `<div class="tech-disclosure">${buildTechDisclosureInnerHtml(res, sym)}</div>`
                : "";

            return `
            <div class="process-card ${proc.enabled ? "is-enabled" : "is-disabled"} ${isExp ? "is-expanded" : ""}" data-proc-id="${esc(proc.id)}">
                <div class="process-head" data-action="expand">
                    <div class="process-head-left">
                        <input type="checkbox" class="process-toggle" data-action="toggle" ${proc.enabled ? "checked" : ""} aria-label="${esc(name)}" />
                        <div style="min-width:0;">
                            <div class="process-dept">${esc(dept)}</div>
                            <div class="process-name">${esc(name)}</div>
                            <div class="process-meta-line">${fmtNum(proc.volume)} ${esc(unit)} \u00b7 ${esc(modeBadge)}${proc.enabled && res ? ` \u00b7 AI ${SimulatorCharts.fmtMoney(res.llmCost ?? res.aiCost, sym)}${res.cloudInfraCost > 0.5 ? ` + ${esc(t("portfolio.stackShort"))} ${SimulatorCharts.fmtMoney(res.cloudInfraCost, sym)}` : ""} \u00b7 HITL ${SimulatorCharts.fmtMoney(res.hitlCost, sym)} \u00b7 Ops ${SimulatorCharts.fmtMoney(res.opsCost, sym)}` : ` \u00b7 ${esc(t("portfolio.humanCheckMeta", { pct: proc.hitlReviewPct }))}`}</div>
                        </div>
                    </div>
                    <div class="process-head-right">
                        <span class="process-cost-pill">${esc(costText)}</span>
                        <span class="chevron">\u25bc</span>
                    </div>
                </div>
                <div class="process-body">
                    <p class="process-desc">${esc(desc)}</p>

                    <div class="form-grid-2">
                        <div class="field-group">
                            <label class="field-label">
                                <span>${esc(t("portfolio.monthlyVolume", { unit }))}</span>
                                <span class="field-value">${fmtNum(proc.volume)}</span>
                            </label>
                            <input type="range" data-field="volume" min="${proc.volumeMin}" max="${proc.volumeMax}" step="${proc.volumeStep}" value="${proc.volume}" />
                        </div>

                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.complexity")}</span></label>
                            <select data-field="complexity">${complexityOptions}</select>
                        </div>
                    </div>

                    <div class="divider-label">${t("portfolio.sectionBuy")}</div>
                    <div class="form-grid-2">
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.deployModel")}</span></label>
                            <select data-field="deploymentMode">
                                <option value="api" ${proc.deploymentMode === "api" ? "selected" : ""}>${t("modeLong.api")}</option>
                                <option value="seat" ${proc.deploymentMode === "seat" ? "selected" : ""}>${t("modeLong.seat")}</option>
                                <option value="credits" ${proc.deploymentMode === "credits" ? "selected" : ""}>${t("modeLong.credits")}</option>
                                <option value="hybrid" ${proc.deploymentMode === "hybrid" ? "selected" : ""}>${t("modeLong.hybrid")}</option>
                                <option value="onprem" ${proc.deploymentMode === "onprem" ? "selected" : ""}>${t("modeLong.onprem")}</option>
                            </select>
                        </div>

                        ${proc.deploymentMode === "api" ? `
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.cloudModel")}</span></label>
                            <select data-field="apiModelId">${apiOptions}</select>
                        </div>` : proc.deploymentMode === "onprem" ? `
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.sharedCluster")}</span></label>
                            <div data-onprem-status style="font-size:0.78rem;color:var(--text-secondary);padding:0.42rem 0.55rem;border:1px solid var(--border-subtle);border-radius:6px;background:var(--bg-surface);">
                                ${sim && sim.onPremCluster && sim.onPremCluster.nodesRequired > 0
                                    ? t("portfolio.clusterRunning", { nodes: sim.onPremCluster.nodesRequired, tier: esc(clusterTierName), util: fmtNum(sim.onPremCluster.utilizationPct, 1), cost: SimulatorCharts.fmtMoney(sim.onPremCluster.totalMonthlyDisplay, sym) })
                                    : t("portfolio.clusterDefault")}
                            </div>
                        </div>` : `
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.enterprisePlan")}</span></label>
                            <select data-field="seatPlanId">${seatOptions}</select>
                        </div>`}
                    </div>

                    ${(proc.deploymentMode === "seat" || proc.deploymentMode === "hybrid" || proc.processType === "seats") ? `
                    <div class="form-grid-2" style="margin-top:0.75rem;">
                        ${((proc.deploymentMode === "seat" || proc.deploymentMode === "hybrid") && proc.processType !== "seats") ? `
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.licensedSeats")}</span><span class="field-value">${proc.seats}</span></label>
                            <input type="range" data-field="seats" min="2" max="250" step="1" value="${proc.seats}" />
                        </div>` : ""}
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.activeAdoption")}</span><span class="field-value">${proc.activeUtilizationPct}%</span></label>
                            <input type="range" data-field="activeUtilizationPct" min="15" max="100" step="5" value="${proc.activeUtilizationPct}" />
                        </div>
                    </div>` : ""}

                    <div class="divider-label">${t("portfolio.sectionHitl")}</div>
                    <div class="form-grid-2">
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.checkedPct")}</span><span class="field-value">${proc.hitlReviewPct}%</span></label>
                            <input type="range" data-field="hitlReviewPct" min="0" max="100" step="5" value="${proc.hitlReviewPct}" />
                        </div>
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.checkTime")}</span><span class="field-value">${fmtDec(proc.hitlReviewMinutes)} ${t("portfolio.minUnit")}</span></label>
                            <input type="range" data-field="hitlReviewMinutes" min="0.5" max="90" step="0.5" value="${proc.hitlReviewMinutes}" />
                        </div>
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.manualTime")}</span><span class="field-value">${fmtDec(proc.manualMinutesPerUnit)} ${t("portfolio.minUnit")}</span></label>
                            <input type="range" data-field="manualMinutesPerUnit" min="2" max="240" step="1" value="${proc.manualMinutesPerUnit}" />
                        </div>
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.staffCost")}</span><span class="field-value">\u20ac${fmtNum(proc.hourlyWageEur)}${t("portfolio.hrUnit")}</span></label>
                            <input type="range" data-field="hourlyWageEur" min="25" max="180" step="5" value="${proc.hourlyWageEur}" />
                        </div>
                        ${(proc.processType !== "seats" && proc.deploymentMode !== "seat" && proc.deploymentMode !== "hybrid") ? `
                        <div class="field-group">
                            <label class="field-label"><span>${esc(t("portfolio.reviewStaff"))}</span><span class="field-value">${fmtNum(proc.seats)}</span></label>
                            <input type="range" data-field="seats" min="1" max="250" step="1" value="${proc.seats}" />
                        </div>` : ""}
                    </div>

                    <div class="form-grid-2" style="margin-top:0.75rem;">
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.dataSensitivity")}</span></label>
                            <select data-field="dataSensitivity">
                                <option value="low" ${proc.dataSensitivity === "low" ? "selected" : ""}>${t("sens.low")}</option>
                                <option value="medium" ${proc.dataSensitivity === "medium" ? "selected" : ""}>${t("sens.medium")}</option>
                                <option value="high" ${proc.dataSensitivity === "high" ? "selected" : ""}>${t("sens.high")}</option>
                                <option value="critical" ${proc.dataSensitivity === "critical" ? "selected" : ""}>${t("sens.critical")}</option>
                            </select>
                        </div>
                        <div class="field-group">
                            <label class="field-label"><span>${t("portfolio.itOps")}</span><span class="field-value">${SimulatorCharts.fmtMoney(proc.monthlyIntegrationOpsEur, "\u20ac")}</span></label>
                            <input type="range" data-field="monthlyIntegrationOpsEur" min="0" max="5000" step="50" value="${proc.monthlyIntegrationOpsEur}" />
                        </div>
                    </div>

                    ${techLine}
                </div>
            </div>`;
        }).join("");

        container.querySelectorAll(".process-card").forEach(card => {
            const procId = card.dataset.procId;
            const proc = state.processes.find(p => p.id === procId);

            card.querySelector('[data-action="toggle"]').addEventListener("change", e => {
                e.stopPropagation();
                proc.enabled = e.target.checked;
                state.activePreset = null;
                syncPresetButtons();
                renderAll();
            });

            card.querySelector('[data-action="expand"]').addEventListener("click", e => {
                if (e.target.matches('input[type="checkbox"]')) return;
                state.expandedProcessId = state.expandedProcessId === procId ? null : procId;
                renderAll();
            });

            card.querySelectorAll("[data-field]").forEach(input => {
                const evtName = input.type === "range" ? "input" : "change";
                input.addEventListener(evtName, e => {
                    const field = e.target.dataset.field;
                    const val = (e.target.type === "range" || e.target.type === "number")
                        ? parseFloat(e.target.value)
                        : e.target.value;
                    proc[field] = val;

                    if (field === "deploymentMode") {
                        if (val === "credits") proc.seatPlanId = "ms-copilot-studio";
                        else if (val === "hybrid") proc.seatPlanId = "claude-enterprise-hybrid";
                        else if (val === "seat") proc.seatPlanId = "ms365-copilot-ent";
                    }

                    const updatedSim = SimulatorEngine.simulatePortfolio(
                        state.processes, state.pricing, state.complexityProfiles,
                        { currency: state.currency, onPremTierId: state.onPremTierId, includeCloudInfra: state.includeCloudInfra !== false }
                    );
                    if (evtName === "input") {
                        const lblVal = e.target.closest(".field-group").querySelector(".field-value");
                        if (lblVal) {
                            if (field === "hourlyWageEur") lblVal.textContent = `\u20ac${fmtNum(val)}${t("portfolio.hrUnit")}`;
                            else if (field === "monthlyIntegrationOpsEur") lblVal.textContent = SimulatorCharts.fmtMoney(val, "\u20ac");
                            else if (field === "hitlReviewPct" || field === "activeUtilizationPct") lblVal.textContent = `${val}%`;
                            else if (field === "hitlReviewMinutes" || field === "manualMinutesPerUnit") lblVal.textContent = `${fmtDec(val)} ${t("portfolio.minUnit")}`;
                            else lblVal.textContent = fmtNum(val);
                        }
                        const updatedMap = {};
                        updatedSim.processes.forEach(r => { updatedMap[r.id] = r; });
                        const tn = (updatedSim.onPremCluster && updatedSim.onPremCluster.tier)
                            ? (window.SimulatorI18n ? window.SimulatorI18n.tierLabel(updatedSim.onPremCluster.tier) : updatedSim.onPremCluster.tier.name)
                            : "";

                        container.querySelectorAll(".process-card").forEach(otherCard => {
                            const oId = otherCard.dataset.procId;
                            const oProc = state.processes.find(p => p.id === oId);
                            const oRes = updatedMap[oId];
                            if (!oProc || !oRes) return;

                            const pillEl = otherCard.querySelector(".process-cost-pill");
                            if (pillEl) {
                                pillEl.textContent = `${SimulatorCharts.fmtMoney(oRes.totalAiScenario, updatedSim.symbol)}${perMo}`;
                            }
                            const metaEl = otherCard.querySelector(".process-meta-line");
                            if (metaEl) {
                                const unit = window.SimulatorI18n ? window.SimulatorI18n.procField(oProc, "unitLabel") : oProc.unitLabel;
                                metaEl.textContent = `${fmtNum(oProc.volume)} ${unit} \u00b7 ${t(`mode.${oProc.deploymentMode}`)} \u00b7 AI ${SimulatorCharts.fmtMoney(oRes.llmCost ?? oRes.aiCost, updatedSim.symbol)}${oRes.cloudInfraCost > 0.5 ? ` + ${t("portfolio.stackShort")} ${SimulatorCharts.fmtMoney(oRes.cloudInfraCost, updatedSim.symbol)}` : ""} \u00b7 HITL ${SimulatorCharts.fmtMoney(oRes.hitlCost, updatedSim.symbol)} \u00b7 Ops ${SimulatorCharts.fmtMoney(oRes.opsCost, updatedSim.symbol)}`;
                            }
                            const techEl = otherCard.querySelector(".tech-disclosure");
                            if (techEl) {
                                techEl.innerHTML = buildTechDisclosureInnerHtml(oRes, updatedSim.symbol);
                            }
                            const opBox = otherCard.querySelector("[data-onprem-status]");
                            if (opBox && updatedSim.onPremCluster && updatedSim.onPremCluster.nodesRequired > 0) {
                                opBox.innerHTML = t("portfolio.clusterRunning", { nodes: updatedSim.onPremCluster.nodesRequired, tier: esc(tn), util: fmtNum(updatedSim.onPremCluster.utilizationPct, 1), cost: SimulatorCharts.fmtMoney(updatedSim.onPremCluster.totalMonthlyDisplay, updatedSim.symbol) });
                            }
                        });
                        renderDashboard(updatedSim);
                    } else {
                        renderAll();
                    }
                });
            });
        });
    }

    function renderDashboard(sim) {
        const tv = sim.totals;
        const sym = sim.symbol;
        const fmt = v => SimulatorCharts.fmtMoney(v, sym);
        const perMo = t("portfolio.perMo");

        document.getElementById("kpiTcoValue").textContent = `${fmt(tv.totalAiScenario)}${perMo}`;
        const savingsPositive = tv.netSavings >= 0;
        const savingsBadge = document.getElementById("kpiTcoBadge");
        savingsBadge.className = `badge ${savingsPositive ? "badge-good" : "badge-bad"}`;
        savingsBadge.textContent = savingsPositive
            ? t("kpi.savesVsBase", { amount: fmt(tv.netSavings) })
            : t("kpi.costsMore", { amount: fmt(Math.abs(tv.netSavings)) });
        const cfQuick = window.SimulatorCashFlow ? window.SimulatorCashFlow.calculate(sim, state) : null;
        const paybackText = cfQuick ? t("kpi.paybackInline", { label: cfQuick.paybackLabel }) : "";
        const clusterText = (sim.onPremCluster && sim.onPremCluster.nodesRequired > 0)
            ? t("kpi.clusterInline", { nodes: sim.onPremCluster.nodesRequired, util: fmtNum(sim.onPremCluster.utilizationPct, 1) })
            : "";
        const aiLabel = tv.cloudInfraCost > 0.5
            ? `${fmt(tv.llmCost)} + ${t("portfolio.stackShort")} ${fmt(tv.cloudInfraCost)}`
            : fmt(tv.aiCost);
        document.getElementById("kpiTcoSub").textContent = t("kpi.tcoSub", {
            annual: fmt(tv.totalAiScenario * 12),
            ai: aiLabel,
            hitl: fmt(tv.hitlCost),
            ops: fmt(tv.opsCost),
            payback: paybackText,
            cluster: clusterText
        });

        document.getElementById("kpiEnergyValue").textContent = `${fmtNum(tv.energyKwh.mid)} kWh`;
        document.getElementById("kpiEnergyBadge").textContent = t("kpi.co2PerMo", { co2: fmtNum(tv.co2Kg.mid, 1) });
        document.getElementById("kpiEnergySub").textContent = t("kpi.energySub", {
            low: fmtNum(tv.energyKwh.low),
            high: fmtNum(tv.energyKwh.high),
            co2Low: fmtNum(tv.co2Kg.low, 1),
            co2High: fmtNum(tv.co2Kg.high, 1),
            homes: fmtNum(tv.energyKwh.mid / 290, 1)
        });

        document.getElementById("kpiDataValue").textContent = `${tv.dataControlScore} / 100`;
        const dataBadge = document.getElementById("kpiDataBadge");
        if (tv.dataControlScore >= 85) {
            dataBadge.className = "badge badge-good";
            dataBadge.textContent = t("kpi.highSov");
        } else if (tv.dataControlScore >= 70) {
            dataBadge.className = "badge badge-info";
            dataBadge.textContent = t("kpi.managedCloud");
        } else {
            dataBadge.className = "badge badge-warn";
            dataBadge.textContent = t("kpi.govReview");
        }
        const dataSubParts = [];
        if (tv.euAiActCount > 0) dataSubParts.push(t("kpi.euAiActSub", { count: tv.euAiActCount }));
        if (tv.nonZdrCount > 0) dataSubParts.push(t("kpi.nonZdrSub", { count: tv.nonZdrCount }));
        document.getElementById("kpiDataSub").textContent = dataSubParts.length > 0
            ? dataSubParts.join(" ")
            : t("kpi.zeroRetentionSub");

        document.getElementById("kpiHumanValue").textContent = `${tv.fteFreed >= 0 ? "+" : ""}${fmtNum(tv.fteFreed, 1)} FTE`;
        const humanBadge = document.getElementById("kpiHumanBadge");
        if (tv.highFatigueCount > 0) {
            humanBadge.className = "badge badge-warn";
            humanBadge.textContent = t("kpi.reviewFlags", { count: tv.highFatigueCount });
        } else {
            humanBadge.className = "badge badge-good";
            humanBadge.textContent = t("kpi.balancedOversight");
        }
        document.getElementById("kpiHumanSub").textContent = t("kpi.humanSub", {
            freed: fmtNum(tv.netHoursFreed),
            hitl: fmtNum(tv.hitlHours)
        });

        SimulatorCharts.renderBaselineVsAiChart(document.getElementById("chartBaselineVsAi"), sim);
        SimulatorCharts.renderDepartmentChart(document.getElementById("chartDepartments"), sim);
        renderInsights(sim);
    }

    function renderInsights(sim) {
        const list = document.getElementById("executiveInsights");
        const tv = sim.totals;
        const sym = sim.symbol;
        const fmt = v => SimulatorCharts.fmtMoney(v, sym);
        const insights = [];

        if (sim.activeCount === 0) {
            list.innerHTML = `<div class="insight-item">${t("insights.empty")}</div>`;
            return;
        }

        const nonAiShare = tv.totalAiScenario > 0 ? ((tv.hitlCost + tv.opsCost) / tv.totalAiScenario) * 100 : 0;
        if (nonAiShare >= 65) {
            insights.push({
                tone: "warn",
                text: t("insights.hiddenCost", { pct: Math.round(nonAiShare), hitl: fmt(tv.hitlCost), ops: fmt(tv.opsCost), ai: fmt(tv.aiCost) })
            });
        }

        if (tv.cloudInfraCost > 200) {
            const cb = tv.cloudInfraBreakdown || { ragDb: 0, ocr: 0, hosting: 0, guardrails: 0 };
            insights.push({
                tone: "warn",
                text: t("insights.cloudInfra", {
                    monthly: fmt(tv.cloudInfraCost),
                    yearly: fmt(tv.cloudInfraCost * 12),
                    rag: fmt(cb.ragDb),
                    ocr: fmt(cb.ocr),
                    host: fmt(cb.hosting),
                    guard: fmt(cb.guardrails)
                })
            });
        }

        const overageDepts = sim.processes.filter(p => p.seatOverageCost > 0.5);
        if (overageDepts.length > 0) {
            insights.push({
                tone: "warn",
                text: t("insights.seatOverage", {
                    monthly: fmt(tv.seatOverageCost),
                    depts: overageDepts.map(d => `${esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department)} (+${fmt(d.seatOverageCost)})`).join(", ")
                })
            });
        }

        const longCtxDepts = sim.processes.filter(p => p.longContextTriggered);
        if (longCtxDepts.length > 0) {
            insights.push({
                tone: "warn",
                text: t("insights.longContext", {
                    depts: longCtxDepts.map(d => esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department)).join(", ")
                })
            });
        }

        const nonZdrDepts = sim.processes.filter(p => p.zeroDataRetention === false);
        if (nonZdrDepts.length > 0) {
            insights.push({
                tone: "warn",
                text: t("insights.noZdr", {
                    depts: nonZdrDepts.map(d => {
                        const dn = esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department);
                        return d.activeModelName ? `${dn} (${esc(d.activeModelName)})` : dn;
                    }).join(", ")
                })
            });
        }

        if (tv.shelfwareCost > 250) {
            insights.push({
                tone: "warn",
                text: t("insights.shelfware", { monthly: fmt(tv.shelfwareCost), yearly: fmt(tv.shelfwareCost * 12) })
            });
        }

        if (sim.onPremCluster.nodesRequired > 0) {
            const c = sim.onPremCluster;
            const cTier = window.SimulatorI18n ? window.SimulatorI18n.tierLabel(c.tier) : c.tier.name;
            insights.push({
                tone: "good",
                text: t("insights.onPremSizing", { nodes: c.nodesRequired, tier: esc(cTier), util: fmtNum(c.utilizationPct, 1), cost: fmt(c.totalMonthlyDisplay), elec: fmt(c.monthlyElectricityDisplay) })
            });
        }

        const boundIssues = sim.processes.filter(p => p.seatBoundIssue);
        if (boundIssues.length > 0) {
            insights.push({
                tone: "warn",
                text: t("insights.seatBounds", {
                    details: boundIssues.map(d => {
                        const dn = esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department);
                        const b = d.seatBoundIssue;
                        const cond = b.type === "min" ? `< ${b.limit}` : `> ${b.limit}`;
                        return `${dn} (${esc(b.planName)}: ${b.actual} ${cond})`;
                    }).join(", ")
                })
            });
        }

        const losingDepts = sim.processes.filter(p => p.netSavings < 0);
        if (losingDepts.length > 0) {
            insights.push({
                tone: "bad",
                text: t("insights.notWorth", { depts: losingDepts.map(d => esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department)).join(", ") })
            });
        }

        const fatigueDepts = sim.processes.filter(p => p.fatigueRisk === "High" || p.fatigueRisk === "Oversight Gap");
        if (fatigueDepts.length > 0) {
            insights.push({
                tone: "warn",
                text: t("insights.fatigue", { depts: fatigueDepts.map(d => `${esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department)} (${esc(t(`fatigue.${d.fatigueRisk}`))})`).join(", ") })
            });
        }

        if (insights.length === 0) {
            insights.push({
                tone: "good",
                text: t("insights.healthy", { savings: fmt(tv.netSavings) })
            });
        }

        list.innerHTML = insights.map(i => `<div class="insight-item ${i.tone}">${i.text}</div>`).join("");
    }

    function renderMethodologyTab(sim) {
        const g = state.pricing.global;
        const gridPreset = state.pricing.gridPresets.find(x => x.id === state.gridPresetId);
        const gridName = (gridPreset && window.SimulatorI18n) ? window.SimulatorI18n.gridLabel(gridPreset) : g.gridRegionName;
        const activeTier = state.pricing.onPremiseTiers.find(x => x.id === state.onPremTierId) || state.pricing.onPremiseTiers[0];
        const tierMaint = activeTier ? activeTier.annualMaintenancePct : 5;
        const tierDeprMo = activeTier ? (activeTier.depreciationYears * 12) : 48;
        const tierPue = (activeTier && typeof activeTier.pue === "number" && activeTier.pue > 0) ? activeTier.pue : g.onPremPue;

        document.getElementById("methodologySummary").innerHTML = `
            <div class="card">
                <div class="card-header">
                    <div>
                        <h3 class="card-title">${t("meth.card1Title")}</h3>
                        <p class="card-subtitle"><span class="badge badge-good">${t("meth.card1Badge")}</span></p>
                    </div>
                </div>
                <div class="formula-box">
Monthly TCO = LLM/Seats/Cluster + Cloud Platform Stack (Cloud-Only) + HITL Review + IT Ops<br><br>
Cloud API = (UncachedIn \u00d7 In + CacheWriteIn \u00d7 In\u00d7${g.promptCacheWriteMultiplier ?? 1.25} + CachedReadIn \u00d7 Cache + Out \u00d7 OutRate) \u00d7 LongCtx \u00d7 EU<br>
Per-Seat = (Seats \u00d7 SeatFee) + Max(0, TokensM − ActiveSeats\u00d7CapM) \u00d7 OverageRate<br>
Cloud Platform Stack (API/Credits/Hybrid) = Managed RAG Vector DB + OCR/Parsing + Cloud Hosting/PrivateLink + Guardrails/Audit (€0 for Local)<br>
On-Prem = (CapEx / ${tierDeprMo}mo) + (${tierMaint}% Maint/12) + (Avg_kW \u00d7 730h \u00d7 PUE ${tierPue} \u00d7 \u20ac/kWh) + Colo + MLOps_FTE
                </div>
                <p style="font-size:0.8rem;color:var(--text-secondary);margin-top:0.7rem;">
                    ${t("meth.card1Note", { fx: fmtNum(g.usdToEurRate, 4), cache: fmtNum(g.promptCacheHitRatioPct), eu: fmtNum(g.euRegionalApiSurchargePct) })}
                </p>
            </div>

            <div class="card">
                <div class="card-header">
                    <div>
                        <h3 class="card-title">${t("meth.card2Title")}</h3>
                        <p class="card-subtitle"><span class="badge badge-warn">${t("meth.card2Badge")}</span></p>
                    </div>
                </div>
                <div class="formula-box">
Cloud API kWh = (TotalTokens / 1,000) \u00d7 Model_Wh_per_1kTok \u00d7 Cloud_PUE (${g.cloudPue}) / 1,000<br>
Per-Seat kWh = ActiveSeats \u00d7 Wh_per_User_Mo \u00d7 Cloud_PUE (${g.cloudPue}) / 1,000<br>
On-Prem kWh = Nodes \u00d7 (Idle_kW + (Peak - Idle) \u00d7 Utilization%) \u00d7 730h \u00d7 Tier_PUE (${tierPue})<br>
Carbon (kg CO2e) = kWh \u00d7 GridIntensity (${g.gridCarbonGCo2PerKwh} gCO2e/kWh) / 1,000
                </div>
                <p style="font-size:0.8rem;color:var(--text-secondary);margin-top:0.7rem;">
                    ${t("meth.card2Note")}
                </p>
            </div>

            <div class="card">
                <div class="card-header">
                    <div>
                        <h3 class="card-title">${t("meth.card3Title")}</h3>
                        <p class="card-subtitle"><span class="badge badge-info">${t("meth.card3Badge")}</span></p>
                    </div>
                </div>
                <ul class="source-list">
                    ${state.pricing.meta.sources.map(s => {
                        const escaped = String(s)
                            .replace(/&/g, "&amp;")
                            .replace(/</g, "&lt;")
                            .replace(/>/g, "&gt;");
                        const linked = escaped.replace(
                            /(https?:\/\/[^\s&<]+)/g,
                            '<a href="$1" target="_blank" rel="noopener">$1</a>'
                        );
                        return `<li>${linked}</li>`;
                    }).join("")}
                </ul>
            </div>

            <div class="card">
                <div class="card-header">
                    <div>
                        <h3 class="card-title">${t("meth.card4Title")}</h3>
                        <p class="card-subtitle"><span class="badge badge-info">${t("meth.card4Badge")}</span></p>
                    </div>
                </div>
                <div class="formula-box">
${t("meth.tActiveDepts", { n: sim.activeCount })}<br>
${t("meth.tVolume", { m: fmtNum(sim.totals.totalTokensMillions, 1) })}<br>
${t("meth.tBaseHrs", { h: fmtNum(sim.totals.baselineHours) })}<br>
${t("meth.tHitlHrs", { h: fmtNum(sim.totals.hitlHours) })}<br>
${t("meth.tGrid", { grid: esc(gridName) })}
                </div>
            </div>
        `;
    }

    let activeSettingsTab = "global";

    function switchSettingsTab(tabId) {
        activeSettingsTab = tabId || "global";
        const body = document.getElementById("settingsDrawerBody");
        if (!body) return;
        body.querySelectorAll("[data-settings-tab]").forEach(btn => {
            const isAct = btn.dataset.settingsTab === activeSettingsTab;
            btn.classList.toggle("active", isAct);
            btn.setAttribute("aria-selected", isAct ? "true" : "false");
        });
        body.querySelectorAll("[data-settings-panel]").forEach(panel => {
            panel.classList.toggle("active", panel.dataset.settingsPanel === activeSettingsTab);
        });
        const scroller = body.querySelector(".settings-panels");
        if (scroller) scroller.scrollTop = 0;
    }

    function openSettingsDrawer(initialTab) {
        if (typeof initialTab === "string" && initialTab) {
            activeSettingsTab = initialTab;
        }
        const body = document.getElementById("settingsDrawerBody");
        const g = state.pricing.global;

        body.classList.add("drawer-body-tabbed");
        body.innerHTML = `
            <div class="settings-tabs" role="tablist">
                <button type="button" role="tab" class="settings-tab-btn" data-settings-tab="global">${esc(t("set.tabGlobal"))}</button>
                <button type="button" role="tab" class="settings-tab-btn" data-settings-tab="api">${esc(t("set.tabApi"))}</button>
                <button type="button" role="tab" class="settings-tab-btn" data-settings-tab="seats">${esc(t("set.tabSeats"))}</button>
                <button type="button" role="tab" class="settings-tab-btn" data-settings-tab="cloudinfra">${esc(t("set.tabCloudInfra"))}</button>
                <button type="button" role="tab" class="settings-tab-btn" data-settings-tab="onprem">${esc(t("set.tabOnPrem"))}</button>
            </div>

            <div class="settings-panels">
                <div class="settings-tab-panel" data-settings-panel="global" role="tabpanel">
                    <h4 class="settings-panel-title">${esc(t("set.globalTitle"))}</h4>
                    <div class="form-grid-2">
                        <div class="field-group">
                            <label class="field-label" for="cfgUsdEur">${esc(t("set.fx"))}</label>
                            <input type="number" step="0.005" id="cfgUsdEur" value="${g.usdToEurRate}" />
                        </div>
                        <div class="field-group">
                            <label class="field-label" for="cfgElec">${esc(t("set.elec"))}</label>
                            <input type="number" step="0.01" id="cfgElec" value="${g.electricityEurPerKwh}" />
                        </div>
                        <div class="field-group">
                            <label class="field-label" for="cfgCarbon">${esc(t("set.carbon"))}</label>
                            <input type="number" step="5" id="cfgCarbon" value="${g.gridCarbonGCo2PerKwh}" />
                        </div>
                        <div class="field-group">
                            <label class="field-label" for="cfgCache">${esc(t("set.cache"))}</label>
                            <input type="number" step="5" min="0" max="90" id="cfgCache" value="${g.promptCacheHitRatioPct}" />
                        </div>
                        <div class="field-group">
                            <label class="field-label" for="cfgCacheWrite">${esc(t("set.cacheWrite"))}</label>
                            <input type="number" step="5" min="0" max="50" id="cfgCacheWrite" value="${g.promptCacheWriteRatioPct ?? 10}" />
                        </div>
                        <div class="field-group">
                            <label class="field-label" for="cfgCacheWriteMult">${esc(t("set.cacheWriteMult"))}</label>
                            <input type="number" step="0.05" min="1" max="3" id="cfgCacheWriteMult" value="${g.promptCacheWriteMultiplier ?? 1.25}" />
                        </div>
                    </div>
                    <p class="settings-panel-note">${esc(t("set.globalNote"))}</p>
                </div>

                <div class="settings-tab-panel" data-settings-panel="api" role="tabpanel">
                    <h4 class="settings-panel-title">${esc(t("set.apiTitle"))}</h4>
                    <div class="table-wrap"><table class="settings-table">
                        <thead>
                            <tr><th>${esc(t("set.colModel"))}</th><th style="width:95px;">${esc(t("set.colInputUsd"))}</th><th style="width:95px;">${esc(t("set.colOutputUsd"))}</th><th style="width:95px;">${esc(t("set.colCachedUsd"))}</th></tr>
                        </thead>
                        <tbody>
                            ${state.pricing.apiModels.map((m, idx) => `
                            <tr>
                                <td><strong>${esc(m.provider)}</strong> ${esc(m.name)}</td>
                                <td><input type="number" step="0.05" min="0" data-api-idx="${idx}" data-api-field="inputPer1MUsd" value="${m.inputPer1MUsd}" /></td>
                                <td><input type="number" step="0.05" min="0" data-api-idx="${idx}" data-api-field="outputPer1MUsd" value="${m.outputPer1MUsd}" /></td>
                                <td><input type="number" step="0.005" min="0" data-api-idx="${idx}" data-api-field="cachedInputPer1MUsd" value="${m.cachedInputPer1MUsd}" /></td>
                            </tr>`).join("")}
                        </tbody>
                    </table></div>
                </div>

                <div class="settings-tab-panel" data-settings-panel="seats" role="tabpanel">
                    <h4 class="settings-panel-title">${esc(t("set.seatTitle"))}</h4>
                    <div class="table-wrap"><table class="settings-table">
                        <thead>
                            <tr><th>${esc(t("set.colPlan"))}</th><th style="width:92px;">${esc(t("set.colUsdMo"))}</th><th style="width:92px;">${esc(t("set.seatCapCol"))}</th><th style="width:92px;">${esc(t("set.seatOverageCol"))}</th></tr>
                        </thead>
                        <tbody>
                            ${state.pricing.seatPlans.map((s, idx) => {
                                const fld = s.billingModel === "credits" ? "packPriceUsd" : "pricePerSeatUsd";
                                const isSeat = s.billingModel === "seat";
                                return `
                                <tr>
                                    <td><strong>${esc(s.provider)}</strong> ${esc(s.name)}</td>
                                    <td><input type="number" step="1" min="0" data-seat-idx="${idx}" data-seat-field="${fld}" value="${s[fld]}" /></td>
                                    <td>${isSeat ? `<input type="number" step="0.5" min="0" data-seat-idx="${idx}" data-seat-field="includedTokensPerActiveSeatM" value="${s.includedTokensPerActiveSeatM ?? 0}" />` : `<span style="color:var(--text-muted);font-size:0.75rem;">—</span>`}</td>
                                    <td>${isSeat ? `<input type="number" step="0.5" min="0" data-seat-idx="${idx}" data-seat-field="overageUsdPer1MTokens" value="${s.overageUsdPer1MTokens ?? 5}" />` : `<span style="color:var(--text-muted);font-size:0.75rem;">—</span>`}</td>
                                </tr>`;
                            }).join("")}
                        </tbody>
                    </table></div>
                </div>

                <div class="settings-tab-panel" data-settings-panel="cloudinfra" role="tabpanel">
                    <h4 class="settings-panel-title">${esc(t("set.cloudInfraTitle"))}</h4>
                    <div class="table-wrap"><table class="settings-table">
                        <thead>
                            <tr><th>${esc(t("set.cloudInfraComp"))}</th><th style="width:100px;">${esc(t("set.colRagDb"))}</th><th style="width:100px;">${esc(t("set.colOcr"))}</th><th style="width:100px;">${esc(t("set.colHost"))}</th></tr>
                        </thead>
                        <tbody>
                            ${["simple", "standard", "complex", "agentic"].map(ck => {
                                const ci = state.pricing.cloudInfra || {};
                                const ragV = (ci.ragDbBaseEur && ci.ragDbBaseEur[ck]) ?? 0;
                                const ocrV = (ci.ocrEurPer1kRuns && ci.ocrEurPer1kRuns[ck]) ?? 0;
                                const hostV = (ci.hostingNetworkBaseEur && ci.hostingNetworkBaseEur[ck]) ?? 0;
                                return `
                                <tr>
                                    <td><strong>${esc(window.SimulatorI18n && window.SimulatorI18n.hasKey(`compShort.${ck}`) ? t(`compShort.${ck}`) : (ck.charAt(0).toUpperCase() + ck.slice(1)))}</strong></td>
                                    <td><input type="number" step="10" min="0" data-ci-group="ragDbBaseEur" data-ci-key="${ck}" value="${ragV}" /></td>
                                    <td><input type="number" step="1" min="0" data-ci-group="ocrEurPer1kRuns" data-ci-key="${ck}" value="${ocrV}" /></td>
                                    <td><input type="number" step="10" min="0" data-ci-group="hostingNetworkBaseEur" data-ci-key="${ck}" value="${hostV}" /></td>
                                </tr>`;
                            }).join("")}
                        </tbody>
                    </table></div>
                </div>

                <div class="settings-tab-panel" data-settings-panel="onprem" role="tabpanel">
                    <h4 class="settings-panel-title">${esc(t("set.onPremTitle"))}</h4>
                    <div class="table-wrap"><table class="settings-table">
                        <thead>
                            <tr><th>${esc(t("rep.colHardware"))}</th><th style="width:115px;">${esc(t("set.colCapex"))}</th><th style="width:95px;">${esc(t("set.colMlopsFte"))}</th></tr>
                        </thead>
                        <tbody>
                            ${state.pricing.onPremiseTiers.map((tr, idx) => `
                            <tr>
                                <td>${esc(window.SimulatorI18n ? window.SimulatorI18n.tierLabel(tr) : tr.name)}</td>
                                <td><input type="number" step="1000" min="0" data-op-idx="${idx}" data-op-field="capexEur" value="${tr.capexEur}" /></td>
                                <td><input type="number" step="0.025" min="0" data-op-idx="${idx}" data-op-field="mlopsFteRequired" value="${tr.mlopsFteRequired}" /></td>
                            </tr>`).join("")}
                        </tbody>
                    </table></div>
                </div>
            </div>
        `;

        body.querySelectorAll("[data-settings-tab]").forEach(btn => {
            btn.addEventListener("click", () => switchSettingsTab(btn.dataset.settingsTab));
        });
        switchSettingsTab(activeSettingsTab);

        if (typeof window.__requestTiegEmbedViewport === "function") {
            window.__requestTiegEmbedViewport();
        }
        document.getElementById("settingsBackdrop").classList.add("open");
    }

    function closeSettingsDrawer() {
        document.getElementById("settingsBackdrop").classList.remove("open");
    }

    function saveSettingsFromDrawer() {
        const g = state.pricing.global;
        g.usdToEurRate = parsePos(document.getElementById("cfgUsdEur").value, g.usdToEurRate);
        g.electricityEurPerKwh = parseNonNeg(document.getElementById("cfgElec").value, g.electricityEurPerKwh);
        g.gridCarbonGCo2PerKwh = parseNonNeg(document.getElementById("cfgCarbon").value, g.gridCarbonGCo2PerKwh);
        g.promptCacheHitRatioPct = Math.min(95, parseNonNeg(document.getElementById("cfgCache").value, g.promptCacheHitRatioPct));
        const cwEl = document.getElementById("cfgCacheWrite");
        const cwmEl = document.getElementById("cfgCacheWriteMult");
        if (cwEl) g.promptCacheWriteRatioPct = Math.min(50, parseNonNeg(cwEl.value, g.promptCacheWriteRatioPct ?? 10));
        if (cwmEl) g.promptCacheWriteMultiplier = Math.max(1, parsePos(cwmEl.value, g.promptCacheWriteMultiplier ?? 1.25));

        document.querySelectorAll("[data-api-idx]").forEach(inp => {
            const m = state.pricing.apiModels[parseInt(inp.dataset.apiIdx, 10)];
            m[inp.dataset.apiField] = parseNonNeg(inp.value, m[inp.dataset.apiField]);
        });

        document.querySelectorAll("[data-seat-idx]").forEach(inp => {
            const s = state.pricing.seatPlans[parseInt(inp.dataset.seatIdx, 10)];
            s[inp.dataset.seatField] = parseNonNeg(inp.value, s[inp.dataset.seatField]);
        });

        document.querySelectorAll("[data-op-idx]").forEach(inp => {
            const tr = state.pricing.onPremiseTiers[parseInt(inp.dataset.opIdx, 10)];
            tr[inp.dataset.opField] = parseNonNeg(inp.value, tr[inp.dataset.opField]);
        });

        document.querySelectorAll("[data-ci-group]").forEach(inp => {
            if (!state.pricing.cloudInfra) state.pricing.cloudInfra = {};
            const grp = inp.dataset.ciGroup;
            const key = inp.dataset.ciKey;
            if (!state.pricing.cloudInfra[grp]) state.pricing.cloudInfra[grp] = {};
            state.pricing.cloudInfra[grp][key] = parseNonNeg(inp.value, state.pricing.cloudInfra[grp][key] || 0);
        });

        localStorage.setItem(STORAGE_KEY_PRICING, JSON.stringify(state.pricing));
        closeSettingsDrawer();
        renderAll();
        showToast(t("toast.pricingSaved"));
    }

    function resetPricingToDefaults() {
        state.pricing = structuredClone(state.defaultPricing);
        localStorage.removeItem(STORAGE_KEY_PRICING);
        populateEnterpriseStrip();
        openSettingsDrawer();
        renderAll();
        showToast(t("toast.pricingReset"));
    }

    function exportPricingJson() {
        downloadJson(state.pricing, "pricing.json");
        showToast(t("toast.pricingExported"));
    }

    function importPricingJson(e) {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const parsed = JSON.parse(reader.result);
                if (!parsed.global || !parsed.apiModels) throw new Error("Invalid schema");
                state.pricing = SimulatorEngine.migratePricingSchema(parsed, state.defaultPricing);
                localStorage.setItem(STORAGE_KEY_PRICING, JSON.stringify(state.pricing));
                populateEnterpriseStrip();
                openSettingsDrawer();
                renderAll();
                showToast(t("toast.pricingImported"));
            } catch {
                showToast(t("toast.pricingInvalid"));
            }
        };
        reader.readAsText(file);
        e.target.value = "";
    }

    function exportScenarioReport() {
        const sim = SimulatorEngine.simulatePortfolio(
            state.processes, state.pricing, state.complexityProfiles,
            { currency: state.currency, onPremTierId: state.onPremTierId, includeCloudInfra: state.includeCloudInfra !== false }
        );

        const safeSlug = (state.scenarioTitle || "ai-enterprise-scenario")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 48) || "ai-enterprise-scenario";

        downloadJson({
            schemaVersion: "3.2",
            exportedAt: new Date().toISOString(),
            language: window.SimulatorI18n ? window.SimulatorI18n.getLanguage() : "en",
            scenarioTitle: state.scenarioTitle,
            scenarioPreparedBy: state.scenarioPreparedBy,
            scenarioNotes: state.scenarioNotes,
            currency: state.currency,
            gridPresetId: state.gridPresetId,
            onPremTierId: state.onPremTierId,
            includeCloudInfra: state.includeCloudInfra !== false,
            showTechMath: state.showTechMath,
            cashFlow: state.cashFlow,
            pricingOverrides: state.pricing,
            processes: state.processes,
            departments: state.processes.filter(p => p.enabled),
            totals: sim.totals
        }, `${safeSlug}.json`);
        showToast(t("toast.scenarioExported"));
    }

    function loadScenarioJson(e) {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = () => {
            try {
                const parsed = JSON.parse(reader.result);
                const hasV2Procs = Array.isArray(parsed.processes) && parsed.processes.length > 0;
                const hasV1Depts = Array.isArray(parsed.departments);

                if (!hasV2Procs && !hasV1Depts) {
                    throw new Error("Unrecognized scenario file format.");
                }

                if (typeof parsed.scenarioTitle === "string") state.scenarioTitle = parsed.scenarioTitle;
                if (typeof parsed.scenarioPreparedBy === "string") state.scenarioPreparedBy = parsed.scenarioPreparedBy;
                if (typeof parsed.scenarioNotes === "string") state.scenarioNotes = parsed.scenarioNotes;

                if (parsed.pricingOverrides && parsed.pricingOverrides.global && Array.isArray(parsed.pricingOverrides.apiModels)) {
                    state.pricing = SimulatorEngine.migratePricingSchema(parsed.pricingOverrides, state.defaultPricing);
                    localStorage.setItem(STORAGE_KEY_PRICING, JSON.stringify(state.pricing));
                }

                if (parsed.currency === "EUR" || parsed.currency === "USD") {
                    state.currency = parsed.currency;
                }
                if (typeof parsed.onPremTierId === "string" && state.pricing.onPremiseTiers.some(tr => tr.id === parsed.onPremTierId)) {
                    state.onPremTierId = parsed.onPremTierId;
                }
                if (typeof parsed.gridPresetId === "string" && state.pricing.gridPresets.some(g => g.id === parsed.gridPresetId)) {
                    state.gridPresetId = parsed.gridPresetId;
                    const preset = state.pricing.gridPresets.find(g => g.id === parsed.gridPresetId);
                    if (preset && !parsed.pricingOverrides) {
                        state.pricing.global.gridCarbonGCo2PerKwh = preset.carbon;
                        state.pricing.global.electricityEurPerKwh = preset.electricityEur;
                        state.pricing.global.gridRegionName = preset.label;
                    }
                }
                if (typeof parsed.includeCloudInfra === "boolean") {
                    state.includeCloudInfra = parsed.includeCloudInfra;
                }
                if (typeof parsed.showTechMath === "boolean") {
                    state.showTechMath = parsed.showTechMath;
                }

                if (parsed.cashFlow && typeof parsed.cashFlow === "object") {
                    state.cashFlow = Object.assign(
                        {},
                        window.SimulatorCashFlow ? window.SimulatorCashFlow.DEFAULT_SETTINGS : state.cashFlow,
                        parsed.cashFlow
                    );
                }

                state.processes = SimulatorEngine.normalizeScenarioProcesses(parsed, state.pricing, state.defaultTemplates);

                const firstEnabled = state.processes.find(p => p.enabled);
                state.expandedProcessId = firstEnabled ? firstEnabled.id : (state.processes[0] ? state.processes[0].id : null);

                state.activePreset = null;
                populateEnterpriseStrip();
                renderAll();

                const activeCount = state.processes.filter(p => p.enabled).length;
                showToast(t("toast.scenarioLoaded", { title: state.scenarioTitle, count: activeCount }));
            } catch {
                showToast(t("toast.scenarioInvalid"));
            }
        };
        reader.readAsText(file);
        e.target.value = "";
    }

    function downloadJson(obj, filename) {
        const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    let toastTimer = null;
    function showToast(msg) {
        const el = document.getElementById("toast");
        el.textContent = msg;
        el.classList.add("show");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove("show"), 3400);
    }

    window.SimulatorApp = {
        getState: () => state,
        getPresets: () => structuredClone(COMPANY_PRESETS),
        switchLanguage
    };

    document.addEventListener("DOMContentLoaded", init);
})();
