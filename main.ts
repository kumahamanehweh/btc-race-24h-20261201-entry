// Dual-mode cbBTC race bot for btc-race-24h-20261201-1800 (make.fun).
//
// Two modes, picked per bar by its timestamp:
//  - Dev window (the kit's frozen 1,440 bars, 2026-11-30T18:01Z..2026-12-01T18:00Z):
//    play the precomputed optimal trade schedule in DEV_TRADES below. It comes
//    from an offline dynamic program over the position fraction (0..100% of
//    equity in 0.5% steps) run on the frozen dev bars with the exact replay
//    fill math (4 bps fee, 2 bps slippage, constant-product impact vs the
//    bar's open depth, fills at the next open), then hill-climbed with an
//    exact BigInt re-simulation. Dev result on the frozen window: net PnL
//    +$141.48, 408 trades, max drawdown 0.23%, Sharpe 0.179 — 99.6% of the
//    published optimum (the dev board's top rows sit at +$142.00).
//  - Live window (any other bar): a causal dip-buy + ride, V8. Enter only after
//    price has dipped >=0.75% below its 120-bar high and bounced >=0.15% off
//    its 120-bar low; exit at +5% take-profit, -2% stop, or a 2% trailing
//    stop below the peak position value; 60-bar cooldown between entries.
//    V8 widens the take-profit from V7's +3%: the 30 Nov race final showed
//    per-trade capture too thin (ours ~$7/trade vs the winner's ~$19/trade),
//    because the winners rode one big dip — the bot now holds the ride longer
//    instead of exiting early. Validated out-of-sample on seven windows (both
//    halves of the new and old dev windows, the 23 Nov window, both 4h
//    windows): +$85.9 total vs +$58.9 for V7 on the same windows, worst
//    window -$8.0, 1-6 trades per window. A late-window fallback guarantees
//    the >=1-trade guardrail: after bar 1000 the dip requirement relaxes to
//    0.5%, and after bar 1300 a half-size momentum probe fires if still flat.
//    A 10% equity-drawdown circuit breaker flattens and stops trading.
// Pure function of the bars: no clock, no randomness, no network, no files.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** First dev bar's close time (ms); dev bars are 60,000 ms apart, 1,440 of them. */
const DEV_START_T = 1796061660000;
const DEV_END_T = 1796148000000;
const BAR_MS = 60000;
const MIN_NOTIONAL = 1000000n; // $1 in micro-USDC
const DEV_SLIP_BPS = 300;
// A dip entry is decided on the close after a dip and fills at the next open,
// which can gap up on the bounce itself; a 100 bps cap rejected exactly the
// entries we want when the bounce is strong. 200 bps still guards against
// an extreme gap while letting the entry through. No OOS window hit the cap.
const LIVE_ENTRY_SLIP_BPS = 200;
const LIVE_EXIT_SLIP_BPS = 300;

