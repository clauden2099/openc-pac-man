# SPEC 03 — Power pellets y fantasmas comestibles

> **Estado:** Implemented
> **Depende de:** SPEC 01, SPEC 02
> **Fecha:** 2027-01-01
> **Objetivo:** Añadir cuatro power pellets clásicos que activan durante 360 ticks un modo asustado en el que los fantasmas cambian de comportamiento, son comestibles con puntuación en cadena y vuelven a la pen como ojos al ser comidos.

## Por qué existe esta spec

SPEC 01 y SPEC 02 dejan los fantasmas siempre peligrosos. Esta spec completa el ciclo clásico de Pac-Man y toma decisiones que rompen patrones anteriores: reintroduce `Math.random` sólo para el movimiento asustado y permite una velocidad 2x sólo para los ojos que retornan. El resto del juego sigue siendo determinista.

## Alcance

**Dentro:**

- Cuatro power pellets en `(1,1)`, `(26,1)`, `(1,29)` y `(26,29)` como tile `4`, con carácter `'o'` en `MAZE_STR`.
- Render de power pellet más grande que un dot.
- Consumo de power pellet: 50 puntos, activación o renovación de `game.power` durante 360 ticks y reinicio de la cadena.
- Modo asustado en fantasmas `waiting`, `exiting` y `free`, con excepción de los ojos en modo `returning`.
- Inversión inmediata de dirección de los fantasmas `free` al activar un power pellet.
- Movimiento aleatorio uniforme de los fantasmas `free` asustados entre direcciones legales sin reversa.
- Colisiones: fantasmas asustados comestibles con puntuación en cadena `200`, `400`, `800`, `1600`; fantasmas peligrosos siguen quitando una vida.
- Retorno de ojos al tile fijo `(13,14)` a 2x de velocidad, con salida automática de la pen y vuelta a `free` normal.
- Temporizador asustado de 360 ticks que expira después de resolver las colisiones del tick.
- Reinicio del efecto, la cadena, el modo y la velocidad de los fantasmas al perder una vida.
- Feedback visual clásico: fantasmas asustados azules, parpadeo azul/blanco en los últimos 120 ticks y ojos sin cuerpo durante el retorno.
- Actualización de `AGENTS.md`.

**Fuera del alcance (para specs futuras):**

- Que los power pellets cuenten para la victoria o para `release.dotsEaten`.
- Vidas extra, frutas, niveles, sonido, HUD nuevo o números flotantes de puntuación.
- Cambios de velocidad de los fantasmas asustados; sólo los ojos en retorno usan 2x.
- Modos globales chase/scatter, temporizadores nuevos de liberación o cambios a `RELEASE_ORDER`.
- Reaparición de power pellets al perder una vida o reinicio de dots comidos.
- Cambios al laberinto, a los dots normales, a las personalidades no asustadas o al túnel.
- Persistencia, semillas aleatorias o pruebas automatizadas.

## Modelo de datos

### Laberinto y power pellets

En `src/js/maze.js`, `MAZE_STR` sustituye por `'o'` los dots de las celdas `(1,1)`, `(26,1)`, `(1,29)` y `(26,29)`. `parseTile` convierte `'o'` en `4`:

```js
function parseTile(ch) {
  if (ch === "#") return 1;
  if (ch === ".") return 2;
  if (ch === "-") return 3;
  if (ch === "o") return 4;
  return 0;
}
```

El tile `4` es transitable para Pac-Man y para los fantasmas porque `isWall` sólo bloquea `1`, `3` y el interior de la pen. `dotsRemaining` sigue contando únicamente tiles `2`, así que los cuatro power pellets no forman parte de la condición de victoria.

En `src/js/render.js`, `drawDots` dibuja los tiles `4` con `DOT_COLOR` y radio `5` (`TILE / 4`), frente al radio `2.5` de los dots.

### Estado de juego

En `src/js/game.js`, `createGame()` añade:

```js
power: {
  ticksLeft: 0,
  combo: 0,
},
```

Cada elemento de `game.ghosts` añade:

```js
frightened: false,
justReversed: false,
```

Los valores válidos de `mode` pasan a ser `'waiting'`, `'exiting'`, `'free'` y `'returning'`. `frightened` indica si ese fantasma concreto es comestible. `game.power.combo` cuenta fantasmas comidos en el efecto actual y se usa como índice en la tabla de puntuación con `Math.min(combo, 3)`.

