# SPEC 02 — Salida escalonada de fantasmas y ritmo de juego

> **Estado:** Implemented
> **Depende de:** SPEC 01
> **Fecha:** 2027-01-01
> **Objetivo:** Sacar a los fantasmas de la pen de forma escalonada, con el chaser ya fuera, y reducir la velocidad de Pac-Man y de los fantasmas mediante un paso fijo de 60 Hz.

## Por qué existe esta spec

SPEC 01 deja a los cuatro fantasmas dentro de la pen y todos deciden su ruta en el primer tick. Además, el bucle actual ejecuta `update` una vez por `requestAnimationFrame`, por lo que la velocidad depende del monitor, y las constantes actuales resultan demasiado rápidas. Esta spec corrige la salida, la puerta y el ritmo sin cambiar las personalidades, las colisiones ni las condiciones de victoria y derrota.

## Alcance

**Dentro:**

- Simulación a paso fijo de 60 Hz en `src/js/main.js`.
- Velocidades nuevas: Pac-Man a `1 / 12` celda por tick (5 celdas/s) y fantasmas a `1 / 15` celda por tick (4 celdas/s).
- Chaser fuera de la pen desde el inicio, en `(13, 11)` y mirando a la izquierda.
- Estados de fantasma `waiting`, `exiting` y `free`.
- Liberación en orden `ambusher`, `flanker` y `shy` por dots comidos y temporizador de inactividad.
- Rebote visual de los fantasmas que esperan en la pen.
- Puerta unidireccional: los fantasmas libres no pueden volver a entrar en la pen.
- Reinicio completo de posiciones, modos y contadores de liberación al perder una vida.
- Actualización de `AGENTS.md` para reflejar el nuevo modelo de movimiento.

**Fuera del alcance (para specs futuras):**

- Ciclos globales chase/scatter.
- Power pellets, modo asustado, fantasmas comestibles y retorno de ojos a la pen.
- Niveles, puntuaciones de dots distintas por nivel o velocidades especiales en el túnel.
- Movimiento real de rebote dentro de la lógica de la pen.
- Cambios al laberinto, sprites, HUD, sonido o condiciones de victoria y derrota.
- Pruebas automatizadas o infraestructura de build.

## Modelo de datos

En `src/js/maze.js`, `GHOST_STARTS` añade la dirección inicial y mueve al chaser fuera de la pen:

```js
const GHOST_STARTS = [
  { x: 13, y: 11, kind: "chaser", dir: "left" },
  { x: 13, y: 14, kind: "ambusher", dir: "up" },
  { x: 14, y: 14, kind: "flanker", dir: "up" },
  { x: 15, y: 14, kind: "shy", dir: "up" },
];
```

Cada fantasma de `game.ghosts` conserva `{ x, y, dir, speed, kind }` y añade `mode`, con valores `'waiting'`, `'exiting'` o `'free'`.

`createGame()` añade:

```js
release: {
  dotsEaten: 0,
  idleTicks: 0,
  nextIndex: 0,
},
ticks: 0,
```

`game.ticks` se incrementa una vez por `update` y se usa para las animaciones de render.

Constantes nuevas o modificadas en `src/js/game.js`:

```js
const PACMAN_SPEED = 1 / 12; // 5 celdas/s a 60 ticks/s
const GHOST_SPEED = 1 / 15; // 4 celdas/s a 60 ticks/s

const RELEASE_ORDER = ["ambusher", "flanker", "shy"];
const RELEASE_DOTS = { ambusher: 0, flanker: 30, shy: 60 };
const RELEASE_IDLE_TICKS = 240; // 4 s a 60 Hz
const EXIT_TILE = { x: 13, y: 11 };
```

Constantes del bucle en `src/js/main.js`:

```js
const STEP_MS = 1000 / 60;
const MAX_FRAME_MS = 250;
```

### Liberación

