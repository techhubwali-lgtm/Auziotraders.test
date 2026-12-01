import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// =============================================================================
// JP Direct Dealers Feed Service (Apple Auto Network + FLEX Japan)
// Server-side only — polite per-domain throttling, 12h disk cache, 10m search cache,
// full JP->EN normalization, and strict wholesale privacy stripping.
// =============================================================================

export type JpDirectSourceId = 'apple_auto' | 'flex_japan';

export interface JpDirectListing {
  refId: string;
  source: JpDirectSourceId;
  sourceLabel: string;
  make: string;
  model: string;
  trim: string;
  title: string;
  year: number;
  yearLabel: string;
  mileageKm: number | null;
  engineCc: number | null;
  priceJpy: number;
  totalPriceJpy: number | null;
  bodyType: string;
  fuelType: string;
  transmission: string;
  drivetrain: string;
  color: string;
  prefecture: string;
  location: string;
  repairHistory: 'No Repair History' | 'Repair History Noted' | 'Unknown';
  chassisCode: string;
  equipment: string[];
  photos: string[];
  cachedAt: string;
}

export interface JpDirectCacheFile {
  version: 1;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  totalAvailableCount: number;
  sourceAvailableCounts: Record<JpDirectSourceId, number>;
  sourceCachedCounts: Record<JpDirectSourceId, number>;
  listings: JpDirectListing[];
  lastSyncSummary: {
    status: 'idle' | 'ok' | 'partial' | 'error';
    applePagesFetched: number;
    flexPagesFetched: number;
    listingsStored: number;
    message: string;
    finishedAt: string | null;
  };
}

export interface JpDirectSearchParams {
  query?: string;
  make?: string;
  model?: string;
  bodyType?: string;
  fuel?: string;
  transmission?: string;
  yearMin?: number;
  yearMax?: number;
  maxMileage?: number;
  maxPriceJpy?: number;
  source?: 'all' | JpDirectSourceId;
  page?: number;
}

export interface JpDirectSearchResult {
  ok: boolean;
  mode: 'live_japan_search' | 'cached_fallback';
  queryApplied: string;
  makerCodeApplied: string;
  page: number;
  totalMatches: number;
  hasNextPage: boolean;
  cached: boolean;
  fetchedAt: string;
  listings: JpDirectListing[];
  message?: string;
}