Constantes nuevas en `src/js/game.js`:

```js
const POWER_PELLET_SCORE = 50;
const POWER_TICKS = 360; // 6 s a 60 Hz
const GHOST_COMBO_SCORES = [200, 400, 800, 1600];
const RETURN_TILE = { x: 13, y: 14 };
const RETURN_SPEED_FACTOR = 2;
const RETURN_SUBSTEPS = 2; // dos avances de GHOST_SPEED por tick
```

Constantes visuales nuevas en `src/js/render.js`:

```js
const FRIGHTENED_COLOR = "#2121ff";
const FRIGHTENED_FLASH_COLOR = "#ffffff";
const FRIGHTENED_FLASH_TICKS = 120; // últimos 2 s
const FRIGHTENED_FLASH_INTERVAL = 15; // ticks por cambio de color
```

### Activación, temporizador y colisiones

`startPower(game)` se invoca cuando Pac-Man come un tile `4` en `movePacman`. El pellet desaparece de `game.grid`, suma `50` puntos y no modifica `dotsRemaining`, `release.dotsEaten` ni `release.idleTicks`.

`startPower` fija `power.ticksLeft = 360` y `power.combo = 0`. Después recorre `game.ghosts`:

- Si `g.mode === 'returning'`, no modifica nada.
- En cualquier otro modo, marca `g.frightened = true`.
- Si además `g.mode === 'free'`, cambia `g.dir = OPPOSITE[g.dir]` y marca `g.justReversed = true`.

`justReversed` hace que el fantasma avance en la dirección invertida durante ese tick sin volver a llamar a `decideGhost`. La bandera se limpia en el primer `moveGhost` posterior a la activación.

Orden de `update(game)`:

1. Se incrementan `game.ticks` y `release.idleTicks` como hasta ahora.
2. `movePacman` aplica giro, come dot o power pellet y puede llamar a `startPower`.
3. `updateRelease` libera al siguiente fantasma si corresponde.
4. Se mueven todos los fantasmas.
5. Se resuelven colisiones.
6. Se comprueba la condición de victoria existente por `dotsRemaining <= 0`.
7. Si `game.state === 'playing'` y `power.ticksLeft > 0`, se decrementa `power.ticksLeft` en uno. Al llegar a `0`, se ponen `frightened: false` en todos los fantasmas y `power.combo = 0`.

Con ese orden, si el pellet se come en el tick `T`, los fantasmas son comestibles durante los ticks `T` a `T + 359`, ambos incluidos. En el tick `T + 360` ya son peligrosos.

Resolución de colisiones en cada tick:

- Primero se busca cualquier fantasma con `g.mode !== 'returning'` y `g.frightened === false` que colisione con Pac-Man. Si existe, Pac-Man pierde una vida y no se come ningún fantasma asustado en ese tick. Si quedan vidas, se llama a `resetPositions`.
- Sólo si no hubo colisión peligrosa, se recorren `game.ghosts` en orden `chaser`, `ambusher`, `flanker`, `shy`. Cada fantasma que colisione, tenga `g.frightened === true` y no esté en modo `returning` se come.
- Por cada fantasma comido: se suma `GHOST_COMBO_SCORES[Math.min(power.combo, 3)]`, se incrementa `power.combo`, se pone `g.mode = 'returning'`, `g.frightened = false`, `g.justReversed = false` y `g.speed = GHOST_SPEED * RETURN_SPEED_FACTOR`.
- Los fantasmas en modo `returning` no son peligrosos ni comestibles; una colisión con ellos no hace nada.

### Movimiento asustado

En `decideGhost`:

- Si `g.mode === 'exiting'`, sigue usando `stepToward` hacia `EXIT_TILE`.
- Si `g.mode === 'returning'`, usa `stepToward` hacia `RETURN_TILE`.
- Si `g.mode === 'free'` y `g.frightened`, elige dirección con `randomFrightenedDir(game, g)`.
- En cualquier otro caso, conserva la personalidad de SPEC 01.

`randomFrightenedDir` toma las direcciones de `DIRS` que cumplen `canMove(grid, g.x, g.y, dir, 'ghost')` y no son `OPPOSITE[g.dir]`. Si hay candidatas, devuelve una elegida con `Math.floor(Math.random() * candidatas.length)`. Si no hay candidatas, devuelve `OPPOSITE[g.dir]`. El túnel cuenta como movimiento legal porque `canMove` ya lo permite.