- En `createGame()` y `resetPositions()`, el `chaser` empieza en modo `free`; los otros tres empiezan en modo `waiting`.
- `release.nextIndex` apunta al siguiente `kind` de `RELEASE_ORDER`.
- En cada tick, `release.idleTicks` aumenta en uno mientras queden fantasmas por liberar.
- Al comer un dot, `release.dotsEaten++` y `release.idleTicks = 0`.
- Antes de mover a los fantasmas, se libera al siguiente de `RELEASE_ORDER` si `dotsEaten >= RELEASE_DOTS[kind]` o si `idleTicks >= RELEASE_IDLE_TICKS`. Al liberarlo, su `mode` pasa a `exiting`, `nextIndex++` y `idleTicks = 0`.
- `dotsEaten` cuenta todos los dots comidos desde el inicio o desde la última pérdida de vida. Si el temporizador adelanta a un fantasma, el siguiente sigue usando su propio umbral.
- Con Pac-Man inmóvil, el `ambusher` empieza a salir en el primer tick, el `flanker` a los 4 s y el `shy` 4 s después.
- Al perder una vida se reinician posiciones, direcciones, modos, `dotsEaten`, `idleTicks` y `nextIndex`. Los dots ya comidos y la puntuación se conservan.

### Movimiento y puerta

- Un fantasma `waiting` no modifica su `x` ni su `y` en la lógica.
- Un fantasma `exiting` usa `stepToward` con objetivo `EXIT_TILE`, atraviesa la puerta y pasa a `free` al alinearse en la fila 11, ya sea en `x = 13` o `x = 14`.
- Un fantasma `free` usa su objetivo de personalidad de SPEC 01.
- Para `free`, la puerta (`3`) y las celdas interiores de la pen quedan bloqueadas. `nearestGhostTile` y `bfsDistances` reciben un parámetro `allowPen`; `stepToward` lo activa sólo para `exiting`.
- Si el objetivo bruto de un fantasma libre cae en un muro, fuera del laberinto o dentro de la pen, se normaliza a la celda exterior transitable más cercana por Manhattan, con desempate por menor `y` y luego menor `x`.
- El chaser empieza libre y tampoco puede entrar en la pen.

### Render

- Los fantasmas `waiting` se dibujan con un desplazamiento vertical visual de `4 * Math.sin(game.ticks * 2 * Math.PI / 60)` píxeles y periodo de 1 s.
- El rebote desaparece en cuanto el fantasma pasa a `exiting`.
- `draw` recibe `game.ticks` en lugar del contador de frames de `requestAnimationFrame`; la boca de Pac-Man y el rebote usan la misma escala temporal.

## Plan de implementación

1. **Paso fijo y velocidades en `src/js/main.js` y `src/js/game.js`.** Sustituir la llamada directa a `update` por un acumulador de `STEP_MS` con tope `MAX_FRAME_MS`. Reiniciar el acumulador cuando la partida deje de estar en `playing` y dibujar todos los frames con `game.ticks`. Cambiar `PACMAN_SPEED` a `1 / 12` y `GHOST_SPEED` a `1 / 15`. Añadir `ticks: 0` a `createGame()` e incrementarlo en cada `update`. Prueba manual: en un pasillo recto, Pac-Man tarda 12 ticks en avanzar una celda y los fantasmas 15; a 120 Hz el ritmo no se duplica; giros, colisiones y túnel siguen funcionando.

2. **Estado de liberación y salida ordenada en `src/js/maze.js` y `src/js/game.js`.** Actualizar `GHOST_STARTS` con `dir` y el chaser en `(13, 11)`. Añadir `mode` a los fantasmas, el objeto `release`, las constantes de liberación y la función que libera al siguiente fantasma. Integrar el avance de `idleTicks` y el reinicio en `resetPositions`. En `moveGhost`, ignorar a los fantasmas `waiting` y hacer que los `exiting` avancen hacia `EXIT_TILE` hasta la fila 11. Prueba manual: el chaser aparece fuera; el ambusher sale al iniciar; sin comer dots, el flanker sale a los 4 s y el shy a los 8 s; al comer 30 y 60 dots salen antes; al perder una vida se reinicia la secuencia.

