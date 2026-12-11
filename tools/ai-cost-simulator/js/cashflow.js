/**
 * AI True-Cost Simulator -- 3-Year Cash Flow & Change Management Curve (v3.2.0)
 * Fully localized via SimulatorI18n with unified locale-aware currency formatting.
 */

window.SimulatorCashFlow = (function () {
    "use strict";

    const DEFAULT_SETTINGS = {
        implementationEur: 25000,
        trainingEur: 10000,
        rampMonths: 6,
        startAdoptionPct: 15,
        laborRealizationPct: 30,
        includeOnPremCapexUpfront: false
    };

    function t(key, vars) {
        return window.SimulatorI18n ? window.SimulatorI18n.t(key, vars) : key;
    }

    function fmtMoney(val, sym) {
        if (window.SimulatorI18n) return window.SimulatorI18n.fmtMoney(val, sym);
        const sign = val < 0 ? "-" : "";
        return `${sign}${sym}${Math.round(Math.abs(val)).toLocaleString("en-US")}`;
    }

    function fmtNum(val, dec) {
        if (window.SimulatorI18n) return window.SimulatorI18n.fmtNumber(val, dec);
        return typeof dec === "number" ? Number(val).toFixed(dec) : Math.round(val).toLocaleString("en-US");
    }

    function autoEstimateUpfrontEur(sim) {
        const count = Math.max(1, sim.activeCount || 0);
        return {
            implementationEur: 10000 + count * 7500,
            trainingEur: 4000 + count * 2500
        };
    }

    function calculate(sim, state) {
        const cfg = Object.assign({}, DEFAULT_SETTINGS, state.cashFlow || {});
        const pricing = state.pricing;
        const currency = state.currency || "EUR";
        const conv = eur => SimulatorEngine.eurToDisplay(eur, pricing, currency);

        const setupDisplay = conv(cfg.implementationEur);
        const trainingDisplay = conv(cfg.trainingEur);

        const hasOnPrem = sim.onPremCluster && sim.onPremCluster.nodesRequired > 0;
        const onPremCapexUpfront = (hasOnPrem && cfg.includeOnPremCapexUpfront)
            ? conv(sim.onPremCluster.nodesRequired * sim.onPremCluster.tier.capexEur)
            : 0;
        const capexDeprAdjustment = (hasOnPrem && cfg.includeOnPremCapexUpfront)
            ? sim.onPremCluster.monthlyCapexDisplay
            : 0;

        const totalUpfront = setupDisplay + trainingDisplay + onPremCapexUpfront;

        let fixedAiDisplay = 0;
        let variableAiDisplay = 0;

        sim.processes.forEach(r => {
            // Engine v3.2+ provides exact fixedAi (base seats, local cluster, fixed Cloud DB/Hosting/Guardrails)
            // vs variableAi (API tokens, credits, seat overages, metered OCR/embeddings)
            if (typeof r.fixedAi === "number" && typeof r.variableAi === "number") {
                fixedAiDisplay += r.fixedAi;
                variableAiDisplay += r.variableAi;
            } else if (r.deploymentMode === "api" || r.deploymentMode === "credits") {
                variableAiDisplay += r.aiCost;
            } else if (r.deploymentMode === "seat" || r.deploymentMode === "onprem") {
                fixedAiDisplay += r.aiCost;
            } else if (r.deploymentMode === "hybrid") {
                const rawProc = state.processes.find(p => p.id === r.id);
                const plan = pricing.seatPlans.find(s => s.id === (rawProc && rawProc.seatPlanId));
                const seatCount = rawProc ? (rawProc.processType === "seats" ? rawProc.volume : rawProc.seats) : 0;
                const seatUsd = seatCount * (plan ? (plan.pricePerSeatUsd || 20) : 20);
                const seatDisplay = SimulatorEngine.usdToDisplay(seatUsd, pricing, currency);
                const hybridFixed = Math.min(r.aiCost, seatDisplay);
                fixedAiDisplay += hybridFixed;
                variableAiDisplay += Math.max(0, r.aiCost - hybridFixed);
            }
        });

        fixedAiDisplay = Math.max(0, fixedAiDisplay - capexDeprAdjustment);

        const rampMonths = Math.max(1, Math.min(12, Math.round(cfg.rampMonths || 6)));
        const startFrac = Math.max(0.05, Math.min(1, (cfg.startAdoptionPct || 15) / 100));
        const rawRealize = (cfg.laborRealizationPct === undefined || cfg.laborRealizationPct === null)
            ? DEFAULT_SETTINGS.laborRealizationPct
            : cfg.laborRealizationPct;
        const laborRealizationPct = Math.max(0, Math.min(100, rawRealize));
        const realizeFrac = laborRealizationPct / 100;

        const baselineMonth = sim.totals.baselineCost;
        const hitlMonth = sim.totals.hitlCost;
        const opsMonth = sim.totals.opsCost;
        const fullLaborSavingsMonth = baselineMonth - hitlMonth;

        const monthlySeries = [];
        let cumulative = -totalUpfront;
        let cumulativeCashOut = totalUpfront;
        let total3YrCashOut = totalUpfront;
        let total3YrRealizedLabor = 0;
        let total3YrBaseline = 0;
        let total3YrAiScenario = totalUpfront;

        monthlySeries.push({
            month: 0,
            rampPct: 0,
            monthBaseline: 0,
            monthAiTotal: totalUpfront,
            monthCashOut: totalUpfront,
            realizedLaborBenefit: 0,
            netCashFlow: -totalUpfront,
            cumulative,
            cumulativeCashOut
        });

        let troughVal = cumulative;
        let troughMonth = 0;

        for (let m = 1; m <= 36; m++) {
            let r = 1.0;
            if (rampMonths > 1 && m < rampMonths) {
                r = startFrac + (1 - startFrac) * ((m - 1) / (rampMonths - 1));
            }

            const monthAi = fixedAiDisplay + variableAiDisplay * r;
            const monthCashOut = monthAi + opsMonth;
            const realizedLaborBenefit = fullLaborSavingsMonth * r * realizeFrac;
            const netCashFlow = realizedLaborBenefit - monthCashOut;
            const monthAiTotal = baselineMonth - netCashFlow;

            cumulative += netCashFlow;
            cumulativeCashOut += monthCashOut;
            total3YrCashOut += monthCashOut;
            total3YrRealizedLabor += realizedLaborBenefit;
            total3YrBaseline += baselineMonth;
            total3YrAiScenario += monthAiTotal;

            if (cumulative < troughVal) {
                troughVal = cumulative;
                troughMonth = m;
            }

            monthlySeries.push({
                month: m,
                rampPct: Math.round(r * 100),
                monthBaseline: baselineMonth,
                monthAiTotal,
                monthCashOut,
                realizedLaborBenefit,
                netCashFlow,
                cumulative,
                cumulativeCashOut
            });
        }

        let paybackMonths = null;
        let paybackLabel = "\u2014";
        let paybackStatus = "info";

        if (sim.activeCount === 0) {
            paybackLabel = t("cf.pbNone");
        } else if (troughVal >= 0) {
            paybackMonths = 1;
            paybackLabel = t("cf.pbImmediate");
            paybackStatus = "good";
        } else {
            let crossed = false;
            for (let m = Math.max(1, troughMonth + 1); m <= 36; m++) {
                const prev = monthlySeries[m - 1].cumulative;
                const curr = monthlySeries[m].cumulative;
                if (curr >= 0 && prev < 0) {
                    const frac = (curr - prev) > 0 ? (-prev) / (curr - prev) : 0;
                    paybackMonths = (m - 1) + frac;
                    paybackLabel = t("cf.pbMonths", { m: fmtNum(paybackMonths, 1) });
                    paybackStatus = paybackMonths <= 18 ? "good" : "warn";
                    crossed = true;
                    break;
                }
            }
            if (!crossed) {
                const steadyNet = monthlySeries[36].netCashFlow;
                if (steadyNet > 0) {
                    const projected = 36 + (-monthlySeries[36].cumulative) / steadyNet;
                    paybackMonths = projected;
                    paybackLabel = t("cf.pbOver36", { m: Math.round(projected) });
                    paybackStatus = "warn";
                } else {
                    paybackLabel = t("cf.pbNegative");
                    paybackStatus = "bad";
                }
            }
        }

        const sumRange = (a, b, field) => {
            let s = 0;
            for (let i = a; i <= b; i++) s += monthlySeries[i][field];
            return s;
        };

        const years = [
            {
                label: t("cf.year1"),
                baseline: sumRange(1, 12, "monthBaseline"),
                aiTotal: sumRange(0, 12, "monthAiTotal"),
                cashOut: sumRange(0, 12, "monthCashOut"),
                realizedLabor: sumRange(0, 12, "realizedLaborBenefit"),
                net: sumRange(0, 12, "netCashFlow"),
                endingCumulative: monthlySeries[12].cumulative,
                endingCashOut: monthlySeries[12].cumulativeCashOut
            },
            {
                label: t("cf.year2"),
                baseline: sumRange(13, 24, "monthBaseline"),
                aiTotal: sumRange(13, 24, "monthAiTotal"),
                cashOut: sumRange(13, 24, "monthCashOut"),
                realizedLabor: sumRange(13, 24, "realizedLaborBenefit"),
                net: sumRange(13, 24, "netCashFlow"),
                endingCumulative: monthlySeries[24].cumulative,
                endingCashOut: monthlySeries[24].cumulativeCashOut
            },
            {
                label: t("cf.year3"),
                baseline: sumRange(25, 36, "monthBaseline"),
                aiTotal: sumRange(25, 36, "monthAiTotal"),
                cashOut: sumRange(25, 36, "monthCashOut"),
                realizedLabor: sumRange(25, 36, "realizedLaborBenefit"),
                net: sumRange(25, 36, "netCashFlow"),
                endingCumulative: monthlySeries[36].cumulative,
                endingCashOut: monthlySeries[36].cumulativeCashOut
            }
        ];

        const cumulative36m = monthlySeries[36].cumulative;
        const roi3YearPct = total3YrCashOut > 0 ? (cumulative36m / total3YrCashOut) * 100 : 0;

        return {
            settings: Object.assign({}, cfg, { laborRealizationPct }),
            hasOnPrem,
            setupDisplay,
            trainingDisplay,
            onPremCapexUpfront,
            totalUpfront,
            rampMonths,
            laborRealizationPct,
            troughVal,
            troughMonth,
            paybackMonths,
            paybackLabel,
            paybackStatus,
            cumulative36m,
            total3YrCashOut,
            total3YrRealizedLabor,
            roi3YearPct,
            steadyStateMonthlyNet: monthlySeries[36].netCashFlow,
            steadyStateMonthlyCashOut: monthlySeries[36].monthCashOut,
            total3YrBaseline,
            total3YrAiScenario,
            years,
            monthlySeries
        };
    }

    function renderSvgChart(container, cf, symbol) {
        if (!container || !cf) return;

        const w = 780, h = 295;
        const pad = { top: 26, right: 28, bottom: 44, left: 96 };
        const plotW = w - pad.left - pad.right;
        const plotH = h - pad.top - pad.bottom;

        const vals = cf.monthlySeries.map(p => p.cumulative);
        let minY = Math.min(0, ...vals);
        let maxY = Math.max(0, ...vals);
        if (maxY - minY < 100) { minY = -1000; maxY = 1000; }
        const span = maxY - minY;
        minY -= span * 0.10;
        maxY += span * 0.14;

        const xPos = m => pad.left + (m / 36) * plotW;
        const yPos = v => pad.top + plotH - ((v - minY) / (maxY - minY)) * plotH;
        const yZero = yPos(0);

        const uid = (container.id || "cf") + "-" + Math.floor(Math.random() * 100000);

        let gridSvg = "";
        for (let i = 0; i <= 4; i++) {
            const val = minY + ((maxY - minY) / 4) * i;
            const y = yPos(val);
            gridSvg += `
                <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${w - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border-subtle)" stroke-width="1" />
                <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="10.5" font-family="var(--font-mono)">${fmtMoney(val, symbol)}</text>
            `;
        }

        const rampEndX = xPos(cf.rampMonths);
        const rampBandSvg = `
            <rect x="${pad.left}" y="${pad.top}" width="${Math.max(4, rampEndX - pad.left).toFixed(1)}" height="${plotH}" fill="var(--accent-primary-soft)" opacity="0.65" />
            <text x="${((pad.left + rampEndX) / 2).toFixed(1)}" y="${pad.top + 14}" text-anchor="middle" fill="var(--accent-primary)" font-size="10" font-weight="700">${t("cf.rampBand", { m: cf.rampMonths })}</text>
        `;

        const zeroLineSvg = `
            <line x1="${pad.left}" y1="${yZero.toFixed(1)}" x2="${w - pad.right}" y2="${yZero.toFixed(1)}" stroke="var(--text-secondary)" stroke-width="1.5" stroke-dasharray="5,4" />
            <text x="${w - pad.right}" y="${(yZero - 5).toFixed(1)}" text-anchor="end" fill="var(--text-secondary)" font-size="10.5" font-weight="700">${t("cf.breakEven", { sym: symbol })}</text>
        `;

        const linePath = cf.monthlySeries
            .map((pt, i) => `${i === 0 ? "M" : "L"} ${xPos(pt.month).toFixed(1)} ${yPos(pt.cumulative).toFixed(1)}`)
            .join(" ");
        const areaPath = `${linePath} L ${xPos(36).toFixed(1)} ${yZero.toFixed(1)} L ${xPos(0).toFixed(1)} ${yZero.toFixed(1)} Z`;

        const milestones = [0, 6, 12, 18, 24, 30, 36];
        const xTicks = milestones.map(m => `
            <text x="${xPos(m).toFixed(1)}" y="${h - 14}" text-anchor="middle" fill="var(--text-secondary)" font-size="11" font-family="var(--font-mono)">M${m}</text>
            <circle cx="${xPos(m).toFixed(1)}" cy="${yPos(cf.monthlySeries[m].cumulative).toFixed(1)}" r="3.5" fill="var(--accent-primary)" />
        `).join("");

        let paybackMarkerSvg = "";
        if (cf.paybackMonths !== null && cf.paybackMonths > 0 && cf.paybackMonths <= 36) {
            const px = xPos(cf.paybackMonths);
            const labelY = Math.max(pad.top + 16, yZero - 18);
            paybackMarkerSvg = `
                <circle cx="${px.toFixed(1)}" cy="${yZero.toFixed(1)}" r="6" fill="var(--status-good)" stroke="var(--bg-surface)" stroke-width="2" />
                <text x="${px.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" fill="var(--status-good)" font-size="11" font-weight="800">${t("cf.paybackDot", { m: fmtNum(cf.paybackMonths, 1) })}</text>
            `;
        }

        container.innerHTML = `
            <div class="chart-legend">
                <span class="legend-item"><span class="legend-swatch" style="background:var(--accent-primary)"></span>${t("cf.legendNet", { pct: cf.laborRealizationPct })}</span>
                <span class="legend-item"><span class="legend-swatch" style="background:var(--status-bad);opacity:0.45"></span>${t("cf.legendNeg")}</span>
                <span class="legend-item"><span class="legend-swatch" style="background:var(--status-good);opacity:0.45"></span>${t("cf.legendPos")}</span>
            </div>
            <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${t("cf.chartTitle")}">
                <defs>
                    <clipPath id="clip-pos-${uid}">
                        <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${Math.max(0, yZero - pad.top).toFixed(1)}" />
                    </clipPath>
                    <clipPath id="clip-neg-${uid}">
                        <rect x="${pad.left}" y="${yZero.toFixed(1)}" width="${plotW}" height="${Math.max(0, pad.top + plotH - yZero).toFixed(1)}" />
                    </clipPath>
                </defs>
                ${rampBandSvg}
                ${gridSvg}
                <path d="${areaPath}" fill="var(--status-good)" opacity="0.16" clip-path="url(#clip-pos-${uid})" />
                <path d="${areaPath}" fill="var(--status-bad)" opacity="0.15" clip-path="url(#clip-neg-${uid})" />
                ${zeroLineSvg}
                <path d="${linePath}" fill="none" stroke="var(--accent-primary)" stroke-width="2.8" />
                ${xTicks}
                ${paybackMarkerSvg}
            </svg>
        `;
    }

    function renderPanel(container, state, sim, onFullUpdate) {
        if (!container) return;
        const cfg = state.cashFlow;
        if (cfg.laborRealizationPct === undefined || cfg.laborRealizationPct === null) {
            cfg.laborRealizationPct = DEFAULT_SETTINGS.laborRealizationPct;
        }
        const sym = sim.symbol;

        container.innerHTML = `
            <div class="cf-layout">
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">${t("cf.title")}</h2>
                            <p class="card-subtitle">${t("cf.sub")}</p>
                        </div>
                        <button type="button" class="btn btn-sm" id="btnAutoEstimateCf">${t("cf.autoEst")}</button>
                    </div>

                    <div class="cf-controls">
                        <div class="field-group">
                            <label class="field-label">
                                <span>${t("cf.setupLabel")}</span>
                                <span class="field-value" id="lblCfSetup">${fmtMoney(cfg.implementationEur, "\u20ac")}</span>
                            </label>
                            <input type="range" id="rngCfSetup" min="0" max="250000" step="2500" value="${cfg.implementationEur}" />
                            <span class="cf-help">${t("cf.setupHelp")}</span>
                        </div>

                        <div class="field-group">
                            <label class="field-label">
                                <span>${t("cf.trainLabel")}</span>
                                <span class="field-value" id="lblCfTrain">${fmtMoney(cfg.trainingEur, "\u20ac")}</span>
                            </label>
                            <input type="range" id="rngCfTrain" min="0" max="100000" step="1000" value="${cfg.trainingEur}" />
                            <span class="cf-help">${t("cf.trainHelp")}</span>
                        </div>

                        <div class="field-group">
                            <label class="field-label">
                                <span>${t("cf.rampLabel")}</span>
                                <span class="field-value" id="lblCfRamp">${t(cfg.rampMonths === 1 ? "cf.monthSingular" : "cf.monthPlural", { n: cfg.rampMonths })}</span>
                            </label>
                            <input type="range" id="rngCfRamp" min="1" max="12" step="1" value="${cfg.rampMonths}" />
                            <span class="cf-help">${t("cf.rampHelp")}</span>
                        </div>

                        <div class="field-group">
                            <label class="field-label">
                                <span>${t("cf.startLabel")}</span>
                                <span class="field-value" id="lblCfStart">${cfg.startAdoptionPct}%</span>
                            </label>
                            <input type="range" id="rngCfStart" min="5" max="80" step="5" value="${cfg.startAdoptionPct}" />
                            <span class="cf-help">${t("cf.startHelp")}</span>
                        </div>

                        <div class="field-group">
                            <label class="field-label">
                                <span>${t("cf.realizeLabel")}</span>
                                <span class="field-value" id="lblCfRealize">${cfg.laborRealizationPct}%</span>
                            </label>
                            <input type="range" id="rngCfRealize" min="0" max="100" step="5" value="${cfg.laborRealizationPct}" />
                            <span class="cf-help">${t("cf.realizeHelp")}</span>
                        </div>

                        <label class="cf-check">
                            <input type="checkbox" id="chkCfOnPremCapex" ${cfg.includeOnPremCapexUpfront ? "checked" : ""} />
                            <span>${t("cf.capexCheck")}</span>
                        </label>
                    </div>
                </div>

                <div id="cfResults" class="cf-results"></div>
            </div>
        `;

        const renderResults = () => {
            const cf = calculate(sim, state);
            const resEl = document.getElementById("cfResults");
            if (!resEl) return;

            const badgeClass = `badge-${cf.paybackStatus}`;
            const statusText = cf.paybackStatus === "good" ? t("cf.statusViable") : cf.paybackStatus === "warn" ? t("cf.statusLong") : t("cf.statusRisk");
            const netClass = cf.cumulative36m >= 0 ? "badge-good" : "badge-bad";
            const steadyNetStr = `${cf.steadyStateMonthlyNet >= 0 ? "+" : ""}${fmtMoney(cf.steadyStateMonthlyNet, sym)}`;

            resEl.innerHTML = `
                <div class="cf-kpi-row cf-kpi-row-3">
                    <div class="kpi-card">
                        <div class="kpi-eyebrow">
                            <span>${t("cf.paybackTitle")}</span>
                            <span class="badge ${badgeClass}">${statusText}</span>
                        </div>
                        <div class="kpi-value">${cf.paybackLabel}</div>
                        <div class="kpi-sub">${t("cf.deepestDip", { amount: fmtMoney(cf.troughVal, sym), month: cf.troughMonth })}</div>
                    </div>

                    <div class="kpi-card">
                        <div class="kpi-eyebrow">
                            <span>${t("cf.cashOutTitle")}</span>
                            <span class="badge badge-info">${t("cf.realInvoices")}</span>
                        </div>
                        <div class="kpi-value">${fmtMoney(cf.total3YrCashOut, sym)}</div>
                        <div class="kpi-sub">${t("cf.cashOutSub", { upfront: fmtMoney(cf.totalUpfront, sym), steady: fmtMoney(cf.steadyStateMonthlyCashOut, sym) })}</div>
                    </div>

                    <div class="kpi-card">
                        <div class="kpi-eyebrow">
                            <span>${t("cf.netValueTitle", { pct: cf.laborRealizationPct })}</span>
                            <span class="badge ${netClass}">${t("cf.roiBadge", { pct: Math.round(cf.roi3YearPct) })}</span>
                        </div>
                        <div class="kpi-value">${cf.cumulative36m >= 0 ? "+" : ""}${fmtMoney(cf.cumulative36m, sym)}</div>
                        <div class="kpi-sub">${t("cf.netValueSub", { realized: fmtMoney(cf.total3YrRealizedLabor, sym), steady: steadyNetStr })}</div>
                    </div>
                </div>

                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">${t("cf.chartTitle")}</h2>
                            <p class="card-subtitle">${t("cf.chartSub", { pct: cf.laborRealizationPct })}</p>
                        </div>
                    </div>
                    <div id="chartCashFlowMain" class="chart-wrap"></div>
                </div>

                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">${t("cf.annualTitle")}</h2>
                            <p class="card-subtitle">${t("cf.annualSub", { pct: cf.laborRealizationPct })}</p>
                        </div>
                    </div>
                    <div class="table-wrap">
                        <table class="data-table">
                            <thead>
                                <tr>
                                    <th>${t("cf.colPeriod")}</th>
                                    <th class="num">${t("cf.colCashOut")}</th>
                                    <th class="num">${t("cf.colRealized")}</th>
                                    <th class="num">${t("cf.colNet")}</th>
                                    <th class="num">${t("cf.colEnding")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${cf.years.map(y => `
                                <tr>
                                    <td><strong>${y.label}</strong></td>
                                    <td class="num">${fmtMoney(y.cashOut, sym)}</td>
                                    <td class="num">${fmtMoney(y.realizedLabor, sym)}</td>
                                    <td class="num" style="font-weight:700;color:${y.net >= 0 ? "var(--status-good)" : "var(--status-bad)"};">${y.net >= 0 ? "+" : ""}${fmtMoney(y.net, sym)}</td>
                                    <td class="num"><strong>${y.endingCumulative >= 0 ? "+" : ""}${fmtMoney(y.endingCumulative, sym)}</strong></td>
                                </tr>`).join("")}
                                <tr class="doc-total-row">
                                    <td><strong>${t("cf.total3yr")}</strong></td>
                                    <td class="num"><strong>${fmtMoney(cf.total3YrCashOut, sym)}</strong></td>
                                    <td class="num"><strong>${fmtMoney(cf.total3YrRealizedLabor, sym)}</strong></td>
                                    <td class="num"><strong>${cf.cumulative36m >= 0 ? "+" : ""}${fmtMoney(cf.cumulative36m, sym)}</strong></td>
                                    <td class="num"><strong>${t("cf.roiBadge", { pct: Math.round(cf.roi3YearPct) })}</strong></td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            `;

            renderSvgChart(document.getElementById("chartCashFlowMain"), cf, sym);
        };

        document.getElementById("rngCfSetup").addEventListener("input", e => {
            cfg.implementationEur = parseFloat(e.target.value);
            document.getElementById("lblCfSetup").textContent = fmtMoney(cfg.implementationEur, "\u20ac");
            renderResults();
        });
        document.getElementById("rngCfTrain").addEventListener("input", e => {
            cfg.trainingEur = parseFloat(e.target.value);
            document.getElementById("lblCfTrain").textContent = fmtMoney(cfg.trainingEur, "\u20ac");
            renderResults();
        });
        document.getElementById("rngCfRamp").addEventListener("input", e => {
            cfg.rampMonths = parseInt(e.target.value, 10);
            document.getElementById("lblCfRamp").textContent = t(cfg.rampMonths === 1 ? "cf.monthSingular" : "cf.monthPlural", { n: cfg.rampMonths });
            renderResults();
        });
        document.getElementById("rngCfStart").addEventListener("input", e => {
            cfg.startAdoptionPct = parseInt(e.target.value, 10);
            document.getElementById("lblCfStart").textContent = `${cfg.startAdoptionPct}%`;
            renderResults();
        });
        document.getElementById("rngCfRealize").addEventListener("input", e => {
            cfg.laborRealizationPct = parseInt(e.target.value, 10);
            document.getElementById("lblCfRealize").textContent = `${cfg.laborRealizationPct}%`;
            renderResults();
        });
        document.getElementById("chkCfOnPremCapex").addEventListener("change", e => {
            cfg.includeOnPremCapexUpfront = e.target.checked;
            renderResults();
        });
        document.getElementById("btnAutoEstimateCf").addEventListener("click", () => {
            const est = autoEstimateUpfrontEur(sim);
            cfg.implementationEur = est.implementationEur;
            cfg.trainingEur = est.trainingEur;
            if (typeof onFullUpdate === "function") onFullUpdate();
        });

        renderResults();
    }

    return {
        DEFAULT_SETTINGS,
        autoEstimateUpfrontEur,
        calculate,
        renderSvgChart,
        renderPanel
    };
})();