export interface JpDirectInquiryPayload {
  refId: string;
  source: string;
  make: string;
  model: string;
  trim?: string;
  year: number;
  quotedPriceFormatted: string;
  priceJpy: number;
  currency: string;
  name: string;
  company?: string;
  email: string;
  whatsapp: string;
  message: string;
  trackingCode?: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CACHE_FILE = path.join(DATA_DIR, 'jp-direct-dealers-cache.json');
const INQUIRIES_FILE = path.join(DATA_DIR, 'jp-direct-inquiries.json');

const USER_AGENT =
  'AuzioTradersCatalogBot/1.0 (+https://auziotraders.com; polite-export-inventory-sync)';

const MIN_DOMAIN_DELAY_MS = 1250; // Strict >= 1.2s polite delay per domain
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_APPLE_SYNC_PAGES = 4;
const DEFAULT_FLEX_SYNC_PAGES = 2;

const ALLOWED_IMAGE_HOSTS = new Set([
  'www.applenet.co.jp',
  'applenet.co.jp',
  'img.applenet.co.jp',
  'www.flexnet.co.jp',
  'flexnet.co.jp',
  'img.flexnet.co.jp',
  'img2.flexnet.co.jp',
  'img3.flexnet.co.jp',
  'ccsrpcma.carsensor.net',
  'ccsrpcml.carsensor.net',
]);

// =============================================================================
// Japanese <-> English Normalization Dictionaries & Apple Maker Codes
// =============================================================================

export const APPLE_MAKER_CODE_MAP: Record<string, string> = {
  toyota: 'TO',
  lexus: 'LE',
  honda: 'HO',
  nissan: 'NI',
  suzuki: 'SZ',
  daihatsu: 'DA',
  mazda: 'MA',
  subaru: 'SB',
  mitsubishi: 'MI',
  isuzu: 'IS',
  mitsuoka: 'MT',
  'mercedes-benz': 'MB',
  mercedes: 'MB',
  bmw: 'BM',
  audi: 'AD',
  volkswagen: 'VW',
  porsche: 'PO',
  mini: 'MN',
  volvo: 'VO',
  peugeot: 'PE',
  renault: 'RN',
  fiat: 'FI',
  abarth: 'AB',
  'alfa romeo': 'AR',
  ferrari: 'FR',
  maserati: 'MS',
  lamborghini: 'LA',
  jeep: 'JP',
  ford: 'FO',
  chevrolet: 'CH',
  cadillac: 'CA',
  dodge: 'DO',
  chrysler: 'CR',
  jaguar: 'JG',
  'land rover': 'LR',
  tesla: 'TS',
  byd: 'BY',
};

const JP_MAKE_TO_EN: Array<[string, string]> = [
  ['トヨタ', 'Toyota'],
  ['レクサス', 'Lexus'],
  ['ホンダ', 'Honda'],
  ['日産', 'Nissan'],
  ['ニッサン', 'Nissan'],
  ['スズキ', 'Suzuki'],
  ['ダイハツ', 'Daihatsu'],
  ['マツダ', 'Mazda'],
  ['スバル', 'Subaru'],
  ['三菱', 'Mitsubishi'],
  ['ミツビシ', 'Mitsubishi'],
  ['いすゞ', 'Isuzu'],
  ['光岡', 'Mitsuoka'],
  ['メルセデス・ベンツ', 'Mercedes-Benz'],
  ['メルセデスベンツ', 'Mercedes-Benz'],
  ['メルセデスＡＭＧ', 'Mercedes-AMG'],
  ['メルセデスAMG', 'Mercedes-AMG'],
  ['ＢＭＷ', 'BMW'],
  ['ビーエムダブリュー', 'BMW'],
  ['アウディ', 'Audi'],
  ['フォルクスワーゲン', 'Volkswagen'],
  ['ポルシェ', 'Porsche'],
  ['ＭＩＮＩ', 'MINI'],
  ['ミニ', 'MINI'],
  ['ボルボ', 'Volvo'],
  ['プジョー', 'Peugeot'],
  ['シトロエン', 'Citroen'],
  ['ルノー', 'Renault'],
  ['フィアット', 'Fiat'],
  ['アバルト', 'Abarth'],
  ['アルファロメオ', 'Alfa Romeo'],
  ['フェラーリ', 'Ferrari'],
  ['マセラティ', 'Maserati'],
  ['ランボルギーニ', 'Lamborghini'],
  ['ジープ', 'Jeep'],
  ['フォード', 'Ford'],
  ['シボレー', 'Chevrolet'],
  ['キャデラック', 'Cadillac'],
  ['ダッジ', 'Dodge'],
  ['クライスラー', 'Chrysler'],
  ['ジャガー', 'Jaguar'],
  ['ランドローバー', 'Land Rover'],
  ['テスラ', 'Tesla'],
  ['ＵＳトヨタ', 'US Toyota'],
  ['USトヨタ', 'US Toyota'],
];

const JP_MODEL_TO_EN: Array<[string, string]> = [
  // Toyota / Lexus (longest phrases first to prevent partial replacements)
  ['ランドクルーザープラド', 'Land Cruiser Prado'],
  ['ランドクルーザー70', 'Land Cruiser 70'],
  ['ランドクルーザー80', 'Land Cruiser 80'],
  ['ランドクルーザー100', 'Land Cruiser 100'],
  ['ランドクルーザー200', 'Land Cruiser 200'],
  ['ランドクルーザー250', 'Land Cruiser 250'],
  ['ランドクルーザー300', 'Land Cruiser 300'],
  ['ランドクルーザー', 'Land Cruiser'],
  ['ランクルプラド', 'Land Cruiser Prado'],
  ['ランクル', 'Land Cruiser'],
  ['ハイエースワゴン', 'HiAce Wagon'],
  ['ハイエースバン', 'HiAce Van'],
  ['ハイエースコミューター', 'HiAce Commuter'],
  ['ハイエース', 'HiAce'],
  ['レジアスエースバン', 'RegiusAce Van'],
  ['レジアスエース', 'RegiusAce'],
  ['カローラクロス', 'Corolla Cross'],
  ['カローラスポーツ', 'Corolla Sport'],
  ['カローラツーリング', 'Corolla Touring'],
  ['カローラフィールダー', 'Corolla Fielder'],
  ['カローラアクシオ', 'Corolla Axio'],
  ['カローラルミオン', 'Corolla Rumion'],
  ['カローラ', 'Corolla'],
  ['ヤリスクロス', 'Yaris Cross'],
  ['ＧＲヤリス', 'GR Yaris'],
  ['GRヤリス', 'GR Yaris'],
  ['ヤリス', 'Yaris'],
  ['プリウスα', 'Prius Alpha'],
  ['プリウスPHV', 'Prius PHV'],
  ['プリウスＰＨＶ', 'Prius PHV'],
  ['プリウス', 'Prius'],
  ['アクア', 'Aqua'],
  ['アルファードハイブリッド', 'Alphard Hybrid'],
  ['アルファード', 'Alphard'],
  ['ヴェルファイアハイブリッド', 'Vellfire Hybrid'],
  ['ヴェルファイア', 'Vellfire'],
  ['ヴォクシー', 'Voxy'],
  ['ノア', 'Noah'],
  ['エスクァイア', 'Esquire'],
  ['シエンタ', 'Sienta'],
  ['エスティマ', 'Estima'],
  ['ハリアーハイブリッド', 'Harrier Hybrid'],
  ['ハリアー', 'Harrier'],
  ['RAV4', 'RAV4'],
  ['ＲＡＶ４', 'RAV4'],
  ['C-HR', 'C-HR'],
  ['Ｃ－ＨＲ', 'C-HR'],
  ['ライズ', 'Raize'],
  ['ハイラックスサーフ', 'Hilux Surf'],
  ['ハイラックス', 'Hilux'],
  ['FJクルーザー', 'FJ Cruiser'],
  ['ＦＪクルーザー', 'FJ Cruiser'],
  ['クラウンクロスオーバー', 'Crown Crossover'],
  ['クラウンスポーツ', 'Crown Sport'],
  ['クラウンアスリート', 'Crown Athlete'],
  ['クラウンロイヤル', 'Crown Royal'],
  ['クラウンマジェスタ', 'Crown Majesta'],
  ['クラウン', 'Crown'],
  ['カムリ', 'Camry'],
  ['マークX', 'Mark X'],
  ['マークＸ', 'Mark X'],
  ['ルーミー', 'Roomy'],
  ['タンク', 'Tank'],
  ['パッソ', 'Passo'],
  ['ヴィッツ', 'Vitz'],
  ['スペイド', 'Spade'],
  ['ポルテ', 'Porte'],
  ['プロボックスバン', 'Probox Van'],
  ['プロボックス', 'Probox'],
  ['サクシードバン', 'Succeed Van'],
  ['サクシード', 'Succeed'],
  ['タウンエースバン', 'TownAce Van'],
  ['タウンエーストラック', 'TownAce Truck'],
  ['タウンエース', 'TownAce'],
  ['ライトエース', 'LiteAce'],
  ['ダイナトラック', 'Dyna Truck'],
  ['ダイナ', 'Dyna'],
  ['スープラ', 'Supra'],
  ['GR86', 'GR86'],
  ['ＧＲ８６', 'GR86'],
  ['86', '86'],
  ['８６', '86'],
  ['ピクシス', 'Pixis'],
  ['センチュリー', 'Century'],
  ['タンドラ', 'Tundra'],
  ['タコマ', 'Tacoma'],
  // Honda
  ['シビックタイプR', 'Civic Type R'],
  ['シビックタイプＲ', 'Civic Type R'],
  ['シビックハッチバック', 'Civic Hatchback'],
  ['シビック', 'Civic'],
  ['フィットハイブリッド', 'Fit Hybrid'],
  ['フィットシャトル', 'Fit Shuttle'],
  ['フィット', 'Fit'],
  ['ヴェゼル', 'Vezel'],
  ['フリードプラス', 'Freed+'],
  ['フリード+', 'Freed+'],
  ['フリードハイブリッド', 'Freed Hybrid'],
  ['フリード', 'Freed'],
  ['ステップワゴンスパーダ', 'Stepwgn Spada'],
  ['ステップワゴン', 'Stepwgn'],
  ['オデッセイ', 'Odyssey'],
  ['N-BOXカスタム', 'N-BOX Custom'],
  ['Ｎ－ＢＯＸカスタム', 'N-BOX Custom'],
  ['N-BOX', 'N-BOX'],
  ['Ｎ－ＢＯＸ', 'N-BOX'],
  ['N-WGN', 'N-WGN'],
  ['Ｎ－ＷＧＮ', 'N-WGN'],
  ['N-ONE', 'N-ONE'],
  ['Ｎ－ＯＮＥ', 'N-ONE'],
  ['N-VAN', 'N-VAN'],
  ['Ｎ－ＶＡＮ', 'N-VAN'],
  ['ZR-V', 'ZR-V'],
  ['WR-V', 'WR-V'],
  ['CR-V', 'CR-V'],
  ['ＣＲ－Ｖ', 'CR-V'],
  ['アコード', 'Accord'],
  ['インサイト', 'Insight'],
  ['シャトル', 'Shuttle'],
  ['S660', 'S660'],
  ['Ｓ６６０', 'S660'],
  ['アクティトラック', 'Acty Truck'],
  ['アクティバン', 'Acty Van'],
  ['アクティ', 'Acty'],
  // Nissan
  ['エクストレイル', 'X-Trail'],
  ['ノートオーラ', 'Note Aura'],
  ['ノート', 'Note'],
  ['セレナ', 'Serena'],
  ['キックス', 'Kicks'],
  ['デイズルークス', 'Dayz Roox'],
  ['ルークス', 'Roox'],
  ['デイズ', 'Dayz'],
  ['スカイライン', 'Skyline'],
  ['フェアレディZ', 'Fairlady Z'],
  ['フェアレディＺ', 'Fairlady Z'],
  ['GT-R', 'GT-R'],
  ['ＧＴ－Ｒ', 'GT-R'],
  ['エルグランド', 'Elgrand'],
  ['キャラバン', 'Caravan'],
  ['NV350キャラバン', 'NV350 Caravan'],
  ['ＮＶ３５０キャラバン', 'NV350 Caravan'],
  ['NV200バネット', 'NV200 Vanette'],
  ['ＮＶ２００バネット', 'NV200 Vanette'],
  ['NV100クリッパー', 'NV100 Clipper'],
  ['リーフ', 'Leaf'],
  ['サクラ', 'Sakura'],
  ['アリア', 'Ariya'],
  ['ジューク', 'Juke'],
  ['マーチ', 'March'],
  ['キューブ', 'Cube'],
  ['フーガ', 'Fuga'],
  ['ティアナ', 'Teana'],
  ['シルフィ', 'Sylphy'],
  ['AD', 'AD Van'],
  // Suzuki
  ['ジムニーシエラ', 'Jimny Sierra'],
  ['ジムニーノマド', 'Jimny Nomade'],
  ['ジムニー', 'Jimny'],
  ['スイフトスポーツ', 'Swift Sport'],
  ['スイフト', 'Swift'],
  ['ハスラー', 'Hustler'],
  ['スペーシアカスタム', 'Spacia Custom'],
  ['スペーシアギア', 'Spacia Gear'],
  ['スペーシアベース', 'Spacia Base'],
  ['スペーシア', 'Spacia'],
  ['ワゴンRスマイル', 'Wagon R Smile'],
  ['ワゴンRスティングレー', 'Wagon R Stingray'],
  ['ワゴンR', 'Wagon R'],
  ['ワゴンＲ', 'Wagon R'],
  ['アルトラパン', 'Alto Lapin'],
  ['アルトワークス', 'Alto Works'],
  ['アルト', 'Alto'],
  ['ソリオバンディット', 'Solio Bandit'],
  ['ソリオ', 'Solio'],
  ['クロスビー', 'Xbee'],
  ['エブリイワゴン', 'Every Wagon'],
  ['エブリイ', 'Every'],
  ['キャリイトラック', 'Carry Truck'],
  ['スーパーキャリイ', 'Super Carry'],
  ['キャリイ', 'Carry'],
  ['フロンクス', 'Fronx'],
  ['イグニス', 'Ignis'],
  ['エスクード', 'Escudo'],
  // Daihatsu
  ['タントカスタム', 'Tanto Custom'],
  ['タントファンクロス', 'Tanto FunCross'],
  ['タント', 'Tanto'],
  ['ムーヴキャンバス', 'Move Canbus'],
  ['ムーヴカスタム', 'Move Custom'],
  ['ムーヴ', 'Move'],
  ['ミライース', 'Mira e:S'],
  ['ミラトコット', 'Mira Tocot'],
  ['ミラココア', 'Mira Cocoa'],
  ['ミラ', 'Mira'],
  ['タフト', 'Taft'],
  ['ロッキー', 'Rocky'],
  ['トール', 'Thor'],
  ['ハイゼットカーゴ', 'Hijet Cargo'],
  ['ハイゼットトラック', 'Hijet Truck'],
  ['ハイゼットジャンボ', 'Hijet Jumbo'],
  ['ハイゼット', 'Hijet'],
  ['アトレーワゴン', 'Atrai Wagon'],
  ['アトレー', 'Atrai'],
  ['キャスト', 'Cast'],
  ['ウェイク', 'Wake'],
  ['コペン', 'Copen'],
  // Mazda
  ['CX-5', 'CX-5'],
  ['ＣＸ－５', 'CX-5'],
  ['CX-30', 'CX-30'],
  ['ＣＸ－３０', 'CX-30'],
  ['CX-3', 'CX-3'],
  ['ＣＸ－３', 'CX-3'],
  ['CX-8', 'CX-8'],
  ['ＣＸ－８', 'CX-8'],
  ['CX-60', 'CX-60'],
  ['ＣＸ－６０', 'CX-60'],
  ['CX-80', 'CX-80'],
  ['MAZDA2', 'Mazda2'],
  ['MAZDA3', 'Mazda3'],
  ['MAZDA6', 'Mazda6'],
  ['デミオ', 'Demio'],
  ['アクセラ', 'Axela'],
  ['アテンザ', 'Atenza'],
  ['ロードスター', 'Roadster (MX-5)'],
  ['フレア', 'Flair'],
  ['スクラム', 'Scrum'],
  ['ボンゴ', 'Bongo'],
  // Subaru
  ['フォレスター', 'Forester'],
  ['レヴォーグ', 'Levorg'],
  ['インプレッサスポーツ', 'Impreza Sport'],
  ['インプレッサG4', 'Impreza G4'],
  ['インプレッサ', 'Impreza'],
  ['クロストレック', 'Crosstrek'],
  ['XV', 'XV'],
  ['ＸＶ', 'XV'],
  ['レガシィアウトバック', 'Legacy Outback'],
  ['レガシィB4', 'Legacy B4'],
  ['レガシィ', 'Legacy'],
  ['WRX S4', 'WRX S4'],
  ['WRX STI', 'WRX STI'],
  ['WRX', 'WRX'],
  ['BRZ', 'BRZ'],
  ['サンバートラック', 'Sambar Truck'],
  ['サンバーバン', 'Sambar Van'],
  ['サンバー', 'Sambar'],
  ['ジャスティ', 'Justy'],
  ['シフォン', 'Chiffon'],
  ['ステラ', 'Stella'],
  // Mitsubishi
  ['デリカD:5', 'Delica D:5'],
  ['デリカＤ：５', 'Delica D:5'],
  ['デリカミニ', 'Delica Mini'],
  ['デリカD:2', 'Delica D:2'],
  ['アウトランダーPHEV', 'Outlander PHEV'],
  ['アウトランダー', 'Outlander'],
  ['エクリプスクロス', 'Eclipse Cross'],
  ['パジェロミニ', 'Pajero Mini'],
  ['パジェロ', 'Pajero'],
  ['トライトン', 'Triton'],
  ['RVR', 'RVR'],
  ['eKクロス', 'eK X'],
  ['eKワゴン', 'eK Wagon'],
  ['eKスペース', 'eK Space'],
  ['ミニキャブ', 'Minicab'],
  ['ランサーエボリューション', 'Lancer Evolution'],
  // Jeep / Import popular at FLEX
  ['ラングラーアンリミテッド', 'Wrangler Unlimited'],
  ['ラングラー', 'Wrangler'],
  ['チェロキー', 'Cherokee'],
  ['グランドチェロキー', 'Grand Cherokee'],
  ['レネゲード', 'Renegade'],
  ['ディフェンダー', 'Defender'],
  ['Gクラス', 'G-Class'],
  ['Ｇクラス', 'G-Class'],
  ['Cクラス', 'C-Class'],
  ['Eクラス', 'E-Class'],
  ['ゴルフ', 'Golf'],
  ['ポロ', 'Polo'],
  ['ビートル', 'Beetle'],
  ['ミニクロスオーバー', 'MINI Crossover'],
];

const EN_TO_JP_KEYWORD_MAP: Record<string, string> = {
  'land cruiser prado': 'ランドクルーザープラド',
  prado: 'プラド',
  'land cruiser': 'ランドクルーザー',
  hiace: 'ハイエース',
  'hiace van': 'ハイエースバン',
  'hiace wagon': 'ハイエースワゴン',
  prius: 'プリウス',
  aqua: 'アクア',
  alphard: 'アルファード',
  vellfire: 'ヴェルファイア',
  voxy: 'ヴォクシー',
  noah: 'ノア',
  sienta: 'シエンタ',
  harrier: 'ハリアー',
  rav4: 'RAV4',
  hilux: 'ハイラックス',
  'hilux surf': 'ハイラックスサーフ',
  'fj cruiser': 'FJクルーザー',
  corolla: 'カローラ',
  'corolla fielder': 'カローラフィールダー',
  'corolla cross': 'カローラクロス',
  yaris: 'ヤリス',
  'yaris cross': 'ヤリスクロス',
  crown: 'クラウン',
  camry: 'カムリ',
  vitz: 'ヴィッツ',
  probox: 'プロボックス',
  roomy: 'ルーミー',
  raize: 'ライズ',
  supra: 'スープラ',
  civic: 'シビック',
  'civic type r': 'シビックタイプR',
  fit: 'フィット',
  vezel: 'ヴェゼル',
  freed: 'フリード',
  stepwgn: 'ステップワゴン',
  odyssey: 'オデッセイ',
  'n-box': 'N-BOX',
  nbox: 'N-BOX',
  'cr-v': 'CR-V',
  accord: 'アコード',
  'x-trail': 'エクストレイル',
  xtrail: 'エクストレイル',
  note: 'ノート',
  serena: 'セレナ',
  kicks: 'キックス',
  skyline: 'スカイライン',
  elgrand: 'エルグランド',
  caravan: 'キャラバン',
  leaf: 'リーフ',
  gtr: 'GT-R',
  'gt-r': 'GT-R',
  jimny: 'ジムニー',
  'jimny sierra': 'ジムニーシエラ',
  swift: 'スイフト',
  hustler: 'ハスラー',
  spacia: 'スペーシア',
  'wagon r': 'ワゴンR',
  alto: 'アルト',
  solio: 'ソリオ',
  every: 'エブリイ',
  carry: 'キャリイ',
  tanto: 'タント',
  move: 'ムーヴ',
  mira: 'ミラ',
  taft: 'タフト',
  rocky: 'ロッキー',
  hijet: 'ハイゼット',
  atrai: 'アトレー',
  copen: 'コペン',
  demio: 'デミオ',
  axela: 'アクセラ',
  atenza: 'アテンザ',
  roadster: 'ロードスター',
  mx5: 'ロードスター',
  'cx-5': 'CX-5',
  'cx-3': 'CX-3',
  'cx-8': 'CX-8',
  'cx-30': 'CX-30',
  'cx-60': 'CX-60',
  forester: 'フォレスター',
  levorg: 'レヴォーグ',
  impreza: 'インプレッサ',
  outback: 'アウトバック',
  legacy: 'レガシィ',
  sambar: 'サンバー',
  delica: 'デリカ',
  outlander: 'アウトランダー',
  pajero: 'パジェロ',
  triton: 'トライトン',
  wrangler: 'ラングラー',
  defender: 'ディフェンダー',
  toyota: 'トヨタ',
  honda: 'ホンダ',
  nissan: '日産',
  suzuki: 'スズキ',
  daihatsu: 'ダイハツ',
  mazda: 'マツダ',
  subaru: 'スバル',
  mitsubishi: '三菱',
  lexus: 'レクサス',
  jeep: 'ジープ',
};

const JP_PREFECTURES: Array<[string, string]> = [
  ['北海道', 'Hokkaido'],
  ['青森県', 'Aomori'],
  ['岩手県', 'Iwate'],
  ['宮城県', 'Miyagi'],
  ['秋田県', 'Akita'],
  ['山形県', 'Yamagata'],
  ['福島県', 'Fukushima'],
  ['茨城県', 'Ibaraki'],
  ['栃木県', 'Tochigi'],
  ['群馬県', 'Gunma'],
  ['埼玉県', 'Saitama'],
  ['千葉県', 'Chiba'],
  ['東京都', 'Tokyo'],
  ['神奈川県', 'Kanagawa'],
  ['新潟県', 'Niigata'],
  ['富山県', 'Toyama'],
  ['石川県', 'Ishikawa'],
  ['福井県', 'Fukui'],
  ['山梨県', 'Yamanashi'],
  ['長野県', 'Nagano'],
  ['岐阜県', 'Gifu'],
  ['静岡県', 'Shizuoka'],
  ['愛知県', 'Aichi'],
  ['三重県', 'Mie'],
  ['滋賀県', 'Shiga'],
  ['京都府', 'Kyoto'],
  ['大阪府', 'Osaka'],
  ['兵庫県', 'Hyogo'],
  ['奈良県', 'Nara'],
  ['和歌山県', 'Wakayama'],
  ['鳥取県', 'Tottori'],
  ['島根県', 'Shimane'],
  ['岡山県', 'Okayama'],
  ['広島県', 'Hiroshima'],
  ['山口県', 'Yamaguchi'],
  ['徳島県', 'Tokushima'],
  ['香川県', 'Kagawa'],
  ['愛媛県', 'Ehime'],
  ['高知県', 'Kochi'],
  ['福岡県', 'Fukuoka'],
  ['佐賀県', 'Saga'],
  ['長崎県', 'Nagasaki'],
  ['熊本県', 'Kumamoto'],
  ['大分県', 'Oita'],
  ['宮崎県', 'Miyazaki'],
  ['鹿児島県', 'Kagoshima'],
  ['沖縄県', 'Okinawa'],
];

const JP_COLOR_TO_EN: Array<[string, string]> = [
  ['パールホワイト', 'Pearl White'],
  ['ホワイトパール', 'Pearl White'],
  ['パール', 'Pearl White'],
  ['ホワイト', 'White'],
  ['白', 'White'],
  ['ブラックマイカ', 'Black Mica'],
  ['マットブラック', 'Matte Black'],
  ['ブラック', 'Black'],
  ['黒', 'Black'],
  ['ガンメタ', 'Gunmetal'],
  ['ダークグレー', 'Dark Gray'],
  ['グレー', 'Gray'],
  ['シルバー', 'Silver'],
  ['銀', 'Silver'],
  ['ワインレッド', 'Wine Red'],
  ['レッド', 'Red'],
  ['赤', 'Red'],
  ['ダークブルー', 'Dark Blue'],
  ['ネイビー', 'Navy Blue'],
  ['ブルー', 'Blue'],
  ['青', 'Blue'],
  ['グリーン', 'Green'],
  ['カーキ', 'Khaki Green'],
  ['緑', 'Green'],
  ['イエロー', 'Yellow'],
  ['黄', 'Yellow'],
  ['オレンジ', 'Orange'],
  ['ブラウン', 'Brown'],
  ['茶', 'Brown'],
  ['ベージュ', 'Beige'],
  ['サンドベージュ', 'Sand Beige'],
  ['ゴールド', 'Gold'],
  ['金', 'Gold'],
  ['パープル', 'Purple'],
  ['紫', 'Purple'],
  ['ピンク', 'Pink'],
  ['ツートン', 'Two-Tone'],
];

const JP_EQUIPMENT_TO_EN: Array<[string, string]> = [
  ['エアコン・クーラー', 'Air Conditioning'],
  ['エアコン', 'Air Conditioning'],
  ['パワステ', 'Power Steering'],
  ['パワーウィンドウ', 'Power Windows'],
  ['運転席エアバッグ', 'Driver Airbag'],
  ['助手席エアバッグ', 'Passenger Airbag'],
  ['サイドエアバッグ', 'Side Airbags'],
  ['エアバッグ', 'Airbags'],
  ['ABS', 'ABS'],
  ['ＡＢＳ', 'ABS'],
  ['横滑り防止装置', 'ESC / Traction Control'],
  ['衝突被害軽減ブレーキ', 'Collision Mitigation Brake'],
  ['バックカメラ', 'Backup Camera'],
  ['全周囲カメラ', '360° Camera'],
  ['ナビ', 'Navigation'],
  ['TV', 'TV / Display'],
  ['ETC', 'ETC'],
  ['ＥＴＣ', 'ETC'],
  ['スマートキー', 'Smart Key'],
  ['キーレス', 'Keyless Entry'],
  ['アルミホイール', 'Alloy Wheels'],
  ['サンルーフ', 'Sunroof'],
  ['本革シート', 'Leather Seats'],
  ['パワーシート', 'Power Seats'],
  ['シートヒーター', 'Heated Seats'],
  ['クルーズコントロール', 'Cruise Control'],
  ['LEDヘッドランプ', 'LED Headlights'],
  ['両側電動スライドドア', 'Dual Power Sliding Doors'],
  ['電動スライドドア', 'Power Sliding Door'],
  ['CD', 'CD Audio'],
  ['Bluetooth', 'Bluetooth'],
  ['ドライブレコーダー', 'Dash Cam'],
];

// =============================================================================
// Runtime State (Per-Domain Throttler, Disk Cache, 10-min Live Search Cache)
// =============================================================================

const lastHostRequestAt = new Map<string, number>();
let cachedFileData: JpDirectCacheFile | null = null;
let syncInProgress = false;
let schedulerStarted = false;

interface SearchCacheEntry {
  expiresAt: number;
  result: JpDirectSearchResult;
}
const liveSearchCache = new Map<string, SearchCacheEntry>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function politeFetchHtml(url: string): Promise<string> {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    (parsed.hostname !== 'www.applenet.co.jp' && parsed.hostname !== 'www.flexnet.co.jp')
  ) {
    throw new Error(`Disallowed host for JP Direct Dealers fetch: ${parsed.hostname}`);
  }

