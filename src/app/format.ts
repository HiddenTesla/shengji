// ============================================================
// App 层展示用的纯函数（从 App.tsx 拆出）
// ============================================================

import { BidStrength, type Declaration } from "../core/bidding.ts";
import { type Card, Rank, SUIT_SYMBOL, Suit } from "../core/types.ts";
import { DEFENDING_SCORE_STOPS } from "./constants.ts";

export function defendingScoreColor(points: number): string {
  const first = DEFENDING_SCORE_STOPS[0];
  const last = DEFENDING_SCORE_STOPS[DEFENDING_SCORE_STOPS.length - 1];
  if (points <= first.at) return `rgb(${first.rgb.join(", ")})`;
  if (points >= last.at) return `rgb(${last.rgb.join(", ")})`;
  for (let i = 1; i < DEFENDING_SCORE_STOPS.length; i++) {
    const hi = DEFENDING_SCORE_STOPS[i];
    const lo = DEFENDING_SCORE_STOPS[i - 1];
    if (points <= hi.at) {
      const t = (points - lo.at) / (hi.at - lo.at);
      const rgb = lo.rgb.map((v, k) => Math.round(v + (hi.rgb[k] - v) * t));
      return `rgb(${rgb.join(", ")})`;
    }
  }
  return `rgb(${last.rgb.join(", ")})`;
}

/** 亮主显示的「花色」：无主时注明是用大王还是小王报的 */
export function trumpOfDeclaration(decl: Declaration): string {
  if (decl.suit !== null) return SUIT_SYMBOL[decl.suit];
  return decl.strength === BidStrength.BigJokerPair
    ? "无主（大王）"
    : "无主（小王）";
}

/** 翻底定主的「花色」：翻到王时同样注明大小王 */
export function trumpOfBottomFlip(suit: Suit | null, decisiveCard: Card | null): string {
  if (suit !== null) return SUIT_SYMBOL[suit];
  if (decisiveCard && decisiveCard.suit === Suit.Joker) {
    return decisiveCard.rank === Rank.BigJoker ? "无主（大王）" : "无主（小王）";
  }
  return "无主";
}
