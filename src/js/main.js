// main.js
// Bucle, teclado y pantallas. Usa createGame/update/draw (globals).

const canvas = document.getElementById( 'game' );
const ctx = canvas.getContext( '2d' );
const overlay = document.getElementById( 'overlay' );
const actionBtn = document.getElementById( 'action-btn' );

// Simulacion a paso fijo de 60 Hz.
const STEP_MS = 1000 / 60;
const MAX_FRAME_MS = 250;

let game = createGame();
let lastTime = performance.now();
let accumulator = 0;

const KEY_DIR = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

document.addEventListener( 'keydown', ( e ) => {
  const dir = KEY_DIR[ e.key ];
  if ( !dir ) return;
  e.preventDefault();
  if ( game.state === 'playing' ) game.pacman.nextDir = dir;
} );

function showOverlay( title, cls, btnLabel ) {
  overlay.innerHTML =
    '<h1' + ( cls ? ' class="' + cls + '"' : '' ) + '>' + title + '</h1>' +
    '<button id="action-btn">' + btnLabel + '</button>';
  overlay.classList.add( 'show' );
  document.getElementById( 'action-btn' ).addEventListener( 'click', startGame );
}

function startGame() {
  game = createGame();
  game.state = 'playing';
  accumulator = 0;
  lastTime = performance.now();
  overlay.classList.remove( 'show' );
}

if ( actionBtn ) actionBtn.addEventListener( 'click', startGame );

function loop( now ) {
  const delta = Math.max( 0, Math.min( now - lastTime, MAX_FRAME_MS ) );
  lastTime = now;

  if ( game.state === 'playing' ) {
    // Tope tambien al acumulado para no ejecutar mas de 15 updates de golpe.
    accumulator = Math.min( accumulator + delta, MAX_FRAME_MS );
    while ( accumulator >= STEP_MS ) {
      update( game );
      accumulator -= STEP_MS;
      if ( game.state !== 'playing' ) {
        accumulator = 0;
        break;
      }
    }
    if ( game.state === 'won' ) showOverlay( 'GANASTE', 'win', 'Reiniciar' );
    else if ( game.state === 'lost' ) showOverlay( 'PERDISTE', 'lose', 'Reiniciar' );
  } else {
    accumulator = 0;
  }

  draw( ctx, game, game.ticks );
  requestAnimationFrame( loop );
}

requestAnimationFrame( loop );