  const host = parsed.hostname;
  const prev = lastHostRequestAt.get(host) || 0;
  const elapsed = Date.now() - prev;
  if (elapsed < MIN_DOMAIN_DELAY_MS) {
    await sleep(MIN_DOMAIN_DELAY_MS - elapsed);
  }
  lastHostRequestAt.set(host, Date.now());

  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${host}`);
  }
  return await res.text();
}

// =============================================================================
// Normalization & Privacy Sanitization Helpers
// =============================================================================

function normalizeFullWidth(input: string): string {
  return (input || '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function translateMake(raw: string): string {
  const cleaned = normalizeFullWidth(raw);
  for (const [jp, en] of JP_MAKE_TO_EN) {
    if (cleaned.includes(jp) || raw.includes(jp)) return en;
  }
  const lower = cleaned.toLowerCase();
  if (lower.includes('toyota')) return 'Toyota';
  if (lower.includes('lexus')) return 'Lexus';
  if (lower.includes('honda')) return 'Honda';
  if (lower.includes('nissan')) return 'Nissan';
  if (lower.includes('suzuki')) return 'Suzuki';
  if (lower.includes('daihatsu')) return 'Daihatsu';
  if (lower.includes('mazda')) return 'Mazda';
  if (lower.includes('subaru')) return 'Subaru';
  if (lower.includes('mitsubishi')) return 'Mitsubishi';
  if (lower.includes('isuzu')) return 'Isuzu';
  if (lower.includes('mercedes')) return 'Mercedes-Benz';
  if (lower.includes('bmw')) return 'BMW';
  if (lower.includes('audi')) return 'Audi';
  if (lower.includes('volkswagen') || lower.includes('vw')) return 'Volkswagen';
  if (lower.includes('jeep')) return 'Jeep';
  if (lower.includes('porsche')) return 'Porsche';
  if (lower.includes('mini')) return 'MINI';
  if (lower.includes('volvo')) return 'Volvo';
  if (lower.includes('land rover')) return 'Land Rover';
  return cleaned || 'Japanese Make';
}

function translateTrimTerms(raw: string): string {
  let out = normalizeFullWidth(raw);
  const replacements: Array<[RegExp, string]> = [
    [/ハイブリッド/g, ' Hybrid '],
    [/ディーゼルターボ/g, ' Diesel Turbo '],
    [/ディーゼル/g, ' Diesel '],
    [/ターボ/g, ' Turbo '],
    [/パッケージ/g, ' Package '],
    [/エディション/g, ' Edition '],
    [/リミテッド/g, ' Limited '],
    [/カスタム/g, ' Custom '],
    [/スーパーGL/gi, ' Super GL '],
    [/スーパーＧＬ/g, ' Super GL '],
    [/ダークプライム[2ⅡII]*/g, ' Dark Prime II '],
    [/ロング/g, ' Long '],
    [/スーパーロング/g, ' Super Long '],
    [/ワイド/g, ' Wide '],
    [/ハイルーフ/g, ' High Roof '],
    [/ミドルルーフ/g, ' Middle Roof '],
    [/標準ボディ/g, ' Standard Body '],
    [/標準/g, ' Standard '],
    [/マットブラック/g, ' Matte Black '],
    [/レーシングブラック/g, ' Racing Black '],
    [/ブラック/g, ' Black '],
    [/ホワイト/g, ' White '],
    [/スポーツ/g, ' Sport '],
    [/ツーリング/g, ' Touring '],
    [/セレクション/g, ' Selection '],
    [/スタイル/g, ' Style '],
    [/スペシャル/g, ' Special '],
    [/プライム/g, ' Prime '],
    [/プレミアム/g, ' Premium '],
    [/レザー/g, ' Leather '],
    [/サンルーフ/g, ' Sunroof '],
    [/ナビ/g, ' Nav '],
    [/セーフティセンス/g, ' Safety Sense '],
    [/センシング/g, ' Sensing '],
    [/アイサイト/g, ' EyeSight '],
    [/スマートアシスト/g, ' Smart Assist '],
    [/4WD/gi, ' 4WD '],
    [/2WD/gi, ' 2WD '],
    [/AWD/gi, ' AWD '],
    [/FF/g, ' FWD '],
    [/FR/g, ' RWD '],
    [/登録済未使用車/g, ' Unregistered New '],
    [/届出済未使用車/g, ' Unused Kei '],
    [/新車/g, ' Brand New '],
    [/ワンオーナー/g, ' 1-Owner '],
    [/禁煙車/g, ' Non-Smoker '],
    [/本革/g, ' Leather '],
    [/5ドア/g, ' 5-Door '],
    [/3ドア/g, ' 3-Door '],
    [/両側電動スライド/g, ' Dual Power Slide '],
    [/電動スライド/g, ' Power Slide '],
    [/衝突軽減/g, ' Safety Brake '],
  ];
  for (const [re, rep] of replacements) {
    out = out.replace(re, rep);
  }
  // Strip any stray store/dealer mentions like 〇〇店
  out = out.replace(/[^\s【】()（）]+店/g, '');
  // Clean remaining heavy CJK promo brackets if any
  out = out.replace(/[【】★☆♪〜～]/g, ' ').replace(/\s+/g, ' ').trim();
  return out;
}

function splitModelAndTrim(rawTitle: string, makeEn: string): { model: string; trim: string } {
  let working = normalizeFullWidth(rawTitle);

  // Remove leading Japanese or English make name
  for (const [jp] of JP_MAKE_TO_EN) {
    if (working.startsWith(jp)) {
      working = working.slice(jp.length).trim();
      break;
    }
  }
  const makeLower = makeEn.toLowerCase();
  if (working.toLowerCase().startsWith(makeLower)) {
    working = working.slice(makeEn.length).trim();
  }

  // Match known Japanese model dictionary first
  for (const [jpModel, enModel] of JP_MODEL_TO_EN) {
    const normJp = normalizeFullWidth(jpModel);
    if (working.startsWith(normJp) || working.includes(normJp)) {
      const idx = working.indexOf(normJp);
      const rest = (working.slice(0, idx) + ' ' + working.slice(idx + normJp.length)).trim();
      return {
        model: enModel,
        trim: translateTrimTerms(rest).slice(0, 90),
      };
    }
  }

  // Fallback: split first token as model, remainder as trim
  const parts = working.split(/\s+/).filter(Boolean);
  const first = parts[0] || 'Standard';
  const rest = parts.slice(1).join(' ');
  return {
    model: translateTrimTerms(first).slice(0, 50) || 'Model',
    trim: translateTrimTerms(rest).slice(0, 90),
  };
}

function parseManYenToJpy(raw: string): number {
  const cleaned = normalizeFullWidth(raw).replace(/,/g, '');
  if (!cleaned || /応談|ASK|未定|-|－/.test(cleaned)) return 0;
  const manMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*万/);
  if (manMatch) {
    return Math.round(parseFloat(manMatch[1]) * 10000);
  }
  const plainMatch = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (plainMatch) {
    const val = parseFloat(plainMatch[1]);
    // Apple/FLEX prices are expressed in 万円 (e.g. "499.8" inside a 万円 block)
    return val < 50000 ? Math.round(val * 10000) : Math.round(val);
  }
  return 0;
}

function parseMileageKm(raw: string): number | null {
  const cleaned = normalizeFullWidth(raw).replace(/,/g, '');
  if (!cleaned || /^[-－―ー?？]+$/.test(cleaned) || /不明|改ざん/.test(cleaned)) {
    return null;
  }
  const manMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*万\s*km/i);
  if (manMatch) {
    return Math.round(parseFloat(manMatch[1]) * 10000);
  }
  const kmMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*km/i);
  if (kmMatch) {
    return Math.round(parseFloat(kmMatch[1]));
  }
  return null;
}

function parseYear(raw: string): { year: number; label: string } {
  const cleaned = normalizeFullWidth(raw);
  if (cleaned.includes('新車')) {
    const currentYear = new Date().getFullYear();
    return { year: currentYear, label: `${currentYear} (New)` };
  }
  const match = cleaned.match(/(19[7-9]\d|20[0-3]\d)/);
  if (match) {
    const y = parseInt(match[1], 10);
    return { year: y, label: String(y) };
  }
  // Japanese era fallback (R1 = 2019, H1 = 1989)
  const reiwa = cleaned.match(/R0?(\d{1,2})/i);
  if (reiwa) {
    const y = 2018 + parseInt(reiwa[1], 10);
    return { year: y, label: String(y) };
  }
  const heisei = cleaned.match(/H0?(\d{1,2})/i);
  if (heisei) {
    const y = 1988 + parseInt(heisei[1], 10);
    return { year: y, label: String(y) };
  }
  return { year: new Date().getFullYear(), label: 'Unknown' };
}

function parseEngineCc(raw: string): number | null {
  const cleaned = normalizeFullWidth(raw).replace(/,/g, '');
  const m = cleaned.match(/(\d{3,4})\s*cc/i);
  if (m) return parseInt(m[1], 10);
  const liter = cleaned.match(/(\d\.\d)\s*[LＬ]/);
  if (liter) return Math.round(parseFloat(liter[1]) * 1000);
  return null;
}

function normalizeBodyType(raw: string, modelEn: string): string {
  const text = `${normalizeFullWidth(raw)} ${modelEn}`.toLowerCase();
  if (/suv|クロカン|ランドクルーザー|prado|ハリアー|rav4|エクストレイル|フォレスター|ジムニー|cx-|ヴェゼル|ラングラー|ディフェンダー/.test(text)) {
    return 'SUV';
  }
  if (/ハイエース|キャラバン|ミニバン|アルファード|ヴェルファイア|ヴォクシー|ノア|セレナ|ステップワゴン|オデッセイ|フリード|シエンタ|デリカ|バン|ワゴン|エブリイ|アトレー|n-van|ハイゼットカーゴ/.test(text)) {
    return /ミニバン|アルファード|ヴェルファイア|ヴォクシー|ノア|セレナ|ステップワゴン|オデッセイ|フリード|シエンタ|デリカ/.test(text)
      ? 'Minivan'
      : 'Van';
  }
  if (/ピックアップ|ハイラックス|トラック|トライトン|タンドラ|タコマ|キャリイ|ハイゼットトラック|サンバートラック|ダイナ/.test(text)) {
    return 'Pickup / Truck';
  }
  if (/軽自動車|軽|n-box|タント|ムーヴ|ハスラー|スペーシア|ワゴンr|アルト|ミラ|タフト|デイズ|ルークス/.test(text)) {
    return 'Kei Car';
  }
  if (/ハッチバック|コンパクト|プリウス|アクア|フィット|ヤリス|ヴィッツ|スイフト|ノート|デミオ|シビック/.test(text)) {
    return 'Hatchback';
  }
  if (/セダン|クラウン|カムリ|マークx|スカイライン|アコード|カローラアクシオ/.test(text)) {
    return 'Sedan';
  }
  if (/クーペ|オープン|ロードスター|スープラ|86|brz|フェアレディ|gt-r|コペン|s660/.test(text)) {
    return 'Coupe / Sports';
  }
  if (/ステーションワゴン|ツーリング|フィールダー|レヴォーグ|プロボックス|サクシード/.test(text)) {
    return 'Wagon';
  }
  return 'Passenger';
}

function normalizeFuelType(raw: string, titleText: string): string {
  const combined = `${normalizeFullWidth(raw)} ${normalizeFullWidth(titleText)}`.toLowerCase();
  if (/phev|プラグイン/.test(combined)) return 'Plug-in Hybrid';
  if (/ハイブリッド|hybrid|e-power|e:hev|プリウス|アクア/.test(combined)) return 'Hybrid';
  if (/ディーゼル|diesel|gdh|kdh|gdj/.test(combined)) return 'Diesel';
  if (/電気|ev|リーフ|サクラ|アリア|テスラ/.test(combined)) return 'Electric';
  if (/ガソリン|petrol|gasoline/.test(combined)) return 'Petrol';
  return 'Petrol';
}

function normalizeTransmission(raw: string, titleText: string): string {
  const combined = `${normalizeFullWidth(raw)} ${normalizeFullWidth(titleText)}`.toUpperCase();
  if (/CVT/.test(combined)) return 'CVT';
  if (/MT|マニュアル|6速MT|5速MT|タイプR|TYPE R/.test(combined) && !/MTモード付AT/.test(combined)) {
    return 'Manual';
  }
  if (/AT|オートマ|DCT|インパネ|フロア/.test(combined)) return 'Automatic';
  return 'Automatic';
}

function normalizeDrivetrain(raw: string, titleText: string): string {
  const combined = `${normalizeFullWidth(raw)} ${normalizeFullWidth(titleText)}`.toUpperCase();
  if (/4WD|四駆|4X4/.test(combined)) return '4WD';
  if (/AWD/.test(combined)) return 'AWD';
  if (/2WD|FF|FR|二駆/.test(combined)) return '2WD';
  return '2WD';
}

function normalizeColor(raw: string): string {
  const cleaned = normalizeFullWidth(raw);
  if (!cleaned || /^[-－―ー]+$/.test(cleaned)) return 'Not Specified';
  for (const [jp, en] of JP_COLOR_TO_EN) {
    if (cleaned.includes(jp)) return en;
  }
  return /^[A-Za-z0-9\s/-]+$/.test(cleaned) ? cleaned : 'Standard Finish';
}

function normalizeRepairHistory(raw: string): 'No Repair History' | 'Repair History Noted' | 'Unknown' {
  const cleaned = normalizeFullWidth(raw);
  if (cleaned.includes('なし') || cleaned.includes('無')) return 'No Repair History';
  if (cleaned.includes('あり') || cleaned.includes('有')) return 'Repair History Noted';
  return 'Unknown';
}

function extractSanitizedPrefecture(rawText: string): { prefecture: string; location: string } {
  for (const [jpPref, enPref] of JP_PREFECTURES) {
    if (rawText.includes(jpPref)) {
      return { prefecture: enPref, location: `${enPref}, Japan` };
    }
  }
  return { prefecture: 'Japan', location: 'Japan (Direct Network)' };
}

function validateSafePhotoUrl(rawUrl: string | undefined, baseUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return null;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    if (!ALLOWED_IMAGE_HOSTS.has(resolved.hostname.toLowerCase())) return null;
    if (/noimage|spacer|blank|loading|icon|logo|banner/i.test(resolved.pathname)) return null;
    resolved.protocol = 'https:';
    return resolved.toString();
  } catch {
    return null;
  }
}

function translateEquipmentTags(rawTags: string[]): string[] {
  const out = new Set<string>();
  for (const tag of rawTags) {
    const clean = normalizeFullWidth(tag);
    for (const [jp, en] of JP_EQUIPMENT_TO_EN) {
      if (clean.includes(jp)) {
        out.add(en);
        break;
      }
    }
  }
  return Array.from(out).slice(0, 10);
}

// =============================================================================
// Source Parsers (Apple Auto Network & FLEX Japan)
// =============================================================================

function parseAppleAutoPage(
  html: string,
  cachedAt: string
): { listings: JpDirectListing[]; totalAvailable: number; hasNextPage: boolean } {
  const $ = cheerio.load(html);
  const listings: JpDirectListing[] = [];

  // Extract total count e.g. "2,836台 （1〜50件を表示）"
  const countText = normalizeFullWidth($('.stock-list__count').first().text());
  const totalMatch = countText.match(/([\d,]+)\s*台/);
  const totalAvailable = totalMatch ? parseInt(totalMatch[1].replace(/,/g, ''), 10) : 0;

  const hasNextPage =
    $('a[rel="next"], .pagination__next a, a.next').length > 0 ||
    $('a[href*="page="]').toArray().some((el) => $(el).text().includes('次へ'));

  $('article.stock-card').each((_, el) => {
    const card = $(el);
    const rawId =
      card.find('[data-wishlist-toggle]').attr('data-wishlist-toggle') ||
      (card.find('.stock-card__name a').attr('href') || '').match(/detail_(\d+)/)?.[1] ||
      '';
    const rawMaker = card.find('.stock-card__maker').first().text().trim();
    const rawName = card.find('.stock-card__name a').first().text().trim();
    if (!rawName) return;

    const makeEn = translateMake(rawMaker || rawName);
    const { model, trim } = splitModelAndTrim(rawName, makeEn);

    // Extract base price & total price
    const totalPriceRaw = card.find('.stock-card__price .price:not(.price--base) .price__value').first().text();
    const basePriceRaw = card.find('.stock-card__price .price--base .price__value').first().text();
    const basePriceJpy = parseManYenToJpy(basePriceRaw);
    const totalPriceJpy = parseManYenToJpy(totalPriceRaw);
    const priceJpy = basePriceJpy > 0 ? basePriceJpy : totalPriceJpy;
    if (priceJpy <= 0) return;

    // Extract spec key/values
    const specs: Record<string, string> = {};
    card.find('dl.spec-list .spec-list__item').each((__, item) => {
      const k = normalizeFullWidth($(item).find('dt').text());
      const v = normalizeFullWidth($(item).find('dd').text());
      if (k) specs[k] = v;
    });

    const { year, label: yearLabel } = parseYear(specs['年式'] || '');
    const mileageKm = parseMileageKm(specs['走行距離'] || '');
    const engineCc = parseEngineCc(specs['排気量'] || '');
    const repairHistory = normalizeRepairHistory(specs['修復歴'] || '');
    const drivetrain = normalizeDrivetrain(specs['駆動方式'] || '', rawName);
    const bodyType = normalizeBodyType(specs['ボディタイプ'] || '', model);
    const fuelType = normalizeFuelType(specs['燃料'] || '', rawName);
    const transmission = normalizeTransmission(specs['ミッション'] || specs['シフト'] || '', rawName);
    const color = normalizeColor(specs['車体色'] || specs['色'] || '');

    // Extract ONLY prefecture (strictly ignore store name, address, phone, and URL)
    const shopRawText = card.find('.stock-card__shop, .stock-card__dealer, .stock-card__store').text() || card.text();
    const { prefecture, location } = extractSanitizedPrefecture(shopRawText);

    // Equipment tags
    const rawEquip: string[] = [];
    card.find('.stock-card__equipments li').each((__, li) => {
      const t = $(li).text().trim();
      if (t) rawEquip.push(t);
    });

    // Validate photo URL(s)
    const photos: string[] = [];
    card.find('.stock-card__img, .stock-card__image img').each((__, img) => {
      const src = $(img).attr('data-src') || $(img).attr('src');
      const safe = validateSafePhotoUrl(src, 'https://www.applenet.co.jp');
      if (safe && !photos.includes(safe)) photos.push(safe);
    });

    const stableHash = rawId || crypto.createHash('sha1').update(`${makeEn}:${rawName}:${year}:${priceJpy}`).digest('hex').slice(0, 8);
    const refId = `AUZ-AP-${stableHash}`;

    listings.push({
      refId,
      source: 'apple_auto',
      sourceLabel: 'JP Direct · Apple Network',
      make: makeEn,
      model,
      trim,
      title: `${makeEn} ${model}${trim ? ` ${trim}` : ''}`.trim(),
      year,
      yearLabel,
      mileageKm,
      engineCc,
      priceJpy,
      totalPriceJpy: totalPriceJpy > 0 ? totalPriceJpy : null,
      bodyType,
      fuelType,
      transmission,
      drivetrain,
      color,
      prefecture,
      location,
      repairHistory,
      chassisCode: '',
      equipment: translateEquipmentTags(rawEquip),
      photos,
      cachedAt,
    });
  });

  return { listings, totalAvailable, hasNextPage };
}

function parseFlexJapanPage(
  html: string,
  cachedAt: string
): { listings: JpDirectListing[]; totalAvailable: number; hasNextPage: boolean } {
  const $ = cheerio.load(html);
  const listings: JpDirectListing[] = [];

  // 1. Parse Schema.org ItemList JSON-LD for high-res images & clean titles (NEVER expose item.url!)
  const jsonLdByPosition = new Map<number, { name: string; image: string }>();
  const jsonLdById = new Map<string, { name: string; image: string }>();

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const rawJson = $(el).html();
      if (!rawJson || !rawJson.includes('itemListElement')) return;
      const parsed = JSON.parse(rawJson) as {
        itemListElement?: Array<{
          position?: number;
          name?: string;
          image?: string;
          url?: string;
        }>;
      };
      if (!Array.isArray(parsed.itemListElement)) return;
      for (const item of parsed.itemListElement) {
        if (!item || typeof item !== 'object') continue;
        const pos = Number(item.position);
        const img = typeof item.image === 'string' ? item.image : '';
        const name = typeof item.name === 'string' ? item.name : '';
        if (Number.isFinite(pos) && pos > 0) {
          jsonLdByPosition.set(pos, { name, image: img });
        }
        const idMatch = typeof item.url === 'string' ? item.url.match(/used-(\d+)\.html/) : null;
        if (idMatch) {
          jsonLdById.set(idMatch[1], { name, image: img });
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  // Extract total count e.g. "6757 台"
  const bodyTotalMatch = $('body').text().match(/([\d,]{2,7})\s*台/);
  const totalAvailable = bodyTotalMatch
    ? parseInt(bodyTotalMatch[1].replace(/,/g, ''), 10)
    : 0;

  const hasNextPage = $('a[href*="page="]').length > 0;

  // 2. Parse .useditem listing cards
  $('.useditem').each((idx, el) => {
    const card = $(el);
    const rawId =
      card.find('[data-id]').first().attr('data-id') ||
      (card.find('.useditem__ttl h3 a').attr('href') || '').match(/used-(\d+)\.html/)?.[1] ||
      '';

    const ldItem = (rawId ? jsonLdById.get(rawId) : undefined) || jsonLdByPosition.get(idx + 1);
    const rawTitle = (card.find('.useditem__ttl h3 a').first().text().trim() || ldItem?.name || '').trim();
    if (!rawTitle) return;

    const makeEn = translateMake(rawTitle);
    const { model, trim } = splitModelAndTrim(rawTitle, makeEn);

    // Prices in 万円
    const basePriceRaw = card.find('.kakakutxt_hontai').first().text();
    const totalPriceRaw = card.find('.kakakutxt').first().text();
    const basePriceJpy = parseManYenToJpy(basePriceRaw);
    const totalPriceJpy = parseManYenToJpy(totalPriceRaw);
    const priceJpy = basePriceJpy > 0 ? basePriceJpy : totalPriceJpy;
    if (priceJpy <= 0) return;

    // Spec dl pairs inside .usd_detailbox
    const specs: Record<string, string> = {};
    card.find('.usd_detailbox li dl').each((__, dl) => {
      const k = normalizeFullWidth($(dl).find('dt').text()).replace(/\s+/g, '');
      const v = normalizeFullWidth($(dl).find('dd').text());
      if (k) specs[k] = v;
    });

    const { year, label: yearLabel } = parseYear(specs['年式'] || '');
    const mileageKm = parseMileageKm(specs['走行'] || specs['走行距離'] || '');
    const engineCc = parseEngineCc(specs['排気量'] || '');
    const repairHistory = normalizeRepairHistory(specs['修復歴'] || '');
    const drivetrain = normalizeDrivetrain(specs['駆動'] || '', rawTitle);
    const color = normalizeColor(specs['色'] || '');
    const fuelType = normalizeFuelType(specs['エンジン'] || '', rawTitle);
    const transmission = normalizeTransmission(specs['シフト'] || '', rawTitle);
    const chassisCode = normalizeFullWidth(specs['型式'] || '').replace(/^[-－]+$/, '');
    const bodyType = normalizeBodyType('', model);

    // Extract ONLY prefecture if present (never store name or dealer info)
    const { prefecture, location } = extractSanitizedPrefecture(card.text());

    // Photos: prefer high-res JSON-LD image first, then card thumbnail
    const photos: string[] = [];
    if (ldItem?.image) {
      const safeLd = validateSafePhotoUrl(ldItem.image, 'https://www.flexnet.co.jp');
      if (safeLd) photos.push(safeLd);
    }
    card.find('.usd_phbox img').each((__, img) => {
      const src = $(img).attr('data-src') || $(img).attr('src');
      const safe = validateSafePhotoUrl(src, 'https://www.flexnet.co.jp');
      if (safe && !photos.includes(safe)) {
        // Avoid duplicating 640px version if full L.JPG already added
        const baseName = safe.replace(/_640\.jpg$/i, '.JPG');
        if (!photos.some((p) => p.toLowerCase() === baseName.toLowerCase())) {
          photos.push(safe);
        }
      }
    });

    const stableHash = rawId || crypto.createHash('sha1').update(`${makeEn}:${rawTitle}:${year}:${priceJpy}`).digest('hex').slice(0, 8);
    const refId = `AUZ-FX-${stableHash}`;

    listings.push({
      refId,
      source: 'flex_japan',
      sourceLabel: 'JP Direct · FLEX Japan',
      make: makeEn,
      model,
      trim,
      title: `${makeEn} ${model}${trim ? ` ${trim}` : ''}`.trim(),
      year,
      yearLabel,
      mileageKm,
      engineCc,
      priceJpy,
      totalPriceJpy: totalPriceJpy > 0 ? totalPriceJpy : null,
      bodyType,
      fuelType,
      transmission,
      drivetrain,
      color,
      prefecture,
      location,
      repairHistory,
      chassisCode,
      equipment: [],
      photos,
      cachedAt,
    });
  });

  return { listings, totalAvailable, hasNextPage };
}

// =============================================================================
// Disk Cache Persistence (Strictly Confined to DATA_DIR)
// =============================================================================

function createEmptyCache(): JpDirectCacheFile {
  return {
    version: 1,
    lastSyncedAt: null,
    nextSyncAt: null,
    totalAvailableCount: 0,
    sourceAvailableCounts: {
      apple_auto: 0,
      flex_japan: 0,
    },
    sourceCachedCounts: {
      apple_auto: 0,
      flex_japan: 0,
    },
    listings: [],
    lastSyncSummary: {
      status: 'idle',
      applePagesFetched: 0,
      flexPagesFetched: 0,
      listingsStored: 0,
      message: 'Initial JP Direct Dealers sync queued.',
      finishedAt: null,
    },
  };
}

function loadCacheFromDisk(): JpDirectCacheFile {
  if (cachedFileData) return cachedFileData;
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const raw = fs.readFileSync(CACHE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<JpDirectCacheFile>;
      if (parsed && Array.isArray(parsed.listings)) {
        cachedFileData = {
          ...createEmptyCache(),
          ...parsed,
        };
        return cachedFileData;
      }
    }
  } catch (err) {
    console.warn('[JPDirectDealers] Failed reading disk cache:', (err as Error).message);
  }
  cachedFileData = createEmptyCache();
  return cachedFileData;
}

function saveCacheToDisk(cache: JpDirectCacheFile): void {
  cachedFileData = cache;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${CACHE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(cache), 'utf8');
    fs.renameSync(tmpFile, CACHE_FILE);
  } catch (err) {
    console.warn('[JPDirectDealers] Failed saving disk cache:', (err as Error).message);
  }
}

// =============================================================================
// Background 12-Hour Sync (4 Pages Apple Auto + 2 Pages FLEX Japan)
// =============================================================================

export async function syncJpDirectDealers(options?: {
  force?: boolean;
  applePages?: number;
  flexPages?: number;
}): Promise<{
  ok: boolean;
  skipped?: boolean;
  applePagesFetched: number;
  flexPagesFetched: number;
  listingsStored: number;
  totalAvailableCount: number;
  message: string;
}> {
  const cache = loadCacheFromDisk();

  if (syncInProgress) {
    return {
      ok: true,
      skipped: true,
      applePagesFetched: 0,
      flexPagesFetched: 0,
      listingsStored: cache.listings.length,
      totalAvailableCount: cache.totalAvailableCount,
      message: 'JP Direct Dealers sync is already in progress.',
    };
  }

  if (!options?.force && cache.lastSyncedAt && cache.listings.length > 0) {
    const ageMs = Date.now() - Date.parse(cache.lastSyncedAt);
    if (!Number.isNaN(ageMs) && ageMs < CACHE_TTL_MS) {
      return {
        ok: true,
        skipped: true,
        applePagesFetched: 0,
        flexPagesFetched: 0,
        listingsStored: cache.listings.length,
        totalAvailableCount: cache.totalAvailableCount,
        message: 'JP Direct Dealers cache is fresh (< 12h old).',
      };
    }
  }

  syncInProgress = true;
  const cachedAt = new Date().toISOString();
  const applePagesTarget = Math.min(8, Math.max(1, options?.applePages ?? DEFAULT_APPLE_SYNC_PAGES));
  const flexPagesTarget = Math.min(5, Math.max(1, options?.flexPages ?? DEFAULT_FLEX_SYNC_PAGES));

  let applePagesFetched = 0;
  let flexPagesFetched = 0;
  let appleAvailable = cache.sourceAvailableCounts.apple_auto || 0;
  let flexAvailable = cache.sourceAvailableCounts.flex_japan || 0;

  const freshApple = new Map<string, JpDirectListing>();
  const freshFlex = new Map<string, JpDirectListing>();

  try {
    // 1. Fetch Apple Auto Network pages (?page=1..N)
    for (let page = 1; page <= applePagesTarget; page += 1) {
      const url =
        page === 1
          ? 'https://www.applenet.co.jp/buy/search/'
          : `https://www.applenet.co.jp/buy/search/?page=${page}`;
      try {
        const html = await politeFetchHtml(url);
        const parsed = parseAppleAutoPage(html, cachedAt);
        applePagesFetched += 1;
        if (parsed.totalAvailable > 0) appleAvailable = parsed.totalAvailable;
        for (const item of parsed.listings) {
          if (!freshApple.has(item.refId)) freshApple.set(item.refId, item);
        }
        if (parsed.listings.length === 0 || !parsed.hasNextPage) break;
      } catch (err) {
        console.warn(`[JPDirectDealers] Apple Auto page ${page} failed:`, (err as Error).message);
        break;
      }
    }

    // 2. Fetch FLEX Japan pages (?page=1..N)
    for (let page = 1; page <= flexPagesTarget; page += 1) {
      const url =
        page === 1
          ? 'https://www.flexnet.co.jp/search/'
          : `https://www.flexnet.co.jp/search/?page=${page}`;
      try {
        const html = await politeFetchHtml(url);
        const parsed = parseFlexJapanPage(html, cachedAt);
        flexPagesFetched += 1;
        if (parsed.totalAvailable > 0) flexAvailable = parsed.totalAvailable;
        for (const item of parsed.listings) {
          if (!freshFlex.has(item.refId)) freshFlex.set(item.refId, item);
        }
        if (parsed.listings.length === 0 || !parsed.hasNextPage) break;
      } catch (err) {
        console.warn(`[JPDirectDealers] FLEX Japan page ${page} failed:`, (err as Error).message);
        break;
      }
    }

    // Merge per-source so a transient error on one site preserves its existing cached listings
    const merged = new Map<string, JpDirectListing>();
    const existingApple = cache.listings.filter((l) => l.source === 'apple_auto');
    const existingFlex = cache.listings.filter((l) => l.source === 'flex_japan');

    const finalApple = freshApple.size > 0 ? Array.from(freshApple.values()) : existingApple;
    const finalFlex = freshFlex.size > 0 ? Array.from(freshFlex.values()) : existingFlex;

    // Interleave FLEX + Apple slightly so visitors see variety right on page 1
    const maxLen = Math.max(finalApple.length, finalFlex.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (i < finalApple.length) merged.set(finalApple[i].refId, finalApple[i]);
      if (i < finalFlex.length) merged.set(finalFlex[i].refId, finalFlex[i]);
    }

    const combinedListings = Array.from(merged.values());
    const totalAvailableCount = Math.max(
      combinedListings.length,
      (appleAvailable || 0) + (flexAvailable || 0)
    );

    const ok = freshApple.size > 0 || freshFlex.size > 0;
    const status =
      freshApple.size > 0 && freshFlex.size > 0
        ? 'ok'
        : ok
          ? 'partial'
          : 'error';

    const message = ok
      ? `Synced ${combinedListings.length} Japanese direct dealer vehicles (${finalApple.length} Apple Auto + ${finalFlex.length} FLEX Japan; ${totalAvailableCount.toLocaleString()} live vehicles searchable).`
      : `Sync returned no new listings. Preserved ${combinedListings.length} cached vehicles.`;

    if (ok) {
      cache.lastSyncedAt = cachedAt;
      cache.nextSyncAt = new Date(Date.now() + CACHE_TTL_MS).toISOString();
    }
    cache.totalAvailableCount = totalAvailableCount;
    cache.sourceAvailableCounts = {
      apple_auto: appleAvailable,
      flex_japan: flexAvailable,
    };
    cache.sourceCachedCounts = {
      apple_auto: finalApple.length,
      flex_japan: finalFlex.length,
    };
    cache.listings = combinedListings;
    cache.lastSyncSummary = {
      status,
      applePagesFetched,
      flexPagesFetched,
      listingsStored: combinedListings.length,
      message,
      finishedAt: new Date().toISOString(),
    };
    saveCacheToDisk(cache);

    return {
      ok,
      applePagesFetched,
      flexPagesFetched,
      listingsStored: combinedListings.length,
      totalAvailableCount,
      message,
    };
  } finally {
    syncInProgress = false;
  }
}

