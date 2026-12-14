class AudioBands {
    static LN10OVER10 = Math.LN10 / 10;

    static getBandPower(data, iLow, iHigh) {
        let power = 0;
        for (let i = iLow; i <= iHigh; i++) {
            power += Math.exp(data[i] * AudioBands.LN10OVER10);
        }
        return power;
    }

    static powerToDb(power) {
        return power > 0 ? 10 * Math.log10(power) : -90;
    }

    static normalizeDb(db, minDb, maxDb) {
        let n = (db - minDb) / (maxDb - minDb);
        return Math.max(0, Math.min(1, n));
    }

    static curve(x) {
        x = Math.max(0, x - 0.02);
        x = Math.log10(1 + 9 * x);
        return Math.pow(x, 2.4);
    }

    static processBand(data, iLow, iHigh, minDb, maxDb) {
        const power = this.getBandPower(data, iLow, iHigh);
        const db = this.powerToDb(power);
        const norm = this.normalizeDb(db, minDb, maxDb);
        const curved = this.curve(norm);
        const curveMax = this.curve(1);
        return curveMax > 0 ? curved / curveMax : 0;
    }

    static peakHoldUpdate({
        level,
        holdArray,
        timerArray,
        index,
        now,
        holdTime,
        releaseSpeed
    }) {
        if (level > holdArray[index]) {
            holdArray[index] = level;
            timerArray[index] = now;
        } else if (now - timerArray[index] > holdTime) {
            holdArray[index] = Math.max(
                level,
                holdArray[index] - releaseSpeed
            );
        }
    }
}

class TooltipManager {
    constructor() {
        this.tooltip = document.createElement('div');
        this.tooltip.classList.add('tooltip');
        document.body.appendChild(this.tooltip);

        this.activeElement = null;
        this.tooltipSize = { width: 0, height: 0 };

        this.updateTooltip = this.updateTooltip.bind(this);
        this.hideTooltip = this.hideTooltip.bind(this);
        this.tipObserver = new MutationObserver(() => {
            if (this.activeElement) {
                this.tooltip.textContent = this.activeElement.dataset.tip || "";
                this.tooltipSize = {
                    width: this.tooltip.offsetWidth,
                    height: this.tooltip.offsetHeight
                };
            }
        });

        this.init();
    }

    init() {
        document.addEventListener('mousemove', this.updateTooltip);
        document.addEventListener('mouseout', this.hideTooltip);
    }

    hideTooltip(event) {
        if (this.activeElement && !event.relatedTarget?.closest('[data-tip]')) {
            this.tooltip.style.visibility = 'hidden';
            this.tooltip.style.opacity = '0';
            this.activeElement = null;
        }
    }

    updateTooltip(event) {
        const target = event.target.closest('[data-tip]');
        if (!target || target.dataset.tip === '') {
            this.tooltip.style.visibility = 'hidden';
            this.tooltip.style.opacity = '0';
            this.tipObserver.disconnect();
            this.activeElement = null;
            return;
        }

        if (target !== this.activeElement) {
            this.tipObserver.disconnect();
            this.tipObserver.observe(target, {
                attributes: true,
                attributeFilter: ['data-tip']
            });
            this.activeElement = target;
            this.tooltip.innerHTML = target.dataset.tip;
            this.tooltipSize = {
                width: this.tooltip.offsetWidth,
                height: this.tooltip.offsetHeight
            };
        }

        const margin = 10;
        let top = event.pageY + 20;
        let left = event.pageX + 10;
        const tooltipHeight = this.tooltipSize.height;
        const tooltipWidth = this.tooltipSize.width;

        if (top + tooltipHeight + margin > window.scrollY + window.innerHeight) {
            top = event.pageY - tooltipHeight - margin;
        }

        if (left + tooltipWidth + margin > window.scrollX + window.innerWidth) {
            left = window.scrollX + window.innerWidth - tooltipWidth - margin;
        }

        this.tooltip.style.left = `${left}px`;
        this.tooltip.style.top = `${top}px`;
        this.tooltip.style.visibility = 'visible';
        this.tooltip.style.opacity = '1';
    }

    destroy() {
        document.removeEventListener('mousemove', this.updateTooltip);
        document.removeEventListener('mouseout', this.hideTooltip);
        this.tooltip.remove();
    }
}

class MovableWindow {
    constructor(win, controls = 3) {
        this.win = win;
        this.content = win.querySelector(".window-content");
        this.bar = win.querySelector(".window-topbar");
        this.onFocusCallback = null;

        if (!this.bar) return;

        this.dragging = false;
        this.offsetX = 0;
        this.offsetY = 0;
        this.dragStart = null;
        this.dragPosition = null;
        this.minimized = false;
        this.win.style.position = "absolute";
        this.bar.style.cursor = "grab";
        this.win.addEventListener("pointerdown", this.onFocus);

        this.resizable = Number(this.win.dataset.movable ?? 0);
        this.resizable = [0, 1, 2, 3].includes(this.resizable)
            ? this.resizable
            : 0;
        this.resizing = false;
        this.resizeMode = null;
        this.resizeStart = null;
        this.resizeHandles = [];

        this.minWidth = this.win.offsetWidth
            ? parseFloat(getComputedStyle(this.win).minWidth) || 150
            : 150;

        this.minHeight = parseFloat(getComputedStyle(this.win).minHeight) || 100;

        this.createResizeHandles();

        const title = this.bar.textContent.trim();
        this.bar.innerHTML = `
            <span class="window-title" data-tip="${title}">
                ${title}
            </span>
        `;

        if (controls !== 0) {
            const controlsDiv = document.createElement('div');
            controlsDiv.className = "window-controls";
            if (controls === 2 || controls === 3) {
                const minimizeBtn = document.createElement('button');
                minimizeBtn.className = "minimize button";
                minimizeBtn.innerText = "-";
                controlsDiv.append(minimizeBtn);
                this.minimizeBtn = minimizeBtn;
                this.minimizeBtn.addEventListener("click", this.onMinimize);
            }
            if (controls === 1 || controls === 3) {
                const closeBtn = document.createElement('button');
                closeBtn.className = "close button";
                closeBtn.innerText = "X";
                controlsDiv.append(closeBtn);
                this.closeBtn = closeBtn;
                this.closeBtn.addEventListener("click", this.onClose);
            }
            this.bar.append(controlsDiv);
        }

        this.bar.addEventListener("pointerdown", this.onPointerDown);
        window.addEventListener("pointermove", this.onPointerMove);
        window.addEventListener("pointerup", this.onPointerUp);
        window.addEventListener("pointercancel", this.onPointerUp);
        window.addEventListener("resize", this.keepInsideViewport);
        window.addEventListener("pointermove", this.onResizeMove);
        window.addEventListener("pointerup", this.onResizeEnd);
        window.addEventListener("pointercancel", this.onResizeEnd);
    }

    createResizeHandles = () => {
        if (![1, 2, 3].includes(this.resizable)) return;

        const addHandle = (mode, cursor, styles) => {
            const handle = document.createElement("div");

            handle.className = `window-resize-handle resize-${mode}`;
            Object.assign(handle.style, {
                position: "absolute",
                zIndex: "10",
                touchAction: "none",
                cursor,
                ...styles
            });

            handle.addEventListener("pointerdown", (e) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = this.win.getBoundingClientRect();
                this.resizing = true;
                this.resizeMode = mode;
                this.resizeStart = {
                    x: e.clientX,
                    y: e.clientY,
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height
                };

                this.win.style.left = `${rect.left}px`;
                this.win.style.top = `${rect.top}px`;
                this.win.style.right = "auto";
                this.win.style.bottom = "auto";

                this.onFocus();
                document.body.style.userSelect = "none";
                handle.setPointerCapture(e.pointerId);
            });

            this.win.append(handle);
            this.resizeHandles.push(handle);
        };

