# NicoShoot

Shooter 3D en primera persona hecho con Vue 3, Vite y Three.js. De momento es
un battle royale contra 19 bots (la partida es local; el servidor multijugador
llegará más adelante).

## Arrancar

```bash
npm install
npm run dev
```

Abre la URL que muestra Vite (por defecto http://localhost:5173).

## Controles

- WASD: moverte (3 bloques/s; 3,5 con el cuchillo)
- Ratón: apuntar
- Clic izquierdo: disparar / atacar (el fusil y el cuchillo repiten al mantener; la pistola dispara un tiro por clic)
- R: recargar
- E: curarte (+30, tarda 1,5 s)
- 1 / 2 / 3: fusil, pistola, cuchillo (solo si los tienes)
- Esc: pausar

Si el navegador no permite capturar el ratón (pointer lock), el juego pasa
automáticamente a modo ratón libre: mueve el ratón para mirar y pulsa Esc para
pausar. En ese modo el cursor se oculta pero no queda atrapado en la ventana.

## Reglas

- Mapa de 200 × 200 con lomas de césped, un bosque de ~120 árboles, 10 casas,
  muros de piedra de sillería, vallas, rocas texturizadas, hierba y piedrecitas.
- En el centro hay una torre de piedra con escaleras de caracol exteriores. En lo
  alto aparece un power-up rojo: durante 15 s haces el doble de daño, el arma
  lleva aura roja y su recuadro del inventario se ilumina en rojo con x2.
- Hay pequeños lagos, siempre excavados en hondonadas del terreno (nunca en lo
  alto). En nieve están helados y se camina sobre el hielo; en tormenta el agua
  hace 5 de daño por segundo y un rayo te mata si te quedas dentro (1,5 s).
- Lluvia y tormenta añaden zonas de barro que frenan; en nieve hay cúmulos que
  también frenan y el suelo resbala.
- Empiezas **solo con el cuchillo** y 2 curas. Las armas se recogen del suelo;
  al coger la primera se equipa sola. Solo puedes llevar un arma de cada tipo.
  Te mueves a 3 bloques por segundo.
- Rarezas: común (75%), raro (+20% daño, 20%) y épico (+40% daño, 5%).
- 64 armas y 28 curas repartidas por el suelo. Las armas muestran su modelo real
  girando y un aura del color de su rareza, sin haces verticales. El arma equipada
  brilla con el color de su rareza.
- La pistola dispara una vez por clic y alcanza 80 bloques.
- Cada arma tiene cargadores finitos. Al recoger un arma del suelo se empieza con
  su cargador lleno y cada arma extra suma un cargador de reserva; las armas que
  sueltan los enemigos abatidos traen solo las balas que les quedaban. La recarga
  consume un cargador y las barras de batería junto a cada arma del inventario
  indican cuántos cargadores tienes (rojo 1, naranja 2, amarillo 3, verde 4+).
- El cuchillo es un modelo aparte sin brazo ni hombro en pantalla; al atacar
  empuja la hoja hacia adelante. Con el cuchillo vas 0,5 bloques/s más rápido.
- Los muros y cimientos de piedra usan una textura de sillería con mortero claro
  (sin huecos entre piedras).
- Los enemigos abatidos caen al suelo sin el arma en la mano y sueltan su fusil y
  su pistola (el cuchillo no) para que cualquiera pueda recogerlos. También se
  mueven y disparan a la vez.
- Cuando un disparo acierta a un enemigo, se le enciende un aura roja breve.
- Curarte abre un botiquín durante 1,5 s y recupera 30 de vida.
- El inventario de la esquina inferior derecha muestra las armas que llevas con
  su rareza, su aura y cuál está equipada.
- En la esquina superior izquierda hay un minimapa translúcido con el relieve del
  terreno, tu posición y orientación y la de todos los rivales vivos.
- Vida 125, regeneración pasiva de 1/s. Los bots también se pelean entre ellos.
- Ganas cuando no queda ningún rival; pierdes si te quedan 0 de vida.
- Los ajustes de armas, personaje y clima se guardan en localStorage.

## Clima

Se elige en el menú principal, en **Configuración · Clima**:

- **Soleado**: velocidad normal, cielo azul y nubes blancas.
- **Lluvia**: 0,5 bloques/s más lento, cielo gris oscuro, nubes grises y lluvia.
- **Tormenta**: 50% más rápido, nubes casi negras, lluvia fuerte, relámpagos y truenos.
- **Nieve**: velocidad normal pero resbaladiza (derrapas al moverte), suelo nevado y copos.

El cuchillo suma siempre +0,5 bloques/s. El clima se fija al empezar la partida.

## Modelos

Los árboles, casas, parapetos, rocas, personaje y armas están modelados con
Blender y exportados a `public/models/*.glb`. Las armas tienen culata, guardamanos,
cargador, alza, punto de mira, gatillo y guardamonte. Árboles y casas llevan
texturas de corteza, hojas, yeso, tejas, madera y piedra; las rocas llevan mapa
de color y de normales. El suelo usa texturas de césped y nieve con normales,
generadas con Blender en `public/textures/`, más matas de hierba y piedrecitas
en 3D. El cielo, las nubes, la lluvia, la nieve, los rayos, el agua/nieve de los
lagos y los efectos se generan en tiempo real con Three.js.

El menú principal tiene armas flotando por el fondo, con tintes de las tres
rarezas, y ya no incluye la opción de salir del juego.
