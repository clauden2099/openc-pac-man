// game.js
// Estado y reglas. Depende de globals de maze.js: MAZE, TUNNEL_ROW,
// PACMAN_START, GHOST_STARTS.

const DIRS = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
};
const OPPOSITE = { left: 'right', right: 'left', up: 'down', down: 'up' };

const PACMAN_SPEED = 1 / 12; // 5 celdas/s a 60 ticks/s
const GHOST_SPEED = 1 / 15; // 4 celdas/s a 60 ticks/s
const POWER_PELLET_SCORE = 50;
const POWER_TICKS = 360; // 6 s a 60 Hz
const GHOST_COMBO_SCORES = [ 200, 400, 800, 1600 ];
const RETURN_TILE = { x: 13, y: 14 };
const RETURN_SPEED_FACTOR = 2;
const RETURN_SUBSTEPS = 2; // dos avances de GHOST_SPEED por tick

// Orden de desempate para elegir direccion entre rutas de igual longitud.
const TARGET_TIE_BREAK = [ 'up', 'left', 'down', 'right' ];

// Constantes de personalidad de los fantasmas.
const PINK_AHEAD = 4; // celdas por delante para ambusher
const CYAN_AHEAD = 2; // celdas por delante para flanker
const SHY_DISTANCE = 8; // umbral euclidiano para shy
const SHY_CORNER = { x: 1, y: 29 }; // esquina inferior izquierda transitable

// Constantes de liberacion de la pen.
const RELEASE_ORDER = [ 'ambusher', 'flanker', 'shy' ];
const RELEASE_DOTS = { ambusher: 0, flanker: 30, shy: 60 };
const RELEASE_IDLE_TICKS = 240; // 4 s a 60 Hz
const EXIT_TILE = { x: 13, y: 11 };

// Crea una partida nueva. Copia MAZE (pristino) a game.grid para poder comer
// dots sin destruir el original, y reiniciar.
function createGame() {
  const grid = MAZE.map( ( row ) => row.slice() );
  // La celda de inicio de Pacman arranca sin dot.
  grid[ PACMAN_START.y ][ PACMAN_START.x ] = 0;

  let dots = 0;
  for ( const row of grid ) for ( const v of row ) if ( v === 2 ) dots++;

  return {
    state: 'start',
    score: 0,
    lives: 3,
    dotsRemaining: dots,
    ticks: 0,
    grid,
    pacman: {
      x: PACMAN_START.x,
      y: PACMAN_START.y,
      dir: 'left',
      nextDir: null,
      speed: PACMAN_SPEED,
    },
    ghosts: GHOST_STARTS.map( ( g ) => ( {
      x: g.x,
      y: g.y,
      dir: g.dir,
      speed: GHOST_SPEED,
      kind: g.kind,
      mode: g.kind === 'chaser' ? 'free' : 'waiting',
      frightened: false,
      justReversed: false,
    } ) ),
    release: {
      dotsEaten: 0,
      idleTicks: 0,
      nextIndex: 0,
    },
    power: {
      ticksLeft: 0,
      combo: 0,
    },
  };
}

function aligned( v ) {
  return Math.abs( v - Math.round( v ) ) < 1e-3;
}

// Celdas interiores de la pen (sin contar la puerta de la fila 12).
function isPenInterior( x, y ) {
  return x >= 11 && x <= 16 && y >= 13 && y <= 15;
}

// Una celda es muro para el actor dado?
//   pacman: bloqueado por pared (1), puerta (3) e interior de la pen
//   ghost:  bloqueado por pared (1); puerta y pen solo con allowPen
function isWall( grid, x, y, actor, allowPen = false ) {
  if ( y < 0 || y >= grid.length ) return true;
  if ( x < 0 || x >= grid[ 0 ].length ) return true;
  const v = grid[ y ][ x ];
  if ( v === 1 ) return true;
  if ( actor === 'pacman' ) return v === 3 || isPenInterior( x, y );
  if ( actor === 'ghost' && !allowPen ) {
    return v === 3 || isPenInterior( x, y );
  }
  return false;
}

// Puede el actor avanzar desde (x,y) en la direccion dir?
function canMove( grid, x, y, dir, actor, allowPen = false ) {
  const d = DIRS[ dir ];
  if ( !d ) return false;
  const tx = x + d.x;
  const ty = y + d.y;
  // Tunel: salir por un borde en la fila del tunel siempre es valido.
  if ( ty === TUNNEL_ROW && ( tx < 0 || tx >= grid[ 0 ].length ) ) return true;
  return !isWall( grid, tx, ty, actor, allowPen );
}