        if (this.resizable === 1 || this.resizable === 3) {
            addHandle("top", "ns-resize", {
                top: "0",
                left: "8px",
                right: "8px",
                height: "6px"
            });
            addHandle("bottom", "ns-resize", {
                bottom: "0",
                left: "8px",
                right: "8px",
                height: "6px"
            });

        }
        if (this.resizable === 2 || this.resizable === 3) {
            addHandle("left", "ew-resize", {
                left: "0",
                top: "8px",
                bottom: "8px",
                width: "6px"
            });
            addHandle("right", "ew-resize", {
                right: "0",
                top: "8px",
                bottom: "8px",
                width: "6px"
            });
        }
        if (this.resizable === 3) {
            addHandle("corner", "nwse-resize", {
                right: "0",
                bottom: "0",
                width: "12px",
                height: "12px",
                background: "transparent"
            });
        }
    };

    onResizeMove = (e) => {
        if (!this.resizing || !this.resizeStart) return;

        const s = this.resizeStart;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        const mode = this.resizeMode;

        let left = s.left;
        let top = s.top;
        let width = s.width;
        let height = s.height;

        if (mode === "right" || mode === "corner") {
            width = s.width + dx;
        }
        if (mode === "left") {
            width = s.width - dx;
            left = s.left + dx;
        }
        if (mode === "bottom" || mode === "corner") {
            height = s.height + dy;
        }
        if (mode === "top") {
            height = s.height - dy;
            top = s.top + dy;
        }

        const minWidth = Math.max(
            this.minWidth,
            parseFloat(getComputedStyle(this.win).minWidth) || 0
        );
        const minHeight = Math.max(
            this.minHeight,
            parseFloat(getComputedStyle(this.win).minHeight) || 0
        );

        if (width < minWidth) {
            if (mode === "left") left = s.left + s.width - minWidth;
            width = minWidth;
        }
        if (height < minHeight) {
            if (mode === "top") top = s.top + s.height - minHeight;
            height = minHeight;
        }

        width = Math.min(width, window.innerWidth);
        height = Math.min(height, window.innerHeight);
        left = Math.max(0, Math.min(left, window.innerWidth - width));
        top = Math.max(0, Math.min(top, window.innerHeight - height));

        this.win.style.left = `${left}px`;
        this.win.style.top = `${top}px`;
        this.win.style.width = `${width}px`;
        this.win.style.height = `${height}px`;
    };

    onResizeEnd = () => {
        if (!this.resizing) return;
        this.resizing = false;
        this.resizeMode = null;
        this.resizeStart = null;
        document.body.style.userSelect = "";
    };

    keepInsideViewport = () => {
        if (this.win.offsetWidth === 0 || this.win.offsetHeight === 0) return;
        const rect = this.win.getBoundingClientRect();
        let x = rect.left;
        let y = rect.top;
        const maxX = window.innerWidth - this.win.offsetWidth;
        const maxY = window.innerHeight - this.win.offsetHeight;
        x = Math.max(0, Math.min(maxX, x));
        y = Math.max(0, Math.min(maxY, y));
        this.win.style.left = `${x}px`;
        this.win.style.top = `${y}px`;
        this.win.style.right = "auto";
        this.win.style.bottom = "auto";
    };

    onMinimize = () => {
        const hidden = getComputedStyle(this.content).display === "none";
        this.minimized = hidden;
        this.content.style.display = this.minimized ? "" : "none";
        if (this.minimizeBtn) this.minimizeBtn.innerText = this.minimized ? "-" : "+";
        if (this.minimized) {
            this.keepInsideViewport();
        }
    };

    onClose = () => { this.win.style.display = "none"; };
    onFocus = () => { this.onFocusCallback?.(this); };

    onPointerDown = (e) => {
        if (e.target.closest(".minimize, .close, .window-resize-handle")) return;
        e.preventDefault();
        const rect = this.win.getBoundingClientRect();
        this.win.style.left = `${rect.left}px`;
        this.win.style.top = `${rect.top}px`;
        this.win.style.right = "auto";
        this.win.style.bottom = "auto";
        this.dragging = true;
        this.offsetX = e.clientX - rect.left;
        this.offsetY = e.clientY - rect.top;
        this.dragStart = {
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height
        };
        this.dragPosition = {
            left: rect.left,
            top: rect.top
        };
        this.win.style.translate = "0px 0px";
        this.win.style.willChange = "transform";
        this.win.classList.add("is-moving");
        this.bar.style.cursor = "grabbing";
        this.bar.setPointerCapture(e.pointerId);
        this.onFocus();
        document.body.style.userSelect = "none";
    };

    onPointerMove = (e) => {
        if (this.resizing) return;
        if (!this.dragging || !this.dragStart) return;
        let x = e.clientX - this.offsetX;
        let y = e.clientY - this.offsetY;
        const maxX = window.innerWidth - this.dragStart.width;
        const maxY = window.innerHeight - this.dragStart.height;
        x = Math.max(0, Math.min(maxX, x));
        y = Math.max(0, Math.min(maxY, y));
        this.dragPosition.left = x;
        this.dragPosition.top = y;
        this.win.style.translate = `${x - this.dragStart.left}px ${y - this.dragStart.top}px`;
    };

    onPointerUp = () => {
        if (!this.dragging) return;
        if (this.dragPosition) {
            this.win.style.left = `${this.dragPosition.left}px`;
            this.win.style.top = `${this.dragPosition.top}px`;
        }
        this.win.style.translate = "";
        this.win.style.willChange = "";
        this.win.classList.remove("is-moving");
        this.dragging = false;
        this.dragStart = null;
        this.dragPosition = null;
        this.bar.style.cursor = "grab";
        document.body.style.userSelect = "";
    };

    destroy() {
        if (this.dragging) this.onPointerUp();
        this.win.removeEventListener("pointerdown", this.onFocus);
        this.bar.removeEventListener("pointerdown", this.onPointerDown);
        window.removeEventListener("pointermove", this.onPointerMove);
        window.removeEventListener("pointerup", this.onPointerUp);
        window.removeEventListener("pointercancel", this.onPointerUp);
        this.minimizeBtn?.removeEventListener("click", this.onMinimize);
        this.closeBtn?.removeEventListener("click", this.onClose);
        window.removeEventListener("resize", this.keepInsideViewport);
        window.removeEventListener("pointermove", this.onResizeMove);
        window.removeEventListener("pointerup", this.onResizeEnd);
        window.removeEventListener("pointercancel", this.onResizeEnd);

        this.resizeHandles.forEach(handle => handle.remove());
        this.resizeHandles = [];
    }
}

class LoopToggle {
    constructor(button, states, onChange, initialMode = states[0], labels = {}) {
        this.button = button;
        this.states = states;
        this.labels = labels;
        this.onChange = onChange;

        this.index = Math.max(0, states.indexOf(initialMode));

        this.button.addEventListener("click", () => this.next());

        this.render();
    }

    next() {
        this.index = (this.index + 1) % this.states.length;
        this.render();
    }

    render() {
        const mode = this.getMode();

        this.button.dataset.mode = mode;
        this.button.dataset.tip = this.labels[mode] ?? mode;

        if (this.onChange) {
            this.onChange(mode);
        }
    }

    getMode() {
        return this.states[this.index];
    }

    setMode(mode) {
        const i = this.states.indexOf(mode);

        if (i !== -1) {
            this.index = i;
            this.render();
        }
    }
}

class HumanRandom {
    constructor({
        memorySize = 5,
        getKey = item => item
    } = {}) {
        this.memorySize = memorySize;
        this.getKey = getKey;
        this.history = [];
    }

    remember(item) {
        const key = this.getKey(item);
        this.history = this.history.filter(k => k !== key);
        this.history.push(key);
        while (this.history.length > this.memorySize) {
            this.history.shift();
        }
    }

    pick(items) {
        if (!Array.isArray(items) || items.length === 0) {
            return null;
        }
        const itemKeys = new Set(items.map(item => this.getKey(item)));
        this.history = this.history.filter(key => itemKeys.has(key));
        let available = items.filter(item => !this.history.includes(this.getKey(item)));

        if (available.length === 0) {
            available = [...items];
        }

        const selected = available[Math.floor(Math.random() * available.length)];
        this.remember(selected);
        return selected;
    }

    setMemory(num) {
        this.memorySize = Math.floor(num / 2)
    }

    forget(item) {
        const key = this.getKey(item);
        this.history = this.history.filter(k => k !== key);
    }

    getSelectionWeight(song) {
        const weight = Math.max(0, song._Weight ?? 0);
        const frequency = Math.max(0, Math.min(1, song._PlayFrequency ?? 0));
        return weight / (1 + frequency);
    }

    pickWeighted(songs) {
        if (!songs.length) return null;
        const weights = songs.map(song => this.getSelectionWeight(song));
        const totalWeight = weights.reduce((total, weight) => total + weight, 0);

        if (totalWeight <= 0) {
            return songs[Math.floor(Math.random() * songs.length)];
        }

        let random = Math.random() * totalWeight;

        for (let i = 0; i < songs.length; i++) {
            random -= weights[i];
            if (random < 0) {
                return songs[i];
            }
        }

        return songs[songs.length - 1];
    }
}

