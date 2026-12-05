# Ultimul Ranger 3D

Shooter la persoana întâi în junglă, pe insula fictivă Valea Tăcerii: stealth, arme, vehicule și 6 misiuni împotriva armatei private a Colonelului Draven. Varianta 3D a jocului [Ultimul Ranger](https://devwebro.github.io/ultimul-ranger/).

**Joacă:** https://devwebro.github.io/ultimul-ranger-3d/

## Ce are

- persoana întâi: WASD, mouse-look cu pointer lock, sprint, ghemuit, sărit, ochire cu clic dreapta, arma în mână cu recul și reîncărcare, lunetă;
- jungla 3D: teren cu relief, râu, lac, mare animată, copaci, palmieri, tufișuri, ferigi și iarbă (instanțiate pe bucăți de hartă, cu LOD), ceață, umbre în jurul jucătorului;
- zi, amurg, noapte (cu ploaie) și zori, după misiune; lanternele gărzilor și felinarele noaptea;
- stealth: tufișuri și iarbă înaltă, conuri de vedere, zgomot, linie de vedere 3D (dealurile și zidurile ascund), lovituri în cap;
- arme luate de la inamicii doborâți, grenade, explozivi;
- jeep, ATV, camion și barcă, cu cameră din cabină sau din spate (tasta V);
- 6 misiuni și 3 dificultăți: Recrut, Soldat, Veteran;
- busolă, minihartă și harta mare (M); setări de calitate grafică, sensibilitate și câmp vizual.

Grafica (geometrii, materiale, texturi pe canvas) și sunetul (WebAudio) sunt generate integral din cod.

## Dezvoltare

```
npm install
npm run dev     # http://localhost:5210
npm run check   # tsc + teste (bot headless care termină misiunile, stealth) + build
```

Logica jocului (`src/game`) nu depinde de DOM: `Game.update(dt, input)` rulează și în teste.
