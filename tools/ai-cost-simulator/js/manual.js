/**
 * AI True-Cost Simulator -- Fully Localized On-Screen & Printable User Manual (v3.2.4)
 * Renders all 11 sections natively across all 9 built-in languages (EN, NL, FR, DE, ES,
 * PT-BR, ZH-CN, JA, AR) plus any user-added language pack from external JSON files
 * (wwwroot/i18n/manual-{lang}.json + offline fallback-manual.js), ensuring both
 * screen view and Print / Save as PDF match the active language 100%.
 */

window.SimulatorManual = (function () {
    "use strict";

    const packCache = {};

    const DEFAULT_FORMULAS = [
        "1. Human Baseline (€/mo) = (MonthlyRuns × ManualMinutes / 60) × HourlyWageEur",
        "2. HITL Review Labor (€/mo) = (MonthlyRuns × ReviewPct × ReviewMinutes / 60) × HourlyWageEur",
        "3. Cloud API (€/mo) = ((UncachedInM×In + CacheWriteInM×In×{cwMult} + CachedReadInM×Cache + OutM×Out) × LongCtx × EU) × FX",
        "4. Per-Seat SaaS (€/mo) = ((Seats × SeatFee) + Max(0, TokensM − ActiveSeats×CapM) × OverageRate) × FX",
        "5. Cloud Platform Stack (Cloud-Only, €0 Local) = Managed RAG Vector DB/Embeddings + Document OCR + Cloud Hosting/PrivateLink + Guardrails/Audit",
        "6. On-Premise Cluster (€/mo) = Nodes × (CapEx/48 + CapEx×Maint%/12 + Colo) + (Avg_kW × 730h × TierPUE × €/kWh) + MLOps_FTE",
        "7. Monthly Out-of-Pocket Cash = LLM/Seats/Cluster + Cloud Platform Stack + IT Ops (plus Month-0 Setup + Training + optional GPU CapEx)",
        "8. Monthly Realized Net Value = ((Human Baseline − HITL Labor) × Ramp% × Realization%) − Monthly Out-of-Pocket Cash",
        "9. Carbon Footprint (kg CO2e/mo) = Total_kWh × GridCarbon_gCO2_per_kWh / 1,000"
    ];

    const REF_LINKS_1 = [
        [
            { href: "https://aistudio.google.com/docs/pricing", text: "aistudio.google.com/docs/pricing" },
            { href: "https://cloud.google.com/model-garden/pricing", text: "cloud.google.com/model-garden/pricing" }
        ],
        [
            { href: "https://platform.claude.com/docs/en/about-claude/pricing", text: "platform.claude.com/docs/en/about-claude/pricing" },
            { href: "https://claude.com/pricing", text: "claude.com/pricing" }
        ],
        [
            { href: "https://openai.com/business/pricing/", text: "openai.com/business/pricing" },
            { href: "https://help.openai.com/en/articles/8792828-chatgpt-business-overview", text: "help.openai.com (ChatGPT Business)" }
        ],
        [
            { href: "https://www.microsoft.com/en/copilot/pricing/enterprise", text: "microsoft.com/en/copilot/pricing/enterprise" },
            { href: "https://www.microsoft.com/en/copilot/pricing/business", text: "microsoft.com/en/copilot/pricing/business" }
        ]
    ];

    const REF_LINKS_2 = [
        [
            { href: "https://www.bechtle.com/be/shop/pny-nvidia-rtx-pro-6000-graphics-card--4907233--p", text: "Bechtle BE RTX PRO 6000 & Lucebox DGX Spark (Dec 2026)" },
            { href: "https://geodd.io/blog/nvidia-h200-price", text: "Geodd NVIDIA H200 Server Pricing (Nov 2026)" }
        ],
        [
            { href: "https://ec.europa.eu/eurostat/databrowser/view/nrg_pc_205/default/table", text: "Eurostat Dataset nrg_pc_205 (Oct 2026)" },
            { href: "https://ec.europa.eu/eurostat/web/products-eurostat-news/w/ddn-20260508-2", text: "Eurostat Non-Household Prices (May 2026)" }
        ],
        [
            { href: "https://opendata.elia.be/explore/dataset/ods192/table/", text: "Elia Open Data (Dataset ods192, Live 2026)" },
            { href: "https://www.researchgate.net/publication/406074682_Belgian_Electricity_Grid_Greenhouse_Gas_Emission_Factors", text: "Attia (Nov 2026) Belgian Grid GHG Factors" }
        ],
        [
            { href: "https://cloud.google.com/blog/products/infrastructure/measuring-the-environmental-impact-of-ai-inference", text: "Google Cloud Inference Footprint (Aug 2025)" },
            { href: "https://gpusmith.com/articles/en/pdfs/energy-per-llm-prompt-google-vs-openai-wh.pdf", text: "GPU Smith / Jegham / ML.ENERGY (Nov 2026)" }
        ],
        [
            { href: "https://azure.microsoft.com/en-us/pricing/details/search/", text: "Azure AI Search Pricing (Dec 2026)" },
            { href: "https://azure.microsoft.com/en-us/pricing/details/ai-document-intelligence/", text: "Azure Document Intelligence Pricing (Dec 2026)" }
        ],
        []
    ];

    const DEFAULT_REF_ROWS_1 = [
        ["Google Gemini & Workspace", "Gemini 3.5 Flash-Lite ($0.30/$2.50), 3.8 Flash ($1.50/$7.50 Jan 1, 2027 standard rate; Dec 2026 intro was $0.75/$3.75), Gemini 4 Argon ($4/$20, +10% EU endpoint); Workspace Business Standard ($14/seat); Gemini Enterprise Standard ($30/seat).", "cert_vendor", "badge-good"],
        ["Anthropic Claude", "Haiku 5.5 ($0.10/$0.50 ≤100K ctx), Sonnet 5.5 ($2/$10), Opus 5.5 ($4/$20), Fable 5.2 ($8/$40); Claude Team Standard ($20/seat); Claude Enterprise ($20/seat + API usage).", "cert_vendor", "badge-good"],
        ["OpenAI API & ChatGPT", "GPT-6 Luna ($0.10/$0.50), GPT-6.1 Terra ($1/$5), GPT-6.2 Sol ($2/$10), GPT-6.2 Astra ($8/$40); ChatGPT Business Standard ($20/seat annual, $25 monthly).", "cert_vendor", "badge-good"],
        ["Microsoft Copilot", "Microsoft 365 Copilot Enterprise ($30/user/mo), Copilot Business ($21/user/mo), Copilot Studio ($200/mo per 25,000 Copilot Credits).", "cert_vendor", "badge-good"]
    ];

    const DEFAULT_REF_ROWS_2 = [
        ["GPU Server CapEx & Power", "Small-Team Box (DGX Spark / Mac Studio 128GB = €7,500); SME Server (2× NVIDIA RTX PRO 6000 96GB = €44,000 excl. VAT); Mid-Market (4× L40S = €105,000); Enterprise (8× H200 SXM = €365,000).", "cert_market", "badge-warn"],
        ["EU Business Electricity", "Simulator commercial rates: Belgium €0.24/kWh, EU-27 avg €0.22/kWh, Germany €0.26/kWh, France €0.18/kWh (anchored to Eurostat non-household nrg_pc_205 incl. network/SME levies).", "cert_official", "badge-info"],
        ["Grid Carbon Intensity", "Belgium avg 145 gCO₂e/kWh (France 55, EU-27 210, Germany 320, US 380).", "cert_academic", "badge-info"],
        ["AI Inference Energy", "Low–Mid–High bands anchored to Google Cloud (0.24 Wh), Epoch AI / OpenAI (~0.30–0.34 Wh), Jegham et al. (0.42–2.9 Wh), and ML.ENERGY H100/B200 benchmarks.", "cert_research", "badge-warn"],
        ["Cloud AI Surround Stack", "Managed RAG Vector DB (€180–€750/mo + €0.10/1M in), Document OCR (€10–€85/1k runs), App Hosting & Private Link (€75–€450/mo), Cloud Guardrails & Audit (€30–€360/mo + €0.12/1M tok). €0 for On-Premise (local DB/OCR).", "cert_market", "badge-warn"],
        ["USD / EUR FX", "1 USD = €{fx} (editable in Pricing & JSON Settings).", "cert_fx", "badge-info", "ECB / Market Spot Rate (Dec 10, 2026)"]
    ];

    function esc(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function getPackSync(lang) {
        const code = (lang || "en").toLowerCase();
        if (packCache[code]) return packCache[code];
        if (window.__FALLBACK_MANUAL__ && window.__FALLBACK_MANUAL__[code]) {
            return window.__FALLBACK_MANUAL__[code];
        }
        return (window.__FALLBACK_MANUAL__ && window.__FALLBACK_MANUAL__.en) || null;
    }

    async function prefetchPack(lang) {
        const code = (lang || "en").toLowerCase();
        if (packCache[code]) return packCache[code];
        try {
            const res = await fetch(`i18n/manual-${code}.json`, { cache: "no-store" });
            if (!res.ok) throw new Error("HTTP " + res.status);
            const data = await res.json();
            packCache[code] = data;
            return data;
        } catch {
            const fb = getPackSync(code);
            if (fb) packCache[code] = fb;
            return fb;
        }
    }

    function interp(str, vars) {
        let out = String(str == null ? "" : str);
        if (vars) {
            Object.entries(vars).forEach(([k, v]) => {
                out = out.split(`{${k}}`).join(v == null ? "" : String(v));
            });
        }
        return out;
    }

    function fmtNum(val, dec) {
        if (window.SimulatorI18n) return window.SimulatorI18n.fmtNumber(val, dec);
        return typeof dec === "number" ? Number(val).toFixed(dec) : Math.round(val).toLocaleString("en-US");
    }

    const TOC_IDS = [
        "man-purpose",
        "man-quickstart",
        "man-global",
        "man-process",
        "man-billing",
        "man-results",
        "man-cashflow",
        "man-compare",
        "man-scenarios",
        "man-formulas",
        "man-references"
    ];

    function renderRefTableRows(rows, linksList, m, vars) {
        return rows.map((row, idx) => {
            const title = esc(row[0]);
            const desc = esc(interp(row[1], vars));
            const certKey = row[2] || "cert_vendor";
            const badgeCls = row[3] || "badge-info";
            const certText = esc(m[certKey] || certKey);
            const links = linksList[idx] || [];
            let sourceHtml = "";
            if (links.length > 0) {
                sourceHtml = links
                    .map(l => `<a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.text)}</a>`)
                    .join("<br>");
            } else if (row[4]) {
                sourceHtml = esc(interp(row[4], vars));
            }
            return `
                <tr>
                    <td><strong>${title}</strong></td>
                    <td>${desc}</td>
                    <td><span class="badge ${esc(badgeCls)}">${certText}</span></td>
                    <td>${sourceHtml}</td>
                </tr>`;
        }).join("");
    }

    function renderWithPack(container, state, m) {
        if (!container || !m) return;

        const t = (key, vars) => window.SimulatorI18n ? window.SimulatorI18n.t(key, vars) : key;
        const brand = window.SimulatorPrint ? window.SimulatorPrint.getBranding() : { companyName: "The Intelligent Enterprise Group" };
        const copyrightLine = window.SimulatorPrint ? window.SimulatorPrint.getCopyrightLine() : "© 2026–2027 The Intelligent Enterprise Group.";
        const g = state.pricing.global;
        const profiles = state.complexityProfiles;
        const activeTier = (state.pricing.onPremiseTiers || []).find(tr => tr.id === state.onPremTierId)
            || (state.pricing.onPremiseTiers && state.pricing.onPremiseTiers[0]);
        const tierPue = (activeTier && typeof activeTier.pue === "number" && activeTier.pue > 0) ? activeTier.pue : g.onPremPue;
        const tierMaint = activeTier ? activeTier.annualMaintenancePct : 5;
        const vars = {
            fx: fmtNum(g.usdToEurRate, 4),
            cache: fmtNum(g.promptCacheHitRatioPct),
            cwPct: fmtNum(g.promptCacheWriteRatioPct ?? 10),
            cwMult: fmtNum(g.promptCacheWriteMultiplier ?? 1.25, 2),
            eu: fmtNum(g.euRegionalApiSurchargePct),
            pue: fmtNum(tierPue, 2),
            maint: fmtNum(tierMaint),
            fteHrs: fmtNum(g.annualWorkingHoursPerFte)
        };

        const complexityRows = Object.entries(profiles).map(([key, p]) => {
            const sub = p.subAgents || 1;
            const ctxG = p.contextGrowthFactor || 1;
            const reas = p.reasoningOutputMultiplier || 1;
            const calls = p.agentSteps * sub * p.retryMultiplier;
            const tokPerRun = Math.round(calls * (p.inputTokensPerStep * ctxG + p.outputTokensPerStep * reas));
            const locLabel = window.SimulatorI18n ? window.SimulatorI18n.complexityLabel(key, p.label) : p.label;
            const shortName = (window.SimulatorI18n && window.SimulatorI18n.hasKey(`compShort.${key}`))
                ? t(`compShort.${key}`)
                : (key.charAt(0).toUpperCase() + key.slice(1));
            return `
            <tr>
                <td><strong>${esc(shortName)}</strong><br><span style="color:var(--text-muted);font-size:0.78rem;">${esc(locLabel)}</span></td>
                <td class="num">${fmtNum(p.agentSteps, 1)}\u00d7 (${sub})</td>
                <td class="num">${fmtNum(p.retryMultiplier, 2)}\u00d7</td>
                <td class="num">${fmtNum(calls, 1)}</td>
                <td class="num">${fmtNum(ctxG, 2)}\u00d7 / ${fmtNum(reas, 1)}\u00d7</td>
                <td class="num"><strong>${fmtNum(tokPerRun)}</strong></td>
                <td class="num">${p.creditsPerRun}</td>
            </tr>`;
        }).join("");

        const tocHtml = m.toc.map((title, idx) =>
            `<li><a href="#${TOC_IDS[idx]}">${title}</a></li>`
        ).join("");

        const renderCards = cards => `<div class="manual-grid-2">${cards.map(([h, p]) => `
            <div class="callout-box">
                <h4>${h}</h4>
                <p>${interp(p, vars)}</p>
            </div>`).join("")}</div>`;

        const renderTable = (cols, rows, widths) => `
            <div class="table-wrap">
                <table class="data-table">
                    <thead>
                        <tr>${cols.map((c, i) => `<th${widths && widths[i] ? ` style="width:${widths[i]};"` : ""}>${c}</th>`).join("")}</tr>
                    </thead>
                    <tbody>
                        ${rows.map(r => `<tr><td><strong>${r[0]}</strong></td><td>${interp(r[1], vars)}</td><td>${interp(r[2], vars)}</td></tr>`).join("")}
                    </tbody>
                </table>
            </div>`;

        const formulaLines = Array.isArray(m.s10_formulas) && m.s10_formulas.length > 0
            ? m.s10_formulas
            : DEFAULT_FORMULAS;
        const formulasHtml = formulaLines.map(line => `<div class="formula-line">${esc(interp(line, vars))}</div>`).join("\n");

        const refRows1 = Array.isArray(m.s11_rows1) && m.s11_rows1.length === REF_LINKS_1.length
            ? m.s11_rows1
            : DEFAULT_REF_ROWS_1;
        const refRows2 = Array.isArray(m.s11_rows2) && m.s11_rows2.length === REF_LINKS_2.length
            ? m.s11_rows2
            : DEFAULT_REF_ROWS_2;

        container.innerHTML = `
            <!-- Manual Action Bar (hidden on print) -->
            <div class="doc-toolbar no-print">
                <div>
                    <strong style="font-size:0.98rem;">${esc(t("man.barTitle"))}</strong>
                    <div style="font-size:0.82rem;color:var(--text-muted);">${esc(t("man.barSub"))}</div>
                </div>
                <div class="doc-toolbar-actions">
                    <button type="button" class="btn btn-primary" id="btnPrintManual">${esc(t("man.btnPrint"))}</button>
                    <span class="print-hint">${esc(t("man.printHint"))}</span>
                </div>
            </div>

            <!-- Printable Manual Sheet (100% localized) -->
            <article id="printableManual" class="doc-sheet manual-sheet">
                <header class="doc-cover">
                    <div class="doc-cover-top">
                        <div>
                            <div class="doc-kicker">${esc(brand.companyName)} · ${esc(t("man.kicker"))}</div>
                            <h1 class="doc-title">${esc(t("man.title"))}</h1>
                            <p class="doc-subtitle">${esc(t("man.subtitle"))}</p>
                        </div>
                        <div class="doc-meta-box">
                            <div><strong>${esc(m.metaVersion)}</strong> 3.2.4</div>
                            <div><strong>${esc(m.metaBaseline)}</strong> ${esc(state.pricing.meta.asOfDate)}</div>
                            <div><strong>${esc(m.metaArch)}</strong> ${esc(m.metaArchVal)}</div>
                            <div><strong>${esc(m.metaAudience)}</strong> ${esc(m.metaAudienceVal)}</div>
                        </div>
                    </div>
                </header>

                <!-- TABLE OF CONTENTS -->
                <nav class="manual-toc" aria-label="${esc(t("man.toc"))}">
                    <strong>${esc(t("man.toc"))}</strong>
                    <ol>${tocHtml}</ol>
                </nav>

                <!-- SECTION 1 -->
                <section id="man-purpose" class="doc-section">
                    <h2>${m.s1_h}</h2>
                    <p>${m.s1_p}</p>
                    ${renderCards(m.s1_cards)}
                </section>

                <!-- SECTION 2 -->
                <section id="man-quickstart" class="doc-section">
                    <h2>${m.s2_h}</h2>
                    <ol class="manual-steps">
                        ${m.s2_steps.map(s => `<li>${interp(s, vars)}</li>`).join("")}
                    </ol>
                </section>

                <!-- SECTION 3 -->
                <section id="man-global" class="doc-section">
                    <h2>${m.s3_h}</h2>
                    ${renderTable(m.s3_cols, m.s3_rows, ["24%", "44%", "32%"])}
                </section>

                <!-- SECTION 4 -->
                <section id="man-process" class="doc-section doc-page-break-before">
                    <h2>${m.s4_h}</h2>
                    <p>${m.s4_p}</p>
                    <div style="margin-bottom:1rem;">
                        ${renderTable(m.s4_cols, m.s4_rows, ["24%", "46%", "30%"])}
                    </div>

                    <h3>${m.s4_sub_h}</h3>
                    <p class="doc-lead">${m.s4_sub_p}</p>
                    <div class="table-wrap">
                        <table class="data-table doc-compact-table">
                            <thead>
                                <tr>
                                    <th>${m.s4_ccols[0]}</th>
                                    <th class="num">${m.s4_ccols[1]}</th>
                                    <th class="num">${m.s4_ccols[2]}</th>
                                    <th class="num">${m.s4_ccols[3]}</th>
                                    <th class="num">${m.s4_ccols[4]}</th>
                                    <th class="num">${m.s4_ccols[5]}</th>
                                    <th class="num">${m.s4_ccols[6]}</th>
                                </tr>
                            </thead>
                            <tbody>${complexityRows}</tbody>
                        </table>
                    </div>
                </section>

                <!-- SECTION 5 -->
                <section id="man-billing" class="doc-section">
                    <h2>${m.s5_h}</h2>
                    <p>${m.s5_p}</p>
                    <ol class="manual-steps">
                        ${m.s5_steps.map(s => `<li>${interp(s, vars)}</li>`).join("")}
                    </ol>
                </section>

                <!-- SECTION 6 -->
                <section id="man-results" class="doc-section">
                    <h2>${m.s6_h}</h2>
                    <h3>${m.s6_1_h}</h3>
                    <ul>${m.s6_1_items.map(s => `<li>${interp(s, vars)}</li>`).join("")}</ul>
                    <h3>${m.s6_2_h}</h3>
                    <ul>${m.s6_2_items.map(s => `<li>${interp(s, vars)}</li>`).join("")}</ul>
                </section>

                <!-- SECTION 7 -->
                <section id="man-cashflow" class="doc-section doc-page-break-before">
                    <h2>${m.s7_h}</h2>
                    <p>${m.s7_p}</p>
                    <div style="margin-bottom:1rem;">${renderCards(m.s7_cards)}</div>
                </section>

                <!-- SECTION 8 -->
                <section id="man-compare" class="doc-section">
                    <h2>${m.s8_h}</h2>
                    <p>${m.s8_p}</p>
                    <ul>${m.s8_items.map(s => `<li>${interp(s, vars)}</li>`).join("")}</ul>
                    <h3>${m.s8_sub_h}</h3>
                    ${renderCards(m.s8_cards)}
                </section>

                <!-- SECTION 9 -->
                <section id="man-scenarios" class="doc-section">
                    <h2>${m.s9_h}</h2>
                    ${renderCards(m.s9_cards)}
                </section>

                <!-- SECTION 10 -->
                <section id="man-formulas" class="doc-section">
                    <h2>${m.s10_h}</h2>
                    <div class="formula-box">
${formulasHtml}
                    </div>
                    <p style="font-size:0.84rem;color:var(--text-secondary);margin-top:0.75rem;">${m.s10_note}</p>
                </section>

                <!-- SECTION 11 -->
                <section id="man-references" class="doc-section doc-page-break-before">
                    <h2>${m.s11_h}</h2>
                    <p>${m.s11_p}</p>

                    <h3>${m.s11_1_h}</h3>
                    <div class="table-wrap" style="margin-bottom:1rem;">
                        <table class="data-table doc-compact-table">
                            <thead>
                                <tr>
                                    <th style="width:20%;">${m.s11_cols1[0]}</th>
                                    <th style="width:36%;">${m.s11_cols1[1]}</th>
                                    <th style="width:14%;">${m.s11_cols1[2]}</th>
                                    <th style="width:30%;">${m.s11_cols1[3]}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${renderRefTableRows(refRows1, REF_LINKS_1, m, vars)}
                            </tbody>
                        </table>
                    </div>

                    <h3>${m.s11_2_h}</h3>
                    <div class="table-wrap" style="margin-bottom:1rem;">
                        <table class="data-table doc-compact-table">
                            <thead>
                                <tr>
                                    <th style="width:20%;">${m.s11_cols2[0]}</th>
                                    <th style="width:36%;">${m.s11_cols2[1]}</th>
                                    <th style="width:14%;">${m.s11_cols2[2]}</th>
                                    <th style="width:30%;">${m.s11_cols2[3]}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${renderRefTableRows(refRows2, REF_LINKS_2, m, vars)}
                            </tbody>
                        </table>
                    </div>

                    <h3>${m.s11_3_h}</h3>
                    <div class="callout-box">
                        <h4>${m.s11_caveat_h}</h4>
                        <p>${m.s11_caveat_p}</p>
                    </div>
                </section>

                <section class="doc-disclaimer-box" aria-label="${esc(t("disclaimer.title"))}">
                    <h4>${esc(t("disclaimer.title"))}</h4>
                    <p>${esc(t("disclaimer.body", { date: state.pricing.meta.asOfDate }))}</p>
                </section>

                <footer class="doc-footer"><div>${m.footer}</div><div class="no-print" style="margin-top:0.4rem;font-weight:600;color:var(--text-secondary);">${esc(copyrightLine)}</div></footer>
            </article>
        `;

        const updateManualChrome = () => {
            if (window.SimulatorPrint) {
                window.SimulatorPrint.setPageChrome({
                    docTitle: t("man.title"),
                    companyLabel: brand.companyName
                });
            }
        };
        updateManualChrome();

        document.getElementById("btnPrintManual").addEventListener("click", () => {
            updateManualChrome();
            document.body.setAttribute("data-print-target", "manual");
            window.print();
        });
    }

    function render(container, state) {
        if (!container) return;
        const lang = window.SimulatorI18n ? window.SimulatorI18n.getLanguage() : "en";
        const syncPack = getPackSync(lang);
        if (syncPack) {
            renderWithPack(container, state, syncPack);
        }
        // Also fetch fresh external JSON in background so manual-{lang}.json edits take effect live
        if (!packCache[lang]) {
            prefetchPack(lang).then(fresh => {
                const curLang = window.SimulatorI18n ? window.SimulatorI18n.getLanguage() : "en";
                if (fresh && curLang === lang) {
                    renderWithPack(container, state, fresh);
                }
            });
        }
    }

    return { render, prefetchPack };
})();
