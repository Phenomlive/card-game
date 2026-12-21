import { GameId } from '../core/types';
import { Modal } from './Modal';
import { SuitText } from './SuitText';

const RULES: Record<GameId, { title: string; body: string[] }> = {
  callbridge: {
    title: 'Call Bridge',
    body: [
      '4 players, 52 cards, 13 each. Spades are always trump. Card order: A K Q J 10 … 2.',
      'After the deal, any suit a player has no cards in is announced to the table (e.g. “♥ off”). This can be turned off in the options.',
      'Each player then calls how many tricks they expect to win (from the minimum call up to 13).',
      'You must follow the led suit. If you cannot, you must play a spade if you have one (can be turned off). The highest spade wins, otherwise the highest card of the led suit.',
      'Scoring: make your call → +call. Each extra trick adds +0.1 (optional). Fail → −call.',
      'Overtrick penalty (optional): taking call + N or more tricks counts as a failure (−call).',
      'Making a call of 8 or more can win the game instantly (optional).',
      'The game lasts a set number of hands, or until someone reaches the target score.',
    ],
  },
  twentynine: {
    title: '29',
    body: [
      '4 players in two partnerships (partners sit across). 32 cards: 7 to A in each suit.',
      'Card order: J (3 pts) > 9 (2) > A (1) > 10 (1) > K > Q > 8 > 7. Total 28 card points.',
      'Four cards each are dealt, then bidding: each player in turn bids higher (minimum 16, maximum 28) or passes. Once passed you are out. If everyone passes, the cards are redealt.',
      'The highest bidder secretly chooses the trump suit (or a special contract), then four more cards are dealt.',
      'Seventh card (optional): the trump suit is the suit of the bidder’s 7th card, so it is only known once the last 4 cards are dealt.',
      'No Trump (optional): no trump suit — the highest card of the led suit wins.',
      'Reverse (optional): no trump suit and, once revealed, the order is reversed — 7 > 8 > Q > K > 10 > A > 9 > J. Card points stay the same (J is still 3).',
      'The contract stays secret, whichever it is: a trump suit, No Trump or Reverse. Until it is revealed, tricks are played in the normal order with no trump.',
      'You must follow suit. If you cannot, you may call for trump, which reveals the contract to everyone. After calling, you must play a trump if you have one (with No Trump or Reverse there is none, so play any card). Trumps only beat other suits, and Reverse only flips the order, once revealed.',
      'Option: “Calling for trump is optional” — when void you may just discard any card. When off, a void player must call for trump.',
      'Double / Redouble (optional): after the contract is set, and while everyone still holds only their first 4 cards, opponents may double (×2), then the bidder may redouble (×4). The other 4 cards are dealt after that.',
      'Pair (optional): once trump is revealed and your side has won a trick, holding the K and Q of trump you may show the pair. The bid target moves 4 in your side’s favour (never below 16 or above 28).',
      'Single hand (optional): after all 8 cards are dealt, a player may declare they will win all 8 tricks alone with no trump while their partner sits out.',
      'Scoring: the bidding side gets +1 game point if their card points reach the target, otherwise −1 (×2/×4 if doubled). First side to +6 wins; a side at −6 loses (configurable).',
    ],
  },
  hearts: {
    title: 'Hearts',
    body: [
      '4 players, 52 cards, 13 each. No trump. Avoid points: each heart is 1 point, the Queen of spades is 13.',
      'Before each hand, pass 3 cards: left, then right, then across, then no pass (repeating).',
      'Option (on by default): the Q♠ may only be passed together with another spade. If you have no other spade, you must keep the Q♠.',
      'The 2 of clubs leads the first trick. No points may be played on the first trick unless you have nothing else.',
      'Hearts cannot be led until a heart has been played (hearts are “broken”), unless you only have hearts.',
      'The Queen of spades cannot be thrown on another suit until hearts are broken, unless you have nothing else (lobby option, on by default). You can always play it to follow spades.',
      'Shooting the moon: take all hearts and the Queen of spades, and everyone else gets 26 instead.',
      'Optional: the Jack of diamonds counts −10.',
      'The game ends when someone reaches the target score (100). The lowest score wins.',
    ],
  },
};

export function Rules({ game, onClose }: { game: GameId; onClose: () => void }) {
  const r = RULES[game];
  return (
    <Modal title={`Rules — ${r.title}`} onClose={onClose}>
      <ul className="rules">
        {r.body.map((l, i) => (
          <li key={i}>
            <SuitText text={l} />
          </li>
        ))}
      </ul>
    </Modal>
  );
}
