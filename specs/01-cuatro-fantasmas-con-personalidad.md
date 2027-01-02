# SPEC 01 — Cuatro fantasmas con personalidad propia

> **Estado:** Implemented
> **Depende de:** Ninguna
> **Fecha:** 2027-01-01
> **Objetivo:** Dar a los cuatro fantasmas cuatro comportamientos distintos y deterministas, con un perseguidor agresivo que sigue la ruta más corta hacia Pac-Man.

## Por qué existe esta spec

Hoy sólo hay dos fantasmas: `hunter` persigue con distancia Manhattan y `random` se mueve al azar. Esta spec sustituye esa IA por cuatro reglas de objetivo explícitas sobre una navegación compartida, sin añadir modos globales ni cambiar las reglas de movimiento.

## Alcance

**Dentro:**

- Cuatro fantasmas en juego desde el inicio, con posiciones fijas dentro de la pen y un `kind` distinto.
- Cuatro personalidades: `chaser` (rojo), `ambusher` (rosa), `flanker` (cian) y `shy` (naranja).
- Navegación compartida por ruta más corta (BFS) hacia el objetivo de cada fantasma, con desempate fijo y soporte de túnel y puerta.
- Color de cada fantasma asociado a su `kind` en `src/js/render.js`.
- Conservar velocidad, colisiones, vidas, reinicio de posiciones y condiciones de victoria/derrota.

**Fuera del alcance (para specs futuras):**

- Modos globales alternos (chase/scatter) y temporizadores de liberación de la pen.
- Power pellets, modo asustado, fantasmas comestibles y retorno a la pen.
- Cambios de velocidad de Pac-Man o de los fantasmas, o cambios al laberinto.
- Nuevos sprites, animaciones, HUD, niveles, sonido o persistencia.
- Pruebas automatizadas o infraestructura de build.
- Comportamiento aleatorio (`random`) y la heurística Manhattan como criterio de decisión.

## Modelo de datos

`src/js/maze.js` amplía `GHOST_STARTS` a cuatro entradas. El orden es de izquierda a derecha dentro de la pen; el color ya no depende del índice.

```js
const GHOST_STARTS = [
  { x: 12, y: 14, kind: "chaser" }, // rojo
  { x: 13, y: 14, kind: "ambusher" }, // rosa
  { x: 14, y: 14, kind: "flanker" }, // cian
  { x: 15, y: 14, kind: "shy" }, // naranja
];
```

Cada elemento de `game.ghosts` conserva la forma actual `{ x, y, dir, speed, kind }`; no hay campos nuevos. Los valores válidos de `kind` son `'chaser'`, `'ambusher'`, `'flanker'` y `'shy'`; desaparecen `'hunter'` y `'random'`. Todos empiezan con `dir: 'up'` y `speed: GHOST_SPEED` (`0.1`).

En `src/js/render.js`, `GHOST_COLORS` pasa de array a mapa por `kind`:

```js
const GHOST_COLORS = {
  chaser: "#ff0000",
  ambusher: "#ffb8ff",
  flanker: "#00ffff",
  shy: "#ffb852",
};
```

Constantes nuevas en `src/js/game.js`:

```js
const PINK_AHEAD = 4; // celdas por delante para ambusher
const CYAN_AHEAD = 2; // celdas por delante para flanker
const SHY_DISTANCE = 8; // umbral euclidiano para shy
const SHY_CORNER = { x: 1, y: 29 }; // esquina inferior izquierda transitable
const TARGET_TIE_BREAK = ["up", "left", "down", "right"];
```

### Objetivo de cada fantasma

Las posiciones se redondean a celda con `Math.round`, igual que hace hoy `hunter`. La celda de Pac-Man es `(px, py)` y `DIRS[pacman.dir]` su dirección actual.

| `kind`     | Color   | Celda objetivo (antes de normalizar)                                                                                                         |
| ---------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `chaser`   | Rojo    | `(px, py)`, la celda actual de Pac-Man.                                                                                                      |
| `ambusher` | Rosa    | `(px, py) + PINK_AHEAD * DIRS[pacman.dir]`.                                                                                                  |
| `flanker`  | Cian    | `ahead = (px, py) + CYAN_AHEAD * DIRS[pacman.dir]`; objetivo `2 * ahead - celda(perseguidor)`, donde el perseguidor es el fantasma `chaser`. |
| `shy`      | Naranja | `(px, py)` si la distancia euclidiana entre su celda y la de Pac-Man es mayor que `SHY_DISTANCE`; si no, `SHY_CORNER`.                       |

Reglas de cálculo:

