import { Fragment } from 'react';

const SUIT_RE = /([♠♥♦♣])/;
const RED = new Set(['♥', '♦']);

/** Text with its suit symbols coloured like the cards (♥ ♦ red, ♠ ♣ black). */
export function SuitText({ text }: { text: string }) {
  const parts = text.split(SUIT_RE);
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className={'suit-sym ' + (RED.has(p) ? 'suit-red' : 'suit-black')}>
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}
