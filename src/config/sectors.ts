import type { SectorBenchmarkId, SectorDefinition } from '../types/sector';

/**
 * All 31 official Shenwan Level-1 A-share industry indices (申万2021一级行业).
 * Verified live on Tencent qt.gtimg.cn & web.ifzq.gtimg.cn with Access-Control-Allow-Origin: *.
 */
export const SHENWAN_SECTORS: SectorDefinition[] = [
  {
    symbol: 'pt01801790',
    name: '非银金融',
    category: 'shenwan',
    stockCodes: ['601318', '601601', '601628', '601336', '601319', '600030', '601688', '300059', '601211', '600837'],
  },
  {
    symbol: 'pt01801780',
    name: '银行',
    category: 'shenwan',
    stockCodes: [
      '600036',
      '601398',
      '601939',
      '601288',
      '601988',
      '601166',
      '000001',
      '601658',
      '600016',
      '601328',
      '600000',
      '601009',
      '600919',
      '002142',
    ],
  },
  {
    symbol: 'pt01801170',
    name: '交通运输',
    category: 'shenwan',
    stockCodes: ['601006', '601919', '600009', '600029', '601111', '002352', '600377', '601872'],
  },
  {
    symbol: 'pt01801120',
    name: '食品饮料',
    category: 'shenwan',
    stockCodes: ['600519', '000858', '000568', '600809', '600887', '002304', '603288', '600600'],
  },
  {
    symbol: 'pt01801110',
    name: '家用电器',
    category: 'shenwan',
    stockCodes: ['000333', '000651', '600690', '002050', '603486'],
  },
  {
    symbol: 'pt01801960',
    name: '石油石化',
    category: 'shenwan',
    stockCodes: ['601857', '600028', '600938', '601808', '002493'],
  },
  {
    symbol: 'pt01801950',
    name: '煤炭',
    category: 'shenwan',
    stockCodes: ['601088', '601225', '600188', '601898', '601699', '600985', '600546'],
  },
  {
    symbol: 'pt01801160',
    name: '公用事业',
    category: 'shenwan',
    stockCodes: ['600900', '600011', '601985', '003816', '600886', '600674', '600795', '600025'],
  },
  {
    symbol: 'pt01801740',
    name: '国防军工',
    category: 'shenwan',
    stockCodes: ['600760', '600893', '000768', '600150', '002179'],
  },
  {
    symbol: 'pt01801010',
    name: '农林牧渔',
    category: 'shenwan',
    stockCodes: ['002714', '300498', '002311', '000876'],
  },
  {
    symbol: 'pt01801050',
    name: '有色金属',
    category: 'shenwan',
    stockCodes: ['601899', '603993', '600547', '601600', '002460', '002466', '600489'],
  },
  {
    symbol: 'pt01801040',
    name: '钢铁',
    category: 'shenwan',
    stockCodes: ['600019', '000932', '600507', '000708'],
  },
  {
    symbol: 'pt01801130',
    name: '纺织服饰',
    category: 'shenwan',
    stockCodes: ['600398', '002563', '603877'],
  },
  {
    symbol: 'pt01801750',
    name: '计算机',
    category: 'shenwan',
    stockCodes: ['002230', '688111', '300033', '600570', '000977', '300496'],
  },
  {
    symbol: 'pt01801980',
    name: '美容护理',
    category: 'shenwan',
    stockCodes: ['300896', '603605', '300957'],
  },
  {
    symbol: 'pt01801730',
    name: '电力设备',
    category: 'shenwan',
    stockCodes: ['300750', '601012', '300274', '600438', '600406', '300124'],
  },
  {
    symbol: 'pt01801970',
    name: '环保',
    category: 'shenwan',
    stockCodes: ['601200', '600323', '300070'],
  },
  {
    symbol: 'pt01801150',
    name: '医药生物',
    category: 'shenwan',
    stockCodes: ['600276', '300760', '603259', '000538', '600436', '300015', '000963'],
  },
  {
    symbol: 'pt01801030',
    name: '基础化工',
    category: 'shenwan',
    stockCodes: ['600309', '002648', '600426', '000792', '002001'],
  },
  {
    symbol: 'pt01801720',
    name: '建筑装饰',
    category: 'shenwan',
    stockCodes: ['601668', '601390', '601186', '601800', '601669'],
  },
  {
    symbol: 'pt01801200',
    name: '商贸零售',
    category: 'shenwan',
    stockCodes: ['601888', '600415', '002419'],
  },
  {
    symbol: 'pt01801880',
    name: '汽车',
    category: 'shenwan',
    stockCodes: ['002594', '601633', '600104', '000625', '601127', '600660'],
  },
  {
    symbol: 'pt01801140',
    name: '轻工制造',
    category: 'shenwan',
    stockCodes: ['002078', '603833', '603899'],
  },
  {
    symbol: 'pt01801710',
    name: '建筑材料',
    category: 'shenwan',
    stockCodes: ['600585', '002271', '000786'],
  },
  {
    symbol: 'pt01801210',
    name: '社会服务',
    category: 'shenwan',
    stockCodes: ['600754', '300144', '600258'],
  },
  {
    symbol: 'pt01801180',
    name: '房地产',
    category: 'shenwan',
    stockCodes: ['600048', '000002', '001979', '600383'],
  },
  {
    symbol: 'pt01801890',
    name: '机械设备',
    category: 'shenwan',
    stockCodes: ['600031', '000425', '601766', '601100', '000157'],
  },
  {
    symbol: 'pt01801770',
    name: '通信',
    category: 'shenwan',
    stockCodes: ['600941', '601728', '600050', '000063', '300308', '300502'],
  },
  {
    symbol: 'pt01801760',
    name: '传媒',
    category: 'shenwan',
    stockCodes: ['002027', '300413', '601928', '002555'],
  },
  {
    symbol: 'pt01801230',
    name: '综合',
    category: 'shenwan',
    stockCodes: [],
  },
  {
    symbol: 'pt01801080',
    name: '电子',
    category: 'shenwan',
    stockCodes: ['002475', '688981', '002371', '603501', '000725', '601138', '688041'],
  },
];