function wrapTunnel( a, width ) {
  if ( Math.round( a.y ) === TUNNEL_ROW ) {
    if ( a.x < 0 ) a.x += width;
    else if ( a.x >= width ) a.x -= width;
  }
}

function movePacman( game ) {
  const p = game.pacman;
  const grid = game.grid;
  const width = grid[ 0 ].length;

  if ( aligned( p.x ) && aligned( p.y ) ) {
    p.x = Math.round( p.x );
    p.y = Math.round( p.y );

    // Aplicar giro pendiente si es posible.
    if ( p.nextDir && canMove( grid, p.x, p.y, p.nextDir, 'pacman' ) ) {
      p.dir = p.nextDir;
      p.nextDir = null;
    }
    // Comer dot.
    if ( grid[ p.y ][ p.x ] === 2 ) {
      grid[ p.y ][ p.x ] = 0;
      game.score += 10;
      game.dotsRemaining--;
      game.release.dotsEaten++;
      game.release.idleTicks = 0;
    }
    // Comer power pellet.
    else if ( grid[ p.y ][ p.x ] === 4 ) {
      grid[ p.y ][ p.x ] = 0;
      game.score += POWER_PELLET_SCORE;
      startPower( game );
    }
    // Si no puede seguir, se detiene en la celda.
    if ( !canMove( grid, p.x, p.y, p.dir, 'pacman' ) ) return;
  }

  const d = DIRS[ p.dir ];
  p.x += d.x * p.speed;
  p.y += d.y * p.speed;
  wrapTunnel( p, width );
}

// Una celda es transitable para un fantasma segun allowPen.
function isGhostTileOpen( x, y, allowPen ) {
  if ( y < 0 || y >= MAZE.length ) return false;
  if ( x < 0 || x >= MAZE[ 0 ].length ) return false;
  const v = MAZE[ y ][ x ];
  if ( v === 1 ) return false;
  if ( !allowPen && ( v === 3 || isPenInterior( x, y ) ) ) return false;
  return true;
}

// Convierte un objetivo bruto en una celda transitable para fantasmas.
// Si ya es transitable lo devuelve sin cambios; si es muro, cae fuera del
// laberinto o (sin allowPen) entra en la puerta o la pen, elige la celda
// transitable mas cercana por Manhattan, con desempate por menor y y menor x.
function nearestGhostTile( raw, allowPen = false ) {
  const H = MAZE.length;
  const W = MAZE[ 0 ].length;
  const rx = Math.round( raw.x );
  const ry = Math.round( raw.y );
  if ( isGhostTileOpen( rx, ry, allowPen ) ) return { x: rx, y: ry };

  let best = null;
  let bestDist = Infinity;
  for ( let y = 0; y < H; y++ ) {
    for ( let x = 0; x < W; x++ ) {
      if ( !isGhostTileOpen( x, y, allowPen ) ) continue;
      const dist = Math.abs( x - raw.x ) + Math.abs( y - raw.y );
      if ( dist < bestDist ) {
        bestDist = dist;
        best = { x, y };
      }
    }
  }
  return best;
}

// Distancia BFS minima desde cada celda transitable hasta el objetivo.
// Muros y celdas inalcanzables quedan en Infinity; el objetivo en 0.
function bfsDistances( target, allowPen = false ) {
  const H = MAZE.length;
  const W = MAZE[ 0 ].length;
  const dist = [];
  for ( let y = 0; y < H; y++ ) {
    dist.push( new Array( W ).fill( Infinity ) );
  }

  const queue = [ target ];
  dist[ target.y ][ target.x ] = 0;
  let head = 0;

  while ( head < queue.length ) {
    const cell = queue[ head++ ];
    const nextDist = dist[ cell.y ][ cell.x ] + 1;
    for ( const dir of Object.keys( DIRS ) ) {
      if ( !canMove( MAZE, cell.x, cell.y, dir, 'ghost', allowPen ) ) continue;
      const d = DIRS[ dir ];
      let nx = cell.x + d.x;
      let ny = cell.y + d.y;
      if ( ny === TUNNEL_ROW && ( nx < 0 || nx >= W ) ) {
        nx = ( nx + W ) % W;
      }
      if ( dist[ ny ][ nx ] !== Infinity ) continue;
      dist[ ny ][ nx ] = nextDist;
      queue.push( { x: nx, y: ny } );
    }
  }

  return dist;
}