Los fantasmas `waiting` no se mueven. Los `exiting` siguen saliendo hacia `EXIT_TILE` aunque estén asustados. Un fantasma `exiting` que llega a la fila 11 y pasa a `free` durante el efecto conserva `frightened: true` y empieza a usar el movimiento aleatorio en esa misma celda.

### Retorno de ojos

`stepToward` y `moveGhost` activan `allowPen` para `mode === 'exiting'` y para `mode === 'returning'`. Los fantasmas `free` y `waiting` siguen sin poder cruzar la puerta ni entrar en la pen.

Para `g.mode === 'returning'`, `moveGhost` ejecuta `RETURN_SUBSTEPS` subpasos de `GHOST_SPEED` por tick. En cada subpaso se comprueba alineación y, si corresponde, se decide dirección hacia `RETURN_TILE`. Esto da una velocidad efectiva de `2 * GHOST_SPEED` sin romper `aligned()` ni saltarse giros en celdas intermedias.

Al llegar a `RETURN_TILE`:

- `g.mode` pasa a `'exiting'`.
- `g.speed` vuelve a `GHOST_SPEED`.
- `g.frightened` queda en `false`.
- `g.justReversed` queda en `false`.
- El fantasma usa la salida normal hacia `EXIT_TILE` y, al llegar a la fila 11, pasa a `free` normal.

Un ojo en retorno que sale de la pen durante un efecto activo sale normal y no vuelve a asustarse con ese mismo pellet. Si se come un power pellet nuevo cuando el fantasma ya está en modo `exiting` o `free`, entonces sí se marca `frightened`.

### Reinicio al perder una vida

`resetPositions` conserva dots y power pellets ya comidos, y conserva la puntuación. Además restablece:

- `game.power.ticksLeft = 0` y `game.power.combo = 0`.
- `frightened: false` y `justReversed: false` en todos los fantasmas.
- `speed: GHOST_SPEED` en todos los fantasmas.
- Posiciones, direcciones y modos iniciales de SPEC 02.
- `release.dotsEaten`, `release.idleTicks` y `release.nextIndex` como ya hacía.

### Render del modo asustado

En `src/js/render.js`:

- Un fantasma `returning` dibuja sólo los dos ojos actuales, sin silueta ni rebote.
- Un fantasma con `frightened: true` usa `FRIGHTENED_COLOR` como color de cuerpo.
- Durante los últimos `FRIGHTENED_FLASH_TICKS` ticks del efecto, el color alterna entre `FRIGHTENED_FLASH_COLOR` y `FRIGHTENED_COLOR` cada `FRIGHTENED_FLASH_INTERVAL` ticks. El cálculo usa `game.power.ticksLeft`, no la frecuencia de refresco.
- El resto de fantasmas conserva `GHOST_COLORS[g.kind]`.
- Los fantasmas `waiting` asustados siguen aplicando el rebote visual de SPEC 02.
- El HUD no cambia.

## Plan de implementación

1. **Power pellets en el laberinto, render y consumo básico** (`src/js/maze.js`, `src/js/render.js`, `src/js/game.js`). Añadir las cuatro `'o'` en `MAZE_STR` y el caso `'o'` en `parseTile`. Dibujar los tiles `4` como círculos de radio `5` con `DOT_COLOR`. Añadir `POWER_PELLET_SCORE` y consumir el tile `4` en `movePacman`: `grid = 0` y `score += 50`, sin tocar `dotsRemaining` ni `release`. Prueba manual: aparecen cuatro pellets grandes en las esquinas; al comerlos desaparecen y suman 50 puntos; el contador de dots no cambia y la partida sigue funcionando.

2. **Estado de poder, activación y reinicio** (`src/js/game.js`). Añadir `power` a `createGame()`, `frightened` y `justReversed` a cada fantasma, `POWER_TICKS` y `startPower(game)`. Llamar a `startPower` desde la rama del tile `4` en `movePacman`. Integrar el decremento del temporizador al final de `update`, la limpieza de banderas al expirar y el reinicio en `resetPositions`. Prueba manual: en consola, `game.power.ticksLeft` empieza en 360 y baja hasta 0; todos los fantasmas no `returning` quedan con `frightened: true`; los `free` invierten su dirección una vez; al perder una vida el temporizador y las banderas vuelven a cero.

