#!/usr/bin/env bash
# Escribe un latido en Supabase. Reintenta y termina con error si la base no responde.
set -u
: "${SB_URL:?Falta el secreto SUPABASE_URL}" "${SB_KEY:?Falta el secreto SUPABASE_ANON_KEY}"
PAUSA=${PAUSA:-15}
for intento in 1 2 3 4; do
  code=$(curl -s -o /tmp/latido.txt -w '%{http_code}' --max-time 40 -X POST \
    "${SB_URL%/}/rest/v1/rpc/latido" -H "apikey: $SB_KEY" -H "Authorization: Bearer $SB_KEY" \
    -H 'Content-Type: application/json' -d '{}')
  rc=$?
  if [ "$rc" -eq 0 ] && [ "$code" = 200 ]; then echo "✅ Latido registrado: $(cat /tmp/latido.txt)"; exit 0; fi
  echo "Intento $intento: HTTP $code (curl $rc)"
  [ "$intento" -lt 4 ] && sleep $((intento * PAUSA))
done
if [ "$rc" -eq 6 ] || [ "$code" = 540 ]; then echo "::error::El proyecto de Supabase está PAUSADO. Restaurarlo en https://supabase.com/dashboard"
elif [ "$code" = 404 ]; then echo "::error::Falta la función latido(): ejecute supabase/01_preparar.sql"
else echo "::error::La base no respondió (HTTP $code, curl $rc)."; fi
exit 1