// Elige la direccion hacia el objetivo bruto usando BFS, sin modificar el
// fantasma. Respeta la regla de no reversa salvo en callejones sin salida.
// allowPen solo se activa para fantasmas en modo exiting.
function stepToward( game, ghost, rawTarget ) {
  const grid = game.grid;
  const W = grid[ 0 ].length;
  const allowPen = ghost.mode === 'exiting' || ghost.mode === 'returning';
  const target = nearestGhostTile( rawTarget, allowPen );
  const dist = bfsDistances( target, allowPen );

  const options = Object.keys( DIRS ).filter(
    ( dir ) =>
      dir !== OPPOSITE[ ghost.dir ] &&
      canMove( grid, ghost.x, ghost.y, dir, 'ghost', allowPen )
  );
  // Sin salida (callejon): permitir el giro de 180.
  const choices = options.length ? options : [ OPPOSITE[ ghost.dir ] ];

  let best = null;
  let bestDist = Infinity;
  let firstChoice = null;
  for ( const dir of TARGET_TIE_BREAK ) {
    if ( !choices.includes( dir ) ) continue;
    if ( firstChoice === null ) firstChoice = dir;
    const d = DIRS[ dir ];
    let nx = ghost.x + d.x;
    const ny = ghost.y + d.y;
    if ( ny === TUNNEL_ROW && ( nx < 0 || nx >= W ) ) {
      nx = ( nx + W ) % W;
    }
    const nd = dist[ ny ][ nx ];
    if ( nd < bestDist ) {
      bestDist = nd;
      best = dir;
    }
  }
  if ( bestDist === Infinity ) return firstChoice || choices[ 0 ];
  return best;
}

// Objetivo bruto de cada personalidad. Puede ser muro o estar fuera del
// laberinto; stepToward lo normaliza con nearestGhostTile.
function ghostTarget( game, ghost ) {
  const p = game.pacman;
  const px = Math.round( p.x );
  const py = Math.round( p.y );
  const pd = DIRS[ p.dir ];

  if ( ghost.kind === 'chaser' ) {
    return { x: px, y: py };
  }

  if ( ghost.kind === 'ambusher' ) {
    return {
      x: px + PINK_AHEAD * pd.x,
      y: py + PINK_AHEAD * pd.y,
    };
  }

  if ( ghost.kind === 'flanker' ) {
    const ahead = {
      x: px + CYAN_AHEAD * pd.x,
      y: py + CYAN_AHEAD * pd.y,
    };
    const chaser = game.ghosts.find( ( g ) => g.kind === 'chaser' );
    const cx = Math.round( chaser.x );
    const cy = Math.round( chaser.y );
    return { x: 2 * ahead.x - cx, y: 2 * ahead.y - cy };
  }

  // shy: persigue a Pac-Man si esta lejos; si esta cerca, huye a la esquina.
  const gx = Math.round( ghost.x );
  const gy = Math.round( ghost.y );
  const dx = gx - px;
  const dy = gy - py;
  if ( Math.hypot( dx, dy ) > SHY_DISTANCE ) {
    return { x: px, y: py };
  }
  return { x: SHY_CORNER.x, y: SHY_CORNER.y };
}

function randomFrightenedDir( game, g ) {
  const options = Object.keys( DIRS ).filter(
    ( dir ) =>
      dir !== OPPOSITE[ g.dir ] &&
      canMove( game.grid, g.x, g.y, dir, 'ghost' )
  );
  if ( !options.length ) return OPPOSITE[ g.dir ];
  return options[ Math.floor( Math.random() * options.length ) ];
}

function decideGhost( game, g ) {
  if ( g.mode === 'exiting' ) {
    g.dir = stepToward( game, g, EXIT_TILE );
  } else if ( g.mode === 'returning' ) {
    g.dir = stepToward( game, g, RETURN_TILE );
  } else if ( g.mode === 'free' && g.frightened ) {
    g.dir = randomFrightenedDir( game, g );
  } else {
    g.dir = stepToward( game, g, ghostTarget( game, g ) );
  }
}

// Libera al siguiente fantasma de RELEASE_ORDER cuando se alcanza su umbral
// de dots comidos o el temporizador de inactividad.
function updateRelease( game ) {
  const release = game.release;
  if ( release.nextIndex >= RELEASE_ORDER.length ) return;
  if ( release.dotsEaten >= RELEASE_DOTS[ RELEASE_ORDER[ release.nextIndex ] ] ||
       release.idleTicks >= RELEASE_IDLE_TICKS ) {
    const kind = RELEASE_ORDER[ release.nextIndex ];
    const ghost = game.ghosts.find( ( g ) => g.kind === kind );
    if ( ghost ) ghost.mode = 'exiting';
    release.nextIndex++;
    release.idleTicks = 0;
  }
}