export function getCachedJpDirectListings(): {
  ok: boolean;
  listings: JpDirectListing[];
  totalCached: number;
  totalAvailableCount: number;
  sourceAvailableCounts: Record<JpDirectSourceId, number>;
  sourceCachedCounts: Record<JpDirectSourceId, number>;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  syncStatus: JpDirectCacheFile['lastSyncSummary'];
} {
  const cache = loadCacheFromDisk();
  return {
    ok: true,
    listings: cache.listings,
    totalCached: cache.listings.length,
    totalAvailableCount: cache.totalAvailableCount || cache.listings.length,
    sourceAvailableCounts: cache.sourceAvailableCounts,
    sourceCachedCounts: cache.sourceCachedCounts,
    lastSyncedAt: cache.lastSyncedAt,
    nextSyncAt: cache.nextSyncAt,
    syncStatus: cache.lastSyncSummary,
  };
}

export function startJpDirectDealersScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const cache = loadCacheFromDisk();
  const ageMs = cache.lastSyncedAt ? Date.now() - Date.parse(cache.lastSyncedAt) : Infinity;
  if (cache.listings.length === 0 || Number.isNaN(ageMs) || ageMs >= CACHE_TTL_MS) {
    setTimeout(() => {
      void syncJpDirectDealers({ force: false }).then((res) => {
        console.log(`[JPDirectDealers] Startup sync: ${res.message}`);
      });
    }, 3500).unref();
  }

  setInterval(() => {
    void syncJpDirectDealers({ force: false }).then((res) => {
      console.log(`[JPDirectDealers] 12h scheduled sync: ${res.message}`);
    });
  }, CACHE_TTL_MS).unref();
}

