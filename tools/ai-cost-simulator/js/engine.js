/**
 * AI True-Cost Simulator — Pure Calculation Engine (v3.2.0)
 * Models four pillars across an entire multi-department enterprise:
 *   1. Financial TCO (AI spend + HITL review labor + integration/ops vs. Human Baseline)
 *   2. Environmental Impact (Energy kWh & CO2e in Low-Mid-High research bands)
 *   3. Data Control & Sovereignty (0-100 score + EU AI Act / residency flags)
 *   4. Human & Workforce Impact (Net hours freed, review fatigue risk, seat shelfware)
 */

window.SimulatorEngine = (function () {
    "use strict";

    function round(val, decimals = 2) {
        const f = Math.pow(10, decimals);
        return Math.round((val + Number.EPSILON) * f) / f;
    }

    function usdToDisplay(usdAmount, pricing, currency) {
        if (currency === "USD") return usdAmount;
        return usdAmount * pricing.global.usdToEurRate;
    }

    function eurToDisplay(eurAmount, pricing, currency) {
        if (currency === "EUR") return eurAmount;
        return eurAmount / pricing.global.usdToEurRate;
    }

    function getModel(pricing, modelId) {
        return pricing.apiModels.find(m => m.id === modelId) || pricing.apiModels[0];
    }

    function getSeatPlan(pricing, planId) {
        return pricing.seatPlans.find(s => s.id === planId) || pricing.seatPlans[0];
    }

    function getOnPremTier(pricing, tierId) {
        return pricing.onPremiseTiers.find(t => t.id === tierId) || pricing.onPremiseTiers[0];
    }

    const DEFAULT_CLOUD_INFRA = {
        ragDbBaseEur: { simple: 0, standard: 180, complex: 420, agentic: 750 },
        embeddingEurPer1MInTokens: 0.10,
        ocrEurPer1kRuns: { simple: 0, standard: 10, complex: 45, agentic: 85 },
        hostingNetworkBaseEur: { simple: 75, standard: 150, complex: 280, agentic: 450 },
        guardrailsObsBaseEur: { low: 30, medium: 80, high: 190, critical: 360 },
        guardrailsEurPer1MTokens: 0.12
    };

    /**
     * Models managed Cloud AI Surround Stack (Cloud-Only: RAG Vector DB + Embeddings,
     * Document OCR/Parsing, Managed App Hosting/Private Link/Egress, Cloud Guardrails/Observability).
     * Strictly €0 for On-Premise deployments (which use local DBs/OCR/monitoring) and bundled Per-Seat SaaS.
     */
    function computeCloudInfra(proc, workload, pricing, includeCloudInfra) {
        const zero = { ragDbEur: 0, ocrEur: 0, hostingEur: 0, guardrailsEur: 0, fixedEur: 0, variableEur: 0, totalEur: 0 };
        if (!includeCloudInfra) return zero;
        if (!["api", "credits", "hybrid"].includes(proc.deploymentMode)) return zero;

        const ci = Object.assign({}, DEFAULT_CLOUD_INFRA, pricing.cloudInfra || {});
        const comp = proc.complexity || "standard";
        const sens = proc.dataSensitivity || "medium";
        const runs = workload.monthlyRuns || 0;
        const inM = (workload.totalInputTokens || 0) / 1_000_000;
        const totM = workload.totalTokensMillions || 0;

        // Volume-tier scaling for managed cloud subscriptions (serverless for <1k runs, HA/scaled for >=10k)
        const scale = runs < 1000 ? 0.5 : (runs >= 10000 ? 1.5 : 1.0);

        const ragBase = ((ci.ragDbBaseEur && ci.ragDbBaseEur[comp]) || 0) * scale;
        const ragVar = comp !== "simple" ? inM * (ci.embeddingEurPer1MInTokens ?? 0.10) : 0;
        const ragDbEur = ragBase + ragVar;

        // Charge Document OCR only on document-processing workflows (PDFs, contracts, invoices, RFPs, CVs)
        const usesOcr = proc.documentHeavy !== undefined
            ? Boolean(proc.documentHeavy)
            : (comp === "complex" || comp === "agentic");
        const ocrEur = usesOcr ? (runs / 1000) * ((ci.ocrEurPer1kRuns && ci.ocrEurPer1kRuns[comp]) || 0) : 0;
        const hostingEur = ((ci.hostingNetworkBaseEur && ci.hostingNetworkBaseEur[comp]) || 0) * scale;

        const guardBase = ((ci.guardrailsObsBaseEur && ci.guardrailsObsBaseEur[sens]) || 0) * scale;
        const guardVar = totM * (ci.guardrailsEurPer1MTokens ?? 0.12);
        const guardrailsEur = guardBase + guardVar;

        const fixedEur = ragBase + hostingEur + guardBase;
        const variableEur = ragVar + ocrEur + guardVar;
        return {
            ragDbEur,
            ocrEur,
            hostingEur,
            guardrailsEur,
            fixedEur,
            variableEur,
            totalEur: fixedEur + variableEur
        };
    }

    /**
     * Computes Cloud API / Hybrid metered token cost with:
     *   - Prompt Cache Read discount (promptCacheHitRatioPct)
     *   - Prompt Cache Write surcharge (promptCacheWriteRatioPct * promptCacheWriteMultiplier; 0 when caching disabled)
     *   - Long-Context Pricing Cliffs (e.g., Claude Haiku 5.5 >100K at 5x, Opus/Argon >200K at 2x)
     *   - Optional EU Regional Endpoint surcharge
     */
    function computeApiTokenCostUsd(model, workload, pricing, euResidencyRequired) {
        const g = pricing.global;
        const cacheRead = Math.max(0, Math.min(0.95, (g.promptCacheHitRatioPct ?? 35) / 100));
        const rawCacheWrite = cacheRead > 0 ? Math.max(0, (g.promptCacheWriteRatioPct ?? 10) / 100) : 0;
        const cacheWrite = Math.min(rawCacheWrite, Math.max(0, 1 - cacheRead));
        const cacheWriteMult = (typeof g.promptCacheWriteMultiplier === "number" && g.promptCacheWriteMultiplier >= 1)
            ? g.promptCacheWriteMultiplier
            : 1.25;
        const uncachedRatio = Math.max(0, 1 - cacheRead - cacheWrite);

        const inM = workload.totalInputTokens / 1_000_000;
        const outM = workload.totalOutputTokens / 1_000_000;

        let longContextTriggered = false;
        let longContextMultiplierApplied = 1.0;
        let inLongMult = 1.0;
        let outLongMult = 1.0;
        const rawInCliff = (typeof model.longContextInputMultiplier === "number" && model.longContextInputMultiplier > 1)
            ? model.longContextInputMultiplier
            : (model.longContextMultiplier || 1);
        const rawOutCliff = (typeof model.longContextOutputMultiplier === "number" && model.longContextOutputMultiplier > 1)
            ? model.longContextOutputMultiplier
            : (model.longContextMultiplier || 1);

        if (model.longContextThresholdTokens && (rawInCliff > 1 || rawOutCliff > 1) && workload.peakCallInputTokens > model.longContextThresholdTokens) {
            longContextTriggered = true;
            // Peak half of turns in deep multi-step loops cross the long-context pricing cliff
            inLongMult = 1 + 0.5 * (rawInCliff - 1);
            outLongMult = 1 + 0.5 * (rawOutCliff - 1);
            longContextMultiplierApplied = inLongMult;
        }

        const euSurcharge = euResidencyRequired ? (1 + (g.euRegionalApiSurchargePct || 0) / 100) : 1;
        const inputUsd = (
            (inM * uncachedRatio) * model.inputPer1MUsd +
            (inM * cacheWrite) * model.inputPer1MUsd * cacheWriteMult +
            (inM * cacheRead) * model.cachedInputPer1MUsd
        ) * inLongMult;
        const outputUsd = (outM * model.outputPer1MUsd) * outLongMult;
        return {
            usd: (inputUsd + outputUsd) * euSurcharge,
            longContextTriggered,
            longContextMultiplierApplied
        };
    }

    /**
     * Converts logical business volume & complexity into estimated monthly runs & tokens.
     * Users never have to guess "inference hours" or raw token counts.
     */
    function estimateWorkloadTokens(proc, complexityProfiles) {
        const profile = complexityProfiles[proc.complexity] || complexityProfiles.standard;

        // Seat-based processes (e.g., Office Copilot, Developers) scale runs by active users
        const isSeatType = proc.processType === "seats";
        const activeUsers = isSeatType
            ? proc.volume * (proc.activeUtilizationPct / 100)
            : proc.seats;

        const monthlyRuns = isSeatType
            ? activeUsers * (proc.tasksPerActiveUserPerMonth || 45)
            : proc.volume;

        const subAgents = profile.subAgents || 1;
        const contextGrowthFactor = profile.contextGrowthFactor || 1.0;
        const reasoningOutputMultiplier = profile.reasoningOutputMultiplier || 1.0;

        // Multi-agent calls = orchestrator/agent steps * sub-agent fan-out * retry/critic loops
        const effectiveCalls = profile.agentSteps * subAgents * profile.retryMultiplier;

        // Input tokens accumulate across turns (history + tool outputs); output tokens include hidden thinking/reasoning tokens
        const inputTokensPerRun = profile.inputTokensPerStep * effectiveCalls * contextGrowthFactor;
        const outputTokensPerRun = profile.outputTokensPerStep * effectiveCalls * reasoningOutputMultiplier;

        const totalInputTokens = monthlyRuns * inputTokensPerRun;
        const totalOutputTokens = monthlyRuns * outputTokensPerRun;
        const totalTokens = totalInputTokens + totalOutputTokens;

        // Context accumulates across agent turns; peak single-call context scales with agentSteps
        // (simple ~2.6K, standard ~19.5K, complex ~132.8K, agentic ~292.2K tokens)
        const turnPeakFactor = Math.min(4.2, 1 + 0.35 * profile.agentSteps);
        const peakCallInputTokens = profile.inputTokensPerStep * contextGrowthFactor * turnPeakFactor;

        return {
            monthlyRuns,
            activeUsers,
            effectiveCalls,
            peakCallInputTokens,
            inputTokensPerRun,
            outputTokensPerRun,
            totalInputTokens,
            totalOutputTokens,
            totalTokens,
            totalTokensMillions: totalTokens / 1_000_000,
            creditsPerRun: profile.creditsPerRun
        };
    }

    /**
     * Computes the cost of a shared On-Premise cluster across ALL processes using deploymentMode === 'onprem'.
     * Automatically scales node count if combined enterprise token demand exceeds one node's throughput.
     */
    function computeSharedOnPremCluster(totalOnPremTokensMillions, pricing, tierId) {
        const tier = getOnPremTier(pricing, tierId);
        if (totalOnPremTokensMillions <= 0) {
            return {
                tier,
                nodesRequired: 0,
                utilizationPct: 0,
                monthlyCapexEur: 0,
                monthlyMaintenanceEur: 0,
                monthlyElectricityEur: 0,
                monthlyColocationEur: 0,
                monthlyMlopsStaffEur: 0,
                totalMonthlyEur: 0,
                monthlyKwhMid: 0,
                monthlyKwhLow: 0,
                monthlyKwhHigh: 0,
                tierPue: (typeof tier.pue === "number" && tier.pue > 0) ? tier.pue : pricing.global.onPremPue,
                tierMaintenancePct: tier.annualMaintenancePct
            };
        }

        const nodesRequired = Math.max(1, Math.ceil(totalOnPremTokensMillions / tier.maxMonthlyTokensMillions));
        const capacityTokens = nodesRequired * tier.maxMonthlyTokensMillions;
        const utilization = Math.min(1, totalOnPremTokensMillions / capacityTokens);

        const monthlyCapexEur = (nodesRequired * tier.capexEur) / (tier.depreciationYears * 12);
        const monthlyMaintenanceEur = (nodesRequired * tier.capexEur * (tier.annualMaintenancePct / 100)) / 12;
        const monthlyColocationEur = nodesRequired * tier.colocationMonthlyEur;

        // MLOps staff scales sub-linearly with extra nodes (first node needs full base FTE, extra nodes +25% each)
        const fteCount = tier.mlopsFteRequired * (1 + (nodesRequired - 1) * 0.25);
        const monthlyMlopsStaffEur = (fteCount * tier.mlopsFteAnnualCostEur) / 12;

        // Power draw scales between idlePowerKw and peakPowerKw based on real utilization, multiplied by on-prem PUE
        const avgItPowerKw = nodesRequired * (tier.idlePowerKw + (tier.peakPowerKw - tier.idlePowerKw) * utilization);
        const monthlyItKwh = avgItPowerKw * 730;
        const tierPue = (typeof tier.pue === "number" && tier.pue > 0) ? tier.pue : pricing.global.onPremPue;
        const monthlyKwhMid = monthlyItKwh * tierPue;
        const monthlyKwhLow = monthlyKwhMid * 0.80;
        const monthlyKwhHigh = monthlyKwhMid * 1.25;

        const monthlyElectricityEur = monthlyKwhMid * pricing.global.electricityEurPerKwh;
        const totalMonthlyEur = monthlyCapexEur + monthlyMaintenanceEur + monthlyElectricityEur + monthlyColocationEur + monthlyMlopsStaffEur;

        return {
            tier,
            nodesRequired,
            utilizationPct: round(utilization * 100, 1),
            monthlyCapexEur,
            monthlyMaintenanceEur,
            monthlyElectricityEur,
            monthlyColocationEur,
            monthlyMlopsStaffEur,
            totalMonthlyEur,
            monthlyKwhMid,
            monthlyKwhLow,
            monthlyKwhHigh,
            tierPue,
            tierMaintenancePct: tier.annualMaintenancePct
        };
    }

    /**
     * Simulates an entire enterprise portfolio (all enabled departments/processes).
     */
    function simulatePortfolio(processes, pricing, complexityProfiles, options) {
        const currency = options.currency || pricing.global.defaultCurrency || "EUR";
        const onPremTierId = options.onPremTierId || "sme-node";
        const volumeScale = options.volumeScale || 1.0;
        const includeCloudInfra = (options.includeCloudInfra !== false);

        const enabledProcesses = processes.filter(p => p.enabled);

        // Pass 1: Estimate workloads and find total on-prem demand so shared cluster costs can be allocated fairly
        const prepared = enabledProcesses.map(rawProc => {
            const proc = Object.assign({}, rawProc, {
                volume: Math.max(1, Math.round(rawProc.volume * volumeScale)),
                seats: Math.max(1, Math.round((rawProc.processType === "seats" ? rawProc.volume : rawProc.seats) * volumeScale))
            });

            const workload = estimateWorkloadTokens(proc, complexityProfiles);
            return { proc, workload };
        });

        const totalOnPremTokensMillions = prepared
            .filter(item => item.proc.deploymentMode === "onprem")
            .reduce((sum, item) => sum + item.workload.totalTokensMillions, 0);

        const onPremCluster = computeSharedOnPremCluster(totalOnPremTokensMillions, pricing, onPremTierId);

        // Pass 2: Compute 4-pillar metrics per process
        const processResults = prepared.map(({ proc, workload }) => {
            // --- Baseline (Human-Only, No AI) ---
            const baselineHours = (workload.monthlyRuns * proc.manualMinutesPerUnit) / 60;
            const baselineCostEur = baselineHours * proc.hourlyWageEur;

            // --- Human-in-the-Loop (HITL) Labor ---
            const reviewedRuns = workload.monthlyRuns * (proc.hitlReviewPct / 100);
            const hitlHours = (reviewedRuns * proc.hitlReviewMinutes) / 60;
            const hitlCostEur = hitlHours * proc.hourlyWageEur;
            const netHoursFreed = baselineHours - hitlHours;

            // --- AI Cost, Cloud Platform Stack, Energy & Data Control by Deployment Mode ---
            let llmCostEur = 0;
            let fixedLlmEur = 0;
            let variableLlmEur = 0;
            let seatBaseEur = 0;
            let seatOverageEur = 0;
            let overageTokensMillions = 0;
            let longContextTriggered = false;
            let longContextMultiplierApplied = 1.0;
            let zeroDataRetention = true;
            let activeModelName = "";
            let shelfwareCostEur = 0;
            let energyKwh = { low: 0, mid: 0, high: 0 };
            let dataControlScore = 72;
            let seatBoundIssue = null;

            if (proc.deploymentMode === "api") {
                const model = getModel(pricing, proc.apiModelId);
                const apiCalc = computeApiTokenCostUsd(model, workload, pricing, proc.euResidencyRequired);
                llmCostEur = apiCalc.usd * pricing.global.usdToEurRate;
                variableLlmEur = llmCostEur;
                longContextTriggered = apiCalc.longContextTriggered;
                longContextMultiplierApplied = apiCalc.longContextMultiplierApplied;

                const kTokens = workload.totalTokens / 1000;
                const pue = pricing.global.cloudPue;
                energyKwh = {
                    low: (kTokens * model.whPer1kTokens.low * pue) / 1000,
                    mid: (kTokens * model.whPer1kTokens.mid * pue) / 1000,
                    high: (kTokens * model.whPer1kTokens.high * pue) / 1000
                };
                activeModelName = model.name || "";
                zeroDataRetention = (model.zeroDataRetention !== false);
                dataControlScore = model.dataControlScore
                    - (proc.dataSensitivity === "critical" ? 18 : proc.dataSensitivity === "high" ? 8 : 0)
                    - (zeroDataRetention ? 0 : 10);
            } else if (proc.deploymentMode === "seat") {
                const plan = getSeatPlan(pricing, proc.seatPlanId);
                const seatCount = proc.processType === "seats" ? proc.volume : proc.seats;
                const totalUsd = seatCount * (plan.pricePerSeatUsd || 20);
                seatBaseEur = totalUsd * pricing.global.usdToEurRate;

                if (plan.minSeats && seatCount < plan.minSeats) {
                    seatBoundIssue = { type: "min", limit: plan.minSeats, actual: seatCount, planName: plan.name };
                } else if (plan.maxSeats && seatCount > plan.maxSeats) {
                    seatBoundIssue = { type: "max", limit: plan.maxSeats, actual: seatCount, planName: plan.name };
                }

                // Shelfware = paid base licenses sitting idle
                const inactiveRatio = Math.max(0, 1 - (proc.activeUtilizationPct / 100));
                shelfwareCostEur = seatBaseEur * inactiveRatio;

                // Per-Seat included usage allowance & paid overage (Workspace Credits / Copilot Credits / Extra Usage)
                const activeSeats = seatCount * (proc.activeUtilizationPct / 100);
                const capPerActiveM = (typeof plan.includedTokensPerActiveSeatM === "number" && plan.includedTokensPerActiveSeatM > 0)
                    ? plan.includedTokensPerActiveSeatM
                    : 0;
                if (capPerActiveM > 0) {
                    const includedTotalM = activeSeats * capPerActiveM;
                    overageTokensMillions = Math.max(0, workload.totalTokensMillions - includedTotalM);
                    seatOverageEur = overageTokensMillions * (plan.overageUsdPer1MTokens || 5.0) * pricing.global.usdToEurRate;
                }

                llmCostEur = seatBaseEur + seatOverageEur;
                fixedLlmEur = seatBaseEur;
                variableLlmEur = seatOverageEur;

                // whPerUserMonthMid is expressed in Watt-hours (Wh) per active user/month -> divide by 1,000 for kWh
                const whPerUser = (typeof plan.whPerUserMonthMid === "number" && plan.whPerUserMonthMid > 0)
                    ? plan.whPerUserMonthMid
                    : 200;
                const baseMidKwh = (activeSeats * whPerUser * pricing.global.cloudPue) / 1000;
                const overageMidKwh = ((overageTokensMillions * 1000) * 0.45 * pricing.global.cloudPue) / 1000;
                const midKwh = baseMidKwh + overageMidKwh;
                energyKwh = { low: midKwh * 0.5, mid: midKwh, high: midKwh * 2.0 };
                dataControlScore = plan.dataControlScore - (proc.dataSensitivity === "critical" ? 16 : proc.dataSensitivity === "high" ? 6 : 0);
            } else if (proc.deploymentMode === "credits") {
                const selectedPlan = getSeatPlan(pricing, proc.seatPlanId);
                const plan = (selectedPlan && selectedPlan.billingModel === "credits")
                    ? selectedPlan
                    : (pricing.seatPlans.find(s => s.billingModel === "credits") || selectedPlan);
                const compKey = proc.complexity || "standard";
                const creditField = "creditsPerRun" + compKey.charAt(0).toUpperCase() + compKey.slice(1);
                const creditsPerRun = (plan && typeof plan[creditField] === "number" && plan[creditField] > 0)
                    ? plan[creditField]
                    : workload.creditsPerRun;
                const totalCredits = workload.monthlyRuns * creditsPerRun;
                const packs = Math.ceil(totalCredits / (plan.creditsPerPack || 25000));
                llmCostEur = packs * (plan.packPriceUsd || 200) * pricing.global.usdToEurRate;
                variableLlmEur = llmCostEur;

                const kTokens = workload.totalTokens / 1000;
                const midKwh = (kTokens * 0.45 * pricing.global.cloudPue) / 1000;
                energyKwh = { low: midKwh * 0.5, mid: midKwh, high: midKwh * 2.0 };
                dataControlScore = plan.dataControlScore - (proc.dataSensitivity === "critical" ? 15 : 5);
            } else if (proc.deploymentMode === "hybrid") {
                const plan = getSeatPlan(pricing, proc.seatPlanId);
                const seatCount = proc.processType === "seats" ? proc.volume : proc.seats;
                const seatUsd = seatCount * (plan.pricePerSeatUsd || 20);
                seatBaseEur = seatUsd * pricing.global.usdToEurRate;
                const inactiveRatio = Math.max(0, 1 - (proc.activeUtilizationPct / 100));
                shelfwareCostEur = seatBaseEur * inactiveRatio;

                if (plan.minSeats && seatCount < plan.minSeats) {
                    seatBoundIssue = { type: "min", limit: plan.minSeats, actual: seatCount, planName: plan.name };
                } else if (plan.maxSeats && seatCount > plan.maxSeats) {
                    seatBoundIssue = { type: "max", limit: plan.maxSeats, actual: seatCount, planName: plan.name };
                }

                const model = getModel(pricing, plan.overageApiModelId || proc.apiModelId);
                const apiCalc = computeApiTokenCostUsd(model, workload, pricing, proc.euResidencyRequired);
                const usageEur = apiCalc.usd * pricing.global.usdToEurRate;
                longContextTriggered = apiCalc.longContextTriggered;
                longContextMultiplierApplied = apiCalc.longContextMultiplierApplied;

                llmCostEur = seatBaseEur + usageEur;
                fixedLlmEur = seatBaseEur;
                variableLlmEur = usageEur;

                const kTokens = workload.totalTokens / 1000;
                const pue = pricing.global.cloudPue;
                energyKwh = {
                    low: (kTokens * model.whPer1kTokens.low * pue) / 1000,
                    mid: (kTokens * model.whPer1kTokens.mid * pue) / 1000,
                    high: (kTokens * model.whPer1kTokens.high * pue) / 1000
                };
                activeModelName = model.name || "";
                zeroDataRetention = (model.zeroDataRetention !== false);
                dataControlScore = plan.dataControlScore
                    - (proc.dataSensitivity === "critical" ? 12 : 4)
                    - (zeroDataRetention ? 0 : 10);
            } else if (proc.deploymentMode === "onprem") {
                const share = totalOnPremTokensMillions > 0
                    ? workload.totalTokensMillions / totalOnPremTokensMillions
                    : 0;
                llmCostEur = onPremCluster.totalMonthlyEur * share;
                fixedLlmEur = llmCostEur;
                energyKwh = {
                    low: onPremCluster.monthlyKwhLow * share,
                    mid: onPremCluster.monthlyKwhMid * share,
                    high: onPremCluster.monthlyKwhHigh * share
                };
                dataControlScore = onPremCluster.tier.dataControlScore - (proc.dataSensitivity === "critical" ? 2 : 0);
            }

            // Cloud-only surround infrastructure stack (RAG DB, OCR, Managed Hosting/PrivateLink, Guardrails/Audit)
            const cloudInfraBreakdown = computeCloudInfra(proc, workload, pricing, includeCloudInfra);
            const cloudInfraCostEur = cloudInfraBreakdown.totalEur;
            const aiCostEur = llmCostEur + cloudInfraCostEur;
            const fixedAiEur = fixedLlmEur + cloudInfraBreakdown.fixedEur;
            const variableAiEur = variableLlmEur + cloudInfraBreakdown.variableEur;

            // Integration, prompt engineering, monitoring & governance amortized monthly
            const opsCostEur = proc.monthlyIntegrationOpsEur;

            // CO2 emissions in kg
            const gridG = pricing.global.gridCarbonGCo2PerKwh;
            const co2Kg = {
                low: (energyKwh.low * gridG) / 1000,
                mid: (energyKwh.mid * gridG) / 1000,
                high: (energyKwh.high * gridG) / 1000
            };

            const totalAiScenarioEur = aiCostEur + hitlCostEur + opsCostEur;
            const netSavingsEur = baselineCostEur - totalAiScenarioEur;

            // Human rubber-stamping / verification fatigue indicator
            // For seat-based processes, divide reviewed runs by ACTIVE users (not inactive shelfware seats)
            const activeReviewers = proc.processType === "seats" ? workload.activeUsers : proc.seats;
            const reviewsPerStaffPerDay = activeReviewers > 0 ? (reviewedRuns / activeReviewers) / 21 : 0;
            let fatigueRisk = "Low";
            if (proc.hitlReviewPct >= 80 && reviewsPerStaffPerDay >= 25) fatigueRisk = "High";
            else if (proc.hitlReviewPct >= 50 && reviewsPerStaffPerDay >= 12) fatigueRisk = "Medium";
            else if (proc.hitlReviewPct < 20 && (proc.dataSensitivity === "high" || proc.dataSensitivity === "critical")) fatigueRisk = "Oversight Gap";

            return {
                id: proc.id,
                department: proc.department,
                name: proc.name,
                deploymentMode: proc.deploymentMode,
                monthlyRuns: workload.monthlyRuns,
                effectiveCallsPerRun: workload.effectiveCalls,
                totalTokensMillions: workload.totalTokensMillions,
                llmCostEur,
                cloudInfraCostEur,
                cloudInfraBreakdown,
                seatBaseEur,
                seatOverageEur,
                overageTokensMillions,
                longContextTriggered,
                longContextMultiplierApplied,
                zeroDataRetention,
                activeModelName,
                fixedAiEur,
                variableAiEur,
                aiCostEur,
                hitlCostEur,
                opsCostEur,
                totalAiScenarioEur,
                baselineCostEur,
                netSavingsEur,
                baselineHours,
                hitlHours,
                netHoursFreed,
                energyKwh,
                co2Kg,
                dataControlScore: Math.max(0, Math.min(100, Math.round(dataControlScore))),
                shelfwareCostEur,
                fatigueRisk,
                seatBoundIssue,
                highRiskEuAiAct: proc.dataSensitivity === "critical"
            };
        });

        // Aggregate enterprise totals
        const totalsEur = processResults.reduce((acc, r) => {
            acc.llmCost += (r.llmCostEur || 0);
            acc.cloudInfraCost += (r.cloudInfraCostEur || 0);
            acc.seatOverageCost += (r.seatOverageEur || 0);
            acc.ragDbCost += (r.cloudInfraBreakdown ? r.cloudInfraBreakdown.ragDbEur : 0);
            acc.ocrCost += (r.cloudInfraBreakdown ? r.cloudInfraBreakdown.ocrEur : 0);
            acc.hostingCost += (r.cloudInfraBreakdown ? r.cloudInfraBreakdown.hostingEur : 0);
            acc.guardrailsCost += (r.cloudInfraBreakdown ? r.cloudInfraBreakdown.guardrailsEur : 0);
            acc.aiCost += r.aiCostEur;
            acc.hitlCost += r.hitlCostEur;
            acc.opsCost += r.opsCostEur;
            acc.totalAiScenario += r.totalAiScenarioEur;
            acc.baselineCost += r.baselineCostEur;
            acc.netSavings += r.netSavingsEur;
            acc.baselineHours += r.baselineHours;
            acc.hitlHours += r.hitlHours;
            acc.netHoursFreed += r.netHoursFreed;
            acc.shelfwareCost += r.shelfwareCostEur;
            acc.totalTokensMillions += r.totalTokensMillions;
            acc.energyKwh.low += r.energyKwh.low;
            acc.energyKwh.mid += r.energyKwh.mid;
            acc.energyKwh.high += r.energyKwh.high;
            acc.co2Kg.low += r.co2Kg.low;
            acc.co2Kg.mid += r.co2Kg.mid;
            acc.co2Kg.high += r.co2Kg.high;
            return acc;
        }, {
            llmCost: 0, cloudInfraCost: 0, seatOverageCost: 0,
            ragDbCost: 0, ocrCost: 0, hostingCost: 0, guardrailsCost: 0,
            aiCost: 0, hitlCost: 0, opsCost: 0, totalAiScenario: 0,
            baselineCost: 0, netSavings: 0, baselineHours: 0, hitlHours: 0,
            netHoursFreed: 0, shelfwareCost: 0, totalTokensMillions: 0,
            energyKwh: { low: 0, mid: 0, high: 0 },
            co2Kg: { low: 0, mid: 0, high: 0 }
        });

        const avgDataControl = processResults.length > 0
            ? Math.round(processResults.reduce((s, r) => s + r.dataControlScore, 0) / processResults.length)
            : 0;

        const fteFreed = totalsEur.netHoursFreed / (pricing.global.annualWorkingHoursPerFte / 12);
        const roiPct = (totalsEur.aiCost + totalsEur.opsCost) > 0
            ? (totalsEur.netSavings / (totalsEur.aiCost + totalsEur.opsCost)) * 100
            : 0;

        const highFatigueCount = processResults.filter(r => r.fatigueRisk === "High" || r.fatigueRisk === "Oversight Gap").length;
        const euAiActCount = processResults.filter(r => r.highRiskEuAiAct).length;
        const nonZdrCount = processResults.filter(r => r.zeroDataRetention === false).length;

        // Convert financial totals to display currency
        const conv = val => eurToDisplay(val, pricing, currency);

        return {
            currency,
            symbol: currency === "EUR" ? "€" : "$",
            activeCount: processResults.length,
            includeCloudInfra,
            processes: processResults.map(r => Object.assign({}, r, {
                llmCost: conv(r.llmCostEur || 0),
                cloudInfraCost: conv(r.cloudInfraCostEur || 0),
                seatOverageCost: conv(r.seatOverageEur || 0),
                fixedAi: conv(r.fixedAiEur || 0),
                variableAi: conv(r.variableAiEur || 0),
                cloudInfraDisplay: {
                    ragDb: conv(r.cloudInfraBreakdown ? r.cloudInfraBreakdown.ragDbEur : 0),
                    ocr: conv(r.cloudInfraBreakdown ? r.cloudInfraBreakdown.ocrEur : 0),
                    hosting: conv(r.cloudInfraBreakdown ? r.cloudInfraBreakdown.hostingEur : 0),
                    guardrails: conv(r.cloudInfraBreakdown ? r.cloudInfraBreakdown.guardrailsEur : 0)
                },
                aiCost: conv(r.aiCostEur),
                hitlCost: conv(r.hitlCostEur),
                opsCost: conv(r.opsCostEur),
                totalAiScenario: conv(r.totalAiScenarioEur),
                baselineCost: conv(r.baselineCostEur),
                netSavings: conv(r.netSavingsEur),
                shelfwareCost: conv(r.shelfwareCostEur)
            })),
            totals: {
                llmCost: conv(totalsEur.llmCost),
                cloudInfraCost: conv(totalsEur.cloudInfraCost),
                seatOverageCost: conv(totalsEur.seatOverageCost),
                cloudInfraBreakdown: {
                    ragDb: conv(totalsEur.ragDbCost),
                    ocr: conv(totalsEur.ocrCost),
                    hosting: conv(totalsEur.hostingCost),
                    guardrails: conv(totalsEur.guardrailsCost)
                },
                aiCost: conv(totalsEur.aiCost),
                hitlCost: conv(totalsEur.hitlCost),
                opsCost: conv(totalsEur.opsCost),
                totalAiScenario: conv(totalsEur.totalAiScenario),
                baselineCost: conv(totalsEur.baselineCost),
                netSavings: conv(totalsEur.netSavings),
                shelfwareCost: conv(totalsEur.shelfwareCost),
                baselineHours: totalsEur.baselineHours,
                hitlHours: totalsEur.hitlHours,
                netHoursFreed: totalsEur.netHoursFreed,
                fteFreed,
                roiPct,
                totalTokensMillions: totalsEur.totalTokensMillions,
                energyKwh: totalsEur.energyKwh,
                co2Kg: totalsEur.co2Kg,
                dataControlScore: avgDataControl,
                highFatigueCount,
                euAiActCount,
                nonZdrCount
            },
            onPremCluster: Object.assign({}, onPremCluster, {
                totalMonthlyDisplay: conv(onPremCluster.totalMonthlyEur),
                monthlyCapexDisplay: conv(onPremCluster.monthlyCapexEur),
                monthlyElectricityDisplay: conv(onPremCluster.monthlyElectricityEur),
                monthlyMlopsStaffDisplay: conv(onPremCluster.monthlyMlopsStaffEur)
            })
        };
    }

    /**
     * Migrates a loaded or imported pricing.json object to the active schema version,
     * backfilling missing fields (cache-write, long-context, seat caps/overages,
     * per-tier PUE, Cloud Platform Stack, branding, and new default tiers) without
     * overwriting user-customized prices or explicit zero values.
     */
    function migratePricingSchema(loadedPricing, defaultPricing) {
        if (!loadedPricing || typeof loadedPricing !== "object") {
            return defaultPricing ? structuredClone(defaultPricing) : {};
        }
        const migrated = structuredClone(loadedPricing);
        if (!defaultPricing || typeof defaultPricing !== "object") {
            return migrated;
        }

        // 1. Backfill missing global keys (preserving explicit 0 values)
        migrated.global = Object.assign({}, defaultPricing.global || {}, migrated.global || {});
        if (defaultPricing.global) {
            Object.keys(defaultPricing.global).forEach(k => {
                if (migrated.global[k] === undefined || migrated.global[k] === null) {
                    migrated.global[k] = defaultPricing.global[k];
                }
            });
        }

        // 2. Backfill gridPresets if absent
        if (!Array.isArray(migrated.gridPresets) || migrated.gridPresets.length === 0) {
            migrated.gridPresets = structuredClone(defaultPricing.gridPresets || []);
        }

        // 3. Backfill API model schema additions (long-context, ZDR, residency, energy)
        if (Array.isArray(migrated.apiModels) && Array.isArray(defaultPricing.apiModels)) {
            migrated.apiModels.forEach(m => {
                const def = defaultPricing.apiModels.find(d => d.id === m.id);
                if (!def) return;
                const loadedVerApi = migrated.meta && migrated.meta.version;
                const curVerApi = defaultPricing.meta && defaultPricing.meta.version;
                ["longContextThresholdTokens", "longContextMultiplier", "longContextInputMultiplier", "longContextOutputMultiplier", "zeroDataRetention", "euResidencyAvailable", "dataControlScore", "lockInRisk"].forEach(field => {
                    if (m[field] === undefined && def[field] !== undefined) {
                        m[field] = def[field];
                    }
                });
                // Remove obsolete long-context cliffs retired in v1.4.1 (e.g., Claude 4.6+ flat 1M context)
                if (loadedVerApi !== curVerApi && def.longContextThresholdTokens === undefined) {
                    delete m.longContextThresholdTokens;
                    delete m.longContextMultiplier;
                    delete m.longContextInputMultiplier;
                    delete m.longContextOutputMultiplier;
                }
                if (!m.whPer1kTokens && def.whPer1kTokens) {
                    m.whPer1kTokens = structuredClone(def.whPer1kTokens);
                }
            });
        }

        // 4. Backfill Seat / Credit plan schema additions & fix legacy kWh-vs-Wh values
        if (Array.isArray(migrated.seatPlans) && Array.isArray(defaultPricing.seatPlans)) {
            migrated.seatPlans.forEach(sp => {
                const def = defaultPricing.seatPlans.find(d => d.id === sp.id);
                if (!def) return;
                if (typeof sp.whPerUserMonthMid === "number" && sp.whPerUserMonthMid < 10) {
                    sp.whPerUserMonthMid = def.whPerUserMonthMid;
                }
                ["includedTokensPerActiveSeatM", "overageUsdPer1MTokens", "minSeats", "maxSeats", "creditsPerRunAgentic", "dataControlScore", "lockInRisk"].forEach(field => {
                    if (sp[field] === undefined && def[field] !== undefined) {
                        sp[field] = def[field];
                    }
                });
            });
        }

        // 5. Backfill On-Premise tier schema additions (PUE, throughput upgrades, new default tiers)
        if (Array.isArray(migrated.onPremiseTiers) && Array.isArray(defaultPricing.onPremiseTiers)) {
            const loadedVer = migrated.meta && migrated.meta.version;
            const curVer = defaultPricing.meta && defaultPricing.meta.version;
            migrated.onPremiseTiers.forEach(tr => {
                const def = defaultPricing.onPremiseTiers.find(d => d.id === tr.id);
                if (!def) return;
                if (loadedVer !== curVer && typeof tr.maxMonthlyTokensMillions === "number" && tr.maxMonthlyTokensMillions < def.maxMonthlyTokensMillions) {
                    tr.maxMonthlyTokensMillions = def.maxMonthlyTokensMillions;
                }
                if (tr.pue === undefined && def.pue !== undefined) {
                    tr.pue = def.pue;
                }
            });
            defaultPricing.onPremiseTiers.forEach((def, idx) => {
                if (!migrated.onPremiseTiers.some(tr => tr.id === def.id)) {
                    migrated.onPremiseTiers.splice(Math.min(idx, migrated.onPremiseTiers.length), 0, structuredClone(def));
                }
            });
        } else if (Array.isArray(defaultPricing.onPremiseTiers)) {
            migrated.onPremiseTiers = structuredClone(defaultPricing.onPremiseTiers);
        }

        // 6. Backfill Cloud Platform Stack (merging any missing sub-keys)
        if (!migrated.cloudInfra && defaultPricing.cloudInfra) {
            migrated.cloudInfra = structuredClone(defaultPricing.cloudInfra);
        } else if (migrated.cloudInfra && defaultPricing.cloudInfra) {
            Object.entries(defaultPricing.cloudInfra).forEach(([k, v]) => {
                if (migrated.cloudInfra[k] === undefined) {
                    migrated.cloudInfra[k] = structuredClone(v);
                } else if (v && typeof v === "object" && !Array.isArray(v)) {
                    migrated.cloudInfra[k] = Object.assign({}, v, migrated.cloudInfra[k]);
                }
            });
        }

        // 7. Backfill Branding
        if (!migrated.branding && defaultPricing.branding) {
            migrated.branding = structuredClone(defaultPricing.branding);
        } else if (migrated.branding && defaultPricing.branding) {
            migrated.branding = Object.assign({}, defaultPricing.branding, migrated.branding);
        }

        // 8. Sync meta version & sources if missing
        migrated.meta = Object.assign({}, defaultPricing.meta || {}, migrated.meta || {});
        if (defaultPricing.meta && defaultPricing.meta.version) {
            migrated.meta.version = defaultPricing.meta.version;
        }

        return migrated;
    }

    /**
     * Normalizes either a v2+ scenario (`processes` array) or legacy v1 scenario
     * (`departments` array) into a complete, engine-ready processes array.
     */
    function normalizeScenarioProcesses(parsed, pricing, defaultTemplates) {
        const hasV2Procs = Array.isArray(parsed && parsed.processes) && parsed.processes.length > 0;
        const hasV1Depts = Array.isArray(parsed && parsed.departments);

        if (!hasV2Procs && !hasV1Depts) {
            throw new Error("Unrecognized scenario JSON format (missing processes/departments).");
        }

        const defaultApiId = (pricing && Array.isArray(pricing.apiModels) && pricing.apiModels[0]) ? pricing.apiModels[0].id : "gemini-3.8-flash";
        const defaultSeatId = (pricing && Array.isArray(pricing.seatPlans) && pricing.seatPlans[0]) ? pricing.seatPlans[0].id : "ms365-copilot-ent";

        const tplById = {};
        if (Array.isArray(defaultTemplates)) {
            defaultTemplates.forEach(tpl => { if (tpl && tpl.id) tplById[tpl.id] = tpl; });
        }

        if (hasV2Procs) {
            return parsed.processes.map(p => {
                const tpl = p && p.id ? tplById[p.id] : null;
                const defaultDocHeavy = tpl && typeof tpl.documentHeavy === "boolean" ? tpl.documentHeavy : undefined;
                return Object.assign({
                    enabled: false,
                    processType: "workflow",
                unitLabel: "cases / month",
                volumeMin: 10,
                volumeMax: 50000,
                volumeStep: 10,
                complexity: "standard",
                deploymentMode: "api",
                apiModelId: defaultApiId,
                seatPlanId: defaultSeatId,
                seats: 10,
                activeUtilizationPct: 80,
                manualMinutesPerUnit: 10,
                hitlReviewPct: 50,
                hitlReviewMinutes: 3,
                hourlyWageEur: 60,
                monthlyIntegrationOpsEur: 400,
                    dataSensitivity: "medium",
                    euResidencyRequired: true,
                    ...(defaultDocHeavy !== undefined ? { documentHeavy: defaultDocHeavy } : {})
                }, p);
            });
        }

        const deptMap = {};
        parsed.departments.forEach(d => { deptMap[d.id] = d; });
        const baseTemplates = Array.isArray(defaultTemplates) ? defaultTemplates : [];
        const merged = structuredClone(baseTemplates).map(tpl => {
            if (deptMap[tpl.id]) return Object.assign({}, tpl, deptMap[tpl.id], { enabled: true });
            return Object.assign({}, tpl, { enabled: false });
        });
        parsed.departments.forEach(d => {
            if (!merged.some(m => m.id === d.id)) {
                merged.push(Object.assign({}, d, { enabled: true }));
            }
        });
        return merged;
    }

    return {
        simulatePortfolio,
        estimateWorkloadTokens,
        migratePricingSchema,
        normalizeScenarioProcesses,
        usdToDisplay,
        eurToDisplay
    };
})();
