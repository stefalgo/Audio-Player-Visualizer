class AudioEffect {
    constructor(ctx) {
        this.ctx = ctx;
        this.input = ctx.createGain();
        this.output = ctx.createGain();

    }

    connect(node) {
        this.output.connect(node);
        return node;
    }

    disconnect() {
        try {
            this.output.disconnect();
        } catch { }
    }

    destroy() {
        try {
            this.input.disconnect();
        } catch { }

        try {
            this.output.disconnect();
        } catch { }
    }
}

class EffectChain {
    constructor(ctx) {
        this.ctx = ctx;
        this.input = ctx.createGain();
        this.output = ctx.createGain();
        this.effects = [];
    }

    add(name, effect) {
        const previous = this.effects.length > 0 ? this.effects[this.effects.length - 1].effect.output : this.input;
        previous.connect(effect.input);
        this.effects.push({
            name,
            effect
        });
        return effect;
    }

    get(name) {
        return this.effects.find(e => e.name === name)?.effect ?? null;
    }

    connectOutput() {
        try {
            this.output.disconnect();
        } catch { }
        const last = this.effects.length > 0 ? this.effects[this.effects.length - 1].effect.output : this.input;
        last.connect(this.output);
    }

    connectInput(node) {
        node.connect(this.input);
    }

    forEach(callback) {
        this.effects.forEach(callback);
    }

    [Symbol.iterator]() {
        return this.effects.values();
    }

    destroy() {
        this.effects.forEach(({ effect }) => {
            effect.destroy();
        });
        this.effects.length = 0;
        try { this.input.disconnect(); } catch { }
    }
}

class EqualizerEffect extends AudioEffect {
    constructor(ctx, bands, gains = []) {
        super(ctx);
        this.filters = [];
        this.input.disconnect();
        let node = this.input;
        bands.forEach((freq, i) => {
            const filter = ctx.createBiquadFilter();
            filter.type = "peaking";
            filter.frequency.value = freq;
            filter.Q.value = 2;
            filter.gain.value = gains[i] ?? 0;
            node.connect(filter);
            node = filter;
            this.filters.push(filter);
        });
        node.connect(this.output);
    }

    setBand(index, gain) {
        if (this.filters[index]) {
            this.filters[index].gain.value = gain;
        }
    }

    destroy() {
        this.filters.forEach(filter => {
            try {
                filter.disconnect();
            } catch { }
        });
        this.filters.length = 0;
        super.destroy();
    }
}

class ReverbEffect extends AudioEffect {
    constructor(ctx, duration = 2.5, decay = 2) {
        super(ctx);
        this.input.disconnect();

        this.convolver = ctx.createConvolver();
        this.predelay = ctx.createDelay(0.25);
        this.lowCut = ctx.createBiquadFilter();
        this.lowCut.type = "highpass";
        this.lowCut.frequency.value = 150;
        this.lowCut.Q.value = 0.707;
        this.damping = ctx.createBiquadFilter();
        this.damping.type = "lowpass";
        this.damping.frequency.value = 8000;
        this.damping.Q.value = 0.707;

        this.dryGain = ctx.createGain();
        this.reverbGain = ctx.createGain();
        this.dryGain.gain.value = 1;
        this.reverbGain.gain.value = 0;

        this.duration = duration;
        this.decay = decay;
        this.defaultSettings = {
            duration,
            decay,
            predelayTime: 0.025,
            dampingFrequency: 8000,
            lowCutFrequency: 150,
            amount: 25,
            enabled: false
        };
        this.predelayTime = 0.025;
        this.dampingFrequency = 8000;
        this.lowCutFrequency = 150;
        this.amount = 25;
        this.enabled = false;
        this.impulseUpdateTimer = null;
        this.impulseGeneration = 0;

        this.predelay.delayTime.value = this.predelayTime;
        this.convolver.buffer = this.createImpulseResponse(ctx, duration, decay);

        this.input.connect(this.dryGain);
        this.dryGain.connect(this.output);
        this.input.connect(this.predelay);
        this.predelay.connect(this.convolver);
        this.convolver.connect(this.lowCut);
        this.lowCut.connect(this.damping);
        this.damping.connect(this.reverbGain);
        this.reverbGain.connect(this.output);

        this.setMix(this.amount);
        this.setEnabled(this.enabled);
    }

    createImpulseResponse(ctx, duration, decay) {
        const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
        const impulse = ctx.createBuffer(2, length, ctx.sampleRate);

        for (let channel = 0; channel < 2; channel++) {
            const data = impulse.getChannelData(channel);
            const envelopeStep = Math.pow(1 - 1 / length, decay);
            let envelope = 1;
            for (let i = 0; i < length; i++) {
                data[i] = (Math.random() * 2 - 1) * envelope;
                envelope *= envelopeStep;
            }
            this.addEarlyReflections(data, ctx.sampleRate, channel);
        }
        return impulse;
    }