class SpaceController {
    constructor({ onTap, onHoldStart, onHoldEnd, holdDelay = 200 } = {}) {
        this.onTap = onTap;
        this.onHoldStart = onHoldStart;
        this.onHoldEnd = onHoldEnd;
        this.holdDelay = holdDelay;
        this.spaceHeld = false;
        this.timer = null;
        this.spaceDown = false;
    }

    keydown = (e) => {
        if (isTypingOrEditing()) return;
        if (e.code !== "Space") return;
        if (e.repeat) return;
        e.preventDefault();
        this.spaceDown = true;
        this.spaceHeld = false;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            if (!this.spaceDown) return;
            this.spaceHeld = true;
            this.onHoldStart?.();
        }, this.holdDelay);
    };

    keyup = (e) => {
        if (e.code !== "Space") return;
        const wasHeld = this.finishSpace();
        if (isTypingOrEditing()) return;
        if (!wasHeld) {
            this.onTap?.();
        }
    };

    finishSpace = () => {
        clearTimeout(this.timer);
        this.timer = null;
        if (!this.spaceDown) {
            return false;
        }
        const wasHeld = this.spaceHeld;
        this.spaceDown = false;
        this.spaceHeld = false;
        if (wasHeld) {
            this.onHoldEnd?.();
        }
        return wasHeld;
    };

    blur = () => {
        this.finishSpace();
    };

    visibilitychange = () => {
        if (document.hidden) {
            this.finishSpace();
        }
    };

    attach() {
        document.addEventListener("keydown", this.keydown);
        document.addEventListener("keyup", this.keyup);
        window.addEventListener("blur", this.blur);
        document.addEventListener("visibilitychange", this.visibilitychange);
    }

    detach() {
        document.removeEventListener("keydown", this.keydown);
        document.removeEventListener("keyup", this.keyup);
        window.removeEventListener("blur", this.blur);
        document.removeEventListener("visibilitychange", this.visibilitychange);
        this.finishSpace();
    }
}

class RenderDiagnostics {
    constructor(intervalMs = 1000, logger = message => console.log(message)) {
        this.intervalMs = Math.max(1, intervalMs);
        this.logger = logger;
        this.mode = null;
        this.reset();
    }

    reset() {
        this.mode = null;
        this.windowStart = null;
        this.lastFrameTime = null;
        this.frames = 0;
        this.frameIntervals = [];
        this.timings = {
            ui: { total: 0, max: 0 },
            fft: { total: 0, max: 0 },
            meters: { total: 0, max: 0 },
            renderer: { total: 0, max: 0 },
            frame: { total: 0, max: 0 }
        };
    }

    record(mode, timings = {}, now = performance.now()) {
        if (mode !== this.mode) {
            this.reset();
            this.mode = mode;
            this.windowStart = now;
        }

        if (this.lastFrameTime !== null) {
            this.frameIntervals.push(now - this.lastFrameTime);
        }
        this.lastFrameTime = now;
        this.frames++;

        for (const [name, metric] of Object.entries(this.timings)) {
            const duration = Number.isFinite(timings[name]) ? timings[name] : 0;
            metric.total += duration;
            metric.max = Math.max(metric.max, duration);
        }

        const elapsed = now - this.windowStart;
        if (elapsed < this.intervalMs) return null;

        const sortedIntervals = this.frameIntervals.slice().sort((a, b) => a - b);
        const p99FrameInterval = sortedIntervals[Math.min(
            sortedIntervals.length - 1,
            Math.floor(sortedIntervals.length * 0.99)
        )] || 0;
        const summary = {
            mode,
            fps: this.frames * 1000 / elapsed,
            onePercentLow: p99FrameInterval ? 1000 / p99FrameInterval : 0,
            timings: Object.fromEntries(
                Object.entries(this.timings).map(([name, metric]) => [
                    name,
                    { average: metric.total / this.frames, max: metric.max }
                ])
            )
        };
        const averageAndMax = ({ average, max }) =>
            `${average.toFixed(2)}/${max.toFixed(2)} ms`;
        this.logger(
            `[Render debug] ${mode}: ${summary.fps.toFixed(1)} FPS, ` +
            `1% low ${summary.onePercentLow.toFixed(1)} FPS | ` +
            `avg/max UI ${averageAndMax(summary.timings.ui)}, ` +
            `FFT ${averageAndMax(summary.timings.fft)}, ` +
            `meters ${averageAndMax(summary.timings.meters)}, ` +
            `renderer ${averageAndMax(summary.timings.renderer)}, ` +
            `whole frame ${averageAndMax(summary.timings.frame)}`
        );

        this.reset();
        this.mode = mode;
        this.windowStart = now;
        this.lastFrameTime = now;
        return summary;
    }
}

class CanvasEQ {
    constructor(canvas, freqs, range = 12) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.freqs = freqs;
        this.range = range;
        this.width = 650;
        this.height = 320;
        this.canvas.width = this.width;
        this.canvas.height = this.height;
        this.sliderH = 260;
        this.bands = freqs.map(f => ({ freq: f, gain: 0 }));
        this.active = -1;
        this.dragging = false;
        this.onChangeCallbacks = [];
        this.bind();
        this.draw();

        this.dragStartGains = [];

        this.linkSliders = false;
        this.linkType = "quad";
        this.linkQ = 4;

