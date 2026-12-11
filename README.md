# 100 Piñas Dijeron

1. Supabase: activa Authentication → Anonymous sign-ins.
2. En el SQL Editor ejecuta, en este orden:
   `supabase/1_schema.sql`, `2_reglas.sql`, `3_capitanes_y_rondas.sql`, `4_premios.sql`, `5_control_pantallas_votacion.sql`, `6_capitanes_aleatorios_final_ruido.sql`, `7_tv_show_2_0.sql` y `8_audio_show_control.sql` (en ese orden).
3. `cp .env.example .env` y llena URL y anon key. `npm i && npm run dev`.
4. Rutas: Admin `/?c=CODIGO` · Jugadores `/play?c=CODIGO` · TV `/board?c=CODIGO`.
5. Despliegue: GitHub Pages (workflow en `.github/workflows/static.yml`, `base: "/Loteria/"`).
   Define los secrets `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en el repo.

## Final con premios
Al terminar la partida, la TV (`/board`) reproduce un video animado con el marcador,
los ganadores, los premios por persona y los créditos. Botón "🎬 VER VIDEO FINAL" para repetirlo.


## Versión 2.0 · Estudio de televisión
- Editor de preguntas con edición transaccional de respuestas.
- Importación y exportación CSV del banco de preguntas.
- Rondas normales, dobles y triples (configurables antes del duelo).
- Reacciones de audiencia sincronizadas en la pantalla de TV.
- Diseño de TV estilo concurso clásico, con tablero ancho y sin columna lateral desproporcionada.

Después de aplicar las migraciones 1 a 6, ejecuta `supabase/7_tv_show_2_0.sql`, `supabase/8_audio_show_control.sql` y `supabase/9_player_selfie_avatars.sql` en Supabase SQL Editor. Para esta actualización, no vuelvas a ejecutar las migraciones 1 a 7 si ya están aplicadas.


## Versión 2.1 · Audio de concurso
- Motor de audio original con efectos sintetizados: timbre, acierto, X, robo, redoble, fanfarria, aplausos, suspenso, cuenta regresiva y victoria.
- Cabina del presentador para disparar efectos sincronizados en la TV.
- Control de volumen y silencio desde la pantalla de TV.
- Señales sonoras para las últimas cinco cuentas del turno.
- Animación de entrada de equipos y revelación de respuestas.
- La migración 8 es aditiva y no requiere volver a ejecutar las migraciones anteriores.


## Corrección · Reacciones y botón de hacer ruido
- Se separa el límite de frecuencia de las reacciones del límite del botón de hacer ruido, para que no se bloqueen entre sí.
- El jugador recibe una confirmación visual al enviar una reacción.
- Los errores de Supabase al enviar reacciones o ruido ahora se muestran para facilitar el diagnóstico.
- Requiere ejecutar `supabase/10_reactions_noise_fix.sql` después de las migraciones anteriores.


## Personalización · Selfie al entrar
- En el mismo formulario donde escribe el código y su nombre, cada participante puede elegir una foto antes de entrar.
- La selfie se recorta automáticamente a 512 × 512 y se optimiza para subirla desde el celular.
- La foto aparece en la sala de espera, junto al nombre en los equipos y en grande cuando esa persona tiene el turno en la TV.
- La foto es opcional. Requiere ejecutar `supabase/9_player_selfie_avatars.sql` después de la migración 8.