3. **Comestibilidad, puntuación en cadena y retorno de ojos** (`src/js/game.js`). Añadir `GHOST_COMBO_SCORES`, `RETURN_TILE`, `RETURN_SPEED_FACTOR` y `RETURN_SUBSTEPS`. Habilitar `allowPen` para `returning` en `stepToward` y `moveGhost`. Implementar los dos subpasos de movimiento, la llegada a `RETURN_TILE`, el paso a `exiting` con velocidad normal y la decisión hacia `RETURN_TILE` en `decideGhost`. Reescribir las colisiones con prioridad de fantasma peligroso y posterior recorrido de todos los fantasmas asustados en orden de `game.ghosts`. Prueba manual: tras comer un pellet, tocar un fantasma suma 200 y no quita vida; comer dos en el mismo efecto suma 200 y 400; el fantasma comido vuelve a `(13,14)` como `returning`, sale por la puerta y queda `free` normal; tras perder una vida, los ojos en retorno vuelven a su posición inicial y a `GHOST_SPEED`.

4. **Movimiento aleatorio de fantasmas asustados** (`src/js/game.js`). Añadir `randomFrightenedDir(game, ghost)` y usarla en `decideGhost` sólo cuando `mode === 'free'` y `frightened === true`. Prueba manual: un fantasma asustado elige direcciones distintas en cruces sucesivos; nunca elige la opuesta en un pasillo; en un callejón sin salida invierte; el túnel sigue siendo transitable; los fantasmas normales conservan su personalidad.

5. **Render del modo asustado y ojos** (`src/js/render.js`). Añadir las constantes visuales, pintar el cuerpo azul o blanco según el temporizador y dibujar sólo ojos cuando `mode === 'returning'`. Mantener el rebote de `waiting` y los colores normales por `kind`. Prueba manual: los fantasmas asustados se ven azules; en los últimos 2 segundos parpadean azul/blanco cada 15 ticks; los ojos en retorno no tienen cuerpo ni rebote; al salir de la pen recuperan su color normal; el HUD sólo muestra `SCORE` y `VIDAS`.

6. **Actualizar `AGENTS.md`** (`AGENTS.md`). Documentar el tile `4` y las `'o'`, el estado `power`, `frightened`, el modo `returning`, la excepción de velocidad 2x de los ojos, el movimiento aleatorio asustado y la puntuación. Prueba manual: revisar que `AGENTS.md` ya no describa a todos los fantasmas como siempre peligrosos ni como siempre deterministas.

## Criterios de aceptación