3. **Puerta unidireccional y navegación libre en `src/js/game.js`.** Extender `nearestGhostTile`, `bfsDistances` y la comprobación de movimiento de fantasmas con `allowPen`. Para fantasmas libres, excluir la puerta y la pen tanto del BFS como de la normalización de objetivos. Para fantasmas en salida, permitir la puerta hacia `EXIT_TILE`. Prueba manual: todos salen por la puerta y ninguno vuelve a entrar; un objetivo dentro de la pen se normaliza a una celda exterior y el fantasma rodea sin atascarse; el chaser nunca entra en la pen.

4. **Rebote visual en `src/js/render.js`.** Aplicar el desplazamiento senoidal de ±4 px sólo a fantasmas `waiting`, sin modificar sus coordenadas lógicas. Pasar `game.ticks` a `drawGhost` y a la animación de la boca. Prueba manual: los tres fantasmas en espera rebotan con periodo de 1 s; al liberarse dejan de rebotar y salen; a 120 Hz el rebote no se acelera.

5. **Actualizar `AGENTS.md`.** Reemplazar la descripción de velocidades por frame por el paso fijo de 60 Hz, las nuevas constantes y los modos de liberación. Prueba manual: revisar que la documentación ya no describa el movimiento como dependiente de la frecuencia del monitor.

## Criterios de aceptación

- [ ] `PACMAN_SPEED` vale `1 / 12` y `GHOST_SPEED` vale `1 / 15`.
- [ ] En un pasillo recto sin giros ni colisiones, tras 60 ticks Pac-Man avanza 5 celdas y un fantasma libre avanza 4 celdas.
- [ ] El bucle de `main.js` ejecuta la lógica a 60 Hz mediante acumulador; una frecuencia de refresco de 120 Hz no duplica la velocidad del juego.
- [ ] Un frame de más de 250 ms no ejecuta más de 15 updates de golpe.
- [ ] `createGame()` deja al chaser en `(13, 11)`, con `dir: 'left'` y `mode: 'free'`.
- [ ] `createGame()` deja al ambusher en `(13, 14)`, al flanker en `(14, 14)` y al shy en `(15, 14)`, todos con `dir: 'up'`, `mode: 'waiting'`, y con `release` a cero.
- [ ] El ambusher comienza a salir en el primer `update` sin necesidad de comer dots.
- [ ] El flanker no sale antes de que `dotsEaten` llegue a 30 o `idleTicks` llegue a 240.
- [ ] El shy no sale antes de que el flanker haya sido liberado y de que `dotsEaten` llegue a 60 o `idleTicks` llegue a 240.
- [ ] Con Pac-Man inmóvil, el ambusher sale al inicio, el flanker a los 4 s y el shy a los 8 s.
- [ ] Comer un dot reinicia `idleTicks`; cada liberación también reinicia `idleTicks`.
- [ ] Si Pac-Man come dots con menos de 4 s entre uno y otro, el flanker sale al comer el dot 30 y el shy al comer el dot 60.
- [ ] Los fantasmas `waiting` conservan sus coordenadas lógicas; sólo se mueven visualmente con el rebote de ±4 px y periodo de 60 ticks.
- [ ] Los fantasmas `exiting` llegan a la fila 11 cruzando la puerta y pasan a `mode: 'free'`.
- [ ] Ningún fantasma `free` entra en una celda de puerta (`3`) ni en el interior de la pen.
- [ ] El chaser, que empieza libre, tampoco entra en la puerta ni en la pen.
- [ ] Un objetivo bruto de un fantasma libre que cae en un muro, fuera del laberinto o dentro de la pen se normaliza a la celda exterior transitable más cercana por Manhattan, con desempate por menor `y` y luego menor `x`.
- [ ] Al perder una vida, los cuatro fantasmas vuelven a sus posiciones y direcciones iniciales, se reinician `dotsEaten`, `idleTicks` y `nextIndex`, y el ambusher vuelve a salir en el siguiente tick.
- [ ] Al perder una vida se conservan los dots ya comidos y la puntuación.
- [ ] Las cuatro personalidades de SPEC 01 siguen aplicándose sin cambios.
- [ ] El túnel de la fila 14 sigue funcionando para Pac-Man y para los fantasmas.
- [ ] La boca de Pac-Man y el rebote de los fantasmas usan `game.ticks`, no la frecuencia de refresco.
- [ ] `AGENTS.md` describe el paso fijo de 60 Hz, las nuevas velocidades y la liberación.
- [ ] La partida carga y se juega sin errores en la consola del navegador.

