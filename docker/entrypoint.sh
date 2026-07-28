#!/bin/sh
# Entrypoint para el contenedor API

exec node apps/api/dist/src/main.js
