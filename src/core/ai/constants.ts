// ============================================================
// AI 评分常量（集中调参）
// ============================================================
import { Suit } from "../types.ts";

export const TRICK_WIN_VALUE = 1000;

/**
 * 「安全 10 分牌」领出加成。
 *
 * 适用于副牌里的 K 和 10（且不是级牌）。只要两名对手都没有比它更大的同门牌，
 * 它就是安全的：领它可以稳收 10 分，同时把更大的控制牌留在手里。
 *
 * 这自然覆盖了两种情形：
 *   - A 已走掉 / 在底里，K 成为该门最高牌；
 *   - A、K、Q、J 都已走掉 / 在底里，J 成为新的 A，10 成为新的 K。
 *
 * 另外要求没有「该门缺门且手里有主牌」的对手，否则可能被毙。
 * 加成只在真的赢下本墩时兑现（见 utility）。
 *
 * 60 足以压过单张墩内最多约 40 分的分差，但远小于赢 / 输墩的 ±1000，
 * 因此只会改变「都能赢时先出哪张」的排序，不会去抢赢不了的墩。
 */
export const SAFE_POINT_LEAD_BONUS = 60;

/**
 * 领出副牌 A 的评级加成（用户规则，2026-11）。
 *
 * 副牌 A 是该门最大的单张，但它真正的价值在「收一墩」：
 *   ① **该门只剩这张 A**：这门往后任何一墩都会把 A 带出去（别人一领就得跟），
 *      现在领出就能稳收一墩；只有对手断门带主、能用小主牌毙掉时不加。
 *   ② **A + 一对大牌（通常是 A KK）一起甩**：A 与对子在该门都最大，
 *      合起来甩时「有这门的对手必须跟这门、不能毙」，拆成 A 和 XX 两张两张打，
 *      反而多给了一次被毙的机会。
 *   ③ **只剩 A + 一张小牌，而别人手里有该门的对子**：对子一领，
 *      这门的牌不够跟就只能整门出完 —— A 必然被一起带走，不打就浪费了。
 */
export const ACE_LAST_CARD_BONUS = 80;

export const ACE_PAIR_THROW_BONUS = 100;

export const ACE_DOOMED_BONUS = 70;

/**
 * 「敢不敢领出会被对手大出的副牌对子」的评级加成（用户规则，2026-11）。
 *
 * 单墩搜索只看眼前：领一对副牌被对手压掉就是白送一墩（相对 −2000），
 * 所以 AI 一向不敢这样打。但实战里下面三种「弃对子」是有价值的：
 *   ① **以小对子钓对手的大对子**（K 对 900；对 A 见 `ACE_PAIR_BAIT_BONUS`，
 *      它要求本墩送分 ≤ 15 才生效）：换掉对手的控制牌，以后己方的牌才能收分；
 *   ② **对手接过牌权后没有强势副牌可打**（没有 AKK 之类的「A + 对子」组合、
 *      也没有拖拉机；单张 A、一对 A 不算强势）：送出去的这一墩换不到代价；
 *   ③ **手里有两对以上**：先送掉一对无分的，逼出对手唯一更大的对子，
 *      另一对有分的对子就变成该门最大（例：881010 对 QQ 先出 88）。
 * 只对副牌生效（主牌对子是吊主，另有规则）。
 * 「此墩将失分至少 20 分」（送出去的是 10 对 / K 对）要降权。
 */
export const PAIR_LURE_KING_BONUS = 900;

export const PAIR_WEAK_OPPONENT_BONUS = 1200;

export const PAIR_KEEP_POINT_PAIR_BONUS = 900;

export const PAIR_SACRIFICE_POINT_PENALTY = 800;

/** 上述加成合计上限：不超过两个赢墩的价值 */
export const PAIR_SACRIFICE_MAX_BONUS = 2 * TRICK_WIN_VALUE;

export const SIDE_SUITS: readonly Suit[] = [Suit.Spade, Suit.Heart, Suit.Club, Suit.Diamond];

