/**
 * AI True-Cost Simulator -- Printable HTML Executive Report Generator (v3.2.4)
 * Fully localized via SimulatorI18n with unified locale-consistent numbers & clean A4 PDF output.
 */

window.SimulatorReport = (function () {
    "use strict";

    function t(key, vars) {
        return window.SimulatorI18n ? window.SimulatorI18n.t(key, vars) : key;
    }

    function esc(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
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

    function fmtDec(val) {
        const num = Number(val);
        if (!Number.isFinite(num)) return "0";
        return Number.isInteger(num) ? fmtNum(num, 0) : fmtNum(num, 1);
    }

    function fmtMode(mode) {
        const key = `modeLong.${mode}`;
        return (window.SimulatorI18n && window.SimulatorI18n.hasKey(key)) ? t(key) : mode;
    }

    function fmtSensitivity(sens) {
        const key = `sensShort.${sens}`;
        return (window.SimulatorI18n && window.SimulatorI18n.hasKey(key)) ? t(key) : sens;
    }

    function joinProviderName(provider, name) {
        if (!provider) return name || "";
        if (name && name.toLowerCase().startsWith(provider.toLowerCase())) return name;
        return `${provider} ${name}`;
    }

    function describeModelOrPlan(proc, pricing) {
        if (proc.deploymentMode === "api") {
            const m = pricing.apiModels.find(x => x.id === proc.apiModelId);
            return m ? `${joinProviderName(m.provider, m.name)} ($${m.inputPer1MUsd}/$${m.outputPer1MUsd} / 1M)` : proc.apiModelId;
        }
        if (proc.deploymentMode === "onprem") {
            return t("portfolio.sharedCluster");
        }
        const s = pricing.seatPlans.find(x => x.id === proc.seatPlanId);
        if (!s) return proc.seatPlanId;
        const label = joinProviderName(s.provider, s.name);
        if (s.billingModel === "credits") return `${label} ($${s.packPriceUsd}/25k)`;
        if (s.billingModel === "hybrid") return `${label} ($${s.pricePerSeatUsd} + API)`;
        return `${label} ($${s.pricePerSeatUsd}${t("portfolio.perMo")})`;
    }

    function render(container, state, sim) {
        if (!container) return;

        const tv = sim.totals;
        const sym = sim.symbol;
        const g = state.pricing.global;
        const perMo = t("portfolio.perMo");
        const perYr = t("portfolio.perYr");
        const activeProcs = state.processes.filter(p => p.enabled);
        const onPremTier = state.pricing.onPremiseTiers.find(x => x.id === state.onPremTierId) || state.pricing.onPremiseTiers[0];
        const onPremTierName = window.SimulatorI18n ? window.SimulatorI18n.tierLabel(onPremTier) : onPremTier.name;
        const gridPreset = state.pricing.gridPresets.find(x => x.id === state.gridPresetId);
        const gridName = (gridPreset && window.SimulatorI18n) ? window.SimulatorI18n.gridLabel(gridPreset) : g.gridRegionName;

        const cf = window.SimulatorCashFlow ? window.SimulatorCashFlow.calculate(sim, state) : null;

        const dateLoc = window.SimulatorI18n ? window.SimulatorI18n.getDateLocale() : "en-GB";
        const nowStr = new Date().toLocaleString(dateLoc, {
            year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit"
        });

        const title = state.scenarioTitle && state.scenarioTitle.trim()
            ? state.scenarioTitle.trim()
            : t("app.title");
        const brand = window.SimulatorPrint ? window.SimulatorPrint.getBranding() : { companyName: "The Intelligent Enterprise Group" };
        const copyrightLine = window.SimulatorPrint ? window.SimulatorPrint.getCopyrightLine() : "© 2026–2027 The Intelligent Enterprise Group.";
        const preparedBy = state.scenarioPreparedBy && state.scenarioPreparedBy.trim()
            ? state.scenarioPreparedBy.trim()
            : brand.companyName;
        const notes = state.scenarioNotes && state.scenarioNotes.trim()
            ? state.scenarioNotes.trim()
            : "";

        const savingsPositive = tv.netSavings >= 0;
        const nonAiShare = tv.totalAiScenario > 0 ? Math.round(((tv.hitlCost + tv.opsCost) / tv.totalAiScenario) * 100) : 0;

        const findings = [];
        if (sim.activeCount === 0) {
            findings.push(t("insights.empty"));
        } else {
            const tcoHeading = t("kpi.tcoTitle").replace(/^\d+\.\s*/, "");
            findings.push(
                savingsPositive
                    ? `<strong>${esc(tcoHeading)}:</strong> ${esc(t("kpi.savesVsBase", { amount: fmtMoney(tv.netSavings, sym) }))} (${fmtMoney(tv.netSavings * 12, sym)}${perYr} · ${esc(t("chart.humanBaseline"))}: ${fmtMoney(tv.baselineCost, sym)}${perMo}).`
                    : `<strong>${esc(tcoHeading)}:</strong> ${esc(t("kpi.costsMore", { amount: fmtMoney(Math.abs(tv.netSavings), sym) }))} (${fmtMoney(Math.abs(tv.netSavings) * 12, sym)}${perYr}).`
            );
            findings.push(
                t("insights.hiddenCost", {
                    pct: nonAiShare,
                    hitl: fmtMoney(tv.hitlCost, sym),
                    ops: fmtMoney(tv.opsCost, sym),
                    ai: fmtMoney(tv.aiCost, sym)
                })
            );
            if (tv.cloudInfraCost > 200) {
                const cb = tv.cloudInfraBreakdown || { ragDb: 0, ocr: 0, hosting: 0, guardrails: 0 };
                findings.push(
                    t("insights.cloudInfra", {
                        monthly: fmtMoney(tv.cloudInfraCost, sym),
                        yearly: fmtMoney(tv.cloudInfraCost * 12, sym),
                        rag: fmtMoney(cb.ragDb, sym),
                        ocr: fmtMoney(cb.ocr, sym),
                        host: fmtMoney(cb.hosting, sym),
                        guard: fmtMoney(cb.guardrails, sym)
                    })
                );
            }
            const ovDepts = sim.processes.filter(p => p.seatOverageCost > 0.5);
            if (ovDepts.length > 0) {
                findings.push(
                    t("insights.seatOverage", {
                        monthly: fmtMoney(tv.seatOverageCost, sym),
                        depts: ovDepts.map(d => `${esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department)} (+${fmtMoney(d.seatOverageCost, sym)})`).join(", ")
                    })
                );
            }
            if (tv.shelfwareCost > 0) {
                findings.push(
                    t("insights.shelfware", {
                        monthly: fmtMoney(tv.shelfwareCost, sym),
                        yearly: fmtMoney(tv.shelfwareCost * 12, sym)
                    })
                );
            }
            if (sim.onPremCluster.nodesRequired > 0) {
                const c = sim.onPremCluster;
                const cTier = window.SimulatorI18n ? window.SimulatorI18n.tierLabel(c.tier) : c.tier.name;
                findings.push(
                    t("insights.onPremSizing", {
                        nodes: c.nodesRequired,
                        tier: esc(cTier),
                        util: fmtNum(c.utilizationPct, 1),
                        cost: fmtMoney(c.totalMonthlyDisplay, sym),
                        elec: fmtMoney(c.monthlyElectricityDisplay, sym)
                    })
                );
            }
            const losingDepts = sim.processes.filter(p => p.netSavings < 0);
            if (losingDepts.length > 0) {
                findings.push(
                    t("insights.notWorth", {
                        depts: losingDepts.map(d => `${esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department)} (${fmtMoney(d.netSavings, sym)}${perMo})`).join(", ")
                    })
                );
            }
            const riskDepts = sim.processes.filter(p => p.fatigueRisk === "High" || p.fatigueRisk === "Oversight Gap");
            if (riskDepts.length > 0) {
                findings.push(
                    t("insights.fatigue", {
                        depts: riskDepts.map(d => `${esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department)} (${esc(t(`fatigue.${d.fatigueRisk}`))})`).join(", ")
                    })
                );
            }
            const nonZdrDepts = sim.processes.filter(p => p.zeroDataRetention === false);
            if (nonZdrDepts.length > 0) {
                findings.push(
                    t("insights.noZdr", {
                        depts: nonZdrDepts.map(d => {
                            const dn = esc(window.SimulatorI18n ? window.SimulatorI18n.procField(d, "department") : d.department);
                            return d.activeModelName ? `${dn} (${esc(d.activeModelName)})` : dn;
                        }).join(", ")
                    })
                );
            }
            if (tv.euAiActCount > 0) {
                findings.push(`<strong>EU AI Act:</strong> ${esc(t("kpi.euAiActSub", { count: tv.euAiActCount }))}`);
            }
        }

        const settingsRowsHtml = activeProcs.length === 0
            ? `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);">${esc(t("insights.empty"))}</td></tr>`
            : activeProcs.map(p => {
                const res = sim.processes.find(r => r.id === p.id);
                const prof = state.complexityProfiles[p.complexity] || state.complexityProfiles.standard;
                const dept = window.SimulatorI18n ? window.SimulatorI18n.procField(p, "department") : p.department;
                const name = window.SimulatorI18n ? window.SimulatorI18n.procField(p, "name") : p.name;
                const unit = window.SimulatorI18n ? window.SimulatorI18n.procField(p, "unitLabel") : p.unitLabel;
                const seatInfo = (p.deploymentMode === "seat" || p.deploymentMode === "hybrid")
                    ? `${fmtNum(p.processType === "seats" ? p.volume : p.seats)} (${p.activeUtilizationPct}%)`
                    : "\u2014";
                const calls = prof.agentSteps * (prof.subAgents || 1) * prof.retryMultiplier;
                const tokPerRun = Math.round((prof.inputTokensPerStep * (prof.contextGrowthFactor || 1) + prof.outputTokensPerStep * (prof.reasoningOutputMultiplier || 1)) * calls);
                return `
                <tr>
                    <td>
                        <strong>${esc(dept)}</strong><br>
                        <span style="color:var(--text-muted);font-size:0.76rem;">${esc(name)}</span>
                    </td>
                    <td>
                        ${fmtNum(p.volume)} ${esc(unit)}<br>
                        <span style="color:var(--text-muted);font-size:0.74rem;">${res ? `${fmtNum(res.monthlyRuns)} \u00b7 ${fmtNum(res.totalTokensMillions, 1)}M tok` : ""}</span>
                    </td>
                    <td><strong>${esc((window.SimulatorI18n && window.SimulatorI18n.hasKey(`compShort.${p.complexity}`)) ? t(`compShort.${p.complexity}`) : p.complexity.toUpperCase())}</strong><br><span style="color:var(--text-muted);font-size:0.73rem;">${fmtNum(calls, 1)}\u00d7 \u00b7 ~${fmtNum(tokPerRun)} tok</span></td>
                    <td>
                        <strong>${esc(fmtMode(p.deploymentMode))}</strong><br>
                        <span style="color:var(--text-muted);font-size:0.74rem;">${esc(describeModelOrPlan(p, state.pricing))}</span><br>
                        <span style="color:var(--text-muted);font-size:0.73rem;">${esc(seatInfo)}</span>
                    </td>
                    <td>
                        ${fmtDec(p.manualMinutesPerUnit)} ${esc(t("portfolio.minUnit"))}<br>
                        ${fmtNum(p.hitlReviewPct)}% \u00d7 ${fmtDec(p.hitlReviewMinutes)} ${esc(t("portfolio.minUnit"))}<br>
                        \u20ac${fmtNum(p.hourlyWageEur)}${esc(t("portfolio.hrUnit"))}
                    </td>
                    <td class="num">${fmtMoney(p.monthlyIntegrationOpsEur, "\u20ac")}${perMo}</td>
                    <td>${esc(fmtSensitivity(p.dataSensitivity))}</td>
                </tr>`;
            }).join("");

        const resultsRowsHtml = sim.processes.length === 0
            ? `<tr><td colspan="9" style="text-align:center;color:var(--text-muted);">${esc(t("insights.empty"))}</td></tr>`
            : sim.processes.map(r => {
                const netColor = r.netSavings >= 0 ? "var(--status-good)" : "var(--status-bad)";
                const dept = window.SimulatorI18n ? window.SimulatorI18n.procField(r, "department") : r.department;
                const name = window.SimulatorI18n ? window.SimulatorI18n.procField(r, "name") : r.name;
                return `
                <tr>
                    <td><strong>${esc(dept)}</strong><br><span style="color:var(--text-muted);font-size:0.74rem;">${esc(name)}</span></td>
                    <td class="num">${fmtMoney(r.baselineCost, sym)}</td>
                    <td class="num">${fmtMoney(r.aiCost, sym)}${r.cloudInfraCost > 0.5 ? `<br><span style="font-size:0.7rem;color:var(--text-muted);">${esc(t("portfolio.stackShort"))}: ${fmtMoney(r.cloudInfraCost, sym)}</span>` : ""}</td>
                    <td class="num num-nowrap">${fmtMoney(r.hitlCost, sym)}</td>
                    <td class="num num-nowrap">${fmtMoney(r.opsCost, sym)}</td>
                    <td class="num num-nowrap"><strong>${fmtMoney(r.totalAiScenario, sym)}</strong></td>
                    <td class="num" style="color:${netColor};font-weight:700;">${r.netSavings >= 0 ? "+" : ""}${fmtMoney(r.netSavings, sym)}</td>
                    <td class="num num-nowrap">${fmtNum(r.energyKwh.mid)} kWh<br><span style="font-size:0.72rem;color:var(--text-muted);">${fmtNum(r.co2Kg.mid, 1)} kg CO\u2082</span></td>
                    <td class="num">${r.dataControlScore}/100<br><span style="font-size:0.72rem;color:var(--text-muted);">${esc(t(`fatigue.${r.fatigueRisk}`))}</span></td>
                </tr>`;
            }).join("");

        const onPremBlock = sim.onPremCluster.nodesRequired > 0 ? `
            <div class="doc-section">
                <h3>${esc(t("rep.onPremTitle"))}</h3>
                <p class="doc-lead">${esc(t("rep.onPremLead"))}</p>
                <div class="table-wrap">
                    <table class="data-table">
                        <thead>
                            <tr>
                                <th>${esc(t("rep.colHardware"))}</th>
                                <th class="num">${esc(t("rep.colNodes"))}</th>
                                <th class="num">%</th>
                                <th class="num">CapEx${perMo}</th>
                                <th class="num">${esc(t("rep.colMaint"))}${perMo}</th>
                                <th class="num">${esc(t("rep.colPower"))}${perMo}</th>
                                <th class="num">Colo${perMo}</th>
                                <th class="num">MLOps${perMo}</th>
                                <th class="num">${esc(t("rep.colTotal"))}${perMo}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td><strong>${esc(onPremTierName)}</strong></td>
                                <td class="num">${sim.onPremCluster.nodesRequired}</td>
                                <td class="num">${fmtNum(sim.onPremCluster.utilizationPct, 1)}%</td>
                                <td class="num">${fmtMoney(SimulatorEngine.eurToDisplay(sim.onPremCluster.monthlyCapexEur, state.pricing, state.currency), sym)}</td>
                                <td class="num">${fmtMoney(SimulatorEngine.eurToDisplay(sim.onPremCluster.monthlyMaintenanceEur, state.pricing, state.currency), sym)}</td>
                                <td class="num">${fmtMoney(SimulatorEngine.eurToDisplay(sim.onPremCluster.monthlyElectricityEur, state.pricing, state.currency), sym)}</td>
                                <td class="num">${fmtMoney(SimulatorEngine.eurToDisplay(sim.onPremCluster.monthlyColocationEur, state.pricing, state.currency), sym)}</td>
                                <td class="num">${fmtMoney(SimulatorEngine.eurToDisplay(sim.onPremCluster.monthlyMlopsStaffEur, state.pricing, state.currency), sym)}</td>
                                <td class="num"><strong>${fmtMoney(sim.onPremCluster.totalMonthlyDisplay, sym)}</strong></td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>` : "";

        container.innerHTML = `
            <div class="doc-toolbar no-print">
                <div class="doc-toolbar-fields">
                    <div class="field-group">
                        <label class="field-label" for="inpReportTitle">${esc(t("rep.lblTitle"))}</label>
                        <input type="text" id="inpReportTitle" value="${esc(title)}" />
                    </div>
                    <div class="field-group">
                        <label class="field-label" for="inpReportAuthor">${esc(t("rep.lblAuthor"))}</label>
                        <input type="text" id="inpReportAuthor" value="${esc(preparedBy)}" />
                    </div>
                    <div class="field-group">
                        <label class="field-label" for="inpReportNotes">${esc(t("rep.lblNotes"))}</label>
                        <input type="text" id="inpReportNotes" value="${esc(notes)}" placeholder="${esc(t("rep.phNotes"))}" />
                    </div>
                </div>
                <div class="doc-toolbar-actions">
                    <button type="button" class="btn btn-primary" id="btnPrintReport">${esc(t("rep.btnPrint"))}</button>
                    <span class="print-hint">${esc(t("rep.printHint"))}</span>
                </div>
            </div>

            <article id="printableReport" class="doc-sheet">
                <header class="doc-cover">
                    <div class="doc-cover-top">
                        <div>
                            <div class="doc-kicker">${esc(brand.companyName)} · ${esc(t("rep.kicker"))}</div>
                            <h1 class="doc-title">${esc(title)}</h1>
                            <p class="doc-subtitle">${t("rep.preparedBy", { author: esc(preparedBy), date: esc(nowStr) })}</p>
                        </div>
                        <div class="doc-meta-box">
                            <div><strong>${esc(t("rep.metaCurrency"))}</strong> ${esc(state.currency)} (${esc(sym)})</div>
                            <div><strong>${esc(t("rep.metaActive"))}</strong> ${sim.activeCount} / ${state.processes.length}</div>
                            <div><strong>${esc(t("rep.metaBench"))}</strong> ${esc(state.pricing.meta.asOfDate)}</div>
                            <div><strong>${esc(t("rep.metaGrid"))}</strong> ${esc(gridName)}</div>
                        </div>
                    </div>
                    ${notes ? `<div class="doc-notes-banner"><strong>${esc(t("rep.notesBanner"))}</strong> ${esc(notes)}</div>` : ""}
                </header>

                <section class="doc-section">
                    <h2>${esc(t("rep.s1Title"))}</h2>
                    <p class="doc-lead">${esc(t("rep.s1Lead"))}</p>

                    <div class="doc-kpi-grid">
                        <div class="doc-kpi">
                            <div class="doc-kpi-label">${esc(t("kpi.tcoTitle"))}</div>
                            <div class="doc-kpi-val">${fmtMoney(tv.totalAiScenario, sym)}${perMo}</div>
                            <div class="doc-kpi-badge ${savingsPositive ? "badge-good" : "badge-bad"}">
                                ${savingsPositive ? esc(t("kpi.savesVsBase", { amount: fmtMoney(tv.netSavings, sym) })) : esc(t("kpi.costsMore", { amount: fmtMoney(Math.abs(tv.netSavings), sym) }))}
                            </div>
                            <p class="doc-kpi-explain">
                                ${esc(t("kpi.tcoSub", { annual: fmtMoney(tv.totalAiScenario * 12, sym), ai: tv.cloudInfraCost > 0.5 ? `${fmtMoney(tv.llmCost, sym)} + ${t("portfolio.stackShort")} ${fmtMoney(tv.cloudInfraCost, sym)}` : fmtMoney(tv.aiCost, sym), hitl: fmtMoney(tv.hitlCost, sym), ops: fmtMoney(tv.opsCost, sym), payback: "", cluster: "" }))}
                            </p>
                        </div>

                        <div class="doc-kpi">
                            <div class="doc-kpi-label">${esc(t("kpi.energyTitle"))}</div>
                            <div class="doc-kpi-val">${fmtNum(tv.energyKwh.mid)} kWh${perMo}</div>
                            <div class="doc-kpi-badge badge-info">${esc(t("kpi.co2PerMo", { co2: fmtNum(tv.co2Kg.mid, 1) }))}</div>
                            <p class="doc-kpi-explain">
                                ${esc(t("kpi.energySub", { low: fmtNum(tv.energyKwh.low), high: fmtNum(tv.energyKwh.high), co2Low: fmtNum(tv.co2Kg.low, 1), co2High: fmtNum(tv.co2Kg.high, 1), homes: fmtNum(tv.energyKwh.mid / 290, 1) }))}
                            </p>
                        </div>

                        <div class="doc-kpi">
                            <div class="doc-kpi-label">${esc(t("kpi.dataTitle"))}</div>
                            <div class="doc-kpi-val">${tv.dataControlScore} / 100</div>
                            <div class="doc-kpi-badge ${tv.dataControlScore >= 85 ? "badge-good" : tv.dataControlScore >= 70 ? "badge-info" : "badge-warn"}">
                                ${tv.dataControlScore >= 85 ? esc(t("kpi.highSov")) : tv.dataControlScore >= 70 ? esc(t("kpi.managedCloud")) : esc(t("kpi.govReview"))}
                            </div>
                            <p class="doc-kpi-explain">
                                ${esc((() => {
                                    const parts = [];
                                    if (tv.euAiActCount > 0) parts.push(t("kpi.euAiActSub", { count: tv.euAiActCount }));
                                    if (tv.nonZdrCount > 0) parts.push(t("kpi.nonZdrSub", { count: tv.nonZdrCount }));
                                    return parts.length > 0 ? parts.join(" ") : t("kpi.zeroRetentionSub");
                                })())}
                            </p>
                        </div>

                        <div class="doc-kpi">
                            <div class="doc-kpi-label">${esc(t("kpi.humanTitle"))}</div>
                            <div class="doc-kpi-val">${tv.fteFreed >= 0 ? "+" : ""}${fmtNum(tv.fteFreed, 1)} FTE</div>
                            <div class="doc-kpi-badge ${tv.highFatigueCount > 0 ? "badge-warn" : "badge-good"}">
                                ${tv.highFatigueCount > 0 ? esc(t("kpi.reviewFlags", { count: tv.highFatigueCount })) : esc(t("kpi.balancedOversight"))}
                            </div>
                            <p class="doc-kpi-explain">
                                ${esc(t("kpi.humanSub", { freed: fmtNum(tv.netHoursFreed), hitl: fmtNum(tv.hitlHours) }))}
                            </p>
                        </div>
                    </div>
                </section>

                <section class="doc-section">
                    <h2>${esc(t("rep.s2Title"))}</h2>
                    <ul class="doc-findings-list">
                        ${findings.map(f => `<li>${f}</li>`).join("")}
                    </ul>
                </section>

                <section class="doc-section">
                    <h2>${esc(t("rep.s3Title"))}</h2>
                    <div class="doc-chart-grid">
                        <div class="doc-chart-box">
                            <h4>${esc(t("chart.baselineTitle"))}</h4>
                            <div class="chart-legend">
                                <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-ai)"></span>${esc(t("chart.legendAi"))}</span>
                                <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-cloud-infra)"></span>${esc(t("chart.legendCloudInfra"))}</span>
                                <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-hitl)"></span>${esc(t("chart.legendHitl"))}</span>
                                <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-ops)"></span>${esc(t("chart.legendOps"))}</span>
                                <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-baseline)"></span>${esc(t("chart.legendBaseline"))}</span>
                            </div>
                            <div id="reportChartBaseline"></div>
                        </div>
                        <div class="doc-chart-box">
                            <h4>${esc(t("chart.deptTitle"))}</h4>
                            <div id="reportChartDepts"></div>
                        </div>
                    </div>
                </section>

                ${cf ? `
                <section class="doc-section">
                    <h2>${esc(t("rep.s3bTitle"))}</h2>
                    <p class="doc-lead">
                        ${esc(t("cf.cashOutTitle"))}: <strong>${fmtMoney(cf.total3YrCashOut, sym)}</strong> \u00b7
                        ${esc(t("cf.paybackTitle"))}: <strong>${esc(cf.paybackLabel)}</strong> \u00b7
                        ${esc(t("cf.netValueTitle", { pct: cf.laborRealizationPct }))}: <strong>${cf.cumulative36m >= 0 ? "+" : ""}${fmtMoney(cf.cumulative36m, sym)} (${t("cf.roiBadge", { pct: Math.round(cf.roi3YearPct) })})</strong>.
                    </p>
                    <div class="doc-chart-box" style="margin-bottom:0.9rem;">
                        <h4>${esc(t("cf.chartTitle"))}</h4>
                        <div id="reportChartCashFlow"></div>
                    </div>
                    <div class="table-wrap">
                        <table class="data-table doc-compact-table">
                            <thead>
                                <tr>
                                    <th>${esc(t("cf.colPeriod"))}</th>
                                    <th class="num">${esc(t("cf.colCashOut"))}</th>
                                    <th class="num">${esc(t("cf.colRealized"))}</th>
                                    <th class="num">${esc(t("cf.colNet"))}</th>
                                    <th class="num">${esc(t("cf.colEnding"))}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${cf.years.map(y => `
                                <tr>
                                    <td><strong>${esc(y.label)}</strong></td>
                                    <td class="num">${fmtMoney(y.cashOut, sym)}</td>
                                    <td class="num">${fmtMoney(y.realizedLabor, sym)}</td>
                                    <td class="num">${y.net >= 0 ? "+" : ""}${fmtMoney(y.net, sym)}</td>
                                    <td class="num"><strong>${y.endingCumulative >= 0 ? "+" : ""}${fmtMoney(y.endingCumulative, sym)}</strong></td>
                                </tr>`).join("")}
                                <tr class="doc-total-row">
                                    <td><strong>${esc(t("cf.total3yr"))}</strong></td>
                                    <td class="num"><strong>${fmtMoney(cf.total3YrCashOut, sym)}</strong></td>
                                    <td class="num"><strong>${fmtMoney(cf.total3YrRealizedLabor, sym)}</strong></td>
                                    <td class="num"><strong>${cf.cumulative36m >= 0 ? "+" : ""}${fmtMoney(cf.cumulative36m, sym)}</strong></td>
                                    <td class="num"><strong>${esc(t("cf.roiBadge", { pct: Math.round(cf.roi3YearPct) }))}</strong></td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </section>` : ""}

                <section class="doc-section">
                    <h2>${esc(t("rep.s4Title"))}</h2>
                    <p class="doc-lead">${esc(t("rep.s4Lead"))}</p>
                    <div class="table-wrap">
                        <table class="data-table doc-compact-table">
                            <thead>
                                <tr>
                                    <th>${esc(t("sc.colDeptProc"))}</th>
                                    <th class="num">${esc(t("chart.humanBaseline"))}</th>
                                    <th class="num">AI</th>
                                    <th class="num">HITL</th>
                                    <th class="num">IT Ops</th>
                                    <th class="num">TCO</th>
                                    <th class="num">${esc(t("rep.colDelta"))}</th>
                                    <th class="num">kWh / CO\u2082</th>
                                    <th class="num">${esc(t("rep.colControl"))}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${resultsRowsHtml}
                                ${sim.processes.length > 0 ? `
                                <tr class="doc-total-row">
                                    <td><strong>${esc(t("rep.entTotal"))}</strong></td>
                                    <td class="num num-nowrap"><strong>${fmtMoney(tv.baselineCost, sym)}</strong></td>
                                    <td class="num num-nowrap"><strong>${fmtMoney(tv.aiCost, sym)}</strong></td>
                                    <td class="num num-nowrap"><strong>${fmtMoney(tv.hitlCost, sym)}</strong></td>
                                    <td class="num num-nowrap"><strong>${fmtMoney(tv.opsCost, sym)}</strong></td>
                                    <td class="num num-nowrap"><strong>${fmtMoney(tv.totalAiScenario, sym)}</strong></td>
                                    <td class="num"><strong>${tv.netSavings >= 0 ? "+" : ""}${fmtMoney(tv.netSavings, sym)}</strong></td>
                                    <td class="num num-nowrap"><strong>${fmtNum(tv.energyKwh.mid)} kWh</strong><br><span style="font-size:0.72rem;color:var(--text-muted);">${fmtNum(tv.co2Kg.mid, 1)} kg CO\u2082</span></td>
                                    <td class="num"><strong>${tv.dataControlScore}/100</strong></td>
                                </tr>` : ""}
                            </tbody>
                        </table>
                    </div>
                </section>

                ${onPremBlock}

                <section class="doc-section doc-page-break-before">
                    <h2>${esc(t("rep.s5Title"))}</h2>
                    <p class="doc-lead">${esc(t("rep.s5Lead"))}</p>

                    <h3>${esc(t("rep.s51Title"))}</h3>
                    <div class="doc-meta-grid">
                        <div><strong>${esc(t("rep.metaCurrency"))}</strong> ${esc(state.currency)} (1 USD = \u20ac${fmtNum(g.usdToEurRate, 4)})</div>
                        <div><strong>${esc(t("rep.metaGrid"))}</strong> ${esc(gridName)}</div>
                        <div><strong>${esc(t("set.carbon"))}:</strong> ${fmtNum(g.gridCarbonGCo2PerKwh)} gCO\u2082e / kWh</div>
                        <div><strong>${esc(t("set.elec"))}:</strong> \u20ac${fmtNum(g.electricityEurPerKwh, 2)} / kWh</div>
                        <div><strong>PUE:</strong> Cloud ${fmtNum(g.cloudPue, 2)} \u00b7 On-Prem ${fmtNum((typeof onPremTier.pue === "number" && onPremTier.pue > 0) ? onPremTier.pue : g.onPremPue, 2)}</div>
                        <div><strong>${esc(t("set.cache"))}:</strong> ${g.promptCacheHitRatioPct}% (${esc(t("rep.cacheWriteShort", { pct: g.promptCacheWriteRatioPct ?? 10, mult: fmtNum(g.promptCacheWriteMultiplier ?? 1.25, 2) }))})</div>
                        <div><strong>${esc(t("chart.legendCloudInfra"))}:</strong> ${state.includeCloudInfra !== false ? esc(t("rep.stackOn")) : esc(t("rep.stackOff"))}</div>
                        <div><strong>EU API:</strong> +${g.euRegionalApiSurchargePct}%</div>
                        <div><strong>On-Premise:</strong> ${esc(onPremTierName)} (${fmtMoney(onPremTier.capexEur, "\u20ac")} CapEx, ${onPremTier.depreciationYears} ${esc(t("rep.yearsShort"))}, ${onPremTier.annualMaintenancePct}% ${esc(t("rep.colMaint"))}, ${fmtNum(onPremTier.mlopsFteRequired, 3).replace(/[,.]?0+$/, "")} MLOps FTE)</div>
                    </div>

                    <h3>${esc(t("rep.s52Title"))}</h3>
                    <div class="table-wrap">
                        <table class="data-table doc-compact-table">
                            <thead>
                                <tr>
                                    <th>${esc(t("sc.colDeptProc"))}</th>
                                    <th>${esc(t("rep.colVolume"))}</th>
                                    <th>${esc(t("rep.colComplexity"))}</th>
                                    <th>${esc(t("portfolio.deployModel"))}</th>
                                    <th>HITL</th>
                                    <th class="num">IT Ops</th>
                                    <th>${esc(t("portfolio.dataSensitivity"))}</th>
                                </tr>
                            </thead>
                            <tbody>${settingsRowsHtml}</tbody>
                        </table>
                    </div>
                </section>

                <section class="doc-disclaimer-box" aria-label="${esc(t("disclaimer.title"))}">
                    <h4>${esc(t("disclaimer.title"))}</h4>
                    <p>${esc(t("disclaimer.body", { date: state.pricing.meta.asOfDate }))}</p>
                </section>

                <footer class="doc-footer">
                    <div>${t("rep.footer", { date: esc(state.pricing.meta.asOfDate) })}</div>
                    <div class="no-print" style="margin-top:0.45rem;font-weight:600;color:var(--text-secondary);">${esc(copyrightLine)}</div>
                </footer>
            </article>
        `;

        SimulatorCharts.renderBaselineVsAiChart(container.querySelector("#reportChartBaseline"), sim);
        SimulatorCharts.renderDepartmentChart(container.querySelector("#reportChartDepts"), sim);
        if (cf && window.SimulatorCashFlow) {
            window.SimulatorCashFlow.renderSvgChart(container.querySelector("#reportChartCashFlow"), cf, sym);
        }

        const inpTitle = container.querySelector("#inpReportTitle");
        const inpAuthor = container.querySelector("#inpReportAuthor");
        const inpNotes = container.querySelector("#inpReportNotes");

        const syncCover = () => {
            state.scenarioTitle = inpTitle.value;
            state.scenarioPreparedBy = inpAuthor.value;
            state.scenarioNotes = inpNotes.value;
            const tEl = container.querySelector(".doc-title");
            const sEl = container.querySelector(".doc-subtitle");
            if (tEl) tEl.textContent = state.scenarioTitle.trim() || t("app.title");
            if (sEl) sEl.innerHTML = t("rep.preparedBy", { author: esc(state.scenarioPreparedBy.trim() || brand.companyName), date: esc(nowStr) });
            let banner = container.querySelector(".doc-notes-banner");
            if (state.scenarioNotes.trim()) {
                if (!banner) {
                    banner = document.createElement("div");
                    banner.className = "doc-notes-banner";
                    container.querySelector(".doc-cover").appendChild(banner);
                }
                banner.innerHTML = `<strong>${esc(t("rep.notesBanner"))}</strong> ${esc(state.scenarioNotes.trim())}`;
            } else if (banner) {
                banner.remove();
            }
        };

        inpTitle.addEventListener("input", syncCover);
        inpAuthor.addEventListener("input", syncCover);
        inpNotes.addEventListener("input", syncCover);

        const updateChrome = () => {
            if (window.SimulatorPrint) {
                window.SimulatorPrint.setPageChrome({
                    docTitle: (state.scenarioTitle && state.scenarioTitle.trim()) ? state.scenarioTitle.trim() : t("print.docReport"),
                    companyLabel: brand.companyName
                });
            }
        };
        updateChrome();
        inpTitle.addEventListener("input", updateChrome);

        const btnPrint = container.querySelector("#btnPrintReport");
        if (btnPrint) {
            btnPrint.addEventListener("click", () => {
                updateChrome();
                document.body.setAttribute("data-print-target", "report");
                window.print();
            });
        }
    }

    return { render };
})();