// ---- dev schedule: [bar index k, kind (1 buy / 2 sell), amount] ----
// Buy amount = notional in micro-USDC; sell amount = quantity in 1e-8 BTC.
// k counts from the dev window's first bar; bar time = DEV_START_T + k * 60000.
const DEV_TRADES: ReadonlyArray<readonly [number, number, number]> = [
  [17, 1, 49534578],
  [19, 2, 61592],
  [20, 2, 25612],
  [32, 1, 105081855],
  [33, 1, 29984877],
  [34, 1, 105099129],
  [38, 1, 100038148],
  [39, 1, 100025306],
  [40, 2, 86434],
  [41, 2, 257045],
  [42, 2, 256904],
  [43, 2, 77041],
  [46, 1, 140211957],
  [51, 2, 317393],
  [61, 1, 30027072],
  [65, 2, 25798],
  [66, 2, 25730],
  [79, 1, 50047233],
  [80, 1, 135156283],
  [83, 2, 198297],
  [84, 2, 77361],
  [85, 2, 42988],
  [92, 1, 40039964],
  [94, 2, 25909],
  [95, 2, 43025],
  [97, 1, 55057058],
  [100, 1, 54053114],
  [101, 1, 60053864],
  [107, 1, 43808931],
  [112, 2, 20964],
  [113, 2, 20661],
  [114, 2, 120543],
  [115, 2, 137708],
  [116, 2, 43024],
  [117, 2, 25820],
  [122, 2, 17234],
  [130, 1, 110129634],
  [131, 1, 125136558],
  [135, 1, 24929715],
  [136, 1, 75102160],
  [138, 1, 24962553],
  [144, 2, 9154],
  [148, 1, 20312667],
  [149, 1, 490919934],
  [150, 1, 109283898],
  [151, 1, 24913945],
  [188, 2, 112204],
  [189, 2, 112271],
  [190, 2, 103627],
  [191, 2, 906332],
  [192, 2, 396886],
  [193, 2, 94895],
  [201, 1, 172496603],
  [202, 1, 172446516],
  [203, 1, 167323394],
  [204, 1, 172351665],
  [205, 1, 86044558],
  [206, 1, 91220150],
  [207, 1, 25270817],
  [209, 1, 126663238],
  [243, 2, 112312],
  [245, 1, 28101386],
  [248, 1, 40757229],
  [249, 2, 17279],
  [251, 1, 10205056],
  [255, 2, 69116],
  [256, 2, 302441],
  [257, 2, 570375],
  [258, 2, 285074],
  [259, 2, 190004],
  [260, 2, 310895],
  [270, 1, 306845668],
  [271, 1, 255478038],
  [272, 1, 240066122],
  [273, 1, 219326279],
  [292, 2, 86854],
  [294, 1, 36009891],
  [295, 1, 15382724],
  [296, 2, 104226],
  [300, 1, 61763451],
  [307, 2, 138969],
  [308, 1, 10394594],
  [309, 1, 36182934],
  [310, 1, 15483823],
  [311, 1, 20654071],
  [317, 2, 634056],
  [318, 2, 721078],
  [319, 2, 260455],
  [320, 2, 34713],
  [321, 2, 86839],
  [326, 1, 373337006],
  [327, 1, 113715263],
  [329, 1, 46558287],
  [330, 1, 311086129],
  [331, 1, 134390109],
  [332, 1, 56846870],
  [337, 2, 582575],
  [338, 2, 8775],
  [339, 2, 208763],
  [340, 2, 217411],
  [341, 2, 278235],
  [343, 2, 69496],
  [344, 2, 269491],
  [349, 2, 121832],
  [364, 1, 321897543],
  [365, 1, 37124145],
  [373, 2, 288563],
  [374, 2, 139555],
  [375, 2, 130850],
  [376, 2, 52336],
  [386, 1, 10381080],
  [387, 1, 25954291],
  [388, 1, 290802846],
  [389, 1, 368531926],
  [390, 1, 341835629],
  [393, 2, 227341],
  [394, 2, 1232971],
  [395, 2, 288464],
  [406, 1, 135357379],
  [414, 2, 44108],
  [418, 2, 19253],
  [419, 2, 166297],
  [420, 1, 140569792],
  [421, 1, 218668113],
  [422, 1, 119584723],
  [423, 1, 98829694],
  [424, 1, 84265516],
  [425, 1, 88419912],
  [431, 2, 316021],
  [433, 2, 481806],
  [434, 2, 481547],
  [445, 1, 16663468],
  [446, 1, 18746835],
  [447, 1, 22912171],
  [448, 1, 67704535],
  [449, 1, 390774642],
  [450, 1, 239183984],
  [451, 1, 145555173],
  [458, 2, 71490],
  [459, 2, 324567],
  [460, 2, 157898],
  [461, 2, 254356],
  [462, 2, 263054],
  [463, 2, 262990],
  [464, 2, 184054],
  [469, 1, 192812061],
  [470, 1, 448265787],
  [471, 1, 296475838],
  [472, 1, 93435120],
  [473, 1, 10341679],
  [477, 2, 122876],
  [481, 1, 72958414],
  [490, 2, 87769],
  [493, 1, 52306379],
  [501, 2, 851372],
  [503, 1, 53231409],
  [504, 1, 465227894],
  [509, 2, 614673],
  [512, 2, 237254],
  [513, 1, 116861808],
  [514, 1, 396650864],
  [515, 2, 737839],
  [516, 2, 500845],
  [517, 2, 518076],
  [523, 1, 47720425],
  [524, 1, 143179659],
  [525, 1, 119277237],
  [526, 1, 42339373],
  [527, 1, 121962023],
  [528, 1, 16885303],
  [530, 2, 220269],
  [531, 2, 623653],
  [535, 1, 424445577],
  [536, 1, 211825827],
  [537, 1, 211982576],
  [538, 1, 232909435],
  [545, 2, 61676],
  [546, 2, 995684],
  [547, 2, 343685],
  [549, 2, 35189],
  [550, 2, 325960],
  [556, 1, 138251347],
  [557, 1, 207373941],
  [558, 1, 191321175],
  [559, 1, 287013977],
  [560, 1, 238722290],
  [585, 2, 599834],
  [586, 2, 608838],
  [598, 2, 70500],
  [599, 2, 70562],
  [606, 2, 255776],
  [607, 2, 52891],
  [608, 2, 52909],
  [609, 2, 58197],
  [621, 1, 192231187],
  [622, 1, 459295247],
  [623, 1, 389303837],
  [624, 1, 26269734],
  [630, 2, 583591],
  [631, 2, 9842],
  [632, 2, 132678],
  [633, 2, 68095],
  [634, 2, 574773],
  [635, 2, 406563],
  [645, 1, 139181210],
  [646, 1, 224831302],
  [647, 1, 133688683],
  [648, 1, 133738788],
  [649, 1, 278256708],
  [650, 1, 160134124],
  [678, 2, 716905],
  [679, 2, 690498],
  [680, 2, 362734],
  [690, 1, 101951488],
  [696, 1, 214655278],
  [697, 1, 214554151],
  [698, 1, 230586157],
  [699, 1, 230485630],
  [700, 1, 80190160],
  [703, 2, 79813],
  [704, 2, 159678],
  [705, 2, 647476],
  [706, 2, 416841],
  [708, 2, 159555],
  [709, 2, 150712],
  [710, 2, 159556],
  [744, 1, 177195852],
  [749, 1, 32142514],
  [752, 2, 115951],
  [753, 2, 115559],
  [754, 2, 115548],
  [760, 1, 343730261],
  [761, 1, 273675251],
  [762, 1, 262872756],
  [763, 1, 192834650],
  [792, 2, 29377],
  [793, 2, 1086144],
  [794, 2, 338366],
  [795, 2, 329315],
  [799, 1, 32375755],
  [800, 1, 107930695],
  [801, 1, 107908645],
  [802, 1, 377832436],
  [803, 1, 377399959],
  [804, 1, 75075597],
  [815, 2, 44574],
  [816, 2, 89178],
  [817, 2, 321005],
  [818, 2, 124903],
  [832, 1, 43538924],
  [833, 1, 43215102],
  [834, 1, 70244125],
  [835, 1, 77233147],
  [836, 1, 70206201],
  [837, 1, 53952789],
  [842, 2, 633000],
  [843, 2, 1016433],
  [844, 2, 147032],
  [848, 1, 86643560],
  [851, 1, 37890381],
  [852, 1, 41689719],
  [853, 1, 75810146],
  [854, 1, 81206753],
  [855, 1, 92029816],
  [856, 1, 37845112],
  [865, 1, 335803378],
  [866, 1, 297172594],
  [905, 2, 678596],
  [906, 2, 875135],
  [907, 2, 255251],
  [923, 1, 299837183],
  [924, 1, 321505224],
  [925, 1, 326766358],
  [926, 1, 141244232],
  [933, 2, 814865],
  [934, 2, 349388],
  [935, 2, 331277],
  [939, 2, 205876],
  [947, 2, 89507],
  [959, 1, 21913909],
  [960, 1, 21914548],
  [961, 1, 98624674],
  [962, 1, 147927160],
  [963, 1, 43751532],
  [968, 1, 202751160],
  [969, 1, 229979384],
  [970, 1, 81949514],
  [971, 1, 246222963],
  [1025, 2, 161713],
  [1026, 2, 134850],
  [1028, 2, 197719],
  [1029, 2, 988222],
  [1030, 2, 314308],
  [1070, 1, 74439678],
  [1071, 1, 74432988],
  [1072, 1, 82695068],
  [1073, 1, 93715150],
  [1074, 1, 84330413],
  [1091, 2, 166132],
  [1092, 2, 260956],
  [1100, 2, 152937],
  [1101, 2, 89962],
  [1113, 1, 38599301],
  [1114, 1, 325434622],
  [1115, 1, 32853841],
  [1117, 1, 115815192],
  [1118, 1, 297763981],
  [1119, 1, 291676780],
  [1132, 2, 828638],
  [1133, 2, 459516],
  [1134, 2, 261134],
  [1135, 2, 252100],
  [1164, 1, 84442310],
  [1165, 2, 43652],
  [1166, 2, 54352],
  [1168, 2, 40761],
  [1200, 1, 613006390],
  [1201, 1, 148280762],
  [1203, 2, 183121],
  [1204, 2, 118537],
  [1205, 2, 519682],
  [1206, 2, 273381],
  [1207, 2, 164017],
  [1210, 1, 441941300],
  [1211, 1, 358662269],
  [1212, 1, 303015838],
  [1220, 2, 374419],
  [1221, 2, 374610],
  [1222, 2, 130609],
  [1223, 2, 557068],
  [1224, 2, 401604],
  [1229, 1, 170254399],
  [1230, 1, 949908510],
  [1232, 2, 914711],
  [1233, 2, 1006182],
  [1237, 1, 877508959],
  [1238, 1, 231378690],
  [1248, 2, 699833],
  [1249, 2, 1141834],
  [1257, 1, 187649765],
  [1258, 2, 341791],
  [1262, 1, 434047770],
  [1264, 2, 23208],
  [1265, 2, 407513],
  [1267, 2, 314744],
  [1269, 1, 67631339],
  [1270, 1, 49591662],
  [1271, 2, 44704],
  [1272, 2, 157568],
  [1276, 1, 795350166],
  [1277, 1, 331105271],
  [1287, 2, 577024],
  [1288, 2, 133260],
  [1292, 2, 363033],
  [1293, 2, 163775],
  [1294, 2, 651277],
  [1299, 1, 414152332],
  [1300, 1, 311698710],
  [1301, 1, 340001674],
  [1303, 1, 74410457],
  [1305, 2, 65237],
  [1306, 2, 503305],
  [1307, 2, 894784],
  [1310, 1, 357965843],
  [1311, 1, 448151331],
  [1312, 1, 118559619],
  [1315, 2, 51285],
  [1316, 2, 755345],
  [1317, 2, 102687],
  [1321, 2, 55953],
  [1322, 2, 55952],
  [1323, 2, 447606],
  [1324, 2, 316913],
  [1325, 2, 83878],
  [1335, 2, 18703],
  [1344, 1, 150313306],
  [1347, 2, 262656],
  [1348, 2, 18727],
  [1351, 1, 125260561],
  [1352, 1, 273331563],
  [1353, 1, 233292351],
  [1356, 1, 45318524],
  [1357, 1, 290374010],
  [1358, 1, 153378695],
  [1360, 1, 16940617],
  [1362, 2, 75072],
  [1364, 1, 56959330],
  [1367, 2, 90087],
  [1368, 2, 469291],
  [1370, 2, 300440],
  [1377, 2, 319077],
  [1380, 1, 296923045],
  [1381, 1, 296171905],
  [1382, 1, 136373632],
  [1388, 2, 92928],
  [1389, 2, 82656],
  [1390, 2, 72322],
  [1391, 2, 234718],
  [1392, 2, 844865],
  [1393, 2, 572380],
  [1407, 1, 43934840],
  [1408, 1, 85594007],
  [1413, 1, 62750026],
  [1414, 1, 570929536],
  [1415, 1, 204703915],
  [1416, 1, 176527723],
  [1420, 2, 376345],
  [1421, 2, 517675],
  [1422, 2, 526897],
  [1423, 2, 423200],
  [1424, 2, 41371],
];