/**
 * Curated high-liquidity dividend, cross-asset (R4/S5-Pro complements), and hot theme ETFs/indices.
 * All codes verified live on Tencent qt.gtimg.cn & web.ifzq.gtimg.cn.
 */
export const THEME_SECTORS: SectorDefinition[] = [
  { symbol: 'sh000922', name: '中证红利', category: 'theme', tag: '红利', stockCodes: ['601318', '600036', '600900', '601088'] },
  { symbol: 'sh512890', name: '红利低波', category: 'theme', tag: '红利', stockCodes: ['600036', '600900'] },
  { symbol: 'sh513530', name: '港股通红利', category: 'theme', tag: '红利' },
  { symbol: 'sh512800', name: '银行ETF', category: 'theme', tag: '金融', stockCodes: ['600036', '601398', '601939', '601288', '601166'] },
  { symbol: 'sh512070', name: '证券保险', category: 'theme', tag: '金融', stockCodes: ['601318', '601601', '601628', '600030'] },
  { symbol: 'sh512880', name: '证券ETF', category: 'theme', tag: '金融', stockCodes: ['600030', '300059', '601688'] },
  { symbol: 'sh515220', name: '煤炭ETF', category: 'theme', tag: '红利', stockCodes: ['601088', '601225', '600188'] },
  { symbol: 'sh561560', name: '电力ETF', category: 'theme', tag: '红利', stockCodes: ['600900', '600011', '601985'] },
  { symbol: 'sh518880', name: '黄金ETF', category: 'theme', tag: '跨资产', stockCodes: ['518880', '600547', '601899'] },
  { symbol: 'sh511260', name: '十年国债', category: 'theme', tag: '跨资产', stockCodes: ['511260'] },
  { symbol: 'sh512480', name: '半导体', category: 'theme', tag: '科技', stockCodes: ['688981', '002371', '603501', '688041'] },
  { symbol: 'sh515070', name: '人工智能', category: 'theme', tag: '科技', stockCodes: ['002230', '688111', '000977'] },
  { symbol: 'sh515880', name: '通信5G', category: 'theme', tag: '科技', stockCodes: ['600941', '300308', '300502'] },
  { symbol: 'sh562500', name: '机器人', category: 'theme', tag: '科技', stockCodes: ['300124', '002050'] },
  { symbol: 'sh513180', name: '恒生科技', category: 'theme', tag: '港股' },
  { symbol: 'sh512980', name: '传媒游戏', category: 'theme', tag: '科技', stockCodes: ['002027', '002555'] },
  { symbol: 'sh512660', name: '军工ETF', category: 'theme', tag: '制造', stockCodes: ['600760', '600893'] },
  { symbol: 'sh512400', name: '有色金属', category: 'theme', tag: '周期', stockCodes: ['601899', '603993'] },
  { symbol: 'sh515030', name: '新能源车', category: 'theme', tag: '制造', stockCodes: ['300750', '002594'] },
  { symbol: 'sh515790', name: '光伏ETF', category: 'theme', tag: '制造', stockCodes: ['601012', '300274', '600438'] },
  { symbol: 'sh512010', name: '医药ETF', category: 'theme', tag: '医药', stockCodes: ['600276', '300760', '603259'] },
  { symbol: 'sh512690', name: '酒消费', category: 'theme', tag: '消费', stockCodes: ['600519', '000858', '000568'] },
];

export const SECTOR_BENCHMARKS: Array<{
  id: Exclude<SectorBenchmarkId, 'none'>;
  name: string;
}> = [
  { id: 'sh000001', name: '上证指数' },
  { id: 'sh000300', name: '沪深300' },
  { id: 'sh000922', name: '中证红利' },
];

export const ALL_SECTOR_DEFINITIONS: SectorDefinition[] = [...SHENWAN_SECTORS, ...THEME_SECTORS];

export const SECTOR_LINE_PALETTE = [
  '#dc2626', // vivid crimson red (primary / #1 gainer)
  '#2563eb', // royal blue (#2)
  '#d97706', // amber orange (#3)
  '#7c3aed', // violet (#4)
  '#0d9488', // teal (#5)
] as const;

export const MAX_OVERLAY_SECTORS = 5;