/**
 * 拆大对子（AA / KK）的惩罚。
 *
 * 领单张时，如果这张牌属于手里的大对子，而它本身并不能保证大出
 * （同门还有对手更大的牌、或对手断门带主），拆开打通常是净亏：
 * 整对打出去对手必须用「同型对子」才压得过，拆成单牌反而一张张喂给对手。
 * 只有当单牌本身也稳赢（一张张打都能已方大出）时才值得拆 —— 那样能赢两墩。
 * 主牌的大对子（吊主）同样适用。
 */
export const SPLIT_BIG_PAIR_PENALTY = 200;

/**
 * 钓主（ruff bait）评价：
 * 主动领出对手可毙的副牌组合，用少量送分换取对手主牌的消耗。
 * 每钓出 1 张主牌按 1 墩估值；但组合本身每张主牌最多允许送 5 分，
 * 超过则不值得（如一对 5 = 10 分 / 2 张主牌，值得；K1010 = 30 分 / 3 张，不值得）。
 */
export const TRUMP_DRAW_VALUE = TRICK_WIN_VALUE;

export const RUFF_BAIT_POINT_PER_TRUMP = 5;

export const RUFF_BAIT_MAX_BONUS = 2 * TRICK_WIN_VALUE;

export const RUFF_BAIT_OVER_POINT_PENALTY = 2;

export const MAX_THROW_LEAD_CARDS = 5;

export const MAX_THROW_LEAD_CANDIDATES = 20;

/** AK 甩牌把某对手该门仅剩的 2 张全部抓获时，额外加成 */
export const AK_CAPTURE_BONUS = 60;

/** 安全 KK 对子（外面无 AA）的领出加成 */
export const SAFE_PAIR_LEAD_BONUS = 60;

/** 对手的 AA 是其该门唯一对子时，拆 KK 领单张 K 的加成 */
export const SPLIT_KING_BONUS = 60;

/** 分牌例外：0 分墩、只有分牌能压、且受益方无法加分时，压牌的惩罚 */
export const PASS_POINT_CARD_PENALTY = 2 * TRICK_WIN_VALUE + 50;

/** 跟单张时拆对子 / 拆拖拉机的结构惩罚 */
export const BREAK_PAIR_PENALTY = 6;

export const BREAK_TRACTOR_PENALTY = 7;

/**
 * 「领出主牌控制牌」惩罚。
 *
 * 单张搜索只看一墩，「用大王稳赢这一墩」的收益被记成完整的 ±TRICK_WIN_VALUE，
 * 于是 AI 会像对待副牌 A 一样，把王当作「安全大牌」领出来抢一墩。
 * 但王能稳收以后的一墩：领出来只是把「以后的一墩」提前兑现，并不真的多赢一墩；
 * 正常玩家几乎不会领出大王，而是先出小主牌吊主。
 *
 * 惩罚扣得比一墩的价值还多，所以除非手里只剩这几张牌，AI 不会领出大王 / 小王。
 * 小主牌、级牌、普通主牌都不受影响，「吊主」和副牌的「安全大牌」领出照旧。
 * 只在领出单张时计入，跟牌不受影响。
 */
export const LEAD_BIG_JOKER_PENALTY = 2600;

export const LEAD_SMALL_JOKER_PENALTY = 2200;

/**
 * 「靠自家的王接自己的主分牌」惩罚。
 *
 * 副牌有「已方确定大牌 → 领出该门分牌」的技巧（见 `safePointLeadBonus`），
 * 但这条技巧**不能套用到主牌**。单张搜索只看一墩，只要结果是我们这边最大
 * 就按 +TRICK_WIN_VALUE 记，于是 AI 会为了多收 5 / 10 分而领出主 5 / 主 10 / 主 K，
 * 让对家的大王 / 小王把这一墩接走。
 * 实战里几乎不会这样打：王是控制牌，要留着抢有分的墩；吊主应该领小主牌，
 * 而不是用一张主分牌把对家的王钓出来。
 *
 * 只在下面三条同时成立时计入：
 *   1. 领出的这一手是主牌、且本身是分牌（5 / 10 / K，级牌除外——级牌是控制牌）；
 *   2. 本墩由本方赢下，且赢的那手牌里有王（= 对家垫了王）；
 *   3. 本墩分值不高（否则用王收分是划算的）。
 */
