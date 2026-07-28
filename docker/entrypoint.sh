#!/bin/sh
# Entrypoint para el contenedor API
# Reemplaza localhost por postgres en DATABASE_URL si es necesario
# (en Docker Compose, los servicios se conectan entre sí por nombre, no por localhost)

if [ -n "$DATABASE_URL" ]; then
  export DATABASE_URL=$(echo "$DATABASE_URL" | sed 's|localhost|postgres|g')
fi

exec node apps/api/dist/src/main.js
