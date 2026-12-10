# 100 Piñas Dijeron

1. Supabase: activa Authentication → Anonymous sign-ins.
2. En el SQL Editor ejecuta, en este orden:
   `supabase/1_schema.sql`, `2_reglas.sql`, `3_capitanes_y_rondas.sql` y `4_premios.sql`.
3. `cp .env.example .env` y llena URL y anon key. `npm i && npm run dev`.
4. Rutas: Admin `/?c=CODIGO` · Jugadores `/play?c=CODIGO` · TV `/board?c=CODIGO`.
5. Despliegue: GitHub Pages (workflow en `.github/workflows/static.yml`, `base: "/Loteria/"`).
   Define los secrets `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en el repo.

## Final con premios
Al terminar la partida, la TV (`/board`) reproduce un video animado con el marcador,
los ganadores, los premios por persona y los créditos. Botón "🎬 VER VIDEO FINAL" para repetirlo.
