// 北京兴15路 拟真音效与车载广播报站引擎
// 特性：广播级女声 MP3 无缝拼接 + 公交车厢顶部喇叭 EQ 与微混响滤镜 + 全套拟真机械/纯电音效
// 100% 兼容 iPad mini 2 (iOS 12.5.7 Safari 12) —— 使用回调式 decodeAudioData 与经典语法
(function (global) {
  'use strict';

  function BusAudioEngine() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.unlocked = false;
    this.muted = false;
    this.zhVoice = null;
    this.isSpeaking = false;

    // 车载广播扬声器（PA）总线节点
    this.paInput = null;
    this.paMasterGain = null;

    // 解码后的 MP3 AudioBuffer LRU 缓存（容量 36，确保常用车门/刷卡/临近站永驻内存零延迟）
    this.bufferCache = {};
    this.cacheOrder = [];
    this.maxCacheSize = 36;
    this.inflightRequests = {};

    // 当前正在播放的语音源、提示音振荡器与防乱序令牌
    this.activeVoiceSources = [];
    this.activeChimeNodes = [];
    this.chimeTimer = null;
    this.activeCardSource = null;
    this.activeHtmlAudio = null;
    this.voiceToken = 0;

    // 喇叭持续发声节点
    this.hornNodes = null;
    // 纯电牵引电机持续嗡鸣节点
    this.motorOsc1 = null;
    this.motorOsc2 = null;
    this.motorGain = null;
    this.motorFilter = null;

    this.isFileProtocol = !!(global.location && global.location.protocol === 'file:');

    this._initVoiceList();
  }

  BusAudioEngine.prototype._initVoiceList = function () {
    var self = this;
    if (!global.speechSynthesis) return;

    function pickVoice() {
      var voices = [];
      try {
        voices = global.speechSynthesis.getVoices() || [];
      } catch (e) {
        return;
      }
      if (!voices.length) return;
      var best = null;
      for (var i = 0; i < voices.length; i++) {
        var v = voices[i];
        var lang = (v.lang || '').toLowerCase();
        if (lang.indexOf('zh-cn') !== -1 || lang.indexOf('zh_cn') !== -1) {
          best = v;
          break;
        }
      }
      self.zhVoice = best;
    }

    pickVoice();
    if (typeof global.speechSynthesis.onvoiceschanged !== 'undefined') {
      global.speechSynthesis.onvoiceschanged = pickVoice;
    }
  };

  BusAudioEngine.prototype.unlock = function () {
    var AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (AudioCtx && !this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch (e) {
        this.ctx = null;
      }
    }
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && this.ctx.resume) {
        try {
          this.ctx.resume();
        } catch (e) {}
      }
      // iOS 12 必须播放 1 帧空 buffer 彻底解锁 WebAudio
      try {
        var emptyBuf = this.ctx.createBuffer(1, 1, 22050);
        var src = this.ctx.createBufferSource();
        src.buffer = emptyBuf;
        src.connect(this.ctx.destination);
        if (src.start) src.start(0);
      } catch (e) {}

      if (!this.noiseBuffer) {
        this._buildNoiseBuffer();
      }
      if (!this.paInput) {
        this._setupBusPASpeaker();
      }
      if (!this.motorOsc1) {
        this._setupEvMotor();
      }
    }

    this.unlocked = true;
  };

  // ==================== 公交车厢顶部广播扬声器 EQ + 微混响滤镜 ====================
  BusAudioEngine.prototype._setupBusPASpeaker = function () {
    if (!this.ctx) return;
    try {
      var ctx = this.ctx;
      var input = ctx.createGain();
      input.gain.value = 1.0;

      // 1. 高通 240Hz：滤去车顶小口径喇叭无法重放的浑浊超低频
      var hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 240;
      hp.Q.value = 0.7;

      // 2. 广播中高频增益 1750Hz (+3.5dB)：呈现公交报站标志性的清脆穿透感
      var presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 1750;
      presence.Q.value = 1.05;
      presence.gain.value = 3.5;

      // 3. 低通 4300Hz：柔和削去录音室超高频齿音，贴近真实公交扬声器音色
      var lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 4300;
      lp.Q.value = 0.75;

      // 4. 干湿分离 + 真实公交车厢短混响（约 0.20s 玻璃/车顶轻微反射）
      var dryGain = ctx.createGain();
      dryGain.gain.value = 0.88;

      var wetGain = ctx.createGain();
      wetGain.gain.value = 0.17;

      var convolver = ctx.createConvolver();
      convolver.buffer = this._buildCabinImpulseResponse(0.20);

      // 5. 动态压缩器：让播音在平板小喇叭上也清晰饱满、不破音
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 12;
      comp.ratio.value = 3.5;
      comp.attack.value = 0.008;
      comp.release.value = 0.16;

      var master = ctx.createGain();
      master.gain.value = 1.28;

      input.connect(hp);
      hp.connect(presence);
      presence.connect(lp);

      lp.connect(dryGain);
      dryGain.connect(comp);

      lp.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(comp);

      comp.connect(master);
      master.connect(ctx.destination);

      this.paInput = input;
      this.paMasterGain = master;
    } catch (e) {
      this.paInput = null;
    }
  };

  BusAudioEngine.prototype._buildCabinImpulseResponse = function (durationSec) {
    var ctx = this.ctx;
    var sr = ctx.sampleRate || 44100;
    var length = Math.floor(sr * durationSec);
    var impulse = ctx.createBuffer(1, length, sr);
    var ch = impulse.getChannelData(0);
    for (var i = 0; i < length; i++) {
      var t = i / length;
      // 快速衰减的早期车厢反射
      var env = Math.pow(1 - t, 3.2);
      ch[i] = (Math.random() * 2 - 1) * env * 0.6;
    }
    return impulse;
  };

  BusAudioEngine.prototype._buildNoiseBuffer = function () {
    if (!this.ctx) return;
    var sr = this.ctx.sampleRate || 44100;
    var length = sr * 1.5;
    var buffer = this.ctx.createBuffer(1, length, sr);
    var data = buffer.getChannelData(0);
    var last = 0;
    for (var i = 0; i < length; i++) {
      var white = Math.random() * 2 - 1;
      last = (last + 0.08 * white) / 1.08;
      data[i] = white * 0.55 + last * 1.8;
    }
    this.noiseBuffer = buffer;
  };

  BusAudioEngine.prototype._setupEvMotor = function () {
    if (!this.ctx) return;
    try {
      var osc1 = this.ctx.createOscillator();
      var osc2 = this.ctx.createOscillator();
      var filter = this.ctx.createBiquadFilter();
      var gain = this.ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.value = 90;
      osc2.frequency.value = 270;

      filter.type = 'lowpass';
      filter.frequency.value = 600;

      gain.gain.value = 0.0001;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);

      osc1.start(0);
      osc2.start(0);

      this.motorOsc1 = osc1;
      this.motorOsc2 = osc2;
      this.motorFilter = filter;
      this.motorGain = gain;
    } catch (e) {}
  };

  BusAudioEngine.prototype.setMuted = function (flag) {
    this.muted = !!flag;
    if (this.muted) {
      this.stopHorn();
      this.stopVoice();
      if (this.motorGain && this.ctx) {
        this.motorGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      }
    }
  };

  // ==================== MP3 音频包加载、缓存与无缝广播播放 ====================
  BusAudioEngine.prototype._cachePut = function (url, buffer) {
    if (!this.bufferCache[url]) {
      this.cacheOrder.push(url);
      while (this.cacheOrder.length > this.maxCacheSize) {
        var oldest = this.cacheOrder.shift();
        delete this.bufferCache[oldest];
      }
    }
    this.bufferCache[url] = buffer;
  };

  // 自动分析并记录 MP3 首尾静音区间（彻底消除 TTS MP3 开头 ~180ms 空白延迟！）
  BusAudioEngine.prototype._analyzeTrimBounds = function (buf) {
    if (!buf || !buf.length || !buf.getChannelData) return;
    try {
      var data = buf.getChannelData(0);
      var sr = buf.sampleRate || 24000;
      var step = Math.max(1, Math.floor(sr * 0.002)); // 2ms 步长快速扫描
      var threshold = 0.009;
      var startIdx = 0;
      var endIdx = data.length - 1;
      var i;
      for (i = 0; i < data.length; i += step) {
        if (Math.abs(data[i]) > threshold) {
          startIdx = Math.max(0, i - Math.floor(sr * 0.008));
          break;
        }
      }
      for (i = data.length - 1; i >= startIdx; i -= step) {
        if (Math.abs(data[i]) > threshold) {
          endIdx = Math.min(data.length - 1, i + Math.floor(sr * 0.025));
          break;
        }
      }
      buf._trimStart = startIdx / sr;
      buf._trimDur = Math.max(0.05, (endIdx - startIdx) / sr);
    } catch (e) {
      buf._trimStart = 0;
      buf._trimDur = buf.duration;
    }
  };

  BusAudioEngine.prototype._loadAudioBuffer = function (url, cb) {
    var self = this;
    if (this.bufferCache[url]) {
      cb(null, this.bufferCache[url]);
      return;
    }
    if (!this.ctx || this.isFileProtocol) {
      cb(new Error('no_webaudio_xhr'));
      return;
    }
    if (this.inflightRequests[url]) {
      this.inflightRequests[url].push(cb);
      return;
    }
    this.inflightRequests[url] = [cb];

    function finish(err, buf) {
      var waiters = self.inflightRequests[url] || [];
      delete self.inflightRequests[url];
      for (var i = 0; i < waiters.length; i++) {
        waiters[i](err, buf);
      }
    }

    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'arraybuffer';
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
          // 必须使用回调式 decodeAudioData 以完全兼容 iPad mini 2 (Safari 12)
          try {
            self.ctx.decodeAudioData(
              xhr.response,
              function (decoded) {
                self._analyzeTrimBounds(decoded);
                self._cachePut(url, decoded);
                finish(null, decoded);
              },
              function (err) {
                finish(err || new Error('decode_failed'));
              }
            );
          } catch (decodeErr) {
            finish(decodeErr);
          }
        } else {
          finish(new Error('http_' + xhr.status));
        }
      };
      xhr.onerror = function () {
        finish(new Error('xhr_network'));
      };
      xhr.send();
    } catch (e) {
      finish(e);
    }
  };

  // 后台预热即将用到的站点音频，确保进站/按键零延迟开播
  BusAudioEngine.prototype.prefetchUrls = function (urls) {
    if (!urls || !urls.length || !this.ctx || this.isFileProtocol) return;
    for (var i = 0; i < urls.length; i++) {
      var u = urls[i];
      if (u && !this.bufferCache[u] && !this.inflightRequests[u]) {
        this._loadAudioBuffer(u, function () {});
      }
    }
  };

  BusAudioEngine.prototype.stopVoice = function () {
    this.voiceToken++;
    this.isSpeaking = false;
    if (this.chimeTimer) {
      clearTimeout(this.chimeTimer);
      this.chimeTimer = null;
    }
    var i;
    for (i = 0; i < this.activeChimeNodes.length; i++) {
      try {
        this.activeChimeNodes[i].stop(0);
      } catch (e) {}
    }
    this.activeChimeNodes = [];

    for (i = 0; i < this.activeVoiceSources.length; i++) {
      try {
        this.activeVoiceSources[i].onended = null;
        this.activeVoiceSources[i].stop(0);
      } catch (e) {}
    }
    this.activeVoiceSources = [];

    if (this.activeHtmlAudio) {
      try {
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.currentTime = 0;
      } catch (e) {}
      this.activeHtmlAudio = null;
    }

    if (global.speechSynthesis) {
      try {
        global.speechSynthesis.cancel();
      } catch (e) {}
    }
  };

  // 播放一组无缝衔接的播音 MP3（可选先播“叮咚”前奏或短暂延迟，经过车载广播喇叭滤镜）
  BusAudioEngine.prototype.playBroadcastUrls = function (urls, withChime, fallbackText, usePAFilter, delayMs) {
    var self = this;
    if (this.muted) return;
    if (!urls || !urls.length) {
      if (fallbackText) this.speakFallback(fallbackText, true);
      return;
    }

    this.stopVoice();
    var myToken = this.voiceToken;
    var routeThroughPA = usePAFilter !== false;

    function startPlaybackNow() {
      if (self.muted || myToken !== self.voiceToken) return;

      if (self.isFileProtocol || !self.ctx) {
        self._playHtmlAudioSequence(urls, 0, myToken, fallbackText);
        return;
      }

      var loaded = new Array(urls.length);
      var remaining = urls.length;
      var failed = false;

      for (var i = 0; i < urls.length; i++) {
        (function (idx, u) {
          self._loadAudioBuffer(u, function (err, buf) {
            if (myToken !== self.voiceToken || failed) return;
            if (err || !buf) {
              failed = true;
              self._playHtmlAudioSequence(urls, 0, myToken, fallbackText);
              return;
            }
            loaded[idx] = buf;
            remaining--;
            if (remaining === 0) {
              self._scheduleDecodedBuffers(loaded, myToken, routeThroughPA);
            }
          });
        })(i, urls[i]);
      }
    }

    if (withChime) {
      this.playAnnouncementChime(startPlaybackNow, myToken);
    } else if (delayMs && delayMs > 0) {
      this.chimeTimer = setTimeout(function () {
        self.chimeTimer = null;
        startPlaybackNow();
      }, delayMs);
    } else {
      startPlaybackNow();
    }
  };

  BusAudioEngine.prototype._scheduleDecodedBuffers = function (buffers, myToken, routeThroughPA) {
    if (this.muted || myToken !== this.voiceToken || !this.ctx) return;
    var self = this;
    var ctx = this.ctx;
    if (ctx.state === 'suspended' && ctx.resume) {
      try { ctx.resume(); } catch (e) {}
    }

    var dest = routeThroughPA && this.paInput ? this.paInput : ctx.destination;
    var cursor = ctx.currentTime + 0.008;
    this.isSpeaking = true;
    this.activeVoiceSources = [];

    for (var i = 0; i < buffers.length; i++) {
      var buf = buffers[i];
      var trimStart = typeof buf._trimStart === 'number' ? buf._trimStart : 0;
      var trimDur = typeof buf._trimDur === 'number' ? buf._trimDur : buf.duration;
      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(dest);
      src.start(cursor, trimStart, trimDur);
      this.activeVoiceSources.push(src);
      cursor += trimDur + 0.06;

      if (i === buffers.length - 1) {
        src.onended = function () {
          if (myToken === self.voiceToken) {
            self.isSpeaking = false;
            self.activeVoiceSources = [];
          }
        };
      }
    }
  };

  BusAudioEngine.prototype._playHtmlAudioSequence = function (urls, idx, myToken, fallbackText) {
    var self = this;
    if (this.muted || myToken !== this.voiceToken) return;
    if (idx >= urls.length) {
      this.isSpeaking = false;
      this.activeHtmlAudio = null;
      return;
    }
    try {
      var el = new Audio(urls[idx]);
      this.activeHtmlAudio = el;
      this.isSpeaking = true;
      el.onended = function () {
        if (myToken !== self.voiceToken) return;
        self._playHtmlAudioSequence(urls, idx + 1, myToken, fallbackText);
      };
      el.onerror = function () {
        if (myToken !== self.voiceToken) return;
        self.isSpeaking = false;
        if (fallbackText) self.speakFallback(fallbackText, true);
      };
      var p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {
          if (myToken === self.voiceToken && fallbackText) {
            self.speakFallback(fallbackText, true);
          }
        });
      }
    } catch (e) {
      if (fallbackText) this.speakFallback(fallbackText, true);
    }
  };

  // 短提示音叠加播放（精准 Web Audio 时钟调度 + 裁切前导静音，彻底零延迟！）
  BusAudioEngine.prototype.playShortVoiceUrl = function (url, startAtTime, allowOverlap) {
    if (this.muted || !url) return;
    if (!allowOverlap && this.isSpeaking) return;
    var self = this;
    if (!this.ctx || this.isFileProtocol) {
      try {
        var a = new Audio(url);
        a.play();
      } catch (e) {}
      return;
    }
    this._loadAudioBuffer(url, function (err, buf) {
      if (err || !buf || self.muted || !self.ctx) return;
      if (!allowOverlap && self.isSpeaking) return;
      try {
        if (self.activeCardSource) {
          try { self.activeCardSource.stop(0); } catch (e) {}
          self.activeCardSource = null;
        }
        var src = self.ctx.createBufferSource();
        var gain = self.ctx.createGain();
        gain.gain.value = 1.05;
        src.buffer = buf;
        src.connect(gain);
        gain.connect(self.ctx.destination);
        var when = Math.max(self.ctx.currentTime, startAtTime || self.ctx.currentTime);
        var trimStart = typeof buf._trimStart === 'number' ? buf._trimStart : 0;
        var trimDur = typeof buf._trimDur === 'number' ? buf._trimDur : buf.duration;
        src.start(when, trimStart, trimDur);
        self.activeCardSource = src;
        src.onended = function () {
          if (self.activeCardSource === src) self.activeCardSource = null;
        };
      } catch (e) {}
    });
  };

  // 兜底浏览器 TTS（仅当音频文件不可用时启用）
  BusAudioEngine.prototype.speakFallback = function (text, priority) {
    var self = this;
    if (this.muted || !text || !global.speechSynthesis) return;
    if (!priority && this.isSpeaking) return;
    try {
      global.speechSynthesis.cancel();
      var utter = new global.SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      if (this.zhVoice) utter.voice = this.zhVoice;
      utter.rate = 0.96;
      this.isSpeaking = true;
      utter.onend = function () { self.isSpeaking = false; };
      utter.onerror = function () { self.isSpeaking = false; };
      global.speechSynthesis.speak(utter);
    } catch (e) {
      this.isSpeaking = false;
    }
  };

  // ==================== 车辆拟真机械与纯电音效 ====================

  // 中车电动纯电牵引电机 IGBT 嗡鸣
  BusAudioEngine.prototype.updateEvMotor = function (absSpeedKmh, isAccelerating, isBraking) {
    if (!this.ctx || !this.motorGain || !this.motorOsc1) return;
    var now = this.ctx.currentTime;
    if (this.muted || absSpeedKmh < 0.8) {
      this.motorGain.gain.setTargetAtTime(0.0001, now, 0.08);
      return;
    }
    var ratio = Math.min(absSpeedKmh / 55, 1);
    var baseFreq = 95 + ratio * 255;
    var harmonicFreq = isBraking ? baseFreq * 2.5 : baseFreq * 3.0;
    var vol = 0.011 + ratio * 0.020 + (isAccelerating ? 0.011 : 0) + (isBraking ? 0.008 : 0);

    this.motorOsc1.frequency.setTargetAtTime(baseFreq, now, 0.08);
    this.motorOsc2.frequency.setTargetAtTime(harmonicFreq, now, 0.08);
    this.motorFilter.frequency.setTargetAtTime(420 + ratio * 950, now, 0.1);
    this.motorGain.gain.setTargetAtTime(vol, now, 0.08);
  };

  // 1. 拧钥匙 / 纯电公交高压通电自检音效
  BusAudioEngine.prototype.playIgnitionChime = function () {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var notes = [523.25, 659.25, 783.99, 1046.5];
    for (var i = 0; i < notes.length; i++) {
      var osc = this.ctx.createOscillator();
      var g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], now + i * 0.085);
      g.gain.setValueAtTime(0.001, now + i * 0.085);
      g.gain.linearRampToValueAtTime(0.11, now + i * 0.085 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.085 + 0.36);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now + i * 0.085);
      osc.stop(now + i * 0.085 + 0.38);
    }
  };

  // 2. 经典北京公交“叮——咚——”报站前奏音（支持连点防叠加、走车载喇叭滤镜）
  BusAudioEngine.prototype.playAnnouncementChime = function (onDone, expectedToken) {
    var self = this;
    if (this.muted || !this.ctx) {
      if (onDone) {
        this.chimeTimer = setTimeout(function () {
          self.chimeTimer = null;
          if (expectedToken === undefined || expectedToken === self.voiceToken) onDone();
        }, 80);
      }
      return;
    }
    if (this.ctx.state === 'suspended' && this.ctx.resume) {
      try { this.ctx.resume(); } catch (e) {}
    }
    var now = this.ctx.currentTime;
    var dest = this.paInput || this.ctx.destination;
    var chimeNotes = [
      { freq: 783.99, start: 0, dur: 0.42 },   // G5 叮
      { freq: 659.25, start: 0.28, dur: 0.58 } // E5 咚
    ];
    for (var i = 0; i < chimeNotes.length; i++) {
      var n = chimeNotes[i];
      var o1 = this.ctx.createOscillator();
      var o2 = this.ctx.createOscillator();
      var g = this.ctx.createGain();
      var g2 = this.ctx.createGain();
      o1.type = 'sine';
      o2.type = 'triangle';
      o1.frequency.setValueAtTime(n.freq, now + n.start);
      o2.frequency.setValueAtTime(n.freq * 2, now + n.start);
      g2.gain.value = 0.16;

      g.gain.setValueAtTime(0.001, now + n.start);
      g.gain.linearRampToValueAtTime(0.16, now + n.start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);

      o1.connect(g);
      o2.connect(g2);
      g2.connect(g);
      g.connect(dest);

      o1.start(now + n.start);
      o2.start(now + n.start);
      o1.stop(now + n.start + n.dur + 0.02);
      o2.stop(now + n.start + n.dur + 0.02);
      this.activeChimeNodes.push(o1, o2);
    }
    if (onDone) {
      this.chimeTimer = setTimeout(function () {
        self.chimeTimer = null;
        if (!self.muted && (expectedToken === undefined || expectedToken === self.voiceToken)) {
          onDone();
        }
      }, 540);
    }
  };

  // 3. 气动车门开关声（气压放气“呲——” + 机械声 + 安全蜂鸣“嘀嘀”）
  BusAudioEngine.prototype.playDoorPneumatic = function (isOpening) {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;

    if (this.noiseBuffer) {
      var src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      var filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.8;
      filter.frequency.setValueAtTime(isOpening ? 2200 : 1650, now);
      filter.frequency.exponentialRampToValueAtTime(isOpening ? 650 : 480, now + 0.55);

      var gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.002, now + 0.62);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.65);
    }

    var thud = this.ctx.createOscillator();
    var thudGain = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(115, now + 0.48);
    thud.frequency.exponentialRampToValueAtTime(42, now + 0.64);
    thudGain.gain.setValueAtTime(0.001, now + 0.48);
    thudGain.gain.linearRampToValueAtTime(0.18, now + 0.50);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
    thud.connect(thudGain);
    thudGain.connect(this.ctx.destination);
    thud.start(now + 0.48);
    thud.stop(now + 0.66);

    var beepCount = isOpening ? 2 : 3;
    for (var i = 0; i < beepCount; i++) {
      var t = now + 0.06 + i * 0.16;
      var osc = this.ctx.createOscillator();
      var g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isOpening ? 1680 : 1960, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.10);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.11);
    }
  };

  // 4. 转向灯继电器“咔哒”声
  BusAudioEngine.prototype.playTurnClick = function (isOnPhase) {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isOnPhase ? 1280 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(isOnPhase ? 320 : 220, now + 0.028);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isOnPhase ? 0.14 : 0.10, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  };

  // 5. 实体翘板开关“啪嗒”声
  BusAudioEngine.prototype.playSwitchClick = function () {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.025);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  };

  // 6. 北京市政交通一卡通刷卡声“嘀！”+ 零延迟真实女声（WebAudio 硬件时钟精准紧接）
  BusAudioEngine.prototype.playICCard = function (cardObj, voiceUrl, forceVoice) {
    if (this.muted || !this.ctx) return;
    if (this.ctx.state === 'suspended' && this.ctx.resume) {
      try { this.ctx.resume(); } catch (e) {}
    }
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2380, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.15, now + 0.004);
    g.gain.setValueAtTime(0.14, now + 0.075);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);

    if (voiceUrl) {
      // 紧贴“嘀！”声结束瞬间（+0.115s）由硬件时钟触发裁切后的人声，零卡顿无延迟！
      this.playShortVoiceUrl(voiceUrl, now + 0.115, !!forceVoice);
    }
  };

  // 7. 公交车双音气喇叭
  BusAudioEngine.prototype.startHorn = function () {
    if (this.muted || !this.ctx || this.hornNodes) return;
    var now = this.ctx.currentTime;

    var osc1 = this.ctx.createOscillator();
    var osc2 = this.ctx.createOscillator();
    var osc3 = this.ctx.createOscillator();
    var filter = this.ctx.createBiquadFilter();
    var gain = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc3.type = 'triangle';
    osc1.frequency.setValueAtTime(288, now);
    osc2.frequency.setValueAtTime(362, now);
    osc3.frequency.setValueAtTime(144, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1150, now);
    filter.Q.value = 1.4;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.035);

    osc1.connect(filter);
    osc2.connect(filter);
    osc3.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);

    this.hornNodes = { osc1: osc1, osc2: osc2, osc3: osc3, gain: gain };
  };

  BusAudioEngine.prototype.stopHorn = function () {
    if (!this.hornNodes || !this.ctx) return;
    var now = this.ctx.currentTime;
    var nodes = this.hornNodes;
    this.hornNodes = null;
    try {
      nodes.gain.gain.cancelScheduledValues(now);
      nodes.gain.gain.setValueAtTime(nodes.gain.gain.value || 0.12, now);
      nodes.gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      nodes.osc1.stop(now + 0.10);
      nodes.osc2.stop(now + 0.10);
      nodes.osc3.stop(now + 0.10);
    } catch (e) {}
  };

  // 8. 刹车停稳气刹放气“噗呲”声
  BusAudioEngine.prototype.playBrakeHiss = function () {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    var now = this.ctx.currentTime;
    var src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    var filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1400;

    var g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.26);
  };

  // 9. 雨刷刮水柔和声
  BusAudioEngine.prototype.playWiperSwoosh = function () {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    var now = this.ctx.currentTime;
    var src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    var filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.5;
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.linearRampToValueAtTime(620, now + 0.14);
    filter.frequency.linearRampToValueAtTime(280, now + 0.30);

    var g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.10);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.34);
  };

  // 10. 倒车蜂鸣提示“嘀——”
  BusAudioEngine.prototype.playReverseBeep = function () {
    if (this.muted || !this.ctx) return;
    var now = this.ctx.currentTime;
    var osc = this.ctx.createOscillator();
    var g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1450, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.01);
    g.gain.setValueAtTime(0.085, now + 0.22);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.30);
  };

  global.BusAudioEngine = BusAudioEngine;
})(window);
