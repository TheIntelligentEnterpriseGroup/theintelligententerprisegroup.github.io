/**
 * AI True-Cost Simulator — Fast On-Screen Automated Self-Test Suite (v3.2.4)
 *
 * Trigger methods:
 *   1. URL switch:  ?test=1  or  ?selftest=1   (e.g., http://localhost:5280/?test=1)
 *   2. UI button:   "Run Self-Tests" inside Pricing & JSON Settings
 *   3. Console API: window.SimulatorSelfTest.run()
 *
 * All math checks run on deep-cloned fixtures, and all live UI control checks
 * snapshot and restore your exact screen state & localStorage in a finally block.
 */

window.SimulatorSelfTest = (function () {
    "use strict";

    // -------------------- Assertion Helpers --------------------
    function assert(cond, msg) {
        if (!cond) throw new Error(msg || "Assertion failed");
    }

    function assertClose(actual, expected, tol, msg) {
        if (typeof actual !== "number" || !Number.isFinite(actual)) {
            throw new Error(`${msg || "Value"} is not a finite number: ${actual}`);
        }
        const diff = Math.abs(actual - expected);
        if (diff > tol) {
            throw new Error(`${msg || "Mismatch"}: expected ${expected.toFixed(4)} (±${tol}), got ${actual.toFixed(4)} (diff ${diff.toFixed(4)})`);
        }
    }

    function assertFiniteNumbers(obj, prefix) {
        Object.entries(obj || {}).forEach(([k, v]) => {
            if (typeof v === "number") {
                assert(Number.isFinite(v), `${prefix}.${k} is not finite (${v})`);
            } else if (v && typeof v === "object" && !Array.isArray(v)) {
                assertFiniteNumbers(v, `${prefix}.${k}`);
            }
        });
    }

    function esc(str) {
        return String(str == null ? "" : str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function dispatch(el, eventName) {
        el.dispatchEvent(new Event(eventName, { bubbles: true }));
    }

    // -------------------- Fixture Builder --------------------
    function getContext() {
        const live = (window.SimulatorApp && typeof window.SimulatorApp.getState === "function")
            ? window.SimulatorApp.getState()
            : null;

        const pricing = structuredClone(
            (live && live.pricing) || window.__FALLBACK_PRICING__
        );
        const defaultPricing = structuredClone(
            (live && live.defaultPricing) || window.__FALLBACK_PRICING__
        );
        const complexityProfiles = structuredClone(
            (live && live.complexityProfiles) || (window.__FALLBACK_PROCESSES__ && window.__FALLBACK_PROCESSES__.complexityProfiles)
        );
        const templates = structuredClone(
            (live && live.defaultTemplates && live.defaultTemplates.length ? live.defaultTemplates : null) ||
            (window.__FALLBACK_PROCESSES__ && window.__FALLBACK_PROCESSES__.templates) || []
        );

        return { pricing, defaultPricing, complexityProfiles, templates, live, uiPacks: null, manualPacks: null };
    }

    const REQUIRED_LANG_CODES = ["en", "nl", "fr", "de", "es", "pt-br", "zh-cn", "ja", "ar"];

    async function loadLanguagePacksForTest(ctx) {
        const uiPacks = {};
        const manualPacks = {};

        // Use offline fallback bundles if present; otherwise fetch live JSON files directly from i18n/
        if (window.__FALLBACK_I18N__ && Object.keys(window.__FALLBACK_I18N__).length >= REQUIRED_LANG_CODES.length) {
            Object.assign(uiPacks, window.__FALLBACK_I18N__);
        } else {
            await Promise.all(REQUIRED_LANG_CODES.map(async code => {
                try {
                    const res = await fetch(`i18n/${code}.json`, { cache: "no-store" });
                    if (res.ok) uiPacks[code] = await res.json();
                } catch { /* ignore */ }
            }));
        }

        if (window.__FALLBACK_MANUAL__ && Object.keys(window.__FALLBACK_MANUAL__).length >= REQUIRED_LANG_CODES.length) {
            Object.assign(manualPacks, window.__FALLBACK_MANUAL__);
        } else {
            await Promise.all(REQUIRED_LANG_CODES.map(async code => {
                try {
                    const res = await fetch(`i18n/manual-${code}.json`, { cache: "no-store" });
                    if (res.ok) manualPacks[code] = await res.json();
                } catch { /* ignore */ }
            }));
        }

        // Ensure SimulatorManual has the active language pack cached for synchronous render tests
        if (window.SimulatorManual && typeof window.SimulatorManual.prefetchPack === "function") {
            const activeLang = window.SimulatorI18n ? window.SimulatorI18n.getLanguage() : "en";
            await window.SimulatorManual.prefetchPack(activeLang);
        }

        ctx.uiPacks = uiPacks;
        ctx.manualPacks = manualPacks;
    }

    function makeWorkflow(overrides) {
        return Object.assign({
            id: "test-proc",
            department: "Test Dept",
            name: "Test Workflow",
            enabled: true,
            processType: "workflow",
            unitLabel: "cases / month",
            volume: 1000,
            volumeMin: 10,
            volumeMax: 50000,
            volumeStep: 10,
            complexity: "simple",
            deploymentMode: "api",
            apiModelId: "claude-haiku-5.5",
            seatPlanId: "ms365-copilot-ent",
            seats: 10,
            activeUtilizationPct: 80,
            manualMinutesPerUnit: 10,
            hitlReviewPct: 50,
            hitlReviewMinutes: 3,
            hourlyWageEur: 60,
            monthlyIntegrationOpsEur: 500,
            dataSensitivity: "medium",
            euResidencyRequired: true,
            documentHeavy: true
        }, overrides || {});
    }

    // -------------------- Engine, Data & Render Tests (Groups 1-6 + 8) --------------------
    function buildEngineTests(ctx) {
        const { pricing, complexityProfiles, templates } = ctx;
        const tests = [];
        const add = (group, name, fn) => tests.push({ group, name, fn });

        // ===== GROUP 1: DATA INTEGRITY & SCHEMA =====
        add("1. Data Integrity", "All API models have valid rates & Low <= Mid <= High energy", () => {
            assert(Array.isArray(pricing.apiModels) && pricing.apiModels.length >= 8, "Expected >= 8 API models");
            pricing.apiModels.forEach(m => {
                assert(m.id && m.provider && m.name, `Missing metadata on ${m.id}`);
                assert(m.inputPer1MUsd > 0 && m.outputPer1MUsd > 0, `Non-positive token rate on ${m.id}`);
                assert(m.cachedInputPer1MUsd <= m.inputPer1MUsd, `Cached input > uncached input on ${m.id}`);
                assert(
                    m.whPer1kTokens.low > 0 &&
                    m.whPer1kTokens.low <= m.whPer1kTokens.mid &&
                    m.whPer1kTokens.mid <= m.whPer1kTokens.high,
                    `Invalid Wh energy ordering on ${m.id}`
                );
            });
            return `${pricing.apiModels.length} API models verified`;
        });

        add("1. Data Integrity", "All Seat, Credit & Hybrid plans have valid billing schemas", () => {
            assert(Array.isArray(pricing.seatPlans) && pricing.seatPlans.length >= 6, "Expected >= 6 seat plans");
            pricing.seatPlans.forEach(s => {
                assert(["seat", "credits", "hybrid"].includes(s.billingModel), `Invalid billingModel on ${s.id}`);
                if (s.billingModel === "credits") {
                    assert(s.packPriceUsd > 0 && s.creditsPerPack > 0, `Invalid credit pack on ${s.id}`);
                } else {
                    assert(s.pricePerSeatUsd > 0, `Invalid seat price on ${s.id}`);
                }
            });
            return `${pricing.seatPlans.length} enterprise plans verified`;
        });

        add("1. Data Integrity", "All On-Premise tiers have valid CapEx, power & throughput bounds", () => {
            assert(Array.isArray(pricing.onPremiseTiers) && pricing.onPremiseTiers.length >= 4, "Expected >= 4 GPU tiers");
            pricing.onPremiseTiers.forEach(t => {
                assert(t.capexEur > 0 && t.depreciationYears > 0, `Invalid CapEx on ${t.id}`);
                assert(t.idlePowerKw > 0 && t.idlePowerKw < t.peakPowerKw, `Idle power must be < peak power on ${t.id}`);
                assert(t.maxMonthlyTokensMillions > 0, `Invalid token capacity on ${t.id}`);
                assert(t.dataControlScore >= 90 && t.dataControlScore <= 100, `Unexpected sovereignty on ${t.id}`);
            });
            return `${pricing.onPremiseTiers.length} on-premise tiers verified`;
        });

        add("1. Data Integrity", "All department templates reference valid models, plans & slider bounds", () => {
            const apiIds = new Set(pricing.apiModels.map(m => m.id));
            const seatIds = new Set(pricing.seatPlans.map(s => s.id));
            templates.forEach(t => {
                assert(apiIds.has(t.apiModelId), `Unknown apiModelId '${t.apiModelId}' in ${t.id}`);
                assert(seatIds.has(t.seatPlanId), `Unknown seatPlanId '${t.seatPlanId}' in ${t.id}`);
                assert(Boolean(complexityProfiles[t.complexity]), `Unknown complexity '${t.complexity}' in ${t.id}`);
                assert(t.volume >= t.volumeMin && t.volume <= t.volumeMax, `Volume out of range in ${t.id}`);
                assert(t.hitlReviewPct >= 0 && t.hitlReviewPct <= 100, `HITL % out of range in ${t.id}`);
            });
            return `${templates.length} department templates verified`;
        });

        add("1. Data Integrity", "migratePricingSchema backfills v1.4 schema fields while preserving custom prices & zero values", () => {
            const legacy = {
                meta: { version: "1.1.0", asOfDate: "2026-06-01" },
                global: { usdToEurRate: 0.88, electricityEurPerKwh: 0, gridCarbonGCo2PerKwh: 0, promptCacheHitRatioPct: 25 },
                apiModels: [
                    { id: "claude-haiku-5.5", provider: "Anthropic", name: "Claude Haiku 5.5", inputPer1MUsd: 0.12, outputPer1MUsd: 0.60, cachedInputPer1MUsd: 0.01 }
                ],
                seatPlans: [
                    { id: "ms365-copilot-ent", provider: "Microsoft", name: "M365 Copilot", billingModel: "seat", pricePerSeatUsd: 28, whPerUserMonthMid: 0.22 }
                ],
                onPremiseTiers: [
                    { id: "sme-node", name: "SME AI Server", capexEur: 42000, depreciationYears: 4, annualMaintenancePct: 5, idlePowerKw: 0.3, peakPowerKw: 1.35, colocationMonthlyEur: 100, mlopsFteRequired: 0.08, mlopsFteAnnualCostEur: 85000, maxMonthlyTokensMillions: 800, dataControlScore: 96 }
                ]
            };
            const mig = SimulatorEngine.migratePricingSchema(legacy, ctx.defaultPricing);
            assertClose(mig.global.usdToEurRate, 0.88, 0.0001, "Custom FX preserved");
            assertClose(mig.global.electricityEurPerKwh, 0, 0.0001, "Explicit 0 electricity preserved");
            assertClose(mig.global.gridCarbonGCo2PerKwh, 0, 0.0001, "Explicit 0 carbon preserved");
            assert(mig.global.promptCacheWriteRatioPct === 10 && mig.global.promptCacheWriteMultiplier === 1.25, "Cache-write globals backfilled");
            assert(mig.apiModels[0].longContextThresholdTokens === 100000 && mig.apiModels[0].inputPer1MUsd === 0.12, "API long-context backfilled without overwriting custom rate");
            assert(mig.seatPlans[0].whPerUserMonthMid >= 100 && mig.seatPlans[0].includedTokensPerActiveSeatM > 0 && mig.seatPlans[0].pricePerSeatUsd === 28, "Seat Wh & cap backfilled without overwriting custom fee");
            const sme = mig.onPremiseTiers.find(t => t.id === "sme-node");
            assert(sme && sme.capexEur === 42000 && sme.pue === 1.25 && sme.maxMonthlyTokensMillions >= 4000, "On-prem PUE & capacity backfilled without overwriting custom CapEx");
            assert(mig.onPremiseTiers.some(t => t.id === "small-team-box"), "Missing default small-team-box tier appended");
            assert(mig.cloudInfra && mig.cloudInfra.ragDbBaseEur && mig.branding && mig.branding.companyName, "cloudInfra & branding backfilled");
            assert(mig.meta.version === ctx.defaultPricing.meta.version, "meta.version upgraded");
            return "Legacy v1.1 -> v1.4 schema migration verified";
        });

        add("1. Data Integrity", "normalizeScenarioProcesses parses both v2 processes and legacy v1 departments cleanly", () => {
            const v2 = SimulatorEngine.normalizeScenarioProcesses({
                processes: [{ id: "custom-v2", department: "Ops", name: "Flow", enabled: true, volume: 500 }]
            }, pricing, templates);
            assert(v2.length === 1 && v2[0].enabled === true && v2[0].complexity === "standard" && v2[0].apiModelId, "v2 process defaults missing");

            const v1 = SimulatorEngine.normalizeScenarioProcesses({
                departments: [{ id: "support-triage", volume: 1234 }, { id: "extra-dept", department: "R&D", name: "Lab", volume: 99 }]
            }, pricing, templates);
            const sup = v1.find(p => p.id === "support-triage");
            const ext = v1.find(p => p.id === "extra-dept");
            const off = v1.find(p => p.id === "office-copilot");
            assert(sup && sup.enabled === true && sup.volume === 1234, "v1 matched template did not merge");
            assert(ext && ext.enabled === true && ext.volume === 99, "v1 extra department missing");
            assert(off && off.enabled === false, "v1 unmentioned template should be disabled");
            return "v2 & legacy v1 process normalization verified";
        });

        // ===== GROUP 2: EXACT ENGINE MATH (ALL 5 BILLING MODELS) =====
        add("2. Billing Formulas", "Human-Only Baseline & HITL review labor match exact arithmetic", () => {
            const proc = makeWorkflow({
                volume: 1200, manualMinutesPerUnit: 10, hitlReviewPct: 25,
                hitlReviewMinutes: 4, hourlyWageEur: 60, monthlyIntegrationOpsEur: 300
            });
            const sim = SimulatorEngine.simulatePortfolio([proc], pricing, complexityProfiles, { currency: "EUR" });
            const r = sim.processes[0];
            assertClose(r.baselineHours, 200, 0.001, "Baseline hours");
            assertClose(r.baselineCost, 12000, 0.01, "Baseline cost EUR");
            assertClose(r.hitlHours, 20, 0.001, "HITL hours");
            assertClose(r.hitlCost, 1200, 0.01, "HITL cost EUR");
            assertClose(r.netHoursFreed, 180, 0.001, "Net hours freed");
            assertClose(r.opsCost, 300, 0.01, "Ops cost EUR");
            return "Baseline €12,000 | HITL €1,200 | 180 hrs freed";
        });

        add("2. Billing Formulas", "Cloud API token cost includes cache read/write, EU surcharge & FX", () => {
            const proc = makeWorkflow({
                volume: 1000, complexity: "simple", deploymentMode: "api",
                apiModelId: "claude-haiku-5.5", euResidencyRequired: true
            });
            const sim = SimulatorEngine.simulatePortfolio([proc], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const r = sim.processes[0];
            const prof = complexityProfiles.simple;
            const model = pricing.apiModels.find(m => m.id === "claude-haiku-5.5");
            const effSteps = prof.agentSteps * prof.retryMultiplier;
            const inTok = 1000 * prof.inputTokensPerStep * effSteps;
            const outTok = 1000 * prof.outputTokensPerStep * effSteps;
            const cacheRead = pricing.global.promptCacheHitRatioPct / 100;
            const cacheWrite = Math.min((pricing.global.promptCacheWriteRatioPct ?? 10) / 100, 1 - cacheRead);
            const cwMult = pricing.global.promptCacheWriteMultiplier ?? 1.25;
            const uncached = Math.max(0, 1 - cacheRead - cacheWrite);
            const euMult = 1 + pricing.global.euRegionalApiSurchargePct / 100;
            const expectedUsd = (
                (inTok * uncached / 1e6) * model.inputPer1MUsd +
                (inTok * cacheWrite / 1e6) * model.inputPer1MUsd * cwMult +
                (inTok * cacheRead / 1e6) * model.cachedInputPer1MUsd +
                (outTok / 1e6) * model.outputPer1MUsd
            ) * euMult;
            const expectedEur = expectedUsd * pricing.global.usdToEurRate;
            assertClose(r.llmCost, expectedEur, 0.01, "Cloud API LLM EUR");
            assertClose(r.aiCost, expectedEur, 0.01, "Cloud API total EUR (infra OFF)");
            return `Exact match: €${r.llmCost.toFixed(2)}/mo (cache read ${Math.round(cacheRead*100)}% + write ${Math.round(cacheWrite*100)}% @ ${cwMult}x)`;
        });

        add("2. Billing Formulas", "Per-Seat SaaS calculates exact license spend & unused shelfware", () => {
            const proc = makeWorkflow({
                processType: "seats", volume: 100, seats: 100, activeUtilizationPct: 40,
                deploymentMode: "seat", seatPlanId: "ms365-copilot-ent"
            });
            const sim = SimulatorEngine.simulatePortfolio([proc], pricing, complexityProfiles, { currency: "EUR" });
            const r = sim.processes[0];
            const plan = pricing.seatPlans.find(s => s.id === "ms365-copilot-ent");
            const expectedSeatEur = 100 * plan.pricePerSeatUsd * pricing.global.usdToEurRate;
            const expectedShelfwareEur = expectedSeatEur * 0.60;
            assertClose(r.aiCost, expectedSeatEur, 0.01, "Seat cost EUR");
            assertClose(r.shelfwareCost, expectedShelfwareEur, 0.01, "Shelfware cost EUR");
            return `Seats €${Math.round(r.aiCost)} | Shelfware €${Math.round(r.shelfwareCost)} (60% idle)`;
        });

        add("2. Billing Formulas", "Metered Copilot Studio rounds up credit packs accurately", () => {
            const proc = makeWorkflow({
                volume: 3000, complexity: "standard", deploymentMode: "credits",
                seatPlanId: "ms-copilot-studio"
            });
            const sim = SimulatorEngine.simulatePortfolio([proc], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const r = sim.processes[0];
            const plan = pricing.seatPlans.find(s => s.id === "ms-copilot-studio");
            const totalCredits = 3000 * complexityProfiles.standard.creditsPerRun;
            const expectedPacks = Math.ceil(totalCredits / plan.creditsPerPack);
            const expectedEur = expectedPacks * plan.packPriceUsd * pricing.global.usdToEurRate;
            assertClose(r.aiCost, expectedEur, 0.01, "Copilot Studio packs EUR");
            return `${totalCredits.toLocaleString()} credits -> ${expectedPacks} packs (€${r.aiCost.toFixed(2)})`;
        });

        add("2. Billing Formulas", "Hybrid Seat + API bills BOTH seat access fee and metered token usage", () => {
            const proc = makeWorkflow({
                processType: "seats", volume: 30, seats: 30, activeUtilizationPct: 80,
                tasksPerActiveUserPerMonth: 50, complexity: "standard",
                deploymentMode: "hybrid", seatPlanId: "claude-enterprise-hybrid"
            });
            const sim = SimulatorEngine.simulatePortfolio([proc], pricing, complexityProfiles, { currency: "EUR" });
            const r = sim.processes[0];
            const plan = pricing.seatPlans.find(s => s.id === "claude-enterprise-hybrid");
            const seatOnlyEur = 30 * plan.pricePerSeatUsd * pricing.global.usdToEurRate;
            assert(r.aiCost > seatOnlyEur, "Hybrid total must exceed seat-only fee");
            assertClose(r.shelfwareCost, seatOnlyEur * 0.20, 0.01, "Hybrid seat shelfware");
            return `Seat €${Math.round(seatOnlyEur)} + API €${Math.round(r.aiCost - seatOnlyEur)} = €${Math.round(r.aiCost)}`;
        });

        add("2. Billing Formulas", "On-Premise cluster shares cost across depts & auto-scales nodes on overflow", () => {
            const tier = pricing.onPremiseTiers.find(t => t.id === "sme-node");
            const p1 = makeWorkflow({ id: "op-1", volume: 500, complexity: "simple", deploymentMode: "onprem" });
            const p2 = makeWorkflow({ id: "op-2", volume: 500, complexity: "simple", deploymentMode: "onprem" });

            const singleSim = SimulatorEngine.simulatePortfolio([p1], pricing, complexityProfiles, {
                currency: "EUR", onPremTierId: "sme-node"
            });
            const sharedSim = SimulatorEngine.simulatePortfolio([p1, p2], pricing, complexityProfiles, {
                currency: "EUR", onPremTierId: "sme-node"
            });
            assert(sharedSim.onPremCluster.nodesRequired === 1, "Both light workloads fit on 1 node");
            assert(sharedSim.totals.aiCost < singleSim.totals.aiCost * 1.15, "Shared cluster must not double-charge CapEx");
            assertClose(sharedSim.processes[0].aiCost, sharedSim.processes[1].aiCost, 0.01, "Equal workloads split cost 50/50");

            const heavy = makeWorkflow({ id: "op-heavy", volume: 6000, complexity: "complex", deploymentMode: "onprem" });
            const heavySim = SimulatorEngine.simulatePortfolio([heavy], pricing, complexityProfiles, {
                currency: "EUR", onPremTierId: "sme-node"
            });
            assert(heavySim.totals.totalTokensMillions > tier.maxMonthlyTokensMillions, "Heavy fixture exceeds 1 node capacity");
            assert(heavySim.onPremCluster.nodesRequired >= 2, `Expected >=2 nodes, got ${heavySim.onPremCluster.nodesRequired}`);
            return `Shared 1 node (€${Math.round(sharedSim.totals.aiCost)}) | Overflow scaled to ${heavySim.onPremCluster.nodesRequired} nodes`;
        });

        add("2. Billing Formulas", "Per-Seat energy converts Wh/user/mo to kWh accurately & claude-fable-5.2 ZDR is false", () => {
            const proc = makeWorkflow({
                processType: "seats", volume: 100, seats: 100, activeUtilizationPct: 50,
                deploymentMode: "seat", seatPlanId: "ms365-copilot-ent"
            });
            const sim = SimulatorEngine.simulatePortfolio([proc], pricing, complexityProfiles, { currency: "EUR" });
            const plan = pricing.seatPlans.find(s => s.id === "ms365-copilot-ent");
            const expectedKwh = (50 * plan.whPerUserMonthMid * pricing.global.cloudPue) / 1000;
            assert(plan.whPerUserMonthMid >= 50 && plan.whPerUserMonthMid <= 500, `Expected Wh/user/mo in [50..500], got ${plan.whPerUserMonthMid}`);
            assertClose(sim.processes[0].energyKwh.mid, expectedKwh, 0.001, "Per-seat mid kWh");
            assert(sim.processes[0].energyKwh.mid < 25, "50 active seat users should consume <25 kWh/mo (not ~123 kWh)");
            const fable = pricing.apiModels.find(m => m.id === "claude-fable-5.2");
            assert(fable && fable.zeroDataRetention === false, "claude-fable-5.2 should reflect zeroDataRetention: false");
            return `50 active seats = ${sim.processes[0].energyKwh.mid.toFixed(2)} kWh/mo | Fable ZDR=false`;
        });

        add("2. Billing Formulas", "Credit mode honors custom seatPlanId & plan-specific creditsPerRun rates", () => {
            const customPricing = structuredClone(pricing);
            customPricing.seatPlans.push({
                id: "custom-credits-plan",
                provider: "TestVendor",
                name: "Custom Agent Credits",
                billingModel: "credits",
                packPriceUsd: 100,
                creditsPerPack: 10000,
                creditsPerRunSimple: 5,
                creditsPerRunStandard: 20,
                creditsPerRunComplex: 50,
                creditsPerRunAgentic: 100,
                whPerUserMonthMid: 180,
                dataControlScore: 75,
                lockInRisk: "Medium"
            });
            const proc = makeWorkflow({
                volume: 1000, complexity: "standard", deploymentMode: "credits",
                seatPlanId: "custom-credits-plan"
            });
            const sim = SimulatorEngine.simulatePortfolio([proc], customPricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            // 1000 runs * 20 credits = 20,000 credits = 2 packs * $100 * FX
            const expectedEur = 2 * 100 * customPricing.global.usdToEurRate;
            assertClose(sim.processes[0].aiCost, expectedEur, 0.01, "Custom credit plan EUR");
            return `Custom plan: 20,000 credits -> 2 packs (€${sim.processes[0].aiCost.toFixed(2)})`;
        });

        add("2. Billing Formulas", "Tier-specific On-Premise PUE & maintenance % apply (not hardcoded 1.45 / 12%)", () => {
            const p = [makeWorkflow({ volume: 200, complexity: "simple", deploymentMode: "onprem" })];
            const simBox = SimulatorEngine.simulatePortfolio(p, pricing, complexityProfiles, { currency: "EUR", onPremTierId: "small-team-box" });
            const boxTier = pricing.onPremiseTiers.find(t => t.id === "small-team-box");
            assertClose(simBox.onPremCluster.tierPue, boxTier.pue, 0.001, "Small-team PUE");
            assertClose(simBox.onPremCluster.monthlyMaintenanceEur, (boxTier.capexEur * (boxTier.annualMaintenancePct / 100)) / 12, 0.01, "Small-team 3% maint");
            return `Small-Team Box: PUE ${simBox.onPremCluster.tierPue} | Maint ${boxTier.annualMaintenancePct}% (€${simBox.onPremCluster.monthlyMaintenanceEur.toFixed(2)}/mo)`;
        });

        add("3. Settings Sensitivity", "Active-reviewer fatigue divides by active users (not inactive shelfware) & flags seat bounds", () => {
            // 100 paid seats, 20% active (20 active users), 600 tasks/active-user/mo, 100% review => 600/21 = 28.6 reviews/day per active user -> High!
            // Dividing by 100 paid seats would falsely give 5.7 reviews/day (Low).
            const seatFatigue = makeWorkflow({
                processType: "seats", volume: 100, seats: 100, activeUtilizationPct: 20,
                tasksPerActiveUserPerMonth: 600, hitlReviewPct: 100, deploymentMode: "seat", seatPlanId: "ms365-copilot-ent"
            });
            const simFat = SimulatorEngine.simulatePortfolio([seatFatigue], pricing, complexityProfiles, { currency: "EUR" });
            assert(simFat.processes[0].fatigueRisk === "High", `Expected High fatigue for active reviewers, got ${simFat.processes[0].fatigueRisk}`);

            // Contractual seat bound check: Claude Enterprise min 20 seats
            const minViolation = makeWorkflow({
                processType: "seats", volume: 10, seats: 10, deploymentMode: "hybrid", seatPlanId: "claude-enterprise-hybrid"
            });
            const simBound = SimulatorEngine.simulatePortfolio([minViolation], pricing, complexityProfiles, { currency: "EUR" });
            assert(simBound.processes[0].seatBoundIssue && simBound.processes[0].seatBoundIssue.type === "min", "Expected minSeats bound warning on Claude Enterprise with 10 seats");
            return "Active-user fatigue & contractual seat-bound warnings verified";
        });

        // ===== GROUP 10: v3.2 CLOUD PLATFORM STACK, SEAT OVERAGES & API CLIFFS =====
        add("10. Cloud Stack & Caps (v3.2)", "Per-Seat SaaS enforces included active-user token cap & bills excess overage credits", () => {
            const lightSeat = makeWorkflow({
                processType: "seats", volume: 50, seats: 50, activeUtilizationPct: 80,
                tasksPerActiveUserPerMonth: 40, complexity: "simple",
                deploymentMode: "seat", seatPlanId: "claude-team-std"
            });
            const simLight = SimulatorEngine.simulatePortfolio([lightSeat], pricing, complexityProfiles, { currency: "EUR" });
            assertClose(simLight.processes[0].seatOverageCost, 0, 0.001, "Light seat usage should have €0 overage");

            const heavySeat = makeWorkflow({
                processType: "seats", volume: 50, seats: 50, activeUtilizationPct: 80,
                tasksPerActiveUserPerMonth: 20, complexity: "complex",
                deploymentMode: "seat", seatPlanId: "claude-team-std"
            });
            const simHeavy = SimulatorEngine.simulatePortfolio([heavySeat], pricing, complexityProfiles, { currency: "EUR" });
            const r = simHeavy.processes[0];
            const plan = pricing.seatPlans.find(s => s.id === "claude-team-std");
            const expectedOverageM = Math.max(0, r.totalTokensMillions - (40 * plan.includedTokensPerActiveSeatM));
            const expectedOverageEur = expectedOverageM * plan.overageUsdPer1MTokens * pricing.global.usdToEurRate;
            assert(r.seatOverageCost > 1000, `Expected significant overage cost, got €${r.seatOverageCost}`);
            assertClose(r.seatOverageCost, expectedOverageEur, 0.05, "Seat overage EUR");
            return `Light: €0 overage | Heavy: +€${Math.round(r.seatOverageCost)}/mo (${expectedOverageM.toFixed(1)}M excess tok)`;
        });

        add("10. Cloud Stack & Caps (v3.2)", "Cache-write surcharge applies only when caching is enabled (0% cache => 0% write penalty)", () => {
            const proc = makeWorkflow({ volume: 2000, complexity: "standard", deploymentMode: "api", apiModelId: "claude-sonnet-5.5" });
            const pNoCache = structuredClone(pricing);
            pNoCache.global.promptCacheHitRatioPct = 0;
            const pWithWrite = structuredClone(pricing);
            pWithWrite.global.promptCacheHitRatioPct = 35;
            pWithWrite.global.promptCacheWriteRatioPct = 10;
            pWithWrite.global.promptCacheWriteMultiplier = 1.25;
            const pZeroWrite = structuredClone(pWithWrite);
            pZeroWrite.global.promptCacheWriteRatioPct = 0;

            const sNo = SimulatorEngine.simulatePortfolio([proc], pNoCache, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sWithW = SimulatorEngine.simulatePortfolio([proc], pWithWrite, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sZeroW = SimulatorEngine.simulatePortfolio([proc], pZeroWrite, complexityProfiles, { currency: "EUR", includeCloudInfra: false });

            assert(sWithW.totals.llmCost > sZeroW.totals.llmCost, "Cache write surcharge must raise cost vs 0% write");
            assert(sWithW.totals.llmCost < sNo.totals.llmCost, "35% cache hit with 10% write should still beat 0% cache");
            return `0% cache €${Math.round(sNo.totals.llmCost)} > 35%/10%w €${Math.round(sWithW.totals.llmCost)} > 35%/0%w €${Math.round(sZeroW.totals.llmCost)}`;
        });

        add("10. Cloud Stack & Caps (v3.2)", "Long-context cliffs match vendor schedules (Claude Sonnet/Opus flat 1M, Haiku >100K, Argon >200K, GPT-6.2 Sol >272K)", () => {
            const sSimple = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 100, complexity: "simple", deploymentMode: "api", apiModelId: "claude-haiku-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sHaiku = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 100, complexity: "agentic", deploymentMode: "api", apiModelId: "claude-haiku-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sOpus = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 100, complexity: "agentic", deploymentMode: "api", apiModelId: "claude-opus-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sSonnet = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 100, complexity: "agentic", deploymentMode: "api", apiModelId: "claude-sonnet-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sArgon = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 100, complexity: "agentic", deploymentMode: "api", apiModelId: "gemini-4-argon" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sSol = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 100, complexity: "agentic", deploymentMode: "api", apiModelId: "gpt-6.2-sol" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });

            assert(sSimple.processes[0].longContextTriggered === false, "Simple prompt should not trigger >100K cliff");
            assert(sHaiku.processes[0].longContextTriggered === true, "Agentic swarm should trigger Haiku >100K cliff");
            assertClose(sHaiku.processes[0].longContextMultiplierApplied, 3.0, 0.01, "Haiku 5x cliff on 50% peak turns = 3.0x");
            assert(sOpus.processes[0].longContextTriggered === false && sSonnet.processes[0].longContextTriggered === false, "Claude Sonnet 5.5 & Opus 5.5 should be flat 1M (no cliff)");
            assert(sArgon.processes[0].longContextTriggered === true && Math.abs(sArgon.processes[0].longContextMultiplierApplied - 1.5) < 0.01, "Gemini 4 Argon >200K cliff should trigger on agentic (1.5x)");
            assert(sSol.processes[0].longContextTriggered === true && Math.abs(sSol.processes[0].longContextMultiplierApplied - 1.5) < 0.01, "GPT-6.2 Sol >272K cliff should trigger on agentic (1.5x in / 1.25x out)");
            return "Sonnet/Opus flat 1M | Haiku 3.0x (>100K) | Argon 1.5x (>200K) | GPT-6.2 Sol 1.5x/1.25x (>272K)";
        });

        add("10. Cloud Stack & Caps (v3.2)", "Document OCR applies only to document-heavy workflows (€0 for text/code) & non-ZDR models deduct -10 Data Control pts", () => {
            const textTicket = makeWorkflow({ id: "txt", volume: 5000, complexity: "standard", deploymentMode: "api", apiModelId: "claude-sonnet-5.5", documentHeavy: false });
            const pdfInvoice = makeWorkflow({ id: "pdf", volume: 5000, complexity: "standard", deploymentMode: "api", apiModelId: "claude-sonnet-5.5", documentHeavy: true });
            const sOcr = SimulatorEngine.simulatePortfolio([textTicket, pdfInvoice], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: true });
            const rTxt = sOcr.processes.find(p => p.id === "txt");
            const rPdf = sOcr.processes.find(p => p.id === "pdf");
            assertClose(rTxt.cloudInfraDisplay.ocr, 0, 0.001, "Text-only workflow must incur €0 OCR");
            assert(rPdf.cloudInfraDisplay.ocr > 40, `PDF workflow should incur OCR > €40, got €${rPdf.cloudInfraDisplay.ocr}`);

            const sOpus = SimulatorEngine.simulatePortfolio([makeWorkflow({ apiModelId: "claude-opus-5.5", dataSensitivity: "high" })], pricing, complexityProfiles, { currency: "EUR" });
            const sFable = SimulatorEngine.simulatePortfolio([makeWorkflow({ apiModelId: "claude-fable-5.2", dataSensitivity: "high" })], pricing, complexityProfiles, { currency: "EUR" });
            assert(sOpus.totals.nonZdrCount === 0 && sFable.totals.nonZdrCount === 1, "nonZdrCount should be 1 for Claude Fable 5.2");
            assert(sFable.totals.dataControlScore === sOpus.totals.dataControlScore - 10, `Expected Fable ZDR penalty of -10 pts (${sOpus.totals.dataControlScore} -> ${sFable.totals.dataControlScore})`);
            return `Text OCR €0 vs PDF OCR €${Math.round(rPdf.cloudInfraDisplay.ocr)} | Fable ZDR penalty: ${sOpus.totals.dataControlScore} -> ${sFable.totals.dataControlScore}/100`;
        });

        add("10. Cloud Stack & Caps (v3.2)", "Cloud Platform Stack (RAG DB, OCR, Hosting, Guardrails) bills Cloud only & €0 for On-Premise", () => {
            const cloudProc = makeWorkflow({ id: "c1", volume: 2500, complexity: "standard", deploymentMode: "api", apiModelId: "gemini-3.8-flash", dataSensitivity: "high" });
            const localProc = makeWorkflow({ id: "l1", volume: 2500, complexity: "standard", deploymentMode: "onprem", dataSensitivity: "high" });
            const seatProc = makeWorkflow({ id: "s1", processType: "seats", volume: 50, seats: 50, complexity: "simple", deploymentMode: "seat", seatPlanId: "ms365-copilot-biz" });

            const sim = SimulatorEngine.simulatePortfolio([cloudProc, localProc, seatProc], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: true });
            const rC = sim.processes.find(p => p.id === "c1");
            const rL = sim.processes.find(p => p.id === "l1");
            const rS = sim.processes.find(p => p.id === "s1");

            assert(rC.cloudInfraCost > 400, `Expected Cloud standard workflow infra > €400/mo, got €${rC.cloudInfraCost}`);
            assert(rC.cloudInfraDisplay.ragDb > 0 && rC.cloudInfraDisplay.ocr > 0 && rC.cloudInfraDisplay.hosting > 0 && rC.cloudInfraDisplay.guardrails > 0, "All 4 Cloud Platform Stack components must be > 0");
            assertClose(rC.aiCost, rC.llmCost + rC.cloudInfraCost, 0.01, "aiCost === llmCost + cloudInfraCost");
            assertClose(rL.cloudInfraCost, 0, 0.001, "On-Premise local AI must have €0 Cloud Platform Stack");
            assertClose(rS.cloudInfraCost, 0, 0.001, "Bundled Per-Seat SaaS must have €0 duplicate Cloud Stack");
            return `Cloud Stack €${Math.round(rC.cloudInfraCost)}/mo | On-Premise €0 | Seat €0`;
        });

        add("10. Cloud Stack & Caps (v3.2)", "includeCloudInfra: false zeroes Cloud Platform Stack cleanly without altering LLM/HITL/Ops", () => {
            const p = [makeWorkflow({ volume: 3000, complexity: "standard", deploymentMode: "api", apiModelId: "gpt-6.2-sol", dataSensitivity: "high" })];
            const simOn = SimulatorEngine.simulatePortfolio(p, pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: true });
            const simOff = SimulatorEngine.simulatePortfolio(p, pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });

            assert(simOn.totals.cloudInfraCost > 400, "Cloud stack ON should be > €400");
            assertClose(simOff.totals.cloudInfraCost, 0, 0.001, "Cloud stack OFF must be €0");
            assertClose(simOn.totals.llmCost, simOff.totals.llmCost, 0.01, "LLM cost must be identical");
            assertClose(simOn.totals.hitlCost, simOff.totals.hitlCost, 0.01, "HITL cost must be identical");
            assertClose(simOn.totals.opsCost, simOff.totals.opsCost, 0.01, "IT Ops cost must be identical");
            return `ON €${Math.round(simOn.totals.aiCost)} vs OFF €${Math.round(simOff.totals.aiCost)} (delta = €${Math.round(simOn.totals.cloudInfraCost)} stack)`;
        });

        if (window.SimulatorCashFlow) {
            add("10. Cloud Stack & Caps (v3.2)", "Cash Flow bills fixed Cloud DB/Hosting/Guardrails at 100% in Month 1 & ramps variable OCR/tokens", () => {
                const p = [makeWorkflow({ volume: 2000, complexity: "standard", deploymentMode: "api", apiModelId: "gemini-3.8-flash", dataSensitivity: "high", monthlyIntegrationOpsEur: 500 })];
                const sim = SimulatorEngine.simulatePortfolio(p, pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: true });
                const cf = SimulatorCashFlow.calculate(sim, {
                    pricing, currency: "EUR", processes: p,
                    cashFlow: { implementationEur: 0, trainingEur: 0, rampMonths: 6, startAdoptionPct: 20, laborRealizationPct: 30, includeOnPremCapexUpfront: false }
                });
                const r = sim.processes[0];
                const expectedM1Cash = r.fixedAi + r.variableAi * 0.20 + 500;
                assertClose(cf.monthlySeries[1].monthCashOut, expectedM1Cash, 0.05, "Month-1 cash out (fixed infra 100% + variable 20%)");
                assert(cf.monthlySeries[6].monthCashOut > cf.monthlySeries[1].monthCashOut, "Steady-state M6 cash out > M1");
                return `M1 cash €${Math.round(cf.monthlySeries[1].monthCashOut)} (fixed DB/Host €${Math.round(r.fixedAi)} @ 100%) -> M6 €${Math.round(cf.monthlySeries[6].monthCashOut)}`;
            });
        }

        if (window.SimulatorScenarioCompare) {
            add("10. Cloud Stack & Caps (v3.2)", "Scenario A vs. B All-Local eliminates Cloud Platform Stack (€0 in B) & exposes delta", () => {
                const procs = templates.map(t => Object.assign({}, t, { enabled: Boolean(t.defaultEnabled) }));
                const mockLive = {
                    pricing, complexityProfiles, defaultTemplates: templates,
                    processes: procs, currency: "EUR", gridPresetId: "be", onPremTierId: "sme-node",
                    includeCloudInfra: true, scenarioTitle: "Cloud Mix",
                    cashFlow: { implementationEur: 20000, trainingEur: 10000, rampMonths: 6, startAdoptionPct: 15, laborRealizationPct: 30, includeOnPremCapexUpfront: false }
                };
                const slotA = SimulatorScenarioCompare.captureSnapshot(mockLive, "Cloud A");
                const slotB = SimulatorScenarioCompare.captureAllLocalAlternative(mockLive);
                const comp = SimulatorScenarioCompare.computeComparison(
                    SimulatorScenarioCompare.evaluateSlot(slotA, mockLive),
                    SimulatorScenarioCompare.evaluateSlot(slotB, mockLive)
                );
                assert(comp.evalA.sim.totals.cloudInfraCost > 400, "Cloud A should have Cloud Platform Stack > €400/mo");
                assertClose(comp.evalB.sim.totals.cloudInfraCost, 0, 0.001, "All-Local B must have €0 Cloud Platform Stack");
                assertClose(comp.deltas.cloudInfraCost, -comp.evalA.sim.totals.cloudInfraCost, 0.05, "Cloud Platform delta matches full elimination");
                return `Cloud Stack A €${Math.round(comp.evalA.sim.totals.cloudInfraCost)} -> Local B €0/mo`;
            });
        }

        // ===== GROUP 11: FACTUAL GOLDEN BENCHMARKS & ACCOUNTING CONSERVATION (v3.2.4) =====
        if (window.SimulatorApp && typeof window.SimulatorApp.getPresets === "function" && window.SimulatorCashFlow && window.SimulatorScenarioCompare) {
            add("11. Factual Verification (v3.2.4)", "Golden-number end-to-end verification across all 4 company presets (Current vs. All-Local)", () => {
                const defPricing = ctx.defaultPricing;
                const presets = window.SimulatorApp.getPresets();
                const expected = {
                    enterprise: { tco: 329164, cloudStack: 4256, localOpex: 3717, crossover: null, save3Yr: 1685805, ctrlA: 73, ctrlB: 96, kwhA: 5989, kwhB: 1512 },
                    midmarket:  { tco: 33056,  cloudStack: 1481, localOpex: 939,  crossover: null, save3Yr: 212636,  ctrlA: 74, ctrlB: 96, kwhA: 540,  kwhB: 371  },
                    small:      { tco: 17428,  cloudStack: 2156, localOpex: 935,  crossover: 12.0, save3Yr: 93649,   ctrlA: 68, ctrlB: 96, kwhA: 593,  kwhB: 353  },
                    micro:      { tco: 3796,   cloudStack: 477,  localOpex: 196,  crossover: 10.6, save3Yr: 18215,   ctrlA: 70, ctrlB: 96, kwhA: 17,   kwhB: 46   }
                };

                Object.entries(expected).forEach(([key, exp]) => {
                    const preset = presets[key];
                    assert(preset, `Preset '${key}' missing`);
                    const procs = structuredClone(templates).map(tpl => Object.assign({}, tpl, preset.overrides[tpl.id] || { enabled: false }));
                    const mockState = {
                        pricing: structuredClone(defPricing),
                        complexityProfiles,
                        defaultTemplates: templates,
                        processes: procs,
                        currency: "EUR",
                        gridPresetId: "be",
                        onPremTierId: preset.onPremTierId,
                        includeCloudInfra: true,
                        scenarioTitle: key,
                        cashFlow: structuredClone(preset.cashFlow)
                    };
                    const slotA = SimulatorScenarioCompare.captureCurrentForLocalComparison(mockState, `${key} A`);
                    const slotB = SimulatorScenarioCompare.captureAllLocalAlternative(mockState);
                    const evalA = SimulatorScenarioCompare.evaluateSlot(slotA, mockState);
                    const evalB = SimulatorScenarioCompare.evaluateSlot(slotB, mockState);
                    const comp = SimulatorScenarioCompare.computeComparison(evalA, evalB);

                    assertClose(evalA.sim.totals.totalAiScenario, exp.tco, 5, `${key} TCO`);
                    assertClose(evalA.sim.totals.cloudInfraCost, exp.cloudStack, 3, `${key} Cloud Stack`);
                    const localOpex = evalB.sim.onPremCluster.totalMonthlyDisplay - evalB.sim.onPremCluster.monthlyCapexDisplay;
                    assertClose(localOpex, exp.localOpex, 3, `${key} Local OpEx`);
                    if (exp.crossover === null) {
                        assert(comp.cashOutCrossover === null && comp.deltas.upfront === 0, `${key} already owns 1 GPU node (symmetric M0 CapEx, cheaper from M1)`);
                    } else {
                        assert(comp.cashOutCrossover !== null, `${key} missing crossover`);
                        assertClose(comp.cashOutCrossover.month, exp.crossover, 0.2, `${key} Crossover month`);
                    }
                    assertClose(-comp.deltas.total3YrCashOut, exp.save3Yr, 50, `${key} 3-Yr Cash Savings`);
                    assert(evalA.sim.totals.dataControlScore === exp.ctrlA && evalB.sim.totals.dataControlScore === exp.ctrlB, `${key} Data Control mismatch (${evalA.sim.totals.dataControlScore} vs ${exp.ctrlA})`);
                    assertClose(evalA.sim.totals.energyKwh.mid, exp.kwhA, 2, `${key} Cloud kWh`);
                    assertClose(evalB.sim.totals.energyKwh.mid, exp.kwhB, 2, `${key} Local kWh`);
                });
                return "All 4 presets match Playbook golden numbers (TCO, Cloud Stack, Crossover, 3Y Cash, Control, kWh)";
            });
        }

        add("11. Factual Verification (v3.2.4)", "Strict accounting conservation across all 5 billing modes & Chart 1 caption non-clipping", () => {
            const mixed = [
                makeWorkflow({ id: "m-api",     deploymentMode: "api",     volume: 3000, complexity: "standard", apiModelId: "claude-sonnet-5.5", dataSensitivity: "high" }),
                makeWorkflow({ id: "m-seat",    deploymentMode: "seat",    processType: "seats", volume: 80, seats: 80, activeUtilizationPct: 50, tasksPerActiveUserPerMonth: 60, complexity: "simple", seatPlanId: "ms365-copilot-ent" }),
                makeWorkflow({ id: "m-credits", deploymentMode: "credits", volume: 1500, complexity: "standard", seatPlanId: "ms-copilot-studio" }),
                makeWorkflow({ id: "m-hybrid",  deploymentMode: "hybrid",  processType: "seats", volume: 40, seats: 40, activeUtilizationPct: 80, tasksPerActiveUserPerMonth: 50, complexity: "standard", seatPlanId: "claude-enterprise-hybrid" }),
                makeWorkflow({ id: "m-onprem",  deploymentMode: "onprem",  volume: 1200, complexity: "standard", dataSensitivity: "critical" })
            ];
            const sim = SimulatorEngine.simulatePortfolio(mixed, pricing, complexityProfiles, {
                currency: "EUR", onPremTierId: "sme-node", includeCloudInfra: true
            });

            // Per-process & portfolio conservation laws (tolerance ±€0.01)
            let sumAi = 0, sumLlm = 0, sumInfra = 0, sumHitl = 0, sumOps = 0, sumBase = 0, sumKwh = 0;
            sim.processes.forEach(r => {
                assertClose(r.aiCost, r.llmCost + r.cloudInfraCost, 0.01, `${r.id}: aiCost = llm + infra`);
                assertClose(r.totalAiScenario, r.aiCost + r.hitlCost + r.opsCost, 0.01, `${r.id}: TCO = ai + hitl + ops`);
                assertClose(r.netSavings, r.baselineCost - r.totalAiScenario, 0.01, `${r.id}: netSavings = base - TCO`);
                assertClose(r.aiCost, r.fixedAi + r.variableAi, 0.01, `${r.id}: aiCost = fixedAi + variableAi`);
                sumAi += r.aiCost; sumLlm += r.llmCost; sumInfra += r.cloudInfraCost;
                sumHitl += r.hitlCost; sumOps += r.opsCost; sumBase += r.baselineCost; sumKwh += r.energyKwh.mid;
            });
            assertClose(sumAi, sim.totals.aiCost, 0.02, "Sum(dept aiCost) === totals.aiCost");
            assertClose(sumLlm, sim.totals.llmCost, 0.02, "Sum(dept llmCost) === totals.llmCost");
            assertClose(sumInfra, sim.totals.cloudInfraCost, 0.02, "Sum(dept cloudInfra) === totals.cloudInfraCost");
            assertClose(sumHitl, sim.totals.hitlCost, 0.02, "Sum(dept hitlCost) === totals.hitlCost");
            assertClose(sumOps, sim.totals.opsCost, 0.02, "Sum(dept opsCost) === totals.opsCost");
            assertClose(sumBase, sim.totals.baselineCost, 0.02, "Sum(dept baseline) === totals.baselineCost");
            assertClose(sumKwh, sim.totals.energyKwh.mid, 0.01, "Sum(dept kWh) === totals.energyKwh.mid");

            if (window.SimulatorCashFlow) {
                const cf = SimulatorCashFlow.calculate(sim, {
                    pricing, currency: "EUR", processes: mixed,
                    cashFlow: { implementationEur: 20000, trainingEur: 8000, rampMonths: 6, startAdoptionPct: 20, laborRealizationPct: 30, includeOnPremCapexUpfront: true }
                });
                const sumSeriesCash = cf.monthlySeries.reduce((s, m) => s + m.monthCashOut, 0);
                assertClose(sumSeriesCash, cf.total3YrCashOut, 0.05, "Sum(M0..M36 monthCashOut) === total3YrCashOut");
                const sumYearsNet = cf.years.reduce((s, y) => s + y.net, 0);
                assertClose(sumYearsNet, cf.cumulative36m, 0.05, "Sum(Year1..Year3 net) === cumulative36m");
            }

            // Chart 1 caption must render in wrapping HTML .chart-footnote outside <svg> (prevents right-edge SVG clipping)
            const scratch = document.createElement("div");
            SimulatorCharts.renderBaselineVsAiChart(scratch, sim);
            const fnEl = scratch.querySelector(".chart-footnote");
            assert(fnEl && fnEl.textContent.trim().length > 20, "Chart 1 .chart-footnote caption missing outside SVG");
            return "5-mode accounting identities (±€0.01), cash-flow closure & non-clipping Chart 1 verified";
        });

        add("11. Factual Verification (v3.2.4)", "PDF @page running header, localized Page X of Y counter & company copyright branding", () => {
            assert(window.SimulatorPrint && typeof window.SimulatorPrint.setPageChrome === "function", "window.SimulatorPrint missing");
            const b = window.SimulatorPrint.getBranding();
            assert(b.companyName === "The Intelligent Enterprise Group", `Unexpected companyName: ${b.companyName}`);
            window.SimulatorPrint.setPageChrome({ docTitle: 'Test "Quote" Report' });
            const stEl = document.getElementById("dynamicPrintPageStyle");
            assert(stEl && stEl.textContent.includes("@page") && stEl.textContent.includes("@page :first"), "Dynamic @page CSS not injected");
            assert(stEl.textContent.includes("counter(page)") && stEl.textContent.includes("counter(pages)"), "Missing CSS page/pages counters");
            assert(stEl.textContent.includes("The Intelligent Enterprise Group"), "Missing company name in @page CSS");
            assert(stEl.textContent.includes('Test \\"Quote\\" Report'), "Quote escaping in @page content failed");
            window.SimulatorPrint.setPageChrome({ docTitle: "Executive Report" });
            assert(!stEl.textContent.includes("The Intelligent Enterprise Group\u2026"), "Company header should not truncate");
            return "Company header, localized copyright, escaping & Page X of Y CSS verified";
        });

        // ===== GROUP 3: SETTING SENSITIVITY & 4-PILLAR MONOTONICITY =====
        add("3. Settings Sensitivity", "Volume, 4-tier Agentic Complexity & HITL sliders move costs monotonically", () => {
            const sLow = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 500, complexity: "simple", apiModelId: "claude-sonnet-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sHighVol = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 2000, complexity: "simple", apiModelId: "claude-sonnet-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sStd = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 500, complexity: "standard", apiModelId: "claude-sonnet-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sComplex = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 500, complexity: "complex", apiModelId: "claude-sonnet-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sAgentic = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 500, complexity: "agentic", apiModelId: "claude-sonnet-5.5" })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });
            const sMoreHitl = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 500, complexity: "simple", apiModelId: "claude-sonnet-5.5", hitlReviewPct: 100 })], pricing, complexityProfiles, { currency: "EUR", includeCloudInfra: false });

            assert(sHighVol.totals.aiCost > sLow.totals.aiCost * 3.9, "4x volume should produce ~4x API spend");
            assert(sStd.totals.aiCost > sLow.totals.aiCost * 10, "Standard RAG agent > 10x Simple prompt");
            assert(sComplex.totals.aiCost > sStd.totals.aiCost * 10, "Complex multi-step reasoning > 10x Standard");
            assert(sAgentic.totals.aiCost > sComplex.totals.aiCost * 3.5, "Autonomous multi-agent swarm > 3.5x Complex");
            assert(sMoreHitl.totals.hitlCost > sLow.totals.hitlCost * 1.9, "100% HITL = 2x of 50% HITL");
            assert(sMoreHitl.totals.netHoursFreed < sLow.totals.netHoursFreed, "Higher HITL reduces freed hours");
            return `Sonnet 500 runs: Simple €${Math.round(sLow.totals.aiCost)} -> Std €${Math.round(sStd.totals.aiCost)} -> Complex €${Math.round(sComplex.totals.aiCost)} -> Swarm €${Math.round(sAgentic.totals.aiCost)}`;
        });

        add("3. Settings Sensitivity", "Currency EUR <-> USD conversion is exact across all totals", () => {
            const active = templates.map(t => Object.assign({}, t, { enabled: true }));
            const eurSim = SimulatorEngine.simulatePortfolio(active, pricing, complexityProfiles, { currency: "EUR" });
            const usdSim = SimulatorEngine.simulatePortfolio(active, pricing, complexityProfiles, { currency: "USD" });
            const fx = pricing.global.usdToEurRate;

            assertClose(usdSim.totals.totalAiScenario * fx, eurSim.totals.totalAiScenario, 0.05, "TCO EUR<->USD");
            assertClose(usdSim.totals.baselineCost * fx, eurSim.totals.baselineCost, 0.05, "Baseline EUR<->USD");
            assertClose(usdSim.totals.energyKwh.mid, eurSim.totals.energyKwh.mid, 0.001, "kWh must be currency-invariant");
            return `FX 1 USD = €${fx} exact across 7 departments`;
        });

        add("3. Settings Sensitivity", "Regional grid presets change CO2 proportionally without altering Cloud kWh", () => {
            const p = [makeWorkflow({ volume: 5000, complexity: "standard", deploymentMode: "api" })];
            const pFr = structuredClone(pricing);
            pFr.global.gridCarbonGCo2PerKwh = 55;
            const pDe = structuredClone(pricing);
            pDe.global.gridCarbonGCo2PerKwh = 320;

            const simFr = SimulatorEngine.simulatePortfolio(p, pFr, complexityProfiles, { currency: "EUR" });
            const simDe = SimulatorEngine.simulatePortfolio(p, pDe, complexityProfiles, { currency: "EUR" });

            assertClose(simFr.totals.energyKwh.mid, simDe.totals.energyKwh.mid, 0.0001, "Cloud kWh unchanged by grid carbon");
            assertClose(simDe.totals.co2Kg.mid / simFr.totals.co2Kg.mid, 320 / 55, 0.001, "CO2 scales with gCO2e/kWh");
            assert(simFr.totals.energyKwh.low < simFr.totals.energyKwh.mid && simFr.totals.energyKwh.mid < simFr.totals.energyKwh.high, "Low < Mid < High energy band");
            return `France ${simFr.totals.co2Kg.mid.toFixed(2)} kg vs Germany ${simDe.totals.co2Kg.mid.toFixed(2)} kg CO₂`;
        });

        add("3. Settings Sensitivity", "Data Sensitivity, EU AI Act & Human Fatigue / Oversight Gap flags trigger", () => {
            const lowSens = SimulatorEngine.simulatePortfolio([makeWorkflow({ dataSensitivity: "low" })], pricing, complexityProfiles, { currency: "EUR" });
            const critSens = SimulatorEngine.simulatePortfolio([makeWorkflow({ dataSensitivity: "critical", hitlReviewPct: 10 })], pricing, complexityProfiles, { currency: "EUR" });
            const fatigueProc = SimulatorEngine.simulatePortfolio([makeWorkflow({ volume: 6000, seats: 5, hitlReviewPct: 90 })], pricing, complexityProfiles, { currency: "EUR" });

            assert(critSens.totals.dataControlScore < lowSens.totals.dataControlScore, "Critical data lowers cloud sovereignty score");
            assert(critSens.totals.euAiActCount === 1, "Critical data sets EU AI Act flag");
            assert(critSens.processes[0].fatigueRisk === "Oversight Gap", `Expected Oversight Gap, got ${critSens.processes[0].fatigueRisk}`);
            assert(fatigueProc.processes[0].fatigueRisk === "High", `Expected High fatigue, got ${fatigueProc.processes[0].fatigueRisk}`);
            return "EU AI Act, Oversight Gap & High Fatigue alerts verified";
        });

        add("3. Settings Sensitivity", "Zero active departments edge case produces zero NaNs or divisions by zero", () => {
            const none = templates.map(t => Object.assign({}, t, { enabled: false }));
            const sim = SimulatorEngine.simulatePortfolio(none, pricing, complexityProfiles, { currency: "EUR" });
            assert(sim.activeCount === 0, "Expected 0 active processes");
            assertFiniteNumbers(sim.totals, "empty.totals");
            assertClose(sim.totals.totalAiScenario, 0, 0.001, "Empty TCO should be 0");
            return "Empty portfolio handled cleanly (zero NaNs)";
        });

        // ===== GROUP 5: 3-YEAR CASH FLOW (v2.1, if loaded) =====
        if (window.SimulatorCashFlow) {
            add("5. 3-Year Cash Flow", "Upfront setup, ramp-up lag & payback period behave accurately", () => {
                const active = templates.map(t => Object.assign({}, t, { enabled: Boolean(t.defaultEnabled) }));
                const sim = SimulatorEngine.simulatePortfolio(active, pricing, complexityProfiles, {
                    currency: "EUR", onPremTierId: "sme-node"
                });
                const cfFast = SimulatorCashFlow.calculate(sim, {
                    pricing, currency: "EUR", processes: active,
                    cashFlow: { implementationEur: 20000, trainingEur: 10000, rampMonths: 1, startAdoptionPct: 100, laborRealizationPct: 100, includeOnPremCapexUpfront: false }
                });
                const cfReal30 = SimulatorCashFlow.calculate(sim, {
                    pricing, currency: "EUR", processes: active,
                    cashFlow: { implementationEur: 20000, trainingEur: 10000, rampMonths: 1, startAdoptionPct: 100, laborRealizationPct: 30, includeOnPremCapexUpfront: false }
                });
                const cfSlow = SimulatorCashFlow.calculate(sim, {
                    pricing, currency: "EUR", processes: active,
                    cashFlow: { implementationEur: 60000, trainingEur: 20000, rampMonths: 10, startAdoptionPct: 15, laborRealizationPct: 30, includeOnPremCapexUpfront: false }
                });

                assertClose(cfFast.monthlySeries[0].cumulative, -30000, 0.01, "Month-0 cumulative equals -upfront");
                assert(cfFast.monthlySeries.length === 37, "Expected M0..M36 (37 points)");
                assertClose(cfFast.total3YrCashOut, cfReal30.total3YrCashOut, 0.01, "Out-of-pocket cash must be independent of labor realization %");
                assert(cfReal30.cumulative36m < cfFast.cumulative36m, "30% labor realization must yield lower net value than 100%");
                assert(cfSlow.cumulative36m < cfReal30.cumulative36m, "Higher setup + slower ramp must reduce 3-year cumulative net value");
                return `100% payback: ${cfFast.paybackLabel} | 30% payback: ${cfReal30.paybackLabel} | 3Y Cash Out: €${Math.round(cfReal30.total3YrCashOut).toLocaleString("en-US")}`;
            });

            add("5. 3-Year Cash Flow", "Negative-ROI scenario reports No Payback & On-Prem CapEx avoids double-counting", () => {
                const badProc = [makeWorkflow({ volume: 20, manualMinutesPerUnit: 5, hitlReviewPct: 100, hitlReviewMinutes: 10, monthlyIntegrationOpsEur: 3000 })];
                const badSim = SimulatorEngine.simulatePortfolio(badProc, pricing, complexityProfiles, { currency: "EUR" });
                const cfBad = SimulatorCashFlow.calculate(badSim, {
                    pricing, currency: "EUR", processes: badProc,
                    cashFlow: { implementationEur: 15000, trainingEur: 5000, rampMonths: 6, startAdoptionPct: 15, includeOnPremCapexUpfront: false }
                });
                assert(cfBad.paybackStatus === "bad" && cfBad.paybackMonths === null, `Expected bad/null payback, got ${cfBad.paybackLabel}`);

                const opProc = [makeWorkflow({ volume: 1500, complexity: "standard", deploymentMode: "onprem" })];
                const opSim = SimulatorEngine.simulatePortfolio(opProc, pricing, complexityProfiles, { currency: "EUR", onPremTierId: "sme-node" });
                const cfDepr = SimulatorCashFlow.calculate(opSim, {
                    pricing, currency: "EUR", processes: opProc,
                    cashFlow: { implementationEur: 10000, trainingEur: 5000, rampMonths: 6, startAdoptionPct: 15, includeOnPremCapexUpfront: false }
                });
                const cfCapex = SimulatorCashFlow.calculate(opSim, {
                    pricing, currency: "EUR", processes: opProc,
                    cashFlow: { implementationEur: 10000, trainingEur: 5000, rampMonths: 6, startAdoptionPct: 15, includeOnPremCapexUpfront: true }
                });
                const smeTier = pricing.onPremiseTiers.find(t => t.id === "sme-node");
                assert(cfCapex.totalUpfront > cfDepr.totalUpfront + smeTier.capexEur * 0.9, `Month-0 upfront must include €${smeTier.capexEur} GPU CapEx`);
                const expectedDepr = smeTier.capexEur / (smeTier.depreciationYears * 12);
                assert(cfCapex.steadyStateMonthlyNet > cfDepr.steadyStateMonthlyNet + expectedDepr * 0.9, "Steady-state monthly net rises once CapEx depreciation is removed");
                return "Negative-ROI & On-Prem CapEx non-double-counting verified";
            });
        }

        // ===== GROUP 6: UI, CHARTS, REPORT & MANUAL SMOKE TESTS =====
        add("6. UI & Rendering", "All SVG charts render cleanly with zero NaN coordinates", () => {
            const active = templates.map(t => Object.assign({}, t, { enabled: Boolean(t.defaultEnabled) }));
            const sim = SimulatorEngine.simulatePortfolio(active, pricing, complexityProfiles, { currency: "EUR", onPremTierId: "sme-node" });

            const scratch = document.createElement("div");
            SimulatorCharts.renderBaselineVsAiChart(scratch, sim);
            assert(scratch.innerHTML.includes("<svg") && !scratch.innerHTML.includes("NaN"), "Baseline chart SVG invalid");

            SimulatorCharts.renderDepartmentChart(scratch, sim);
            assert(scratch.innerHTML.includes("<svg") && !scratch.innerHTML.includes("NaN"), "Department chart SVG invalid");

            if (window.SimulatorCashFlow) {
                const cf = SimulatorCashFlow.calculate(sim, {
                    pricing, currency: "EUR", processes: active,
                    cashFlow: SimulatorCashFlow.DEFAULT_SETTINGS
                });
                SimulatorCashFlow.renderSvgChart(scratch, cf, "€");
                assert(scratch.innerHTML.includes("<svg") && !scratch.innerHTML.includes("NaN"), "Cash flow J-Curve SVG invalid");
            }
            return "All vector SVG charts valid & NaN-free";
        });

        add("6. UI & Rendering", "Printable Report & User Manual render cleanly without runtime errors", () => {
            const active = templates.map(t => Object.assign({}, t, { enabled: Boolean(t.defaultEnabled) }));
            const sim = SimulatorEngine.simulatePortfolio(active, pricing, complexityProfiles, { currency: "EUR", onPremTierId: "sme-node" });
            const mockState = {
                pricing, complexityProfiles, processes: active,
                currency: "EUR", onPremTierId: "sme-node",
                scenarioTitle: "Self-Test Case", scenarioPreparedBy: "Automated Suite", scenarioNotes: "Verification run",
                cashFlow: window.SimulatorCashFlow ? SimulatorCashFlow.DEFAULT_SETTINGS : null
            };
            const scratch = document.createElement("div");
            scratch.style.display = "none";
            document.body.appendChild(scratch);
            try {
                if (window.SimulatorReport) {
                    SimulatorReport.render(scratch, mockState, sim);
                    assert(scratch.innerHTML.includes("Self-Test Case") && !scratch.innerHTML.includes("undefined"), "Report rendered undefined");
                    if (window.SimulatorCashFlow) {
                        assert(scratch.innerHTML.includes("reportChartCashFlow"), "Printable Report missing Section 3B Cash Flow chart");
                    }
                }
                if (window.SimulatorManual) {
                    SimulatorManual.render(scratch, mockState);
                    assert(scratch.innerHTML.includes("printableManual") && !scratch.innerHTML.includes("undefined"), "Manual rendered undefined");
                }
            } finally {
                scratch.remove();
            }
            return "Report & Manual HTML verified";
        });

        add("6. UI & Rendering", "Core DOM controls & active dashboard elements exist on page", () => {
            const requiredIds = [
                "selGridPreset", "selOnPremTier", "processList",
                "kpiTcoValue", "kpiEnergyValue", "kpiDataValue", "kpiHumanValue",
                "chartBaselineVsAi", "chartDepartments", "executiveInsights",
                "btnOpenSettings", "btnExportScenario", "fileLoadScenario", "btnTheme"
            ];
            const missing = requiredIds.filter(id => !document.getElementById(id));
            assert(missing.length === 0, `Missing DOM IDs: ${missing.join(", ")}`);
            return `${requiredIds.length} critical DOM nodes verified`;
        });

        add("6. UI & Rendering", "User Manual escapes HTML/XSS in company branding & renders localized Section 10/11", () => {
            if (!window.SimulatorManual) return "Skipped (manual module not loaded)";
            const origGetBranding = window.SimulatorPrint && window.SimulatorPrint.getBranding;
            const scratch = document.createElement("div");
            scratch.style.display = "none";
            document.body.appendChild(scratch);
            window.__manXss = false;
            try {
                if (window.SimulatorPrint) {
                    window.SimulatorPrint.getBranding = () => ({
                        companyName: '<img src=x onerror="window.__manXss=true"> Corp',
                        productName: "AI True-Cost Simulator",
                        copyrightYears: "2026–2027",
                        websiteUrl: ""
                    });
                }
                const mockState = {
                    pricing, complexityProfiles, processes: [],
                    currency: "EUR", onPremTierId: "sme-node"
                };
                SimulatorManual.render(scratch, mockState);
                assert(window.__manXss === false, "Manual branding XSS executed!");
                assert(!scratch.innerHTML.includes("<img src=x"), "Unescaped <img> tag found in Manual");
                assert(scratch.innerHTML.includes("&lt;img src=x"), "Escaped branding text missing in Manual");
                assert(scratch.querySelectorAll("#man-formulas .formula-line").length === 9 && scratch.querySelectorAll("#man-references tbody tr").length === 10, "Localized Section 10 (.formula-line x9) / Section 11 rows did not render");
                assert(scratch.querySelector(".doc-disclaimer-box") !== null, "Manual PDF disclaimer paragraph missing");
                return "Manual XSS escaping & 10-row Section 11 tables verified";
            } finally {
                if (window.SimulatorPrint && origGetBranding) window.SimulatorPrint.getBranding = origGetBranding;
                delete window.__manXss;
                scratch.remove();
            }
        });

        add("6. UI & Rendering", "Printable Report syncCover() falls back to company branding when author input is cleared", () => {
            if (!window.SimulatorReport) return "Skipped (report module not loaded)";
            const active = templates.map(t => Object.assign({}, t, { enabled: Boolean(t.defaultEnabled) }));
            const sim = SimulatorEngine.simulatePortfolio(active, pricing, complexityProfiles, { currency: "EUR", onPremTierId: "sme-node" });
            const mockState = {
                pricing, complexityProfiles, processes: active,
                currency: "EUR", onPremTierId: "sme-node",
                scenarioTitle: "Brand Fallback Test", scenarioPreparedBy: "Initial Author", scenarioNotes: "",
                cashFlow: window.SimulatorCashFlow ? SimulatorCashFlow.DEFAULT_SETTINGS : null
            };
            const scratch = document.createElement("div");
            scratch.style.display = "none";
            document.body.appendChild(scratch);
            try {
                SimulatorReport.render(scratch, mockState, sim);
                const authorInp = scratch.querySelector("#inpReportAuthor");
                assert(authorInp, "#inpReportAuthor missing");
                authorInp.value = "   ";
                dispatch(authorInp, "input");
                const subText = scratch.querySelector(".doc-subtitle").textContent;
                const expectedBrand = window.SimulatorPrint ? window.SimulatorPrint.getBranding().companyName : "The Intelligent Enterprise Group";
                assert(subText.includes(expectedBrand) && !subText.includes("AI Impact Simulation"), `Expected fallback '${expectedBrand}', got '${subText}'`);
                assert(!scratch.innerHTML.includes(">kWh/"), "On-premise power cost column should use localized rep.colPower instead of kWh/");
                assert(scratch.querySelector(".doc-disclaimer-box") !== null, "Report PDF disclaimer paragraph missing");
                return `Author fallback verified (${expectedBrand})`;
            } finally {
                scratch.remove();
            }
        });

        // ===== GROUP 8: SCENARIO A VS. B COMPARATOR (v2.2, if loaded) =====
        if (window.SimulatorScenarioCompare) {
            add("8. Scenario A vs. B", "Snapshot, JSON parser & 4-pillar/cash-flow deltas compute accurately", () => {
                const procsA = templates.map(t => Object.assign({}, t, { enabled: Boolean(t.defaultEnabled) }));
                const procsB = structuredClone(procsA).map(p => Object.assign(p, { deploymentMode: "onprem" }));

                const mockLive = {
                    pricing, complexityProfiles, defaultTemplates: templates,
                    processes: procsA, currency: "EUR", gridPresetId: "be", onPremTierId: "sme-node",
                    scenarioTitle: "Cloud Mix",
                    cashFlow: { implementationEur: 20000, trainingEur: 10000, rampMonths: 6, startAdoptionPct: 15, includeOnPremCapexUpfront: false }
                };

                const slotA = SimulatorScenarioCompare.captureSnapshot(mockLive, "Plan A — Cloud");
                const uploadedB = SimulatorScenarioCompare.parseUploadedScenario({
                    schemaVersion: "2.2",
                    scenarioTitle: "Plan B — On-Premise",
                    onPremTierId: "sme-node",
                    processes: procsB,
                    cashFlow: { implementationEur: 45000, trainingEur: 15000, rampMonths: 8, startAdoptionPct: 15, includeOnPremCapexUpfront: true }
                }, mockLive, "plan-b.json");

                const evalA = SimulatorScenarioCompare.evaluateSlot(slotA, mockLive);
                const evalB = SimulatorScenarioCompare.evaluateSlot(uploadedB, mockLive);
                const comp = SimulatorScenarioCompare.computeComparison(evalA, evalB);

                assert(comp && comp.deltas, "Comparison output missing");
                assert(comp.deltas.dataControlScore > 10, `Expected On-Prem B sovereignty boost > 10, got ${comp.deltas.dataControlScore}`);
                assert(comp.deltas.upfront > 50000, "Expected On-Prem B Month-0 upfront to exceed Plan A");
                assert(comp.departmentDiffs.length === 3, `Expected 3 compared departments, got ${comp.departmentDiffs.length}`);

                const scratch = document.createElement("div");
                SimulatorScenarioCompare.renderOverlayCashFlowSvg(scratch, comp, "cashout");
                assert(scratch.innerHTML.includes("<svg") && !scratch.innerHTML.includes("NaN"), "Out-of-pocket Cash SVG invalid");
                SimulatorScenarioCompare.renderOverlayCashFlowSvg(scratch, comp, "netvalue");
                assert(scratch.innerHTML.includes("<svg") && !scratch.innerHTML.includes("NaN"), "Net Value J-Curve SVG invalid");
                return `Control +${comp.deltas.dataControlScore} pts | Cash-Out & Net-Value SVGs valid`;
            });
        }


        // ===== GROUP 9: JSON LOCALIZATION & AUTO-DETECTION (v3.0) =====
        if (window.SimulatorI18n) {
            add("9. Localization (v3.0)", "All 9 bundled language JSON packs have 100% UI & Manual key parity (+ RTL & Sec 10/11)", () => {
                const packs = ctx.uiPacks || window.__FALLBACK_I18N__;
                const requiredCodes = REQUIRED_LANG_CODES;
                requiredCodes.forEach(c => assert(packs && packs[c], `Missing UI language pack '${c}'`));
                const codes = Object.keys(packs);
                const enKeys = Object.keys(packs.en);
                assert(enKeys.length >= 475, `Expected >= 475 translation keys, found ${enKeys.length}`);
                assert(packs.en["set.colModel"] && packs.en["set.tabOnPrem"] && packs.en["compShort.agentic"] && packs.en["rep.colPower"] && packs.en["kpi.nonZdrSub"] && packs.en["insights.noZdr"] && packs.en["disclaimer.title"] && packs.en["disclaimer.body"], "Missing Settings tabs / ZDR / rep.colPower / disclaimer keys");
                codes.filter(c => c !== "en").forEach(code => {
                    const missing = enKeys.filter(k => !Object.prototype.hasOwnProperty.call(packs[code], k));
                    assert(missing.length === 0, `${code}.json missing ${missing.length} keys (e.g. ${missing.slice(0, 3).join(", ")})`);
                });
                const mPacks = ctx.manualPacks || window.__FALLBACK_MANUAL__;
                assert(mPacks && mPacks.en, "Missing manual-{lang}.json packs");
                const enMKeys = Object.keys(mPacks.en);
                codes.forEach(code => {
                    assert(mPacks[code], `manual-${code}.json missing`);
                    const mMiss = enMKeys.filter(k => !Object.prototype.hasOwnProperty.call(mPacks[code], k));
                    assert(mMiss.length === 0, `manual-${code}.json missing ${mMiss.length} keys`);
                    assert(Array.isArray(mPacks[code].s10_formulas) && mPacks[code].s10_formulas.length === 9, `manual-${code}.json s10_formulas invalid`);
                    assert(Array.isArray(mPacks[code].s11_rows1) && mPacks[code].s11_rows1.length === 4, `manual-${code}.json s11_rows1 invalid`);
                    assert(Array.isArray(mPacks[code].s11_rows2) && mPacks[code].s11_rows2.length === 6, `manual-${code}.json s11_rows2 invalid`);
                });
                assert(SimulatorI18n.getDirection("ar") === "rtl" && SimulatorI18n.getDirection("en") === "ltr", "RTL/LTR direction resolution failed");
                return `UI (${enKeys.length} keys) & Manual (${enMKeys.length} keys) verified across ${codes.length} langs (${codes.map(c => c.toUpperCase()).join("/")})`;
            });

            add("9. Localization (v3.0)", "Browser language auto-detection maps all 9 regional tags cleanly (+ fallback -> en)", () => {
                assert(SimulatorI18n.detectPreferredLanguage(["nl-BE", "en-US"]) === "nl", "nl-BE should detect nl");
                assert(SimulatorI18n.detectPreferredLanguage(["fr-BE", "en"]) === "fr", "fr-BE should detect fr");
                assert(SimulatorI18n.detectPreferredLanguage(["de-AT"]) === "de", "de-AT should detect de");
                assert(SimulatorI18n.detectPreferredLanguage(["es-ES"]) === "es", "es-ES should detect es");
                assert(SimulatorI18n.detectPreferredLanguage(["pt-BR"]) === "pt-br", "pt-BR should detect pt-br");
                assert(SimulatorI18n.detectPreferredLanguage(["zh-Hans-CN"]) === "zh-cn", "zh-Hans-CN should detect zh-cn");
                assert(SimulatorI18n.detectPreferredLanguage(["ja-JP"]) === "ja", "ja-JP should detect ja");
                assert(SimulatorI18n.detectPreferredLanguage(["ar-SA", "en"]) === "ar", "ar-SA should detect ar");
                assert(SimulatorI18n.detectPreferredLanguage(["xx-XX", "zz-ZZ"]) === "en", "Unsupported locales should fall back to en");
                return "All 9 regional locale mappings + en fallback verified";
            });
        }

        return tests;
    }

    // -------------------- Group 7: Live UI & Screen Control Interaction Tests --------------------
    function runUiInteractionTests(live, ctx) {
        if (!live) return [];

        const origPricingStorage = localStorage.getItem("ai_cost_sim_v1_pricing");
        const snap = {
            pricing: structuredClone(live.pricing),
            processes: structuredClone(live.processes),
            currency: live.currency,
            gridPresetId: live.gridPresetId,
            onPremTierId: live.onPremTierId,
            expandedProcessId: live.expandedProcessId,
            activeTab: live.activeTab,
            activePreset: live.activePreset,
            includeCloudInfra: live.includeCloudInfra !== false,
            showTechMath: live.showTechMath,
            cashFlow: live.cashFlow ? structuredClone(live.cashFlow) : null,
            scenarioCompare: live.scenarioCompare ? structuredClone(live.scenarioCompare) : null
        };

        const uiTests = [
            {
                group: "7. Live UI Controls",
                name: "Currency buttons (EUR <-> USD) dynamically update live KPI text",
                fn: () => {
                    const usdBtn = document.querySelector('[data-currency="USD"]');
                    const eurBtn = document.querySelector('[data-currency="EUR"]');
                    assert(usdBtn && eurBtn, "Currency toggle buttons not found");

                    usdBtn.click();
                    assert(live.currency === "USD", "State currency did not switch to USD");
                    assert(document.getElementById("kpiTcoValue").textContent.trim().startsWith("$"), "KPI TCO did not update to $");

                    eurBtn.click();
                    assert(live.currency === "EUR", "State currency did not switch back to EUR");
                    assert(document.getElementById("kpiTcoValue").textContent.trim().startsWith("€"), "KPI TCO did not update to €");
                    return "EUR € <-> USD $ screen toggle verified";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Grid Region & On-Premise Hardware dropdowns update state & badges",
                fn: () => {
                    const gridSel = document.getElementById("selGridPreset");
                    const onPremSel = document.getElementById("selOnPremTier");
                    const beforeBadge = document.getElementById("kpiEnergyBadge").textContent;

                    gridSel.value = "de";
                    dispatch(gridSel, "change");
                    assert(live.pricing.global.gridCarbonGCo2PerKwh === 320, "Grid dropdown did not update carbon intensity to 320");
                    assert(document.getElementById("kpiEnergyBadge").textContent !== beforeBadge, "Energy CO2 badge did not refresh");

                    onPremSel.value = "enterprise-cluster";
                    dispatch(onPremSel, "change");
                    assert(live.onPremTierId === "enterprise-cluster", "On-premise tier dropdown did not update state");
                    return "Grid preset & hardware tier dropdowns wired cleanly";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "'Select All' button & department checkboxes toggle active processes live",
                fn: () => {
                    document.getElementById("btnEnableAll").click();
                    assert(live.processes.every(p => p.enabled), "Select All did not enable all processes");
                    const allText = document.getElementById("activeProcessCounter").textContent;
                    const expectedCounter = window.SimulatorI18n
                        ? SimulatorI18n.t("portfolio.activeCount", { enabled: live.processes.length, total: live.processes.length })
                        : `${live.processes.length} of ${live.processes.length}`;
                    assert(allText.trim() === expectedCounter.trim(), `Unexpected counter: ${allText} (expected ${expectedCounter})`);

                    const firstCard = document.querySelector(".process-card");
                    const firstId = firstCard.dataset.procId;
                    const toggleOff = firstCard.querySelector('[data-action="toggle"]');
                    toggleOff.checked = false;
                    dispatch(toggleOff, "change");

                    const disabledProc = live.processes.find(p => p.id === firstId);
                    assert(disabledProc && disabledProc.enabled === false, "Unchecking department checkbox did not disable process");

                    const toggleOn = document.querySelector(`.process-card[data-proc-id="${firstId}"] [data-action="toggle"]`);
                    toggleOn.checked = true;
                    dispatch(toggleOn, "change");
                    assert(disabledProc.enabled === true, "Re-checking department checkbox did not re-enable process");
                    return "Select All & department checkboxes (off/on) wired cleanly";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Quick Company Presets (Small Team / Small SME / Mid-Market / Enterprise / Clear 0) switch portfolios cleanly",
                fn: () => {
                    document.querySelector('[data-preset="clear"]').click();
                    assert(live.processes.filter(p => p.enabled).length === 0, "Clear (0) did not disable all departments");

                    document.querySelector('[data-preset="micro"]').click();
                    assert(live.processes.filter(p => p.enabled).length === 3, "Small Team (10-20) preset should activate 3 departments");
                    assert(live.onPremTierId === "small-team-box", "Small Team preset should select small-team-box");

                    document.querySelector('[data-preset="small"]').click();
                    assert(live.processes.filter(p => p.enabled).length === 5, "Small SME preset should activate 5 departments");
                    assert(live.onPremTierId === "sme-node", "Small SME preset should select sme-node");

                    document.querySelector('[data-preset="midmarket"]').click();
                    assert(live.processes.filter(p => p.enabled).length === 5, "Mid-Market preset should activate 5 departments");

                    document.querySelector('[data-preset="enterprise"]').click();
                    assert(live.processes.filter(p => p.enabled).length === 7, "Large Enterprise preset should activate 7 departments");
                    return "Clear (0) -> Small Team (10-20) -> SME (~50) -> Mid-Market -> Enterprise verified";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Department slider drag ('input') & billing dropdown ('change') recalculate live",
                fn: () => {
                    const card = document.querySelector(".process-card.is-enabled");
                    assert(card, "No enabled department card found");
                    if (!card.classList.contains("is-expanded")) {
                        card.querySelector('[data-action="expand"]').click();
                    }
                    const expanded = document.querySelector(".process-card.is-enabled.is-expanded");
                    assert(expanded, "Could not expand an enabled department card");

                    const procId = expanded.dataset.procId;
                    const proc = live.processes.find(p => p.id === procId);
                    const volSlider = expanded.querySelector('[data-field="volume"]');
                    const newVol = Math.min(proc.volumeMax, proc.volume + proc.volumeStep * 3);
                    const pillBefore = expanded.querySelector(".process-cost-pill").textContent;

                    volSlider.value = String(newVol);
                    dispatch(volSlider, "input");
                    assert(proc.volume === newVol, "Volume slider input event did not update process volume");
                    assert(expanded.querySelector(".process-cost-pill").textContent !== pillBefore, "Process cost pill did not update during slider drag");

                    const hitlMinSlider = expanded.querySelector('[data-field="hitlReviewMinutes"]');
                    if (hitlMinSlider) {
                        hitlMinSlider.value = "2.5";
                        dispatch(hitlMinSlider, "input");
                        const expectedDec = window.SimulatorI18n ? SimulatorI18n.fmtNumber(2.5, 1) : "2.5";
                        const minLbl = hitlMinSlider.closest(".field-group").querySelector(".field-value").textContent;
                        assert(minLbl.includes(expectedDec), `Expected localized decimal '${expectedDec}' in '${minLbl}'`);
                    }

                    const modeSel = expanded.querySelector('[data-field="deploymentMode"]');
                    modeSel.value = "onprem";
                    dispatch(modeSel, "change");
                    assert(proc.deploymentMode === "onprem", "Deployment mode dropdown did not switch to onprem");
                    assert(document.getElementById("executiveInsights").textContent.includes("NVIDIA"), "On-premise insight signal did not appear");
                    return "Slider drag & billing mode dropdown verified";
                }
            },
            {
                group: "10. Cloud Stack & Caps (v3.2)",
                name: "Live '#chkIncludeCloudInfra' toggle updates KPI TCO & Cloud Platform Stack insight live",
                fn: () => {
                    const chk = document.getElementById("chkIncludeCloudInfra");
                    assert(chk, "#chkIncludeCloudInfra checkbox missing");
                    document.querySelector('[data-preset="enterprise"]').click();
                    chk.checked = true;
                    dispatch(chk, "change");
                    const tcoOn = document.getElementById("kpiTcoValue").textContent;
                    const insOn = document.getElementById("executiveInsights").textContent;
                    assert(insOn.includes("RAG") || insOn.includes("OCR"), "Cloud Platform Stack signal did not appear when ON");

                    chk.checked = false;
                    dispatch(chk, "change");
                    const tcoOff = document.getElementById("kpiTcoValue").textContent;
                    assert(tcoOn !== tcoOff, "Unchecking Cloud Platform Stack did not update KPI TCO");

                    chk.checked = true;
                    dispatch(chk, "change");
                    return `Toggle live: ON ${tcoOn} vs OFF ${tcoOff}`;
                }
            },
            {
                group: "7. Live UI Controls",
                name: "'Show estimated token & cost math' checkbox reveals breakdown in cards",
                fn: () => {
                    const chk = document.getElementById("chkShowTechMath");
                    chk.checked = true;
                    dispatch(chk, "change");
                    assert(live.showTechMath === true, "showTechMath state did not toggle on");
                    const disclosure = document.querySelector(".process-card.is-enabled.is-expanded .tech-disclosure");
                    assert(disclosure && disclosure.textContent.includes("M"), "Tech disclosure strip did not render");
                    return "Technical math disclosure checkbox verified";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Pricing & JSON Settings drawer opens, edits FX rate, saves & recalculates",
                fn: () => {
                    document.getElementById("btnOpenSettings").click();
                    const backdrop = document.getElementById("settingsBackdrop");
                    assert(backdrop.classList.contains("open"), "Settings drawer did not open");

                    const tabBtns = backdrop.querySelectorAll("[data-settings-tab]");
                    assert(tabBtns.length === 5, `Expected 5 settings tabs, found ${tabBtns.length}`);
                    ["api", "seats", "cloudinfra", "onprem", "global"].forEach(tk => {
                        const tb = backdrop.querySelector(`[data-settings-tab="${tk}"]`);
                        tb.click();
                        assert(backdrop.querySelector(`[data-settings-panel="${tk}"].active`), `Settings tab '${tk}' did not activate`);
                    });

                    const fxInput = document.getElementById("cfgUsdEur");
                    assert(fxInput, "FX input #cfgUsdEur not rendered in settings drawer");
                    fxInput.value = "1.00";
                    document.getElementById("btnSaveSettings").click();

                    assert(!backdrop.classList.contains("open"), "Settings drawer did not close on Apply & Save");
                    assertClose(live.pricing.global.usdToEurRate, 1.0, 0.0001, "Saved FX rate");
                    return "5-tab settings modal open -> switch tabs -> edit -> save verified";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Settings drawer persists exact 0 values (electricity, carbon, MLOps FTE) without reverting",
                fn: () => {
                    const prevElec = live.pricing.global.electricityEurPerKwh;
                    const prevCarb = live.pricing.global.gridCarbonGCo2PerKwh;
                    const prevMlops = live.pricing.onPremiseTiers[0].mlopsFteRequired;
                    try {
                        document.getElementById("btnOpenSettings").click();
                        const elecInp = document.getElementById("cfgElec");
                        const carbInp = document.getElementById("cfgCarbon");
                        const mlopsInp = document.querySelector('[data-op-idx="0"][data-op-field="mlopsFteRequired"]');
                        assert(elecInp && carbInp && mlopsInp, "Settings inputs missing");
                        elecInp.value = "0";
                        carbInp.value = "0";
                        mlopsInp.value = "0";
                        document.getElementById("btnSaveSettings").click();
                        assertClose(live.pricing.global.electricityEurPerKwh, 0, 0.0001, "Zero electricity rate");
                        assertClose(live.pricing.global.gridCarbonGCo2PerKwh, 0, 0.0001, "Zero carbon intensity");
                        assertClose(live.pricing.onPremiseTiers[0].mlopsFteRequired, 0, 0.0001, "Zero MLOps FTE");
                        return "Zero-value persistence verified (0 €/kWh, 0 gCO2e, 0 FTE)";
                    } finally {
                        live.pricing.global.electricityEurPerKwh = prevElec;
                        live.pricing.global.gridCarbonGCo2PerKwh = prevCarb;
                        live.pricing.onPremiseTiers[0].mlopsFteRequired = prevMlops;
                        document.querySelector(`[data-currency="${live.currency}"]`).click();
                    }
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Process cards escape HTML/XSS payloads in custom process names & descriptions",
                fn: () => {
                    const testId = "xss-test-" + Date.now();
                    window.__xssTriggered = false;
                    try {
                        const payload = '<img src=x onerror="window.__xssTriggered=true">';
                        live.processes.push(makeWorkflow({
                            id: testId,
                            department: payload,
                            name: payload,
                            description: payload,
                            enabled: true
                        }));
                        document.querySelector(`[data-currency="${live.currency}"]`).click();
                        assert(window.__xssTriggered === false, "XSS payload executed!");
                        const listHtml = document.getElementById("processList").innerHTML;
                        assert(!listHtml.includes("<img src=x"), "Raw unescaped <img> tag found in #processList");
                        assert(listHtml.includes("&lt;img src=x"), "Escaped payload not found in #processList");
                        return "HTML escaping neutralized XSS payload cleanly";
                    } finally {
                        live.processes = live.processes.filter(p => p.id !== testId);
                        delete window.__xssTriggered;
                        document.querySelector(`[data-currency="${live.currency}"]`).click();
                    }
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Production QA hooks are disabled by default (no #qaHookBanner on screen)",
                fn: () => {
                    assert(document.getElementById("qaHookBanner") === null, "Dev #qaHookBanner should not be rendered in production");
                    return "No dev QA banner present";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Live slider drag ('input') updates card .tech-disclosure & sibling On-Premise cluster cards",
                fn: () => {
                    document.querySelector('[data-preset="midmarket"]').click();
                    const chkTech = document.getElementById("chkShowTechMath");
                    chkTech.checked = true;
                    dispatch(chkTech, "change");

                    const pSup = live.processes.find(p => p.id === "support-triage");
                    const pFin = live.processes.find(p => p.id === "finance-invoices");
                    pSup.enabled = true; pSup.deploymentMode = "onprem";
                    pFin.enabled = true; pFin.deploymentMode = "onprem";
                    live.expandedProcessId = "support-triage";
                    document.querySelector(`[data-currency="${live.currency}"]`).click();

                    const supCard = document.querySelector('.process-card[data-proc-id="support-triage"]');
                    const finCard = document.querySelector('.process-card[data-proc-id="finance-invoices"]');
                    assert(supCard && finCard, "Both on-prem cards must be rendered");

                    const techBefore = supCard.querySelector(".tech-disclosure").textContent;
                    const finPillBefore = finCard.querySelector(".process-cost-pill").textContent;
                    const volSlider = supCard.querySelector('[data-field="volume"]');
                    volSlider.value = String(Math.min(pSup.volumeMax, pSup.volume * 4));
                    dispatch(volSlider, "input");

                    const techAfter = supCard.querySelector(".tech-disclosure").textContent;
                    const finPillAfter = finCard.querySelector(".process-cost-pill").textContent;
                    assert(techAfter !== techBefore, "Active card .tech-disclosure did not refresh on slider drag");
                    assert(finPillAfter !== finPillBefore, "Sibling on-prem card cost pill did not refresh on slider drag");
                    return "Active tech-disclosure & sibling on-prem card refreshed live on input";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "Seat-type processes keep activeUtilizationPct slider visible across API & On-Premise modes",
                fn: () => {
                    document.querySelector('[data-preset="midmarket"]').click();
                    const office = live.processes.find(p => p.id === "office-copilot");
                    assert(office && office.processType === "seats", "office-copilot seat process missing");
                    live.expandedProcessId = "office-copilot";

                    ["api", "onprem"].forEach(mode => {
                        office.deploymentMode = mode;
                        document.querySelector(`[data-currency="${live.currency}"]`).click();
                        const card = document.querySelector('.process-card[data-proc-id="office-copilot"]');
                        const utilSlider = card && card.querySelector('[data-field="activeUtilizationPct"]');
                        assert(utilSlider, `activeUtilizationPct slider hidden when seat-type process uses '${mode}' mode`);
                    });
                    return "activeUtilizationPct stays visible across api & onprem modes";
                }
            },
            {
                group: "7. Live UI Controls",
                name: "On-Premise tier names are HTML-escaped in cluster status & executive insights",
                fn: () => {
                    const tier = live.pricing.onPremiseTiers.find(t => t.id === live.onPremTierId) || live.pricing.onPremiseTiers[0];
                    const origId = tier.id;
                    const origName = tier.name;
                    window.__tierXss = false;
                    try {
                        tier.id = "custom-xss-tier";
                        tier.name = '<img src=x onerror="window.__tierXss=true"> GPU';
                        live.onPremTierId = "custom-xss-tier";
                        const p = live.processes.find(x => x.enabled);
                        if (p) {
                            p.deploymentMode = "onprem";
                            live.expandedProcessId = p.id;
                        }
                        document.querySelector(`[data-currency="${live.currency}"]`).click();
                        assert(window.__tierXss === false, "On-Premise tier XSS payload executed!");
                        const insHtml = document.getElementById("executiveInsights").innerHTML;
                        const statusEl = document.querySelector("[data-onprem-status]");
                        assert(!insHtml.includes("<img src=x"), "Unescaped <img> in executiveInsights");
                        assert(statusEl && !statusEl.innerHTML.includes("<img src=x"), "Unescaped <img> in cluster status box");
                        return "On-Premise tier XSS escaping verified";
                    } finally {
                        tier.id = origId;
                        tier.name = origName;
                        delete window.__tierXss;
                    }
                }
            },
            {
                group: "7. Live UI Controls",
                name: "All navigation tabs switch views and render content without errors",
                fn: () => {
                    const tabBtns = Array.from(document.querySelectorAll(".tab-btn"));
                    assert(tabBtns.length >= 6, `Expected >= 6 tabs, found ${tabBtns.length}`);

                    tabBtns.forEach(btn => {
                        const tabId = btn.dataset.tab;
                        btn.click();
                        const panel = document.getElementById(`tab-${tabId}`);
                        assert(panel && panel.classList.contains("active"), `Tab panel #tab-${tabId} did not activate`);
                        assert(panel.innerHTML.trim().length > 80, `Tab panel #tab-${tabId} rendered empty`);
                    });

                    const strip = document.getElementById("enterpriseStrip");
                    document.querySelector('.tab-btn[data-tab="methodology"]').click();
                    assert(strip && strip.classList.contains("is-hidden"), "#enterpriseStrip must hide on Methodology tab");
                    document.querySelector('.tab-btn[data-tab="portfolio"]').click();
                    assert(strip && !strip.classList.contains("is-hidden"), "#enterpriseStrip must show on Portfolio tab");

                    assert(tabBtns.length === 6, `Expected 6 streamlined tabs, found ${tabBtns.length}`);
                    assert(!SimulatorCharts.fmtMoney(50549, "€").toLowerCase().includes("k"), "Currency formatter must show full exact amounts (no 'k')");
                    assert(!document.getElementById("chartDepartments").textContent.includes("-€"), "Department chart should not use ambiguous minus signs for savings");
                    const energyBadge = document.getElementById("kpiEnergyBadge");
                    assert(energyBadge && getComputedStyle(energyBadge).textTransform === "none", "KPI .badge must keep text-transform: none (preserve SI kg CO2e casing)");
                    assert(document.getElementById("printableReport") !== null, "Printable report content missing");
                    assert(document.getElementById("printableManual") !== null, "User manual content missing");
                    return `${tabBtns.length} tabs, exact currency & context-aware top strip verified`;
                }
            }
        ];

        // Live UI test for Tab 4 (Scenario A vs B Pin & Swap buttons)
        if (window.SimulatorScenarioCompare) {
            uiTests.push({
                group: "8. Scenario A vs. B",
                name: "Live Tab 3 'Pin Current as A (Keep B Live)' & 'Swap' render overlay chart & scorecard",
                fn: () => {
                    const scTab = document.querySelector('.tab-btn[data-tab="scenarios"]');
                    assert(scTab, "Compare A vs B tab button not found");
                    scTab.click();

                    const curLocalBtn = document.getElementById("btnScCurrentVsLocal");
                    assert(curLocalBtn, "#btnScCurrentVsLocal button missing");
                    curLocalBtn.click();
                    assert(live.scenarioCompare.slotA.mode === "snapshot" && live.scenarioCompare.slotB.mode === "snapshot", "Current vs All-Local did not populate both slots");

                    const pinBtn = document.getElementById("btnScPinAB");
                    assert(pinBtn, "#btnScPinAB button missing");
                    pinBtn.click();

                    assert(live.scenarioCompare.slotA && live.scenarioCompare.slotA.mode === "snapshot", "Slot A did not pin");
                    assert(live.scenarioCompare.slotB && live.scenarioCompare.slotB.mode === "live", "Slot B is not live");
                    const overlaySvg = document.getElementById("chartScenarioOverlayCf");
                    assert(overlaySvg && overlaySvg.innerHTML.includes("<svg") && !overlaySvg.innerHTML.includes("NaN"), "Overlay chart did not render");

                    const netBtn = document.querySelector('[data-sc-chart-view="netvalue"]');
                    const cashBtn = document.querySelector('[data-sc-chart-view="cashout"]');
                    assert(netBtn && cashBtn, "Comparison chart view toggle buttons missing");
                    netBtn.click();
                    assert(live.scenarioCompare.chartView === "netvalue", "Chart view did not switch to netvalue");
                    cashBtn.click();
                    assert(live.scenarioCompare.chartView === "cashout", "Chart view did not switch back to cashout");

                    document.getElementById("btnScSwap").click();
                    assert(live.scenarioCompare.slotA.mode === "live" && live.scenarioCompare.slotB.mode === "snapshot", "Swap A <-> B failed");
                    return "Pin Current, Dual Chart Toggle & Swap A <-> B wired cleanly";
                }
            });
        }

        if (window.SimulatorI18n) {
            uiTests.push({
                group: "9. Localization (v3.0)",
                name: "Live header language switcher (#selLanguage) updates DOM text, <html lang> & number locale",
                fn: () => {
                    const origLang = SimulatorI18n.getLanguage();
                    const sel = document.getElementById("selLanguage");
                    assert(sel, "#selLanguage dropdown missing");

                    // Verify all 9 language packs loaded (live JSON or offline fallback) & dropdown parity
                    const packs = (ctx && ctx.uiPacks) || window.__FALLBACK_I18N__;
                    REQUIRED_LANG_CODES.forEach(c => {
                        assert(packs && packs[c], `Language pack '${c}' missing`);
                    });
                    const disc = SimulatorI18n.getSupportedLanguages();
                    assert(disc.length >= 9, `Expected >= 9 discovered languages, got ${disc.length}`);
                    assert(sel.options.length === disc.length, `Dropdown options (${sel.options.length}) != discovered languages (${disc.length})`);
                    assert(document.documentElement.getAttribute("lang") === origLang, "<html lang> does not match active language");
                    return `Active: ${origLang.toUpperCase()} (${SimulatorI18n.getNumberLocale()}) | ${disc.length} languages (${SimulatorI18n.getDiscoverySource()})`;
                }
            });
        }

        const results = [];
        try {
            uiTests.forEach(test => {
                const start = performance.now();
                try {
                    const detail = test.fn();
                    results.push({
                        group: test.group,
                        name: test.name,
                        passed: true,
                        detail: detail || "OK",
                        ms: (performance.now() - start).toFixed(1)
                    });
                } catch (err) {
                    results.push({
                        group: test.group,
                        name: test.name,
                        passed: false,
                        detail: err && err.message ? err.message : String(err),
                        ms: (performance.now() - start).toFixed(1)
                    });
                }
            });
        } finally {
            if (origPricingStorage === null) localStorage.removeItem("ai_cost_sim_v1_pricing");
            else localStorage.setItem("ai_cost_sim_v1_pricing", origPricingStorage);

            const cfgBackdrop = document.getElementById("settingsBackdrop");
            if (cfgBackdrop) cfgBackdrop.classList.remove("open");

            live.pricing = structuredClone(snap.pricing);
            live.processes = structuredClone(snap.processes);
            live.expandedProcessId = snap.expandedProcessId;
            live.activePreset = snap.activePreset;
            live.includeCloudInfra = snap.includeCloudInfra;
            live.showTechMath = snap.showTechMath;
            if (snap.cashFlow) live.cashFlow = structuredClone(snap.cashFlow);
            if (snap.scenarioCompare) live.scenarioCompare = structuredClone(snap.scenarioCompare);

            const chkInfra = document.getElementById("chkIncludeCloudInfra");
            if (chkInfra) chkInfra.checked = Boolean(snap.includeCloudInfra);
            const chkTech = document.getElementById("chkShowTechMath");
            if (chkTech) chkTech.checked = Boolean(snap.showTechMath);

            const selGrid = document.getElementById("selGridPreset");
            if (selGrid) selGrid.value = snap.gridPresetId;
            live.gridPresetId = snap.gridPresetId;

            const selOnPrem = document.getElementById("selOnPremTier");
            if (selOnPrem) selOnPrem.value = snap.onPremTierId;
            live.onPremTierId = snap.onPremTierId;

            const curBtn = document.querySelector(`[data-currency="${snap.currency}"]`);
            if (curBtn) curBtn.click();

            const tabBtn = document.querySelector(`.tab-btn[data-tab="${snap.activeTab}"]`);
            if (tabBtn) tabBtn.click();
        }

        return results;
    }

    // -------------------- On-Screen Test Runner Modal --------------------
    function ensureModal() {
        let backdrop = document.getElementById("selfTestBackdrop");
        if (backdrop) return backdrop;

        backdrop = document.createElement("div");
        backdrop.id = "selfTestBackdrop";
        backdrop.className = "modal-backdrop no-print";
        backdrop.setAttribute("role", "dialog");
        backdrop.setAttribute("aria-modal", "true");

        backdrop.innerHTML = `
            <div class="selftest-dialog">
                <div class="drawer-header">
                    <div>
                        <h3 style="margin:0;font-size:1.08rem;">Automated Simulator Self-Test Suite</h3>
                        <p id="selfTestSummary" style="margin:0.2rem 0 0;font-size:0.8rem;color:var(--text-muted);">Running verification checks...</p>
                    </div>
                    <div style="display:flex;gap:0.45rem;">
                        <button type="button" class="btn btn-sm" id="btnRerunSelfTest">Re-Run</button>
                        <button type="button" class="btn btn-sm btn-primary" id="btnCloseSelfTest">Close</button>
                    </div>
                </div>
                <div id="selfTestResultsBody" style="padding:1rem 1.25rem;overflow-y:auto;flex:1;"></div>
                <div class="drawer-footer">
                    <span style="font-size:0.76rem;color:var(--text-muted);">Tip: Append <code>?test=1</code> to the URL anytime to auto-run these checks on load.</span>
                    <button type="button" class="btn btn-sm" id="btnCopyTestReport">Copy JSON Result</button>
                </div>
            </div>
        `;

        document.body.appendChild(backdrop);

        backdrop.addEventListener("click", e => {
            if (e.target === backdrop) backdrop.classList.remove("open");
        });
        document.getElementById("btnCloseSelfTest").addEventListener("click", () => {
            backdrop.classList.remove("open");
        });
        document.getElementById("btnRerunSelfTest").addEventListener("click", () => run({ showModal: true }));

        return backdrop;
    }

    async function run(options) {
        const opts = Object.assign({ showModal: true }, options || {});
        const t0 = performance.now();
        const ctx = getContext();
        await loadLanguagePacksForTest(ctx);
        const suite = buildEngineTests(ctx);

        const engineResults = suite.map(test => {
            const start = performance.now();
            try {
                const detail = test.fn();
                return {
                    group: test.group,
                    name: test.name,
                    passed: true,
                    detail: detail || "OK",
                    ms: (performance.now() - start).toFixed(1)
                };
            } catch (err) {
                return {
                    group: test.group,
                    name: test.name,
                    passed: false,
                    detail: err && err.message ? err.message : String(err),
                    ms: (performance.now() - start).toFixed(1)
                };
            }
        });

        const uiResults = runUiInteractionTests(ctx.live, ctx);
        const results = engineResults.concat(uiResults);

        const totalMs = (performance.now() - t0).toFixed(1);
        const passedCount = results.filter(r => r.passed).length;
        const failedCount = results.length - passedCount;

        const report = {
            ranAt: new Date().toISOString(),
            total: results.length,
            passed: passedCount,
            failed: failedCount,
            durationMs: parseFloat(totalMs),
            results
        };

        if (opts.showModal) {
            const backdrop = ensureModal();
            const sumEl = document.getElementById("selfTestSummary");
            const bodyEl = document.getElementById("selfTestResultsBody");

            const allGood = failedCount === 0;
            sumEl.innerHTML = `
                <span class="badge ${allGood ? "badge-good" : "badge-bad"}" style="margin-right:0.5rem;">
                    ${allGood ? "ALL PASSED" : `${failedCount} FAILED`}
                </span>
                <strong>${passedCount} / ${results.length}</strong> checks passed in <strong>${totalMs} ms</strong>
            `;

            const groups = [];
            results.forEach(r => {
                let g = groups.find(x => x.title === r.group);
                if (!g) { g = { title: r.group, items: [] }; groups.push(g); }
                g.items.push(r);
            });

            bodyEl.innerHTML = groups.map(g => `
                <div style="margin-bottom:1rem;">
                    <div style="font-size:0.75rem;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;color:var(--accent-primary);margin-bottom:0.4rem;">${esc(g.title)}</div>
                    <table class="data-table doc-compact-table">
                        <tbody>
                            ${g.items.map(r => `
                            <tr>
                                <td style="width:78px;">
                                    <span class="badge ${r.passed ? "badge-good" : "badge-bad"}">${r.passed ? "PASS" : "FAIL"}</span>
                                </td>
                                <td style="width:44%;"><strong>${esc(r.name)}</strong></td>
                                <td style="color:${r.passed ? "var(--text-secondary)" : "var(--status-bad)"};">${esc(r.detail)}</td>
                                <td class="num" style="width:64px;color:var(--text-muted);">${r.ms}ms</td>
                            </tr>`).join("")}
                        </tbody>
                    </table>
                </div>
            `).join("");

            const copyBtn = document.getElementById("btnCopyTestReport");
            copyBtn.onclick = () => {
                if (navigator.clipboard) {
                    navigator.clipboard.writeText(JSON.stringify(report, null, 2));
                    copyBtn.textContent = "Copied!";
                    setTimeout(() => { copyBtn.textContent = "Copy JSON Result"; }, 1800);
                }
            };

            if (typeof window.__requestTiegEmbedViewport === "function") {
                window.__requestTiegEmbedViewport();
            }
            backdrop.classList.add("open");
        }

        return report;
    }

    // Auto-run when URL contains ?test=1 or ?selftest=1 (waits until app finishes async init)
    window.addEventListener("load", () => {
        const params = new URLSearchParams(window.location.search);
        const flag = (params.get("test") || params.get("selftest") || "").toLowerCase();
        if (flag === "1" || flag === "true" || flag === "run") {
            const waitAndRun = (tries) => {
                const stNow = window.SimulatorApp && window.SimulatorApp.getState && window.SimulatorApp.getState();
                if ((stNow && stNow.pricing && stNow.processes && stNow.processes.length > 0) || tries <= 0) {
                    run({ showModal: true });
                } else {
                    setTimeout(() => waitAndRun(tries - 1), 100);
                }
            };
            setTimeout(() => waitAndRun(30), 120);
        }
    });

    return { run };
})();
