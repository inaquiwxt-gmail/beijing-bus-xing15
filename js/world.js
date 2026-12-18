// 北京兴15路 2.5D 亦庄实景全景背景 + 动态道路、蓝底悬臂路牌、自动驾驶彩蛋车、公交站台、雨刷与后视镜渲染引擎
// 100% 兼容 iPad mini 2 (iOS 12 Safari) —— 无 ctx.roundRect、无现代私有语法、控制 DPR 保证 60fps
(function (global) {
  'use strict';

  function roundRectPath(ctx, x, y, w, h, r) {
    var rad = Math.min(r, w / 2, h / 2);
    if (rad < 0) rad = 0;
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  // 根据当前站点自动匹配最贴切的北京亦庄/大兴实景全景图
  function pickBackdropScene(station) {
    if (!station) return 'core';
    var n = station.name || '';
    if (n.indexOf('富源里') !== -1 || n.indexOf('小白羊') !== -1) {
      return 'fuyuanli';
    }
    if (
      n.indexOf('麋鹿苑') !== -1 ||
      n.indexOf('敬老院') !== -1 ||
      n.indexOf('体育中心') !== -1 ||
      n.indexOf('实验学校') !== -1 ||
      n.indexOf('贵园') !== -1 ||
      n.indexOf('老年活动') !== -1 ||
      station.zone === 'park'
    ) {
      return 'park';
    }
    if (
      station.zone === 'tech' ||
      n.indexOf('中芯国际') !== -1 ||
      n.indexOf('宏达') !== -1 ||
      n.indexOf('创业园') !== -1 ||
      n.indexOf('宝马') !== -1 ||
      n.indexOf('药业') !== -1 ||
      n.indexOf('运成街') !== -1
    ) {
      return 'tech';
    }
    // 亦庄桥、地铁旧宫、荣华路/天华北路、开发区管委会、万源街、富源里及大兴核心段默认呈现亦庄核心实景
    return 'core';
  }

  // 根据当前站点返回真实的北京亦庄/大兴蓝底悬臂指路牌内容
  function getRoadGantryText(station) {
    if (!station) return { main: '↑ 西环北路 · 贵园南里', sub: '← 星岛商务中心 · → 富源里小区' };
    var n = station.name || '';
    var z = station.zone || '';
    if (n.indexOf('富源里') !== -1 || n.indexOf('小白羊') !== -1) {
      return { main: '↑ 西环北路 · 贵园南里', sub: '← 星岛商务中心 · → 富源里小区' };
    }
    if (z === 'tech' || n.indexOf('中芯') !== -1 || n.indexOf('宏达') !== -1 || n.indexOf('运成') !== -1) {
      return { main: '↑ 宏达中路 · 中芯国际', sub: '→ 经开创业园 · 亦庄自动驾驶示范区' };
    }
    if (n.indexOf('亦庄桥') !== -1 || n.indexOf('旧宫') !== -1) {
      return { main: '↑ 荣华北路 · 亦庄桥', sub: '← 南五环 · 地铁亦庄线' };
    }
    if (z === 'yizhuang' || n.indexOf('贵园') !== -1 || n.indexOf('富源里') !== -1 || n.indexOf('天华') !== -1 || n.indexOf('万源') !== -1) {
      return { main: '↑ 荣华中路 · 开发区管委会', sub: '→ 大族广场 · 亦庄体育中心' };
    }
    if (z === 'park' || n.indexOf('麋鹿苑') !== -1 || n.indexOf('瀛海') !== -1) {
      return { main: '↑ 瀛海路 · 南海子麋鹿苑', sub: '→ 南海子湿地公园 · 望原亭' };
    }
    return { main: '↑ 兴华大街 · 黄村火车站', sub: '→ 清源路 · 地铁大兴线' };
  }

  function WorldRenderer(mainCanvas, mirrorCanvas) {
    this.canvas = mainCanvas;
    this.ctx = mainCanvas.getContext('2d');
    this.mirrorCanvas = mirrorCanvas;
    this.mctx = mirrorCanvas ? mirrorCanvas.getContext('2d') : null;

    this.width = 960;
    this.height = 420;
    this.dpr = 1;

    // 预加载 5 张北京亦庄专属实景全景图（含逐站精绘的富源里小区站！）
    this.images = {
      coreDay: this._loadImage('img/bg_yizhuang_core_day.jpg'),
      coreNight: this._loadImage('img/bg_yizhuang_core_night.jpg'),
      techDay: this._loadImage('img/bg_yizhuang_tech_day.jpg'),
      parkDay: this._loadImage('img/bg_nanhaizi_park_day.jpg'),
      fuyuanliDay: this._loadImage('img/bg_fuyuanli_day.jpg')
    };

    // 平滑切换景别的状态
    this.activeScene = 'fuyuanli';
    this.prevScene = 'fuyuanli';
    this.sceneBlend = 1.0;

    // 预生成固定星星、雨滴
    this.stars = [];
    for (var s = 0; s < 32; s++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random() * 0.34,
        r: 0.7 + Math.random() * 1.3,
        phase: Math.random() * Math.PI * 2
      });
    }

    // 挡风玻璃雨滴（会被雨刷刮走）
    this.glassDrops = [];
    for (var d = 0; d < 58; d++) {
      this.glassDrops.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.6 + Math.random() * 2.8,
        vy: 0.03 + Math.random() * 0.07,
        alpha: 0.35 + Math.random() * 0.45
      });
    }

    // 空中落雨线
    this.rainStreaks = [];
    for (var r = 0; r < 52; r++) {
      this.rainStreaks.push({
        x: Math.random(),
        y: Math.random(),
        len: 14 + Math.random() * 18,
        speed: 0.9 + Math.random() * 0.7
      });
    }

    // 左侧车道社会车辆（亦庄特色白色激光雷达自动驾驶车 + 北京绿黄出租车 + 红白公交车！）
    this.trafficCar = {
      active: true,
      z: 0.16,
      type: 'robotaxi',
      color: '#f8fafc',
      roofColor: '#0ea5e9'
    };

    // 亦庄线洋红高架列车水平穿梭动画
    this.metroX = -0.25;

    this.resize();
  }

  WorldRenderer.prototype._loadImage = function (src) {
    var img = new Image();
    img._loaded = false;
    img.onload = function () {
      img._loaded = true;
    };
    img.src = src;
    return img;
  };

  WorldRenderer.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // 在 iPad mini 2 上限制 DPR <= 1.5 以确保 60fps 丝滑流畅
    this.dpr = Math.min(global.devicePixelRatio || 1, 1.5);
    this.width = Math.round(rect.width);
    this.height = Math.round(rect.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (this.mirrorCanvas && this.mctx) {
      var mrect = this.mirrorCanvas.getBoundingClientRect();
      if (mrect.width && mrect.height) {
        this.mw = Math.round(mrect.width);
        this.mh = Math.round(mrect.height);
        this.mirrorCanvas.width = Math.round(this.mw * this.dpr);
        this.mirrorCanvas.height = Math.round(this.mh * this.dpr);
        this.mctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      }
    }
  };

  WorldRenderer.prototype.updateEffects = function (dt, state) {
    // 实景地标切换平滑淡入淡出
    var desiredScene = pickBackdropScene(state.nextStation || state.currentStation);
    if (desiredScene !== this.activeScene) {
      this.prevScene = this.activeScene;
      this.activeScene = desiredScene;
      this.sceneBlend = 0;
    }
    if (this.sceneBlend < 1) {
      this.sceneBlend = Math.min(1, this.sceneBlend + dt * 0.9);
    }

    // 亦庄线洋红高架列车
    this.metroX += dt * 0.13;
    if (this.metroX > 1.35) this.metroX = -0.40;

    // 左侧对向来车（含亦庄标志性自动驾驶无人车彩蛋！）
    var busMps = state.speedKmh / 3.6;
    if (this.trafficCar.active) {
      this.trafficCar.z += dt * (0.20 + Math.max(0, busMps) * 0.024);
      if (this.trafficCar.z > 1.25) {
        this.trafficCar.z = 0.02;
        var roll = Math.random();
        if (roll < 0.36) {
          this.trafficCar.type = 'robotaxi'; // 亦庄高级别自动驾驶示范区无人车（头顶激光雷达！）
          this.trafficCar.color = '#f8fafc';
          this.trafficCar.roofColor = '#0284c7';
        } else if (roll < 0.72) {
          this.trafficCar.type = 'taxi';     // 经典北京绿黄出租车
          this.trafficCar.color = '#178252';
          this.trafficCar.roofColor = '#f5c731';
        } else {
          this.trafficCar.type = 'bus_other'; // 对向驶来的北京公交车
          this.trafficCar.color = '#dc2626';
          this.trafficCar.roofColor = '#f4f6f8';
        }
      }
    }

    // 雨滴更新
    if (state.weather === 'rain') {
      for (var r = 0; r < this.rainStreaks.length; r++) {
        var st = this.rainStreaks[r];
        st.y += st.speed * dt * (1.2 + Math.abs(state.speedKmh) * 0.03);
        st.x -= dt * 0.14;
        if (st.y > 1) {
          st.y = -0.05;
          st.x = Math.random() * 1.15;
        }
      }
      for (var d = 0; d < this.glassDrops.length; d++) {
        var gp = this.glassDrops[d];
        gp.y += gp.vy * dt;
        gp.alpha = Math.min(0.85, gp.alpha + dt * 0.25);
        if (gp.y > 0.96) {
          gp.y = Math.random() * 0.45;
          gp.x = 0.06 + Math.random() * 0.88;
        }
      }
    }
  };

  WorldRenderer.prototype.render = function (state, dt) {
    this.updateEffects(dt, state);

    var ctx = this.ctx;
    var w = this.width;
    var h = this.height;
    if (!w || !h) return;

    // 地平线设在 53%，让壮观的亦庄实景建筑群与天际线获得黄金展示比例
    var horizonY = Math.round(h * 0.53);
    var steerRatio = state.steerAngle / 420;
    var vanishX = w * 0.50 - state.laneOffset * (w * 0.17) + steerRatio * (w * 0.10);

    ctx.clearRect(0, 0, w, h);

    // 1. 北京亦庄实景全景背景（荣华路大族广场/博大大厦/亦庄线高架/中芯国际科技园/南海子麋鹿苑）
    this._drawYizhuangBackdrop(ctx, w, h, horizonY, vanishX, state);

    // 2. 2.5D 透视路面、公交专用道、亦庄绿荫大道、路灯与蓝底悬臂指路牌
    this._drawRoadAndProps(ctx, w, h, horizonY, vanishX, steerRatio, state);

    // 3. 远近公交站台与经典北京红白蓝“兴15路”站牌
    this._drawBusStop(ctx, w, h, horizonY, vanishX, steerRatio, state);

    // 4. 对向来车（亦庄无人驾驶车 / 北京绿黄出租车 / 红色北京公交）
    this._drawTrafficCar(ctx, w, h, horizonY, vanishX, steerRatio, state);

    // 5. 夜间/雨天大灯光柱照射效果
    if (state.headlights) {
      this._drawHeadlights(ctx, w, h, horizonY, vanishX, state);
    }

    // 6. 室外落雨 + 挡风玻璃水珠
    if (state.weather === 'rain') {
      this._drawRain(ctx, w, h, state);
    }

    // 7. 平行双臂大巴雨刷
    this._drawWipers(ctx, w, h, state);

    // 8. 右前乘客玻璃门
    this._drawFrontGlassDoor(ctx, w, h, state);

    // 9. 左右 A 柱 + 经典“大兔耳”双侧外后视镜
    this._drawCabFrameAndWingMirrors(ctx, w, h, state);

    // 10. 车内顶部全景后视镜
    if (this.mctx) {
      this._drawInteriorMirror(this.mctx, this.mw, this.mh, state);
    }
  };

  WorldRenderer.prototype._getImageForScene = function (sceneName, isNight) {
    if (sceneName === 'fuyuanli') {
      return this.images.fuyuanliDay;
    }
    if (sceneName === 'core') {
      return isNight ? this.images.coreNight : this.images.coreDay;
    }
    if (sceneName === 'tech') {
      return this.images.techDay;
    }
    if (sceneName === 'park') {
      return this.images.parkDay;
    }
    return isNight ? this.images.coreNight : this.images.coreDay;
  };

  WorldRenderer.prototype._drawSingleBackdropImg = function (ctx, img, w, horizonY, parallaxX, alpha) {
    if (!img || !img._loaded || !img.naturalWidth) return false;
    var destH = horizonY + 8;
    // 裁掉最上方 16% 纯天空，把亦庄标志建筑和地平线饱满地构图在挡风玻璃上半视野内
    var srcY = Math.round(img.naturalHeight * 0.16);
    var srcH = Math.round(img.naturalHeight * 0.80);
    var srcAspect = img.naturalWidth / srcH;

    // 保证水平有至少 16% 视差余量，打方向盘时远处建筑平滑移动！
    var drawW = Math.max(w * 1.18, destH * srcAspect);
    var drawH = drawW / srcAspect;
    var drawY = destH - drawH;
    var maxShift = (drawW - w) * 0.45;
    var clampedShift = Math.max(-maxShift, Math.min(maxShift, parallaxX));
    var drawX = (w - drawW) * 0.5 + clampedShift;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, 0, srcY, img.naturalWidth, srcH, drawX, drawY, drawW, drawH);
    ctx.restore();
    return true;
  };

  WorldRenderer.prototype._drawYizhuangBackdrop = function (ctx, w, h, horizonY, vanishX, state) {
    // 先铺一层兜底天空渐变（图片未加载完成前的瞬间过渡）
    var skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    if (state.isNight) {
      skyGrad.addColorStop(0, '#070f21');
      skyGrad.addColorStop(1, '#1e3357');
    } else if (state.weather === 'rain') {
      skyGrad.addColorStop(0, '#5a6b7c');
      skyGrad.addColorStop(1, '#aebac4');
    } else {
      skyGrad.addColorStop(0, '#3689de');
      skyGrad.addColorStop(1, '#cfe8fa');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, horizonY + 4);

    var parallax = (vanishX - w * 0.5) * 0.48;
    var curImg = this._getImageForScene(this.activeScene, state.isNight);
    var prevImg = this._getImageForScene(this.prevScene, state.isNight);

    var drewAny = false;
    if (this.sceneBlend < 1 && prevImg && prevImg !== curImg) {
      drewAny = this._drawSingleBackdropImg(ctx, prevImg, w, horizonY, parallax, 1.0) || drewAny;
      drewAny = this._drawSingleBackdropImg(ctx, curImg, w, horizonY, parallax, this.sceneBlend) || drewAny;
    } else {
      drewAny = this._drawSingleBackdropImg(ctx, curImg, w, horizonY, parallax, 1.0);
    }

    // 科技园与南海子图在夜晚时叠加自然深蓝夜幕氛围 + 闪烁星点与弯月
    if (state.isNight && this.activeScene !== 'core') {
      var nightTint = ctx.createLinearGradient(0, 0, 0, horizonY);
      nightTint.addColorStop(0, 'rgba(6, 14, 34, 0.82)');
      nightTint.addColorStop(0.6, 'rgba(12, 24, 52, 0.72)');
      nightTint.addColorStop(1, 'rgba(16, 28, 48, 0.65)');
      ctx.fillStyle = nightTint;
      ctx.fillRect(0, 0, w, horizonY + 4);

      for (var i = 0; i < this.stars.length; i++) {
        var st = this.stars[i];
        var a = 0.35 + 0.55 * Math.sin(state.time * 2.0 + st.phase);
        ctx.fillStyle = 'rgba(240, 248, 255, ' + a.toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(st.x * w, st.y * h, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fff5cc';
      ctx.beginPath();
      ctx.arc(w * 0.80, horizonY * 0.24, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0e1b38';
      ctx.beginPath();
      ctx.arc(w * 0.80 + 5, horizonY * 0.24 - 3, 11.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 下雨天给实景背景蒙上一层柔和阴雨雾气
    if (state.weather === 'rain') {
      ctx.fillStyle = state.isNight ? 'rgba(15, 25, 40, 0.40)' : 'rgba(92, 108, 125, 0.42)';
      ctx.fillRect(0, 0, w, horizonY + 4);
    }

    // 在亦庄核心区高架桥上绘制穿梭的北京地铁亦庄线（洋红色标志条带列车，精准贴合实景高架桥轨道！）
    if (this.activeScene === 'core' && drewAny) {
      var trackY = Math.round(horizonY * 0.745);
      var tx = this.metroX * w;
      ctx.save();
      ctx.fillStyle = state.isNight ? '#dbe4f0' : '#f4f7fb';
      roundRectPath(ctx, tx, trackY - 9, 118, 9, 3.5);
      ctx.fill();
      ctx.fillStyle = '#e02475';
      ctx.fillRect(tx + 2, trackY - 4, 114, 2.5);
      ctx.fillStyle = state.isNight ? '#fef08a' : '#334155';
      for (var m = 0; m < 6; m++) {
        ctx.fillRect(tx + 10 + m * 17, trackY - 7.5, 11, 3);
      }
      ctx.restore();
    }

    // 地平线下方人行道绿化底色（与全景图最底边草坪无缝衔接）
    ctx.fillStyle = state.isNight ? '#0e181d' : (state.weather === 'rain' ? '#4a5a52' : '#5f8255');
    ctx.fillRect(0, horizonY, w, h - horizonY);
  };

  WorldRenderer.prototype._drawRoadAndProps = function (ctx, w, h, horizonY, vanishX, steerRatio, state) {
    var roadTopW = w * 0.026;
    var roadBotW = w * 1.18;
    var roadBotCenter = w * 0.50 - state.laneOffset * (w * 0.25);
    var curveShift = steerRatio * (w * 0.09);

    // 路两侧整洁的亦庄现代灰白石材人行道
    ctx.fillStyle = state.isNight ? '#1a222c' : (state.weather === 'rain' ? '#636c73' : '#9ca3a8');
    ctx.beginPath();
    ctx.moveTo(vanishX - roadTopW * 1.35, horizonY);
    ctx.lineTo(vanishX + roadTopW * 1.35, horizonY);
    ctx.lineTo(roadBotCenter + roadBotW * 0.72, h);
    ctx.lineTo(roadBotCenter - roadBotW * 0.72, h);
    ctx.closePath();
    ctx.fill();

    // 沥青主路面
    var roadGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    if (state.isNight) {
      roadGrad.addColorStop(0, '#101620');
      roadGrad.addColorStop(1, '#242d3a');
    } else if (state.weather === 'rain') {
      roadGrad.addColorStop(0, '#363f47');
      roadGrad.addColorStop(1, '#2b333b');
    } else {
      roadGrad.addColorStop(0, '#5a626b');
      roadGrad.addColorStop(1, '#3d444c');
    }
    ctx.fillStyle = roadGrad;
    ctx.beginPath();
    ctx.moveTo(vanishX - roadTopW * 0.5, horizonY);
    ctx.lineTo(vanishX + roadTopW * 0.5, horizonY);
    ctx.lineTo(roadBotCenter + roadBotW * 0.5, h);
    ctx.lineTo(roadBotCenter - roadBotW * 0.5, h);
    ctx.closePath();
    ctx.fill();

    // 左侧对向双黄实线
    ctx.strokeStyle = state.isNight ? '#b5881e' : '#f2bd2e';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(vanishX - roadTopW * 0.17, horizonY);
    ctx.lineTo(roadBotCenter - roadBotW * 0.17, h);
    ctx.moveTo(vanishX - roadTopW * 0.14, horizonY);
    ctx.lineTo(roadBotCenter - roadBotW * 0.14, h);
    ctx.stroke();

    // 最右侧白色边缘实线
    ctx.strokeStyle = state.isNight ? 'rgba(220,230,240,0.45)' : 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(vanishX + roadTopW * 0.47, horizonY);
    ctx.lineTo(roadBotCenter + roadBotW * 0.47, h);
    ctx.stroke();

    // 路面滚动条纹、白虚线、北京公交专用道黄虚线
    var segCount = 14;
    var scrollFrac = (state.roadScroll % 1 + 1) % 1;

    for (var i = 0; i < segCount; i++) {
      var t0 = (i + scrollFrac) / segCount;
      var t1 = Math.min(1, (i + scrollFrac + 0.52) / segCount);
      var p0 = t0 * t0;
      var p1 = t1 * t1;

      var y0 = horizonY + p0 * (h - horizonY);
      var y1 = horizonY + p1 * (h - horizonY);
      var c0 = vanishX + (roadBotCenter - vanishX) * p0 + Math.sin(p0 * Math.PI) * curveShift * (1 - p0);
      var c1 = vanishX + (roadBotCenter - vanishX) * p1 + Math.sin(p1 * Math.PI) * curveShift * (1 - p1);
      var rw0 = roadTopW + (roadBotW - roadTopW) * p0;
      var rw1 = roadTopW + (roadBotW - roadTopW) * p1;

      if (i % 2 === 0) {
        ctx.fillStyle = state.isNight ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.035)';
        ctx.beginPath();
        ctx.moveTo(c0 - rw0 * 0.5, y0);
        ctx.lineTo(c0 + rw0 * 0.5, y0);
        ctx.lineTo(c1 + rw1 * 0.5, y1);
        ctx.lineTo(c1 - rw1 * 0.5, y1);
        ctx.closePath();
        ctx.fill();
      }

      // 同向白虚线
      ctx.strokeStyle = state.isNight ? 'rgba(226,232,240,0.52)' : 'rgba(255,255,255,0.82)';
      ctx.lineWidth = Math.max(1, 3.2 * p1);
      ctx.beginPath();
      ctx.moveTo(c0, y0);
      ctx.lineTo(c1, y1);
      ctx.stroke();

      // 北京公交专用道黄虚线
      ctx.strokeStyle = state.isNight ? '#d6a429' : '#ffd040';
      ctx.lineWidth = Math.max(1.2, 4.6 * p1);
      ctx.beginPath();
      ctx.moveTo(c0 + rw0 * 0.18, y0);
      ctx.lineTo(c1 + rw1 * 0.18, y1);
      ctx.stroke();
    }

    // 路边现代银灰色路灯与亦庄行道树
    var propCount = 7;
    var propScroll = (state.roadScroll * 0.48 % 1 + 1) % 1;
    for (var k = 0; k < propCount; k++) {
      var pt = (k + propScroll) / propCount;
      if (pt < 0.06 || pt > 1.02) continue;
      var p = pt * pt;
      var py = horizonY + p * (h - horizonY);
      var cx = vanishX + (roadBotCenter - vanishX) * p + Math.sin(p * Math.PI) * curveShift * (1 - p);
      var rw = roadTopW + (roadBotW - roadTopW) * p;
      var scale = 0.15 + p * 1.15;

      var leftX = cx - rw * 0.56;
      var rightX = cx + rw * 0.56;
      var hideRightProp = state.distToStation < 115 && p > 0.25;

      // 路灯杆
      ctx.strokeStyle = state.isNight ? '#44546b' : '#64748b';
      ctx.lineWidth = Math.max(1.2, 3.0 * scale);
      ctx.beginPath();
      ctx.moveTo(leftX, py);
      ctx.lineTo(leftX, py - 78 * scale);
      ctx.lineTo(leftX + 16 * scale, py - 76 * scale);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(rightX, py);
      ctx.lineTo(rightX, py - 78 * scale);
      ctx.lineTo(rightX - 16 * scale, py - 76 * scale);
      ctx.stroke();

      if (state.isNight) {
        this._drawLampGlow(ctx, leftX + 16 * scale, py - 75 * scale, 22 * scale);
        this._drawLampGlow(ctx, rightX - 16 * scale, py - 75 * scale, 22 * scale);
      }

      // 两侧行道树（亦庄标志性整洁国槐/银杏树）
      this._drawTree(ctx, leftX - 24 * scale, py, scale, state.isNight, k % 3 === 0);
      if (!hideRightProp) {
        this._drawTree(ctx, rightX + 26 * scale, py, scale, state.isNight, k % 3 === 1);
      }
    }

    // 北京亦庄特色蓝底白字悬臂指路牌 + 斑马线（在站间 115m ~ 230m 出现！）
    if (state.distToStation > 115 && state.distToStation < 230) {
      var gRatio = 1 - (state.distToStation - 115) / 115; // 0 -> 1
      if (gRatio > 0.08 && gRatio < 0.94) {
        var tp = gRatio * gRatio;
        var ty = horizonY + tp * (h - horizonY);
        var tcx = vanishX + (roadBotCenter - vanishX) * tp;
        var trw = roadTopW + (roadBotW - roadTopW) * tp;
        var tScale = 0.16 + tp * 1.1;

        // 斑马线
        ctx.fillStyle = state.isNight ? 'rgba(235,240,245,0.42)' : 'rgba(255,255,255,0.72)';
        var zebraH = Math.max(2, 16 * tp);
        for (var z = -3; z <= 3; z++) {
          ctx.fillRect(tcx + z * trw * 0.12 - trw * 0.035, ty - zebraH * 0.5, trw * 0.07, zebraH);
        }

        // 悬臂钢架立柱
        var poleX = tcx + trw * 0.54;
        var barY = ty - 96 * tScale;
        ctx.strokeStyle = state.isNight ? '#475569' : '#64748b';
        ctx.lineWidth = Math.max(2, 4.8 * tScale);
        ctx.beginPath();
        ctx.moveTo(poleX, ty);
        ctx.lineTo(poleX, barY);
        ctx.lineTo(tcx - trw * 0.06, barY);
        ctx.stroke();

        // 经典北京蓝底白边交通指路牌（自适应文字宽度，远近都绝不超出蓝框）
        var signW = 178 * tScale;
        var signH = 40 * tScale;
        var signX = tcx + trw * 0.00;
        var signY = barY - signH * 0.45;
        ctx.fillStyle = state.isNight ? '#164596' : '#1d5bbf';
        roundRectPath(ctx, signX, signY, signW, signH, 4 * tScale);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1, 1.8 * tScale);
        ctx.stroke();

        if (tScale > 0.36) {
          var roadTxt = getRoadGantryText(state.nextStation || state.currentStation);
          var maxTxtW = Math.max(20, signW - 12 * tScale);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.font = 'bold ' + Math.max(7, Math.round(10.5 * tScale)) + 'px sans-serif';
          ctx.fillText(roadTxt.main, signX + signW * 0.5, signY + signH * 0.44, maxTxtW);
          ctx.fillStyle = '#dbeafe';
          ctx.font = Math.max(6, Math.round(8.2 * tScale)) + 'px sans-serif';
          ctx.fillText(roadTxt.sub, signX + signW * 0.5, signY + signH * 0.80, maxTxtW);
        }
      }
    }
  };

  WorldRenderer.prototype._drawLampGlow = function (ctx, x, y, radius) {
    var g = ctx.createRadialGradient(x, y, 1, x, y, radius);
    g.addColorStop(0, 'rgba(255, 232, 160, 0.95)');
    g.addColorStop(0.35, 'rgba(255, 198, 92, 0.35)');
    g.addColorStop(1, 'rgba(255, 198, 92, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  };

  WorldRenderer.prototype._drawTree = function (ctx, x, y, scale, isNight, isGinkgoAccent) {
    var trunkH = 30 * scale;
    ctx.fillStyle = isNight ? '#211c18' : '#6b4f3a';
    ctx.fillRect(x - 3 * scale, y - trunkH, 6 * scale, trunkH);

    // 亦庄特色翠绿国槐 + 偶见淡金绿银杏叶色点缀
    if (isNight) {
      ctx.fillStyle = '#152e22';
    } else {
      ctx.fillStyle = isGinkgoAccent ? '#5a9442' : '#3a7d44';
    }
    ctx.beginPath();
    ctx.arc(x, y - trunkH - 11 * scale, 20 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isNight ? '#1c3b2c' : (isGinkgoAccent ? '#7cb342' : '#539c58');
    ctx.beginPath();
    ctx.arc(x - 7 * scale, y - trunkH - 16 * scale, 13 * scale, 0, Math.PI * 2);
    ctx.fill();
  };

  // 经典北京公交站台 + 红白蓝兴15路立式站牌 + 候车乘客
  WorldRenderer.prototype._drawBusStop = function (ctx, w, h, horizonY, vanishX, steerRatio, state) {
    var dist = state.distToStation;
    if (dist > 165 || dist < -28) return;

    var ratio = (165 - dist) / 165;
    ratio = Math.max(0.03, Math.min(1.12, ratio));
    var p = ratio * ratio;

    var roadTopW = w * 0.026;
    var roadBotW = w * 1.18;
    var roadBotCenter = w * 0.50 - state.laneOffset * (w * 0.25);
    var curveShift = steerRatio * (w * 0.09);

    var y = horizonY + p * (h - horizonY);
    var cx = vanishX + (roadBotCenter - vanishX) * p + Math.sin(p * Math.PI) * curveShift * (1 - p);
    var rw = roadTopW + (roadBotW - roadTopW) * p;
    var mobileScaleBoost = w < 520 ? 0.68 : (h < 220 ? 0.68 : 1.0);
    var scale = (0.14 + p * 1.12) * mobileScaleBoost;

    var baseX = cx + rw * (w < 520 ? 0.30 : 0.48);

    // 黄色站台停车标线
    ctx.fillStyle = dist < 24 ? 'rgba(250, 204, 21, 0.72)' : 'rgba(250, 204, 21, 0.45)';
    ctx.fillRect(cx + rw * 0.30, y - 5 * scale, rw * 0.17, 6 * scale);

    // 候车亭主体
    var shelterW = 115 * scale;
    var shelterH = 74 * scale;
    var sx = baseX + 12 * scale;
    var sy = y - shelterH;

    ctx.fillStyle = state.isNight ? '#2b394d' : '#4a5c70';
    ctx.fillRect(sx + 6 * scale, sy + 10 * scale, 5 * scale, shelterH - 10 * scale);
    ctx.fillRect(sx + shelterW - 11 * scale, sy + 10 * scale, 5 * scale, shelterH - 10 * scale);

    ctx.fillStyle = state.isNight ? '#dbeafe' : '#eef4fa';
    roundRectPath(ctx, sx + 16 * scale, sy + 18 * scale, shelterW - 32 * scale, 38 * scale, 3 * scale);
    ctx.fill();
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.stroke();

    if (scale > 0.38) {
      ctx.fillStyle = '#0f6a4b';
      ctx.fillRect(sx + 20 * scale, sy + 22 * scale, shelterW - 40 * scale, 10 * scale);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold ' + Math.max(7, Math.round(7.5 * scale)) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('北京亦庄 · 绿色出行', sx + shelterW * 0.5, sy + 29.5 * scale);
    }

    ctx.fillStyle = '#1e3a5f';
    roundRectPath(ctx, sx - 6 * scale, sy, shelterW + 12 * scale, 12 * scale, 3 * scale);
    ctx.fill();

    // 经典北京公交红白蓝立柱站牌
    var signX = baseX - 2 * scale;
    var signPoleH = 82 * scale;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(signX, y - signPoleH, 4 * scale, signPoleH);

    var boardW = 54 * scale;
    var boardH = 38 * scale;
    var bx = signX - boardW * 0.42;
    var by = y - signPoleH - 4 * scale;

    ctx.fillStyle = '#ffffff';
    roundRectPath(ctx, bx, by, boardW, boardH, 3 * scale);
    ctx.fill();
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = Math.max(1, 1.8 * scale);
    ctx.stroke();

    ctx.fillStyle = '#d92626';
    ctx.fillRect(bx + 1, by + 1, boardW - 2, boardH * 0.34);

    if (scale > 0.28) {
      var stName = state.nextStation ? state.nextStation.name : '兴15路';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold ' + Math.max(8, Math.round(9.5 * scale)) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('兴15路', bx + boardW * 0.5, by + boardH * 0.26);

      ctx.fillStyle = '#0f172a';
      var fontSize = stName.length > 5 ? Math.round(7.8 * scale) : Math.round(9.2 * scale);
      ctx.font = 'bold ' + Math.max(7, fontSize) + 'px sans-serif';
      ctx.fillText(stName, bx + boardW * 0.5, by + boardH * 0.72);
    }

    // 站台候车乘客
    var waitCount = state.waitingPassengers;
    var colors = ['#e11d48', '#2563eb', '#f59e0b', '#10b981'];
    for (var m = 0; m < waitCount; m++) {
      var px = sx + (24 + m * 20) * scale;
      var py = y;
      var bob = Math.sin(state.time * 5 + m * 1.5) * 1.6 * scale;
      ctx.fillStyle = colors[m % colors.length];
      roundRectPath(ctx, px - 5.5 * scale, py - 27 * scale + bob, 11 * scale, 18 * scale, 4 * scale);
      ctx.fill();
      ctx.fillStyle = '#fcd5b5';
      ctx.beginPath();
      ctx.arc(px, py - 33 * scale + bob, 5.5 * scale, 0, Math.PI * 2);
      ctx.fill();
      if (m === 0 && dist < 55) {
        var wave = Math.sin(state.time * 10) * 4 * scale;
        ctx.strokeStyle = colors[0];
        ctx.lineWidth = Math.max(1.5, 2.8 * scale);
        ctx.beginPath();
        ctx.moveTo(px - 5 * scale, py - 24 * scale);
        ctx.lineTo(px - 12 * scale, py - 35 * scale + wave);
        ctx.stroke();
      }
    }
  };

  // 对向来车：包含亦庄天天能看到的“头顶黑色激光雷达的白色无人驾驶出租车”！
  WorldRenderer.prototype._drawTrafficCar = function (ctx, w, h, horizonY, vanishX, steerRatio, state) {
    var car = this.trafficCar;
    if (!car.active || car.z < 0.05 || car.z > 1.05) return;

    var p = car.z * car.z;
    var roadTopW = w * 0.026;
    var roadBotW = w * 1.18;
    var roadBotCenter = w * 0.50 - state.laneOffset * (w * 0.25);
    var curveShift = steerRatio * (w * 0.09);

    var y = horizonY + p * (h - horizonY);
    var cx = vanishX + (roadBotCenter - vanishX) * p + Math.sin(p * Math.PI) * curveShift * (1 - p);
    var rw = roadTopW + (roadBotW - roadTopW) * p;
    var scale = 0.14 + p * 1.15;

    var x = cx - rw * 0.34;
    var isBus = car.type === 'bus_other';
    var cw = (isBus ? 54 : 44) * scale;
    var ch = (isBus ? 58 : 28) * scale;

    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(x - cw * 0.52, y - 3 * scale, cw * 1.04, 5 * scale);

    ctx.fillStyle = car.color;
    roundRectPath(ctx, x - cw * 0.5, y - ch, cw, ch - 3 * scale, 5 * scale);
    ctx.fill();

    if (car.type === 'robotaxi') {
      // 亦庄特色无人驾驶车：蓝色科技条 + 车顶标志性黑色激光雷达传感器舱 + 蓝色激光脉冲灯！
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(x - cw * 0.44, y - ch * 0.44, cw * 0.88, 3.5 * scale);
      // 车顶激光雷达套件
      ctx.fillStyle = '#1e293b';
      roundRectPath(ctx, x - cw * 0.24, y - ch - 7 * scale, cw * 0.48, 7 * scale, 2.5 * scale);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(x, y - ch - 4.5 * scale, 2.5 * scale, 0, Math.PI * 2);
      ctx.fill();
    } else if (car.type === 'taxi') {
      ctx.fillStyle = car.roofColor;
      ctx.fillRect(x - cw * 0.42, y - ch, cw * 0.84, ch * 0.36);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(x - 6 * scale, y - ch - 5 * scale, 12 * scale, 5 * scale);
    } else if (isBus) {
      ctx.fillStyle = car.roofColor;
      ctx.fillRect(x - cw * 0.48, y - ch, cw * 0.96, ch * 0.48);
    }

    ctx.fillStyle = state.isNight ? '#1e293b' : '#7dd3fc';
    roundRectPath(ctx, x - cw * 0.40, y - ch * 0.84, cw * 0.80, ch * 0.36, 3 * scale);
    ctx.fill();

    ctx.fillStyle = state.isNight ? '#fef08a' : '#fffbeb';
    ctx.fillRect(x - cw * 0.43, y - ch * 0.30, cw * 0.18, 5 * scale);
    ctx.fillRect(x + cw * 0.25, y - ch * 0.30, cw * 0.18, 5 * scale);
  };

  WorldRenderer.prototype._drawHeadlights = function (ctx, w, h, horizonY, vanishX, state) {
    var alpha = state.isNight ? 0.36 : 0.14;
    var g = ctx.createRadialGradient(vanishX, h * 0.86, 15, vanishX, horizonY + 35, w * 0.44);
    g.addColorStop(0, 'rgba(255, 248, 200, ' + (alpha * 1.25).toFixed(2) + ')');
    g.addColorStop(0.55, 'rgba(255, 240, 170, ' + (alpha * 0.55).toFixed(2) + ')');
    g.addColorStop(1, 'rgba(255, 240, 170, 0)');

    ctx.save();
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h);
    ctx.lineTo(vanishX - w * 0.15, horizonY + 8);
    ctx.lineTo(vanishX + w * 0.15, horizonY + 8);
    ctx.lineTo(w * 0.86, h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  WorldRenderer.prototype._drawRain = function (ctx, w, h, state) {
    ctx.strokeStyle = state.isNight ? 'rgba(180, 210, 240, 0.32)' : 'rgba(225, 240, 255, 0.46)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (var i = 0; i < this.rainStreaks.length; i++) {
      var st = this.rainStreaks[i];
      var rx = st.x * w;
      var ry = st.y * h;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 4, ry + st.len);
    }
    ctx.stroke();

    for (var d = 0; d < this.glassDrops.length; d++) {
      var gp = this.glassDrops[d];
      if (state.wiperMode > 0) {
        var px = gp.x * w;
        var py = gp.y * h;
        var pivots = [w * 0.30, w * 0.64];
        for (var p = 0; p < pivots.length; p++) {
          var dx = px - pivots[p];
          var dy = py - (h + 10);
          var dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < h * 0.72) {
            var sweepT = (state.wiperAngle + 0.78) / 1.46;
            var armAngle = -1.25 + sweepT * 1.80;
            var ang = Math.atan2(dx, -dy);
            if (Math.abs(ang - armAngle) < 0.25) {
              gp.alpha = 0.02;
            }
          }
        }
      }
      if (gp.alpha > 0.06) {
        ctx.fillStyle = 'rgba(220, 242, 255, ' + (gp.alpha * 0.65).toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(gp.x * w, gp.y * h, gp.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  // 公交车经典双臂平行大巴雨刷
  WorldRenderer.prototype._drawWipers = function (ctx, w, h, state) {
    var pivots = [w * 0.30, w * 0.64];
    var armLen = h * 0.36;
    var bladeLen = h * 0.32;
    var sweepT = (state.wiperAngle + 0.78) / 1.46;
    var armAngle = -1.25 + sweepT * 1.80;

    ctx.save();
    for (var i = 0; i < pivots.length; i++) {
      var px = pivots[i];
      var py = h + 10;
      var tipX = px + Math.sin(armAngle) * armLen;
      var tipY = py - Math.cos(armAngle) * armLen;

      ctx.strokeStyle = '#141820';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - 4, py);
      ctx.lineTo(tipX - 3, tipY);
      ctx.moveTo(px + 4, py);
      ctx.lineTo(tipX + 3, tipY);
      ctx.stroke();

      var bladeTilt = armAngle * 0.32;
      var dx = Math.sin(bladeTilt) * (bladeLen * 0.5);
      var dy = -Math.cos(bladeTilt) * (bladeLen * 0.5);

      ctx.strokeStyle = '#0a0d12';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(tipX - dx, tipY - dy);
      ctx.lineTo(tipX + dx, tipY + dy);
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // 右前门真实透视玻璃门（自动按手机/平板尺寸比例缩放）
  WorldRenderer.prototype._drawFrontGlassDoor = function (ctx, w, h, state) {
    var openP = state.frontDoorProgress;
    var isCompactW = w < 520;
    var rightPad = isCompactW ? 8 : 14;
    var doorZoneW = isCompactW ? Math.round(w * 0.14) : Math.min(110, Math.round(w * 0.125));
    var dx = w - doorZoneW - rightPad;
    var dy = isCompactW || h < 220 ? 16 : 24;
    var dh = h - dy;

    ctx.strokeStyle = '#1e2530';
    ctx.lineWidth = 4;
    ctx.strokeRect(dx, dy, doorZoneW, dh);

    var leafW = (doorZoneW * 0.5) * (1 - openP * 0.78);
    ctx.fillStyle = 'rgba(180, 220, 245, 0.14)';
    ctx.fillRect(dx + 2, dy + 2, leafW - 2, dh - 4);
    ctx.strokeStyle = '#252f3d';
    ctx.lineWidth = 3;
    ctx.strokeRect(dx + 2, dy + 2, leafW - 2, dh - 4);

    ctx.fillStyle = 'rgba(180, 220, 245, 0.14)';
    ctx.fillRect(dx + doorZoneW - leafW, dy + 2, leafW - 2, dh - 4);
    ctx.strokeRect(dx + doorZoneW - leafW, dy + 2, leafW - 2, dh - 4);

    if (openP < 0.65) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.78)';
      ctx.fillRect(dx + 4, dy + dh * 0.52, leafW - 6, 8);
      ctx.fillRect(dx + doorZoneW - leafW + 2, dy + dh * 0.52, leafW - 6, 8);
    }

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(dx - 2, dy + 10);
    ctx.lineTo(dx - 2, h);
    ctx.stroke();

    ctx.fillStyle = openP > 0.1 ? '#22c55e' : '#334155';
    ctx.beginPath();
    ctx.arc(dx + doorZoneW * 0.5, dy - 10, 4.5, 0, Math.PI * 2);
    ctx.fill();
  };

  // 左右黑色 A 柱 + 北京公交经典“大兔耳”双侧外后视镜（针对手机横竖屏智能缩尺寸）
  WorldRenderer.prototype._drawCabFrameAndWingMirrors = function (ctx, w, h, state) {
    var isCompactW = w < 520;
    var isCompactH = h < 230;
    var pillarW = isCompactW ? 10 : Math.max(16, Math.round(w * 0.020));
    var rightPillarW = isCompactW ? 8 : 14;
    var pGradL = ctx.createLinearGradient(0, 0, pillarW, 0);
    pGradL.addColorStop(0, '#0f141c');
    pGradL.addColorStop(1, '#263040');
    ctx.fillStyle = pGradL;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(pillarW + (isCompactW ? 5 : 10), 0);
    ctx.lineTo(pillarW, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#151c27';
    ctx.fillRect(w - rightPillarW, 0, rightPillarW, h);

    ctx.fillStyle = 'rgba(12, 17, 25, 0.76)';
    ctx.fillRect(0, 0, w, isCompactH ? 9 : 14);

    var mw = isCompactW ? Math.max(30, Math.round(w * 0.085)) : Math.min(72, Math.max(42, Math.round(w * 0.064)));
    var mh = isCompactH ? Math.max(46, Math.round(h * 0.38)) : Math.min(116, Math.max(58, Math.round(h * 0.30)));
    var my = Math.round(h * (isCompactH ? 0.14 : 0.18));

    // 左侧“大兔耳”后视镜
    var lx = isCompactW ? 5 : 10;
    ctx.strokeStyle = '#1e2633';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, my + 12);
    ctx.quadraticCurveTo(lx + mw * 0.5, my - 18, lx + mw * 0.5, my);
    ctx.stroke();

    ctx.fillStyle = '#181f2a';
    roundRectPath(ctx, lx, my, mw, mh, 10);
    ctx.fill();
    ctx.fillStyle = state.isNight ? '#19263a' : '#8cbce0';
    roundRectPath(ctx, lx + 4, my + 5, mw - 8, mh - 10, 7);
    ctx.fill();
    ctx.fillStyle = state.isNight ? '#222b36' : '#58626b';
    ctx.fillRect(lx + 4, my + mh * 0.45, mw - 8, mh * 0.50);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(lx + mw - 12, my + 8, 8, mh - 16);

    // 左侧外后视镜：踩刹车时后方路面与车身边缘亮起逼真红色刹车尾灯反光！
    if (state.isBraking) {
      var brL = ctx.createRadialGradient(lx + mw - 8, my + mh * 0.72, 2, lx + mw - 8, my + mh * 0.72, 28);
      brL.addColorStop(0, 'rgba(255, 45, 45, 0.85)');
      brL.addColorStop(0.5, 'rgba(239, 68, 68, 0.35)');
      brL.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = brL;
      ctx.fillRect(lx + 4, my + mh * 0.42, mw - 8, mh * 0.50);
    }

    var leftBlink = state.blinkOn && (state.turnSignal === 'left' || state.hazard);
    if (leftBlink) {
      ctx.fillStyle = '#f59e0b';
      roundRectPath(ctx, lx + 2, my + mh - 12, mw - 4, 7, 3);
      ctx.fill();
      var lg = ctx.createRadialGradient(lx + mw * 0.5, my + mh - 8, 2, lx + mw * 0.5, my + mh - 8, 36);
      lg.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
      lg.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(lx + mw * 0.5, my + mh - 8, 36, 0, Math.PI * 2);
      ctx.fill();
    }

    // 右侧“大兔耳”后视镜
    var rx = w - mw - (isCompactW ? 5 : 10);
    ctx.strokeStyle = '#1e2633';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(w, my + 12);
    ctx.quadraticCurveTo(rx + mw * 0.5, my - 18, rx + mw * 0.5, my);
    ctx.stroke();

    ctx.fillStyle = '#181f2a';
    roundRectPath(ctx, rx, my, mw, mh, 10);
    ctx.fill();
    ctx.fillStyle = state.isNight ? '#19263a' : '#8cbce0';
    roundRectPath(ctx, rx + 4, my + 5, mw - 8, mh - 10, 7);
    ctx.fill();
    ctx.fillStyle = state.isNight ? '#222b36' : '#58626b';
    ctx.fillRect(rx + 4, my + mh * 0.45, mw - 8, mh * 0.50);

    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(rx + 4, my + 12, 14, mh - 22);
    ctx.fillStyle = '#0d9468';
    ctx.fillRect(rx + 4, my + mh * 0.52, 14, mh * 0.24);
    if (state.rearDoorProgress > 0.1) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(rx + 15, my + mh * 0.38, 6 * state.rearDoorProgress, mh * 0.34);
    }

    // 右侧外后视镜：踩刹车时亮起醒目红色刹车尾灯反光！
    if (state.isBraking) {
      var brR = ctx.createRadialGradient(rx + 12, my + mh * 0.72, 2, rx + 12, my + mh * 0.72, 28);
      brR.addColorStop(0, 'rgba(255, 45, 45, 0.85)');
      brR.addColorStop(0.5, 'rgba(239, 68, 68, 0.35)');
      brR.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = brR;
      ctx.fillRect(rx + 4, my + mh * 0.42, mw - 8, mh * 0.50);
    }

    var rightBlink = state.blinkOn && (state.turnSignal === 'right' || state.hazard);
    if (rightBlink) {
      ctx.fillStyle = '#f59e0b';
      roundRectPath(ctx, rx + 2, my + mh - 12, mw - 4, 7, 3);
      ctx.fill();
      var rg = ctx.createRadialGradient(rx + mw * 0.5, my + mh - 8, 2, rx + mw * 0.5, my + mh - 8, 36);
      rg.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
      rg.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(rx + mw * 0.5, my + mh - 8, 36, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  // 顶部车内后视镜
  WorldRenderer.prototype._drawInteriorMirror = function (ctx, w, h, state) {
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);

    var lit = !state.isNight || state.headlights;
    ctx.fillStyle = lit ? '#dce5ef' : '#263244';
    ctx.fillRect(0, 0, w, h * 0.45);
    ctx.fillStyle = lit ? '#606d7a' : '#1b2330';
    ctx.fillRect(0, h * 0.45, w, h * 0.55);

    ctx.fillStyle = lit ? '#fffdf0' : '#475569';
    ctx.beginPath();
    ctx.moveTo(w * 0.25, 2);
    ctx.lineTo(w * 0.33, 2);
    ctx.lineTo(w * 0.44, h * 0.36);
    ctx.lineTo(w * 0.41, h * 0.36);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(w * 0.67, 2);
    ctx.lineTo(w * 0.75, 2);
    ctx.lineTo(w * 0.59, h * 0.36);
    ctx.lineTo(w * 0.56, h * 0.36);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = lit ? '#1d6fd6' : '#133e75';
    for (var s = 0; s < 3; s++) {
      var sy = h * (0.48 + s * 0.14);
      var sw = w * (0.16 + s * 0.05);
      ctx.fillRect(4, sy, sw, h * 0.13);
      ctx.fillRect(w - sw - 4, sy, sw, h * 0.13);
    }

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(w * 0.28, 4);
    ctx.lineTo(w * 0.28, h - 4);
    ctx.moveTo(w * 0.72, 4);
    ctx.lineTo(w * 0.72, h - 4);
    ctx.stroke();

    var pax = Math.min(6, state.onboardPassengers);
    var pColors = ['#fb7185', '#38bdf8', '#fbbf24', '#34d399', '#a78bfa', '#f97316'];
    for (var p = 0; p < pax; p++) {
      var leftSide = p % 2 === 0;
      var row = Math.floor(p / 2);
      var px = leftSide ? w * (0.17 + row * 0.04) : w * (0.83 - row * 0.04);
      var py = h * (0.52 + row * 0.11);
      ctx.fillStyle = pColors[p % pColors.length];
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    var rd = state.rearDoorProgress;
    if (rd > 0.05) {
      ctx.fillStyle = 'rgba(254, 240, 138, ' + (0.35 + rd * 0.5).toFixed(2) + ')';
      ctx.fillRect(w * 0.78, h * 0.22, w * 0.18 * rd, h * 0.58);
      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('后门开', w * 0.5, h - 5);
    } else if (state.frontDoorProgress > 0.05) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('前门开', w * 0.5, h - 5);
    }
  };

  global.WorldRenderer = WorldRenderer;
})(window);