    addEarlyReflections(data, sampleRate, channel) {
        const reflections = [
            [0.012, 0.7],
            [0.023, -0.55],
            [0.037, 0.42]
        ];
        const channelOffset = channel === 0 ? 0 : 0.003;
        reflections.forEach(([time, gain]) => {
            const index = Math.round((time + channelOffset) * sampleRate);
            if (index < data.length) {
                data[index] += gain;
            }
        });
    }

    setMix(percent) {
        this.amount = percent;
        if (!this.enabled) {
            this.dryGain.gain.value = 1;
            this.reverbGain.gain.value = 0;
            return;
        }

        const mix = percent / 100;
        this.dryGain.gain.value = Math.cos(mix * Math.PI * 0.5);
        this.reverbGain.gain.value = Math.sin(mix * Math.PI * 0.5);
    }

    setAmount(percent) {
        this.setMix(percent);
    }

    regenerateImpulse() {
        const generation = ++this.impulseGeneration;
        const sampleRate = this.ctx.sampleRate;
        const length = Math.max(1, Math.floor(sampleRate * this.duration));
        const impulse = this.ctx.createBuffer(2, length, sampleRate);
        const envelopeStep = Math.pow(1 - 1 / length, this.decay);
        const chunkSize = 32768;
        let channel = 0;
        let position = 0;

        const fillChunk = () => {
            if (generation !== this.impulseGeneration) return;

            const data = impulse.getChannelData(channel);
            const end = Math.min(position + chunkSize, length);
            let envelope = Math.pow(1 - position / length, this.decay);
            for (let i = position; i < end; i++) {
                data[i] = (Math.random() * 2 - 1) * envelope;
                envelope *= envelopeStep;
            }
            position = end;

            if (position < length) {
                setTimeout(fillChunk, 0);
                return;
            }

            this.addEarlyReflections(data, sampleRate, channel);
            channel++;
            position = 0;
            if (channel < 2) {
                setTimeout(fillChunk, 0);
            } else if (generation === this.impulseGeneration) {
                this.convolver.buffer = impulse;
            }
        };

        fillChunk();
    }

    scheduleImpulseRegeneration() {
        this.impulseGeneration++;
        clearTimeout(this.impulseUpdateTimer);
        this.impulseUpdateTimer = setTimeout(() => {
            this.impulseUpdateTimer = null;
            this.regenerateImpulse();
        }, 180);
    }

    setDuration(duration) {
        this.duration = Math.max(0.1, duration);
        this.scheduleImpulseRegeneration();
    }

    setDecay(decay) {
        this.decay = Math.max(0.1, decay);
        this.scheduleImpulseRegeneration();
    }

    setPredelay(milliseconds) {
        this.predelayTime = Math.max(0, milliseconds) / 1000;
        this.predelay.delayTime.setTargetAtTime(
            this.predelayTime,
            this.ctx.currentTime,
            0.01
        );
    }

    setDamping(frequency) {
        this.dampingFrequency = Math.max(200, frequency);
        this.damping.frequency.setTargetAtTime(
            this.dampingFrequency,
            this.ctx.currentTime,
            0.01
        );
    }

    setLowCut(frequency) {
        this.lowCutFrequency = Math.max(20, frequency);
        this.lowCut.frequency.setTargetAtTime(
            this.lowCutFrequency,
            this.ctx.currentTime,
            0.01
        );
    }

    setEnabled(enabled) {
        this.enabled = enabled;
        this.setMix(this.amount);
    }

    resetToDefaults() {
        this.setDuration(this.defaultSettings.duration);
        this.setDecay(this.defaultSettings.decay);
        this.setPredelay(this.defaultSettings.predelayTime * 1000);
        this.setDamping(this.defaultSettings.dampingFrequency);
        this.setLowCut(this.defaultSettings.lowCutFrequency);
        this.setAmount(this.defaultSettings.amount);
        this.setEnabled(this.defaultSettings.enabled);
    }