- `ambusher` usa `pacman.dir`, no `pacman.nextDir`.
- `flanker` usa la celda redondeada del fantasma `chaser`; si el `chaser` se mueve, el objetivo del `flanker` cambia aunque Pac-Man no se mueva.
- `shy` usa `Math.hypot(dx, dy) > SHY_DISTANCE`; el umbral exacto `8` cuenta como "cerca" y lo envía a `SHY_CORNER`.

### Normalización y navegación

`nearestGhostTile(raw)` convierte un objetivo bruto en una celda transitable para fantasmas (`grid[y][x] !== 1`, así que puerta, pen y pasillos cuentan). Si el objetivo bruto es muro o cae fuera del laberinto, elige la celda transitable con menor distancia Manhattan al objetivo bruto. El desempate es menor `y` y luego menor `x`. Si el objetivo bruto ya es transitable, lo devuelve sin cambios.

Para elegir dirección en cada celda alineada:

- Direcciones candidatas: las de `DIRS` que no sean `OPPOSITE[g.dir]` y cumplan `canMove(grid, x, y, dir, 'ghost')`. Si no hay ninguna, la única candidata es `OPPOSITE[g.dir]`.
- Para cada candidata se toma la celda vecina. En la fila del túnel, `(0,14)` y `(27,14)` son vecinas.
- `bfsDistances(target)` recorre en anchura las celdas transitables para fantasmas, con las mismas conexiones que `canMove` (incluido el túnel), y devuelve una matriz `dist[y][x]` con la distancia mínima desde cada celda al objetivo normalizado. Los muros y celdas inalcanzables quedan en `Infinity`; el objetivo tiene distancia `0`.
- Gana la candidata cuya celda vecina tenga menor distancia BFS al objetivo. Si hay empate, gana la primera en `TARGET_TIE_BREAK`.
- Si ninguna candidata tiene distancia finita, se usa la primera candidata en `TARGET_TIE_BREAK`.

`stepToward(game, ghost, rawTarget)` normaliza el objetivo, calcula las distancias BFS y devuelve la dirección elegida sin modificar el fantasma.

## Plan de implementación

1. **Navegación compartida en `src/js/game.js`.** Añadir `TARGET_TIE_BREAK`, `nearestGhostTile(raw)`, `bfsDistances(target)` y `stepToward(game, ghost, rawTarget)`. Hacer que la rama existente de `hunter` en `decideGhost` use `stepToward` hacia la celda redondeada de Pac-Man; dejar `random` como está. Prueba manual: abrir `src/index.html`, iniciar partida y confirmar que el cazador sale de la pen y rodea muros por la ruta más corta hasta Pac-Man; el fantasma aleatorio sigue igual y la consola nco muestra errores.

2. **Cuatro reglas de objetivo y despacho en `src/js/game.js`.** Añadir las constantes de personalidad y `ghostTarget(game, ghost)` con las cuatro reglas de la tabla. Sustituir el cuerpo de `decideGhost` por `g.dir = stepToward(game, g, ghostTarget(game, g))`. En `src/js/maze.js`, cambiar los dos `kind` existentes por `chaser` y `ambusher` para que la partida siga siendo funcional con dos fantasmas. Prueba manual: el rojo persigue por ruta más corta; el rosa apunta 4 celdas por delante y cambia de rumbo al girar Pac-Man; no quedan referencias a `hunter` ni `random` en `src/js/game.js`.

3. **Cuatro fantasmas en juego y color por `kind`.** En `src/js/maze.js`, dejar `GHOST_STARTS` con las cuatro entradas y posiciones finales. En `src/js/render.js`, cambiar `GHOST_COLORS` a mapa por `kind` y dibujar con `GHOST_COLORS[g.kind] || '#ff0000'`. Prueba manual: aparecen cuatro fantasmas de colores rojo, rosa, cian y naranja; cada uno aplica su regla; al perder una vida los cuatro vuelven a su posición inicial.

## Criterios de aceptación