        this.linkFunction = (distance) => {
            const x = Math.min(distance / this.linkQ, 1);
            return 1 - this.ease(x, this.linkType);
        };
    }

    ease(t, type) {
        switch (type) {
            case "linear":
                return t;
            case "sine":
                return 1 - Math.cos((t * Math.PI) / 2);
            case "quad":
                return t * t;
            case "cubic":
                return t * t * t;
            case "quart":
                return t * t * t * t;
            case "quint":
                return t * t * t * t * t;
            case "back":
                const c1 = 1.70158;
                const c3 = c1 + 1;
                return c3 * t * t * t - c1 * t * t;
            case "circ":
                return 1 - Math.sqrt(1 - t * t);
            case "expo":
                return t === 0 ? 0 : Math.pow(2, 10 * (t - 1));
            default:
                return t;
        }
    }

    onChange(fn) {
        this.onChangeCallbacks.push(fn);
    }

    bind() {
        this.canvas.addEventListener('mousedown', e => this.down(e));
        this.canvas.addEventListener('mousemove', e => this.move(e));
        window.addEventListener('mouseup', () => this.dragging = false);
    }

    mouse(e) {
        const r = this.canvas.getBoundingClientRect();
        return {
            x: (e.clientX - r.left) * (this.width / r.width),
            y: (e.clientY - r.top) * (this.height / r.height)
        };
    }

    x(i) {
        const spacing = this.width / (this.bands.length + 1);
        return spacing * (i + 1);
    }

    top() {
        return this.height / 2 - this.sliderH / 2;
    }

    get leds() { return (this.range * 2) + 1; }
    get centerIndex() { return this.range; }

    gainToY(g) {
        const leds = this.leds;
        const step = this.sliderH / leds;
        const index = this.centerIndex - g;
        return this.top() + index * step + step / 2;
    }

    yToGain(y) {
        const leds = this.leds;
        const step = this.sliderH / leds;
        const index = Math.round((y - this.top() - step / 2) / step);
        return this.centerIndex - index;
    }

    formatFreq(f) {
        return f >= 1000 ? (f / 1000) + ' k' : `${f} `;
    }

    hit(x, y) {
        for (let i = 0; i < this.bands.length; i++) {
            const sx = this.x(i);
            const sy = this.top();
            const offset = 10;
            if (x > sx - 18 && x < sx + 18 && y > sy - offset && y < sy + this.sliderH + offset) return i;
        }
        return -1;
    }

    down(e) {
        const m = this.mouse(e);
        const i = this.hit(m.x, m.y);
        if (i !== -1) {
            this.active = i;
            this.dragging = true;
            this.dragStartGains = this.bands.map(b => b.gain);
            this.update(m);
        }
    }

    move(e) {
        if (!this.dragging) return;
        this.update(this.mouse(e));
    }

    emitChange() {
        const data = this.getData();
        for (const fn of this.onChangeCallbacks) {
            fn(data);
        }
    }

    update(m) {
        const i = this.active;
        let g = this.yToGain(m.y);
        g = Math.round(g);
        g = Math.max(-this.range, Math.min(this.range, g));
        const delta = g - this.dragStartGains[i];
        this.bands[i].gain = g;
        if (this.linkSliders) {
            for (let n = 0; n < this.bands.length; n++) {
                if (n === i) continue;
                const distance = Math.abs(n - i);
                const amount = this.linkFunction(distance);
                let newGain = this.dragStartGains[n] + (delta * amount);
                newGain = Math.round(newGain);
                newGain = Math.max(
                    -this.range,
                    Math.min(this.range, newGain)
                );
                this.bands[n].gain = newGain;
            }
        }
        this.emitChange();
    }

    drawLEDs(x, gain, top) {
        const ctx = this.ctx;
        const leds = this.leds;
        const center = this.centerIndex;
        const step = this.sliderH / leds;

        for (let i = 0; i < leds; i++) {
            const y = top + i * step + step / 2;
            let color = '#151515';
            if (i === center) color = '#444';
            if (gain > 0 && i < center && i >= center - gain) color = '#00ff66';
            if (gain < 0 && i > center && i <= center + Math.abs(gain)) color = '#ff3355';
            ctx.fillStyle = color;
            ctx.fillRect(x - 10, y - step / 2 + 1, 3, step - 2);
        }
    }

    drawSlider(i, gain) {
        const ctx = this.ctx;
        const x = this.x(i);
        const top = this.top();
        const mid = this.height / 2;
        const sliderX = x + 2;
        const ledX = x - 14;

        ctx.fillStyle = '#0000007a';
        ctx.fillRect(ledX - 20, top - 8, 55, this.height)
        this.drawLEDs(ledX, gain, top);

        ctx.fillStyle = '#161616';
        ctx.fillRect(sliderX, top, 8, this.sliderH);

        ctx.strokeStyle = '#333';
        ctx.beginPath();
        ctx.moveTo(sliderX - 2, mid);
        ctx.lineTo(sliderX + 10, mid);
        ctx.stroke();

        const leds = this.leds;
        const step = this.sliderH / leds;

        ctx.strokeStyle = '#3a3a3a';

        for (let i = 0; i < leds; i++) {
            const y = top + i * step + step / 2;
            ctx.beginPath();
            ctx.moveTo(sliderX - 8, y);
            ctx.lineTo(ledX, y);
            ctx.stroke();
        }

        const y = this.gainToY(gain);
        ctx.fillStyle = '#ddd';
        ctx.fillRect(sliderX - 3, y - 3, 14, 6);

        ctx.strokeStyle = '#222';
        ctx.beginPath();
        ctx.moveTo(ledX - 20, top - 8);
        ctx.lineTo(sliderX + 20, top - 8);
        ctx.stroke();

        ctx.textAlign = 'center';

        ctx.fillStyle = gain === 0 ? '#888' : (gain > 0 ? '#00ff66' : '#ff3355');
        ctx.font = '11px monospace';
        ctx.fillText((gain > 0 ? '+' : '') + gain + ' dB', sliderX - 10, this.height / 2 + this.sliderH / 2 + 18);

        ctx.fillStyle = '#888';
        ctx.font = '10px monospace';
        ctx.fillText(this.formatFreq(this.freqs[i]) + 'Hz', sliderX - 10, this.height / 2 - this.sliderH / 2 - 16);
    }

    draw() {
        this.ctx.clearRect(0, 0, this.width, this.height);
        for (let i = 0; i < this.bands.length; i++) {
            this.drawSlider(i, this.bands[i].gain);
        }
    }

    loop() {
        this.draw();
        requestAnimationFrame(() => this.loop());
    }

    getData() {
        return this.bands.map(b => ({ freq: b.freq, gain: b.gain }));
    }

    reset() {
        for (let i = 0; i < this.bands.length; i++) {
            this.bands[i].gain = 0;
        }
        this.emitChange();
    }

    loadPreset(gainList) {
        for (let i = 0; i < this.bands.length; i++) {
            this.bands[i].gain = gainList[i];
        }
        this.emitChange();
    }

    visualize(data, analyser) {
        this.draw();
        const LEDS = this.leds;
        const step = this.sliderH / LEDS;
        const nyquist = analyser.context.sampleRate / 2;
        const ratioPow = Math.pow(2, 1 / 6);
        if (!this.peakHold) this.peakHold = new Array(this.bands.length).fill(0);
        if (!this.peakTimer) this.peakTimer = new Array(this.bands.length).fill(0);
        const now = performance.now();
        for (let i = 0; i < this.bands.length; i++) {
            const x = this.x(i);
            const top = this.top();
            const ledX = x - 14;
            const sliderX = x + 2;
            const fCenter = this.bands[i].freq;
            const toIndex = (f) => Math.floor((f / nyquist) * data.length);
            const fLow = Math.max(20, fCenter / ratioPow);
            const fHigh = Math.min(nyquist, fCenter * ratioPow);
            const iLow = toIndex(fLow);
            const iHigh = toIndex(fHigh);
            const value = AudioBands.processBand(
                data,
                iLow,
                iHigh,
                this.VIS_MIN_DB ?? -90,
                this.VIS_MAX_DB ?? -20
            );
            const level = value * LEDS;
            AudioBands.peakHoldUpdate({
                level: Math.min(level, LEDS - 1),
                holdArray: this.peakHold,
                timerArray: this.peakTimer,
                index: i,
                now,
                holdTime: 700,
                releaseSpeed: 0.3
            });
            const peakLevel = Math.floor(this.peakHold[i]);
            for (let l = 0; l < LEDS; l++) {
                const y = top + this.sliderH - (l + 1) * step + step / 2;
                const active = l < level || l === peakLevel;
                const norm = l / LEDS;
                let r = 0, g = 255, b = 70;
                if (norm > 0.6) {
                    r = 255;
                    g = Math.floor(255 * (1 - norm));
                } else if (norm > 0.3) {
                    r = Math.floor(255 * norm);
                    g = 255;
                }
                this.ctx.strokeStyle = active ? `rgb(${r},${g},${b})` : 'rgba(25,25,25,0.35)';
                this.ctx.lineWidth = active ? 2 : 1;
                this.ctx.beginPath();
                this.ctx.moveTo(ledX, y);
                this.ctx.lineTo(sliderX - 7, y);
                this.ctx.stroke();
            }
        }
    }
}

class TooltipDialog {
    static confirm(
        targetEl,
        message = "よろしいですか？",
        {
            defaultButton = 0,
            secondaryBtnText = "キャンセル",
            primaryBtnText = "はい"
        } = {}
    ) {
        return new TooltipDialog(targetEl, {
            type: "confirm",
            message,
            secondaryBtnText,
            primaryBtnText,
            defaultButton
        }).show();
    }

    static prompt(
        targetEl,
        message = "値を入力してください",
        defaultValue = "",
        {
            defaultButton = 0,
            secondaryBtnText = "キャンセル",
            primaryBtnText = "はい"
        } = {}
    ) {
        return new TooltipDialog(targetEl, {
            type: "prompt",
            message,
            defaultValue,
            secondaryBtnText,
            primaryBtnText,
            defaultButton
        }).show();
    }

    static info(targetEl, message = "") {
        return new TooltipDialog(targetEl, {
            type: "info",
            message
        }).show();
    }

    constructor(targetEl, {
        type,
        message,
        defaultButton = 0,
        defaultValue = "",
        secondaryBtnText,
        primaryBtnText
    }) {
        this.targetEl = targetEl;
        this.type = type;
        this.message = message;
        this.defaultButton = defaultButton;
        this.defaultValue = defaultValue;
        this.secondaryBtnText = secondaryBtnText;
        this.primaryBtnText = primaryBtnText;
        this.box = null;
        this.resolve = null;
    }

    show() {
        return new Promise((resolve) => {
            this.resolve = resolve;
            const existing = document.getElementById("tc-confirm");
            if (existing) existing.remove();
            this.box = document.createElement("div");
            this.box.id = "tc-confirm";
            this.render();
            document.body.appendChild(this.box);
            this.cache();
            this.styleButtons();
            this.position();
            this.bindEvents();

            setTimeout(() => {
                if (this.type === "prompt") {
                    this.input?.focus();
                    this.input?.select();
                } else {
                    (this.defaultButton === 0 ? this.primaryBtn : this.secondaryBtn)?.focus();
                }
            }, 0);

            setTimeout(() => {
                document.addEventListener("mousedown", this.outsideHandler);
            }, 0);
        });
    }