## Decisiones tomadas y descartadas

- **Sí:** acumulador de paso fijo a 60 Hz en `main.js`. Mantiene la lógica basada en ticks, la alineación y las colisiones, y elimina la dependencia del monitor.
- **Sí:** velocidades `1 / 12` y `1 / 15`. Son un 33 % más lentas que las actuales, conservan la proporción del 80 % entre fantasma y Pac-Man y alinean exactamente cada 12 y 15 ticks.
- **Sí:** `game.ticks` para animaciones. Evita que el rebote y la boca se aceleren en monitores de alta frecuencia.
- **Sí:** liberación inspirada en el nivel 1 del arcade: chaser fuera, ambusher inmediato, flanker a los 30 dots, shy a los 60 y 4 s de inactividad. Da una secuencia reconocible sin introducir niveles.
- **Sí:** temporizador en ticks simulados, no en tiempo de reloj. Es determinista y se pausa con el juego.
- **Sí:** reiniciar la liberación al perder una vida y conservar los dots comidos. Coincide con el reinicio de posiciones de SPEC 01 y evita estados atascados.
- **Sí:** puerta unidireccional para fantasmas libres. Es el comportamiento original y evita que vuelvan a la pen.
- **Sí:** normalizar los objetivos de fantasmas libres a celdas exteriores. Evita objetivos inalcanzables dentro de la pen.
- **Sí:** rebote sólo visual. Proporciona la animación original sin alterar la alineación, la navegación ni las colisiones.
- **No:** chase/scatter, modo asustado o retorno de ojos. Merecen specs propias.
- **No:** temporizadores fijos de liberación. El usuario eligió el modelo de dots más temporizador de inactividad.
- **No:** rebote con movimiento real en la lógica. Añade estados y casos límite sin beneficio de juego.
- **No:** velocidades distintas por nivel, túnel o estado. No hay niveles ni modo asustado en esta spec.
- **No:** pruebas automatizadas o build. El repositorio sigue siendo estático.

## Riesgos identificados

| Riesgo                                                                                  | Mitigación                                                                                                                 |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `1 / 12` o `1 / 15` acumulan error flotante y un fantasma no se alinea.                 | La tolerancia de `aligned()` es `1e-3`; comprobar que 12 y 15 ticks producen alineación y que los giros siguen ocurriendo. |
| El acumulador ejecuta muchos updates tras una pestaña inactiva.                         | Limitar el delta a 250 ms y reiniciar el acumulador cuando el estado deja de ser `playing`.                                |
| Un objetivo de personalidad cae dentro de la pen y el fantasma libre no encuentra ruta. | Excluir la pen de la normalización y del BFS para fantasmas libres; probar objetivos cerca de la puerta.                   |
| El temporizador se reinicia con cada dot y no libera a nadie.                           | Si se comen dots, los umbrales de 30 y 60 liberan a los fantasmas; si no se comen, el temporizador de 4 s actúa.           |
| Perder una vida mientras un fantasma cruza la puerta deja un modo inconsistente.        | `resetPositions()` reinicia posiciones, direcciones, modos y contadores de liberación.                                     |
| No hay pruebas automatizadas para medir tiempos.                                        | Verificar manualmente con Pac-Man inmóvil, con comidas de dots y con el contador de ticks en consola.                      |

## Lo que **no** entra en esta spec

- Ciclos chase/scatter.
- Power pellets, modo asustado, fantasmas comestibles o retorno de ojos.
- Niveles o cambios de velocidad por nivel, túnel o estado.
- Rebote con movimiento real en la lógica.
- Cambios al laberinto, sprites, HUD, sonido o reglas de puntuación.
- Pruebas automatizadas o herramientas de build.

Cada uno de esos puntos, si aparece, va en su propia spec.