export const LEAD_TRUMP_POINT_MAX_TRICK_POINTS = 20;

/**
 * 「空甩一对 A」惩罚。
 *
 * 副牌的一对 A 必然管住这一墩，但它真正的价值在**收分**：
 * 只有能收够 20 分（一对 K / 一对 10 被抓住，或对家能加分 + 对手被迫垫分）
 * 才值得打掉这对控制牌。
 * 若对手根本没有大对子 —— 或者除了 K / 10 之外还有别的对子可以顶替 ——
 * 这一对 A 只能逼出很少的分，就不该轻易打出去（控制牌换一墩小分不划算）。
 */
export const ACE_PAIR_NO_POINT_PENALTY = 200;

/** 一对 A 至少要能收到这么多分，才值得打出去（一对 K / 对 10 = 20 分） */
export const ACE_PAIR_MIN_WORTH_POINTS = 20;

/** 用大主去管一个暂时 0 分的墩：控制牌换一墩无分，评分要降 */
export const BIG_TRUMP_EMPTY_TRICK_PENALTY = 2600;

/** 出了分牌，却要逼对家用大主来保这墩：等于拿对家的控制牌换这点分 */
export const POINT_FEED_BIG_TRUMP_PENALTY = 800;

/**
 * 「把门霸白送出去」的降权（单张跟牌用）。
 * 「这一墩是不是真的赢不了」交给搜索里的 ±TRICK_WIN_VALUE 判断：
 * 能赢就赢（100 远小于 1000），只有必须送出去时这 100 分才会影响取舍。
 */
export const GIVE_AWAY_DOOR_BOSS_PENALTY = 100;

/**
 * 「最省盖毙」补牌成本（越小越先拿出来；只用于盖毙时挑主牌）。
 *
 * - 基础：门内次序越小越便宜（最便宜的主牌补齐）；王本来就很贵；
 * - **非级牌的分牌优先打掉**：这墩赢了分还是自己的，拿它垫不会丢分；
 * - **级牌是控制牌**，默认排在普通主牌之后；
 *   级牌本身是 10 / K（10 分）时可以让一点，是 5（只 5 分）时更该留着。
 */
export const LEVEL_TRUMP_HOLD_COST = 8;

export const LEVEL_TRUMP_POINT_RELIEF = 4;

/**
 * 「多留一张王」的保留成本（大小王，同样只用于盖毙时挑主牌）。
 *
 * 王的次序（14 / 15）本来就高于级牌（12 / 13），所以出牌顺序必须是
 * 主 A → 副级牌 → 主级牌 → 小王 → 大王。但级牌身上有 `LEVEL_TRUMP_HOLD_COST (+8)`，
 * 王却一度没有任何附加成本，于是小王（14）被算得比一对副级牌（12 + 8 = 20）还「便宜」，
 * AI 就会拿对小王去毙一墩只有 10~20 分的甩牌（`.examples/AI-误用对小王毙.jsonc`）。
 * 加上这一项后：副级牌 20 < 主级牌 21 < 小王 30 < 大王 31。
 */
export const JOKER_TRUMP_HOLD_COST = 16;

/** 枚举对子子集的上限（超过则保守地按「能毙」处理，不冒 2^n 的险） */
export const RUFF_SELECTION_MAX_UNITS = 12;