    render() {
        if (this.type === "confirm") {
            this.box.innerHTML = `
                <div id="tc-msg">${this.message}</div>
                <div class="tc-btns">
                    <button id="tc-secondary" class="tc-btn cancel button">${this.secondaryBtnText}</button>
                    <button id="tc-primary" class="tc-btn ok button">${this.primaryBtnText}</button>
                </div>
            `;
        }

        else if (this.type === "prompt") {
            this.box.innerHTML = `
                <div id="tc-msg">${this.message}</div>
                <div class="tc-btns-2">
                    <input id="tc-input" class="button" type="text" value="${this.defaultValue}">
                    <div>
                        <button id="tc-secondary" class="tc-btn cancel button">${this.secondaryBtnText}</button>
                        <button id="tc-primary" class="tc-btn ok button">${this.primaryBtnText}</button>
                    </div>
                </div>
            `;
        }

        else if (this.type === "info") {
            this.box.innerHTML = `
                <div id="tc-msg">${this.message}</div>
                <div class="tc-btns">
                    <button id="tc-primary" class="tc-btn ok button">閉じる</button>
                </div>
            `;
        }
    }

    cache() {
        this.primaryBtn = this.box.querySelector("#tc-primary");
        this.secondaryBtn = this.box.querySelector("#tc-secondary");
        this.input = this.box.querySelector("#tc-input");
    }

    styleButtons() {
        const green = "hsla(130, 100%, 50%, 0.2)";
        const grey = "hsla(0, 0%, 40%, 0.2)";
        if (this.primaryBtn) this.primaryBtn.style.background = green//this.btn === 0 ? green : grey;
        if (this.secondaryBtn) this.secondaryBtn.style.background = grey//this.btn === 0 ? grey : green;
    }

    position() {
        if (!this.targetEl) {
            this.box.style.left = `50%`;
            this.box.style.top = `5px`;
            this.box.style.transform = `translateX(-50%)`;
            return;
        }
        const rect = this.targetEl.getBoundingClientRect();
        const margin = 10;
        const width = this.box.offsetWidth;
        const height = this.box.offsetHeight;
        const maxX = window.scrollX + window.innerWidth;
        const fitsBelow = rect.bottom + height + margin < window.innerHeight;
        let left = rect.left + window.scrollX;
        let top = rect.bottom + window.scrollY + margin;

        if (left + width > maxX) left = maxX - width - margin;
        if (left < window.scrollX + margin) left = window.scrollX + margin;
        if (!fitsBelow) top = rect.top + window.scrollY - height - margin;

        this.box.style.left = `${left}px`;
        this.box.style.top = `${top}px`;
    }

    bindEvents() {
        const cleanup = () => {
            this.box.remove();
            document.removeEventListener("mousedown", this.outsideHandler);
        };

        if (this.primaryBtn) {
            this.primaryBtn.onclick = () => {
                cleanup();
                if (this.type === "prompt") {
                    const val = this.input.value.trim();
                    this.resolve(val === "" ? null : val);
                } else {
                    this.resolve(true);
                }
            };
        }

        if (this.secondaryBtn) {
            this.secondaryBtn.onclick = () => {
                cleanup();
                this.resolve(false);
            };
        }

        if (this.type === "prompt") {
            this.input.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    cleanup();
                    const val = this.input.value.trim();
                    this.resolve(val === "" ? null : val);
                }
                if (e.key === "Escape") {
                    cleanup();
                    this.resolve(false);
                }
            });
        }

        this.outsideHandler = (e) => {
            if (!this.box.contains(e.target)) {
                this.box.remove();
                document.removeEventListener("mousedown", this.outsideHandler);
                this.resolve(false);
            }
        };
    }
}

class WallpaperSwitcher {
    constructor(container) {
        this.container = container;
        this.current;
        this.topActive = false;

        this.w1 = this.container.querySelector(".wallpaper1");
        this.w2 = this.container.querySelector(".wallpaper2");
    }

    random(wallpapers) {
        return wallpapers[Math.random() * wallpapers.length | 0];
    }

    nextRandom(wallpapers) {
        let next;
        do next = this.random(wallpapers);
        while (next === this.current && wallpapers.length > 1);

        this.apply(next);
    }

    nextIndex(wallpapers, i) {
        if (i < 0 || i >= wallpapers.length) return;
        this.apply(wallpapers[i]);
    }

    setWallpaper(element, wallpaper) {
        element.style.backgroundImage = `url("${wallpaper.src}")`;
        element.style.backgroundSize = wallpaper.size ?? "";
        element.style.backgroundPositionY = wallpaper.offset ?? "";
    }

    apply(wallpaper) {
        const top = this.topActive ? this.w1 : this.w2;
        const bottom = this.topActive ? this.w2 : this.w1;

        this.setWallpaper(top, wallpaper);

        requestAnimationFrame(() => {
            top.style.opacity = 1;
            bottom.style.opacity = 0;
        });

        this.current = wallpaper;
        this.topActive = !this.topActive;
    }
}

class SubtitleEditor {
    constructor(winId) {
        this.win = document.getElementById(winId);

        this.list = this.win.querySelector("#subList");
        this.out = this.win.querySelector("#subOut");
        this.start = this.win.querySelector("#subStart");
        this.end = this.win.querySelector("#subEnd");
        this.text = this.win.querySelector("#subText");
        this.btnSave = this.win.querySelector("#subSaveBtn");
        this.btnClear = this.win.querySelector("#subClearBtn");
        this.btnExport = this.win.querySelector("#subExportBtn");
        this.btnAdd = this.win.querySelector("#subAddBtn");
        this.btnRemove = this.win.querySelector("#subRemoveBtn");

        this.data = [];
        this.sel = -1;

        this.bind();
    }

    bind() {
        this.btnSave.onclick = () => this.save();
        this.btnClear.onclick = () => this.clear();
        this.btnExport.onclick = () => this.export();
        this.btnAdd.onclick = () => this.add();
        this.btnRemove.onclick = () => this.remove();
    }

    load(arr) {
        this.data = arr || [];
        this.sel = -1;
        this.render();
    }

    render() {
        this.list.innerHTML = "";
        this.data.forEach((s, i) => {
            const d = document.createElement("div");
            const active = i === this.sel ? "background:#2a2a2a" : "";
            d.style.cssText = "padding:5px;border-bottom:1px solid #222;cursor:pointer;" + active;
            d.innerHTML = `${s.start.toFixed(2)} → ${s.end.toFixed(2)}<br>` + `${this.escape(s.text.slice(0, 50))}`;
            d.onclick = () => this.select(i);
            this.list.appendChild(d);
        });
    }

    fillEditor() {
        if (this.sel < 0) return;
        const s = this.data[this.sel];
        this.start.value = s.start;
        this.end.value = s.end;
        this.text.value = s.text;
    }

    select(i) {
        this.sel = i;
        this.fillEditor();
        this.render();
    }

    add() {
        const last = this.data[this.data.length - 1];
        const item = {
            start: this.start.value !== "" ? +this.start.value : (last ? last.end : 0),
            end: this.end.value !== "" ? +this.end.value : (last ? last.end + 2 : 1),
            text: this.text.value.trim() || "new subtitle"
        };

        this.data.push(item);
        this.sel = this.data.length - 1;
        this.render();
        this.fillEditor();
    }

    remove() {
        if (this.sel < 0) return;

        this.data.splice(this.sel, 1);
        this.sel = -1;
        this.render();
        this.start.value = "";
        this.end.value = "";
        this.text.value = "";
    }

    save() {
        if (this.sel < 0) return;
        const s = this.data[this.sel];
        s.start = +this.start.value;
        s.end = +this.end.value;
        s.text = this.text.value;
        this.render();
    }

    clear() {
        this.data = [];
        this.sel = -1;
        this.list.innerHTML = "";
        this.out.value = "";
    }

    export() {
        let t = "";
        this.data.forEach((s, i) => {
            t += `${i + 1}\n`;
            t += `${this.fmt(s.start)} --> ${this.fmt(s.end)}\n`;
            t += `${s.text}\n\n`;
        });
        this.out.value = t;
        this.out.select();
        document.execCommand("copy");
    }

    fmt(s) { // format time thing
        const h = String(s / 3600 | 0).padStart(2, "0");
        const m = String(s % 3600 / 60 | 0).padStart(2, "0");
        const ss = (s % 60).toFixed(3).padStart(6, "0");
        return `${h}:${m}:${ss.replace(".", ",")}`;
    }