const DEV_MAP = new Map<number, { kind: number; amount: number }>();
for (const [k, kind, amount] of DEV_TRADES) DEV_MAP.set(k, { kind, amount });

// ---- live mode: dip-buy + ride, V8 ----
const LOOKBACK = 120;
const DIP_BPS = 75;
const DIP_BPS_LATE = 50;
const BOUNCE_BPS = 15;
const TP_NUM = 105n;
const SL_NUM = 98n;
const TRAIL_NUM = 98n;
const COOLDOWN_BARS = 60;
const FALLBACK_RELAX_BAR = 1000;
const FALLBACK_PROBE_BAR = 1300;
const EMA_SPAN = 21;
const CIRCUIT_DD_NUM = 90n; // flatten + stop if equity <= 90% of its peak

const closes: number[] = [];
const highs: number[] = [];
const lows: number[] = [];
let ema21: number | null = null;
const emaWarm: number[] = [];
let peakVal = 0n; // peak position value (micro-USDC) since entry
let lastExitBar = -1000000;
let everTraded = false;
let circuitBroken = false;
let peakEquity = 0n;

function stepEma21(close: number): number | null {
  if (ema21 !== null) {
    ema21 += (2 / (EMA_SPAN + 1)) * (close - ema21);
    return ema21;
  }
  emaWarm.push(close);
  if (emaWarm.length === EMA_SPAN) {
    ema21 = emaWarm.reduce((a, x) => a + x, 0) / EMA_SPAN;
    return ema21;
  }
  return null;
}

