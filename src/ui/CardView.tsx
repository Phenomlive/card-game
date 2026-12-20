import { Card, SUIT_SYMBOL, isRed, rankLabel, rankOf, suitOf } from '../core/cards';

interface Props {
  card?: Card;
  back?: boolean;
  small?: boolean;
  playable?: boolean;
  dim?: boolean;
  selected?: boolean;
  highlight?: boolean;
  /** Mark the card as a trump. */
  trump?: boolean;
  onClick?: () => void;
  style?: React.CSSProperties;
}

export function CardView({ card, back, small, playable, dim, selected, highlight, trump, onClick, style }: Props) {
  const cls = ['card', small && 'small', back && 'back', playable && 'playable', dim && 'dim', selected && 'selected', highlight && 'highlight', trump && 'trump', card && isRed(card) && 'red']
    .filter(Boolean)
    .join(' ');
  if (back || !card)
    return <div className={cls} style={style} />;
  const r = rankLabel(rankOf(card));
  const s = SUIT_SYMBOL[suitOf(card)];
  return (
    <div className={cls} style={style} onClick={onClick} role={onClick ? 'button' : undefined} aria-label={`${r} of ${s}${trump ? ' (trump)' : ''}`} title={trump ? 'Trump' : undefined}>
      <span className="corner tl">
        {r}
        <br />
        {s}
      </span>
      <span className="pip">{s}</span>
      <span className="corner br">
        {r}
        <br />
        {s}
      </span>
    </div>
  );
}
