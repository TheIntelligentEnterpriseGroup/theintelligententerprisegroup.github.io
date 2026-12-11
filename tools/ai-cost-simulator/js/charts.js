/**
 * AI True-Cost Simulator -- Crisp Zero-Dependency SVG Charts (v3.2.1)
 * Fully localized via SimulatorI18n with unified locale-aware currency formatting.
 */

window.SimulatorCharts = (function () {
    "use strict";

    function t(key, vars) {
        return window.SimulatorI18n ? window.SimulatorI18n.t(key, vars) : key;
    }

    function fmtMoney(val, symbol) {
        if (window.SimulatorI18n) return window.SimulatorI18n.fmtMoney(val, symbol);
        const sign = val < 0 ? "-" : "";
        return `${sign}${symbol}${Math.round(Math.abs(val)).toLocaleString("en-US")}`;
    }

    function escapeXml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function renderBaselineVsAiChart(container, sim) {
        if (!container) return;
        const tVal = sim.totals;
        const maxVal = Math.max(tVal.baselineCost, tVal.totalAiScenario, 100);
        const w = 590, h = 122;
        const leftPad = 136, rightPad = 108;
        const barMaxW = w - leftPad - rightPad;

        const llmVal = (typeof tVal.llmCost === "number") ? tVal.llmCost : tVal.aiCost;
        const infraVal = (typeof tVal.cloudInfraCost === "number") ? tVal.cloudInfraCost : 0;

        const baseW = (tVal.baselineCost / maxVal) * barMaxW;
        const llmW = (llmVal / maxVal) * barMaxW;
        const infraW = (infraVal / maxVal) * barMaxW;
        const hitlW = (tVal.hitlCost / maxVal) * barMaxW;
        const opsW = (tVal.opsCost / maxVal) * barMaxW;

        const breakdown = infraVal > 0.5
            ? t("chart.breakdownLineInfra", {
                ai: fmtMoney(llmVal, sim.symbol),
                infra: fmtMoney(infraVal, sim.symbol),
                hitl: fmtMoney(tVal.hitlCost, sim.symbol),
                ops: fmtMoney(tVal.opsCost, sim.symbol)
            })
            : t("chart.breakdownLine", {
                ai: fmtMoney(tVal.aiCost, sim.symbol),
                hitl: fmtMoney(tVal.hitlCost, sim.symbol),
                ops: fmtMoney(tVal.opsCost, sim.symbol)
            });

        container.innerHTML = `
        <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${escapeXml(t("chart.baselineTitle"))}">
            <text x="${leftPad - 10}" y="44" text-anchor="end" fill="var(--text-secondary)" font-size="12" font-weight="600">${escapeXml(t("chart.humanBaseline"))}</text>
            <rect x="${leftPad}" y="26" width="${Math.max(2, baseW)}" height="28" rx="6" fill="var(--chart-baseline)" opacity="0.88" />
            <text x="${leftPad + baseW + 8}" y="44" fill="var(--text-primary)" font-size="12" font-weight="700" font-family="var(--font-mono)">${fmtMoney(tVal.baselineCost, sim.symbol)}</text>

            <text x="${leftPad - 10}" y="102" text-anchor="end" fill="var(--text-primary)" font-size="12" font-weight="700">${escapeXml(t("chart.aiHitlTco"))}</text>
            <rect x="${leftPad}" y="84" width="${Math.max(0, llmW)}" height="28" rx="4" fill="var(--chart-ai)" />
            <rect x="${leftPad + llmW}" y="84" width="${Math.max(0, infraW)}" height="28" rx="0" fill="var(--chart-cloud-infra)" />
            <rect x="${leftPad + llmW + infraW}" y="84" width="${Math.max(0, hitlW)}" height="28" rx="0" fill="var(--chart-hitl)" />
            <rect x="${leftPad + llmW + infraW + hitlW}" y="84" width="${Math.max(0, opsW)}" height="28" rx="4" fill="var(--chart-ops)" />
            <text x="${leftPad + llmW + infraW + hitlW + opsW + 8}" y="102" fill="var(--text-primary)" font-size="12" font-weight="700" font-family="var(--font-mono)">${fmtMoney(tVal.totalAiScenario, sim.symbol)}</text>

        </svg>
        <div class="chart-footnote">${escapeXml(breakdown)}</div>`;
    }

    function renderDepartmentChart(container, sim) {
        if (!container) return;
        if (!sim.processes.length) {
            container.innerHTML = `<p style="color:var(--text-muted);font-size:0.84rem;margin:0.5rem 0;">${escapeXml(t("chart.deptEmpty"))}</p>`;
            return;
        }

        const rowH = 38;
        const topPad = 10;
        const h = topPad + sim.processes.length * rowH + 10;
        const w = 635;
        const leftPad = 156, rightPad = 160;
        const barMaxW = w - leftPad - rightPad;
        const maxCost = Math.max(...sim.processes.map(p => Math.max(p.totalAiScenario, p.baselineCost)), 100);

        const rows = sim.processes.map((p, idx) => {
            const y = topPad + idx * rowH;
            const llmVal = (typeof p.llmCost === "number") ? p.llmCost : p.aiCost;
            const infraVal = (typeof p.cloudInfraCost === "number") ? p.cloudInfraCost : 0;
            const llmW = (llmVal / maxCost) * barMaxW;
            const infraW = (infraVal / maxCost) * barMaxW;
            const hitlW = (p.hitlCost / maxCost) * barMaxW;
            const opsW = (p.opsCost / maxCost) * barMaxW;
            const baseX = leftPad + (p.baselineCost / maxCost) * barMaxW;
            const deptName = window.SimulatorI18n ? window.SimulatorI18n.procField(p, "department") : p.department;
            const label = deptName.length > 21 ? deptName.slice(0, 19) + "\u2026" : deptName;
            const savesMoney = p.netSavings >= 0;
            const deltaText = savesMoney
                ? t("chart.deptSaves", { amount: fmtMoney(p.netSavings, sim.symbol) })
                : t("chart.deptMore", { amount: fmtMoney(Math.abs(p.netSavings), sim.symbol) });
            const deltaColor = savesMoney ? "var(--status-good)" : "var(--status-bad)";

            return `
                <text x="${leftPad - 8}" y="${y + 18}" text-anchor="end" fill="var(--text-secondary)" font-size="11.5" font-weight="600">${escapeXml(label)}</text>
                <rect x="${leftPad}" y="${y + 5}" width="${Math.max(0, llmW)}" height="18" rx="3" fill="var(--chart-ai)" />
                <rect x="${leftPad + llmW}" y="${y + 5}" width="${Math.max(0, infraW)}" height="18" fill="var(--chart-cloud-infra)" />
                <rect x="${leftPad + llmW + infraW}" y="${y + 5}" width="${Math.max(0, hitlW)}" height="18" fill="var(--chart-hitl)" />
                <rect x="${leftPad + llmW + infraW + hitlW}" y="${y + 5}" width="${Math.max(0, opsW)}" height="18" rx="3" fill="var(--chart-ops)" />
                <line x1="${baseX}" y1="${y + 1}" x2="${baseX}" y2="${y + 27}" stroke="var(--chart-baseline)" stroke-width="2" stroke-dasharray="3,2" />
                <text x="${leftPad + barMaxW + 10}" y="${y + 18}" fill="${deltaColor}" font-size="11" font-weight="700" font-family="var(--font-mono)">
                    ${escapeXml(deltaText)}
                </text>
            `;
        }).join("");

        container.innerHTML = `
            <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${escapeXml(t("chart.deptTitle"))}">
                ${rows}
            </svg>
            <div class="chart-footnote">
                ${escapeXml(t("chart.deptFootnote"))}
            </div>`;
    }

    return {
        renderBaselineVsAiChart,
        renderDepartmentChart,
        fmtMoney
    };
})();