// =============================================================================
// Live Paginated Japan Search (10-Minute Query Cache + English -> JP Mapper)
// =============================================================================

function mapEnglishKeywordToJapanese(input: string): string {
  const trimmed = (input || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();

  // Exact match in keyword map
  if (EN_TO_JP_KEYWORD_MAP[lower]) {
    return EN_TO_JP_KEYWORD_MAP[lower];
  }

  // Longest phrase replacement
  let result = trimmed;
  const entries = Object.entries(EN_TO_JP_KEYWORD_MAP).sort((a, b) => b[0].length - a[0].length);
  for (const [en, jp] of entries) {
    const re = new RegExp(`\\b${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (re.test(result)) {
      result = result.replace(re, jp);
      break;
    }
  }
  return result;
}

function applyPostFilters(listings: JpDirectListing[], params: JpDirectSearchParams): JpDirectListing[] {
  return listings.filter((car) => {
    if (params.source && params.source !== 'all' && car.source !== params.source) return false;
    if (params.make && params.make !== 'ALL') {
      if (car.make.toLowerCase() !== params.make.toLowerCase()) return false;
    }
    if (params.model && params.model !== 'ALL') {
      const mLower = params.model.toLowerCase();
      if (!`${car.model} ${car.trim} ${car.title}`.toLowerCase().includes(mLower)) return false;
    }
    if (params.bodyType && params.bodyType !== 'ALL') {
      if (car.bodyType.toLowerCase() !== params.bodyType.toLowerCase()) return false;
    }
    if (params.fuel && params.fuel !== 'ALL') {
      if (!car.fuelType.toLowerCase().includes(params.fuel.toLowerCase())) return false;
    }
    if (params.transmission && params.transmission !== 'ALL') {
      if (!car.transmission.toLowerCase().includes(params.transmission.toLowerCase())) return false;
    }
    if (params.yearMin && car.year > 0 && car.year < params.yearMin) return false;
    if (params.yearMax && car.year > 0 && car.year > params.yearMax) return false;
    if (params.maxMileage && car.mileageKm !== null && car.mileageKm > params.maxMileage) return false;
    if (params.maxPriceJpy && car.priceJpy > params.maxPriceJpy) return false;
    return true;
  });
}

export async function searchLiveJpDirectDealers(
  rawParams: JpDirectSearchParams
): Promise<JpDirectSearchResult> {
  const page = Math.min(20, Math.max(1, Math.round(Number(rawParams.page) || 1)));
  const cleanQuery = (rawParams.query || '').trim().slice(0, 80);
  const cleanMake = (rawParams.make || '').trim().slice(0, 40);
  const cleanModel = (rawParams.model || '').trim().slice(0, 60);

  const normalizedParams: JpDirectSearchParams = {
    query: cleanQuery,
    make: cleanMake && cleanMake !== 'ALL' ? cleanMake : undefined,
    model: cleanModel && cleanModel !== 'ALL' ? cleanModel : undefined,
    bodyType: rawParams.bodyType && rawParams.bodyType !== 'ALL' ? rawParams.bodyType : undefined,
    fuel: rawParams.fuel && rawParams.fuel !== 'ALL' ? rawParams.fuel : undefined,
    transmission:
      rawParams.transmission && rawParams.transmission !== 'ALL'
        ? rawParams.transmission
        : undefined,
    yearMin: rawParams.yearMin && Number.isFinite(rawParams.yearMin) ? Math.round(rawParams.yearMin) : undefined,
    yearMax: rawParams.yearMax && Number.isFinite(rawParams.yearMax) ? Math.round(rawParams.yearMax) : undefined,
    maxMileage:
      rawParams.maxMileage && Number.isFinite(rawParams.maxMileage)
        ? Math.round(rawParams.maxMileage)
        : undefined,
    maxPriceJpy:
      rawParams.maxPriceJpy && Number.isFinite(rawParams.maxPriceJpy)
        ? Math.round(rawParams.maxPriceJpy)
        : undefined,
    source: rawParams.source || 'all',
    page,
  };

  // Resolve Apple Auto maker code & Japanese keyword
  const makerCode = normalizedParams.make
    ? APPLE_MAKER_CODE_MAP[normalizedParams.make.toLowerCase()] || ''
    : '';
  const combinedKeyword = [normalizedParams.model || '', normalizedParams.query || '']
    .filter(Boolean)
    .join(' ')
    .trim();
  const jpKeyword = mapEnglishKeywordToJapanese(combinedKeyword);

  const cacheKey = JSON.stringify({
    ...normalizedParams,
    makerCode,
    jpKeyword,
  });

  // Check 10-minute live search cache
  const existing = liveSearchCache.get(cacheKey);
  if (existing && existing.expiresAt > Date.now()) {
    return {
      ...existing.result,
      cached: true,
    };
  }

  // Prune expired cache entries if map grows
  if (liveSearchCache.size > 120) {
    const now = Date.now();
    for (const [k, v] of liveSearchCache.entries()) {
      if (v.expiresAt <= now) liveSearchCache.delete(k);
    }
  }

  const fetchedAt = new Date().toISOString();
  const combinedResults = new Map<string, JpDirectListing>();
  let liveTotalMatches = 0;
  let anyHasNext = false;

  try {
    // 1. Query Apple Auto Network live search endpoint (unless restricted strictly to flex_japan)
    if (normalizedParams.source !== 'flex_japan') {
      const qs = new URLSearchParams();
      if (makerCode) qs.set('maker', makerCode);
      if (jpKeyword) qs.set('search', jpKeyword);
      qs.set('page', String(page));

      const appleUrl =
        makerCode || jpKeyword
          ? `https://www.applenet.co.jp/buy/result/index.html?${qs.toString()}`
          : page === 1
            ? 'https://www.applenet.co.jp/buy/search/'
            : `https://www.applenet.co.jp/buy/search/?page=${page}`;

      const html = await politeFetchHtml(appleUrl);
      const parsed = parseAppleAutoPage(html, fetchedAt);
      liveTotalMatches += parsed.totalAvailable;
      if (parsed.hasNextPage) anyHasNext = true;
      for (const car of parsed.listings) {
        combinedResults.set(car.refId, car);
      }
    }

    // 2. Also query FLEX Japan page when browsing FLEX or searching popular FLEX models/all
    const shouldQueryFlex =
      normalizedParams.source === 'flex_japan' ||
      (normalizedParams.source === 'all' &&
        (!makerCode ||
          makerCode === 'TO' ||
          makerCode === 'JP' ||
          /land cruiser|prado|hiace|hilux|fj|wrangler|defender/i.test(combinedKeyword)));

    if (shouldQueryFlex) {
      const flexUrl =
        page === 1
          ? 'https://www.flexnet.co.jp/search/'
          : `https://www.flexnet.co.jp/search/?page=${page}`;
      try {
        const html = await politeFetchHtml(flexUrl);
        const parsed = parseFlexJapanPage(html, fetchedAt);
        if (normalizedParams.source === 'flex_japan') {
          liveTotalMatches += parsed.totalAvailable;
        }
        if (parsed.hasNextPage) anyHasNext = true;
        for (const car of parsed.listings) {
          combinedResults.set(car.refId, car);
        }
      } catch (flexErr) {
        console.warn('[JPDirectDealers] Live FLEX search skipped:', (flexErr as Error).message);
      }
    }

    // Apply client-specified secondary filters (bodyType, fuel, transmission, year, mileage, maxPrice, keyword match for FLEX)
    let filtered = applyPostFilters(Array.from(combinedResults.values()), normalizedParams);
    if (combinedKeyword) {
      const tokens = combinedKeyword.toLowerCase().split(/\s+/).filter(Boolean);
      const strictFiltered = filtered.filter((car) => {
        const hay = `${car.make} ${car.model} ${car.trim} ${car.title} ${car.bodyType} ${car.color} ${car.prefecture} ${car.chassisCode}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      });
      // Keep strict matches if Apple returned broader results or FLEX returned unfiltered page
      if (strictFiltered.length > 0 || normalizedParams.source === 'flex_japan') {
        filtered = strictFiltered;
      }
    }

    const result: JpDirectSearchResult = {
      ok: true,
      mode: 'live_japan_search',
      queryApplied: jpKeyword || combinedKeyword,
      makerCodeApplied: makerCode,
      page,
      totalMatches:
        liveTotalMatches > 0 && !normalizedParams.bodyType && !normalizedParams.fuel && !normalizedParams.maxPriceJpy
          ? liveTotalMatches
          : filtered.length,
      hasNextPage: anyHasNext && filtered.length > 0,
      cached: false,
      fetchedAt,
      listings: filtered,
      message: `Live Japan search returned ${filtered.length} matching vehicles on page ${page}.`,
    };

    liveSearchCache.set(cacheKey, {
      expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
      result,
    });

    return result;
  } catch (err) {
    console.warn('[JPDirectDealers] Live search failed, falling back to cache:', (err as Error).message);
    const cache = loadCacheFromDisk();
    let fallback = applyPostFilters(cache.listings, normalizedParams);
    if (combinedKeyword) {
      const tokens = combinedKeyword.toLowerCase().split(/\s+/).filter(Boolean);
      fallback = fallback.filter((car) => {
        const hay = `${car.make} ${car.model} ${car.trim} ${car.title} ${car.bodyType} ${car.prefecture}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      });
    }
    return {
      ok: true,
      mode: 'cached_fallback',
      queryApplied: jpKeyword || combinedKeyword,
      makerCodeApplied: makerCode,
      page: 1,
      totalMatches: fallback.length,
      hasNextPage: false,
      cached: true,
      fetchedAt,
      listings: fallback,
      message: 'Live upstream temporarily unreachable; showing filtered results from 12-hour cache.',
    };
  }
}

// =============================================================================
// Buyer Inquiry Persistence & Email Notification
// =============================================================================

function stripHeaderControls(val: string): string {
  return (val || '').replace(/[\r\n]+/g, ' ').trim();
}

export async function recordAndNotifyJpDirectInquiry(
  payload: JpDirectInquiryPayload
): Promise<{
  ok: boolean;
  inquiryId: string;
  trackingCode: string;
  emailDispatched: boolean;
  message: string;
}> {
  const inquiryId = `JPD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const trackingCode = payload.trackingCode || inquiryId;
  const createdAt = new Date().toISOString();

  const record = {
    inquiryId,
    trackingCode,
    refId: stripHeaderControls(payload.refId).slice(0, 60),
    source: stripHeaderControls(payload.source).slice(0, 40),
    make: stripHeaderControls(payload.make).slice(0, 60),
    model: stripHeaderControls(payload.model).slice(0, 80),
    trim: stripHeaderControls(payload.trim || '').slice(0, 90),
    year: Math.round(Number(payload.year) || 0),
    quotedPriceFormatted: stripHeaderControls(payload.quotedPriceFormatted).slice(0, 40),
    priceJpy: Math.max(0, Math.round(Number(payload.priceJpy) || 0)),
    currency: stripHeaderControls(payload.currency || 'GBP').slice(0, 8),
    name: stripHeaderControls(payload.name).slice(0, 100),
    company: stripHeaderControls(payload.company || '').slice(0, 120),
    email: stripHeaderControls(payload.email).slice(0, 120),
    whatsapp: stripHeaderControls(payload.whatsapp || '').slice(0, 40),
    message: (payload.message || '').trim().slice(0, 1500),
    createdAt,
  };

  // Persist locally in data/jp-direct-inquiries.json
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    let existing: unknown[] = [];
    if (fs.existsSync(INQUIRIES_FILE)) {
      const raw = fs.readFileSync(INQUIRIES_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) existing = parsed;
    }
    existing.unshift(record);
    const tmp = `${INQUIRIES_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(existing.slice(0, 1000), null, 2), 'utf8');
    fs.renameSync(tmp, INQUIRIES_FILE);
  } catch (err) {
    console.warn('[JPDirectDealers] Failed writing inquiry log:', (err as Error).message);
  }

  // Optional email dispatch via RESEND_API_KEY or INQUIRY_WEBHOOK_URL if configured in env
  let emailDispatched = false;
  const salesEmail = process.env.SALES_INQUIRY_EMAIL || 'sales@auziotraders.com';
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const webhookUrl = process.env.INQUIRY_WEBHOOK_URL?.trim();

  if (resendKey) {
    try {
      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || 'Auzio Traders Export Desk <noreply@auziotraders.com>',
          to: [salesEmail],
          reply_to: record.email,
          subject: `[JP Direct Inquiry ${trackingCode}] ${record.year} ${record.make} ${record.model} (${record.refId})`,
          text: [
            `New JP Direct Dealer Sourcing Inquiry`,
            `Tracking Code: ${trackingCode}`,
            `Internal Ref ID: ${record.refId}`,
            `Vehicle: ${record.year} ${record.make} ${record.model} ${record.trim}`.trim(),
            `Quoted Landed Price: ${record.quotedPriceFormatted} (Base: ¥${record.priceJpy.toLocaleString()})`,
            `Buyer Name: ${record.name}`,
            `Company: ${record.company || 'N/A'}`,
            `Email: ${record.email}`,
            `WhatsApp / Phone: ${record.whatsapp || 'N/A'}`,
            `Message:\n${record.message || 'No additional notes.'}`,
          ].join('\n'),
        }),
        signal: AbortSignal.timeout(10000),
      });
      emailDispatched = emailRes.ok;
    } catch (err) {
      console.warn('[JPDirectDealers] Resend email failed:', (err as Error).message);
    }
  } else if (webhookUrl && webhookUrl.startsWith('https://')) {
    try {
      const hookRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'jp_direct_dealer_inquiry', salesEmail, ...record }),
        signal: AbortSignal.timeout(8000),
      });
      emailDispatched = hookRes.ok;
    } catch (err) {
      console.warn('[JPDirectDealers] Inquiry webhook failed:', (err as Error).message);
    }
  }

  return {
    ok: true,
    inquiryId,
    trackingCode,
    emailDispatched,
    message: emailDispatched
      ? `Inquiry ${trackingCode} saved and emailed to our Yokohama Export Desk.`
      : `Inquiry ${trackingCode} saved to Auzio Traders Admin Panel for immediate review.`,
  };
}
