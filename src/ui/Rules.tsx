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
      'Redeals (each can be turned off in the lobby): a player whose first 4 cards have no points (no J, 9, A or 10) may ask for the cards to be dealt again; a player dealt all four jacks in the first 4 cards gets an automatic redeal; and when trump is revealed, if the bidder’s two opponents were dealt no trump card at all, the hand is thrown in. A thrown-in hand scores nothing, and the same dealer deals again.',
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
  bridge: {
    title: 'Bridge',
    body: [
      '4 players in two partnerships (partners sit across). 52 cards, 13 each. Card order: A K Q J 10 … 2.',
      'The auction: starting with the dealer, each player passes or bids a level (1–7) and a strain (♣ ♦ ♥ ♠ or NT, lowest to highest). A bid of 4♥ promises 6 + 4 = 10 tricks with hearts as trump. Each bid must be higher than the last: a higher level, or the same level in a higher strain.',
      'You may double an opponent’s bid, and redouble an opponent’s double. Both raise the stakes. The auction ends after three passes in a row; four passes and the cards are dealt again.',
      'The side with the last bid plays it: the first of them to name the final strain is the declarer. The player on the declarer’s left leads, then the declarer’s partner lays their cards face up as dummy, and the declarer plays them too.',
      'You must follow suit if you can; otherwise play any card. The highest trump wins, or else the highest card of the suit led. The winner leads next.',
      'Score for a made contract: 20 a trick in ♣/♦, 30 in ♥/♠, at NT 40 for the first and 30 for each after, ×2 doubled, ×4 redoubled. 100 or more is a game: 4♥, 4♠, 3NT, 5♣, 5♦. Bonuses for overtricks, small slam (12 tricks) and grand slam (13).',
      'Going down gives the defenders 50 a trick (100 when vulnerable), more when doubled. Vulnerable sides win and lose more.',
      'Chicago (standard): a set of deals, each scored on its own as in duplicate: game bonus 300 (500 vulnerable), part score 50. Vulnerability: nobody, then the dealer’s side twice, then both, every 4 deals.',
      'Rubber (option): trick points go “below the line” toward a game of 100; a side that has won a game is vulnerable. The first side to win two games takes the rubber: +700, or +500 if the other side has a game. Honours (4 or 5 top trumps in one hand, or 4 aces at NT) score too.',
      'Bots bid a simple natural system: 5-card majors, 1NT = 15–17, 2♣ = strong, weak twos.',
    ],
  },
  rummy500: {
    title: 'Rummy 500',
    body: [
      '2 to 8 players, each for themselves (set the number in the lobby). Two players get 13 cards each, three or more get 7. With five or more players, two decks are shuffled together, so there are two of every card.',
      'One card starts the discard pile, the rest are the stock. The discard pile is spread out so every card in it can be seen.',
      'On your turn, first take a card: the top of the stock, the newest card of the discard pile, or any older card of the pile — but then you take every card after it too (to its right), and you must use that older card in a meld or lay-off this same turn.',
      'Then put down as many melds as you like: a set is 3 or more cards of one rank (up to 4 with one deck; with two decks it can include the same card twice); a run is 3 or more cards in a row of one suit. Every meld goes in the “Melds on the table” area, in its owner’s row. The ace is high (Q-K-A) or low (A-2-3), never both (no K-A-2).',
      'You may also lay off cards on any meld on the table, yours or anyone’s, to extend it. The cards you lay off score for you.',
      'End your turn by discarding one card. You can’t throw back the single card you just took from the pile.',
      'The hand ends when someone has no cards left (going out; by default you may go out by melding everything, or the option makes you keep a card to discard), or when the stock runs out: then you may only take from the pile if you use the card, otherwise end the hand.',
      'Scoring: every card you put on the table scores for you, every card left in your hand counts against you. 2–9 score their number (a 7 is 7; or 5 each with the lobby option), 10 J Q K are 10, an ace is 15 (only 1 when played low in A-2-3; always 15 in your hand).',
      'The first player to reach 500 (adjustable) wins; if several do in the same hand, the highest score wins.',
    ],
  },
  holdem: {
    title: 'Texas Hold’em',
    body: [
      '2 to 8 players, no-limit, with play chips (no real money). Everyone starts with the same stack; the last player with chips wins. The blinds double every few hands (adjustable) so the game finishes.',
      'Each hand, the two players after the dealer button post the small and big blind. Everyone gets two cards only they can see.',
      'Betting goes round to the left: fold (give up the hand), check (when there is nothing to pay), call (match the bet), or raise (a raise is at least as big as the last one; you can always go all in).',
      'Then three cards are dealt face up in the middle (the flop), then one more (the turn), then a last one (the river), with a round of betting after each.',
      'If everyone else folds, the last player in wins the pot without showing. Otherwise the remaining players show their cards, and the best five-card hand made from their two cards and the five on the board wins.',
      'Hands, best first: straight flush, four of a kind, full house, flush, straight (A-2-3-4-5 counts, with the 5 high), three of a kind, two pair, pair, high card. Equal hands split the pot.',
      'A player who goes all in can only win as much from each other player as they put in themselves; the rest makes a side pot between the others.',
      'With two players left, the dealer posts the small blind and acts first before the flop.',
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