    getControls() {
        return [
            {
                type: "checkbox",
                label: "Reverb",
                value: this.enabled,
                onChange: value => this.setEnabled(value)
            },
            {
                type: "button",
                label: "Reset",
                onClick: () => this.resetToDefaults()
            },
            {
                type: "slider",
                label: "Mix",
                unit: "%",
                min: 0,
                max: 100,
                step: 1,
                value: this.amount,
                onChange: value => this.setAmount(value)
            },
            {
                type: "slider",
                label: "Room size",
                advanced: true,
                unit: " s",
                min: 0.1,
                max: 10,
                step: 0.1,
                value: this.duration,
                formatValue: value => `${value.toFixed(1)} s`,
                onChange: value => this.setDuration(value)
            },
            {
                type: "slider",
                label: "Decay",
                advanced: true,
                min: 0.5,
                max: 8,
                step: 0.1,
                value: this.decay,
                formatValue: value => value.toFixed(1),
                onChange: value => this.setDecay(value)
            },
            {
                type: "slider",
                label: "Pre-delay",
                advanced: true,
                unit: " ms",
                min: 0,
                max: 250,
                step: 1,
                value: this.predelayTime * 1000,
                onChange: value => this.setPredelay(value)
            },
            {
                type: "slider",
                label: "Low cut",
                advanced: true,
                unit: " Hz",
                min: 20,
                max: 500,
                step: 10,
                value: this.lowCutFrequency,
                onChange: value => this.setLowCut(value)
            },
            {
                type: "slider",
                label: "High damping",
                advanced: true,
                unit: " Hz",
                min: 200,
                max: 20000,
                step: 100,
                value: this.dampingFrequency,
                formatValue: value => value >= 1000
                    ? `${(value / 1000).toFixed(1)} kHz`
                    : `${value} Hz`,
                onChange: value => this.setDamping(value)
            }
        ];
    }

    destroy() {
        clearTimeout(this.impulseUpdateTimer);
        this.impulseGeneration++;
        try { this.predelay.disconnect(); } catch { }
        try { this.lowCut.disconnect(); } catch { }
        try { this.damping.disconnect(); } catch { }
        try { this.dryGain.disconnect(); } catch { }
        try { this.convolver.disconnect(); } catch { }
        try { this.reverbGain.disconnect(); } catch { }
        super.destroy();
    }
}

class CompressorEffect extends AudioEffect {
    constructor(ctx) {
        super(ctx);
        this.compressor = ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -12;
        this.compressor.knee.value = 20;
        this.compressor.ratio.value = 8;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.25;
        this.makeupGain = ctx.createGain();
        this.makeupGain.gain.value = 1;
        this.threshold = -12;
        this.knee = 20;
        this.ratio = 8;
        this.attack = 0.003;
        this.release = 0.25;
        this.makeupGainDb = 0;
        this.defaultSettings = {
            threshold: -12,
            knee: 20,
            ratio: 8,
            attack: 0.003,
            release: 0.25,
            makeupGainDb: 0,
            enabled: true
        };
        this.enabled = true;
        this.setEnabled(this.enabled);
    }

    setParameter(param, value, min, max) {
        const clampedValue = Math.min(max, Math.max(min, value));
        param.setTargetAtTime(clampedValue, this.ctx.currentTime, 0.015);
        return clampedValue;
    }

    setThreshold(value) {
        this.threshold = this.setParameter(this.compressor.threshold, value, -60, 0);
    }

    setKnee(value) {
        this.knee = this.setParameter(this.compressor.knee, value, 0, 40);
    }

    setRatio(value) {
        this.ratio = this.setParameter(this.compressor.ratio, value, 1, 20);
    }

    setAttack(milliseconds) {
        this.attack = this.setParameter(
            this.compressor.attack,
            milliseconds / 1000,
            0.001,
            1
        );
    }

    setRelease(milliseconds) {
        this.release = this.setParameter(
            this.compressor.release,
            milliseconds / 1000,
            0.01,
            1
        );
    }

    setMakeupGain(decibels) {
        this.makeupGainDb = Math.min(12, Math.max(0, decibels));
        this.makeupGain.gain.setTargetAtTime(
            Math.pow(10, this.makeupGainDb / 20),
            this.ctx.currentTime,
            0.015
        );
    }

    setEnabled(enabled) {
        this.enabled = enabled;
        this.input.disconnect();
        this.compressor.disconnect();
        this.makeupGain.disconnect();
        if (enabled) {
            this.input.connect(this.compressor);
            this.compressor.connect(this.makeupGain);
            this.makeupGain.connect(this.output);
        } else {
            this.input.connect(this.output);
        }
    }

    resetToDefaults() {
        this.setThreshold(this.defaultSettings.threshold);
        this.setKnee(this.defaultSettings.knee);
        this.setRatio(this.defaultSettings.ratio);
        this.setAttack(this.defaultSettings.attack * 1000);
        this.setRelease(this.defaultSettings.release * 1000);
        this.setMakeupGain(this.defaultSettings.makeupGainDb);
        this.setEnabled(this.defaultSettings.enabled);
    }