function startPower( game ) {
  game.power.ticksLeft = POWER_TICKS;
  game.power.combo = 0;
  for ( const g of game.ghosts ) {
    if ( g.mode === 'returning' ) continue;
    g.frightened = true;
    if ( g.mode === 'free' ) {
      g.dir = OPPOSITE[ g.dir ];
      g.justReversed = true;
    }
  }
}

function stepGhost( game, g, distance, skipDecision ) {
  const grid = game.grid;
  const width = grid[ 0 ].length;

  if ( aligned( g.x ) && aligned( g.y ) ) {
    g.x = Math.round( g.x );
    g.y = Math.round( g.y );
    if ( g.mode === 'returning' &&
         g.x === RETURN_TILE.x && g.y === RETURN_TILE.y ) {
      g.mode = 'exiting';
      g.speed = GHOST_SPEED;
      g.frightened = false;
      g.justReversed = false;
    }
    if ( g.mode === 'exiting' &&
         g.y === 11 && ( g.x === 13 || g.x === 14 ) ) {
      g.mode = 'free';
    }
    if ( !skipDecision ) decideGhost( game, g );
    const allowPen = g.mode === 'exiting' || g.mode === 'returning';
    if ( !canMove( grid, g.x, g.y, g.dir, 'ghost', allowPen ) ) {
      return false;
    }
  }

  const d = DIRS[ g.dir ];
  g.x += d.x * distance;
  g.y += d.y * distance;
  wrapTunnel( g, width );
  return true;
}

function moveGhost( game, g ) {
  if ( g.mode === 'waiting' ) return;

  const justReversed = g.justReversed;
  g.justReversed = false;
  const substeps = g.mode === 'returning' ? RETURN_SUBSTEPS : 1;
  let skipDecision = justReversed;

  for ( let i = 0; i < substeps; i++ ) {
    const distance = g.mode === 'returning' ? GHOST_SPEED : g.speed;
    const moved = stepGhost( game, g, distance, skipDecision );
    skipDecision = false;
    if ( !moved || g.mode !== 'returning' ) return;
  }
}

function resetPositions( game ) {
  const p = game.pacman;
  p.x = PACMAN_START.x;
  p.y = PACMAN_START.y;
  p.dir = 'left';
  p.nextDir = null;
  game.ghosts.forEach( ( g, i ) => {
    g.x = GHOST_STARTS[ i ].x;
    g.y = GHOST_STARTS[ i ].y;
    g.dir = GHOST_STARTS[ i ].dir;
    g.mode = g.kind === 'chaser' ? 'free' : 'waiting';
    g.speed = GHOST_SPEED;
    g.frightened = false;
    g.justReversed = false;
  } );
  game.release.dotsEaten = 0;
  game.release.idleTicks = 0;
  game.release.nextIndex = 0;
  game.power.ticksLeft = 0;
  game.power.combo = 0;
}

function collides( a, b ) {
  return Math.abs( a.x - b.x ) < 0.5 && Math.abs( a.y - b.y ) < 0.5;
}

function update( game ) {
  game.ticks++;
  if ( game.release.nextIndex < RELEASE_ORDER.length ) {
    game.release.idleTicks++;
  }
  movePacman( game );
  updateRelease( game );
  game.ghosts.forEach( ( g ) => moveGhost( game, g ) );

  const dangerous = game.ghosts.find(
    ( g ) => g.mode !== 'returning' && !g.frightened && collides( game.pacman, g )
  );
  if ( dangerous ) {
    game.lives--;
    if ( game.lives <= 0 ) {
      game.state = 'lost';
      return;
    }
    resetPositions( game );
  } else {
    for ( const g of game.ghosts ) {
      if ( g.mode === 'returning' || !g.frightened ) continue;
      if ( !collides( game.pacman, g ) ) continue;
      const index = Math.min( game.power.combo, GHOST_COMBO_SCORES.length - 1 );
      game.score += GHOST_COMBO_SCORES[ index ];
      game.power.combo++;
      g.mode = 'returning';
      g.frightened = false;
      g.justReversed = false;
      g.speed = GHOST_SPEED * RETURN_SPEED_FACTOR;
    }
  }

  if ( game.dotsRemaining <= 0 ) game.state = 'won';

  if ( game.state === 'playing' && game.power.ticksLeft > 0 ) {
    game.power.ticksLeft--;
    if ( game.power.ticksLeft === 0 ) {
      for ( const g of game.ghosts ) g.frightened = false;
      game.power.combo = 0;
    }
  }
}

window.createGame = createGame;
window.update = update;
window.DIRS = DIRS;
