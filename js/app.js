// 北京兴15路 中车电动高保真驾驶模拟核心控制器
// 兼容桌面浏览器与 iPad mini 2 (iOS 12.5.7 Safari 12) —— 纯经典 ES5/ES6 语法
(function (global) {
  'use strict';

  var DATA = global.XING15_DATA;
  var VOICE_MANIFEST = global.XING15_VOICE_MANIFEST || null;
  var audio = new global.BusAudioEngine();

  function voiceUrl(filename) {
    if (!VOICE_MANIFEST || !filename) return '';
    return VOICE_MANIFEST.basePath + filename;
  }

  function getSysVoiceUrl(key) {
    if (!VOICE_MANIFEST || !VOICE_MANIFEST.sys) return '';
    return voiceUrl(VOICE_MANIFEST.sys[key]);
  }

  function getStationVoiceUrl(stationName, kind) {
    if (!VOICE_MANIFEST || !VOICE_MANIFEST.stations) return '';
    var entry = VOICE_MANIFEST.stations[stationName];
    if (!entry) return '';
    return voiceUrl(entry[kind]);
  }

  function prefetchUpcomingVoices() {
    if (!VOICE_MANIFEST || !state.started) return;
    var list = getStations();
    var dir = getDir();
    var urls = [
      getSysVoiceUrl(dir.id === 'to_smic' ? 'intro_to_smic' : 'intro_to_huangcun'),
      getSysVoiceUrl('card_ok'),
      getSysVoiceUrl('card_student'),
      getSysVoiceUrl('card_senior'),
      getSysVoiceUrl('card_qr'),
      getSysVoiceUrl('door_front_open'),
      getSysVoiceUrl('door_front_close'),
      getSysVoiceUrl('door_rear_open'),
      getSysVoiceUrl('door_rear_close'),
      getSysVoiceUrl('door_warn_open'),
      getSysVoiceUrl('door_auto_close'),
      getSysVoiceUrl('turn_left'),
      getSysVoiceUrl('turn_right'),
      getSysVoiceUrl('sys_reverse')
    ];
    var idx;
    for (idx = state.stationIndex; idx <= Math.min(list.length - 1, state.stationIndex + 2); idx++) {
      var st = list[idx];
      if (st) {
        urls.push(getStationVoiceUrl(st.name, 'arr'));
        urls.push(getStationVoiceUrl(st.name, 'next'));
      }
    }
    audio.prefetchUrls(urls);
  }

  // ==================== 核心仿真状态 ====================
  var state = {
    started: false,
    time: 0,

    // 线路与站点（默认开局停靠在亦庄核心段「亦庄桥南」，一进入即可欣赏北京亦庄实景全景！）
    dirIndex: 0,            // 0: 黄村火车站 -> 中芯国际, 1: 中芯国际 -> 黄村火车站
    stationIndex: 34,       // 第 35 站：亦庄桥南（紧邻亦庄桥、贵园、亦庄体育中心、开发区管委会、中芯国际）
    distToStation: 6,       // 开局精准停靠在站台旁
    stationSpacing: 240,    // 站间模拟距离（约25~35秒一站，最契合4岁半宝宝注意力）
    announcedApproaching: false,
    arrivedAtStation: true, // 开局停靠在首站 黄村火车站

    // 车辆运动学
    gear: 'D',              // 'D' | 'N' | 'R'
    speedKmh: 0,            // 当前车速（正前进，负倒车）
    cruiseOn: false,        // 4岁半专属自动巡航
    laneOffset: 0.42,       // -0.75(左车道) ~ +0.62(靠右公交港湾)
    steerAngle: 0,          // -420 ~ +420 度
    roadScroll: 0,          // 路面滚动累计
    airPressure: 0.80,      // 气刹/气门气压 (MPa)
    batterySoc: 95,         // 电量百分比

    // 灯光与雨刷
    turnSignal: 'off',      // 'off' | 'left' | 'right'
    hazard: false,
    blinkTimer: 0,
    blinkOn: false,
    headlights: false,
    wiperMode: 0,           // 0: 关, 1: 慢, 2: 快
    wiperPhase: 0,
    wiperAngle: -0.78,
    lastWiperDir: 1,

    // 天气与昼夜
    isNight: false,
    weather: 'sunny',       // 'sunny' | 'rain'

    // 车门与乘客
    frontDoorOpen: false,
    rearDoorOpen: false,
    frontDoorProgress: 0,   // 0 ~ 1
    rearDoorProgress: 0,    // 0 ~ 1
    waitingPassengers: 3,   // 当前站台候车人数
    onboardPassengers: 4,   // 车厢内当前人数
    boardingTimer: 0,
    alightingTimer: 0,
    safetyPromptIdx: 0,

    // 输入状态（支持多点触控与键盘同时输入）
    input: {
      throttle: false,
      brake: false,
      steerLeft: false,
      steerRight: false,
      horn: false,
      wheelDragging: false,
      throttleHoldWithDoorOpen: 0
    },

    // 倒车提示与刹车尾灯状态
    reverseBeepTimer: 0,
    wasMoving: false,
    isBraking: false,

    // 便捷引用（供 WorldRenderer 使用）
    currentStation: null,
    nextStation: null
  };

  // ==================== DOM 引用 ====================
  var els = {};
  var world = null;
  var toastTimer = null;
  var icResetTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function getDir() {
    return DATA.directions[state.dirIndex];
  }

  function getStations() {
    return getDir().stations;
  }

  function getCurrentStation() {
    var list = getStations();
    return list[state.stationIndex] || list[0];
  }

  function getNextStation() {
    var list = getStations();
    if (state.stationIndex + 1 < list.length) {
      return list[state.stationIndex + 1];
    }
    return list[list.length - 1];
  }

  function syncStationRefs() {
    state.currentStation = getCurrentStation();
    state.nextStation = state.arrivedAtStation ? getCurrentStation() : getNextStation();
    prefetchUpcomingVoices();
  }

  // ==================== 提示胶囊 & 刷卡机视觉 ====================
  function showToast(msg, durationMs) {
    if (!els.toastBanner) return;
    els.toastBanner.textContent = msg;
    els.toastBanner.className = 'toast-banner show';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toastBanner.className = 'toast-banner';
    }, durationMs || 2800);
  }

  function pickRandomCard() {
    var cards = DATA.cardTypes;
    var total = 0;
    var i;
    for (i = 0; i < cards.length; i++) total += cards[i].weight;
    var r = Math.random() * total;
    var acc = 0;
    for (i = 0; i < cards.length; i++) {
      acc += cards[i].weight;
      if (r <= acc) return cards[i];
    }
    return cards[0];
  }

  function triggerICCardSwipe(isAlighting, isManualTap) {
    var card = pickRandomCard();
    var cardVoiceUrl = '';
    if (card.label === '学生卡') cardVoiceUrl = getSysVoiceUrl('card_student');
    else if (card.label === '敬老卡') cardVoiceUrl = getSysVoiceUrl('card_senior');
    else if (card.label === '乘车码') cardVoiceUrl = getSysVoiceUrl('card_qr');
    else if (isManualTap) cardVoiceUrl = getSysVoiceUrl('card_ok');

    audio.playICCard(card, cardVoiceUrl, !!isManualTap);
    if (!els.icScreen) return;
    els.icScreen.className = 'ic-screen success';
    els.icLine1.textContent = isAlighting ? '下车刷卡' : card.label;
    els.icLine2.textContent = isAlighting ? '欢迎再来' : ('扣费 ' + card.amount);
    els.cardReader.className = 'ic-card-reader beep';
    setTimeout(function () {
      els.cardReader.className = 'ic-card-reader';
    }, 140);
    if (icResetTimer) clearTimeout(icResetTimer);
    icResetTimer = setTimeout(function () {
      els.icScreen.className = 'ic-screen';
      els.icLine1.textContent = '请刷卡';
      els.icLine2.textContent = '分段计价';
    }, 1500);
  }

  // ==================== 北京兴顺达 兴15路 真实广播报站逻辑 ====================
  function announceArrival(stationObj, isTerminal) {
    if (!stationObj) return;
    var text;
    var clipUrl = '';
    if (isTerminal) {
      text = '终点站，' + stationObj.name + '到了。请您携带好随身物品，从后门刷卡下车，欢迎再次乘坐兴顺达兴15路公交车。';
      if (stationObj.name === '中芯国际') clipUrl = getSysVoiceUrl('term_smic');
      else if (stationObj.name === '黄村火车站') clipUrl = getSysVoiceUrl('term_huangcun');
    } else {
      text = '前方到站，' + stationObj.name + '。';
      if (stationObj.transfer) {
        text += '可换乘' + stationObj.transfer + '。';
      }
      text += '下车的乘客请提前做好准备，请从后门刷卡下车，开门请当心。';
    }
    if (!clipUrl) {
      clipUrl = getStationVoiceUrl(stationObj.name, 'arr');
    }
    audio.playBroadcastUrls(clipUrl ? [clipUrl] : [], true, text, true);
    updateLedDisplay();
  }

  function announceDeparture() {
    var list = getStations();
    // 若当前停在终点站，自动切换返程方向再报起步，防止播报“下一站仍是终点站”
    if (state.stationIndex >= list.length - 1) {
      state.dirIndex = state.dirIndex === 0 ? 1 : 0;
      state.stationIndex = 0;
      syncStationRefs();
    }
    var dir = getDir();
    var nextSt = getNextStation();
    var text =
      '欢迎乘坐兴顺达兴15路公交车，本车开往' +
      dir.to +
      '方向。上车请刷卡，下一站，' +
      nextSt.name +
      '。车辆起步，请扶好站稳。';
    var introUrl = getSysVoiceUrl(dir.id === 'to_smic' ? 'intro_to_smic' : 'intro_to_huangcun');
    var nextUrl = getStationVoiceUrl(nextSt.name, 'next');
    var seq = [];
    if (introUrl) seq.push(introUrl);
    if (nextUrl) seq.push(nextUrl);
    audio.playBroadcastUrls(seq, true, text, true);
    updateLedDisplay();
  }

  function announceSafety() {
    var prompts = DATA.safetyPrompts;
    var idx = state.safetyPromptIdx % prompts.length;
    var text = prompts[idx];
    state.safetyPromptIdx++;
    var clipUrl =
      VOICE_MANIFEST && VOICE_MANIFEST.safety && VOICE_MANIFEST.safety[idx]
        ? voiceUrl(VOICE_MANIFEST.safety[idx])
        : '';
    audio.playBroadcastUrls(clipUrl ? [clipUrl] : [], true, text, true);
    showToast('💛 ' + text.slice(0, 22) + (text.length > 22 ? '...' : ''), 3200);
  }

  // 手动切换下一站（小朋友特别喜欢连点听各个站名！）
  function jumpToNextStationManual() {
    var list = getStations();
    if (state.stationIndex + 1 >= list.length) {
      // 到终点后自动调头！
      state.dirIndex = state.dirIndex === 0 ? 1 : 0;
      state.stationIndex = 0;
      state.arrivedAtStation = true;
      state.distToStation = 8;
      state.waitingPassengers = 2 + Math.floor(Math.random() * 3);
      syncStationRefs();
      updateLedDisplay();
      var newDir = getDir();
      showToast('🔄 已在终点掉头：开往 ' + newDir.to, 2600);
      announceDeparture();
      return;
    }
    state.stationIndex++;
    state.arrivedAtStation = true;
    state.announcedApproaching = true;
    state.distToStation = 6;
    state.waitingPassengers = 2 + Math.floor(Math.random() * 3);
    syncStationRefs();
    var cur = getCurrentStation();
    var isLast = state.stationIndex === list.length - 1;
    updateLedDisplay();
    announceArrival(cur, isLast);
    showToast('🚏 已到达：' + cur.name, 2500);
  }

  function jumpToSpecificStation(index) {
    var list = getStations();
    if (index < 0 || index >= list.length) return;
    state.stationIndex = index;
    state.speedKmh = 0;
    state.cruiseOn = false;
    state.arrivedAtStation = true;
    state.announcedApproaching = true;
    state.distToStation = 6;
    state.laneOffset = 0.45;
    state.waitingPassengers = 2 + Math.floor(Math.random() * 3);
    syncStationRefs();
    updateAllUI();
    closeRouteModal();
    var cur = getCurrentStation();
    var isLast = index === list.length - 1;
    showToast('🚌 已停靠：' + cur.name, 2600);
    announceArrival(cur, isLast);
  }

  // ==================== 车门、灯光、档位、雨刷控制 ====================
  function toggleFrontDoor() {
    if (Math.abs(state.speedKmh) > 5) {
      showToast('⚠️ 行驶中请先刹车停稳再开前门哦！', 2200);
      audio.playSwitchClick();
      return;
    }
    state.frontDoorOpen = !state.frontDoorOpen;
    state.airPressure = Math.max(0.66, state.airPressure - 0.04);
    audio.playDoorPneumatic(state.frontDoorOpen);
    if (state.frontDoorOpen) {
      state.cruiseOn = false;
      state.boardingTimer = 1.95; // 让“前门已开，欢迎乘车，上车请刷卡”播完再陆续刷卡上车
      var openUrl = getSysVoiceUrl('door_front_open');
      audio.playBroadcastUrls(openUrl ? [openUrl] : [], false, '前门已开，欢迎乘车，上车请刷卡。', true, 260);
      showToast('🚪 前门已打开 · 欢迎乘车，上车请刷卡', 2400);
    } else {
      var closeUrl = getSysVoiceUrl('door_front_close');
      audio.playBroadcastUrls(closeUrl ? [closeUrl] : [], false, '前门关闭，请当心夹手。', true, 220);
      showToast('🚪 前门已关闭 · 请当心夹手', 1800);
    }
    updateDoorButtons();
    updateCruiseButton();
  }

  function toggleRearDoor() {
    if (Math.abs(state.speedKmh) > 5) {
      showToast('⚠️ 行驶中请先刹车停稳再开后门哦！', 2200);
      audio.playSwitchClick();
      return;
    }
    state.rearDoorOpen = !state.rearDoorOpen;
    state.airPressure = Math.max(0.66, state.airPressure - 0.04);
    audio.playDoorPneumatic(state.rearDoorOpen);
    if (state.rearDoorOpen) {
      state.cruiseOn = false;
      state.alightingTimer = 2.0; // 让“后门已开，下车请刷卡，开门请当心”播完再刷卡下车
      var rOpenUrl = getSysVoiceUrl('door_rear_open');
      audio.playBroadcastUrls(rOpenUrl ? [rOpenUrl] : [], false, '后门已开，下车请刷卡，开门请当心。', true, 260);
      showToast('🚪 后门已打开 · 下车请刷卡，开门请当心', 2400);
    } else {
      var rCloseUrl = getSysVoiceUrl('door_rear_close');
      audio.playBroadcastUrls(rCloseUrl ? [rCloseUrl] : [], false, '后门关闭，请注意安全。', true, 220);
      showToast('🚪 后门已关闭 · 请注意安全', 1800);
    }
    updateDoorButtons();
    updateCruiseButton();
  }

  function closeAllDoorsAuto(speakAutoClose) {
    var closedAny = false;
    if (state.frontDoorOpen) {
      state.frontDoorOpen = false;
      closedAny = true;
    }
    if (state.rearDoorOpen) {
      state.rearDoorOpen = false;
      closedAny = true;
    }
    if (closedAny) {
      state.airPressure = Math.max(0.66, state.airPressure - 0.04);
      audio.playDoorPneumatic(false);
      updateDoorButtons();
      if (speakAutoClose) {
        var acUrl = getSysVoiceUrl('door_auto_close');
        audio.playBroadcastUrls(acUrl ? [acUrl] : [], false, '车门已关闭，准备发车。', true, 220);
      }
    }
  }

  function toggleTurnSignal(side) {
    audio.playSwitchClick();
    if (state.turnSignal === side) {
      state.turnSignal = 'off';
    } else {
      state.turnSignal = side;
      state.blinkTimer = 0;
      state.blinkOn = true;
      audio.playTurnClick(true);
      // 还原北京纯电公交经典的转弯安全语音提示！
      var turnKey = side === 'left' ? 'turn_left' : 'turn_right';
      var turnTxt = side === 'left' ? '车辆左转弯，请注意安全。' : '车辆右转弯，请注意安全。';
      var turnUrl = getSysVoiceUrl(turnKey);
      audio.playBroadcastUrls(turnUrl ? [turnUrl] : [], false, turnTxt, true, 120);
    }
    updateLightButtons();
  }

  function toggleHazard() {
    audio.playSwitchClick();
    state.hazard = !state.hazard;
    if (state.hazard) {
      state.blinkTimer = 0;
      state.blinkOn = true;
      audio.playTurnClick(true);
    }
    updateLightButtons();
  }

  function toggleHeadlights() {
    audio.playSwitchClick();
    state.headlights = !state.headlights;
    updateLightButtons();
  }

  function cycleWiper() {
    audio.playSwitchClick();
    state.wiperMode = (state.wiperMode + 1) % 3;
    updateLightButtons();
  }

  function setGear(g) {
    if (state.gear === g) return;
    if (g === 'R' && state.speedKmh > 8) {
      audio.playSwitchClick();
      showToast('⚠️ 前进中请先刹车减速，再挂倒挡 R 哦！', 2200);
      return;
    }
    audio.playSwitchClick();
    state.gear = g;
    if (g !== 'D') {
      state.cruiseOn = false;
    }
    if (g === 'R') {
      state.reverseBeepTimer = 0;
      audio.playReverseBeep();
      var revUrl = getSysVoiceUrl('sys_reverse');
      audio.playBroadcastUrls(revUrl ? [revUrl] : [], false, '倒车，请注意！', true);
      showToast('⚠️ 倒车请注意！', 2200);
    } else if (g === 'D') {
      showToast('🟢 前进挡 D 已挂入', 1400);
    } else {
      showToast('⚪ 空挡 N', 1200);
    }
    updateGearButtons();
    updateCruiseButton();
  }

  function toggleCruise() {
    audio.playSwitchClick();
    if (state.cruiseOn) {
      state.cruiseOn = false;
      showToast('自动巡航已关闭', 1400);
      updateCruiseButton();
      return;
    }
    if (state.gear !== 'D') {
      state.gear = 'D';
      updateGearButtons();
    }
    if (state.frontDoorOpen || state.rearDoorOpen) {
      closeAllDoorsAuto(false);
    }
    if (state.arrivedAtStation) {
      departFromCurrentStation();
    }
    state.cruiseOn = true;
    showToast('🤖 自动巡航开启：自动平稳驾驶并靠站停车！', 2500);
    updateCruiseButton();
  }

  function departFromCurrentStation() {
    var list = getStations();
    if (state.stationIndex >= list.length - 1) {
      // 终点站发车自动换向！
      state.dirIndex = state.dirIndex === 0 ? 1 : 0;
      state.stationIndex = 0;
    }
    state.arrivedAtStation = false;
    state.announcedApproaching = false;
    state.distToStation = state.stationSpacing;
    state.waitingPassengers = 1 + Math.floor(Math.random() * 4);
    syncStationRefs();
    announceDeparture();
  }

  function flashDoorWarning() {
    if (state.frontDoorOpen) {
      els.btnFrontDoor.classList.add('warn-flash');
      setTimeout(function () { els.btnFrontDoor.classList.remove('warn-flash'); }, 500);
    }
    if (state.rearDoorOpen) {
      els.btnRearDoor.classList.add('warn-flash');
      setTimeout(function () { els.btnRearDoor.classList.remove('warn-flash'); }, 500);
    }
  }

  // ==================== UI 同步更新 ====================
  function updateLedDisplay() {
    var dir = getDir();
    var list = getStations();
    var cur = getCurrentStation();
    var next = getNextStation();

    els.ledDirectionText.textContent = dir.label;
    els.ledStopCounter.textContent = (state.stationIndex + 1) + '/' + list.length;
    els.announcerStationMini.textContent = cur.name;

    if (state.arrivedAtStation) {
      els.ledMainText.textContent = '已到站：' + cur.name + ' · 上下车请刷卡 · 开门请当心';
      els.ledMainText.className = 'led-main-text arrived';
      els.hudNextName.textContent = '已停靠：' + cur.name;
      els.hudNextDist.textContent = '到站';
      els.hudDot.className = 'hud-dot near';
    } else {
      var distRounded = Math.max(0, Math.round(state.distToStation));
      if (state.distToStation <= 85) {
        els.ledMainText.textContent = '前方到站：' + next.name + ' · 请从后门下车刷卡';
        els.ledMainText.className = 'led-main-text';
        els.hudDot.className = 'hud-dot near';
      } else {
        els.ledMainText.textContent = '兴15路 开往' + dir.to + ' · 下一站：' + next.name;
        els.ledMainText.className = 'led-main-text';
        els.hudDot.className = 'hud-dot';
      }
      els.hudNextName.textContent = '下一站：' + next.name;
      els.hudNextDist.textContent = distRounded + 'm';
    }
  }

  function updateDoorButtons() {
    if (state.frontDoorOpen) {
      els.btnFrontDoor.className = 'door-btn door-front open';
      els.frontDoorStatus.textContent = '已打开 · 点我关门';
      els.ttFrontDoor.className = 'tt tt-door on';
    } else {
      els.btnFrontDoor.className = 'door-btn door-front';
      els.frontDoorStatus.textContent = '已关闭 · 点我开门';
      els.ttFrontDoor.className = 'tt tt-door';
    }

    if (state.rearDoorOpen) {
      els.btnRearDoor.className = 'door-btn door-rear open';
      els.rearDoorStatus.textContent = '已打开 · 点我关门';
      els.ttRearDoor.className = 'tt tt-door on';
    } else {
      els.btnRearDoor.className = 'door-btn door-rear';
      els.rearDoorStatus.textContent = '已关闭 · 点我开门';
      els.ttRearDoor.className = 'tt tt-door';
    }
  }

  function updateLightButtons() {
    els.btnLeftTurn.className = 'rocker-btn' + (state.turnSignal === 'left' ? ' active' : '');
    els.btnRightTurn.className = 'rocker-btn' + (state.turnSignal === 'right' ? ' active' : '');
    els.btnHazard.className = 'rocker-btn rocker-red' + (state.hazard ? ' active' : '');
    els.btnHeadlights.className = 'rocker-btn rocker-cyan' + (state.headlights ? ' active' : '');
    els.ttBeam.className = 'tt tt-beam' + (state.headlights ? ' on' : '');

    var wiperTexts = ['雨刷·关', '雨刷·慢', '雨刷·快'];
    els.wiperLabel.textContent = wiperTexts[state.wiperMode];
    els.btnWiper.className = 'rocker-btn rocker-blue' + (state.wiperMode > 0 ? ' active' : '');
  }

  function updateGearButtons() {
    var btns = document.querySelectorAll('.gear-btn');
    for (var i = 0; i < btns.length; i++) {
      var g = btns[i].getAttribute('data-gear');
      btns[i].className = 'gear-btn' + (g === state.gear ? ' active' : '');
    }
    els.clusterGear.textContent = state.gear;
    els.clusterGear.className =
      'cluster-gear' + (state.gear === 'R' ? ' gear-r' : state.gear === 'N' ? ' gear-n' : '');
  }

  function updateCruiseButton() {
    els.btnCruise.className = 'cruise-btn' + (state.cruiseOn ? ' active' : '');
    els.cruiseText.textContent = state.cruiseOn ? '巡航中' : '自动巡航';
  }

  function updateEnvButtons() {
    els.dayNightBtn.textContent = state.isNight ? '🌙 夜晚' : '☀️ 白天';
    els.weatherBtn.textContent = state.weather === 'rain' ? '🌧 下雨' : '🌤 晴天';
    els.muteBtn.textContent = audio.muted ? '🔇' : '🔊';
  }

  function updateClusterReadouts() {
    var absSpd = Math.round(Math.abs(state.speedKmh));
    els.speedValue.textContent = absSpd;
    els.ttPark.className = 'tt tt-park' + (absSpd === 0 ? ' on' : '');
    if (els.ttBrake) {
      els.ttBrake.className = 'tt tt-brake' + (state.isBraking ? ' on' : '');
    }

    var leftOn = state.blinkOn && (state.turnSignal === 'left' || state.hazard);
    var rightOn = state.blinkOn && (state.turnSignal === 'right' || state.hazard);
    els.ttLeft.className = 'tt tt-turn' + (leftOn ? ' on' : '');
    els.ttRight.className = 'tt tt-turn' + (rightOn ? ' on' : '');

    els.airValue.textContent = state.airPressure.toFixed(2);
    var airPct = Math.max(20, Math.min(100, ((state.airPressure - 0.5) / 0.35) * 100));
    els.airBarFill.style.width = airPct.toFixed(0) + '%';

    els.batteryValue.textContent = Math.max(15, Math.round(state.batterySoc)) + '%';
    els.paxValue.textContent = state.onboardPassengers + '人';

    // 靠近站台但车速较快时，刹车踏板温和泛金光提示宝宝可以点刹车靠站！
    var shouldHintBrake = !state.arrivedAtStation && state.distToStation < 65 && state.speedKmh > 6;
    var brakeClasses = 'pedal-btn pedal-brake';
    if (state.input.brake) brakeClasses += ' pressed';
    if (shouldHintBrake) brakeClasses += ' pulse-stop';
    els.btnBrake.className = brakeClasses;
  }

  function updateAllUI() {
    updateLedDisplay();
    updateDoorButtons();
    updateLightButtons();
    updateGearButtons();
    updateCruiseButton();
    updateEnvButtons();
    updateClusterReadouts();
  }

  // ==================== 站点选择弹窗 ====================
  function openRouteModal() {
    renderStationModalList();
    els.routeModal.className = 'modal-backdrop open';
  }

  function closeRouteModal() {
    els.routeModal.className = 'modal-backdrop';
  }

  function renderStationModalList() {
    var dir = getDir();
    var list = dir.stations;
    els.modalDirSummary.textContent = '当前方向：' + dir.label + '（共 ' + list.length + ' 站）';
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var curClass = i === state.stationIndex ? ' current' : '';
      html +=
        '<button type="button" class="station-pill' +
        curClass +
        '" data-st-idx="' +
        i +
        '">' +
        '<span class="st-idx">' +
        (i + 1) +
        '</span>' +
        '<span class="st-txt">' +
        list[i].name +
        '</span>' +
        '</button>';
    }
    els.stationListGrid.innerHTML = html;
  }

  // 零延迟点击绑定（iPad mini 2 用 touchstart 消除 300ms 延迟，电脑用 mousedown 即按即响）
  function bindFastTap(el, handler) {
    if (!el) return;
    var lastTouchTime = 0;

    el.addEventListener(
      'touchstart',
      function (e) {
        e.preventDefault();
        lastTouchTime = Date.now();
        handler(e);
      },
      { passive: false }
    );

    el.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (Date.now() - lastTouchTime < 500) return;
      handler(e);
    });
  }

  // ==================== 多点触控 + 鼠标统一交互工具 ====================
  function bindHoldButton(el, onDown, onUp) {
    if (!el) return;
    var activeTouchId = null;
    var mouseActive = false;

    el.addEventListener(
      'touchstart',
      function (e) {
        e.preventDefault();
        if (activeTouchId !== null) return;
        var t = e.changedTouches[0];
        activeTouchId = t.identifier;
        el.classList.add('pressed');
        onDown();
      },
      { passive: false }
    );

    function endTouch(e) {
      if (activeTouchId === null) return;
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === activeTouchId) {
          activeTouchId = null;
          el.classList.remove('pressed');
          onUp();
          break;
        }
      }
    }
    el.addEventListener('touchend', endTouch, { passive: false });
    el.addEventListener('touchcancel', endTouch, { passive: false });

    el.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      mouseActive = true;
      el.classList.add('pressed');
      onDown();
    });

    function endMouse() {
      if (!mouseActive) return;
      mouseActive = false;
      el.classList.remove('pressed');
      onUp();
    }
    global.addEventListener('mouseup', endMouse);
    el.addEventListener('mouseleave', endMouse);
  }

  // 方向盘直接触摸/鼠标旋转交互（支持边转方向盘边踩油门！）
  function setupSteeringWheelInteraction() {
    var container = els.wheelContainer;
    var wheelTouchId = null;
    var wheelMouseDown = false;
    var lastPointerAngle = 0;

    function getPointerAngle(clientX, clientY) {
      var rect = container.getBoundingClientRect();
      var cx = rect.left + rect.width * 0.5;
      var cy = rect.top + rect.height * 0.5;
      return Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI);
    }

    function applyAngleDelta(newAngle) {
      var delta = newAngle - lastPointerAngle;
      // 处理 ±180° 跨越
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      lastPointerAngle = newAngle;
      state.steerAngle = Math.max(-420, Math.min(420, state.steerAngle + delta * 1.35));
    }

    function isInsideEl(node, parentEl) {
      var cur = node;
      while (cur) {
        if (cur === parentEl) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    container.addEventListener(
      'touchstart',
      function (e) {
        // 如果点的是中间喇叭盖，不抢占旋转手势（兼容 iOS 12 文本节点 target）
        if (isInsideEl(e.target, els.wheelHornHub)) return;
        e.preventDefault();
        if (wheelTouchId !== null) return;
        var t = e.changedTouches[0];
        wheelTouchId = t.identifier;
        state.input.wheelDragging = true;
        lastPointerAngle = getPointerAngle(t.clientX, t.clientY);
      },
      { passive: false }
    );

    global.addEventListener(
      'touchmove',
      function (e) {
        if (wheelTouchId === null) return;
        for (var i = 0; i < e.changedTouches.length; i++) {
          var t = e.changedTouches[i];
          if (t.identifier === wheelTouchId) {
            e.preventDefault();
            applyAngleDelta(getPointerAngle(t.clientX, t.clientY));
            break;
          }
        }
      },
      { passive: false }
    );

    function endWheelTouch(e) {
      if (wheelTouchId === null) return;
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === wheelTouchId) {
          wheelTouchId = null;
          state.input.wheelDragging = false;
          break;
        }
      }
    }
    global.addEventListener('touchend', endWheelTouch, { passive: false });
    global.addEventListener('touchcancel', endWheelTouch, { passive: false });

    // 电脑鼠标拖拽方向盘
    container.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (isInsideEl(e.target, els.wheelHornHub)) return;
      e.preventDefault();
      wheelMouseDown = true;
      state.input.wheelDragging = true;
      lastPointerAngle = getPointerAngle(e.clientX, e.clientY);
    });

    global.addEventListener('mousemove', function (e) {
      if (!wheelMouseDown) return;
      applyAngleDelta(getPointerAngle(e.clientX, e.clientY));
    });

    global.addEventListener('mouseup', function () {
      if (!wheelMouseDown) return;
      wheelMouseDown = false;
      state.input.wheelDragging = false;
    });
  }

  // 按键盘时让屏幕上对应按钮同步闪烁按下效果，所见即所得！
  function flashButtonPress(el) {
    if (!el) return;
    el.classList.add('pressed');
    setTimeout(function () {
      el.classList.remove('pressed');
    }, 160);
  }

  // ==================== 电脑全套键盘控制（空格=刹车亮尾灯，W/↑=油门，A/D=转向，F=喇叭） ====================
  function setupKeyboardControls() {
    global.addEventListener('keydown', function (e) {
      if (!state.started) {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          startBusExperience();
        }
        return;
      }
      // 防止空格/回车误触发当前获得焦点的某个按钮
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') {
        try { document.activeElement.blur(); } catch (err) {}
      }

      var k = e.key ? e.key.toLowerCase() : '';
      var code = e.code || '';

      if (code === 'Space' || k === 'arrowdown' || k === 's') {
        e.preventDefault();
        state.input.brake = true;
        state.cruiseOn = false;
        updateCruiseButton();
        els.btnBrake.classList.add('pressed');
      } else if (k === 'arrowup' || k === 'w') {
        e.preventDefault();
        state.input.throttle = true;
        els.btnThrottle.classList.add('pressed');
      } else if (k === 'arrowleft' || k === 'a') {
        e.preventDefault();
        state.input.steerLeft = true;
        els.btnSteerLeft.classList.add('pressed');
      } else if (k === 'arrowright' || k === 'd') {
        e.preventDefault();
        state.input.steerRight = true;
        els.btnSteerRight.classList.add('pressed');
      } else if (k === 'f' || code === 'Enter') {
        e.preventDefault();
        if (!state.input.horn) {
          state.input.horn = true;
          els.btnHorn.classList.add('pressed');
          els.wheelHornHub.classList.add('pressed');
          audio.startHorn();
        }
      } else if (!e.repeat) {
        if (k === '1') { toggleFrontDoor(); flashButtonPress(els.btnFrontDoor); }
        else if (k === '2') { toggleRearDoor(); flashButtonPress(els.btnRearDoor); }
        else if (k === '3') { triggerICCardSwipe(false, true); }
        else if (k === 'q') { toggleTurnSignal('left'); flashButtonPress(els.btnLeftTurn); }
        else if (k === 'e') { toggleTurnSignal('right'); flashButtonPress(els.btnRightTurn); }
        else if (k === 'h') { toggleHazard(); flashButtonPress(els.btnHazard); }
        else if (k === 'l') { toggleHeadlights(); flashButtonPress(els.btnHeadlights); }
        else if (k === 'k') { cycleWiper(); flashButtonPress(els.btnWiper); }
        else if (k === 'b') {
          var st = state.arrivedAtStation ? getCurrentStation() : getNextStation();
          var list = getStations();
          announceArrival(st, st.name === list[list.length - 1].name);
          flashButtonPress(els.btnAnnounceArrive);
          showToast('📢 正在播报进站：' + st.name, 2200);
        } else if (k === 'v') {
          announceDeparture();
          flashButtonPress(els.btnAnnounceDepart);
          showToast('🚌 正在播报起步：下一站 ' + getNextStation().name, 2200);
        } else if (k === 'j') {
          announceSafety();
          flashButtonPress(els.btnAnnounceSafety);
        } else if (k === 'n') {
          jumpToNextStationManual();
          flashButtonPress(els.btnNextStation);
        } else if (k === 'c') {
          toggleCruise();
          flashButtonPress(els.btnCruise);
        } else if (k === 'r') {
          setGear(state.gear === 'R' ? 'D' : 'R');
        } else if (k === 'g') {
          var nextGear = state.gear === 'D' ? 'N' : state.gear === 'N' ? 'R' : 'D';
          setGear(nextGear);
        } else if (k === 't') {
          audio.playSwitchClick();
          state.isNight = !state.isNight;
          updateEnvButtons();
        } else if (k === 'u') {
          audio.playSwitchClick();
          state.weather = state.weather === 'rain' ? 'sunny' : 'rain';
          updateEnvButtons();
        } else if (k === 'm') {
          audio.setMuted(!audio.muted);
          updateEnvButtons();
        }
      }
    });

    global.addEventListener('keyup', function (e) {
      var k = e.key ? e.key.toLowerCase() : '';
      var code = e.code || '';
      if (code === 'Space' || k === 'arrowdown' || k === 's') {
        state.input.brake = false;
        els.btnBrake.classList.remove('pressed');
      } else if (k === 'arrowup' || k === 'w') {
        state.input.throttle = false;
        state.input.throttleHoldWithDoorOpen = 0;
        els.btnThrottle.classList.remove('pressed');
      } else if (k === 'arrowleft' || k === 'a') {
        state.input.steerLeft = false;
        els.btnSteerLeft.classList.remove('pressed');
      } else if (k === 'arrowright' || k === 'd') {
        state.input.steerRight = false;
        els.btnSteerRight.classList.remove('pressed');
      } else if (k === 'f' || code === 'Enter') {
        state.input.horn = false;
        els.btnHorn.classList.remove('pressed');
        els.wheelHornHub.classList.remove('pressed');
        audio.stopHorn();
      }
    });
  }

  // ==================== 60FPS 主仿真循环 ====================
  var lastTime = 0;
  var uiThrottleAccum = 0;

  function tick(ts) {
    if (!lastTime) lastTime = ts;
    var dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;
    state.time += dt;

    // 1. 转向盘与车道偏移物理
    if (state.input.steerLeft) {
      state.steerAngle = Math.max(-420, state.steerAngle - 390 * dt);
    } else if (state.input.steerRight) {
      state.steerAngle = Math.min(420, state.steerAngle + 390 * dt);
    } else if (!state.input.wheelDragging) {
      // 松手后自动平顺回正（行车时回正更快，静止时也缓缓回正方便宝宝）
      var returnRate = Math.abs(state.speedKmh) > 2 ? 320 : 140;
      if (Math.abs(state.steerAngle) < returnRate * dt) {
        state.steerAngle = 0;
      } else {
        state.steerAngle -= (state.steerAngle > 0 ? 1 : -1) * returnRate * dt;
      }
    }

    // 更新方向盘 DOM 旋转（开启 GPU 加速）
    els.steeringWheel.style.webkitTransform = 'rotate(' + state.steerAngle.toFixed(1) + 'deg)';
    els.steeringWheel.style.transform = 'rotate(' + state.steerAngle.toFixed(1) + 'deg)';

    // 2. 油门 / 刹车 / 自动巡航 纵向物理
    var doorsOpen = state.frontDoorOpen || state.rearDoorOpen;
    var accelerating = false;
    var braking = false;

    if (state.input.brake) {
      braking = true;
      state.cruiseOn = false;
      if (state.speedKmh > 0) {
        state.speedKmh = Math.max(0, state.speedKmh - 26 * dt);
      } else if (state.speedKmh < 0) {
        state.speedKmh = Math.min(0, state.speedKmh + 26 * dt);
      }
    } else if (state.input.throttle) {
      if (doorsOpen) {
        // 车门未关时先语音温柔提醒；若宝宝持续按住油门超过 1.15 秒则自动帮他关门发车！
        if (state.input.throttleHoldWithDoorOpen === 0) {
          showToast('🚪 车门还没关好哦，点车门关门（长按油门也会自动关门）', 2400);
          flashDoorWarning();
          var warnUrl = getSysVoiceUrl('door_warn_open');
          audio.playBroadcastUrls(warnUrl ? [warnUrl] : [], false, '车门还没关好，请先关门再发车。', true);
        }
        state.input.throttleHoldWithDoorOpen += dt;
        if (state.input.throttleHoldWithDoorOpen > 1.15) {
          // 若停靠在站台，下一帧会立刻播完整的起步报站，无需先播“车门已关闭”避免打架
          closeAllDoorsAuto(!state.arrivedAtStation);
          showToast('🚪 已自动关好车门，出发咯！', 1800);
          state.input.throttleHoldWithDoorOpen = 0;
        }
      } else if (state.gear === 'D') {
        accelerating = true;
        if (state.arrivedAtStation) {
          departFromCurrentStation();
        }
        state.speedKmh = Math.min(46, state.speedKmh + 16 * dt);
      } else if (state.gear === 'R') {
        accelerating = true;
        state.speedKmh = Math.max(-14, state.speedKmh - 12 * dt);
      }
    } else if (state.cruiseOn && state.gear === 'D' && !doorsOpen) {
      // 自动巡航：站间 28km/h，接近站台自动平顺减速并精准停靠在兴15路站牌旁！
      if (!state.arrivedAtStation) {
        if (state.distToStation < 34) {
          braking = true;
          var targetSpd = Math.max(0, (state.distToStation - 4) * 0.9);
          if (state.speedKmh > targetSpd) {
            state.speedKmh = Math.max(targetSpd, state.speedKmh - 18 * dt);
          }
          if (state.distToStation <= 6 && state.speedKmh < 2.2) {
            state.speedKmh = 0;
            state.cruiseOn = false;
            updateCruiseButton();
            handleStationStopped();
          }
        } else {
          accelerating = state.speedKmh < 27;
          if (state.speedKmh < 28) {
            state.speedKmh = Math.min(28, state.speedKmh + 11 * dt);
          }
        }
      }
    } else {
      // 自然滑行阻力
      if (state.speedKmh > 0) {
        state.speedKmh = Math.max(0, state.speedKmh - 5.2 * dt);
      } else if (state.speedKmh < 0) {
        state.speedKmh = Math.min(0, state.speedKmh + 6.5 * dt);
      }
    }

    // 记录实时刹车状态（供仪表盘红色刹车指示灯与两侧外后视镜红色刹车尾灯反光使用！）
    state.isBraking = braking;

    // 停稳刹停放气音效
    var isMovingNow = Math.abs(state.speedKmh) > 0.6;
    if (state.wasMoving && !isMovingNow && braking) {
      audio.playBrakeHiss();
      state.airPressure = Math.max(0.68, state.airPressure - 0.025);
    }
    state.wasMoving = isMovingNow;

    // 倒车蜂鸣
    if (state.gear === 'R' && state.started) {
      state.reverseBeepTimer += dt;
      if (state.reverseBeepTimer >= 1.1) {
        state.reverseBeepTimer = 0;
        audio.playReverseBeep();
      }
    }

    // 横向变道 + 靠近站台温柔向右靠站辅助
    var mps = state.speedKmh / 3.6;
    if (Math.abs(state.speedKmh) > 0.4) {
      var steerFactor = (state.steerAngle / 420) * (state.speedKmh >= 0 ? 1 : -1);
      state.laneOffset += steerFactor * dt * 0.95;
      // 如果开着自动巡航且接近站台，自动平稳靠右进港湾
      if (state.cruiseOn && state.distToStation < 90 && !state.input.wheelDragging) {
        state.laneOffset += (0.46 - state.laneOffset) * dt * 1.4;
      }
      state.laneOffset = Math.max(-0.55, Math.min(0.62, state.laneOffset));

      // 路面滚动与站距推进（倒车时也可以从站台倒退出去再往前开回站台！）
      state.roadScroll += mps * dt * 0.34;
      if (!state.arrivedAtStation) {
        state.distToStation -= mps * dt * 1.18;
      } else if (state.speedKmh < -0.5) {
        state.distToStation = Math.min(60, state.distToStation - mps * dt * 1.18);
      }
      // 极缓电量消耗
      state.batterySoc = Math.max(20, state.batterySoc - Math.abs(mps) * dt * 0.003);
    }

    // 3. 站台接近预告 & 手动停靠到站判定
    if (!state.arrivedAtStation) {
      if (!state.announcedApproaching && state.distToStation <= 85 && state.distToStation > 10) {
        state.announcedApproaching = true;
        var nextSt = getNextStation();
        var list = getStations();
        var isLast = state.stationIndex + 1 >= list.length - 1;
        announceArrival(nextSt, isLast);
        showToast('🚏 前方到站：' + nextSt.name + '，减速靠站准备开门', 3400);
      }

      // 手动刹车停在站台范围内（-20m ~ +28m）自动识别为已进站停靠！
      if (Math.abs(state.speedKmh) < 0.5 && state.distToStation <= 28 && state.distToStation >= -20) {
        handleStationStopped();
      }

      // 如果宝宝直接开过站没停车，平滑切到下一站继续开心开！
      if (state.distToStation < -26) {
        var stList = getStations();
        if (state.stationIndex + 1 < stList.length - 1) {
          state.stationIndex++;
          state.distToStation = state.stationSpacing;
          state.announcedApproaching = false;
          state.waitingPassengers = 2 + Math.floor(Math.random() * 3);
          syncStationRefs();
          announceDeparture();
        } else {
          // 终点站温柔自动停稳
          state.speedKmh = 0;
          state.cruiseOn = false;
          updateCruiseButton();
          handleStationStopped();
        }
      }
    }

    // 4. 转向灯与双闪闪烁节奏 (0.45s 真实继电器频率)
    if (state.turnSignal !== 'off' || state.hazard) {
      state.blinkTimer += dt;
      if (state.blinkTimer >= 0.45) {
        state.blinkTimer -= 0.45;
        state.blinkOn = !state.blinkOn;
        audio.playTurnClick(state.blinkOn);
      }
    } else {
      state.blinkOn = false;
      state.blinkTimer = 0;
    }

    // 5. 雨刷平滑摆动
    if (state.wiperMode > 0) {
      var wSpeed = state.wiperMode === 1 ? 2.8 : 5.2;
      state.wiperPhase += dt * wSpeed;
      var sVal = Math.sin(state.wiperPhase);
      state.wiperAngle = -0.78 + ((sVal + 1) * 0.5) * 1.46; // -0.78 ~ +0.68
      var curDir = Math.cos(state.wiperPhase) >= 0 ? 1 : -1;
      if (curDir !== state.lastWiperDir) {
        state.lastWiperDir = curDir;
        audio.playWiperSwoosh();
      }
    } else {
      // 归位到挡风玻璃左下停靠位
      if (state.wiperAngle > -0.78) {
        state.wiperAngle = Math.max(-0.78, state.wiperAngle - dt * 2.5);
      }
    }

    // 6. 车门平滑开合动画 & 乘客刷卡上下车！
    var frontTarget = state.frontDoorOpen ? 1 : 0;
    state.frontDoorProgress += (frontTarget - state.frontDoorProgress) * Math.min(1, dt * 6.5);
    var rearTarget = state.rearDoorOpen ? 1 : 0;
    state.rearDoorProgress += (rearTarget - state.rearDoorProgress) * Math.min(1, dt * 6.5);

    // 前门开着且停在站台，候车乘客陆续刷北京一卡通上车！
    if (state.frontDoorOpen && state.frontDoorProgress > 0.7 && state.arrivedAtStation && state.waitingPassengers > 0) {
      state.boardingTimer -= dt;
      if (state.boardingTimer <= 0) {
        state.waitingPassengers--;
        state.onboardPassengers = Math.min(28, state.onboardPassengers + 1);
        triggerICCardSwipe(false, false);
        state.boardingTimer = 1.15 + Math.random() * 0.55;
      }
    }

    // 后门开着且停在站台，车上乘客下车刷卡！
    if (state.rearDoorOpen && state.rearDoorProgress > 0.7 && state.arrivedAtStation && state.onboardPassengers > 2) {
      state.alightingTimer -= dt;
      if (state.alightingTimer <= 0) {
        state.onboardPassengers = Math.max(2, state.onboardPassengers - 1);
        triggerICCardSwipe(true, false);
        state.alightingTimer = 1.35 + Math.random() * 0.65;
      }
    }

    // 气压泵自动补压回 0.80 MPa
    if (state.airPressure < 0.80) {
      state.airPressure = Math.min(0.80, state.airPressure + dt * 0.018);
    }

    // 7. 纯电牵引电机声音跟随车速
    audio.updateEvMotor(Math.abs(state.speedKmh), accelerating, braking);

    // 8. 渲染 2.5D 街景与车内后视镜
    if (world) {
      world.render(state, dt);
    }

    // 9. 高频 UI 节流更新（每 ~80ms 更新 DOM 文本，保护 iPad mini 2 性能）
    uiThrottleAccum += dt;
    if (uiThrottleAccum >= 0.08) {
      uiThrottleAccum = 0;
      updateClusterReadouts();
      updateLedDisplay();
    }

    global.requestAnimationFrame(tick);
  }

  function handleStationStopped() {
    var list = getStations();
    if (!state.arrivedAtStation) {
      if (state.stationIndex + 1 < list.length) {
        state.stationIndex++;
      }
      state.arrivedAtStation = true;
      // 保留真实刹车停稳的位置（不瞬移跳帧），仅做温和夹紧
      state.distToStation = Math.max(-12, Math.min(22, state.distToStation));
      if (state.onboardPassengers < 4) {
        state.onboardPassengers = 4;
      }
      syncStationRefs();
      var cur = getCurrentStation();
      var isLast = state.stationIndex === list.length - 1;
      if (!state.announcedApproaching) {
        announceArrival(cur, isLast);
      }
      showToast('🚏 已精准停靠「' + cur.name + '」· 可以开前门上客、后门下客啦！', 3400);
      updateLedDisplay();
    }
  }

  // ==================== 启动与事件绑定 ====================
  function startBusExperience() {
    if (state.started) return;
    state.started = true;
    audio.unlock();
    audio.playIgnitionChime();
    els.ignitionOverlay.className = 'ignition-overlay hidden';
    prefetchUpcomingVoices();

    var startToken = audio.voiceToken;
    setTimeout(function () {
      if (audio.voiceToken !== startToken) return;
      var cur = getCurrentStation();
      var dir = getDir();
      var welcomeUrl = getSysVoiceUrl('sys_welcome');
      var fallback =
        '欢迎小司机驾驶北京兴顺达兴15路纯电动公交车！当前位于' +
        cur.name +
        '，开往' +
        dir.to +
        '方向，准备出发！';
      audio.playBroadcastUrls(welcomeUrl ? [welcomeUrl] : [], false, fallback, true);
      showToast('🚌 兴15路通电完成 · 点油门或自动巡航出发！', 3200);
    }, 520);
  }

  function init() {
    els.portraitNotice = $('portraitNotice');
    els.dismissPortraitBtn = $('dismissPortraitBtn');
    els.ignitionOverlay = $('ignitionOverlay');
    els.startBusBtn = $('startBusBtn');

    els.routeModalBtn = $('routeModalBtn');
    els.dayNightBtn = $('dayNightBtn');
    els.weatherBtn = $('weatherBtn');
    els.kbdToggleBtn = $('kbdToggleBtn');
    els.muteBtn = $('muteBtn');
    els.ledBoardBtn = $('ledBoardBtn');
    els.ledDirectionText = $('ledDirectionText');
    els.ledStopCounter = $('ledStopCounter');
    els.ledMainText = $('ledMainText');

    els.hudNextName = $('hudNextName');
    els.hudNextDist = $('hudNextDist');
    els.hudDot = document.querySelector('.hud-dot');
    els.toastBanner = $('toastBanner');
    els.cardReader = $('cardReader');
    els.icScreen = $('icScreen');
    els.icLine1 = $('icLine1');
    els.icLine2 = $('icLine2');

    els.announcerStationMini = $('announcerStationMini');
    els.btnAnnounceArrive = $('btnAnnounceArrive');
    els.btnAnnounceDepart = $('btnAnnounceDepart');
    els.btnAnnounceSafety = $('btnAnnounceSafety');
    els.btnNextStation = $('btnNextStation');

    els.btnLeftTurn = $('btnLeftTurn');
    els.btnHazard = $('btnHazard');
    els.btnRightTurn = $('btnRightTurn');
    els.btnHeadlights = $('btnHeadlights');
    els.btnWiper = $('btnWiper');
    els.wiperLabel = $('wiperLabel');
    els.btnHorn = $('btnHorn');

    els.ttLeft = $('ttLeft');
    els.ttBeam = $('ttBeam');
    els.ttFrontDoor = $('ttFrontDoor');
    els.ttBrake = $('ttBrake');
    els.ttRearDoor = $('ttRearDoor');
    els.ttPark = $('ttPark');
    els.ttRight = $('ttRight');
    els.speedValue = $('speedValue');
    els.clusterGear = $('clusterGear');
    els.airBarFill = $('airBarFill');
    els.airValue = $('airValue');
    els.batteryValue = $('batteryValue');
    els.paxValue = $('paxValue');

    els.wheelContainer = $('wheelContainer');
    els.steeringWheel = $('steeringWheel');
    els.wheelHornHub = $('wheelHornHub');
    els.btnSteerLeft = $('btnSteerLeft');
    els.btnSteerRight = $('btnSteerRight');

    els.btnFrontDoor = $('btnFrontDoor');
    els.btnRearDoor = $('btnRearDoor');
    els.frontDoorStatus = $('frontDoorStatus');
    els.rearDoorStatus = $('rearDoorStatus');
    els.btnCruise = $('btnCruise');
    els.cruiseText = $('cruiseText');
    els.btnBrake = $('btnBrake');
    els.btnThrottle = $('btnThrottle');

    els.routeModal = $('routeModal');
    els.closeModalBtn = $('closeModalBtn');
    els.flipDirectionBtn = $('flipDirectionBtn');
    els.modalDirSummary = $('modalDirSummary');
    els.stationListGrid = $('stationListGrid');

    syncStationRefs();
    world = new global.WorldRenderer($('worldCanvas'), $('mirrorCanvas'));

    // 启动按钮
    els.startBusBtn.addEventListener('click', startBusExperience);
    els.dismissPortraitBtn.addEventListener('click', function () {
      els.portraitNotice.classList.add('dismissed');
    });

    // 顶部控制条
    els.routeModalBtn.addEventListener('click', openRouteModal);
    els.closeModalBtn.addEventListener('click', closeRouteModal);
    els.routeModal.addEventListener('click', function (e) {
      if (e.target === els.routeModal) closeRouteModal();
    });
    els.flipDirectionBtn.addEventListener('click', function () {
      audio.playSwitchClick();
      state.dirIndex = state.dirIndex === 0 ? 1 : 0;
      state.stationIndex = 0;
      state.arrivedAtStation = true;
      state.distToStation = 6;
      syncStationRefs();
      renderStationModalList();
      updateAllUI();
      showToast('⇄ 已切换方向：' + getDir().label, 2200);
    });
    // 快捷亦庄实景地标一键直达
    var quickBtns = document.querySelectorAll('.quick-landmark-btn');
    for (var q = 0; q < quickBtns.length; q++) {
      (function (qb) {
        qb.addEventListener('click', function () {
          var targetName = qb.getAttribute('data-stop-name');
          var list = getStations();
          for (var idx = 0; idx < list.length; idx++) {
            if (list[idx].name === targetName) {
              jumpToSpecificStation(idx);
              return;
            }
          }
          // 若当前方向站名略有差异，先切换到往中芯国际方向再跳转
          state.dirIndex = 0;
          list = getStations();
          for (var idx2 = 0; idx2 < list.length; idx2++) {
            if (list[idx2].name === targetName) {
              jumpToSpecificStation(idx2);
              return;
            }
          }
        });
      })(quickBtns[q]);
    }

    els.stationListGrid.addEventListener('click', function (e) {
      var btn = e.target;
      while (btn && btn !== els.stationListGrid && !btn.getAttribute('data-st-idx')) {
        btn = btn.parentNode;
      }
      if (btn && btn.getAttribute('data-st-idx')) {
        jumpToSpecificStation(parseInt(btn.getAttribute('data-st-idx'), 10));
      }
    });

    bindFastTap(els.dayNightBtn, function () {
      audio.playSwitchClick();
      state.isNight = !state.isNight;
      if (state.isNight && !state.headlights) {
        showToast('🌙 天黑啦，可以按左侧“大灯”照亮马路哦！', 2600);
      }
      updateEnvButtons();
    });

    bindFastTap(els.weatherBtn, function () {
      audio.playSwitchClick();
      state.weather = state.weather === 'rain' ? 'sunny' : 'rain';
      if (state.weather === 'rain' && state.wiperMode === 0) {
        showToast('🌧 下雨啦，快按左侧“雨刷”把玻璃刮干净吧！', 2600);
      }
      updateEnvButtons();
    });

    // 电脑端默认显示键位提示徽章，触屏手机与 iPad 默认隐藏（点击“⌨️ 键位”随时切换）
    var isTouchOnly =
      ('ontouchstart' in global || (navigator.maxTouchPoints && navigator.maxTouchPoints > 0)) &&
      global.innerWidth <= 1024;
    if (isTouchOnly) {
      document.body.classList.add('hide-kbd');
    } else if (els.kbdToggleBtn) {
      els.kbdToggleBtn.classList.add('active');
    }

    bindFastTap(els.kbdToggleBtn, function () {
      audio.playSwitchClick();
      var hidden = document.body.classList.toggle('hide-kbd');
      if (hidden) {
        els.kbdToggleBtn.classList.remove('active');
      } else {
        els.kbdToggleBtn.classList.add('active');
      }
    });

    bindFastTap(els.muteBtn, function () {
      audio.setMuted(!audio.muted);
      updateEnvButtons();
    });

    bindFastTap(els.ledBoardBtn, function () {
      var st = state.arrivedAtStation ? getCurrentStation() : getNextStation();
      var list = getStations();
      announceArrival(st, st.name === list[list.length - 1].name);
    });

    // 点击北京一卡通刷卡机：零延迟即按即响“嘀！+ 播音”
    bindFastTap(els.cardReader, function () {
      triggerICCardSwipe(false, true);
    });

    // 报站器主机 4 大键（零延迟触发）
    bindFastTap(els.btnAnnounceArrive, function () {
      var st = state.arrivedAtStation ? getCurrentStation() : getNextStation();
      var list = getStations();
      announceArrival(st, st.name === list[list.length - 1].name);
      showToast('📢 正在播报进站：' + st.name, 2200);
    });
    bindFastTap(els.btnAnnounceDepart, function () {
      announceDeparture();
      showToast('🚌 正在播报起步：下一站 ' + getNextStation().name, 2200);
    });
    bindFastTap(els.btnAnnounceSafety, announceSafety);
    bindFastTap(els.btnNextStation, jumpToNextStationManual);

    // 灯光/雨刷开关（零延迟实体手感）
    bindFastTap(els.btnLeftTurn, function () { toggleTurnSignal('left'); });
    bindFastTap(els.btnRightTurn, function () { toggleTurnSignal('right'); });
    bindFastTap(els.btnHazard, toggleHazard);
    bindFastTap(els.btnHeadlights, toggleHeadlights);
    bindFastTap(els.btnWiper, cycleWiper);

    // 喇叭（左侧按喇叭键 + 方向盘中间 CRRC 喇叭盖都支持按住长鸣！）
    function onHornDown() {
      state.input.horn = true;
      audio.startHorn();
    }
    function onHornUp() {
      state.input.horn = false;
      audio.stopHorn();
    }
    bindHoldButton(els.btnHorn, onHornDown, onHornUp);
    bindHoldButton(els.wheelHornHub, onHornDown, onHornUp);

    // 左右转向辅助大键 + 直接转方向盘
    bindHoldButton(
      els.btnSteerLeft,
      function () { state.input.steerLeft = true; },
      function () { state.input.steerLeft = false; }
    );
    bindHoldButton(
      els.btnSteerRight,
      function () { state.input.steerRight = true; },
      function () { state.input.steerRight = false; }
    );
    setupSteeringWheelInteraction();

    // 车门控制（零延迟即按即开 + 气动放气声 + 真实开关门播音）
    bindFastTap(els.btnFrontDoor, toggleFrontDoor);
    bindFastTap(els.btnRearDoor, toggleRearDoor);

    // 电子换挡 D/N/R
    var gearBtns = document.querySelectorAll('.gear-btn');
    for (var i = 0; i < gearBtns.length; i++) {
      (function (btn) {
        bindFastTap(btn, function () {
          setGear(btn.getAttribute('data-gear'));
        });
      })(gearBtns[i]);
    }

    // 自动巡航
    bindFastTap(els.btnCruise, toggleCruise);

    // 油门 / 刹车大踏板（支持与方向盘多点触控同时按住！）
    bindHoldButton(
      els.btnThrottle,
      function () { state.input.throttle = true; },
      function () {
        state.input.throttle = false;
        state.input.throttleHoldWithDoorOpen = 0;
      }
    );
    bindHoldButton(
      els.btnBrake,
      function () {
        state.input.brake = true;
        state.cruiseOn = false;
        updateCruiseButton();
      },
      function () { state.input.brake = false; }
    );

    setupKeyboardControls();

    // 视口变化（旋转手机/iPad 或手机地址栏收起）实时重算 Canvas 分辨率
    var resizeTimer = null;
    function onResize() {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (world) world.resize();
      }, 120);
    }
    global.addEventListener('resize', onResize);
    global.addEventListener('orientationchange', function () {
      setTimeout(function () {
        if (world) world.resize();
      }, 240);
    });
    if (global.visualViewport && global.visualViewport.addEventListener) {
      global.visualViewport.addEventListener('resize', onResize);
    }

    updateAllUI();
    global.requestAnimationFrame(tick);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