    escape(t) {
        return t.replace(/[&<>"']/g, m => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        }[m]));
    }
}

class Metronome {
    constructor(media, {
        canvas = null,
        bpm = 120,
        firstBeat = 0,
        beatsPerBar = 4,
        sections = [],
        lookAhead = 0.1,
        interval = 25,
        volume = 1,
        click = true,
        onBeat = null
    } = {}) {
        this.media = media;
        this.bpm = bpm;
        this.firstBeat = firstBeat;
        this.beatsPerBar = beatsPerBar;
        this.sections = sections;
        this.lookAhead = lookAhead;
        this.interval = interval;
        this.volume = volume;
        this.enableClick = click;
        this.onBeat = onBeat;
        this.audio = new AudioContext();
        this.beatLength = 60 / bpm;
        this.nextBeatTime = firstBeat;
        this.timer = null;
        this.canvas = canvas;
        this.ctx = canvas?.getContext("2d") ?? null;
        this.currentSection = '';

        this.lastFlashBeat = -1;
        this.flashStart = 0;
        this.flashDuration = 120; // ms
        if (this.canvas) {
            this.resizeObserver = new ResizeObserver(() => {
                this.resizeCanvas();
            });

            this.resizeObserver.observe(this.canvas);
        }
        media.addEventListener("seeked", () => {
            this.resync();
            //this.render();
        });

        media.addEventListener("ratechange", () => {
            this.resync();
            //this.render();
        });
    }

    resizeCanvas() {
        if (!this.canvas) return;
        const rect = this.canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.canvas.width = Math.round(rect.width * dpr);
        this.canvas.height = Math.round(rect.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        //this.render();
    }

    render() {
        if (!this.canvas || !this.ctx) return;
        const ctx = this.ctx;
        const rect = this.canvas.getBoundingClientRect();
        const cw = rect.width;
        const ch = rect.height;
        ctx.clearRect(0, 0, cw, ch);
        const currentTime = this.media.currentTime;

        const visibleBeats = 8;
        const currentBeat = this.getBeat();
        const page = Math.floor(currentBeat / visibleBeats);
        const firstVisibleBeat = Math.max(0, page * visibleBeats);
        const lastVisibleBeat = firstVisibleBeat + visibleBeats;

        const startTime = this.firstBeat + firstVisibleBeat * this.beatLength;
        const endTime = this.firstBeat + lastVisibleBeat * this.beatLength;
        const duration = endTime - startTime;

        if (currentBeat !== this.lastFlashBeat) {
            this.lastFlashBeat = currentBeat;
            this.flashStart = performance.now();
        }

        const timeToX = (time) => {
            return (
                (time - startTime) /
                duration
            ) * cw;
        };

        ctx.fillStyle = "rgba(10,10,10,0.95)";
        ctx.fillRect(0, 0, cw, ch);

        const guideLines = 6;
        const guideTop = 41;
        const guideBottom = ch - 17;
        const guideHeight = guideBottom - guideTop;
        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.lineWidth = 1;
        const guideOpacities = [
            0.2,
            0.65,
            0.35,
            0.2,
            0.35,
            0.65
        ];
        for (let i = 0; i < guideLines; i++) {
            const y = guideTop + (guideHeight / (guideLines - 1)) * i;
            ctx.strokeStyle = `rgba(255,255,255,${guideOpacities[i]})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(cw, y);
            ctx.stroke();
        }

        const lineY = (line, offset = 0) => {
            const spacing = guideHeight / (guideLines - 1);
            return guideTop + spacing * (line + offset);
        };
        const drawDiamond = (x, line, offset = 0, size = 4, colour = "rgba(255,255,255,1)") => {
            const y = lineY(line, offset);
            ctx.fillStyle = colour;
            ctx.beginPath();
            ctx.moveTo(x, y - size);
            ctx.lineTo(x + size, y);
            ctx.lineTo(x, y + size);
            ctx.lineTo(x - size, y);
            ctx.closePath();
            ctx.fill();
        };

        for (let beat = firstVisibleBeat; beat <= lastVisibleBeat; beat++) {
            const beatTime = this.firstBeat + beat * this.beatLength;
            const x = timeToX(beatTime);
            const beatInBar = beat % this.beatsPerBar;
            const bar = Math.floor(beat / this.beatsPerBar);

            const isBar = beatInBar === 0;
            const section = isBar ? this.sections.find(section => section.bar === bar + 1) : null;
            const isSection = !!section;
            const currentBar = Math.floor(currentBeat / this.beatsPerBar);
            this.currentSection = this.sections.filter(section => section.bar <= currentBar + 1).at(-1) ?? null;

            if (isSection) {
                ctx.strokeStyle = "rgba(255,255,255,0.9)";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(x - 3, 40);
                ctx.lineTo(x - 3, ch - 16);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(x + 3, 40);
                ctx.lineTo(x + 3, ch - 16);
                ctx.stroke();
            } else {
                ctx.strokeStyle = isBar ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.0)";
                ctx.lineWidth = isBar ? 2 : 1;
                ctx.beginPath();
                ctx.moveTo(x, 40);
                ctx.lineTo(x, ch - 16);
                ctx.stroke();
            }

            drawDiamond(x, 0, 0.5, isBar ? 6 : 4, isBar ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.3)");

            ctx.fillStyle = isBar ? "rgba(255,255,255,1)" : "rgba(255,255,255,0.6)";
            ctx.font = isBar ? "bold 10px monospace" : "10px monospace";
            const isFirstVisible = beat === firstVisibleBeat;
            const isLastVisible = beat === lastVisibleBeat;
            ctx.textAlign = isFirstVisible ? "left" : isLastVisible ? "right" : "center";
            ctx.fillText(
                `${beat + 1}`,
                x,
                ch - 6
            );

            if (isBar) {
                const bar = Math.floor(beat / this.beatsPerBar);
                ctx.fillStyle = "rgba(255,255,255,1)";
                ctx.font = "bold 12px monospace";
                ctx.fillText(
                    `${bar + 1}${isSection ? " || " : ""}${section?.name ?? ""}`,
                    x,
                    36
                );
            }
        }

        const firstBeatX = timeToX(this.firstBeat);
        if (firstBeatX >= 0 && firstBeatX <= cw) {
            ctx.strokeStyle = "rgba(255,80,80,0.9)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(firstBeatX, 26);
            ctx.lineTo(firstBeatX, ch);
            ctx.stroke();
            ctx.fillStyle = "rgba(255,100,100,1)";
            ctx.font = "bold 10px monospace";
            ctx.textAlign = "center";
            ctx.fillText(
                "FIRST BEAT",
                firstBeatX + 30,
                ch - 25
            );
        }

        const currentX = timeToX(currentTime);
        if (currentX >= 0 && currentX <= cw) {
            ctx.strokeStyle = "rgba(100,10,255,1)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(currentX, 26);
            ctx.lineTo(currentX, ch);
            ctx.stroke();
            const flashElapsed = performance.now() - this.flashStart;
            const flashProgress = Math.min(
                flashElapsed / this.flashDuration,
                1
            );
            const flash = 1 - flashProgress;
            const baseSize = 6;
            const size = baseSize + flash * 5;
            drawDiamond(currentX, 0, 0.5, size, `rgba(100,10,255,1)`);
        }

        const currentSectionIndex = this.sections.indexOf(this.currentSection);
        const nextSection = this.sections[currentSectionIndex + 1];
        const effectiveBpm = this.bpm * this.media.playbackRate;
        const sectionText = this.currentSection ? `|| ${this.currentSection.bar}-${nextSection?.bar ?? "END"} || ${this.currentSection.name}` : "";
        const bpmText = effectiveBpm === this.bpm ? `BPM ${this.bpm}` : `BPM ${effectiveBpm.toFixed(1)} (${this.media.playbackRate.toFixed(2)}x)`;
        const topItems = [
            bpmText,
            sectionText,
            `Offset ${this.firstBeat.toFixed(3)}s`
        ];
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        ctx.font = "11px monospace";
        ctx.textAlign = "center";
        const sectionWidth = cw / topItems.length;
        topItems.forEach((text, i) => {
            ctx.fillText(
                text,
                sectionWidth * i + sectionWidth / 2,
                16
            );
        });
    }

    start() {
        this.audio.resume();
        this.resync();
        this.stop();
        this.timer = setInterval(() => {
            this.schedule();
            //this.render();
        }, this.interval);
    }

    stop() {
        clearInterval(this.timer);
        this.timer = null;
    }

    schedule() {
        const mediaNow = this.media.currentTime;
        const endTime = mediaNow + this.lookAhead;
        while (this.nextBeatTime <= endTime) {
            const delay = this.nextBeatTime - mediaNow;
            const audioTime = this.audio.currentTime + delay;
            const beat = Math.round((this.nextBeatTime - this.firstBeat) / this.beatLength);
            const beatInBar = beat % this.beatsPerBar;
            const bar = Math.floor(beat / this.beatsPerBar);
            if (this.enableClick) {
                this.metronomeClick(
                    audioTime,
                    beatInBar === 0
                );
            }
            this.onBeat?.({
                beat,
                beatInBar,
                bar,
                mediaTime: this.nextBeatTime,
                audioTime
            });
            this.nextBeatTime += this.beatLength;
        }
    }

    resync() {
        const mediaTime = this.media.currentTime;
        if (mediaTime <= this.firstBeat) {
            this.nextBeatTime = this.firstBeat;
            return;
        }
        const elapsed = mediaTime - this.firstBeat;
        const beat = Math.floor(elapsed / this.beatLength);
        this.nextBeatTime = this.firstBeat + (beat + 1) * this.beatLength;
    }

    setBpm(bpm) {
        this.bpm = bpm;
        this.beatLength = 60 / bpm;
        this.resync();
        //this.render();
    }

    setFirstBeat(sec) {
        this.firstBeat = Math.round(sec * 1000) / 1000;
        this.resync();
        //this.render();
    }

    nudge(seconds) {
        const milliseconds = Math.round(seconds * 1000);
        this.firstBeat = Math.round((this.firstBeat * 1000 + milliseconds)) / 1000;
        this.resync();
        //this.render();
    }

    metronomeClick(time, accent) {
        if (this.volume <= 0) return;
        const gain = this.audio.createGain();
        gain.gain.setValueAtTime(0.001, time);
        gain.gain.exponentialRampToValueAtTime(this.volume, time + 0.002);
        gain.gain.exponentialRampToValueAtTime(
            0.001,
            time + 0.04
        );
        gain.connect(this.audio.destination);
        const frequency = accent ? 1800 : 1400;
        const osc = this.audio.createOscillator();
        const fundamentalGain = this.audio.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(frequency, time);
        fundamentalGain.gain.setValueAtTime(0.75, time);
        osc.connect(fundamentalGain);
        fundamentalGain.connect(gain);
        osc.start(time);
        osc.stop(time + 0.045);
        const offsets = [-200, -150, -100, -50, 0, 50, 100, 150, 200];
        const weights = offsets.map(offset => Math.pow(10, -Math.abs(offset) / 200));
        const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
        offsets.forEach((offset, index) => {
            const partial = this.audio.createOscillator();
            const partialGain = this.audio.createGain();
            partial.type = "sine";
            partial.frequency.setValueAtTime(frequency + offset, time);
            partialGain.gain.setValueAtTime(
                0.25 * weights[index] / totalWeight,
                time
            );
            partial.connect(partialGain);
            partialGain.connect(gain);
            partial.start(time);
            partial.stop(time + 0.045);
        });
    }

    /* metronomeClick(time, accent) {
        const osc = this.audio.createOscillator();
        const gain = this.audio.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(
            accent ? 1800 : 1400,
            time
        );
        gain.gain.setValueAtTime(
            this.volume,
            time
        );
        gain.gain.exponentialRampToValueAtTime(
            0.001,
            time + 0.03
        );
        osc.connect(gain);
        gain.connect(this.audio.destination);
        osc.start(time);
        osc.stop(time + 0.035);
    } */

    getBeat() {
        if (this.media.currentTime < this.firstBeat) return -1;
        return Math.floor((this.media.currentTime - this.firstBeat) / this.beatLength);
    }

    getBeatInBar() {
        const beat = this.getBeat();
        if (beat < 0) return -1;
        return (beat % this.beatsPerBar);
    }

    getBar() {
        const beat = this.getBeat();
        if (beat < 0) return -1;
        return Math.floor(beat / this.beatsPerBar);
    }

    getBeatProgress() {
        if (this.media.currentTime < this.firstBeat) return 0;
        const t = (this.media.currentTime - this.firstBeat) % this.beatLength;
        return (t / this.beatLength);
    }

    getBeatTime(beat) {
        return (
            this.firstBeat +
            beat * this.beatLength
        );
    }
}

class Timeline {
    constructor(element, {
        min = 0,
        max = 1,
        step = 0.001,
        onHover = null,
        onSeek = null,
        onSeekFinish = null
    } = {}) {
        this.element = element;
        this.min = min;
        this.max = max;
        this.step = step;
        this.onHover = onHover;
        this.onSeek = onSeek;
        this.onSeekFinish = onSeekFinish;
        this.value = min;
        this.playbackValue = min;
        this.lastPlaybackPercent = null;
        this.lastProgressPercent = null;
        this.dragging = false;
        this.isLive = false;
        this.bindEvents();
    }

    setRange(min, max) {
        if (!Number.isFinite(min) || !Number.isFinite(max)) return;
        if (max < min) [min, max] = [max, min];
        this.min = min;
        this.max = max;
        this.playbackValue = this.clamp(this.playbackValue);
        this.value = this.dragging ? this.clamp(this.value) : this.playbackValue;
        this.updatePlayback(this.playbackValue);
        if (!this.dragging) this.updateProgress(this.value);
    }

    getPercent(value) {
        const range = this.max - this.min;
        if (range <= 0) return 0;
        return (this.clamp(value) - this.min) / range * 100;
    }

    updatePlayback(value) {
        const percent = this.getPercent(value);
        if (percent !== this.lastPlaybackPercent) {
            this.element.style.setProperty(
                "--playback",
                `${percent}%`
            );
            this.lastPlaybackPercent = percent;
        }
    }

    setValue(value) {
        this.playbackValue = this.clamp(value);
        this.updatePlayback(this.playbackValue);
        if (!this.dragging) {
            this.value = this.playbackValue;
            this.updateProgress(this.value);
        }
    }

    getValue() {
        return this.value;
    }

    clamp(value) {
        if (!Number.isFinite(value)) return this.min;
        const step = Number.isFinite(this.step) && this.step > 0 ? this.step : 0.001;
        const clamped = Math.max(this.min, Math.min(this.max, value));
        return Math.max(
            this.min,
            Math.min(this.max, this.min + Math.round((clamped - this.min) / step) * step),
        );
    }

    getMouseValue(event) {
        const rect = this.element.getBoundingClientRect();
        if (!rect.width) {
            return this.min;
        }
        const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
        const percent = x / rect.width;
        return this.clamp(this.min + percent * (this.max - this.min));
    }

    updateProgress(value) {
        const percent = this.getPercent(value);
        if (percent !== this.lastProgressPercent) {
            this.element.style.setProperty(
                "--progress",
                `${percent}%`
            );
            this.lastProgressPercent = percent;
        }
    }

    updateHover(event) {
        const rect = this.element.getBoundingClientRect();
        if (!rect.width) return;
        const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
        const percent = x / rect.width;
        this.element.style.setProperty(
            "--hover",
            `${percent * 100}%`
        );
        if (!this.onHover) return;
        const value = this.clamp(this.min + percent * (this.max - this.min));
        this.onHover(this.isLive && value === this.max ? "Live" : value);
    }

    seek(event) {
        if (this.max <= this.min) return;
        this.value = this.getMouseValue(event);
        this.updateProgress(this.value);
        this.onSeek?.(this.value);
    }

    cancelSeek() {
        if (!this.dragging) return;
        this.dragging = false;
        this.value = this.clamp(this.playbackValue);
        this.updateProgress(this.value);
        this.onSeekFinish?.(this.value);
    }

    setLive(isLive) {
        this.isLive = Boolean(isLive);
        this.element.dataset.live = this.isLive ? "true" : "false";
    }

    bindEvents() {
        this.element.addEventListener("contextmenu", e => {
            e.preventDefault();
            if (this.dragging) {
                this.cancelSeek();
            }
        });

        this.element.addEventListener("pointerdown", e => {
            if (this.max <= this.min || !e.isPrimary || e.button !== 0) return;
            this.dragging = true;
            this.element.setPointerCapture(e.pointerId);
            this.seek(e);
        });

        this.element.addEventListener("pointermove", e => {
            this.updateHover(e);
            if (this.dragging) {
                this.seek(e);
            }
        });

        this.element.addEventListener("pointerup", e => {
            if (!this.dragging) return;
            this.seek(e);
            this.dragging = false;
            this.updatePlayback(this.value);
            this.updateProgress(this.value);
            if (this.onSeekFinish) {
                this.onSeekFinish(this.value);
            }
        });

        this.element.addEventListener("pointercancel", () => {
            if (this.dragging) this.cancelSeek();
        });

        this.element.addEventListener("pointerleave", () => {
            if (!this.dragging) {
                this.element.style.setProperty(
                    "--hover",
                    "0%"
                );
            }
        });
    }
}

class TapTempo {
    constructor(button, media, {
        timeout = 2000,
        minInterval = 120,
        maxInterval = 2000
    } = {}) {
        this.media = media;
        this.button = button;
        this.timeout = timeout;
        this.minInterval = minInterval;
        this.maxInterval = maxInterval;
        this.taps = [];
        this.timer = null;
        this.outputCallback = null;
        this.bpmChangeCallback = null;
        this.button.addEventListener("click", () => this.tap());
    }

    onOutput(callback) {
        this.outputCallback = callback;
        return this;
    }

    onBpmChange(callback) {
        this.bpmChangeCallback = callback;
        return this;
    }

    tap() {
        const now = performance.now();
        this.taps.push(now);
        clearTimeout(this.timer);
        if (this.taps.length >= 2) {
            const intervals = [];
            for (let i = 1; i < this.taps.length; i++) {
                const interval = this.taps[i] - this.taps[i - 1];
                if (interval >= this.minInterval && interval <= this.maxInterval) {
                    intervals.push(interval);
                }
            }
            if (intervals.length > 0) {
                const average = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
                const bpm = Math.round(60000 / average);
                this.bpmChangeCallback?.(Math.round(bpm / this.media.playbackRate));
            }
        }
        this.timer = setTimeout(() => {
            this.finish();
        }, this.timeout);
    }

    finish() {
        clearTimeout(this.timer);
        this.timer = null;
        if (this.taps.length < 2) {
            this.reset();
            return;
        }
        const intervals = [];
        for (let i = 1; i < this.taps.length; i++) {
            const interval = this.taps[i] - this.taps[i - 1];
            if (interval >= this.minInterval && interval <= this.maxInterval) {
                intervals.push(interval);
            }
        }
        if (intervals.length === 0) {
            this.reset();
            return;
        }
        const average = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
        const bpm = Math.round(60000 / average);
        this.outputCallback?.(bpm);
        this.reset();
    }

    reset() {
        clearTimeout(this.timer);
        this.timer = null;
        this.taps = [];
    }
}

class ListDragHandler {
    constructor({
        container,
        getItems,
        setItems,
        itemSelector,
        handleSelector = ".dragHandle",
        getElementKey,
        getItemKey,
        originalDraggingClass = "is-dragging-original",
        previewClass = "dragPreview",
        containerDraggingClass = "is-reordering",
        onReorder = null
    }) {
        if (
            !container ||
            typeof getItems !== "function" ||
            typeof setItems !== "function" ||
            !itemSelector ||
            typeof getElementKey !== "function" ||
            typeof getItemKey !== "function"
        ) {
            throw new TypeError("Invalid ListDragHandler configuration.");
        }

        this.container = container;
        this.getItems = getItems;
        this.setItems = setItems;
        this.itemSelector = itemSelector;
        this.handleSelector = handleSelector;
        this.getElementKey = getElementKey;
        this.getItemKey = getItemKey;
        this.originalDraggingClass = originalDraggingClass;
        this.previewClass = previewClass;
        this.containerDraggingClass = containerDraggingClass;
        this.onReorder = onReorder;
        this.drag = null;

        this.onPointerDown = this.onPointerDown.bind(this);
        this.onPointerMove = this.onPointerMove.bind(this);
        this.onPointerUp = this.onPointerUp.bind(this);
        this.onPointerCancel = this.onPointerCancel.bind(this);
        this.onKeyDown = this.onKeyDown.bind(this);

        container.addEventListener("pointerdown", this.onPointerDown);

        window.addEventListener("pointermove", this.onPointerMove);
        window.addEventListener("pointerup", this.onPointerUp);
        window.addEventListener("pointercancel", this.onPointerCancel);
        window.addEventListener("keydown", this.onKeyDown);
    }

    getElements() {
        return Array.from(this.container.children).filter(
            element => element.matches(this.itemSelector)
        );
    }

    onPointerDown(event) {
        if (this.drag || event.button !== 0) return;
        const handle = event.target.closest(this.handleSelector);

        if (!handle || !this.container.contains(handle)) return;
        const element = handle.closest(this.itemSelector);

        if (!element || !this.container.contains(element)) return;
        const key = this.getElementKey(element);
        const items = this.getItems();
        const oldIndex = items.findIndex(
            item => Object.is(this.getItemKey(item), key)
        );

        if (oldIndex === -1) return;
        if (key == null) return;

        event.preventDefault();

        const rect = element.getBoundingClientRect();
        const preview = element.cloneNode(true);

        preview.classList.add(this.previewClass);

        Object.assign(preview.style, {
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            left: `${rect.left}px`,
            top: `${rect.top}px`
        });

        element.classList.add(this.originalDraggingClass);
        document.body.appendChild(preview);

        this.drag = {
            element,
            preview,
            key,
            oldIndex,
            pointerId: event.pointerId,
            offsetX: event.clientX - rect.left,
            offsetY: event.clientY - rect.top
        };

        this.container.classList.add(
            this.containerDraggingClass
        );
    }

    onPointerMove(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointerId) return;
        const { element, preview } = drag;

        preview.style.left = `${event.clientX - drag.offsetX}px`;
        preview.style.top = `${event.clientY - drag.offsetY}px`;

        const siblings = this.getElements().filter(item => item !== element);
        let insertBefore = null;

        for (const sibling of siblings) {
            const rect = sibling.getBoundingClientRect();
            if (event.clientY < rect.top + rect.height / 2) {
                insertBefore = sibling;
                break;
            }
        }

        if (insertBefore) {
            if (element.nextElementSibling !== insertBefore) {
                this.container.insertBefore(element, insertBefore);
            }
        } else if (siblings.length && siblings[siblings.length - 1].nextElementSibling !== element) {
            this.container.appendChild(element);
        }
    }

    onPointerUp(event) {
        if (!this.drag || event.pointerId !== this.drag.pointerId) return;
        this.finishDrag(true);
    }

    onPointerCancel(event) {
        if (!this.drag || event.pointerId !== this.drag.pointerId) return;
        this.finishDrag(false);
    }

    onKeyDown(event) {
        if (event.key === "Escape" && this.drag) {
            this.finishDrag(false);
        }
    }

    finishDrag(commit) {
        const drag = this.drag;
        if (!drag) return;

        const { element, preview, key, oldIndex } = drag;

        preview.remove();
        element.classList.remove(this.originalDraggingClass);
        this.container.classList.remove(this.containerDraggingClass);
        this.drag = null;

        if (!commit) {
            this.restoreArrayOrder();
            return;
        }

        const elements = this.getElements();
        const items = this.getItems();
        const itemMap = new Map();

        for (const item of items) {
            const itemKey = this.getItemKey(item);
            if (itemKey == null || itemMap.has(itemKey)) {
                console.error("List items must have unique, non-null keys.");
                this.restoreArrayOrder();
                return;
            }
            itemMap.set(itemKey, item);
        }

        const elementKeys = elements.map(
            item => this.getElementKey(item)
        );

        if (
            elements.length !== items.length ||
            new Set(elementKeys).size !== elementKeys.length ||
            elementKeys.some(itemKey => !itemMap.has(itemKey))
        ) {
            console.error("DOM order could not be synchronised with the array.");
            this.restoreArrayOrder();
            return;
        }

        const reorderedItems = elementKeys.map(itemKey => itemMap.get(itemKey));
        const newIndex = elementKeys.findIndex(itemKey => Object.is(itemKey, key));
        this.setItems(reorderedItems);
        const delta = newIndex - oldIndex;

        if (delta !== 0 && this.onReorder) {
            this.onReorder({
                key,
                oldIndex,
                newIndex,
                movedUp: delta < 0,
                movedDown: delta > 0,
                positionsMoved: Math.abs(delta),
                items: reorderedItems
            });
        }
    }

    restoreArrayOrder() {
        for (const item of this.getItems()) {
            const key = this.getItemKey(item);
            const element = this.getElements().find(
                el => Object.is(this.getElementKey(el), key)
            );
            if (element) this.container.appendChild(element);
        }
    }

    destroy() {
        if (this.drag) this.finishDrag(false);
        this.container.removeEventListener("pointerdown", this.onPointerDown);
        window.removeEventListener("pointermove", this.onPointerMove);
        window.removeEventListener("pointerup", this.onPointerUp);
        window.removeEventListener("pointercancel", this.onPointerCancel);
        window.removeEventListener("keydown", this.onKeyDown);
    }
}