- [ ] `MAZE` contiene exactamente cuatro tiles `4` en `(1,1)`, `(26,1)`, `(1,29)` y `(26,29)`, procedentes de `'o'`.
- [ ] Los cuatro power pellets se dibujan con radio `5`, mayor que el radio `2.5` de los dots.
- [ ] `createGame().grid` copia los cuatro tiles `4` y `dotsRemaining` sigue contando sólo tiles `2`.
- [ ] Comer un power pellet suma exactamente 50 puntos y deja la celda en `0`.
- [ ] Comer un power pellet no modifica `dotsRemaining`, `release.dotsEaten` ni `release.idleTicks`.
- [ ] Comer un power pellet fija `power.ticksLeft = 360` y `power.combo = 0`.
- [ ] Comer otro power pellet con el efecto activo vuelve a fijar `ticksLeft = 360` y `combo = 0`.
- [ ] Al activar un pellet, todos los fantasmas `waiting`, `exiting` y `free` quedan con `frightened: true`; los `returning` no cambian.
- [ ] Al activar un pellet, los fantasmas `free` invierten `dir` y avanzan un tick en la dirección invertida sin volver a decidir.
- [ ] Un fantasma `free` asustado elige su dirección con `Math.random` entre las direcciones legales excluyendo la opuesta; si no hay candidatas, usa la opuesta.
- [ ] Un fantasma asustado nunca elige la opuesta en un pasillo con otra salida legal.
- [ ] Los fantasmas `waiting` no se mueven; los `exiting` siguen yendo a `EXIT_TILE`; los no asustados conservan su personalidad de SPEC 01.
- [ ] Si el pellet se come en el tick `T`, los fantasmas son comestibles en los ticks `T` a `T + 359` y peligrosos desde `T + 360`.
- [ ] Al expirar el temporizador, todos los fantasmas tienen `frightened: false` y `power.combo = 0`.
- [ ] Si en un mismo tick colisiona un fantasma peligroso y uno asustado, Pac-Man pierde una vida y no suma puntos por el asustado.
- [ ] Si varios fantasmas peligrosos colisionan en el mismo tick, Pac-Man pierde una sola vida.
- [ ] Si varios fantasmas asustados colisionan en el mismo tick, se comen todos en orden `chaser`, `ambusher`, `flanker`, `shy` y suman `200`, `400`, `800`, `1600` en ese orden.
- [ ] Un fantasma comido pasa a `mode: 'returning'`, `frightened: false`, `justReversed: false` y `speed: GHOST_SPEED * 2`.
- [ ] Tocar un fantasma en modo `returning` no quita vida ni suma puntos.
- [ ] Un fantasma `returning` cruza la puerta con `allowPen`, llega a `(13,14)`, pasa a `mode: 'exiting'` con `speed: GHOST_SPEED` y `frightened: false`, y sale por `EXIT_TILE`.
- [ ] Un fantasma `returning` avanza en dos subpasos de `GHOST_SPEED` por tick y sigue pudiendo girar en las celdas alineadas.
- [ ] Un ojo que termina de retornar durante un efecto activo sale normal y no vuelve a ser comestible con ese mismo pellet.
- [ ] Comer un power pellet nuevo mientras un ojo está en `exiting` o `free` sí lo marca `frightened: true`.
- [ ] Al perder una vida se ponen `power.ticksLeft = 0`, `power.combo = 0`, `frightened: false`, `justReversed: false` y `speed: GHOST_SPEED` en todos los fantasmas.
- [ ] Al perder una vida, los power pellets ya comidos siguen en `0` y los dots comidos, la puntuación y las vidas restantes se conservan según las reglas existentes.
- [ ] Los fantasmas asustados se dibujan con `FRIGHTENED_COLOR` y alternan con `FRIGHTENED_FLASH_COLOR` cada 15 ticks durante los últimos 120 ticks del efecto.
- [ ] Los fantasmas en modo `returning` se dibujan sólo con ojos, sin silueta ni rebote.
- [ ] Los fantasmas `waiting` asustados conservan el rebote visual de ±4 px y periodo de 60 ticks.
- [ ] El HUD no añade temporizador, puntuación flotante ni elementos nuevos.
- [ ] La partida se gana al comer todos los tiles `2` aunque queden power pellets sin comer.
- [ ] `PACMAN_SPEED` sigue en `1 / 12` y `GHOST_SPEED` en `1 / 15`; sólo `returning` usa velocidad 2x.
- [ ] El paso fijo de 60 Hz, el túnel, las colisiones y las condiciones `won`/`lost` siguen funcionando.
- [ ] `Math.random` sólo se usa en la elección de dirección de fantasmas `free` asustados.
- [ ] `AGENTS.md` describe el tile `4`, el estado `power`, `frightened`, el modo `returning`, el movimiento aleatorio asustado y la puntuación en cadena.
- [ ] La partida carga y se juega sin errores en la consola del navegador.

## Decisiones tomadas y descartadas

