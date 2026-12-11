/**
 * AI True-Cost Simulator -- Scenario A vs. Scenario B Comparator (v3.2.4)
 * Fully localized via SimulatorI18n with unified locale-aware currency formatting.
 */

window.SimulatorScenarioCompare = (function () {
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

    function fmtSignedMoney(val, sym) {
        if (window.SimulatorI18n) return window.SimulatorI18n.fmtSignedMoney(val, sym);
        if (Math.abs(val) < 0.5) return `${sym}0`;
        const sign = val > 0 ? "+" : "-";
        return `${sign}${sym}${Math.round(Math.abs(val)).toLocaleString("en-US")}`;
    }

    function fmtNum(val, dec) {
        if (window.SimulatorI18n) return window.SimulatorI18n.fmtNumber(val, dec);
        return typeof dec === "number" ? Number(val).toFixed(dec) : Math.round(val).toLocaleString("en-US");
    }

    function fmtMode(mode) {
        const key = `mode.${mode}`;
        return (window.SimulatorI18n && window.SimulatorI18n.hasKey(key)) ? t(key) : mode;
    }

    function cleanLegendLabel(prefix, title) {
        const txt = String(title || "").trim();
        const re = new RegExp(`^${prefix}\\s*[:\\-\u2013\u2014]?\\s*`, "i");
        const stripped = txt.replace(re, "").trim();
        return stripped ? `${prefix}: ${stripped}` : prefix;
    }

    function captureSnapshot(liveState, customLabel) {
        return {
            mode: "snapshot",
            sourceLabel: "Pinned Snapshot",
            fileName: null,
            capturedAt: new Date().toISOString(),
            scenarioTitle: customLabel || liveState.scenarioTitle || "Pinned Portfolio",
            scenarioPreparedBy: liveState.scenarioPreparedBy || "",
            scenarioNotes: liveState.scenarioNotes || "",
            gridPresetId: liveState.gridPresetId,
            onPremTierId: liveState.onPremTierId,
            includeCloudInfra: liveState.includeCloudInfra !== false,
            pricing: structuredClone(liveState.pricing),
            processes: structuredClone(liveState.processes),
            cashFlow: liveState.cashFlow
                ? structuredClone(liveState.cashFlow)
                : (window.SimulatorCashFlow ? structuredClone(window.SimulatorCashFlow.DEFAULT_SETTINGS) : null)
        };
    }

    /**
     * Captures the current live portfolio for an apples-to-apples cash comparison
     * against All-Local: ensures any on-premise GPU server already present in Scenario A
     * uses the exact same Month-0 CapEx accounting as Scenario B (zero CapEx/depreciation asymmetry).
     */
    function captureCurrentForLocalComparison(liveState, customLabel) {
        const snap = captureSnapshot(liveState, customLabel || `${liveState.scenarioTitle || "Portfolio"} (A)`);
        snap.cashFlow = Object.assign({}, snap.cashFlow || {}, {
            includeOnPremCapexUpfront: true
        });
        return snap;
    }

    function captureAllLocalAlternative(liveState) {
        const snap = captureSnapshot(liveState, t("sc.allLocalTitle"));
        snap.sourceLabel = "Generated Local On-Prem";
        snap.processes = snap.processes.map(p => {
            if (!p.enabled) return p;
            return Object.assign({}, p, { deploymentMode: "onprem" });
        });
        snap.cashFlow = Object.assign({}, snap.cashFlow || {}, {
            includeOnPremCapexUpfront: true
        });
        return snap;
    }

    function parseUploadedScenario(parsed, liveState, fileName) {
        if (!parsed || typeof parsed !== "object") {
            throw new Error("Invalid JSON file.");
        }
        const hasV2Procs = Array.isArray(parsed.processes) && parsed.processes.length > 0;
        const hasV1Depts = Array.isArray(parsed.departments);

        if (!hasV2Procs && !hasV1Depts) {
            throw new Error("Unrecognized scenario JSON format (missing processes/departments).");
        }

        const rawPricing = (parsed.pricingOverrides && parsed.pricingOverrides.global && Array.isArray(parsed.pricingOverrides.apiModels))
            ? parsed.pricingOverrides
            : liveState.pricing;
        const basePricing = SimulatorEngine.migratePricingSchema(rawPricing, liveState.defaultPricing || liveState.pricing);

        let gridPresetId = liveState.gridPresetId;
        if (typeof parsed.gridPresetId === "string" && basePricing.gridPresets.some(g => g.id === parsed.gridPresetId)) {
            gridPresetId = parsed.gridPresetId;
            if (!parsed.pricingOverrides) {
                const preset = basePricing.gridPresets.find(g => g.id === gridPresetId);
                if (preset) {
                    basePricing.global.gridCarbonGCo2PerKwh = preset.carbon;
                    basePricing.global.electricityEurPerKwh = preset.electricityEur;
                    basePricing.global.gridRegionName = preset.label;
                }
            }
        }

        const onPremTierId = (typeof parsed.onPremTierId === "string" && basePricing.onPremiseTiers.some(tr => tr.id === parsed.onPremTierId))
            ? parsed.onPremTierId
            : liveState.onPremTierId;

        const baseTemplates = (liveState.defaultTemplates && liveState.defaultTemplates.length)
            ? liveState.defaultTemplates
            : liveState.processes;
        const processes = SimulatorEngine.normalizeScenarioProcesses(parsed, basePricing, baseTemplates);

        const defaultCf = window.SimulatorCashFlow
            ? structuredClone(window.SimulatorCashFlow.DEFAULT_SETTINGS)
            : { implementationEur: 25000, trainingEur: 10000, rampMonths: 6, startAdoptionPct: 15, laborRealizationPct: 30, includeOnPremCapexUpfront: false };

        const cashFlow = (parsed.cashFlow && typeof parsed.cashFlow === "object")
            ? Object.assign({}, defaultCf, parsed.cashFlow)
            : defaultCf;

        const fallbackTitle = fileName ? fileName.replace(/\.json$/i, "") : "Uploaded Scenario";

        return {
            mode: "uploaded",
            sourceLabel: fileName ? `File: ${fileName}` : "Uploaded JSON",
            fileName: fileName || null,
            capturedAt: parsed.exportedAt || new Date().toISOString(),
            scenarioTitle: (typeof parsed.scenarioTitle === "string" && parsed.scenarioTitle.trim())
                ? parsed.scenarioTitle.trim()
                : fallbackTitle,
            scenarioPreparedBy: parsed.scenarioPreparedBy || "",
            scenarioNotes: parsed.scenarioNotes || "",
            gridPresetId,
            onPremTierId,
            includeCloudInfra: typeof parsed.includeCloudInfra === "boolean" ? parsed.includeCloudInfra : (liveState.includeCloudInfra !== false),
            pricing: basePricing,
            processes,
            cashFlow
        };
    }

    function evaluateSlot(slot, liveState) {
        if (!slot) return null;

        const isLive = slot.mode === "live";
        const pricing = isLive ? liveState.pricing : slot.pricing;
        const processes = isLive ? liveState.processes : slot.processes;
        const onPremTierId = isLive ? liveState.onPremTierId : slot.onPremTierId;
        const gridPresetId = isLive ? liveState.gridPresetId : slot.gridPresetId;
        const includeCloudInfra = isLive ? (liveState.includeCloudInfra !== false) : (slot.includeCloudInfra !== false);
        const cashFlow = isLive ? liveState.cashFlow : slot.cashFlow;
        const currency = liveState.currency || "EUR";

        const sim = SimulatorEngine.simulatePortfolio(
            processes,
            pricing,
            liveState.complexityProfiles,
            { currency, onPremTierId, includeCloudInfra }
        );

        const evalState = {
            pricing,
            processes,
            currency,
            onPremTierId,
            cashFlow
        };

        const cf = window.SimulatorCashFlow
            ? window.SimulatorCashFlow.calculate(sim, evalState)
            : null;

        const onPremTier = pricing.onPremiseTiers.find(tr => tr.id === onPremTierId) || pricing.onPremiseTiers[0];
        const gridPreset = pricing.gridPresets.find(g => g.id === gridPresetId);

        return {
            mode: slot.mode,
            sourceLabel: isLive ? "Live Portfolio" : (slot.sourceLabel || "Snapshot"),
            title: isLive ? (liveState.scenarioTitle || "Current Live Portfolio") : (slot.scenarioTitle || "Scenario"),
            gridRegionName: (gridPreset && window.SimulatorI18n) ? window.SimulatorI18n.gridLabel(gridPreset) : pricing.global.gridRegionName,
            onPremTierName: (onPremTier && window.SimulatorI18n) ? window.SimulatorI18n.tierLabel(onPremTier) : (onPremTier ? onPremTier.name : onPremTierId),
            processes,
            sim,
            cf
        };
    }

    function findCashOutCrossover(cfA, cfB) {
        if (!cfA || !cfB || !cfA.monthlySeries || !cfB.monthlySeries) return null;
        for (let m = 1; m <= 36; m++) {
            const dPrev = cfB.monthlySeries[m - 1].cumulativeCashOut - cfA.monthlySeries[m - 1].cumulativeCashOut;
            const dCurr = cfB.monthlySeries[m].cumulativeCashOut - cfA.monthlySeries[m].cumulativeCashOut;
            if ((dPrev > 0 && dCurr <= 0) || (dPrev < 0 && dCurr >= 0)) {
                const denom = Math.abs(dPrev) + Math.abs(dCurr);
                const frac = denom > 0 ? Math.abs(dPrev) / denom : 0;
                const month = (m - 1) + frac;
                const valA = cfA.monthlySeries[m - 1].cumulativeCashOut + (cfA.monthlySeries[m].cumulativeCashOut - cfA.monthlySeries[m - 1].cumulativeCashOut) * frac;
                const cheaperAfter = dCurr <= 0 ? "B" : "A";
                return { month, value: valA, cheaperAfter };
            }
        }
        return null;
    }

    function computeComparison(evalA, evalB) {
        if (!evalA || !evalB) return null;

        const a = evalA.sim.totals;
        const b = evalB.sim.totals;
        const cfA = evalA.cf;
        const cfB = evalB.cf;

        const cashOutCrossover = findCashOutCrossover(cfA, cfB);

        const deltas = {
            llmCost: (b.llmCost ?? b.aiCost) - (a.llmCost ?? a.aiCost),
            cloudInfraCost: (b.cloudInfraCost || 0) - (a.cloudInfraCost || 0),
            seatOverageCost: (b.seatOverageCost || 0) - (a.seatOverageCost || 0),
            aiCost: b.aiCost - a.aiCost,
            hitlCost: b.hitlCost - a.hitlCost,
            opsCost: b.opsCost - a.opsCost,
            totalAiScenario: b.totalAiScenario - a.totalAiScenario,
            baselineCost: b.baselineCost - a.baselineCost,
            netSavings: b.netSavings - a.netSavings,
            shelfwareCost: b.shelfwareCost - a.shelfwareCost,
            energyKwhMid: b.energyKwh.mid - a.energyKwh.mid,
            co2KgMid: b.co2Kg.mid - a.co2Kg.mid,
            dataControlScore: b.dataControlScore - a.dataControlScore,
            fteFreed: b.fteFreed - a.fteFreed,
            upfront: (cfA && cfB) ? (cfB.totalUpfront - cfA.totalUpfront) : 0,
            total3YrCashOut: (cfA && cfB) ? (cfB.total3YrCashOut - cfA.total3YrCashOut) : 0,
            cumulative36m: (cfA && cfB) ? (cfB.cumulative36m - cfA.cumulative36m) : 0,
            roi3YearPct: (cfA && cfB) ? (cfB.roi3YearPct - cfA.roi3YearPct) : 0,
            paybackMonths: (cfA && cfB && cfA.paybackMonths !== null && cfB.paybackMonths !== null)
                ? (cfB.paybackMonths - cfA.paybackMonths)
                : null
        };

        const mapA = {};
        const mapB = {};
        const procA = {};
        const procB = {};
        const orderedIds = [];
        const seen = new Set();

        evalA.sim.processes.forEach(r => { mapA[r.id] = r; if (!seen.has(r.id)) { seen.add(r.id); orderedIds.push(r.id); } });
        evalB.sim.processes.forEach(r => { mapB[r.id] = r; if (!seen.has(r.id)) { seen.add(r.id); orderedIds.push(r.id); } });
        evalA.processes.forEach(p => { procA[p.id] = p; });
        evalB.processes.forEach(p => { procB[p.id] = p; });

        const departmentDiffs = orderedIds.map(id => {
            const ra = mapA[id] || null;
            const rb = mapB[id] || null;
            const ref = rb || ra;
            const pa = procA[id];
            const pb = procB[id];

            let statusKey = "sc.statusChanged";
            if (ra && !rb) statusKey = "sc.statusOnlyA";
            else if (!ra && rb) statusKey = "sc.statusOnlyB";
            else if (
                Math.abs((rb.totalAiScenario || 0) - (ra.totalAiScenario || 0)) < 0.5 &&
                ra.deploymentMode === rb.deploymentMode &&
                (pa && pb && pa.volume === pb.volume)
            ) {
                statusKey = "sc.statusUnchanged";
            }

            const locDept = window.SimulatorI18n ? window.SimulatorI18n.procField(ref, "department") : ref.department;
            const locName = window.SimulatorI18n ? window.SimulatorI18n.procField(ref, "name") : ref.name;

            return {
                id,
                department: locDept,
                name: locName,
                statusKey,
                status: t(statusKey),
                modeA: ra ? fmtMode(ra.deploymentMode) : "\u2014",
                modeB: rb ? fmtMode(rb.deploymentMode) : "\u2014",
                tcoA: ra ? ra.totalAiScenario : 0,
                tcoB: rb ? rb.totalAiScenario : 0,
                tcoDelta: (rb ? rb.totalAiScenario : 0) - (ra ? ra.totalAiScenario : 0),
                savingsA: ra ? ra.netSavings : 0,
                savingsB: rb ? rb.netSavings : 0,
                savingsDelta: (rb ? rb.netSavings : 0) - (ra ? ra.netSavings : 0),
                co2Delta: (rb ? rb.co2Kg.mid : 0) - (ra ? ra.co2Kg.mid : 0),
                controlDelta: (rb ? rb.dataControlScore : 0) - (ra ? ra.dataControlScore : 0)
            };
        });

        return {
            symbol: evalA.sim.symbol,
            evalA,
            evalB,
            deltas,
            cashOutCrossover,
            departmentDiffs
        };
    }

    function renderOverlayCashFlowSvg(container, comp, viewMode) {
        if (!container || !comp || !comp.evalA.cf || !comp.evalB.cf) return;

        const mode = viewMode === "netvalue" ? "netvalue" : "cashout";
        const cfA = comp.evalA.cf;
        const cfB = comp.evalB.cf;
        const sym = comp.symbol;

        const w = 800, h = 310;
        const pad = { top: 30, right: 124, bottom: 44, left: 96 };
        const plotW = w - pad.left - pad.right;
        const plotH = h - pad.top - pad.bottom;

        const field = mode === "cashout" ? "cumulativeCashOut" : "cumulative";
        const endValA = mode === "cashout" ? cfA.total3YrCashOut : cfA.cumulative36m;
        const endValB = mode === "cashout" ? cfB.total3YrCashOut : cfB.cumulative36m;

        const allVals = [
            0,
            ...cfA.monthlySeries.map(p => p[field]),
            ...cfB.monthlySeries.map(p => p[field])
        ];

        let minY = mode === "cashout" ? 0 : Math.min(...allVals);
        let maxY = Math.max(...allVals);
        if (maxY - minY < 100) { minY = mode === "cashout" ? 0 : -1000; maxY = 1000; }
        const span = maxY - minY;
        if (mode !== "cashout") minY -= span * 0.10;
        maxY += span * 0.14;

        const xPos = m => pad.left + (m / 36) * plotW;
        const yPos = v => pad.top + plotH - ((v - minY) / (maxY - minY)) * plotH;
        const yZero = yPos(0);

        let gridSvg = "";
        for (let i = 0; i <= 4; i++) {
            const val = minY + ((maxY - minY) / 4) * i;
            const y = yPos(val);
            gridSvg += `
                <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${w - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border-subtle)" stroke-width="1" />
                <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-muted)" font-size="10.5" font-family="var(--font-mono)">${fmtMoney(val, sym)}</text>
            `;
        }

        const zeroLineSvg = mode === "netvalue" ? `
            <line x1="${pad.left}" y1="${yZero.toFixed(1)}" x2="${w - pad.right}" y2="${yZero.toFixed(1)}" stroke="var(--text-secondary)" stroke-width="1.5" stroke-dasharray="5,4" />
            <text x="${(w - pad.right - 4).toFixed(1)}" y="${(yZero - 5).toFixed(1)}" text-anchor="end" fill="var(--text-secondary)" font-size="10.5" font-weight="700">${t("cf.breakEven", { sym })}</text>
        ` : "";

        const pathA = cfA.monthlySeries
            .map((pt, i) => `${i === 0 ? "M" : "L"} ${xPos(pt.month).toFixed(1)} ${yPos(pt[field]).toFixed(1)}`)
            .join(" ");
        const pathB = cfB.monthlySeries
            .map((pt, i) => `${i === 0 ? "M" : "L"} ${xPos(pt.month).toFixed(1)} ${yPos(pt[field]).toFixed(1)}`)
            .join(" ");

        const milestones = [0, 6, 12, 18, 24, 30, 36];
        const xTicks = milestones.map(m => `
            <text x="${xPos(m).toFixed(1)}" y="${h - 14}" text-anchor="middle" fill="var(--text-secondary)" font-size="11" font-family="var(--font-mono)">M${m}</text>
            <circle cx="${xPos(m).toFixed(1)}" cy="${yPos(cfA.monthlySeries[m][field]).toFixed(1)}" r="3.4" fill="var(--chart-ai)" />
            <circle cx="${xPos(m).toFixed(1)}" cy="${yPos(cfB.monthlySeries[m][field]).toFixed(1)}" r="3.4" fill="var(--chart-onprem)" />
        `).join("");

        let calloutsSvg = "";
        if (mode === "cashout") {
            const m0A = cfA.totalUpfront;
            const m0B = cfB.totalUpfront;
            // Place higher Month-0 label ABOVE its dot and lower Month-0 label BELOW its dot so neither crosses the upward lines
            const aIsHigher = m0A >= m0B;
            const y0A = aIsHigher ? Math.max(pad.top + 12, yPos(m0A) - 10) : Math.min(h - pad.bottom - 4, yPos(m0A) + 15);
            const y0B = aIsHigher ? Math.min(h - pad.bottom - 4, yPos(m0B) + 15) : Math.max(pad.top + 12, yPos(m0B) - 10);
            calloutsSvg += `
                <text x="${(pad.left + 4).toFixed(1)}" y="${y0A.toFixed(1)}" fill="var(--chart-ai)" font-size="10" font-weight="700" font-family="var(--font-mono)" style="paint-order:stroke;stroke:var(--bg-surface);stroke-width:3.5px;stroke-linejoin:round;">M0 A: ${fmtMoney(m0A, sym)}</text>
                <text x="${(pad.left + 4).toFixed(1)}" y="${y0B.toFixed(1)}" fill="var(--chart-onprem)" font-size="10" font-weight="700" font-family="var(--font-mono)" style="paint-order:stroke;stroke:var(--bg-surface);stroke-width:3.5px;stroke-linejoin:round;">M0 B: ${fmtMoney(m0B, sym)}</text>
            `;

            if (comp.cashOutCrossover) {
                const cx = xPos(comp.cashOutCrossover.month);
                const cy = yPos(comp.cashOutCrossover.value);
                const boxY = Math.max(pad.top + 14, cy - 30);
                // Keep label anchored cleanly inside the plot when crossover occurs early (< Month 9)
                const anchor = comp.cashOutCrossover.month < 8 ? "start" : (comp.cashOutCrossover.month > 28 ? "end" : "middle");
                const tx = anchor === "start" ? Math.max(pad.left + 4, cx - 28) : (anchor === "end" ? Math.min(w - pad.right - 4, cx + 28) : cx);
                calloutsSvg += `
                    <line x1="${cx.toFixed(1)}" y1="${pad.top}" x2="${cx.toFixed(1)}" y2="${(h - pad.bottom).toFixed(1)}" stroke="var(--status-good)" stroke-width="1.3" stroke-dasharray="4,3" opacity="0.8" />
                    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" fill="var(--status-good)" stroke="var(--bg-surface)" stroke-width="2" />
                    <text x="${tx.toFixed(1)}" y="${boxY.toFixed(1)}" text-anchor="${anchor}" fill="var(--status-good)" font-size="11" font-weight="800" style="paint-order:stroke;stroke:var(--bg-surface);stroke-width:4px;stroke-linejoin:round;">${esc(t("sc.crossoverMarker", { m: fmtNum(comp.cashOutCrossover.month, 1), who: comp.cashOutCrossover.cheaperAfter }))}</text>
                `;
            }
        } else {
            if (cfA.paybackMonths !== null && cfA.paybackMonths > 0 && cfA.paybackMonths <= 36) {
                const px = xPos(cfA.paybackMonths);
                calloutsSvg += `
                    <circle cx="${px.toFixed(1)}" cy="${yZero.toFixed(1)}" r="5.5" fill="var(--chart-ai)" stroke="var(--bg-surface)" stroke-width="2" />
                    <text x="${px.toFixed(1)}" y="${Math.max(pad.top + 12, yZero - 14).toFixed(1)}" text-anchor="middle" fill="var(--chart-ai)" font-size="10.5" font-weight="800">A: ${fmtNum(cfA.paybackMonths, 1)}m</text>
                `;
            }
            if (cfB.paybackMonths !== null && cfB.paybackMonths > 0 && cfB.paybackMonths <= 36) {
                const px = xPos(cfB.paybackMonths);
                calloutsSvg += `
                    <circle cx="${px.toFixed(1)}" cy="${yZero.toFixed(1)}" r="5.5" fill="var(--chart-onprem)" stroke="var(--bg-surface)" stroke-width="2" />
                    <text x="${px.toFixed(1)}" y="${Math.min(h - pad.bottom - 4, yZero + 20).toFixed(1)}" text-anchor="middle" fill="var(--chart-onprem)" font-size="10.5" font-weight="800">B: ${fmtNum(cfB.paybackMonths, 1)}m</text>
                `;
            }
        }

        let yEndA = yPos(endValA);
        let yEndB = yPos(endValB);
        if (Math.abs(yEndA - yEndB) < 18) {
            const mid = (yEndA + yEndB) / 2;
            if (endValA >= endValB) {
                yEndA = mid - 10;
                yEndB = mid + 10;
            } else {
                yEndB = mid - 10;
                yEndA = mid + 10;
            }
        }

        const directionNote = mode === "cashout"
            ? t("sc.chartCashFoot")
            : t("sc.chartNetFoot", { aPct: cfA.laborRealizationPct, bPct: cfB.laborRealizationPct });

        container.innerHTML = `
            <div class="chart-legend">
                <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-ai)"></span>${esc(cleanLegendLabel(t("sc.colA"), comp.evalA.title))}</span>
                <span class="legend-item"><span class="legend-swatch" style="background:var(--chart-onprem)"></span>${esc(cleanLegendLabel(t("sc.colB"), comp.evalB.title))}</span>
            </div>
            <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${esc(t("sc.barTitle"))}">
                ${gridSvg}
                ${zeroLineSvg}
                <path d="${pathA}" fill="none" stroke="var(--chart-ai)" stroke-width="2.8" />
                <path d="${pathB}" fill="none" stroke="var(--chart-onprem)" stroke-width="2.8" stroke-dasharray="7,3" />
                ${xTicks}
                ${calloutsSvg}
                <text x="${(xPos(36) + 8).toFixed(1)}" y="${(yEndA + 4).toFixed(1)}" fill="var(--chart-ai)" font-size="10.5" font-weight="800" font-family="var(--font-mono)">A: ${fmtMoney(endValA, sym)}</text>
                <text x="${(xPos(36) + 8).toFixed(1)}" y="${(yEndB + 4).toFixed(1)}" fill="var(--chart-onprem)" font-size="10.5" font-weight="800" font-family="var(--font-mono)">B: ${fmtMoney(endValB, sym)}</text>
            </svg>
            <div style="font-size:0.75rem;color:var(--text-muted);margin-top:0.25rem;">${esc(directionNote)}</div>
        `;
    }

    function deltaBadgeHtml(delta, formatted, lowerIsBetter) {
        if (delta === null || !Number.isFinite(delta) || Math.abs(delta) < 0.01) {
            return `<span class="badge badge-info">${esc(t("sc.noChange"))}</span>`;
        }
        const isGood = lowerIsBetter ? (delta < 0) : (delta > 0);
        return `<span class="badge ${isGood ? "badge-good" : "badge-bad"}">${esc(formatted)}</span>`;
    }

    function buildTradeOffNotes(comp) {
        const d = comp.deltas;
        const sym = comp.symbol;
        const notes = [];

        if (Math.abs(d.totalAiScenario) < 1 && Math.abs(d.total3YrCashOut) < 1 && d.dataControlScore === 0 && Math.abs(d.co2KgMid) < 0.1) {
            return [{
                tone: "info",
                text: `<strong>${esc(t("sc.verdictIdenticalHead"))}</strong> ${t("sc.verdictIdenticalLead")}`
            }];
        }

        if (comp.cashOutCrossover) {
            const c = comp.cashOutCrossover;
            notes.push({
                tone: "good",
                text: `<strong>${esc(t("sc.crossoverMarker", { m: fmtNum(c.month, 1), who: c.cheaperAfter }))}</strong> (~${fmtMoney(c.value, sym)}).`
            });
        }

        if (d.total3YrCashOut < -100) {
            notes.push({
                tone: "good",
                text: `<strong>${esc(t("sc.m3YrCash"))} (B):</strong> ${fmtMoney(comp.evalA.cf.total3YrCashOut, sym)} \u2192 <strong>${fmtMoney(comp.evalB.cf.total3YrCashOut, sym)}</strong> (${fmtSignedMoney(d.total3YrCashOut, sym)}).`
            });
        } else if (d.total3YrCashOut > 100) {
            notes.push({
                tone: "warn",
                text: `<strong>${esc(t("sc.m3YrCash"))} (A):</strong> ${fmtMoney(comp.evalA.cf.total3YrCashOut, sym)} \u2192 <strong>${fmtMoney(comp.evalB.cf.total3YrCashOut, sym)}</strong> (${fmtSignedMoney(d.total3YrCashOut, sym)}).`
            });
        }

        if (Math.abs(d.dataControlScore) >= 5) {
            notes.push({
                tone: d.dataControlScore > 0 ? "good" : "warn",
                text: `<strong>${esc(t("sc.mControl"))}:</strong> ${t("sc.scoreShift", { delta: `${d.dataControlScore > 0 ? "+" : ""}${d.dataControlScore}`, a: comp.evalA.sim.totals.dataControlScore, b: comp.evalB.sim.totals.dataControlScore, high: comp.evalB.sim.totals.dataControlScore >= 85 ? t("sc.highSovTag") : "" })}`
            });
        }

        if (Math.abs(d.co2KgMid) >= 1) {
            const co2Pct = comp.evalA.sim.totals.co2Kg.mid > 0 ? Math.round((d.co2KgMid / comp.evalA.sim.totals.co2Kg.mid) * 100) : 0;
            notes.push({
                tone: d.co2KgMid < 0 ? "good" : "warn",
                text: `<strong>${esc(t("sc.mCarbon"))}:</strong> ${t("sc.co2Shift", { delta: `${d.co2KgMid > 0 ? "+" : ""}${fmtNum(d.co2KgMid, 1)}`, pct: `${co2Pct > 0 ? "+" : ""}${co2Pct}`, aKwh: fmtNum(comp.evalA.sim.totals.energyKwh.mid), bKwh: fmtNum(comp.evalB.sim.totals.energyKwh.mid) })}`
            });
        }

        if (Math.abs(d.cloudInfraCost) >= 50) {
            notes.push({
                tone: d.cloudInfraCost < 0 ? "good" : "warn",
                text: `<strong>${esc(t("sc.mCloudInfra"))}:</strong> ${fmtMoney(comp.evalA.sim.totals.cloudInfraCost || 0, sym)} → ${fmtMoney(comp.evalB.sim.totals.cloudInfraCost || 0, sym)} (${fmtSignedMoney(d.cloudInfraCost, sym)}).`
            });
        }

        if (Math.abs(d.shelfwareCost) >= 100) {
            notes.push({
                tone: d.shelfwareCost < 0 ? "good" : "warn",
                text: `<strong>${esc(t("sc.mShelfware"))}:</strong> ${fmtMoney(comp.evalA.sim.totals.shelfwareCost, sym)} \u2192 ${fmtMoney(comp.evalB.sim.totals.shelfwareCost, sym)} (${fmtSignedMoney(d.shelfwareCost, sym)}).`
            });
        }

        return notes;
    }

    function buildVerdictBanner(comp) {
        const a = comp.evalA.sim.totals;
        const b = comp.evalB.sim.totals;
        const cfA = comp.evalA.cf;
        const cfB = comp.evalB.cf;
        const d = comp.deltas;
        const sym = comp.symbol;

        const isIdentical = Math.abs(d.totalAiScenario) < 1 && Math.abs(d.total3YrCashOut) < 1 && d.dataControlScore === 0 && Math.abs(d.co2KgMid) < 0.1;
        if (isIdentical) {
            return `
                <div class="sc-verdict-card is-neutral">
                    <div class="sc-verdict-eyebrow">${esc(t("sc.verdictEyebrow"))}</div>
                    <h2 class="sc-verdict-headline">${esc(t("sc.verdictIdenticalHead"))}</h2>
                    <p class="sc-verdict-lead">${t("sc.verdictIdenticalLead")}</p>
                </div>`;
        }

        const aiPct = a.aiCost > 0 ? Math.round((d.aiCost / a.aiCost) * 100) : 0;
        const oopPct = (cfA && cfA.total3YrCashOut > 0) ? Math.round((d.total3YrCashOut / cfA.total3YrCashOut) * 100) : 0;
        const co2Pct = a.co2Kg.mid > 0 ? Math.round((d.co2KgMid / a.co2Kg.mid) * 100) : 0;

        let toneClass = "is-neutral";
        let headline = "";
        if (d.totalAiScenario < -50) {
            toneClass = "is-good";
            headline = t("sc.verdictCheaper", { mo: fmtMoney(Math.abs(d.totalAiScenario), sym), yr: fmtMoney(Math.abs(d.totalAiScenario) * 12, sym) });
        } else if (d.totalAiScenario > 50) {
            toneClass = "is-warn";
            headline = t("sc.verdictMoreExp", { mo: fmtMoney(d.totalAiScenario, sym), yr: fmtMoney(d.totalAiScenario * 12, sym) });
        } else {
            headline = t("sc.verdictSameTco", { delta: fmtSignedMoney(d.totalAiScenario, sym) });
        }

        const hitlSame = Math.abs(d.hitlCost) < 1 && Math.abs(d.opsCost) < 1;
        const costDriverNote = hitlSame
            ? t("sc.verdictSameHitl", { hitl: fmtMoney(b.hitlCost, sym), ops: fmtMoney(b.opsCost, sym), a: fmtMoney(a.aiCost, sym), b: fmtMoney(b.aiCost, sym), pct: `${aiPct > 0 ? "+" : ""}${aiPct}` })
            : t("sc.verdictDiffHitl", { ai: fmtSignedMoney(d.aiCost, sym), pct: `${aiPct > 0 ? "+" : ""}${aiPct}`, hitl: fmtSignedMoney(d.hitlCost, sym), ops: fmtSignedMoney(d.opsCost, sym) });

        const cashOutSummary = (cfA && cfB)
            ? `<strong>${fmtMoney(cfA.total3YrCashOut, sym)} \u2192 ${fmtMoney(cfB.total3YrCashOut, sym)}</strong> (${fmtSignedMoney(d.total3YrCashOut, sym)}, ${oopPct > 0 ? "+" : ""}${oopPct}%)${comp.cashOutCrossover ? t("sc.crossoverInline", { m: fmtNum(comp.cashOutCrossover.month, 1) }) : ""}`
            : "\u2014";

        const sovereigntySummary = d.dataControlScore === 0
            ? t("sc.unchangedScore", { score: b.dataControlScore })
            : t("sc.scoreShift", { delta: `${d.dataControlScore > 0 ? "+" : ""}${d.dataControlScore}`, a: a.dataControlScore, b: b.dataControlScore, high: b.dataControlScore >= 85 ? t("sc.highSovTag") : "" });

        const energySummary = Math.abs(d.co2KgMid) < 0.1
            ? t("sc.unchangedCo2", { co2: fmtNum(b.co2Kg.mid, 1) })
            : t("sc.co2Shift", { delta: `${d.co2KgMid > 0 ? "+" : ""}${fmtNum(d.co2KgMid, 1)}`, pct: `${co2Pct > 0 ? "+" : ""}${co2Pct}`, aKwh: fmtNum(a.energyKwh.mid), bKwh: fmtNum(b.energyKwh.mid) });

        const bTierName = (comp.evalB.sim.onPremCluster && comp.evalB.sim.onPremCluster.tier && window.SimulatorI18n)
            ? window.SimulatorI18n.tierLabel(comp.evalB.sim.onPremCluster.tier)
            : (comp.evalB.sim.onPremCluster && comp.evalB.sim.onPremCluster.tier ? comp.evalB.sim.onPremCluster.tier.name : "");

        const onPremNote = (comp.evalB.sim.onPremCluster && comp.evalB.sim.onPremCluster.nodesRequired > 0)
            ? `<div class="sc-verdict-foot">${t("sc.localFoot", { nodes: comp.evalB.sim.onPremCluster.nodesRequired, tier: esc(bTierName), util: fmtNum(comp.evalB.sim.onPremCluster.utilizationPct, 1), cost: fmtMoney(comp.evalB.sim.onPremCluster.totalMonthlyDisplay, sym) })}</div>`
            : "";

        return `
            <div class="sc-verdict-card ${toneClass}">
                <div class="sc-verdict-eyebrow">${esc(t("sc.verdictEyebrow"))}</div>
                <h2 class="sc-verdict-headline">${esc(headline)}</h2>
                <p class="sc-verdict-lead">${esc(costDriverNote)}</p>
                <div class="sc-verdict-points">
                    <div class="sc-verdict-point">
                        <div class="sc-vp-label">${esc(t("sc.vp1Label"))}</div>
                        <div class="sc-vp-val">${fmtMoney(a.aiCost, sym)} \u2192 ${fmtMoney(b.aiCost, sym)}${t("portfolio.perMo")} (${fmtSignedMoney(d.aiCost, sym)}${t("portfolio.perMo")}, ${aiPct > 0 ? "+" : ""}${aiPct}%)</div>
                    </div>
                    <div class="sc-verdict-point">
                        <div class="sc-vp-label">${esc(t("sc.vp2Label"))}</div>
                        <div class="sc-vp-val">${cashOutSummary}</div>
                    </div>
                    <div class="sc-verdict-point">
                        <div class="sc-vp-label">${esc(t("sc.vp3Label"))}</div>
                        <div class="sc-vp-val">${sovereigntySummary}</div>
                    </div>
                    <div class="sc-verdict-point">
                        <div class="sc-vp-label">${esc(t("sc.vp4Label"))}</div>
                        <div class="sc-vp-val">${energySummary}</div>
                    </div>
                </div>
                ${onPremNote}
            </div>`;
    }

    function renderPanel(container, state, callbacks) {
        if (!container) return;

        if (!state.scenarioCompare) {
            state.scenarioCompare = {
                slotA: { mode: "live" },
                slotB: null,
                chartView: "cashout"
            };
        }
        if (!state.scenarioCompare.chartView) {
            state.scenarioCompare.chartView = "cashout";
        }

        const sc = state.scenarioCompare;
        const evalA = evaluateSlot(sc.slotA, state);
        const evalB = evaluateSlot(sc.slotB, state);
        const comp = (evalA && evalB) ? computeComparison(evalA, evalB) : null;
        const sym = state.currency === "EUR" ? "\u20ac" : "$";
        const perMo = t("portfolio.perMo");
        const perYr = t("portfolio.perYr");

        const renderSlotCard = (key, label, accentVar, slot, ev) => {
            const isLive = slot && slot.mode === "live";
            const isSnap = slot && slot.mode === "snapshot";
            const isFile = slot && slot.mode === "uploaded";

            const bodyHtml = ev ? `
                <div class="sc-slot-title">${esc(ev.title)}</div>
                <div class="sc-slot-meta">
                    <span><strong>${esc(t("sc.activeDeptsMeta", { n: ev.sim.activeCount }))}</strong></span>
                    <span>\u00b7</span>
                    <span>AI <strong>${fmtMoney(ev.sim.totals.aiCost, sym)}${perMo}</strong></span>
                    <span>\u00b7</span>
                    <span>TCO <strong>${fmtMoney(ev.sim.totals.totalAiScenario, sym)}${perMo}</strong></span>
                    ${ev.cf ? `<span>\u00b7</span><span>3Y <strong>${fmtMoney(ev.cf.total3YrCashOut, sym)}</strong></span>` : ""}
                </div>
                <div class="sc-slot-sub">${esc(ev.gridRegionName)} \u00b7 ${esc(ev.onPremTierName)}</div>
            ` : `
                <div class="sc-slot-empty">${t("sc.emptySlot", { label: esc(label) })}</div>
            `;

            const badgeText = isLive ? t("sc.badgeLive") : isSnap ? t("sc.badgePinned") : isFile ? t("sc.badgeFile") : t("sc.badgeEmpty");
            const badgeCls = isLive ? "badge-info" : isSnap ? "badge-good" : isFile ? "badge-warn" : "";

            return `
                <div class="sc-slot-card" style="border-top: 3.5px solid var(${accentVar});">
                    <div class="sc-slot-head">
                        <span class="sc-slot-label">${esc(label)}</span>
                        <span class="badge ${badgeCls}">${esc(badgeText)}</span>
                    </div>
                    ${bodyHtml}
                    <div class="sc-slot-actions no-print">
                        <button type="button" class="btn btn-sm ${isLive ? "btn-primary" : ""}" data-sc-action="live" data-slot="${key}">${esc(t("sc.btnUseLive"))}</button>
                        <button type="button" class="btn btn-sm" data-sc-action="pin" data-slot="${key}">${esc(t("sc.btnPin"))}</button>
                        <label class="btn btn-sm" style="margin:0;">
                            ${esc(t("sc.btnUpload"))}
                            <input type="file" accept=".json" data-sc-upload="${key}" style="display:none;" />
                        </label>
                    </div>
                </div>
            `;
        };

        let comparisonBodyHtml = "";
        if (!comp) {
            comparisonBodyHtml = `
                <div class="card" style="text-align:center;padding:2.2rem 1.5rem;">
                    <h3 style="margin:0 0 0.45rem;">${esc(t("sc.readyTitle"))}</h3>
                    <p style="margin:0 auto 1.15rem;max-width:620px;font-size:0.86rem;color:var(--text-secondary);">${t("sc.readyBody")}</p>
                    <div style="display:flex;gap:0.6rem;justify-content:center;flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary" id="btnScQuickLocal">${esc(t("sc.quickLocal"))}</button>
                        <button type="button" class="btn" id="btnScQuickStart">${esc(t("sc.quickPin"))}</button>
                    </div>
                </div>
            `;
        } else {
            const a = comp.evalA.sim.totals;
            const b = comp.evalB.sim.totals;
            const cfA = comp.evalA.cf;
            const cfB = comp.evalB.cf;
            const d = comp.deltas;
            const tradeOffs = buildTradeOffNotes(comp);
            const isCashOutView = sc.chartView !== "netvalue";

            comparisonBodyHtml = `
                ${buildVerdictBanner(comp)}

                <div class="sc-delta-grid">
                    <div class="kpi-card">
                        <div class="kpi-eyebrow">
                            <span>${esc(t("sc.kpiTcoDelta"))}</span>
                            ${deltaBadgeHtml(d.totalAiScenario, `${fmtSignedMoney(d.totalAiScenario, sym)}${perMo}`, true)}
                        </div>
                        <div class="kpi-value">${fmtSignedMoney(d.totalAiScenario * 12, sym)}${perYr}</div>
                        <div class="kpi-sub">A: ${fmtMoney(a.totalAiScenario, sym)}${perMo} \u2192 B: ${fmtMoney(b.totalAiScenario, sym)}${perMo}</div>
                    </div>

                    <div class="kpi-card">
                        <div class="kpi-eyebrow">
                            <span>${esc(t("sc.kpiCashDelta"))}</span>
                            ${deltaBadgeHtml(d.total3YrCashOut, fmtSignedMoney(d.total3YrCashOut, sym), true)}
                        </div>
                        <div class="kpi-value">${comp.cashOutCrossover ? esc(t("sc.crossoverKpi", { m: fmtNum(comp.cashOutCrossover.month, 1) })) : (cfA && cfB ? fmtSignedMoney(d.total3YrCashOut, sym) : "\u2014")}</div>
                        <div class="kpi-sub">${cfA && cfB ? `A: ${fmtMoney(cfA.total3YrCashOut, sym)} \u2192 B: ${fmtMoney(cfB.total3YrCashOut, sym)}` : ""}</div>
                    </div>

                    <div class="kpi-card">
                        <div class="kpi-eyebrow">
                            <span>${esc(t("sc.kpiEnergyDelta"))}</span>
                            ${deltaBadgeHtml(d.co2KgMid, `${d.co2KgMid > 0 ? "+" : ""}${fmtNum(d.co2KgMid, 1)} kg CO\u2082`, true)}
                        </div>
                        <div class="kpi-value">${d.energyKwhMid > 0 ? "+" : ""}${fmtNum(d.energyKwhMid)} kWh${perMo}</div>
                        <div class="kpi-sub">A: ${fmtNum(a.co2Kg.mid, 1)} kg \u2192 B: ${fmtNum(b.co2Kg.mid, 1)} kg CO\u2082${perMo}</div>
                    </div>

                    <div class="kpi-card">
                        <div class="kpi-eyebrow">
                            <span>${esc(t("sc.kpiControlDelta"))}</span>
                            ${deltaBadgeHtml(d.dataControlScore, `${d.dataControlScore > 0 ? "+" : ""}${d.dataControlScore} pts`, false)}
                        </div>
                        <div class="kpi-value">${d.fteFreed >= 0 ? "+" : ""}${fmtNum(d.fteFreed, 1)} FTE</div>
                        <div class="kpi-sub">A: ${a.dataControlScore}/100 \u2192 B: ${b.dataControlScore}/100</div>
                    </div>
                </div>

                <div class="card" style="margin-bottom:1.1rem;">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">${esc(t("sc.tradeOffTitle"))}</h2>
                            <p class="card-subtitle">${esc(t("sc.tradeOffSub"))}</p>
                        </div>
                    </div>
                    <div class="insight-list">
                        ${tradeOffs.map(n => `<div class="insight-item ${n.tone}">${n.text}</div>`).join("")}
                    </div>
                </div>

                ${(cfA && cfB) ? `
                <div class="card sc-chart-card" style="margin-bottom:1.1rem;">
                    <div class="card-header" style="flex-wrap:wrap;">
                        <div>
                            <h2 class="card-title" id="scChartTitle">${esc(isCashOutView ? t("sc.chartCashTitle") : t("sc.chartNetTitle"))}</h2>
                            <p class="card-subtitle" id="scChartSubtitle">${esc(isCashOutView ? t("sc.chartCashSub") : t("sc.chartNetSub"))}</p>
                        </div>
                        <div class="segmented no-print" role="group" aria-label="Comparison chart view">
                            <button type="button" class="${isCashOutView ? "active" : ""}" data-sc-chart-view="cashout">${esc(t("sc.btnChartCash"))}</button>
                            <button type="button" class="${!isCashOutView ? "active" : ""}" data-sc-chart-view="netvalue">${esc(t("sc.btnChartNet"))}</button>
                        </div>
                    </div>
                    <div id="chartScenarioOverlayCf" class="chart-wrap"></div>
                </div>` : ""}

                <div class="card sc-scorecard-card" style="margin-bottom:1.1rem;">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">${esc(t("sc.scorecardTitle"))}</h2>
                            <p class="card-subtitle">${esc(t("sc.scorecardSub", { currency: state.currency, sym }))}</p>
                        </div>
                    </div>
                    <div class="table-wrap">
                        <table class="data-table">
                            <thead>
                                <tr>
                                    <th>${esc(t("sc.colMetric"))}</th>
                                    <th class="num">${esc(t("sc.colA"))}</th>
                                    <th class="num">${esc(t("sc.colB"))}</th>
                                    <th class="num">${esc(t("sc.colDiff"))}</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td><strong>${esc(t("sc.mActiveDepts"))}</strong></td>
                                    <td class="num">${comp.evalA.sim.activeCount}</td>
                                    <td class="num">${comp.evalB.sim.activeCount}</td>
                                    <td class="num">${comp.evalB.sim.activeCount - comp.evalA.sim.activeCount >= 0 ? "+" : ""}${comp.evalB.sim.activeCount - comp.evalA.sim.activeCount}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.mBaseline"))}</td>
                                    <td class="num">${fmtMoney(a.baselineCost, sym)}</td>
                                    <td class="num">${fmtMoney(b.baselineCost, sym)}</td>
                                    <td class="num">${fmtSignedMoney(d.baselineCost, sym)}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.mAiSpend"))}</td>
                                    <td class="num">${fmtMoney(a.llmCost ?? a.aiCost, sym)}</td>
                                    <td class="num">${fmtMoney(b.llmCost ?? b.aiCost, sym)}</td>
                                    <td class="num">${deltaBadgeHtml(d.llmCost, fmtSignedMoney(d.llmCost, sym), true)}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.mCloudInfra"))}</td>
                                    <td class="num">${fmtMoney(a.cloudInfraCost || 0, sym)}</td>
                                    <td class="num">${fmtMoney(b.cloudInfraCost || 0, sym)}</td>
                                    <td class="num">${deltaBadgeHtml(d.cloudInfraCost, fmtSignedMoney(d.cloudInfraCost, sym), true)}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.mHitl"))}</td>
                                    <td class="num">${fmtMoney(a.hitlCost, sym)}</td>
                                    <td class="num">${fmtMoney(b.hitlCost, sym)}</td>
                                    <td class="num">${deltaBadgeHtml(d.hitlCost, fmtSignedMoney(d.hitlCost, sym), true)}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.mOps"))}</td>
                                    <td class="num">${fmtMoney(a.opsCost, sym)}</td>
                                    <td class="num">${fmtMoney(b.opsCost, sym)}</td>
                                    <td class="num">${deltaBadgeHtml(d.opsCost, fmtSignedMoney(d.opsCost, sym), true)}</td>
                                </tr>
                                <tr class="doc-total-row">
                                    <td><strong>${esc(t("sc.mTotalTco"))}</strong></td>
                                    <td class="num"><strong>${fmtMoney(a.totalAiScenario, sym)}</strong></td>
                                    <td class="num"><strong>${fmtMoney(b.totalAiScenario, sym)}</strong></td>
                                    <td class="num">${deltaBadgeHtml(d.totalAiScenario, fmtSignedMoney(d.totalAiScenario, sym), true)}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.mShelfware"))}</td>
                                    <td class="num">${fmtMoney(a.shelfwareCost, sym)}</td>
                                    <td class="num">${fmtMoney(b.shelfwareCost, sym)}</td>
                                    <td class="num">${deltaBadgeHtml(d.shelfwareCost, fmtSignedMoney(d.shelfwareCost, sym), true)}</td>
                                </tr>
                                ${(cfA && cfB) ? `
                                <tr>
                                    <td>${esc(t("sc.mUpfront"))}</td>
                                    <td class="num">${fmtMoney(cfA.totalUpfront, sym)}</td>
                                    <td class="num">${fmtMoney(cfB.totalUpfront, sym)}</td>
                                    <td class="num">${deltaBadgeHtml(d.upfront, fmtSignedMoney(d.upfront, sym), true)}</td>
                                </tr>
                                <tr class="doc-total-row">
                                    <td><strong>${esc(t("sc.m3YrCash"))}</strong></td>
                                    <td class="num"><strong>${fmtMoney(cfA.total3YrCashOut, sym)}</strong></td>
                                    <td class="num"><strong>${fmtMoney(cfB.total3YrCashOut, sym)}</strong></td>
                                    <td class="num">${deltaBadgeHtml(d.total3YrCashOut, fmtSignedMoney(d.total3YrCashOut, sym), true)}</td>
                                </tr>
                                <tr>
                                    <td><strong>${esc(t("sc.mPayback", { aPct: cfA.laborRealizationPct, bPct: cfB.laborRealizationPct }))}</strong></td>
                                    <td class="num num-nowrap"><strong>${esc(cfA.paybackLabel)}</strong></td>
                                    <td class="num num-nowrap"><strong>${esc(cfB.paybackLabel)}</strong></td>
                                    <td class="num">${d.paybackMonths !== null ? deltaBadgeHtml(d.paybackMonths, `${d.paybackMonths > 0 ? "+" : ""}${fmtNum(d.paybackMonths, 1)} m`, true) : "\u2014"}</td>
                                </tr>
                                <tr>
                                    <td><strong>${esc(t("sc.m3YrNet"))}</strong></td>
                                    <td class="num"><strong>${fmtSignedMoney(cfA.cumulative36m, sym)}</strong></td>
                                    <td class="num"><strong>${fmtSignedMoney(cfB.cumulative36m, sym)}</strong></td>
                                    <td class="num">${deltaBadgeHtml(d.cumulative36m, fmtSignedMoney(d.cumulative36m, sym), false)}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.m3YrRoi"))}</td>
                                    <td class="num">${Math.round(cfA.roi3YearPct)}%</td>
                                    <td class="num">${Math.round(cfB.roi3YearPct)}%</td>
                                    <td class="num">${deltaBadgeHtml(d.roi3YearPct, `${d.roi3YearPct > 0 ? "+" : ""}${Math.round(d.roi3YearPct)} pts`, false)}</td>
                                </tr>` : ""}
                                <tr>
                                    <td>${esc(t("sc.mEnergy"))}</td>
                                    <td class="num num-nowrap">${fmtNum(a.energyKwh.mid)} kWh</td>
                                    <td class="num num-nowrap">${fmtNum(b.energyKwh.mid)} kWh</td>
                                    <td class="num">${deltaBadgeHtml(d.energyKwhMid, `${d.energyKwhMid > 0 ? "+" : ""}${fmtNum(d.energyKwhMid)} kWh`, true)}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.mCarbon"))}</td>
                                    <td class="num num-nowrap">${fmtNum(a.co2Kg.mid, 1)} kg CO\u2082e</td>
                                    <td class="num num-nowrap">${fmtNum(b.co2Kg.mid, 1)} kg CO\u2082e</td>
                                    <td class="num">${deltaBadgeHtml(d.co2KgMid, `${d.co2KgMid > 0 ? "+" : ""}${fmtNum(d.co2KgMid, 1)} kg`, true)}</td>
                                </tr>
                                <tr>
                                    <td><strong>${esc(t("sc.mControl"))}</strong></td>
                                    <td class="num"><strong>${a.dataControlScore} / 100</strong></td>
                                    <td class="num"><strong>${b.dataControlScore} / 100</strong></td>
                                    <td class="num">${deltaBadgeHtml(d.dataControlScore, `${d.dataControlScore > 0 ? "+" : ""}${d.dataControlScore} pts`, false)}</td>
                                </tr>
                                <tr>
                                    <td>${esc(t("sc.mFte"))}</td>
                                    <td class="num num-nowrap">${a.fteFreed >= 0 ? "+" : ""}${fmtNum(a.fteFreed, 1)} FTE</td>
                                    <td class="num num-nowrap">${b.fteFreed >= 0 ? "+" : ""}${fmtNum(b.fteFreed, 1)} FTE</td>
                                    <td class="num">${deltaBadgeHtml(d.fteFreed, `${d.fteFreed > 0 ? "+" : ""}${fmtNum(d.fteFreed, 1)} FTE`, false)}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>

                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">${esc(t("sc.deptDiffTitle"))}</h2>
                            <p class="card-subtitle">${esc(t("sc.deptDiffSub"))}</p>
                        </div>
                    </div>
                    <div class="table-wrap">
                        <table class="data-table">
                            <thead>
                                <tr>
                                    <th>${esc(t("sc.colDeptProc"))}</th>
                                    <th>${esc(t("sc.colStatus"))}</th>
                                    <th>${esc(t("sc.colDeployAB"))}</th>
                                    <th class="num">${esc(t("sc.colTcoA"))}</th>
                                    <th class="num">${esc(t("sc.colTcoB"))}</th>
                                    <th class="num">${esc(t("sc.colTcoDelta"))}</th>
                                    <th class="num">${esc(t("sc.colSavDelta"))}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${comp.departmentDiffs.map(row => `
                                <tr>
                                    <td><strong>${esc(row.department)}</strong><br><span style="font-size:0.74rem;color:var(--text-muted);">${esc(row.name)}</span></td>
                                    <td><span class="badge ${row.statusKey === "sc.statusUnchanged" ? "badge-info" : row.statusKey === "sc.statusChanged" ? "badge-warn" : "badge-good"}">${esc(row.status)}</span></td>
                                    <td style="font-size:0.8rem;">${esc(row.modeA)} \u2192 <strong>${esc(row.modeB)}</strong></td>
                                    <td class="num">${fmtMoney(row.tcoA, sym)}</td>
                                    <td class="num">${fmtMoney(row.tcoB, sym)}</td>
                                    <td class="num">${deltaBadgeHtml(row.tcoDelta, fmtSignedMoney(row.tcoDelta, sym), true)}</td>
                                    <td class="num">${deltaBadgeHtml(row.savingsDelta, fmtSignedMoney(row.savingsDelta, sym), false)}</td>
                                </tr>`).join("")}
                            </tbody>
                        </table>
                    </div>
                </div>

                <section class="doc-disclaimer-box" aria-label="${esc(t("disclaimer.title"))}">
                    <h4>${esc(t("disclaimer.title"))}</h4>
                    <p>${esc(t("disclaimer.body", { date: state.pricing.meta.asOfDate }))}</p>
                </section>
            `;
        }

        const brand = window.SimulatorPrint ? window.SimulatorPrint.getBranding() : { companyName: "The Intelligent Enterprise Group" };
        const dateLoc = window.SimulatorI18n ? window.SimulatorI18n.getDateLocale() : "en-GB";
        const nowStr = new Date().toLocaleString(dateLoc, {
            year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit"
        });

        container.innerHTML = `
            <header class="print-only-cover">
                <div class="doc-kicker">${esc(brand.companyName)} · ${esc(t("sc.printKicker"))}</div>
                <h1 class="doc-title">${esc(t("sc.printTitle"))}</h1>
                <p class="doc-subtitle">${esc(t("sc.printSub", { company: brand.companyName, date: nowStr, bench: state.pricing.meta.asOfDate }))}</p>
            </header>

            <div class="sc-bar no-print">
                <div>
                    <strong style="font-size:0.98rem;">${esc(t("sc.barTitle"))}</strong>
                    <div style="font-size:0.79rem;color:var(--text-muted);">${t("sc.barSub")}</div>
                </div>
                <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm btn-primary" id="btnScCurrentVsLocal">${esc(t("sc.btnCurrentVsLocal"))}</button>
                    <button type="button" class="btn btn-sm" id="btnScPinAB">${esc(t("sc.btnPinAB"))}</button>
                    <button type="button" class="btn btn-sm" id="btnScSwap">${esc(t("sc.btnSwap"))}</button>
                    <button type="button" class="btn btn-sm" id="btnScPrint">${esc(t("sc.btnPrint"))}</button>
                    <button type="button" class="btn btn-sm btn-ghost" id="btnScReset">${esc(t("sc.btnReset"))}</button>
                </div>
            </div>

            <div class="sc-slots-grid">
                ${renderSlotCard("slotA", t("sc.slotALabel"), "--chart-ai", sc.slotA, evalA)}
                ${renderSlotCard("slotB", t("sc.slotBLabel"), "--chart-onprem", sc.slotB, evalB)}
            </div>

            ${comparisonBodyHtml}
        `;

        if (comp && comp.evalA.cf && comp.evalB.cf) {
            renderOverlayCashFlowSvg(document.getElementById("chartScenarioOverlayCf"), comp, sc.chartView);

            container.querySelectorAll("[data-sc-chart-view]").forEach(btn => {
                btn.addEventListener("click", () => {
                    sc.chartView = btn.dataset.scChartView;
                    container.querySelectorAll("[data-sc-chart-view]").forEach(b =>
                        b.classList.toggle("active", b.dataset.scChartView === sc.chartView)
                    );
                    const isCash = sc.chartView !== "netvalue";
                    const titleEl = document.getElementById("scChartTitle");
                    const subEl = document.getElementById("scChartSubtitle");
                    if (titleEl) titleEl.textContent = isCash ? t("sc.chartCashTitle") : t("sc.chartNetTitle");
                    if (subEl) subEl.textContent = isCash ? t("sc.chartCashSub") : t("sc.chartNetSub");
                    renderOverlayCashFlowSvg(document.getElementById("chartScenarioOverlayCf"), comp, sc.chartView);
                });
            });
        }

        const rerender = () => {
            if (callbacks && typeof callbacks.onUpdate === "function") callbacks.onUpdate();
        };
        const toast = msg => {
            if (callbacks && typeof callbacks.onToast === "function") callbacks.onToast(msg);
        };

        const pinCurrentAsAKeepBLive = () => {
            sc.slotA = captureSnapshot(state, `${state.scenarioTitle || "Portfolio"} (A)`);
            sc.slotB = { mode: "live" };
            rerender();
            toast(t("sc.btnPinAB"));
        };

        const compareCurrentVsLocal = () => {
            sc.slotA = captureCurrentForLocalComparison(state, `${state.scenarioTitle || "Portfolio"} (A)`);
            sc.slotB = captureAllLocalAlternative(state);
            sc.chartView = "cashout";
            rerender();
            toast(t("sc.btnCurrentVsLocal"));
        };

        const btnCurLocal = document.getElementById("btnScCurrentVsLocal");
        if (btnCurLocal) btnCurLocal.addEventListener("click", compareCurrentVsLocal);
        const btnQuickLocal = document.getElementById("btnScQuickLocal");
        if (btnQuickLocal) btnQuickLocal.addEventListener("click", compareCurrentVsLocal);

        document.getElementById("btnScPinAB").addEventListener("click", pinCurrentAsAKeepBLive);
        const quickBtn = document.getElementById("btnScQuickStart");
        if (quickBtn) quickBtn.addEventListener("click", pinCurrentAsAKeepBLive);

        document.getElementById("btnScSwap").addEventListener("click", () => {
            const tmp = sc.slotA;
            sc.slotA = sc.slotB;
            sc.slotB = tmp;
            rerender();
            toast(t("sc.btnSwap"));
        });

        const updateCompareChrome = () => {
            if (window.SimulatorPrint) {
                window.SimulatorPrint.setPageChrome({
                    docTitle: t("sc.printTitle"),
                    companyLabel: brand.companyName
                });
            }
        };
        updateCompareChrome();

        const printBtn = document.getElementById("btnScPrint");
        if (printBtn) {
            printBtn.addEventListener("click", () => {
                updateCompareChrome();
                document.body.setAttribute("data-print-target", "scenarios");
                window.print();
            });
        }

        document.getElementById("btnScReset").addEventListener("click", () => {
            sc.slotA = { mode: "live" };
            sc.slotB = null;
            sc.chartView = "cashout";
            rerender();
            toast(t("sc.btnReset"));
        });

        container.querySelectorAll("[data-sc-action]").forEach(btn => {
            btn.addEventListener("click", () => {
                const slotKey = btn.dataset.slot;
                const action = btn.dataset.scAction;
                if (action === "live") {
                    sc[slotKey] = { mode: "live" };
                    rerender();
                    toast(t("sc.btnUseLive"));
                } else if (action === "pin") {
                    const tag = slotKey === "slotA" ? "A" : "B";
                    sc[slotKey] = captureSnapshot(state, `${state.scenarioTitle || "Portfolio"} (${tag})`);
                    rerender();
                    toast(t("sc.btnPin"));
                }
            });
        });

        container.querySelectorAll("[data-sc-upload]").forEach(inp => {
            inp.addEventListener("change", e => {
                const file = e.target.files[0];
                if (!file) return;
                const slotKey = inp.dataset.scUpload;
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const parsed = JSON.parse(reader.result);
                        sc[slotKey] = parseUploadedScenario(parsed, state, file.name);
                        rerender();
                        toast(t("toast.scenarioLoaded", { title: sc[slotKey].scenarioTitle, count: sc[slotKey].processes.filter(p => p.enabled).length }));
                    } catch (err) {
                        toast(t("toast.scenarioInvalid"));
                    }
                };
                reader.readAsText(file);
                e.target.value = "";
            });
        });
    }

    return {
        captureSnapshot,
        captureCurrentForLocalComparison,
        captureAllLocalAlternative,
        parseUploadedScenario,
        evaluateSlot,
        computeComparison,
        findCashOutCrossover,
        renderOverlayCashFlowSvg,
        renderPanel
    };
})();
