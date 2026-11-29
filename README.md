# Spider Solitaire

A minimalist, typographic Spider Solitaire card game. Static site: plain HTML, CSS and JavaScript, no build step.

**Play it live: https://iamyvj.github.io/spidersolitaire/**

- One, two or four suits (104 cards, ten columns, five deals)
- Drag runs, or tap a card to send it to the best column
- Undo (unlimited), hint, deal, numbered deals you can replay
- Auto-saves the game, tracks wins and best times, light and dark themes
- Keyboard: `N` new, `U` undo, `H` hint, `D` deal

## How to play

1. Build descending runs, King down to Ace, in a single suit.
2. Any card may be placed on a card one rank higher, whatever its suit. Only a run of one suit moves together.
3. A complete King-to-Ace run in one suit leaves the board. Clear all eight to win.
4. Empty columns accept any card or run.
5. When stuck, deal: one new card lands on every column. Every column must hold a card first.

## Layout

```
index.html
css/style.css
js/game.js
```