    getControls() {
        return [
            {
                type: "checkbox",
                label: "Compressor",
                value: this.enabled,
                onChange: value => this.setEnabled(value)
            },
            {
                type: "button",
                label: "Reset",
                onClick: () => this.resetToDefaults()
            },
            {
                type: "slider",
                label: "Threshold",
                advanced: true,
                unit: " dB",
                min: -60,
                max: 0,
                step: 1,
                value: this.threshold,
                onChange: value => this.setThreshold(value)
            },
            {
                type: "slider",
                label: "Knee",
                advanced: true,
                unit: " dB",
                min: 0,
                max: 40,
                step: 1,
                value: this.knee,
                onChange: value => this.setKnee(value)
            },
            {
                type: "slider",
                label: "Ratio",
                advanced: true,
                unit: ":1",
                min: 1,
                max: 20,
                step: 0.1,
                value: this.ratio,
                formatValue: value => `${value.toFixed(1)}:1`,
                onChange: value => this.setRatio(value)
            },
            {
                type: "slider",
                label: "Attack",
                advanced: true,
                unit: " ms",
                min: 1,
                max: 1000,
                step: 1,
                value: this.attack * 1000,
                onChange: value => this.setAttack(value)
            },
            {
                type: "slider",
                label: "Release",
                advanced: true,
                unit: " ms",
                min: 10,
                max: 1000,
                step: 1,
                value: this.release * 1000,
                onChange: value => this.setRelease(value)
            },
            {
                type: "slider",
                label: "Make-up gain",
                advanced: true,
                min: 0,
                max: 12,
                step: 0.5,
                value: this.makeupGainDb,
                formatValue: value => `${value.toFixed(1)} dB`,
                onChange: value => this.setMakeupGain(value)
            }
        ];
    }

    destroy() {
        try { this.compressor.disconnect(); } catch { }
        try { this.makeupGain.disconnect(); } catch { }
        super.destroy();
    }
}

class FrequencyFilterEffect extends AudioEffect {
    constructor(ctx, minFrequency = 100, maxFrequency = 2000) {
        super(ctx);

        this.input.disconnect();
        this.highPass = ctx.createBiquadFilter();
        this.highPass.type = "highpass";
        this.highPass.Q.value = Math.SQRT1_2;

        this.lowPass = ctx.createBiquadFilter();
        this.lowPass.type = "lowpass";
        this.lowPass.Q.value = Math.SQRT1_2;

        this.input.connect(this.highPass);
        this.highPass.connect(this.lowPass);
        this.lowPass.connect(this.output);

        this.enabled = false;
        this.minFrequency = minFrequency;
        this.maxFrequency = maxFrequency;
        this.defaultSettings = {
            minFrequency,
            maxFrequency,
            enabled: false
        };

        this.setFrequencies(minFrequency, maxFrequency);
        this.setEnabled(false);
    }

    setFrequencies(minFrequency, maxFrequency) {
        const nyquist = this.ctx.sampleRate / 2;
        const min = Math.max(10, Math.min(minFrequency, nyquist));
        const max = Math.max(10, Math.min(maxFrequency, nyquist));

        this.minFrequency = Math.min(min, max);
        this.maxFrequency = Math.max(min, max);

        const now = this.ctx.currentTime;

        this.highPass.frequency.setTargetAtTime(
            this.minFrequency,
            now,
            0.015
        );

        this.lowPass.frequency.setTargetAtTime(
            this.maxFrequency,
            now,
            0.015
        );
    }

    setMinFrequency(value) {
        this.setFrequencies(value, this.maxFrequency);
    }

    setMaxFrequency(value) {
        this.setFrequencies(this.minFrequency, value);
    }

    setEnabled(enabled) {
        this.enabled = enabled;
        const now = this.ctx.currentTime;
        if (enabled) {
            this.input.disconnect();
            this.input.connect(this.highPass);
        } else {
            this.input.disconnect();
            this.input.connect(this.output);
        }
    }

    resetToDefaults() {
        this.setFrequencies(
            this.defaultSettings.minFrequency,
            this.defaultSettings.maxFrequency
        );
        this.setEnabled(this.defaultSettings.enabled);
    }

    getControls() {
        return [
            {
                type: "checkbox",
                label: "Frequency Filter",
                value: this.enabled,
                onChange: value => this.setEnabled(value)
            },
            {
                type: "button",
                label: "Reset",
                onClick: () => this.resetToDefaults()
            },
            {
                type: "slider",
                label: "Low cutoff",
                unit: " Hz",
                min: 20,
                max: 2000,
                step: 10,
                value: this.minFrequency,
                onChange: value => this.setMinFrequency(value)
            },
            {
                type: "slider",
                label: "High cutoff",
                unit: " Hz",
                min: 100,
                max: Math.min(20000, this.ctx.sampleRate / 2),
                step: 50,
                value: this.maxFrequency,
                onChange: value => this.setMaxFrequency(value)
            }
        ];
    }

    destroy() {
        try { this.highPass.disconnect(); } catch { }
        try { this.lowPass.disconnect(); } catch { }
        super.destroy();
    }
}
