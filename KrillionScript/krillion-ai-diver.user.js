// ==UserScript==
// @name         Krillion AI Diver
// @namespace    https://krillion.io/
// @version      1.2.0
// @description  Automated Gemini player for Krillion & LKrillion Clone with human-like WPM, thinking delays, Ghost Mode, and automatic site detection
// @match        *://krillion.io/*
// @match        *://*.krillion.io/*
// @match        *://lkrillion.io/*
// @match        *://*.lkrillion.io/*
// @match        *://localhost:*/*
// @match        *://127.0.0.1:*/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @connect      generativelanguage.googleapis.com
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // =========================================================================
    // 1. EASILY CONFIGURABLE SELECTORS & CONSTANTS (Edit for your clone here)
    // =========================================================================
    const SELECTORS = {
        // Primary CSS selectors (if null or not found, smart fallbacks will run)
        promptContainer: null, // e.g., '.prompt-card, [data-testid="prompt-card"]'
        promptText: null,      // e.g., '.prompt-question'
        roundIndicator: null,  // e.g., '.prompt-counter' (looks for "PROMPT X OF Y")
        answerInput: 'input[placeholder*="type one answer" i], input[type="text"]',
        submitButton: null,    // Fallback searches for button with text "DIVE"
    };

    const MODEL_MAP = {
        low: {
            label: 'LOW',
            model: 'gemini-3.1-flash-lite-preview',
            thinkingLevel: 'low',
        },
        medium: {
            label: 'MEDIUM',
            model: 'gemini-3.1-flash-lite-preview',
            thinkingLevel: 'medium',
        },
        high: {
            label: 'HIGH',
            model: 'gemini-3.1-flash-lite-preview',
            thinkingLevel: 'high',
        },
    };

    const FALLBACK_MODELS = [
        { model: 'gemini-3.1-flash-lite-preview', thinkingLevel: 'low' },
        { model: 'gemini-3.1-flash-lite', thinkingLevel: 'low' },
        { model: 'gemini-3-flash-preview', thinkingLevel: 'low' },
        { model: 'gemini-3.5-flash-lite', thinkingLevel: 'low' },
        { model: 'gemini-3.5-flash', thinkingLevel: 'low' },
        { model: 'gemini-3.6-flash', thinkingLevel: 'low' },
        { model: 'gemini-3.7-flash', thinkingLevel: 'low' },
        { model: 'gemini-3.8-flash', thinkingLevel: 'low' },
        { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
        { model: 'gemini-4-neon', thinkingLevel: 'low' },
        { model: 'gemini-4-argon', thinkingLevel: 'low' },
        { model: 'gemini-4-carbon', thinkingLevel: 'low' },
        { model: 'gemini-flash-lite-latest', thinkingLevel: 'low' },
        { model: 'gemini-flash-latest', thinkingLevel: 'low' },
    ];

    const STORAGE_KEY_SETTINGS = 'krillion_ai_settings_v1';
    const STORAGE_KEY_GHOST = 'krillion_ai_ghost_mode';
    const STORAGE_KEY_API_KEY = 'krillion_ai_gemini_key_v1';

    const DEFAULT_SETTINGS = {
        enabled: true,
        thinkMin: 3,       // seconds (1 - 25)
        thinkMax: 20,      // seconds (1 - 25)
        wpmMin: 60,        // WPM (20 - 200)
        wpmMax: 105,       // WPM (20 - 200)
        scoreMin: 60,      // Target points min (10 - 100)
        scoreMax: 100,     // Target points max (10 - 100)
        thinkingLevel: 1,  // 0 = low, 1 = medium, 2 = high
        ghostKeybind: 'Home', // Default: Home key
        collapsed: false,
    };

    const SCORE_TIERS = [
        { pts: 10, name: 'Plankton', desc: '5-8 most obvious, first-thought answers' },
        { pts: 15, name: 'Too Clever', desc: '4-6 cliche trying-to-be-obscure picks that trivia players and AIs default to first' },
        { pts: 30, name: 'Schooler', desc: '12-16 solid mid-tier answers' },
        { pts: 60, name: 'Rare', desc: '12-16 uncommon valid answers' },
        { pts: 85, name: 'Deep Cut', desc: '6-10 genuinely obscure valid answers' },
        { pts: 100, name: 'One in a Krillion', desc: '2-3 ultra-rare, valid answers that almost nobody else will think of' },
    ];

    // =========================================================================
    // 2. SITE DETECTION (Clone vs Real Site - Non-IP/Non-Domain based)
    // =========================================================================
    /**
     * Determines whether we are running on the clone site (LKrillion) or the
     * official real site (Krillion) using DOM markers, document title, storage keys,
     * and page signatures, completely independent of IP or domain name.
     */
    function detectSite() {
        // 1. Check document title (Clone uses "LKrillion", real uses "Krillion")
        if (/lkrillion/i.test(document.title)) {
            return {
                type: 'clone',
                name: 'Clone (LKrillion)',
                badge: 'CLONE',
                confidence: 'title'
            };
        }

        // 2. Check LocalStorage signatures unique to LKrillion clone
        try {
            if (
                localStorage.getItem('lkrillion-settings') !== null ||
                localStorage.getItem('lkrillion-muted') !== null
            ) {
                return {
                    type: 'clone',
                    name: 'Clone (LKrillion)',
                    badge: 'CLONE',
                    confidence: 'storage'
                };
            }
        } catch { /* ignore */ }

        // 3. Check Cookie signatures unique to LKrillion clone
        try {
            if (/lkrillion_(?:session|player_id|oauth_state)/.test(document.cookie)) {
                return {
                    type: 'clone',
                    name: 'Clone (LKrillion)',
                    badge: 'CLONE',
                    confidence: 'cookie'
                };
            }
        } catch { /* ignore */ }

        // 4. Check DOM content / branding signatures
        // Clone features "one in a lkrillion", "LKRILLION", "One in a LKrillion", "MY LKRILLION"
        const footer = document.querySelector('footer');
        if (footer && /one in a lkrillion/i.test(footer.textContent)) {
            return {
                type: 'clone',
                name: 'Clone (LKrillion)',
                badge: 'CLONE',
                confidence: 'footer'
            };
        }

        const lkrillionNodes = document.querySelectorAll('h1, h2, h3, div, span, p, a, button');
        for (const node of lkrillionNodes) {
            // Skip our own HUD
            if (node.closest('#krillion-ai-hud')) continue;
            if (node.children.length === 0 && /\b(?:LKRILLION|lkrillion)\b/i.test(node.textContent)) {
                return {
                    type: 'clone',
                    name: 'Clone (LKrillion)',
                    badge: 'CLONE',
                    confidence: 'dom'
                };
            }
        }

        // Default to official Krillion site
        return {
            type: 'official',
            name: 'Official (Krillion)',
            badge: 'OFFICIAL',
            confidence: 'default'
        };
    }

    // =========================================================================
    // 3. STATE & PERSISTENCE
    // =========================================================================
    let settings = loadSettings();
    let apiKey = loadApiKey();
    let isGhostMode = loadGhostMode();
    let isListeningForKeybind = false;

    const runtime = {
        state: 'IDLE',
        detectedSite: detectSite(),
        lastPrompt: '',
        lastAnswer: '—',
        currentWpm: '—',
        targetDelay: '—',
        processingPrompt: null,
        gameHistory: [],
        pendingRound: null,
        preferredModel: null,
        availableFallbackModels: null,
        isHandling: false,
        roundToken: 0,
    };

    function gmGet(key, fallback = null) {
        try {
            if (typeof GM_getValue === 'function') {
                return GM_getValue(key, fallback);
            }
        } catch { /* ignore */ }
        return fallback;
    }

    function gmSet(key, value) {
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(key, value);
                return true;
            }
        } catch { /* ignore */ }
        return false;
    }

    function loadSettings() {
        try {
            let raw = gmGet(STORAGE_KEY_SETTINGS, null);
            // Migrate from legacy localStorage if not yet in script storage
            if (!raw) {
                const legacy = localStorage.getItem(STORAGE_KEY_SETTINGS);
                if (legacy) {
                    raw = legacy;
                    gmSet(STORAGE_KEY_SETTINGS, legacy);
                }
            }
            const saved = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
            if (saved.apiKey) {
                saveApiKey(saved.apiKey);
                delete saved.apiKey;
                gmSet(STORAGE_KEY_SETTINGS, JSON.stringify(saved));
                localStorage.removeItem(STORAGE_KEY_SETTINGS);
            }
            return { ...DEFAULT_SETTINGS, ...saved };
        } catch {
            return { ...DEFAULT_SETTINGS };
        }
    }

    function saveSettings() {
        const serialized = JSON.stringify(settings);
        if (!gmSet(STORAGE_KEY_SETTINGS, serialized)) {
            localStorage.setItem(STORAGE_KEY_SETTINGS, serialized);
        }
    }

    function loadGhostMode() {
        const gmVal = gmGet(STORAGE_KEY_GHOST, null);
        if (gmVal !== null && gmVal !== undefined) {
            return gmVal === true || gmVal === 'true';
        }
        const legacy = localStorage.getItem(STORAGE_KEY_GHOST);
        if (legacy !== null) {
            const val = legacy === 'true';
            gmSet(STORAGE_KEY_GHOST, val);
            return val;
        }
        return false;
    }

    function loadApiKey() {
        try {
            if (typeof GM_getValue === 'function') {
                return String(GM_getValue(STORAGE_KEY_API_KEY, '') || '');
            }
        } catch { /* ignore */ }
        return '';
    }

    function saveApiKey(key) {
        apiKey = String(key || '').trim();
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(STORAGE_KEY_API_KEY, apiKey);
                return;
            }
        } catch { /* ignore */ }
    }

    // =========================================================================
    // 3. KRILLION-THEMED UI INJECTION (Left HUD Rail)
    // =========================================================================
    function injectStyles() {
        if (document.getElementById('krillion-ai-styles')) return;
        const style = document.createElement('style');
        style.id = 'krillion-ai-styles';
        style.textContent = `
            @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Silkscreen:wght@400;700&display=swap');

            #krillion-ai-hud {
                position: fixed;
                top: 132px;
                left: 16px;
                width: 286px;
                background: linear-gradient(180deg, rgba(9, 21, 39, 0.96) 0%, rgba(5, 13, 26, 0.97) 100%);
                border: 1.5px solid #38bdf8;
                border-radius: 4px;
                box-shadow:
                    0 0 22px rgba(56, 189, 248, 0.24),
                    0 10px 28px rgba(0, 0, 0, 0.55),
                    inset 0 0 28px rgba(2, 12, 27, 0.9);
                color: #e2e8f0;
                font-family: 'JetBrains Mono', monospace;
                font-size: 11px;
                z-index: 999999;
                user-select: none;
                backdrop-filter: blur(6px);
                overflow: hidden;
                transition: opacity 0.15s ease;
            }

            #krillion-ai-hud.ghost-hidden {
                display: none !important;
            }

            /* Subtle CRT scanlines */
            #krillion-ai-hud::after {
                content: "";
                position: absolute;
                inset: 0;
                background: repeating-linear-gradient(
                    to bottom,
                    transparent 0px,
                    transparent 2px,
                    rgba(0, 0, 0, 0.2) 3px,
                    rgba(0, 0, 0, 0.2) 4px
                );
                pointer-events: none;
                z-index: 5;
            }

            .kai-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 9px 11px;
                background: linear-gradient(90deg, rgba(14, 34, 62, 0.98), rgba(10, 25, 47, 0.98));
                border-bottom: 1px solid rgba(56, 189, 248, 0.45);
                box-shadow: 0 2px 12px rgba(56, 189, 248, 0.12);
            }

            .kai-title {
                display: flex;
                align-items: center;
                gap: 6px;
                font-family: 'Silkscreen', monospace;
                font-size: 12px;
                letter-spacing: 1.1px;
                color: #38bdf8;
                text-shadow: 0 0 8px rgba(56, 189, 248, 0.45), 1px 1px 0px #f43f5e;
            }

            .kai-site-badge {
                display: inline-block;
                padding: 1px 5px;
                font-size: 8.5px;
                font-family: 'Silkscreen', monospace;
                letter-spacing: 0.5px;
                border-radius: 2px;
                line-height: 1.2;
                vertical-align: middle;
            }

            .kai-site-badge.clone {
                background: rgba(167, 139, 250, 0.16);
                border: 1px solid #a78bfa;
                color: #c4b5fd;
                text-shadow: 0 0 6px rgba(167, 139, 250, 0.5);
            }

            .kai-site-badge.official {
                background: rgba(56, 189, 248, 0.16);
                border: 1px solid #38bdf8;
                color: #7dd3fc;
                text-shadow: 0 0 6px rgba(56, 189, 248, 0.5);
            }

            .kai-collapse-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                background: transparent;
                border: none;
                padding: 0 2px;
                margin: 0;
                color: inherit;
                font-family: inherit;
                font-size: 12px;
                line-height: 1;
                text-shadow: inherit;
                cursor: pointer;
                transform: rotate(0deg);
                transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.15s ease;
            }

            .kai-collapse-btn:hover {
                opacity: 0.85;
            }

            #krillion-ai-hud.collapsed .kai-collapse-btn {
                transform: rotate(-90deg);
            }

            #krillion-ai-hud.collapsed .kai-header {
                border-bottom-color: transparent;
            }

            .kai-drawer {
                display: grid;
                grid-template-rows: 1fr;
                opacity: 1;
                transition: grid-template-rows 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
            }

            .kai-drawer-inner {
                overflow: hidden;
                min-height: 0;
            }

            #krillion-ai-hud.collapsed .kai-drawer {
                grid-template-rows: 0fr;
                opacity: 0;
                pointer-events: none;
            }

            .kai-power-btn {
                background: #1e293b;
                border: 1px solid #475569;
                border-radius: 2px;
                color: #94a3b8;
                font-family: 'Silkscreen', monospace;
                font-size: 10px;
                padding: 2px 8px;
                cursor: pointer;
                transition: all 0.15s;
            }

            .kai-power-btn.active {
                background: rgba(244, 63, 94, 0.2);
                border-color: #f43f5e;
                color: #fb7185;
                box-shadow: 0 0 10px rgba(244, 63, 94, 0.45);
            }

            .kai-tabs {
                display: grid;
                grid-template-columns: 1fr 1fr 1fr;
                border-bottom: 1px solid rgba(56, 189, 248, 0.3);
                background: #071222;
            }

            .kai-tab {
                padding: 7px 4px;
                text-align: center;
                font-family: 'Silkscreen', monospace;
                font-size: 9px;
                color: #64748b;
                cursor: pointer;
                border-right: 1px solid rgba(56, 189, 248, 0.15);
                transition: all 0.15s;
            }

            .kai-tab:last-child { border-right: none; }
            .kai-tab:hover { color: #bae6fd; background: rgba(56, 189, 248, 0.05); }
            .kai-tab.active {
                color: #38bdf8;
                background: rgba(56, 189, 248, 0.12);
                box-shadow: inset 0 -2px 0 #38bdf8;
            }

            .kai-body {
                padding: 11px;
                position: relative;
                z-index: 2;
            }

            .kai-panel { display: none; }
            .kai-panel.active { display: block; }

            .kai-row {
                margin-bottom: 12px;
            }
            .kai-row:last-child { margin-bottom: 0; }

            .kai-label-row {
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 5px;
                color: #94a3b8;
                font-size: 10px;
                text-transform: uppercase;
                letter-spacing: 0.5px;
            }

            .kai-val {
                color: #38bdf8;
                font-weight: 700;
            }

            /* Dual Range Slider */
            .kai-dual-slider {
                position: relative;
                height: 18px;
                display: flex;
                align-items: center;
            }

            .kai-slider-track {
                position: absolute;
                width: 100%;
                height: 4px;
                background: #1e293b;
                border: 1px solid #334155;
                border-radius: 2px;
            }

            .kai-slider-fill {
                position: absolute;
                height: 4px;
                background: #38bdf8;
                box-shadow: 0 0 6px rgba(56, 189, 248, 0.6);
            }

            .kai-dual-slider input[type="range"] {
                position: absolute;
                width: 100%;
                pointer-events: none;
                -webkit-appearance: none;
                background: transparent;
                margin: 0;
            }

            .kai-dual-slider input[type="range"]::-webkit-slider-thumb {
                pointer-events: all;
                -webkit-appearance: none;
                width: 12px;
                height: 12px;
                background: #0f172a;
                border: 2px solid #f43f5e;
                cursor: pointer;
                box-shadow: 0 0 6px rgba(244, 63, 94, 0.75);
            }

            /* Single Slider (Thinking Level) */
            .kai-single-slider {
                width: 100%;
                -webkit-appearance: none;
                height: 4px;
                background: #1e293b;
                border: 1px solid #334155;
                border-radius: 2px;
                outline: none;
            }

            .kai-single-slider::-webkit-slider-thumb {
                -webkit-appearance: none;
                width: 14px;
                height: 14px;
                background: #38bdf8;
                border: 2px solid #0f172a;
                cursor: pointer;
                box-shadow: 0 0 6px #38bdf8;
            }

            .kai-ticks {
                display: flex;
                justify-content: space-between;
                font-size: 9px;
                color: #64748b;
                margin-top: 3px;
            }

            /* Status Grid */
            .kai-stat-box {
                background: rgba(7, 18, 34, 0.85);
                border: 1px solid rgba(56, 189, 248, 0.25);
                border-radius: 3px;
                padding: 6px 8px;
                margin-bottom: 6px;
            }

            .kai-stat-k {
                font-size: 9px;
                color: #64748b;
                text-transform: uppercase;
            }

            .kai-stat-v {
                color: #f8fafc;
                font-weight: 600;
                margin-top: 2px;
                word-break: break-word;
            }

            .kai-stat-v.highlight { color: #fb7185; }

            /* Inputs & Buttons */
            .kai-input-group {
                display: flex;
                align-items: center;
                background: #06101f;
                border: 1px solid rgba(56, 189, 248, 0.55);
                border-radius: 3px;
                box-shadow: inset 0 0 10px rgba(0, 0, 0, 0.6);
                transition: border-color 0.15s, box-shadow 0.15s;
            }

            .kai-input-group:focus-within {
                border-color: #38bdf8;
                box-shadow: 0 0 10px rgba(56, 189, 248, 0.35), inset 0 0 10px rgba(0, 0, 0, 0.6);
            }

            .kai-input-group .kai-input {
                flex: 1;
                min-width: 0;
                border: none;
                background: transparent;
                padding: 7px 8px;
            }

            .kai-eye-btn {
                display: flex;
                align-items: center;
                justify-content: center;
                background: transparent;
                border: none;
                border-left: 1px solid rgba(56, 189, 248, 0.2);
                color: #64748b;
                padding: 6px 8px;
                cursor: pointer;
                transition: color 0.15s, background 0.15s;
            }

            .kai-eye-btn:hover {
                color: #38bdf8;
                background: rgba(56, 189, 248, 0.1);
            }

            .kai-eye-btn.visible {
                color: #fb7185;
            }

            .kai-key-badge {
                font-size: 9px;
                font-family: 'Silkscreen', monospace;
                padding: 1px 5px;
                border-radius: 2px;
                letter-spacing: 0.4px;
            }

            .kai-key-badge.ok {
                color: #38bdf8;
                background: rgba(56, 189, 248, 0.12);
                border: 1px solid rgba(56, 189, 248, 0.4);
            }

            .kai-key-badge.missing {
                color: #fb7185;
                background: rgba(244, 63, 94, 0.12);
                border: 1px solid rgba(244, 63, 94, 0.4);
            }

            .kai-hint {
                margin-top: 5px;
                font-size: 9px;
                color: #64748b;
                line-height: 1.35;
            }

            .kai-hint a {
                color: #38bdf8;
                text-decoration: none;
                border-bottom: 1px dotted rgba(56, 189, 248, 0.5);
                transition: color 0.15s, border-color 0.15s;
            }

            .kai-hint a:hover {
                color: #7dd3fc;
                border-bottom-color: #7dd3fc;
            }

            .kai-input, .kai-btn {
                width: 100%;
                box-sizing: border-box;
                background: #06101f;
                border: 1px solid rgba(56, 189, 248, 0.6);
                border-radius: 3px;
                color: #e2e8f0;
                font-family: 'JetBrains Mono', monospace;
                font-size: 11px;
                padding: 6px 8px;
                outline: none;
            }

            .kai-btn {
                font-family: 'Silkscreen', monospace;
                font-size: 10px;
                text-align: center;
                cursor: pointer;
                background: rgba(56, 189, 248, 0.12);
                transition: all 0.15s;
            }

            .kai-btn:hover {
                background: rgba(56, 189, 248, 0.25);
                box-shadow: 0 0 10px rgba(56, 189, 248, 0.25);
            }

            .kai-btn.danger {
                border-color: #f43f5e;
                color: #fb7185;
                background: rgba(244, 63, 94, 0.12);
            }

            .kai-btn.danger:hover {
                background: rgba(244, 63, 94, 0.25);
                box-shadow: 0 0 10px rgba(244, 63, 94, 0.25);
            }
        `;
        document.head.appendChild(style);
    }

    function createHUD() {
        if (document.getElementById('krillion-ai-hud')) return;

        const hud = document.createElement('div');
        hud.id = 'krillion-ai-hud';
        if (isGhostMode) hud.classList.add('ghost-hidden');
        if (settings.collapsed) hud.classList.add('collapsed');

        const levels = ['low', 'medium', 'high'];
        const activeLvl = MODEL_MAP[levels[settings.thinkingLevel]] || MODEL_MAP.medium;
        const site = detectSite();
        runtime.detectedSite = site;

        hud.innerHTML = `
            <div class="kai-header">
                <span class="kai-title">
                    <button id="kai-collapse-btn" class="kai-collapse-btn" type="button" title="Collapse / Expand Menu" aria-label="Collapse or expand menu" aria-expanded="${!settings.collapsed}">▼</button>
                    <span>KRILLION AI</span>
                    <span id="kai-header-site-badge" class="kai-site-badge ${site.type}">${site.badge}</span>
                </span>
                <button id="kai-toggle-bot" class="kai-power-btn ${settings.enabled ? 'active' : ''}">
                    ${settings.enabled ? 'ON' : 'OFF'}
                </button>
            </div>
            <div class="kai-drawer">
            <div class="kai-drawer-inner">
            <div class="kai-tabs">
                <div class="kai-tab active" data-tab="status">STATUS</div>
                <div class="kai-tab" data-tab="settings">SETTINGS</div>
                <div class="kai-tab" data-tab="ghost">GHOST</div>
            </div>
            <div class="kai-body">
                <!-- STATUS PANEL -->
                <div id="kai-panel-status" class="kai-panel active">
                    <div class="kai-stat-box">
                        <div class="kai-stat-k">Site Target</div>
                        <div id="kai-st-site" class="kai-stat-v"><span class="kai-site-badge ${site.type}">${site.name}</span></div>
                    </div>
                    <div class="kai-stat-box">
                        <div class="kai-stat-k">Engine State</div>
                        <div id="kai-st-state" class="kai-stat-v highlight">${settings.enabled ? 'IDLE' : 'PAUSED'}</div>
                    </div>
                    <div class="kai-stat-box">
                        <div class="kai-stat-k">Active Model</div>
                        <div id="kai-st-model" class="kai-stat-v">${activeLvl.model}</div>
                    </div>
                    <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
                        <div class="kai-stat-box">
                            <div class="kai-stat-k">Target Wait</div>
                            <div id="kai-st-wait" class="kai-stat-v">—</div>
                        </div>
                        <div class="kai-stat-box">
                            <div class="kai-stat-k">Roll WPM</div>
                            <div id="kai-st-wpm" class="kai-stat-v">—</div>
                        </div>
                    </div>
                    <div class="kai-stat-box" style="margin-bottom:0;">
                        <div class="kai-stat-k">Last AI Dive Answer</div>
                        <div id="kai-st-answer" class="kai-stat-v" style="color:#38bdf8;">—</div>
                    </div>
                </div>

                <!-- SETTINGS PANEL -->
                <div id="kai-panel-settings" class="kai-panel">
                    <!-- Thinking Time Dual Slider -->
                    <div class="kai-row">
                        <div class="kai-label-row">
                            <span>Thinking Time</span>
                            <span id="kai-val-think" class="kai-val">${settings.thinkMin}s - ${settings.thinkMax}s</span>
                        </div>
                        <div class="kai-dual-slider">
                            <div class="kai-slider-track"></div>
                            <div id="kai-fill-think" class="kai-slider-fill"></div>
                            <input id="kai-think-min" type="range" min="1" max="25" step="1" value="${settings.thinkMin}">
                            <input id="kai-think-max" type="range" min="1" max="25" step="1" value="${settings.thinkMax}">
                        </div>
                    </div>

                    <!-- WPM Dual Slider -->
                    <div class="kai-row">
                        <div class="kai-label-row">
                            <span>Typing Speed</span>
                            <span id="kai-val-wpm" class="kai-val">${settings.wpmMin} - ${settings.wpmMax} WPM</span>
                        </div>
                        <div class="kai-dual-slider">
                            <div class="kai-slider-track"></div>
                            <div id="kai-fill-wpm" class="kai-slider-fill"></div>
                            <input id="kai-wpm-min" type="range" min="20" max="200" step="1" value="${settings.wpmMin}">
                            <input id="kai-wpm-max" type="range" min="20" max="200" step="1" value="${settings.wpmMax}">
                        </div>
                    </div>

                    <!-- Target Score Dual Slider -->
                    <div class="kai-row">
                        <div class="kai-label-row">
                            <span>Target Score</span>
                            <span id="kai-val-score" class="kai-val">${settings.scoreMin} - ${settings.scoreMax} pts</span>
                        </div>
                        <div class="kai-dual-slider">
                            <div class="kai-slider-track"></div>
                            <div id="kai-fill-score" class="kai-slider-fill"></div>
                            <input id="kai-score-min" type="range" min="10" max="100" step="5" value="${settings.scoreMin}">
                            <input id="kai-score-max" type="range" min="10" max="100" step="5" value="${settings.scoreMax}">
                        </div>
                    </div>

                    <!-- Thinking Level Slider -->
                    <div class="kai-row">
                        <div class="kai-label-row">
                            <span>Thinking Level</span>
                            <span id="kai-val-level" class="kai-val">${activeLvl.label}</span>
                        </div>
                        <input id="kai-level-slider" class="kai-single-slider" type="range" min="0" max="2" step="1" value="${settings.thinkingLevel}">
                        <div class="kai-ticks">
                            <span>LOW</span>
                            <span>MED</span>
                            <span>HIGH</span>
                        </div>
                    </div>

                    <!-- Gemini API Key -->
                    <div class="kai-row">
                        <div class="kai-label-row">
                            <span>Gemini API Key</span>
                            <span id="kai-key-badge" class="kai-key-badge ${apiKey ? 'ok' : 'missing'}">${apiKey ? 'SAVED' : 'MISSING'}</span>
                        </div>
                        <div class="kai-input-group">
                            <input id="kai-api-key" class="kai-input" type="password" placeholder="AIzaSy..." autocomplete="off" spellcheck="false">
                            <button id="kai-api-eye" class="kai-eye-btn" type="button" title="Show API Key" aria-label="Show API Key">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                            </button>
                        </div>
                        <div class="kai-hint">
                            Get a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio</a>
                        </div>
                    </div>

                    <!-- Reset Settings -->
                    <div class="kai-row" style="margin-top:4px;">
                        <button id="kai-reset-settings" class="kai-btn danger">RESET SETTINGS</button>
                    </div>
                </div>

                <!-- GHOST PANEL -->
                <div id="kai-panel-ghost" class="kai-panel">
                    <div class="kai-row" style="color:#94a3b8; line-height:1.45;">
                        Ghost Mode completely hides this overlay and persists across page reloads.
                    </div>
                    <div class="kai-row">
                        <div class="kai-label-row">
                            <span>Toggle Keybind</span>
                            <span id="kai-val-keybind" class="kai-val"></span>
                        </div>
                        <button id="kai-bind-btn" class="kai-btn">REBIND KEY</button>
                    </div>
                    <div class="kai-row">
                        <button id="kai-ghost-now" class="kai-btn danger">ACTIVATE GHOST MODE</button>
                    </div>
                </div>
            </div>
            </div>
            </div>
        `;

        hud.querySelector('#kai-api-key').value = apiKey;
        hud.querySelector('#kai-val-keybind').textContent = settings.ghostKeybind;

        document.body.appendChild(hud);
        bindUIEvents(hud);
        updateSliderVisuals();
    }

    function bindUIEvents(hud) {
        // Tab switching
        hud.querySelectorAll('.kai-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                hud.querySelectorAll('.kai-tab').forEach(t => t.classList.remove('active'));
                hud.querySelectorAll('.kai-panel').forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                hud.querySelector(`#kai-panel-${tab.dataset.tab}`).classList.add('active');
            });
        });

        // Collapse / Expand Dropdown Triangle
        const collapseBtn = hud.querySelector('#kai-collapse-btn');
        collapseBtn.addEventListener('click', () => {
            settings.collapsed = !settings.collapsed;
            hud.classList.toggle('collapsed', settings.collapsed);
            collapseBtn.setAttribute('aria-expanded', String(!settings.collapsed));
            saveSettings();
        });

        // Power Toggle
        const powerBtn = hud.querySelector('#kai-toggle-bot');
        powerBtn.addEventListener('click', () => {
            settings.enabled = !settings.enabled;
            powerBtn.textContent = settings.enabled ? 'ON' : 'OFF';
            powerBtn.classList.toggle('active', settings.enabled);
            saveSettings();
            if (!settings.enabled) {
                runtime.processingPrompt = null;
                setStatus('PAUSED');
            } else {
                setStatus('IDLE');
            }
        });

        // Dual Slider: Thinking Time
        const tMin = hud.querySelector('#kai-think-min');
        const tMax = hud.querySelector('#kai-think-max');
        const syncThink = (e) => {
            let v1 = parseInt(tMin.value, 10);
            let v2 = parseInt(tMax.value, 10);
            if (v1 > v2) {
                if (e.target === tMin) { v1 = v2; tMin.value = v1; }
                else { v2 = v1; tMax.value = v2; }
            }
            settings.thinkMin = v1;
            settings.thinkMax = v2;
            hud.querySelector('#kai-val-think').textContent = `${v1}s - ${v2}s`;
            updateSliderVisuals();
            saveSettings();
        };
        tMin.addEventListener('input', syncThink);
        tMax.addEventListener('input', syncThink);

        // Dual Slider: WPM
        const wMin = hud.querySelector('#kai-wpm-min');
        const wMax = hud.querySelector('#kai-wpm-max');
        const syncWpm = (e) => {
            let v1 = parseInt(wMin.value, 10);
            let v2 = parseInt(wMax.value, 10);
            if (v1 > v2) {
                if (e.target === wMin) { v1 = v2; wMin.value = v1; }
                else { v2 = v1; wMax.value = v2; }
            }
            settings.wpmMin = v1;
            settings.wpmMax = v2;
            hud.querySelector('#kai-val-wpm').textContent = `${v1} - ${v2} WPM`;
            updateSliderVisuals();
            saveSettings();
        };
        wMin.addEventListener('input', syncWpm);
        wMax.addEventListener('input', syncWpm);

        // Dual Slider: Target Score
        const sMin = hud.querySelector('#kai-score-min');
        const sMax = hud.querySelector('#kai-score-max');
        const syncScore = (e) => {
            let v1 = parseInt(sMin.value, 10);
            let v2 = parseInt(sMax.value, 10);
            if (v1 > v2) {
                if (e.target === sMin) { v1 = v2; sMin.value = v1; }
                else { v2 = v1; sMax.value = v2; }
            }
            settings.scoreMin = v1;
            settings.scoreMax = v2;
            hud.querySelector('#kai-val-score').textContent = `${v1} - ${v2} pts`;
            updateSliderVisuals();
            saveSettings();
        };
        sMin.addEventListener('input', syncScore);
        sMax.addEventListener('input', syncScore);

        // Thinking Level Slider
        const lvlSlider = hud.querySelector('#kai-level-slider');
        lvlSlider.addEventListener('input', () => {
            const idx = parseInt(lvlSlider.value, 10);
            settings.thinkingLevel = idx;
            runtime.preferredModel = null;
            const keys = ['low', 'medium', 'high'];
            const info = MODEL_MAP[keys[idx]];
            hud.querySelector('#kai-val-level').textContent = info.label;
            hud.querySelector('#kai-st-model').textContent = info.model;
            saveSettings();
        });

        // API Key & Eye Toggle
        const apiInput = hud.querySelector('#kai-api-key');
        const apiEye = hud.querySelector('#kai-api-eye');
        const keyBadge = hud.querySelector('#kai-key-badge');
        const eyeOpenSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
        const eyeOffSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

        apiInput.addEventListener('input', () => {
            saveApiKey(apiInput.value);
            keyBadge.textContent = apiKey ? 'SAVED' : 'MISSING';
            keyBadge.className = `kai-key-badge ${apiKey ? 'ok' : 'missing'}`;
        });

        apiEye.addEventListener('click', () => {
            const showing = apiInput.type === 'text';
            apiInput.type = showing ? 'password' : 'text';
            apiEye.innerHTML = showing ? eyeOpenSvg : eyeOffSvg;
            apiEye.classList.toggle('visible', !showing);
            apiEye.title = showing ? 'Show API Key' : 'Hide API Key';
            apiEye.setAttribute('aria-label', apiEye.title);
        });

        // Keybind Rebind
        const bindBtn = hud.querySelector('#kai-bind-btn');
        bindBtn.addEventListener('click', () => {
            isListeningForKeybind = true;
            bindBtn.textContent = 'PRESS ANY KEY...';
        });

        // Reset Settings (keeps API key & Ghost Mode keybind)
        hud.querySelector('#kai-reset-settings').addEventListener('click', () => {
            const keptKeybind = settings.ghostKeybind;
            settings = { ...DEFAULT_SETTINGS, ghostKeybind: keptKeybind };
            runtime.preferredModel = null;
            saveSettings();

            tMin.value = settings.thinkMin;
            tMax.value = settings.thinkMax;
            hud.querySelector('#kai-val-think').textContent = `${settings.thinkMin}s - ${settings.thinkMax}s`;

            wMin.value = settings.wpmMin;
            wMax.value = settings.wpmMax;
            hud.querySelector('#kai-val-wpm').textContent = `${settings.wpmMin} - ${settings.wpmMax} WPM`;

            sMin.value = settings.scoreMin;
            sMax.value = settings.scoreMax;
            hud.querySelector('#kai-val-score').textContent = `${settings.scoreMin} - ${settings.scoreMax} pts`;

            lvlSlider.value = settings.thinkingLevel;
            const info = MODEL_MAP.medium;
            hud.querySelector('#kai-val-level').textContent = info.label;
            hud.querySelector('#kai-st-model').textContent = info.model;

            powerBtn.textContent = settings.enabled ? 'ON' : 'OFF';
            powerBtn.classList.toggle('active', settings.enabled);
            hud.classList.toggle('collapsed', settings.collapsed);
            collapseBtn.setAttribute('aria-expanded', String(!settings.collapsed));
            setStatus(settings.enabled ? 'IDLE' : 'PAUSED');
            updateSliderVisuals();
        });

        // Immediate Ghost Mode Button
        hud.querySelector('#kai-ghost-now').addEventListener('click', () => {
            toggleGhostMode(true);
        });

        // Global Keydown for Ghost Mode & Rebinding (capture phase so page scroll/actions are cancelled)
        window.addEventListener('keydown', (e) => {
            if (isListeningForKeybind) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                settings.ghostKeybind = e.code;
                isListeningForKeybind = false;
                bindBtn.textContent = 'REBIND KEY';
                hud.querySelector('#kai-val-keybind').textContent = e.code;
                saveSettings();
                return;
            }

            // Ignore keybind if user is actively typing in an input field
            const tag = document.activeElement?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;

            if (e.code === settings.ghostKeybind) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                toggleGhostMode();
            }
        }, true);
    }

    function updateSliderVisuals() {
        const fillThink = document.querySelector('#kai-fill-think');
        const fillWpm = document.querySelector('#kai-fill-wpm');
        const fillScore = document.querySelector('#kai-fill-score');
        if (!fillThink || !fillWpm) return;

        const tLeft = ((settings.thinkMin - 1) / (25 - 1)) * 100;
        const tRight = ((settings.thinkMax - 1) / (25 - 1)) * 100;
        fillThink.style.left = `${tLeft}%`;
        fillThink.style.width = `${tRight - tLeft}%`;

        const wLeft = ((settings.wpmMin - 20) / (200 - 20)) * 100;
        const wRight = ((settings.wpmMax - 20) / (200 - 20)) * 100;
        fillWpm.style.left = `${wLeft}%`;
        fillWpm.style.width = `${wRight - wLeft}%`;

        if (fillScore) {
            const sLeft = ((settings.scoreMin - 10) / (100 - 10)) * 100;
            const sRight = ((settings.scoreMax - 10) / (100 - 10)) * 100;
            fillScore.style.left = `${sLeft}%`;
            fillScore.style.width = `${sRight - sLeft}%`;
        }
    }

    function toggleGhostMode(forceState) {
        isGhostMode = typeof forceState === 'boolean' ? forceState : !isGhostMode;
        if (!gmSet(STORAGE_KEY_GHOST, isGhostMode)) {
            localStorage.setItem(STORAGE_KEY_GHOST, String(isGhostMode));
        }
        const hud = document.querySelector('#krillion-ai-hud');
        if (hud) hud.classList.toggle('ghost-hidden', isGhostMode);
    }

    function updateSiteBadge() {
        const site = detectSite();
        runtime.detectedSite = site;
        const elSite = document.querySelector('#kai-st-site');
        if (elSite) {
            elSite.innerHTML = `<span class="kai-site-badge ${site.type}">${site.name}</span>`;
        }
        const elHeaderBadge = document.querySelector('#kai-header-site-badge');
        if (elHeaderBadge) {
            elHeaderBadge.textContent = site.badge;
            elHeaderBadge.className = `kai-site-badge ${site.type}`;
        }
    }

    function setStatus(stateText, extra = {}) {
        runtime.state = stateText;
        updateSiteBadge();
        const elState = document.querySelector('#kai-st-state');
        if (elState) elState.textContent = stateText;

        if (extra.wait !== undefined) {
            const el = document.querySelector('#kai-st-wait');
            if (el) el.textContent = extra.wait;
        }
        if (extra.wpm !== undefined) {
            const el = document.querySelector('#kai-st-wpm');
            if (el) el.textContent = extra.wpm;
        }
        if (extra.answer !== undefined) {
            const el = document.querySelector('#kai-st-answer');
            if (el) el.textContent = extra.answer;
        }
    }

    // =========================================================================
    // 5. DOM DISCOVERY (With Configurable Selectors + Smart Fallbacks)
    // =========================================================================
    function extractPromptFromContainer(container) {
        if (!container) return null;

        // 1. In KrillionClone and modern Krillion, the question text is rendered inside an <h1> tag
        const h1 = container.querySelector('h1');
        if (h1 && h1.offsetParent !== null && h1.textContent.trim()) {
            const h1Text = h1.textContent.trim();
            if (!/^(?:THE DAILY DIVE|ENDLESS TRENCH|LKRILLION|KRILLION)/i.test(h1Text)) {
                return h1Text;
            }
        }

        // 2. Filtered fallback text search (ignoring prompt counters, rarity instructions, countdowns, and categories)
        const lines = Array.from(container.querySelectorAll('div, p, h1, h2, h3, span'))
            .map(n => n.textContent.trim())
            .filter(txt =>
                txt.length > 5 &&
                !/^PROMPT\s+\d+\s+OF\s+\d+$/i.test(txt) &&
                !/rarer answers sink deeper/i.test(txt) &&
                !/descending\s*·\s*the clock starts in/i.test(txt) &&
                !/^(?:Cinema & Film|Music & Audio|Sports & Athletics|Animals & Wildlife|Video Games & Tech|History & Mythology|Food, Drink & Culture|Geography & Landmarks|Pop Culture & Fandom|Science & Astronomy)$/i.test(txt)
            );
        if (lines.length > 0) {
            return lines.sort((a, b) => b.length - a.length)[0];
        }
        return null;
    }

    function findActivePrompt() {
        // 1. Check explicit promptText selector first
        if (SELECTORS.promptText) {
            const el = document.querySelector(SELECTORS.promptText);
            if (el && el.offsetParent !== null && el.textContent.trim()) {
                return el.textContent.trim();
            }
        }

        // 2. Check explicit promptContainer selector
        if (SELECTORS.promptContainer) {
            const container = document.querySelector(SELECTORS.promptContainer);
            if (container && container.offsetParent !== null) {
                const extracted = extractPromptFromContainer(container);
                if (extracted) return extracted;
            }
        }

        // 3. Check explicit roundIndicator selector
        if (SELECTORS.roundIndicator) {
            const indicator = document.querySelector(SELECTORS.roundIndicator);
            if (indicator && indicator.offsetParent !== null) {
                const extracted = extractPromptFromContainer(indicator.parentElement) ||
                    extractPromptFromContainer(indicator.parentElement?.parentElement);
                if (extracted) return extracted;
            }
        }

        // 4. Fallback: locate the element containing "PROMPT X OF Y" and grab its sibling/child question
        const allElements = document.querySelectorAll('div, p, h1, h2, h3, span');
        for (const el of allElements) {
            if (el.children.length === 0 && /^PROMPT\s+\d+\s+OF\s+\d+$/i.test(el.textContent.trim())) {
                const extracted = extractPromptFromContainer(el.parentElement) ||
                    extractPromptFromContainer(el.parentElement?.parentElement);
                if (extracted) return extracted;
            }
        }
        return null;
    }

    function findAnswerInput() {
        const input = document.querySelector(SELECTORS.answerInput);
        return (input && input.offsetParent !== null && !input.disabled) ? input : null;
    }

    function findDiveButton() {
        if (SELECTORS.submitButton) {
            const btn = document.querySelector(SELECTORS.submitButton);
            if (btn && btn.offsetParent !== null && !btn.disabled) return btn;
        }
        const buttons = document.querySelectorAll('button');
        for (const btn of buttons) {
            if (btn.offsetParent !== null && !btn.disabled && /^DIVE$/i.test(btn.textContent.trim())) {
                return btn;
            }
        }
        return null;
    }

    function findDescendButton() {
        const buttons = document.querySelectorAll('button');
        for (const btn of buttons) {
            if (btn.offsetParent !== null && !btn.disabled && /^(?:DESCEND|SURFACE)\b/i.test(btn.textContent.trim())) {
                return btn;
            }
        }
        return null;
    }

    function isDiveCompleteScreen() {
        if (findAnswerInput()) return false;
        return (
            hasVisibleFeedback(/(?:DIVE|UNLIMITED).*(?:COMPLETE|COMPLETED)/i) ||
            hasVisibleFeedback(/BETTER THAN\s+\d+%\s+OF/i) ||
            hasVisibleFeedback(/DIVE LOG/i) ||
            (hasVisibleFeedback(/COMPLETED/i) && hasVisibleFeedback(/PTS|POINTS/i))
        );
    }

    function hasVisibleFeedback(regex) {
        const nodes = document.querySelectorAll('div, p, span');
        for (const el of nodes) {
            if (el.children.length === 0 && el.offsetParent !== null && regex.test(el.textContent.trim())) {
                return true;
            }
        }
        return false;
    }

    function hasSubmitConfirmation() {
        return hasVisibleFeedback(/submit again to confirm/i);
    }

    function hasRejectedFeedback() {
        return hasVisibleFeedback(/no echo\.\s*try again/i);
    }

    function getCurrentRoundNumber() {
        const nodes = document.querySelectorAll('div, p, span');
        for (const el of nodes) {
            if (el.children.length === 0 && el.offsetParent !== null) {
                const m = el.textContent.trim().match(/^PROMPT\s+(\d+)\s+OF\s+\d+$/i);
                if (m) return parseInt(m[1], 10);
            }
        }
        return null;
    }

    function readScoreSnapshot() {
        const hud = document.getElementById('krillion-ai-hud');
        let depth = null;
        let score = null;

        // 1. Check for labeled DEPTH and SCORE blocks (both clone & real site)
        const labeledBlocks = document.querySelectorAll('div, section, header');
        for (const block of labeledBlocks) {
            if (hud && hud.contains(block)) continue;
            if (block.offsetParent === null) continue;

            const rect = block.getBoundingClientRect();
            if (rect.top > 160) continue; // Top HUD bar only

            const text = block.textContent.trim();

            // Check combined "DEPTH / SCORE" block (used in Unlimited mode on Clone)
            // Example: "DEPTH / SCORE\n-1,000m · 250" or "0m · 0"
            if (/DEPTH\s*\/\s*SCORE/i.test(text)) {
                const combinedMatch = text.match(/-?(\d+(?:,\d+)*)\s*m\s*[·•\/-]\s*(\d+(?:,\d+)*)/i);
                if (combinedMatch) {
                    if (depth === null) depth = parseInt(combinedMatch[1].replace(/,/g, ''), 10);
                    if (score === null) score = parseInt(combinedMatch[2].replace(/,/g, ''), 10);
                }
            }

            // Check individual DEPTH label
            if (depth === null && /^DEPTH$/i.test(text)) {
                const sibling = block.nextElementSibling;
                if (sibling) {
                    const m = sibling.textContent.trim().match(/^-?(\d+(?:,\d+)*)\s*m$/i);
                    if (m) depth = parseInt(m[1].replace(/,/g, ''), 10);
                }
            }

            // Check individual SCORE label
            if (score === null && /^SCORE$/i.test(text)) {
                const sibling = block.nextElementSibling;
                if (sibling) {
                    const m = sibling.textContent.trim().match(/^(\d+(?:,\d+)*)/);
                    if (m) score = parseInt(m[1].replace(/,/g, ''), 10);
                }
            }
        }

        // 2. Generic fallback: inspect top HUD bar nodes
        if (depth === null || score === null) {
            const nodes = document.querySelectorAll('div, p, span');
            for (const el of nodes) {
                if (hud && hud.contains(el)) continue;
                if (el.children.length !== 0 || el.offsetParent === null) continue;
                const rect = el.getBoundingClientRect();
                if (rect.top > 160) continue; // Top HUD bar only
                const txt = el.textContent.trim();
                const depthMatch = txt.match(/^-?(\d+(?:,\d+)*)\s*m$/i);
                if (depthMatch && depth === null) {
                    depth = parseInt(depthMatch[1].replace(/,/g, ''), 10);
                    continue;
                }
                const scoreMatch = txt.match(/^\d+(?:,\d+)*$/);
                if (scoreMatch && score === null) {
                    score = parseInt(txt.replace(/,/g, ''), 10);
                }
            }
        }
        return { depth, score };
    }

    function finalizePendingRoundScore() {
        if (!runtime.pendingRound) return;
        const snap = readScoreSnapshot();
        const p = runtime.pendingRound;
        const points = (snap.score !== null && p.startScore !== null) ? Math.max(0, snap.score - p.startScore) : null;
        const depth = (snap.depth !== null && p.startDepth !== null) ? Math.max(0, snap.depth - p.startDepth) : null;
        runtime.gameHistory.push({
            prompt: p.prompt,
            answer: p.answer,
            points,
            depth,
        });
        runtime.pendingRound = null;
    }

    // =========================================================================
    // 5. GEMINI API INTEGRATION
    // =========================================================================
    function describeTier(pts) {
        let best = SCORE_TIERS[0];
        for (const t of SCORE_TIERS) {
            if (Math.abs(t.pts - pts) <= Math.abs(best.pts - pts)) best = t;
        }
        return best;
    }

    function pickTargetTier(minPts, maxPts) {
        const matching = SCORE_TIERS.filter(t => t.pts >= minPts && t.pts <= maxPts);
        if (matching.length > 0) {
            return matching[Math.floor(Math.random() * matching.length)];
        }
        return describeTier((minPts + maxPts) / 2);
    }

    function getAdjustedTargetRange(wrongCount = 0) {
        const penalty = Math.max(0, wrongCount) * 20;
        const min = Math.max(10, settings.scoreMin - penalty);
        const max = Math.max(min, Math.max(10, settings.scoreMax - penalty));
        return { min, max };
    }

    function callGeminiModel(promptQuestion, model, thinkingLevel, rejectedAnswers = [], targetTier = null, targetRange = null) {
        return new Promise((resolve, reject) => {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

            const site = detectSite();
            const gameName = site.type === 'clone' ? 'LKrillion' : 'Krillion';
            const tierRubric = SCORE_TIERS.map(t => {
                const tierName = (t.pts === 100 && site.type === 'clone') ? 'One in a LKrillion' : t.name;
                return `- ${tierName} (${t.pts} pts): ${t.desc}`;
            }).join('\n');
            const systemInstruction = [
                `You are playing ${gameName}, an international word trivia game with 6 rarity tiers:`,
                tierRubric,
                'CRITICAL ANTI-CLICHE RULE: Avoid the Too Clever (15 pts) trap! When asked for obscure answers, do NOT pick the first 2-3 clever trivia cliches that immediately come to mind (e.g. Bhutan, Djibouti, Capybara, Platypus, Axolotl, Vantablack, Andorra)—other players and AIs pick those and only get 15 pts.',
                'STRICT FACTUAL ACCURACY RULE: NEVER invent, blend, or fabricate plausible-sounding scientific/Latin names or fake words, and NEVER pick an entity from the wrong category or biological kingdom (e.g., algae/plants when asked for an animal, or chemistry terms when asked for food). Every answer MUST be a real, documented entity you are 100% certain exists and strictly satisfies every constraint in the prompt.',
                'Think globally across every culture, language, country, religion, mythology, history, cuisine, and niche domain worldwide.',
                'Output ONLY the answer itself—no punctuation, no quotes, no explanations, no extra words.'
            ].join('\n');

            const wrongCount = rejectedAnswers.length;
            const effectiveRange = targetRange || getAdjustedTargetRange(wrongCount);
            const parts = [];
            if (targetTier) {
                const penaltyNote = wrongCount > 0
                    ? ` (adjusted down by ${wrongCount * 20} pts after ${wrongCount} wrong answer${wrongCount === 1 ? '' : 's'} from ${settings.scoreMin}-${settings.scoreMax} pts)`
                    : '';
                parts.push(`TARGET TIER FOR THIS ROUND: ${targetTier.name} (${targetTier.pts} pts) — ${targetTier.desc}. Aim specifically for this rarity level (target range: ${effectiveRange.min}-${effectiveRange.max} pts${penaltyNote}).`);
            }
            if (runtime.gameHistory.length > 0) {
                const histLines = runtime.gameHistory.map((h, idx) => {
                    let scoreNote = 'score unknown';
                    if (h.points !== null) {
                        const tier = describeTier(h.points);
                        const depthStr = h.depth !== null ? ` / +${h.depth}m` : '';
                        const hint = h.points === 15
                            ? ' — fell into the Too Clever cliche trap, go WAY more obscure!'
                            : (h.points < settings.scoreMin ? ` — below target (${settings.scoreMin}+ pts), dig much deeper!` : '');
                        scoreNote = `${h.points} pts [${tier.name}]${depthStr}${hint}`;
                    }
                    return `${idx + 1}. Prompt: '${h.prompt}' -> Answer: '${h.answer}' (${scoreNote})`;
                });
                parts.push(`Previous rounds in this dive:\n${histLines.join('\n')}`);
            }
            parts.push(`Current Prompt: ${promptQuestion}`);
            if (rejectedAnswers.length > 0) {
                const lastRejected = rejectedAnswers[rejectedAnswers.length - 1];
                parts.push(
                    `Wrong answers so far on this question: ${rejectedAnswers.length}. That answer ("${lastRejected}") was not accepted—step down in obscurity to match the lowered target (${effectiveRange.min}-${effectiveRange.max} pts) and pick a more established, well-known valid answer.\n` +
                    `Guessed answers already tried for this question (NEVER repeat any of these): ${rejectedAnswers.join(', ')}`
                );
            }
            const userText = parts.join('\n\n');

            const payload = {
                systemInstruction: {
                    parts: [{ text: systemInstruction }]
                },
                contents: [{
                    role: 'user',
                    parts: [{ text: userText }]
                }],
                generationConfig: {
                    maxOutputTokens: 1024,
                    responseMimeType: 'application/json',
                    responseSchema: {
                        type: 'OBJECT',
                        properties: {
                            answer: { type: 'STRING' },
                        },
                        required: ['answer'],
                    },
                    thinkingConfig: {
                        thinkingLevel
                    }
                }
            };

            GM_xmlhttpRequest({
                method: 'POST',
                url,
                timeout: 7000,
                headers: { 'Content-Type': 'application/json' },
                data: JSON.stringify(payload),
                onload: (res) => {
                    try {
                        const data = JSON.parse(res.responseText);
                        if (data.error) {
                            const msg = data.error.message || `API Error (${res.status})`;
                            const err = new Error(msg);
                            const isAuthError = res.status === 401 || /api key not valid|api_key_invalid/i.test(msg);
                            err.retryable = !isAuthError;
                            console.error(`[Krillion AI] ${model} error:`, data.error);
                            reject(err);
                            return;
                        }
                        const rawText = data?.candidates?.[0]?.content?.parts
                            ?.filter(p => !p.thought && p.text)
                            ?.map(p => p.text)
                            ?.join('')
                            ?.trim();

                        if (!rawText) {
                            const err = new Error('Empty response from Gemini');
                            err.retryable = true;
                            reject(err);
                            return;
                        }

                        let extracted = rawText;
                        try {
                            const parsed = JSON.parse(rawText);
                            if (parsed && typeof parsed.answer === 'string' && parsed.answer.trim()) {
                                extracted = parsed.answer;
                            }
                        } catch { /* fallback to plain text cleanup */ }

                        const cleaned = extracted
                            .replace(/^[*\s\->]+/, '')
                            .replace(/^["'`]+|["'`.]+$/g, '')
                            .split('\n')[0]
                            .trim();
                        if (!cleaned) {
                            const err = new Error('Empty parsed answer from Gemini');
                            err.retryable = true;
                            reject(err);
                            return;
                        }
                        resolve(cleaned);
                    } catch (err) {
                        console.error('[Krillion AI] Parse error:', err, res.responseText);
                        err.retryable = true;
                        reject(err);
                    }
                },
                ontimeout: () => {
                    const err = new Error('Gemini request timed out (7s)');
                    err.retryable = true;
                    reject(err);
                },
                onabort: () => reject(new Error('Gemini request aborted')),
                onerror: (err) => {
                    console.error('[Krillion AI] Network error:', err);
                    reject(new Error('Network error contacting Gemini'));
                },
            });
        });
    }

    async function askGemini(promptQuestion, rejectedAnswers = [], targetTier = null, targetRange = null) {
        if (!apiKey) throw new Error('Missing Gemini API Key');

        const levels = ['low', 'medium', 'high'];
        const primary = runtime.preferredModel || MODEL_MAP[levels[settings.thinkingLevel]] || MODEL_MAP.medium;
        const fallbackPool = runtime.availableFallbackModels || FALLBACK_MODELS;
        const candidates = [primary, ...fallbackPool.filter(f => f.model !== primary.model)];

        let lastErr;
        for (const candidate of candidates) {
            const elModel = document.querySelector('#kai-st-model');
            if (elModel) elModel.textContent = `${candidate.model} (${candidate.thinkingLevel})`;
            try {
                const res = await callGeminiModel(promptQuestion, candidate.model, candidate.thinkingLevel, rejectedAnswers, targetTier, targetRange);
                runtime.preferredModel = candidate;
                return res;
            } catch (err) {
                lastErr = err;
                if (!err.retryable) throw err;
                setStatus(`RETRYING (${candidate.model})...`);
            }
        }
        throw lastErr;
    }

    // =========================================================================
    // 6. HUMANIZED WPM TYPING & SUBMISSION
    // =========================================================================
    function setNativeInputValue(input, value) {
        const proto = input.tagName === 'TEXTAREA'
            ? window.HTMLTextAreaElement.prototype
            : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(input, value);
        else input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    async function typeAnswerHumanized(input, text, wpm) {
        input.focus();
        setNativeInputValue(input, '');

        // Standard WPM formula: 1 word = 5 characters -> chars per min = wpm * 5
        const baseDelayMs = 60000 / (wpm * 5);

        for (let i = 0; i < text.length; i++) {
            // Abort if round changed or bot turned off
            if (!settings.enabled || !document.body.contains(input)) return false;

            const char = text[i];
            input.dispatchEvent(new KeyboardEvent('keydown', { key: char, bubbles: true }));
            setNativeInputValue(input, text.slice(0, i + 1));
            input.dispatchEvent(new KeyboardEvent('keyup', { key: char, bubbles: true }));

            // Add +-25% natural keystroke variance
            const jitter = baseDelayMs * (0.75 + Math.random() * 0.5);
            await sleep(jitter);
        }
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    function submitAnswer(input) {
        const diveBtn = findDiveButton();
        if (diveBtn) {
            diveBtn.click();
        } else {
            input.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'Enter',
                code: 'Enter',
                keyCode: 13,
                which: 13,
                bubbles: true
            }));
        }
    }

    function sleep(ms) {
        return new Promise(r => setTimeout(r, Math.max(0, ms)));
    }

    function randomBetween(min, max) {
        return min + Math.random() * (max - min);
    }

    // =========================================================================
    // 7. MAIN GAME LOOP WATCHER
    // =========================================================================
    async function handleRound(promptText) {
        const token = ++runtime.roundToken;
        runtime.isHandling = true;
        runtime.processingPrompt = promptText;

        const isStale = () => (
            token !== runtime.roundToken ||
            !settings.enabled ||
            !!findDescendButton() ||
            isDiveCompleteScreen() ||
            findActivePrompt() !== promptText
        );

        try {
            // Reset history at round 1, otherwise record the previous round's score delta
            const roundNum = getCurrentRoundNumber();
            if (roundNum === 1) {
                runtime.gameHistory = [];
                runtime.pendingRound = null;
            } else {
                finalizePendingRoundScore();
            }

            const startSnap = readScoreSnapshot();

            // Roll round parameters
            const targetThinkSec = randomBetween(settings.thinkMin, settings.thinkMax);
            const roundWpm = Math.round(randomBetween(settings.wpmMin, settings.wpmMax));
            const targetTier = pickTargetTier(settings.scoreMin, settings.scoreMax);

            setStatus('REQUESTING GEMINI...', {
                wait: `${targetThinkSec.toFixed(1)}s`,
                wpm: `${roundWpm} WPM`,
                answer: '...'
            });

            const tStart = performance.now();
            let answer;
            try {
                answer = await askGemini(promptText, [], targetTier);
            } catch (err) {
                if (!isStale()) setStatus(`ERR: ${err.message.slice(0, 90)}`);
                return;
            }
            if (isStale()) return;
            const genElapsedSec = (performance.now() - tStart) / 1000;

            // Wait remaining time: targetThinkSec - generationTime
            const remainingMs = Math.max(0, (targetThinkSec - genElapsedSec) * 1000);
            if (remainingMs > 0) {
                const endAt = performance.now() + remainingMs;
                setStatus(`WAITING THINK TIME (${(remainingMs / 1000).toFixed(1)}s)`, { answer });
                while (performance.now() < endAt) {
                    if (isStale()) return;
                    await sleep(100);
                    if (isStale()) return;
                    const left = Math.max(0, (endAt - performance.now()) / 1000).toFixed(1);
                    setStatus(`WAITING THINK TIME (${left}s)`);
                }
            } else {
                setStatus('ANSWER RECEIVED', { answer });
            }

            // Wait for the answer input to become active if it appears after the prompt
            let input = findAnswerInput();
            if (!input) {
                setStatus('WAITING FOR INPUT...');
                while (!input) {
                    if (isStale()) return;
                    await sleep(100);
                    input = findAnswerInput();
                }
            }
            if (isStale()) return;

            const rejectedAnswers = [];
            let currentAnswer = answer;

            setStatus(`TYPING (${roundWpm} WPM)...`);
            const typedOk = await typeAnswerHumanized(input, currentAnswer, roundWpm);
            if (!typedOk || isStale()) return;

            await sleep(randomBetween(120, 280));
            if (isStale()) return;
            runtime.pendingRound = {
                prompt: promptText,
                answer: currentAnswer,
                startScore: startSnap.score,
                startDepth: startSnap.depth,
            };
            submitAnswer(input);
            setStatus('SUBMITTED');

            // Watch for autocorrect confirmation or rejected-answer feedback on the same prompt
            let lastActionAt = performance.now();
            let handledConfirm = false;
            while (!isStale()) {
                await sleep(200);
                if (isStale()) return;

                const activeInput = findAnswerInput();
                if (!activeInput) continue;

                if (!handledConfirm && hasSubmitConfirmation()) {
                    handledConfirm = true;
                    setStatus('CONFIRMING FIX...');
                    await sleep(randomBetween(350, 700));
                    if (isStale()) return;
                    submitAnswer(activeInput);
                    setStatus('SUBMITTED');
                    lastActionAt = performance.now();
                    continue;
                }

                if (hasRejectedFeedback()) {
                    const normalizedCur = currentAnswer ? currentAnswer.trim().toLowerCase() : '';
                    if (currentAnswer && !rejectedAnswers.some(a => a.toLowerCase() === normalizedCur)) {
                        rejectedAnswers.push(currentAnswer.trim());
                    }
                    setStatus(`REJECTED (${rejectedAnswers.length}) — RETRYING...`);
                    try {
                        const retryRange = getAdjustedTargetRange(rejectedAnswers.length);
                        const retryTier = pickTargetTier(retryRange.min, retryRange.max);
                        let nextAnswer = await askGemini(promptText, rejectedAnswers, retryTier, retryRange);
                        if (rejectedAnswers.some(a => a.toLowerCase() === nextAnswer.trim().toLowerCase())) {
                            const dupList = [...rejectedAnswers, nextAnswer.trim()];
                            const nextRange = getAdjustedTargetRange(dupList.length);
                            const nextTier = pickTargetTier(nextRange.min, nextRange.max);
                            nextAnswer = await askGemini(promptText, dupList, nextTier, nextRange);
                        }
                        currentAnswer = nextAnswer;
                    } catch (err) {
                        if (!isStale()) setStatus(`ERR: ${err.message.slice(0, 90)}`);
                        return;
                    }
                    if (isStale()) return;

                    const retryInput = findAnswerInput();
                    if (!retryInput) return;

                    setStatus(`TYPING (${roundWpm} WPM)...`, { answer: currentAnswer });
                    const retryOk = await typeAnswerHumanized(retryInput, currentAnswer, roundWpm);
                    if (!retryOk || isStale()) return;

                    await sleep(randomBetween(120, 240));
                    if (isStale()) return;
                    runtime.pendingRound = {
                        prompt: promptText,
                        answer: currentAnswer,
                        startScore: startSnap.score,
                        startDepth: startSnap.depth,
                    };
                    submitAnswer(retryInput);
                    setStatus('SUBMITTED');
                    handledConfirm = false;
                    lastActionAt = performance.now();
                    await sleep(300);
                    continue;
                }

                // Stop watching if 5s pass with no feedback
                if (performance.now() - lastActionAt > 5000) break;
            }
        } finally {
            if (runtime.roundToken === token) {
                runtime.isHandling = false;
            }
        }
    }

    function startObserverLoop() {
        setInterval(() => {
            if (document.body && !document.getElementById('krillion-ai-hud')) {
                injectStyles();
                createHUD();
            }

            updateSiteBadge();

            if (!settings.enabled) return;

            // Pause on the end-of-dive summary screen (e.g. "DIVE #128 COMPLETE")
            if (isDiveCompleteScreen()) {
                if (runtime.state !== 'DIVE COMPLETE') {
                    finalizePendingRoundScore();
                    runtime.roundToken++;
                    runtime.isHandling = false;
                    runtime.processingPrompt = null;
                    setStatus('DIVE COMPLETE');
                }
                return;
            }

            // Pause and cancel any stale round tasks while waiting for user to click DESCEND
            if (findDescendButton()) {
                if (runtime.state !== 'WAITING FOR DESCEND') {
                    finalizePendingRoundScore();
                    runtime.roundToken++;
                    runtime.isHandling = false;
                    runtime.processingPrompt = null;
                    setStatus('WAITING FOR DESCEND');
                }
                return;
            }

            const promptText = findActivePrompt();

            if (!promptText) {
                if (runtime.processingPrompt !== null || runtime.state !== 'IDLE') {
                    finalizePendingRoundScore();
                    runtime.roundToken++;
                    runtime.isHandling = false;
                    runtime.processingPrompt = null;
                    setStatus('IDLE');
                }
                return;
            }

            if (!runtime.isHandling && promptText !== runtime.processingPrompt) {
                handleRound(promptText);
            }
        }, 350);
    }

    /**
     * Fetches all models available to the API key that support :generateContent
     */
    function listGenerateContentModels(apiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;

      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET',
          url,
          timeout: 7000,
          onload: (res) => {
            try {
              if (res.status < 200 || res.status >= 300) {
                return reject(new Error(`HTTP ${res.status}: ${res.responseText}`));
              }

              const data = JSON.parse(res.responseText);
              const models = (data.models || [])
                .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
                .map((m) => ({
                  id: m.name.replace(/^models\//, ''),
                  name: m.name,
                  displayName: m.displayName,
                }));

              resolve(models);
            } catch (err) {
              reject(new Error(`Failed to parse models response: ${err.message}`));
            }
          },
          onerror: (err) => reject(new Error(`Network error: ${err?.error || 'Request failed'}`)),
          ontimeout: () => reject(new Error('Request timed out after 7000ms')),
        });
      });
    }

    const UNUSABLE_MODEL_PATTERN = /(tts|image|nano-banana|lyria|transcribe|robotics|computer-use|antigravity|deep-research|customtools)/i;

    /**
     * Filters FALLBACK_MODELS against models returned by listGenerateContentModels().
     */
    async function refreshAvailableFallbackModels(key) {
        if (!key) return;
        try {
            const list = await listGenerateContentModels(key);
            const usableIds = new Set(
                list
                    .map((m) => m.id)
                    .filter((id) => !UNUSABLE_MODEL_PATTERN.test(id))
            );
            const filtered = FALLBACK_MODELS.filter((f) => usableIds.has(f.model));
            if (filtered.length > 0) {
                runtime.availableFallbackModels = filtered;
                console.info(
                    `[Krillion AI] Active fallback models (${filtered.length}):`,
                    filtered.map((f) => f.model).join(', ')
                );
            }
        } catch (err) {
            console.warn('[Krillion AI] Could not refresh model list:', err.message);
        }
    }

    refreshAvailableFallbackModels(loadApiKey());

    // Bootstrap
    injectStyles();
    createHUD();
    const bootSite = detectSite();
    runtime.detectedSite = bootSite;
    console.log(`[Krillion AI] Booted on ${bootSite.name} (signature: ${bootSite.confidence})`);
    startObserverLoop();
})();