- **Sí:** cuatro power pellets en las esquinas clásicas como tile `4` con carácter `'o'`. Se integran en `game.grid` como los dots y no necesitan una lista paralela.
- **Sí:** duración de `360` ticks (6 s a 60 Hz) sin cambiar la velocidad de los fantasmas asustados. Mantiene la regla de SPEC 02 de no introducir velocidades por estado salvo la excepción explícita de los ojos.
- **Sí:** movimiento aleatorio uniforme entre direcciones legales sin reversa. Reproduce el comportamiento clásico del modo asustado y sólo afecta a fantasmas `free` asustados.
- **Sí:** bandera `frightened` por fantasma en lugar de derivar la comestibilidad sólo del temporizador global. Permite que los ojos en retorno sean inmunes y salgan normales aunque quede tiempo de efecto.
- **Sí:** retorno a tile fijo `(13,14)` a 2x. Evita usar `GHOST_STARTS` del chaser, que está fuera de la pen, y hace visible el retorno en un tiempo razonable.
- **Sí:** dos subpasos de `GHOST_SPEED` por tick en `returning`. Con `2 / 15` directo se saltan celdas intermedias y se rompen la alineación y los giros.
- **Sí:** resolver colisiones antes de decrementar el temporizador. El efecto dura exactamente 360 ticks y el tick de expiración sigue siendo comestible.
- **Sí:** prioridad de colisión peligrosa y recorrido de todos los fantasmas asustados en orden de `game.ghosts`. Evita puntuar mientras se pierde una vida y hace determinista la cadena cuando hay varios comestibles.
- **Sí:** cadena `200`, `400`, `800`, `1600`, reiniciada por cada power pellet nuevo y por cada pérdida de vida. Es la puntuación clásica y acota el máximo a los cuatro fantasmas.
- **Sí:** el power pellet no cuenta para `dotsRemaining` ni para `release.dotsEaten`, y no reinicia `release.idleTicks`. Es la decisión del usuario; los cuatro `'o'` sustituyen dots existentes, así que la victoria no exige comerlos.
- **Sí:** perder una vida termina el efecto, limpia la cadena y restablece velocidades y modos, pero conserva los pellets ya comidos. Sigue el mismo criterio que los dots de SPEC 02.
- **Sí:** feedback clásico sin HUD extra. Azul, parpadeo blanco/azul en los últimos 2 s y ojos durante el retorno.
- **No:** huida determinista por distancia BFS. El usuario eligió el comportamiento aleatorio clásico.
- **No:** mantener la personalidad mientras el fantasma está asustado. El usuario eligió movimiento aleatorio.
- **No:** fantasmas asustados más lentos. Sólo los ojos en retorno cambian de velocidad.
- **No:** que los ojos en retorno vuelvan a ser comestibles con el mismo pellet. Se exceptúan hasta que se come otro pellet después de estar en `exiting` o `free`.
- **No:** temporizador en HUD, números flotantes, sonido, vidas extra, frutas, niveles, chase/scatter o persistencia. Quedan fuera de esta spec.

## Riesgos identificados

| Riesgo                                                                                                     | Mitigación                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Math.random` rompe el determinismo que SPEC 01 buscaba.                                                   | Sólo se usa en `randomFrightenedDir` para fantasmas `free` asustados; el resto de decisiones sigue siendo determinista y no se persiste ninguna semilla.  |
| El temporizador global y las banderas `frightened` pueden desincronizarse.                                 | `startPower` marca sólo fantasmas no `returning`, la expiración limpia todas las banderas y `resetPositions` limpia temporizador, banderas y velocidades. |
| Los ojos a 2x pueden saltarse celdas y giros si se mueven con un solo paso de `2 / 15`.                    | `returning` ejecuta dos subpasos de `GHOST_SPEED` con comprobación de alineación y decisión en cada uno.                                                  |
| Un giro forzado al comer el pellet puede quedar sobrescrito por `decideGhost` en el mismo tick.            | `justReversed` omite la decisión en el primer `moveGhost` posterior y se limpia siempre después de ese avance.                                            |
| Una colisión con fantasma peligroso y asustado en el mismo tick puede dar puntos indebidos.                | Las colisiones peligrosas se comprueban primero y, si existen, no se procesa ninguna comida en ese tick.                                                  |
| El temporizador puede expirar en el tick de una colisión y cambiar el resultado.                           | El decremento y la expiración ocurren después de resolver colisiones y comprobar victoria; el tick de expiración aún es comestible.                       |
| Perder una vida mientras un fantasma está en `returning` a 2x puede dejar velocidad o modo inconsistentes. | `resetPositions` restaura `mode`, `speed`, `frightened` y `justReversed` de todos los fantasmas, además de limpiar `game.power`.                          |
| El parpadeo visual depende de la frecuencia de refresco.                                                   | Se calcula con `game.power.ticksLeft` y constantes en ticks, no con tiempo de reloj ni frames de `requestAnimationFrame`.                                 |
| No hay pruebas automatizadas para tiempos, cadena y expiración.                                            | Los criterios de aceptación se verifican manualmente con la consola en ticks concretos y con la observación del HUD y del render.                         |

## Lo que **no** entra en esta spec

- Power pellets contando para la victoria o para la liberación de fantasmas.
- Cambios de velocidad de los fantasmas asustados que no sean los ojos en retorno a 2x.
- Vidas extra, frutas, niveles, sonido, HUD nuevo o puntuaciones flotantes.
- Chase/scatter, temporizadores nuevos de liberación o cambios a `RELEASE_ORDER`.
- Reaparición de power pellets o dots al perder una vida.
- Persistencia, semillas aleatorias, pruebas automatizadas o herramientas de build.

Cada uno de esos puntos, si aparece, va en su propia spec.