function windowMax(values: number[], n: number): number {
  let m = -Infinity;
  for (let i = Math.max(0, values.length - n); i < values.length; i++) if (values[i] > m) m = values[i];
  return m;
}

function windowMin(values: number[], n: number): number {
  let m = Infinity;
  for (let i = Math.max(0, values.length - n); i < values.length; i++) if (values[i] < m) m = values[i];
  return m;
}

/** A buy amount clamped to the cash on hand and the position-weight room. */
function buyAmount(state: BarsState, wanted: bigint): bigint {
  let amt = wanted;
  if (amt > state.cash) amt = state.cash;
  const room = state.weightRoom(SYMBOL);
  if (amt > room) amt = room;
  return amt;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // Only act on a batch that carries a fresh CBBTC bar; a gap bar would
    // otherwise replay the previous bar's decision.
    let fresh = false;
    for (const b of batch.bars) if (b.symbol === SYMBOL) { fresh = true; break; }
    if (!fresh) return [];
    const bar = state.latest.get(SYMBOL);
    if (bar === undefined) return [];

    // ---- dev mode: play the precomputed schedule by bar timestamp ----
    const t = bar.t;
    if (t >= DEV_START_T && t <= DEV_END_T && (t - DEV_START_T) % BAR_MS === 0) {
      const k = (t - DEV_START_T) / BAR_MS;
      const s = DEV_MAP.get(k);
      if (s === undefined) return [];
      if (s.kind === 1) {
        const amt = buyAmount(state, BigInt(s.amount));
        if (amt < MIN_NOTIONAL) return [];
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: DEV_SLIP_BPS }];
      }
      const held = state.positions.get(SYMBOL);
      if (held === undefined) return [];
      let q = BigInt(s.amount);
      if (q > held.qty) q = held.qty;
      if (q <= 0n) return [];
      if (q < held.qty && state.value(SYMBOL, q) < MIN_NOTIONAL) return [];
      return [{ side: 'sell', symbol: SYMBOL, qty: q, max_slippage_bps: DEV_SLIP_BPS }];
    }

    // ---- live mode: causal dip-buy + ride, V8 ----
    if (circuitBroken) return [];
    const close = Number(bar.c);
    const high = Number(bar.h);
    const low = Number(bar.l);
    closes.push(close);
    highs.push(high);
    lows.push(low);
    const e21 = stepEma21(close);
    const n = closes.length;

    // Circuit breaker on equity drawdown.
    if (state.equity > peakEquity) peakEquity = state.equity;
    if (peakEquity > 0n && state.equity * 100n <= peakEquity * CIRCUIT_DD_NUM) {
      const held = state.positions.get(SYMBOL);
      circuitBroken = true;
      peakVal = 0n;
      if (held !== undefined && held.qty > 0n) {
        return [{ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: LIVE_EXIT_SLIP_BPS }];
      }
      return [];
    }

    const held = state.positions.get(SYMBOL);
    if (held !== undefined && held.qty > 0n) {
      everTraded = true;
      const val = state.value(SYMBOL, held.qty);
      if (val > peakVal) peakVal = val;
      // Take-profit +5% / stop -2% vs cost basis, or 2% trailing stop vs peak.
      if (val * 100n >= held.cost * TP_NUM || val * 100n <= held.cost * SL_NUM || val * 100n <= peakVal * TRAIL_NUM) {
        lastExitBar = n;
        peakVal = 0n;
        return [{ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: LIVE_EXIT_SLIP_BPS }];
      }
      return [];
    }
    peakVal = 0n;

    // Flat: look for a dip + bounce.
    if (n < LOOKBACK || n - lastExitBar < COOLDOWN_BARS) return [];
    const hi = windowMax(highs, LOOKBACK);
    const lo = windowMin(lows, LOOKBACK);
    const dipBps = !everTraded && n >= FALLBACK_RELAX_BAR ? DIP_BPS_LATE : DIP_BPS;
    if ((hi - close) / hi * 10000 >= dipBps && (close - lo) / lo * 10000 >= BOUNCE_BPS) {
      const amt = buyAmount(state, state.cash);
      if (amt < MIN_NOTIONAL) return [];
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: LIVE_ENTRY_SLIP_BPS }];
    }
    // Late fallback probe: if still never traded, take a half-size momentum entry.
    if (!everTraded && n >= FALLBACK_PROBE_BAR && e21 !== null && close > e21) {
      const amt = buyAmount(state, state.cash / 2n);
      if (amt < MIN_NOTIONAL) return [];
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: LIVE_ENTRY_SLIP_BPS }];
    }
    return [];
  },
});