/**
 * 「用小对子钓出对手最强主牌对」的领出加成（用户 2026-12 规则）。
 *
 * 领出一对（副牌或主牌）时，如果对手**只能用他们手里最强的那个主牌对子**才能压/毙
 * （本例：对大王；大小王都已打出时降为级牌对），而且这一对本身的分数不超过
 * `TOP_PAIR_BAIT_MAX_POINTS`，那么这个交换是值得的 —— 送出去的分很便宜，
 * 换掉的却是对手仅有的控制牌。
 *
 * 取值 = 两张王的价值（`TRUMP_DRAW_VALUE × 2`），量级与「赢下一墩」（
 * `TRICK_WIN_VALUE = 1000` + 墩分）相当，因此它只会压过那些只能赢 0~20 分的小墩，
 * 不会去抢「必胜的 40 分对子」之类更划算的领出。
 */
export const TOP_TRUMP_PAIR_BAIT_BONUS = 2 * TRUMP_DRAW_VALUE;

/** 触发「小对钓顶对」时，自己这一对最多能送出去的分（本例对♦10 = 20 分） */
export const TOP_PAIR_BAIT_MAX_POINTS = 20;

/**
 * 「领出小主对逼对家打掉最强主对」的惩罚（用户 2026-12 规则）。
 *
 * 单墩搜索只看本墩：领出一对小主牌时，「有对必对」的跟牌规则会逼对家
 * 打掉手里唯一的主对；若那是大主对（对大王 / 对小王 / 级牌对），
 * 本墩靠它收到的分（如对手被挤出的主 K）往往下一墩用一张大王照样能收到，
 * 但搜索看不到下一墩，把「提前兑现的分」误当成净收益
 * （`.examples/AI-调出对家大对子.jsonc`）。
 *
 * 量级与「出了分牌逼对家用大主保墩」（`POINT_FEED_BIG_TRUMP_PENALTY`）
 * 相当：只在该领出与「更便宜的单张领出」之间翻转取舍；当这一对是唯一的
 * 赢墩手段时（其它领出都是负分），不会把它打死。
 */
export const PARTNER_TOP_PAIR_LEAD_PENALTY = 800;

/** 触发上一条惩罚时，本墩按「对手最省跟牌」估算最多能收到的分 */
export const PARTNER_TOP_PAIR_MAX_TRICK_POINTS = 20;

/**
 * 「小对子钓出对手一对 A」的领出加成（用户 2026-12 规则，副牌版）。
 *
 * 用一对（还能被对 A 压过的）副牌对子主动送出去，逼掉对手该门唯一控制对子；
 * 只要这一墩的**送分 ≤ `ACE_PAIR_BAIT_MAX_LOSS`（15 分）**就值得打。
 * 量级与「赢下一墩」相当，不会去抢「必胜 40 分对子」之类的领出。
 */
export const ACE_PAIR_BAIT_BONUS = 2 * TRICK_WIN_VALUE;

/** 「小对钓对 A」时本墩最多能送出的分（含我方被迫跟出的分） */
export const ACE_PAIR_BAIT_MAX_LOSS = 15;

/**
 * 算「送分」时，对手跟出的 K 只按 5 分计：
 * 对 A 走掉之后 K 就是该门最大的牌，对手白扔 K 对他自己也不划算，
 * 不该按 10 分算作我们的损失。
 */
export const OPPONENT_K_LOSS_VALUE = 5;

/**
 * 「对家必然赢下本墩」时自己垫出的每一分额外加成（用户 2026-12 规则）。
 *
 * 对家必然赢下这一墩（见 `ai/sureWin.ts`）时，自己加的每一分都是白收的，
 * 要把「加分」的优先级提高：多送 5 分的候选应压过「少送分但牌力更省」的候选。
 * 搜索里的牌力代价（`cardCost`）会把 K 估得比小牌贵 8~10，刚好抵掉它值 10 分；
 * 30 分/分 足够压过这个差值与「白送门霸」的降权（100），
 * 又远小于赢 / 输墩的 `TRICK_WIN_VALUE`（1000）。
 */
export const SURE_WIN_FEED_POINT_BONUS = 30;