- [ ] `GHOST_STARTS` tiene exactamente 4 entradas con `kind` `chaser`, `ambusher`, `flanker` y `shy` en `(12,14)`, `(13,14)`, `(14,14)` y `(15,14)`.
- [ ] Al iniciar partida se dibujan 4 fantasmas con colores distintos: rojo, rosa, cian y naranja; el color de cada uno sale de `GHOST_COLORS[g.kind]`.
- [ ] `createGame().ghosts` contiene 4 fantasmas con los cuatro `kind` y `dir: 'up'`; tras perder una vida, los cuatro vuelven a su celda inicial con `dir: 'up'`.
- [ ] Ninguna decisión de fantasma usa `Math.random`; los `kind` `hunter` y `random` ya no existen en el código.
- [ ] Los fantasmas nunca eligen una dirección hacia un muro ni la opuesta a su dirección actual, salvo que sea la única salida en un callejón.
- [ ] Un fantasma en la fila 14 puede cruzar el borde del túnel y reaparece por el otro lado sin errores.
- [ ] Con Pac-Man quieto en una celda transitable, el `chaser` llega hasta su celda siguiendo la ruta más corta permitida por la regla de no reversa.
- [ ] El objetivo bruto del `ambusher` es la celda de Pac-Man más 4 celdas en `pacman.dir`; en un pasillo abierto, al invertir la dirección de Pac-Man su objetivo cambia en el siguiente cruce.
- [ ] El objetivo bruto del `flanker` es `2 * (celda de Pac-Man + 2 celdas en pacman.dir) - celda del chaser`; al mover sólo el `chaser`, el objetivo del `flanker` cambia.
- [ ] El `shy` apunta a Pac-Man cuando está a más de 8 celdas euclidianas y apunta a `(1,29)` cuando está a 8 o menos; en ambos casos se dirige hacia esa celda.
- [ ] Un objetivo bruto en muro o fuera del laberinto se normaliza a la celda transitable más cercana por Manhattan, con desempate por menor `y` y luego menor `x`.
- [ ] Ante empate de distancia BFS entre direcciones legales, se elige `up`, luego `left`, luego `down`, luego `right`.
- [ ] La velocidad de Pac-Man sigue en `0.125` y la de los fantasmas en `0.1`; colisiones, vidas, puntuación y condiciones de `won`/`lost` no cambian.
- [ ] La partida carga y se juega sin errores en la consola del navegador.

## Decisiones tomadas y descartadas

- **Sí:** cuatro arquetipos clásicos (`chaser`, `ambusher`, `flanker`, `shy`). Cada uno tiene una regla de objetivo distinta y reconocible.
- **Sí:** BFS para la navegación de los cuatro fantasmas. La distancia Manhattan actual elige direcciones que pueden chocar contra muros; BFS respeta muros, puerta y túnel.
- **Sí:** el `chaser` apunta siempre a la celda actual de Pac-Man. Es la forma más directa de persecución agresiva sin tocar velocidad.
- **Sí:** desempate fijo `up`, `left`, `down`, `right`. Hace las decisiones reproducibles y elimina el azar.
- **Sí:** normalizar objetivos inválidos a la celda transitable más cercana. `ambusher` y `flanker` pueden apuntar a muros o fuera del laberinto; sin normalización BFS no tendría destino.
- **Sí:** color por `kind` en lugar de por índice. Cambiar el orden de `GHOST_STARTS` no altera qué color tiene cada personalidad.
- **Sí:** los cuatro fantasmas empiezan dentro de la pen y salen libremente. No hace falta un temporizador para que la partida arranque.
- **Sí:** cada fantasma aplica su personalidad durante toda la partida. No hay ciclo chase/scatter.
- **No:** conservar `random` o `hunter`. `random` no aporta una personalidad estable; `hunter` queda sustituido por `chaser` con BFS.
- **No:** velocidad extra para el perseguidor. Cambiar `GHOST_SPEED` afecta la alineación por frame y el balance; la agresividad se logra con la ruta.
- **No:** power pellets, modo asustado o fantasmas comestibles. Son mecánicas nuevas y merecen su propia spec.
- **No:** liberación escalonada de la pen. Añade estado y temporizadores que no hacen falta para distinguir comportamientos.

## Riesgos identificados

| Riesgo                                                                       | Mitigación                                                                                                                                    |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| El `chaser` con BFS hace la partida demasiado difícil.                       | Mantener `GHOST_SPEED = 0.1` y no añadir modos globales; si sigue siendo difícil, ajustar ritmo o liberación en otra spec.                    |
| `ambusher` o `flanker` calculan objetivos dentro de la pen o en zonas raras. | La normalización determinista y la prueba con coordenadas conocidas evitan bloqueos; la puerta sigue siendo transitable para fantasmas.       |
| Error en la alineación o en el túnel al cambiar la navegación.               | No se tocan velocidades ni `aligned()`; el BFS modela el túnel como arista entre `(0,14)` y `(27,14)` y se prueba el cruce.                   |
| No hay pruebas automatizadas en el repo.                                     | Los criterios de aceptación se verifican manualmente en el navegador y con la consola; no se introduce infraestructura de tests en esta spec. |

## Lo que **no** entra en esta spec

- Temporizadores de liberación de la pen o ciclo global chase/scatter.
- Power pellets, modo asustado, fantasmas comestibles o retorno a la pen.
- Cambios de velocidad, laberinto, sprites, HUD, niveles o sonido.
- Comportamiento aleatorio.
- Pruebas automatizadas o herramientas de build.

Cada uno de esos puntos, si aparece, va en su propia spec.
