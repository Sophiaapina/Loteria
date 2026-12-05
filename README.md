# 100 Piñas Dijeron
1. Supabase: activa Authentication → Anonymous sign-ins; ejecuta en SQL Editor `supabase/1_schema.sql` y luego `supabase/2_reglas.sql`.
2. `cp .env.example .env` y llena URL y anon key. `npm i && npm run dev`.
3. Admin: `/` · Jugadores: `/play?c=CODIGO` · TV: `/board?c=CODIGO`.
4. Despliegue: sube a GitHub, importa en Vercel con las dos variables de entorno.
