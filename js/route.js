// 北京大兴 兴15路 真实线路数据与配置 (兼容 iOS 12 / Safari 12 ES5/ES6 语法)
(function (global) {
  'use strict';

  // 兴15路：黄村火车站 ⇄ 中芯国际（北京市兴顺达客运有限责任公司，中车电动纯电动客车）
  // 完整保留真实双向站点，并标注地标类型（用于街景建筑变化）及地铁换乘信息
  var STATIONS_TO_SMIC = [
    { name: '黄村火车站', transfer: '地铁大兴线、国铁黄村站', zone: 'hub', landmark: '火车站广场' },
    { name: '站前环岛东', transfer: '', zone: 'town', landmark: '' },
    { name: '林校路', transfer: '', zone: 'town', landmark: '' },
    { name: '大兴桥西', transfer: '', zone: 'town', landmark: '' },
    { name: '大兴桥北', transfer: '', zone: 'town', landmark: '' },
    { name: '黄村', transfer: '', zone: 'town', landmark: '黄村商圈' },
    { name: '黄村东大街东口北', transfer: '', zone: 'town', landmark: '' },
    { name: '团河路西口', transfer: '', zone: 'town', landmark: '' },
    { name: '清源路东口', transfer: '附近可换乘地铁大兴线', zone: 'town', landmark: '' },
    { name: '滨河东里', transfer: '', zone: 'residential', landmark: '滨河公园' },
    { name: '康庄路东口', transfer: '', zone: 'residential', landmark: '' },
    { name: '高米店', transfer: '附近可换乘地铁大兴线', zone: 'residential', landmark: '高米店' },
    { name: '泰中花园', transfer: '', zone: 'residential', landmark: '' },
    { name: '福苑北区', transfer: '', zone: 'residential', landmark: '' },
    { name: '警官大学西', transfer: '', zone: 'campus', landmark: '' },
    { name: '警官大学东', transfer: '', zone: 'campus', landmark: '警官大学' },
    { name: '金星路口', transfer: '', zone: 'suburb', landmark: '' },
    { name: '金星加油', transfer: '', zone: 'suburb', landmark: '' },
    { name: '中轴路', transfer: '', zone: 'suburb', landmark: '南中轴路' },
    { name: '大生庄', transfer: '', zone: 'suburb', landmark: '' },
    { name: '五环物流中心', transfer: '', zone: 'suburb', landmark: '南五环' },
    { name: '团忠路', transfer: '', zone: 'suburb', landmark: '' },
    { name: '西一路口', transfer: '', zone: 'suburb', landmark: '' },
    { name: '瀛海路口', transfer: '', zone: 'town', landmark: '瀛海' },
    { name: '红星医院', transfer: '', zone: 'town', landmark: '红星医院' },
    { name: '老年活动中心', transfer: '', zone: 'residential', landmark: '' },
    { name: '麋鹿苑路口', transfer: '', zone: 'park', landmark: '南海子麋鹿苑' },
    { name: '敬老院', transfer: '', zone: 'park', landmark: '' },
    { name: '旧忠路', transfer: '', zone: 'town', landmark: '' },
    { name: '育龙家园', transfer: '', zone: 'residential', landmark: '' },
    { name: '旧宫路口', transfer: '', zone: 'town', landmark: '' },
    { name: '旧宫东口', transfer: '', zone: 'town', landmark: '' },
    { name: '地铁旧宫站', transfer: '地铁亦庄线', zone: 'metro', landmark: '亦庄线高架站' },
    { name: '亦庄桥北', transfer: '附近可换乘地铁亦庄线', zone: 'metro', landmark: '亦庄桥' },
    { name: '亦庄桥南', transfer: '', zone: 'yizhuang', landmark: '亦庄新城' },
    { name: '富源里小区', transfer: '', zone: 'residential', landmark: '' },
    { name: '贵园南里', transfer: '', zone: 'residential', landmark: '' },
    { name: '贵园小区', transfer: '', zone: 'residential', landmark: '' },
    { name: '亦庄体育中心', transfer: '', zone: 'yizhuang', landmark: '体育中心' },
    { name: '亦庄实验学校', transfer: '', zone: 'campus', landmark: '' },
    { name: '天华北路', transfer: '', zone: 'yizhuang', landmark: '' },
    { name: '天华北街东口', transfer: '', zone: 'yizhuang', landmark: '' },
    { name: '开发区管委会', transfer: '', zone: 'yizhuang', landmark: '亦庄管委会' },
    { name: '宏达工业园', transfer: '', zone: 'tech', landmark: '亦庄经开区' },
    { name: '经开创业园', transfer: '', zone: 'tech', landmark: '' },
    { name: '宝马维修', transfer: '', zone: 'tech', landmark: '' },
    { name: '北大药业', transfer: '', zone: 'tech', landmark: '' },
    { name: '中芯国际', transfer: '', zone: 'hub', landmark: '中芯国际园区' }
  ];

  var STATIONS_TO_HUANGCUN = [
    { name: '中芯国际', transfer: '', zone: 'hub', landmark: '中芯国际园区' },
    { name: '运成街西口', transfer: '', zone: 'tech', landmark: '' },
    { name: '宝马维修', transfer: '', zone: 'tech', landmark: '' },
    { name: '经开创业园', transfer: '', zone: 'tech', landmark: '' },
    { name: '万源街', transfer: '附近可换乘地铁亦庄线', zone: 'yizhuang', landmark: '万源街' },
    { name: '万源街西口', transfer: '', zone: 'yizhuang', landmark: '' },
    { name: '天华北街东口', transfer: '', zone: 'yizhuang', landmark: '' },
    { name: '天华北路西口', transfer: '', zone: 'yizhuang', landmark: '' },
    { name: '亦庄实验学校', transfer: '', zone: 'campus', landmark: '' },
    { name: '亦庄体育中心', transfer: '', zone: 'yizhuang', landmark: '体育中心' },
    { name: '贵园南里', transfer: '', zone: 'residential', landmark: '' },
    { name: '亦庄小白羊', transfer: '', zone: 'residential', landmark: '' },
    { name: '富源里小区', transfer: '', zone: 'residential', landmark: '' },
    { name: '亦庄桥南', transfer: '', zone: 'yizhuang', landmark: '亦庄新城' },
    { name: '亦庄桥北', transfer: '附近可换乘地铁亦庄线', zone: 'metro', landmark: '亦庄桥' },
    { name: '旧宫二村', transfer: '', zone: 'town', landmark: '' },
    { name: '旧宫东口', transfer: '', zone: 'town', landmark: '' },
    { name: '旧宫路口', transfer: '', zone: 'town', landmark: '' },
    { name: '育龙家园', transfer: '', zone: 'residential', landmark: '' },
    { name: '旧忠路', transfer: '', zone: 'town', landmark: '' },
    { name: '敬老院', transfer: '', zone: 'park', landmark: '' },
    { name: '麋鹿苑路口', transfer: '', zone: 'park', landmark: '南海子麋鹿苑' },
    { name: '老年活动中心', transfer: '', zone: 'residential', landmark: '' },
    { name: '红星医院', transfer: '', zone: 'town', landmark: '红星医院' },
    { name: '瀛海路口', transfer: '', zone: 'town', landmark: '瀛海' },
    { name: '西一路口', transfer: '', zone: 'suburb', landmark: '' },
    { name: '团中路', transfer: '', zone: 'suburb', landmark: '' },
    { name: '五环金州物流', transfer: '', zone: 'suburb', landmark: '南五环' },
    { name: '大生庄', transfer: '', zone: 'suburb', landmark: '' },
    { name: '中轴路', transfer: '', zone: 'suburb', landmark: '南中轴路' },
    { name: '金星加油', transfer: '', zone: 'suburb', landmark: '' },
    { name: '金星路口', transfer: '', zone: 'suburb', landmark: '' },
    { name: '警官大学东', transfer: '', zone: 'campus', landmark: '警官大学' },
    { name: '警官大学西', transfer: '', zone: 'campus', landmark: '' },
    { name: '纸箱厂', transfer: '', zone: 'residential', landmark: '' },
    { name: '泰中花园', transfer: '', zone: 'residential', landmark: '' },
    { name: '金星桥', transfer: '', zone: 'residential', landmark: '' },
    { name: '京开康庄路口', transfer: '', zone: 'residential', landmark: '' },
    { name: '滨河东里', transfer: '', zone: 'residential', landmark: '滨河公园' },
    { name: '清源路东口', transfer: '附近可换乘地铁大兴线', zone: 'town', landmark: '' },
    { name: '团河路西口', transfer: '', zone: 'town', landmark: '' },
    { name: '黄村东大街东口南', transfer: '', zone: 'town', landmark: '' },
    { name: '黄村', transfer: '', zone: 'town', landmark: '黄村商圈' },
    { name: '大兴桥西', transfer: '', zone: 'town', landmark: '' },
    { name: '林校路', transfer: '', zone: 'town', landmark: '' },
    { name: '站前环岛东', transfer: '', zone: 'town', landmark: '' },
    { name: '黄村火车站', transfer: '地铁大兴线、国铁黄村站', zone: 'hub', landmark: '火车站广场' }
  ];

  // 经典北京兴顺达公交安全/文明语音库
  var SAFETY_PROMPTS = [
    '车辆起步，请您扶好站稳，不要在车厢内随意走动。',
    '上车请刷卡，后排有空座，请您往车厢里面走，谢谢配合。',
    '请主动为老、弱、病、残、孕及怀抱婴儿的乘客让座，谢谢。',
    '本车为分段计价无人售票车，上车请刷卡，下车也请刷卡。',
    '车辆转弯，请您抓好扶手，注意安全。',
    '请勿将头和手伸出窗外，车厢内请保持环境卫生。'
  ];

  // 刷卡语音种类（小朋友特别喜欢的北京一卡通声音）
  var CARD_TYPES = [
    { label: '一卡通', amount: '¥1.00', voice: '', weight: 65 },
    { label: '学生卡', amount: '¥0.50', voice: '学生卡', weight: 18 },
    { label: '敬老卡', amount: '免费', voice: '敬老卡', weight: 12 },
    { label: '乘车码', amount: '¥1.00', voice: '扫码成功', weight: 5 }
  ];

  global.XING15_DATA = {
    lineNumber: '兴15路',
    shortCode: '兴15',
    operator: '北京兴顺达',
    operatorFull: '北京市兴顺达客运有限责任公司',
    busModel: '中车电动 TEG6106BEV28 纯电动客车',
    plateNumber: '京A·08615D',
    busNo: 'XSD-1508',
    fareInfo: '分段计价 · 起步2元 · 刷卡5折',
    directions: [
      {
        id: 'to_smic',
        from: '黄村火车站',
        to: '中芯国际',
        label: '黄村火车站 ⟶ 中芯国际',
        firstLast: '首 05:30 · 末 20:30',
        stations: STATIONS_TO_SMIC
      },
      {
        id: 'to_huangcun',
        from: '中芯国际',
        to: '黄村火车站',
        label: '中芯国际 ⟶ 黄村火车站',
        firstLast: '首 06:00 · 末 21:00',
        stations: STATIONS_TO_HUANGCUN
      }
    ],
    safetyPrompts: SAFETY_PROMPTS,
    cardTypes: CARD_TYPES
  };
})(window);
